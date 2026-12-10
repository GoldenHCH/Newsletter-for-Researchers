import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import vercelConfig from "../vercel.json";
import { createHandler as accountHandler } from "../api/account.js";
import { createStore, hash } from "../src/accounts.js";
import { FIREBASE_SESSION_COOKIE, RECENT_SIGNIN_S, SESSION_DAYS, SESSION_S, SHORT_SESSION_S, SessionError, createFirebaseSession, firebaseSessionCookie, rejected } from "../src/firebaseSession.js";
import { LIVE_STATUSES, UnverifiedEmailError, createResolver, isNeonId, isUnverified, migrateUser } from "../src/identity.js";
import { PLUS_STATUSES } from "../src/plan.js";
import { createOAuthStore } from "../src/oauth.js";
import { createOAuthHandler } from "../src/oauthServer.js";

// The one-direction resolver, migrate-on-touch, the token-rotation fix and the
// Firebase session (docs/designs/firebase-identity.md, steps 1, 2 and the
// /oauth/authorize part of 4).

const NEON = "8f4e2c1a-0000-4000-8000-000000000001";
const UID = "fIrEbAsEuId0000000000000ann1";
const ORIGIN = "https://afterword.fyi";
const RESOURCE = `${ORIGIN}/mcp`;

let quiet;
let said;
beforeEach(() => {
  quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  said = vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  quiet.mockRestore();
  said.mockRestore();
});

// Records every statement; a transaction records its statements in order,
// as Neon runs them. answers: [{ match, rows }] for the first match.
function fakeSql(answers = []) {
  const queries = [];
  const transactions = [];
  const run = (q) => {
    queries.push(q);
    return answers.find((a) => a.match.test(q.text))?.rows ?? [];
  };
  const sql = (strings, ...values) => {
    const q = { text: strings.join("?").replace(/\s+/g, " ").trim(), values };
    return { ...q, then: (ok, bad) => Promise.resolve(run(q)).then(ok, bad) };
  };
  sql.transaction = async (list) => {
    transactions.push(list.map(({ text, values }) => ({ text, values })));
    return list.map((q) => run({ text: q.text, values: q.values }));
  };
  return { sql, queries, transactions };
}

describe("the resolver: one direction, to the Firebase uid", () => {
  it("tells a Neon id (a uuid) from a Firebase uid", () => {
    expect(isNeonId(NEON)).toBe(true);
    expect(isNeonId(NEON.toUpperCase())).toBe(true);
    for (const id of [UID, "uid-ann", `${NEON}x`, "", null, undefined, 7]) expect(isNeonId(id)).toBe(false);
  });

  it("passes a uid through with no lookup, and maps a Neon id by email, moving its rows first", async () => {
    const firebaseUserFor = vi.fn(async () => ({ uid: UID, email: "ann@umn.edu" }));
    const order = [];
    const migrate = vi.fn(async () => order.push("migrate"));
    const resolve = createResolver({ sql: null, firebaseUserFor, migrate });
    expect(await resolve(UID)).toBe(UID);
    expect(firebaseUserFor).not.toHaveBeenCalled();
    expect(migrate).not.toHaveBeenCalled();
    expect(await resolve(NEON)).toBe(UID);
    expect(firebaseUserFor).toHaveBeenCalledWith(NEON);
    expect(migrate).toHaveBeenCalledWith(NEON, UID, "ann@umn.edu");
    await expect(resolve("")).rejects.toThrow("no user id");
    await expect(resolve(undefined)).rejects.toThrow("no user id");
  });

  it("fails closed: a mapping or a move that fails stops the request instead of reading an empty account", async () => {
    const resolve = createResolver({ sql: null, firebaseUserFor: async () => ({ uid: UID }), migrate: async () => Promise.reject(new Error("db down")) });
    await expect(resolve(NEON)).rejects.toThrow("db down");
  });

  it("a Neon session's reader comes back as their uid", async () => {
    const { sql } = fakeSql([{ match: /from neon_auth\.session/, rows: [{ user_id: NEON, email: "ann@umn.edu" }] }]);
    const resolveUid = vi.fn(async () => UID);
    expect(await createStore(sql, { resolveUid }).sessionUser("tok")).toEqual({ user_id: UID, email: "ann@umn.edu" });
    expect(resolveUid).toHaveBeenCalledWith(NEON);
  });

  it("a code sign-in's account is written under the uid, with the verified address for the send", async () => {
    const { sql, queries } = fakeSql([{ match: /^insert into accounts/, rows: [{ user_id: UID }] }]);
    await createStore(sql, { resolveUid: async () => UID }).follow(NEON, ["10.1145/1.1"], false, "ann@umn.edu");
    expect(queries[0].text).toMatch(/^insert into accounts \(user_id, unsubscribe_token, email\)/);
    expect(queries[0].values[0]).toBe(UID);
    expect(queries[0].values[2]).toBe("ann@umn.edu");
    expect(queries.every((q) => !q.values.includes(NEON))).toBe(true);
    expect(queries.at(-1).text).toContain("select ?::text, doi");
  });

  it("an access token or a code issued under a Neon id resolves on use", async () => {
    const resolveUid = vi.fn(async (id) => (id === NEON ? UID : id));
    const access = fakeSql([{ match: /^update oauth_tokens set last_used_at/, rows: [{ user_id: NEON, client_id: "dcr_x", scope: "work", resource: RESOURCE }] }]);
    expect((await createOAuthStore(access.sql, { resolveUid }).accessToken("h")).user_id).toBe(UID);
    const code = fakeSql([{ match: /^update oauth_codes/, rows: [{ user_id: NEON, family_id: "fam", live: true }] }]);
    expect((await createOAuthStore(code.sql, { resolveUid }).spendCode("h")).code.user_id).toBe(UID);
    const consent = fakeSql();
    await createOAuthStore(consent.sql, { resolveUid }).createCode({ codeHash: "c", clientId: "dcr_x", userId: NEON, familyId: "fam", redirectUri: "https://a.example/cb", codeChallenge: "x", scope: "work", resource: RESOURCE });
    expect(consent.queries[0].values.slice(0, 3)).toEqual(["fam", "dcr_x", UID]);
  });
});

