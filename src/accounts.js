import crypto from "node:crypto";
import https from "node:https";
import { neon } from "@neondatabase/serverless";
import papersData from "../papers.json" with { type: "json" };
import { defaultResolver } from "./identity.js";
import { publicPapers } from "./publicAuthors.js";

// Reader accounts (plan doc "Reader accounts at launch", 2026-10-19).
// Sign-in is a 6-digit email code from Neon Auth (managed Better Auth); the
// session token it returns is kept in an HttpOnly cookie on afterword.fyi and
// checked against neon_auth.session on each request. Our own tables
// (db/migrations/002_accounts.sql) hold follows, the unsubscribe token, the
// optional "working on" answer and the code-send log.
//
// Since migration 011 those rows are keyed by the reader's Firebase uid
// (src/identity.js): a Neon session's user id is resolved to the uid before
// it is used, and new rows are written only under the uid.

// Eng A2 (D7 = A), applied to code sends.
export const LIMITS = { perAddress: 2, perIp: 5 };
export const FIRST_BRIEFING = "2026-11-02";
export const SESSION_COOKIE = "aw_session";
const NEON_TIMEOUT_MS = 10_000;
const MAX_DOIS = 10;
export const MAX_WORKING_ON = 1000;

// The proceedings papers and the public authors' papers (src/publicAuthors.js):
// the papers with a public author page, so the ones a reader can follow.
const PAGE_PAPERS = [...papersData, ...publicPapers()];
const KNOWN_DOIS = new Set(PAGE_PAPERS.map((p) => p.doi));
const TITLES = new Map(PAGE_PAPERS.map((p) => [p.doi, p.title]));
const LABELS = new Map(PAGE_PAPERS.map((p) => [p.doi, p.label ?? "SIGDOC 2026"]));

export function paperTitle(doi) {
  return TITLES.get(doi) ?? doi;
}

// Where a paper with a public page appeared: "SIGDOC 2026", or a public author's label.
export function paperLabel(doi) {
  return LABELS.get(doi) ?? "SIGDOC 2026";
}

export function normalizeEmail(value) {
  return String(value ?? "").trim().toLowerCase();
}

// Deliberately loose: one @, no spaces, a dot in the domain. Neon Auth and
// the inbox are the real check.
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:.]{2,}$/;

export function isEmail(email) {
  return email.length <= 254 && EMAIL.test(email);
}