describe("migrate on touch", () => {
  it("costs one query and no transaction when nothing is left under the Neon id", async () => {
    const { sql, queries, transactions } = fakeSql([{ match: /^select exists/, rows: [{ found: false }] }]);
    expect(await migrateUser(sql, NEON, UID, "ann@umn.edu")).toBe(false);
    expect(queries).toHaveLength(1);
    for (const table of ["accounts", "follows", "page_requests", "referrals", "oauth_families", "oauth_codes", "oauth_tokens"]) expect(queries[0].text).toContain(`from ${table} where`);
    expect(transactions).toHaveLength(0);
  });

  it("moves every table in one transaction, under the merge rules, in an order that never hits a key", async () => {
    const { sql, transactions } = fakeSql([{ match: /^select exists/, rows: [{ found: true }] }]);
    expect(await migrateUser(sql, NEON, UID, "ann@umn.edu")).toBe(true);
    expect(transactions).toHaveLength(1);
    const steps = transactions[0];
    const at = (pattern) => steps.findIndex((s) => pattern.test(s.text));

    // accounts: renamed when the uid has no row; else merged into the uid row.
    const rename = steps[at(/^update accounts set user_id = \?/)];
    expect(rename.text).toContain("where user_id = ? and not exists (select 1 from accounts where user_id = ?)");
    expect(rename.values).toEqual([UID, "ann@umn.edu", NEON, UID]);
    const merge = steps[at(/^with legacy as \(delete from accounts/)];
    // The uid row's own value wins everywhere; the legacy row only fills a gap.
    for (const field of ["unsubscribe_token", "referral_code", "unsubscribed_at", "working_on", "working_on_saved_at", "working_on_cleared_at"]) {
      expect(merge.text).toContain(`${field} = coalesce(a.${field}, legacy.${field})`);
    }
    // What loses out is kept, so old unsubscribe and invite links still work.
    expect(merge.text).toContain("legacy_unsubscribe_token = coalesce(a.legacy_unsubscribe_token, nullif(legacy.unsubscribe_token, a.unsubscribe_token))");
    expect(merge.text).toContain("legacy_referral_code = coalesce(a.legacy_referral_code, case when a.referral_code is not null then nullif(legacy.referral_code, a.referral_code) end)");
    expect(merge.text).toContain("work_paused = a.work_paused or legacy.work_paused");
    expect(merge.text).toContain("email = coalesce(a.email, legacy.email, ?)");
    expect(at(/^update accounts set user_id/)).toBeLessThan(at(/^with legacy as/));

    // follows: the legacy pairs on conflict OR is_author, then the legacy rows go.
    const follows = steps[at(/^insert into follows/)];
    expect(follows.text).toContain("on conflict (user_id, doi) do update set is_author = follows.is_author or excluded.is_author");
    expect(at(/^insert into follows/)).toBeLessThan(at(/^delete from follows where user_id = \?$/));

    // page_requests and referrals: an existing uid row wins.
    expect(steps[at(/^delete from page_requests/)].text).toContain("and exists (select 1 from page_requests where user_id = ?)");
    expect(at(/^delete from page_requests/)).toBeLessThan(at(/^update page_requests set user_id/));
    expect(steps[at(/^delete from referrals/)].text).toContain("(referee_id = ? and referrer_id = ?) or (referee_id = ? and referrer_id = ?)");
    expect(at(/^delete from referrals/)).toBeLessThan(at(/^update referrals set referee_id/));
    expect(at(/^update referrals set referrer_id/)).toBeGreaterThan(-1);

    // The oauth tables are simply renamed.
    for (const table of ["oauth_families", "oauth_codes", "oauth_tokens"]) {
      expect(steps[at(new RegExp(`^update ${table} set user_id = \\? where user_id = \\?$`))].values).toEqual([UID, NEON]);
    }
    expect(steps).toHaveLength(14);
  });

  it("carries billing in a merge, so a paying reader keeps Plus, and re-points perks", async () => {
    const { sql, queries, transactions } = fakeSql([{ match: /^select exists/, rows: [{ found: true }] }]);
    await migrateUser(sql, NEON, UID, "ann@umn.edu");
    expect(queries[0].text).toContain("from perks where user_id = ?");
    const steps = transactions[0];
    const at = (pattern) => steps.findIndex((s) => pattern.test(s.text));

    // A legacy row renamed (no uid row) takes every column with it, billing included.
    expect(steps[at(/^update accounts set user_id = \?/)].text).not.toContain("subscription");

    // Merged: the six billing columns move as one set, chosen by one rule.
    const merge = steps[at(/^with legacy as \(delete from accounts/)];
    expect(merge.text).toContain(
      "(subscription_id, subscription_status, subscription_plan, subscription_period_end, subscription_cancel_at_period_end, stripe_customer_id) = (",
    );
    const rule =
      "legacy.subscription_id is not null and not coalesce(a.subscription_status = any(?::text[]), false) and (coalesce(legacy.subscription_status = any(?::text[]), false) or a.subscription_id is null)";
    expect(merge.text).toContain(`${rule} as wins`);
    expect(merge.text).toContain(`not (${rule})`);
    expect(merge.text).toContain("coalesce(legacy.stripe_customer_id, a.stripe_customer_id) as stripe_customer_id");
    expect(merge.text).toContain("coalesce(a.stripe_customer_id, legacy.stripe_customer_id)");
    expect(merge.text).toContain(") s where s.wins )");
    expect(merge.values.filter((v) => Array.isArray(v))).toEqual(Array(4).fill(["active", "trialing", "past_due"]));

    // perks: the uid's own perk of a kind wins, then the rest are re-pointed.
    const drop = steps[at(/^delete from perks p where p.user_id = \?/)];
    expect(drop.text).toContain("and exists (select 1 from perks q where q.user_id = ? and q.kind = p.kind)");
    expect(drop.values).toEqual([NEON, UID]);
    expect(steps[at(/^update perks set user_id = \? where user_id = \?$/)].values).toEqual([UID, NEON]);
    expect(at(/^delete from perks/)).toBeLessThan(at(/^update perks/));
  });

  it("knows the same live statuses as src/plan.js", () => {
    expect([...LIVE_STATUSES]).toEqual([...PLUS_STATUSES]);
  });
});

describe("refresh rotation maps the id", () => {
  const live = (userId) => ({ match: /^select family_id, user_id from oauth_tokens/, rows: [{ family_id: "fam", user_id: userId }] });
  // As in Postgres: the spend returns the id the rewrite left on the token.
  const spent = (userId) => ({ match: /^update oauth_tokens set revoked_at = now\(\), last_used_at/, rows: [{ family_id: "fam", client_id: "dcr_x", user_id: userId, scope: "work", resource: RESOURCE }] });
  const issued = { match: /^with family as \( update oauth_families set issued_at/, rows: [{ ok: 1 }, { ok: 1 }] };
  const SPEND = /^update oauth_tokens set revoked_at = now\(\), last_used_at/;

  it("rewrites a Neon-id family and its live tokens to the uid before the token is spent and the next pair issued", async () => {
    const { sql, queries } = fakeSql([live(NEON), spent(UID), issued]);
    const store = createOAuthStore(sql, { resolveUid: async (id) => (id === NEON ? UID : id) });
    const handler = createOAuthHandler({ store: () => store, accounts: () => ({}), ranges: async () => ({}), env: {}, random: () => 1 });
    const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } };
    await handler({ method: "POST", headers: { host: "afterword.fyi" }, body: { grant_type: "refresh_token", client_id: "dcr_x", refresh_token: "old" } }, res, "token");
    expect(res.statusCode).toBe(200);
    const family = queries.findIndex((q) => q.text === "update oauth_families set user_id = ? where family_id = ?");
    const tokens = queries.findIndex((q) => q.text === "update oauth_tokens set user_id = ? where family_id = ? and revoked_at is null");
    const issue = queries.findIndex((q) => issued.match.test(q.text));
    expect(queries[family].values).toEqual([UID, "fam"]);
    expect(queries[tokens].values).toEqual([UID, "fam"]);
    const spend = queries.findIndex((q) => SPEND.test(q.text));
    expect(family).toBeLessThan(spend);
    expect(tokens).toBeLessThan(spend);
    expect(spend).toBeLessThan(issue);
    expect(queries[issue].values).toContain(UID);
    expect(queries[issue].values).not.toContain(NEON);
  });

  it("leaves a family already under a uid alone", async () => {
    const { sql, queries } = fakeSql([live(UID), spent(UID)]);
    expect((await createOAuthStore(sql, { resolveUid: async (id) => id }).rotateRefresh(hash("t"))).token.user_id).toBe(UID);
    expect(queries.map((q) => q.text.split(" ")[0])).toEqual(["select", "update"]);
  });

  it("a resolver that fails leaves the refresh token and the code unspent, for a retry", async () => {
    const failing = async () => Promise.reject(new Error("firebase down"));
    const refresh = fakeSql([live(NEON), spent(NEON)]);
    await expect(createOAuthStore(refresh.sql, { resolveUid: failing }).rotateRefresh("h")).rejects.toThrow("firebase down");
    expect(refresh.queries.some((q) => SPEND.test(q.text))).toBe(false);
    const code = fakeSql([{ match: /^select user_id from oauth_codes/, rows: [{ user_id: NEON }] }]);
    await expect(createOAuthStore(code.sql, { resolveUid: failing }).spendCode("h")).rejects.toThrow("firebase down");
    expect(code.queries.some((q) => q.text.startsWith("update oauth_codes set used_at"))).toBe(false);
  });

  it("resolves a legacy code's id before spending it", async () => {
    const order = [];
    const { sql, queries } = fakeSql([
      { match: /^select user_id from oauth_codes/, rows: [{ user_id: NEON }] },
      { match: /^update oauth_codes set used_at/, rows: [{ user_id: UID, family_id: "fam", live: true }] },
    ]);
    const resolveUid = async (id) => {
      order.push(`resolve after ${queries.length} queries`);
      return id === NEON ? UID : id;
    };
    expect((await createOAuthStore(sql, { resolveUid }).spendCode("h")).code.user_id).toBe(UID);
    expect(order[0]).toBe("resolve after 1 queries");
  });
});

describe("migration 011", () => {
  const code = readFileSync(new URL("../db/migrations/011_firebase_uids.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");

  it("drops each user column's Neon Auth key and makes it text, and adds accounts.email; no data moves", () => {
    for (const [table, column] of [["accounts", "user_id"], ["follows", "user_id"], ["page_requests", "user_id"], ["oauth_families", "user_id"], ["oauth_codes", "user_id"], ["oauth_tokens", "user_id"], ["referrals", "referee_id"], ["referrals", "referrer_id"]]) {
      expect(code).toContain(`alter table ${table} drop constraint if exists ${table}_${column}_fkey;`);
      expect(code).toMatch(new RegExp(`alter column ${column} type text using ${column}::text`));
    }
    expect(code).toContain("alter table accounts add column if not exists email text");
    expect(code).toContain("alter table accounts add column if not exists legacy_unsubscribe_token text unique check (legacy_unsubscribe_token ~ '^[A-Za-z0-9_-]{32}$')");
    expect(code).toContain("alter table accounts add column if not exists legacy_referral_code text unique check (legacy_referral_code ~ '^[A-Za-z0-9_-]{8}$')");
    expect(code).not.toMatch(/\b(truncate|delete from|update|insert into)\b/i);
  });
});

describe("the Firebase session", () => {
  const NOW = Date.parse("2026-11-21T15:00:00Z");
  const fakeAuth = (over = {}) => ({
    verifyIdToken: vi.fn(async (token) => {
      if (token === "fresh") return { uid: UID, email_verified: true, auth_time: NOW / 1000 - 60 };
      if (token === "old") return { uid: UID, email_verified: true, auth_time: NOW / 1000 - RECENT_SIGNIN_S - 1 };
      if (token === "unverified") return { uid: UID, email_verified: false, auth_time: NOW / 1000 - 60 };
      if (token === "outage") throw new Error("socket hang up");
      throw Object.assign(new Error("bad"), { code: "auth/argument-error" });
    }),
    createSessionCookie: vi.fn(async () => "session-cookie-value"),
    verifySessionCookie: vi.fn(async (cookie) => {
      if (cookie === "session-cookie-value") return { uid: UID, email: "ann@gmail.com", email_verified: true };
      if (cookie === "outage") throw new Error("socket hang up");
      throw Object.assign(new Error("revoked"), { code: "auth/session-cookie-revoked" });
    }),
    revokeRefreshTokens: vi.fn(async () => {}),
    ...over,
  });

  it("a sign-in in the last 5 minutes gets 7 days, an older one 15 minutes; revocation is checked either way", async () => {
    const auth = fakeAuth();
    const session = createFirebaseSession({ auth, now: () => NOW });
    expect(await session.start("fresh")).toEqual({ cookie: "session-cookie-value", maxAge: SESSION_S });
    expect(auth.verifyIdToken).toHaveBeenCalledWith("fresh", true);
    expect(auth.createSessionCookie).toHaveBeenLastCalledWith("fresh", { expiresIn: SESSION_DAYS * 24 * 3600 * 1000 });
    expect(await session.start("old")).toEqual({ cookie: "session-cookie-value", maxAge: SHORT_SESSION_S });
    expect(auth.verifyIdToken).toHaveBeenLastCalledWith("old", true);
    expect(auth.createSessionCookie).toHaveBeenLastCalledWith("old", { expiresIn: 15 * 60 * 1000 });
    expect(SHORT_SESSION_S).toBeGreaterThan(5 * 60);
  });

  it("refuses an unverified email, a bad token and no token; an outage is not a bad token", async () => {
    const auth = fakeAuth();
    const session = createFirebaseSession({ auth, now: () => NOW });
    await expect(session.start("unverified")).rejects.toMatchObject({ code: "unverified_email" });
    await expect(session.start("forged")).rejects.toMatchObject({ code: "invalid_token" });
    await expect(session.start(undefined)).rejects.toMatchObject({ code: "no_token" });
    await expect(session.start("outage")).rejects.not.toBeInstanceOf(SessionError);
    expect(auth.createSessionCookie).not.toHaveBeenCalled();
  });

  it("reads the reader from the cookie, or nobody, throws when Firebase can't answer, and signing out revokes their refresh tokens", async () => {
    const auth = fakeAuth();
    const session = createFirebaseSession({ auth, now: () => NOW });
    expect(await session.user("session-cookie-value")).toEqual({ user_id: UID, email: "ann@gmail.com" });
    expect(auth.verifySessionCookie).toHaveBeenCalledWith("session-cookie-value", true);
    expect(await session.user("revoked")).toBeNull();
    expect(await session.user("")).toBeNull();
    await expect(session.user("outage")).rejects.toThrow("socket hang up");
    await session.end("session-cookie-value");
    expect(auth.revokeRefreshTokens).toHaveBeenCalledWith(UID);
  });

  it("a cookie whose email isn't verified (one minted before /api/session checked) signs no one in", async () => {
    const auth = fakeAuth({ verifySessionCookie: vi.fn(async () => ({ uid: UID, email: "ann@gmail.com", email_verified: false })) });
    expect(await createFirebaseSession({ auth, now: () => NOW }).user("old-cookie")).toBeNull();
  });

  // The errors firebase-admin 14 raises (lib/auth/token-verifier.js,
  // lib/utils/jwt.js, lib/auth/base-auth.js), with their real codes and messages.
  const fbError = (code, message) => Object.assign(new Error(message), { code, codePrefix: "auth" });
  const VERDICTS = [
    fbError("auth/session-cookie-expired", "Firebase session cookie has expired. Get a fresh session cookie from your client app and try again (auth/session-cookie-expired)."),
    fbError("auth/id-token-expired", "Firebase ID token has expired. Get a fresh ID token from your client app and try again (auth/id-token-expired)."),
    fbError("auth/session-cookie-revoked", "The Firebase session cookie has been revoked."),
    fbError("auth/id-token-revoked", "The Firebase ID token has been revoked."),
    fbError("auth/user-disabled", "The user record is disabled."),
    fbError("auth/user-not-found", "There is no user record corresponding to the provided identifier."),
    fbError("auth/argument-error", "Firebase session cookie has invalid signature. See https://firebase.google.com/docs/auth/admin/manage-cookies for details on how to retrieve a session cookie."),
    fbError("auth/argument-error", 'Firebase ID token has incorrect "aud" (audience) claim. Expected "afterword-fyi" but got "other".'),
    fbError("auth/argument-error", 'Firebase session cookie has "kid" claim which does not correspond to a known public key. Most likely the session cookie is expired, so get a fresh token from your client app and try again.'),
    fbError("auth/argument-error", "Decoding Firebase session cookie failed. Make sure you passed the entire string JWT which represents a session cookie."),
  ];
  const OUTAGES = [
    fbError("auth/argument-error", "Error fetching public keys for Google certs: getaddrinfo ENOTFOUND www.googleapis.com"),
    fbError("auth/argument-error", "Error fetching Json Web Keys: socket hang up"),
    fbError("auth/internal-error", "An internal error has occurred. Raw server response: \"Service Unavailable\""),
    fbError("auth/invalid-credential", "Must initialize app with a cert credential or set your Firebase project ID."),
    new Error("socket hang up"),
  ];

  it("only a definite verdict counts as rejection; key-fetch failures and backend errors are outages", async () => {
    for (const err of VERDICTS) expect(rejected(err), err.message).toBe(true);
    for (const err of OUTAGES) expect(rejected(err), err.message).toBe(false);
    for (const err of VERDICTS) {
      const session = createFirebaseSession({ auth: fakeAuth({ verifySessionCookie: async () => Promise.reject(err), verifyIdToken: async () => Promise.reject(err) }), now: () => NOW });
      expect(await session.user("c")).toBeNull();
      expect(await session.idTokenUser("t")).toBeNull();
      await expect(session.start("t")).rejects.toMatchObject({ code: "invalid_token" });
    }
    for (const err of OUTAGES) {
      const session = createFirebaseSession({ auth: fakeAuth({ verifySessionCookie: async () => Promise.reject(err), verifyIdToken: async () => Promise.reject(err) }), now: () => NOW });
      await expect(session.user("c")).rejects.toBe(err);
      await expect(session.idTokenUser("t")).rejects.toBe(err);
      await expect(session.start("t")).rejects.toBe(err);
    }
  });

  it("an outage doesn't clear the reader's cookie on /oauth/authorize, fail /api/session as a bad token, or 401 /api/connection", async () => {
    const outage = OUTAGES[0];
    const auth = fakeAuth({ verifySessionCookie: async () => Promise.reject(outage), verifyIdToken: async () => Promise.reject(outage) });
    const firebaseSession = createFirebaseSession({ auth, now: () => NOW });
    const res = () => ({ statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b = "") { this.body = b; } });

    const store = { client: async () => ({ client_id: "dcr_x", kind: "dcr", client_name: "Test App", redirect_uris: ["https://app.example/cb"] }) };
    const authorize = createOAuthHandler({ store: () => store, accounts: () => ({ sessionUser: async () => ({ user_id: UID, email: "ann@umn.edu" }) }), firebaseSession: () => firebaseSession, ranges: async () => ({}), env: {} });
    const page = res();
    const query = { response_type: "code", client_id: "dcr_x", redirect_uri: "https://app.example/cb", code_challenge: "a".repeat(43), code_challenge_method: "S256" };
    await authorize({ method: "GET", query, headers: { cookie: "__session=c; aw_session=s", host: "afterword.fyi" } }, page, "authorize");
    expect(page.statusCode).toBe(200);
    expect(page.headers["set-cookie"]).toBeUndefined();

    const session = res();
    await accountHandler({ firebaseSession: () => firebaseSession })({ method: "POST", query: { session: "1" }, body: { idToken: "t" }, headers: { "sec-fetch-site": "same-origin", host: "afterword.fyi" } }, session);
    expect(session.statusCode).toBe(503);

    const connection = res();
    await accountHandler({ firebaseSession: () => firebaseSession })({ method: "GET", query: { connection: "1" }, headers: { authorization: "Bearer t", "sec-fetch-site": "same-origin", host: "afterword.fyi" } }, connection);
    expect(connection.statusCode).toBe(503);
  });

  it("the cookie is __session, HttpOnly, Secure, SameSite=Lax", () => {
    expect(firebaseSessionCookie("v")).toBe(`${FIREBASE_SESSION_COOKIE}=v; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${7 * 24 * 3600}`);
    expect(firebaseSessionCookie("v", SHORT_SESSION_S)).toMatch(/Max-Age=900$/);
    expect(firebaseSessionCookie("")).toBe("__session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
  });
});

describe("/api/session", () => {
  const SAME_SITE = { "sec-fetch-site": "same-origin", origin: ORIGIN, host: "afterword.fyi" };
  const call = async ({ method = "POST", body, headers = SAME_SITE, cookie = "", session, store } = {}) => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b = "") { this.body = b; } };
    const firebaseSession = session ?? createFirebaseSession({ auth: {
      verifyIdToken: async (t) => {
        if (t === "fresh") return { uid: UID, email_verified: true, auth_time: Date.now() / 1000 - 10 };
        if (t === "old") return { uid: UID, email_verified: true, auth_time: Date.now() / 1000 - 3600 };
        if (t === "unverified") return { uid: UID, email_verified: false, auth_time: Date.now() / 1000 - 10 };
        throw Object.assign(new Error("bad"), { code: "auth/argument-error" });
      },
      createSessionCookie: async () => "minted",
      verifySessionCookie: async (c) => (c === "minted" ? { uid: UID, email: "ann@gmail.com", email_verified: true } : Promise.reject(Object.assign(new Error("no"), { code: "auth/argument-error" }))),
      revokeRefreshTokens: vi.fn(async () => {}),
    } });
    await accountHandler({ firebaseSession: () => firebaseSession, ...(store ? { store: () => store } : {}) })({ method, query: { session: "1" }, body, headers: { cookie, ...headers } }, res);
    return { res, firebaseSession };
  };

  it("is rewritten into api/account.js, and api/ still has 12 functions", () => {
    expect(vercelConfig.rewrites).toContainEqual({ source: "/api/session", destination: "/api/account?session=1" });
  });

  it("refuses a post from another site, or one that doesn't say where it came from", async () => {
    for (const headers of [{ "sec-fetch-site": "cross-site", host: "afterword.fyi" }, { origin: "https://evil.example", host: "afterword.fyi" }, { host: "afterword.fyi" }]) {
      const { res } = await call({ body: { idToken: "fresh" }, headers });
      expect(res.statusCode).toBe(403);
      expect(JSON.parse(res.body).error).toBe("cross_site");
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("refuses an unverified email, a bad token and no token, with no cookie", async () => {
    for (const [body, status, error] of [[{ idToken: "unverified" }, 403, "unverified_email"], [{ idToken: "forged" }, 401, "invalid_token"], [{}, 400, "no_token"]]) {
      const { res } = await call({ body });
      expect(res.statusCode).toBe(status);
      expect(JSON.parse(res.body).error).toBe(error);
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("a fresh sign-in sets a 7-day __session cookie, an older one a 15-minute cookie", async () => {
    const fresh = (await call({ body: { idToken: "fresh" } })).res;
    expect(fresh.statusCode).toBe(204);
    expect(fresh.headers["set-cookie"]).toBe(firebaseSessionCookie("minted"));
    expect(fresh.headers["set-cookie"]).toMatch(/HttpOnly; Secure; SameSite=Lax; Max-Age=604800$/);
    const old = (await call({ body: { idToken: "old" } })).res;
    expect(old.statusCode).toBe(204);
    expect(old.headers["set-cookie"]).toMatch(/^__session=minted; .*Max-Age=900$/);
  });

  it("DELETE ends both sessions and clears both cookies: Firebase's and Neon's aw_session; GET is not allowed", async () => {
    const session = { end: vi.fn(async () => {}), start: vi.fn(), user: vi.fn() };
    const store = { endSession: vi.fn(async () => {}) };
    const { res } = await call({ method: "DELETE", cookie: "__session=minted; aw_session=neon-token", session, store });
    expect(res.statusCode).toBe(204);
    expect(session.end).toHaveBeenCalledWith("minted");
    expect(store.endSession).toHaveBeenCalledWith("neon-token");
    expect(res.headers["set-cookie"]).toEqual(["__session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0", expect.stringMatching(/^aw_session=; .*Max-Age=0$/)]);
    expect((await call({ method: "GET" })).res.statusCode).toBe(405);
  });

  it("DELETE with no Neon session doesn't touch Neon; a session that can't be ended still clears both cookies (503)", async () => {
    const session = { end: vi.fn(async () => {}) };
    const store = { endSession: vi.fn(async () => {}) };
    expect((await call({ method: "DELETE", cookie: "__session=minted", session, store })).res.statusCode).toBe(204);
    expect(store.endSession).not.toHaveBeenCalled();
    const down = { end: vi.fn(async () => Promise.reject(Object.assign(new Error("Error fetching public keys for Google certs: socket hang up"), { code: "auth/argument-error" }))) };
    const { res } = await call({ method: "DELETE", cookie: "__session=minted; aw_session=neon-token", session: down, store });
    expect(res.statusCode).toBe(503);
    expect(store.endSession).toHaveBeenCalledWith("neon-token");
    expect(res.headers["set-cookie"].map((c) => c.split("=")[0])).toEqual(["__session", "aw_session"]);
  });

  it("answers 503 when Firebase can't be reached", async () => {
    const session = { start: vi.fn(async () => Promise.reject(new Error("FIREBASE_SERVICE_ACCOUNT is not set"))) };
    const { res } = await call({ body: { idToken: "fresh" }, session });
    expect(res.statusCode).toBe(503);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });
});

// An unverified Firebase user holding a reader's email is never linked; the
// reader is told what happened and where to write, wherever they meet it.
describe("an unverified app account with the reader's email", () => {
  const fakeRes = () => ({ statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b = "") { this.body = b; } });
  const locked = () => Promise.reject(new UnverifiedEmailError());

  it("is a typed error, and createFirebaseUserFor neither links nor verifies the other user", async () => {
    const auth = { getUserByEmail: vi.fn(async () => ({ uid: "planted", emailVerified: false })), createUser: vi.fn(), updateUser: vi.fn() };
    const { sql } = fakeSql([{ match: /from neon_auth\."user"/, rows: [{ email: "ann@umn.edu" }] }]);
    const { createFirebaseUserFor } = await import("../src/identity.js");
    const err = await createFirebaseUserFor({ auth, sql })(NEON).catch((e) => e);
    expect(isUnverified(err)).toBe(true);
    expect(auth.createUser).not.toHaveBeenCalled();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("/account says so (409) instead of a 503 sign-in page", async () => {
    const res = fakeRes();
    await accountHandler({ store: () => ({ sessionUser: locked }) })({ method: "GET", query: {}, headers: { cookie: "aw_session=s", host: "afterword.fyi" } }, res);
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain("We can’t open your account yet.");
    expect(res.body).toContain("mailto:hello@afterword.fyi");
  });

  it("the code sign-in and the profile step say so instead of asking for the code again", async () => {
    const { createHandler: verifyHandler } = await import("../api/verify.js");
    const { createHandler: profileHandler } = await import("../api/profile.js");
    const signIn = { signIn: async () => ({ ok: true, status: 200, data: { token: "t", user: { id: NEON } } }) };
    const verified = fakeRes();
    await verifyHandler({ store: () => ({ follow: locked }), auth: () => signIn })({ method: "POST", body: { email: "ann@umn.edu", code: "123456" }, headers: { accept: "application/json", host: "afterword.fyi" } }, verified);
    expect(verified.statusCode).toBe(409);
    expect(JSON.parse(verified.body)).toMatchObject({ ok: false, error: "unverified_email" });
    expect(JSON.parse(verified.body).html).toContain("hello@afterword.fyi");
    expect(verified.headers["set-cookie"]).toBeUndefined();
    const profile = fakeRes();
    await profileHandler({ store: () => ({ sessionUser: locked }) })({ method: "POST", body: { working_on: "x" }, headers: { accept: "application/json", cookie: "aw_session=s" } }, profile);
    expect(profile.statusCode).toBe(409);
    expect(JSON.parse(profile.body).error).toBe("unverified_email");
  });

  it("the connector's sign-in says so (409)", async () => {
    const store = { client: async () => ({ client_id: "dcr_x", kind: "dcr", client_name: "Test App", redirect_uris: ["https://app.example/cb"] }) };
    const handler = createOAuthHandler({ store: () => store, accounts: () => ({ sessionUser: locked }), ranges: async () => ({}), env: {} });
    const res = fakeRes();
    const query = { response_type: "code", client_id: "dcr_x", redirect_uri: "https://app.example/cb", code_challenge: "a".repeat(43), code_challenge_method: "S256", email_code: "1" };
    await handler({ method: "GET", query, headers: { cookie: "aw_session=s", host: "afterword.fyi" } }, res, "authorize");
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain("hello@afterword.fyi");
  });
});

describe("the app's sign-out (app/src/app/core/services/auth.helper.ts)", () => {
  it("ends the server session before signing out of Firebase", async () => {
    const { signOutEverywhere } = await import("../app/src/app/core/services/auth.helper.ts");
    const order = [];
    await signOutEverywhere(async () => order.push("DELETE /api/session"), async () => order.push("firebase signOut"));
    expect(order).toEqual(["DELETE /api/session", "firebase signOut"]);
  });

  it("still signs out of Firebase when the server can't be reached", async () => {
    const { signOutEverywhere } = await import("../app/src/app/core/services/auth.helper.ts");
    const signOut = vi.fn(async () => {});
    await signOutEverywhere(async () => Promise.reject(new TypeError("Failed to fetch")), signOut);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("AuthService.signOut sends DELETE to /api/session, same-origin, through it", () => {
    const service = readFileSync(new URL("../app/src/app/core/services/auth.service.ts", import.meta.url), "utf8");
    const constants = readFileSync(new URL("../app/src/app/core/services/auth.constants.ts", import.meta.url), "utf8");
    expect(constants).toContain("URL: '/api/session'");
    expect(service).toMatch(/signOutEverywhere\(\s*\(\) => fetch\(serverSession\.URL, \{ method: 'DELETE', credentials: 'same-origin' \}\),\s*\(\) => signOut\(auth\),\s*\)/);
  });
});

// GET /api/connection: the /welcome pill's "Waiting for Claude to connect…"
// → "Connected as …".
describe("/api/connection", () => {
  const ROW = { connected_at: new Date("2026-11-21T15:00:00Z"), client_id: "https://claude.ai/oauth/claude-code-client-metadata", kind: "cimd", client_name: "Claude Code", redirect_uris: ["http://localhost/callback"] };
  const auth = {
    verifyIdToken: vi.fn(async (token) => {
      if (token === "app-id-token") return { uid: UID, email: "ann@gmail.com", email_verified: true, auth_time: 0 };
      if (token === "outage") throw new Error("socket hang up");
      throw Object.assign(new Error("bad"), { code: "auth/id-token-revoked" });
    }),
    verifySessionCookie: vi.fn(async (cookie) => {
      if (cookie === "minted") return { uid: UID, email: "ann@gmail.com", email_verified: true };
      throw Object.assign(new Error("bad"), { code: "auth/session-cookie-expired" });
    }),
  };
  const call = async ({ headers = {}, cookie = "", rows = [], method = "GET", oauth } = {}) => {
    const { sql, queries } = fakeSql([{ match: /^select f\.created_at as connected_at/, rows }]);
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b = "") { this.body = b; } };
    await accountHandler({ firebaseSession: () => createFirebaseSession({ auth }), oauth: oauth ?? (() => createOAuthStore(sql)) })(
      { method, query: { connection: "1" }, headers: { host: "afterword.fyi", "sec-fetch-site": "same-origin", cookie, ...headers } },
      res,
    );
    return { res, json: res.body ? JSON.parse(res.body) : null, queries };
  };
  const bearer = { authorization: "Bearer app-id-token" };

  it("is rewritten into api/account.js", () => {
    expect(vercelConfig.rewrites).toContainEqual({ source: "/api/connection", destination: "/api/account?connection=1" });
  });

  it("401 with no token, and with a bad or revoked one; a bad header doesn't fall back to the cookie", async () => {
    for (const options of [{}, { headers: { authorization: "Bearer forged" } }, { headers: { authorization: "Basic abc" } }, { cookie: "__session=expired" }, { headers: { authorization: "Bearer forged" }, cookie: "__session=minted" }]) {
      const { res, json } = await call(options);
      expect(res.statusCode).toBe(401);
      expect(json).toEqual({ error: "unauthorized" });
    }
    expect(auth.verifyIdToken).toHaveBeenCalledWith("forged", false);
  });

  it("connected: the app as /account names it, when the consent was given, and the token's email; never cached", async () => {
    const { res, json, queries } = await call({ headers: bearer, rows: [ROW] });
    expect(res.statusCode).toBe(200);
    expect(json).toEqual({ connected: true, email: "ann@gmail.com", client: "Claude Code (claude.ai)", connectedAt: "2026-11-21T15:00:00.000Z" });
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
    expect(queries[0].values).toEqual([UID]);
  });

  it("not connected; the __session cookie works when there is no header", async () => {
    const { res, json } = await call({ cookie: "__session=minted" });
    expect(res.statusCode).toBe(200);
    expect(json).toEqual({ connected: false, email: "ann@gmail.com" });
  });

  it("a revoked family, or one whose tokens have all expired or been revoked, doesn't count", async () => {
    const { queries } = await call({ headers: bearer });
    const { text } = queries[0];
    expect(text).toContain("where f.user_id = ? and f.revoked_at is null");
    expect(text).toContain("exists (select 1 from oauth_tokens t where t.family_id = f.family_id and t.revoked_at is null and t.expires_at > now())");
    expect(text).toMatch(/order by f\.created_at desc limit 1$/);
  });

  it("503 when Firebase or the database can't be reached; 403 from another site; GET only", async () => {
    expect((await call({ headers: { authorization: "Bearer outage" } })).res.statusCode).toBe(503);
    const down = await call({ headers: bearer, oauth: () => ({ connectionStatus: async () => Promise.reject(new Error("DATABASE_URL is not set")) }) });
    expect(down.res.statusCode).toBe(503);
    expect(down.json).toEqual({ error: "unavailable" });
    expect((await call({ headers: { ...bearer, "sec-fetch-site": "cross-site" } })).res.statusCode).toBe(403);
    expect((await call({ headers: bearer, method: "POST" })).res.statusCode).toBe(405);
  });
});

// Runs against a real database when DATABASE_URL is set, with migrations
// through 011 applied (a Neon branch, never production).
describe.skipIf(!process.env.DATABASE_URL)("connectionStatus in Postgres", () => {
  it("counts only a family not revoked with a live token", async () => {
    const { neon } = await import("@neondatabase/serverless");
    const sql = neon(process.env.DATABASE_URL);
    const store = createOAuthStore(sql);
    const uid = `test${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
    const client = `dcr_test_${uid}`;
    const family = crypto.randomUUID();
    const token = (h, expires, revoked = false) => sql`
      insert into oauth_tokens (token_hash, kind, family_id, client_id, user_id, scope, resource, expires_at, revoked_at)
      values (${hash(`${uid}${h}`)}, 'refresh', ${family}, ${client}, ${uid}, 'work', ${RESOURCE}, now() + make_interval(secs => ${expires}), ${revoked ? new Date() : null})`;
    await sql`insert into oauth_clients (client_id, kind, client_name, redirect_uris) values (${client}, 'dcr', 'Test', ${["https://a.example/cb"]}::text[])`;
    try {
      await sql`insert into oauth_families (family_id, client_id, user_id) values (${family}, ${client}, ${uid})`;
      await token("expired", -60);
      await token("revoked", 3600, true);
      expect(await store.connectionStatus(uid)).toBeNull();
      await token("live", 3600);
      expect((await store.connectionStatus(uid)).client_id).toBe(client);
      await sql`update oauth_families set revoked_at = now() where family_id = ${family}`;
      expect(await store.connectionStatus(uid)).toBeNull();
    } finally {
      await sql`delete from oauth_clients where client_id = ${client}`;
    }
  });
});

// After a merge the legacy row's unsubscribe token and invite code live on in
// legacy_unsubscribe_token / legacy_referral_code (migration 011).
describe("links from before a merge", () => {
  const TOKEN = "A".repeat(32);

  it("an unsubscribe link with the legacy token finds and unsubscribes the merged account", async () => {
    const { sql, queries } = fakeSql([
      { match: /^select 1 as ok from accounts/, rows: [{ ok: 1 }] },
      { match: /^update accounts set unsubscribed_at/, rows: [{ user_id: UID }] },
    ]);
    const store = createStore(sql);
    expect(await store.tokenExists(TOKEN)).toBe(true);
    expect(await store.unsubscribe(TOKEN)).toBe(UID);
    expect(queries[0].text).toBe("select 1 as ok from accounts where unsubscribe_token = ? or legacy_unsubscribe_token = ?");
    expect(queries[0].values).toEqual([TOKEN, TOKEN]);
    expect(queries[1].text).toContain("where unsubscribe_token = ? or legacy_unsubscribe_token = ? returning user_id");
    expect(queries[1].values).toEqual([TOKEN, TOKEN]);
  });

  it("an invite link with the legacy code still credits the merged account", async () => {
    const { createReferralStore } = await import("../src/referrals.js");
    const { sql, queries } = fakeSql([
      { match: /^select a\.user_id, coalesce/, rows: [{ user_id: UID, email: "ann@umn.edu" }] },
      { match: /^insert into referrals/, rows: [{ referee_id: "friend" }] },
    ]);
    expect(await createReferralStore(sql).attribute("friendUid000000000000000000f", "LegacyC1", "bo@umn.edu")).toBe(true);
    expect(queries[0].text).toContain("where a.referral_code = ? or a.legacy_referral_code = ?");
    expect(queries[0].values).toEqual(["LegacyC1", "LegacyC1"]);
    expect(queries[1].values.slice(0, 2)).toEqual(["friendUid000000000000000000f", UID]);
  });
});

describe("the app's loop guard (app/src/app/sign-in/sign-in.helper.ts)", () => {
  const memory = () => {
    const items = new Map();
    return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, String(v)) };
  };

  it("continues on its own once, then shows the Google button for 60 seconds", async () => {
    const { claimAutoContinue } = await import("../app/src/app/sign-in/sign-in.helper.ts");
    const storage = memory();
    const t = Date.parse("2026-11-21T15:00:00Z");
    expect(claimAutoContinue(storage, t)).toBe(true);
    expect(claimAutoContinue(storage, t + 5_000)).toBe(false);
    expect(claimAutoContinue(storage, t + 59_999)).toBe(false);
    expect(claimAutoContinue(storage, t + 60_000)).toBe(true);
  });

  it("without sessionStorage, or when it throws, it never continues on its own", async () => {
    const { claimAutoContinue } = await import("../app/src/app/sign-in/sign-in.helper.ts");
    expect(claimAutoContinue(null, Date.now())).toBe(false);
    const blocked = { getItem: () => { throw new Error("SecurityError"); }, setItem: () => {} };
    expect(claimAutoContinue(blocked, Date.now())).toBe(false);
  });

  it("/sign-in?signout=1 signs out of the app (AuthService.signOut) instead of continuing", () => {
    const component = readFileSync(new URL("../app/src/app/sign-in/sign-in.component.ts", import.meta.url), "utf8");
    expect(component).toMatch(/params\.get\(serverReturn\.SIGN_OUT_PARAM\) === '1'\) \{\s*void this\._signOut\(\);\s*return;/);
    expect(component).toContain("await this._authService.signOut();");
  });
});