// "ann@umn.edu" → "a•••@umn.edu", so the panel never echoes the full address.
export function maskEmail(email) {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}•••@${domain}`;
}

export function isProceedingsDoi(doi) {
  return KNOWN_DOIS.has(doi);
}

// Only DOIs of real proceedings papers can be followed, plus the one paper a
// reader asked for a page about (`requested`, from pickRequest in
// src/openSignup.js; a lowercase DOI). Nothing else, so a request can't be
// used to follow an arbitrary DOI.
export function pickDois(value, known = KNOWN_DOIS, requested = null) {
  const list = [value].flat().filter((v) => v != null).map((v) => String(v).trim());
  const allowed = (doi) => known.has(doi) || (requested != null && doi.toLowerCase() === requested);
  return [...new Set(list.map((doi) => (requested != null && doi.toLowerCase() === requested ? requested : doi)))]
    .filter(allowed)
    .slice(0, MAX_DOIS);
}

export function isChecked(value) {
  const v = [value].flat().at(-1);
  return v === true || v === "1" || v === "on" || v === "true";
}

export function hash(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

export function newUnsubscribeToken() {
  return crypto.randomBytes(24).toString("base64url");
}

// The unguessable address of a page made on request: /r/<page_id>.
export function newPageId() {
  return crypto.randomBytes(24).toString("base64url");
}

// Briefings go out Mondays at 8am Central, the first on Mon Nov 2, 2026.
export function nextBriefing(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      hourCycle: "h23",
      weekday: "short",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  const dow = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  let days = (1 - dow + 7) % 7;
  if (days === 0 && Number(parts.hour) >= 8) days = 7;
  const local = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + days);
  const date = new Date(Math.max(local, Date.parse(`${FIRST_BRIEFING}T00:00:00Z`)));
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(date);
  return { iso: date.toISOString().slice(0, 10), label };
}

// --- Neon Auth (managed Better Auth) over HTTP, server to server. ---
// Better Auth rejects a request with no Origin if it carries Sec-Fetch-*
// headers, and Node's fetch always adds Sec-Fetch-Mode. So this uses a plain
// https request with only our own headers: no Origin, no cookies, and the
// trusted-origins check doesn't apply.

function postJson(url, body, timeoutMs = NEON_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = https.request(
      url,
      {
        method: "POST",
        headers: { "content-type": "application/json", "content-length": Buffer.byteLength(payload) },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          let data = null;
          try {
            data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {}
          resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, data });
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error(`Neon Auth timed out after ${timeoutMs}ms`)));
    req.on("error", reject);
    req.end(payload);
  });
}

export function neonAuth({ baseUrl = process.env.NEON_AUTH_URL, post = postJson } = {}) {
  const call = (path, body) => {
    if (!baseUrl) throw new Error("NEON_AUTH_URL is not set");
    return post(`${baseUrl}${path}`, body);
  };
  return {
    // Creates the account on first use: there is no separate sign-up call.
    sendCode: (email) => call("/email-otp/send-verification-otp", { email, type: "sign-in" }),
    signIn: (email, otp) => call("/sign-in/email-otp", { email, otp }),
  };
}

// --- Postgres ---

// resolveUid: any incoming user id → the reader's Firebase uid
// (src/identity.js). defaultStore wires the real one; without it ids pass
// through unchanged.
export function createStore(sql, { resolveUid = async (id) => id } = {}) {
  return {
    // Logs this code request and says whether it's over a limit. Requests
    // count against the IP; only emails actually sent count against the address.
    async logCodeRequest({ email, ip }) {
      const emailHash = hash(email);
      const ipHash = hash(ip);
      await sql`delete from send_log where ts < now() - interval '1 day'`;
      const [counts] = await sql`
        select
          count(*) filter (where ip_hash = ${ipHash} and ts > now() - interval '1 hour')::int as ip,
          count(*) filter (where email_hash = ${emailHash} and sent)::int as address
        from send_log`;
      const [row] = await sql`insert into send_log (email_hash, ip_hash) values (${emailHash}, ${ipHash}) returning id`;
      const limited = counts.ip >= LIMITS.perIp || counts.address >= LIMITS.perAddress;
      return { id: row.id, limited };
    },

    async markSent(id) {
      await sql`update send_log set sent = true where id = ${id}`;
    },

    // Codes typed for the directory reviewer's address (src/reviewer.js), in
    // send_log under a hash of their own, so they never count as emails sent.
    // Rows older than a day are purged by logCodeRequest.
    //
    // An attempt adds its own row first and counts second, as two statements
    // on purpose. Counting first and logging afterwards let a parallel burst
    // all read the same low count and all get a guess. This way the k-th
    // attempt to be written sees at least k rows, so no more than the cap
    // ever see a count within it. One statement doing both would count from
    // a snapshot taken before its own insert and bring the gap back.
    // count: this key's rows in the last day, this attempt's own included.
    async reserveCodeAttempt({ key, ip }) {
      const [row] = await sql`insert into send_log (email_hash, ip_hash) values (${hash(key)}, ${hash(ip)}) returning id`;
      const [seen] = await sql`
        select count(*)::int as n from send_log
        where email_hash = ${hash(key)} and ts > now() - interval '1 day'`;
      return { id: row.id, count: seen.n };
    },

    // Takes an attempt's row back: one that was refused over the cap, or one
    // that carried the right code. A wrong code's row stays as the record.
    async releaseCodeAttempt(id) {
      await sql`delete from send_log where id = ${id}`;
    },

    // Creates the account row if needed and follows the papers. Following
    // again after an unsubscribe is a new request, so it turns emails back on.
    // created: this call made the account row (api/verify.js credits an invite then).
    // userId: the uid the account is keyed by, for PostHog.
    // email: the address the code went to, kept for the weekly send (a uid
    // has no neon_auth."user" row to read it from).
    async follow(id, dois, isAuthor, email = null) {
      const userId = await resolveUid(id);
      const made = await sql`
        insert into accounts (user_id, unsubscribe_token, email) values (${userId}, ${newUnsubscribeToken()}, ${email})
        on conflict (user_id) do nothing returning user_id`;
      const created = made.length > 0;
      if (!created && email) await sql`update accounts set email = ${email} where user_id = ${userId} and email is null`;
      if (!dois.length) return { created, userId };
      await sql`update accounts set unsubscribed_at = null where user_id = ${userId}`;
      await sql`
        insert into follows (user_id, doi, is_author)
        select ${userId}::text, doi, ${isAuthor} from unnest(${dois}::text[]) as doi
        on conflict (user_id, doi) do update set is_author = follows.is_author or excluded.is_author`;
      return { created, userId };
    },

    // The Neon session's reader, as { user_id: their Firebase uid, email }.
    async sessionUser(token) {
      if (!token) return null;
      const [row] = await sql`
        select s."userId" as user_id, u.email
        from neon_auth.session s join neon_auth."user" u on u.id = s."userId"
        where s.token = ${token} and s."expiresAt" > now()`;
      return row ? { user_id: await resolveUid(String(row.user_id)), email: row.email } : null;
    },

    async endSession(token) {
      if (token) await sql`delete from neon_auth.session where token = ${token}`;
    },

    async account(userId) {
      const [account] = await sql`
        select unsubscribed_at, working_on from accounts where user_id = ${userId}`;
      const follows = await sql`
        select doi, is_author, created_at from follows where user_id = ${userId} order by created_at`;
      return { account: account ?? null, follows };
    },

    async saveWorkingOn(userId, text) {
      await sql`
        update accounts set working_on = ${text}, working_on_saved_at = now()
        where user_id = ${userId}`;
    },

    // Everyone the weekly send goes to: verified, not unsubscribed, following
    // at least one paper. Follows come most recent first. working_on comes back
    // raw: scripts/send.js passes every row through prepareReader
    // (src/send.js), which drops an answer that may not be used.
    // A row still keyed by a Neon id takes its address from Neon Auth, where
    // it must be verified; a uid row takes accounts.email, which is written
    // only from a verified address (a code sign-in, or migrate-on-touch).
    async sendReaders() {
      return sql`
        select a.user_id as id, coalesce(u.email, a.email) as email, a.unsubscribe_token,
          a.working_on, a.working_on_saved_at, a.working_on_cleared_at,
          json_agg(json_build_object('doi', f.doi, 'is_author', f.is_author, 'created_at', f.created_at) order by f.created_at desc) as follows
        from accounts a
        left join neon_auth."user" u on u.id::text = a.user_id
        join follows f on f.user_id = a.user_id
        where (case when u.id is null then a.email is not null else u."emailVerified" = true end) and a.unsubscribed_at is null
        group by a.user_id, u.email, a.email
        order by min(f.created_at)`;
    },

    // The token in an unsubscribe link: the account's own, or the one its
    // legacy row had before a merge (src/identity.js migrateUser), so links
    // in emails already sent keep working.
    async tokenExists(token) {
      const [row] = await sql`select 1 as ok from accounts where unsubscribe_token = ${token} or legacy_unsubscribe_token = ${token}`;
      return Boolean(row);
    },

    // The account's uid once its weekly emails are off, or null for an unknown token.
    async unsubscribe(token) {
      const [row] = await sql`
        update accounts set unsubscribed_at = coalesce(unsubscribed_at, now())
        where unsubscribe_token = ${token} or legacy_unsubscribe_token = ${token} returning user_id`;
      return row?.user_id ?? null;
    },

    // --- Pages made on request (db/migrations/004_page_requests.sql) ---

    // One request per account. A reader who only left an email for later (no
    // doi) can still ask for a page afterwards; any other second request does
    // nothing and returns null.
    async createPageRequest(id, { doi = null, authorId = null, pageId = newPageId() } = {}) {
      const userId = await resolveUid(id);
      const [row] = await sql`
        insert into page_requests (user_id, doi, openalex_author_id, page_id)
        values (${userId}, ${doi}, ${authorId}, ${pageId})
        on conflict (user_id) do update
          set doi = excluded.doi, openalex_author_id = excluded.openalex_author_id, status = 'queued'
          where page_requests.doi is null and excluded.doi is not null
        returning id, status`;
      return row ?? null;
    },

    // The signed-in reader's own request, for /account.
    async pageRequest(userId) {
      const [row] = await sql`
        select id, doi, status, page_id from page_requests where user_id = ${userId}`;
      return row ?? null;
    },

    // For the builder's commands: a request with the reader's address, from
    // Neon Auth for a row still keyed by a Neon id, else from accounts.email.
    async requestById(id) {
      const [row] = await sql`
        select r.id, r.doi, r.openalex_author_id, r.status, r.page_id, r.created_at, coalesce(u.email, a.email) as email
        from page_requests r
        left join neon_auth."user" u on u.id::text = r.user_id
        left join accounts a on a.user_id = r.user_id
        where r.id = ${id}`;
      return row ?? null;
    },

    async setRequestStatus(id, status) {
      const [row] = await sql`update page_requests set status = ${status} where id = ${id} returning id`;
      return Boolean(row);
    },
  };
}

export function defaultStore(env = process.env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  return createStore(neon(env.DATABASE_URL), { resolveUid: defaultResolver(env) });
}

// --- HTTP helpers shared by the api/ routes ---

// Vercel parses JSON and form bodies into req.body. Repeated form fields
// (doi=…&doi=…) arrive as arrays.
export function readBody(req) {
  const body = req.body;
  if (body && typeof body === "object") return body;
  if (typeof body === "string" && body) {
    try {
      return JSON.parse(body);
    } catch {
      const out = {};
      for (const [k, v] of new URLSearchParams(body)) out[k] = k in out ? [out[k], v].flat() : v;
      return out;
    }
  }
  return {};
}

export function wantsJson(req) {
  return String(req.headers?.accept ?? "").includes("application/json");
}

export function clientIp(req) {
  const h = req.headers ?? {};
  const forwarded = String(h["x-forwarded-for"] ?? "").split(",")[0].trim();
  return String(h["x-real-ip"] ?? "") || forwarded || req.socket?.remoteAddress || "unknown";
}

// True when a POST came from this site: Sec-Fetch-Site says same-origin, or
// Origin names the host that served the page. Browsers send at least one of
// them with a form post, so a request with neither, or with another site's,
// is refused. The session cookie is SameSite=Lax as well; this is the second lock.
export function sameOriginPost(req) {
  const site = req.headers?.["sec-fetch-site"];
  if (site) return site === "same-origin";
  const from = req.headers?.origin;
  if (!from) return false;
  try {
    return new URL(from).host === String(req.headers?.host ?? "").toLowerCase();
  } catch {
    return false;
  }
}

export function readCookie(req, name) {
  for (const part of String(req.headers?.cookie ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return "";
}

export function sessionCookie(token, expiresAt) {
  const seconds = token
    ? Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000)) || 7 * 24 * 3600
    : 0;
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;
}

export function send(res, status, { json, html, headers = {} }) {
  res.statusCode = status;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (json !== undefined) {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(json));
  } else {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(html);
  }
}

export function redirect(res, location, headers = {}) {
  res.statusCode = 303;
  res.setHeader("Location", location);
  res.setHeader("Cache-Control", "no-store");
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end();
}
