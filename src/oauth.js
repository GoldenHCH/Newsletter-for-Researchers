import crypto from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { hash } from "./accounts.js";

// The connector's own small OAuth 2.1 authorization server, Phase 1 of
// docs/designs/reader-work-connector.md ("Auth"). Neon Auth only says who the
// reader is (the aw_session cookie); this issues the tokens Claude and ChatGPT
// send to /mcp. src/oauthServer.js is the HTTP side; this file holds the
// rules and the storage (db/migrations/008_connector.sql).
//
// - Clients: a Client ID Metadata Document (CIMD) fetched from an allowlisted
//   host, or Dynamic Client Registration (DCR), shown as "Unverified app".
// - Redirect URIs match exactly, except loopback, where the port is ignored
//   (RFC 8252 7.3; Claude Code binds a new port each session).
// - PKCE S256 is required. Codes last 60 seconds and are spent on first use.
// - Access tokens last an hour, refresh tokens 30 days and rotate on use;
//   reusing a spent refresh token, or a spent code, revokes the whole family.
// - Codes and tokens are random 32 bytes stored only as SHA-256 hashes.

export const PRODUCTION_ORIGIN = "https://afterword.fyi";
export const WORK_SCOPE = "work";
export const SCOPES = [WORK_SCOPE, "offline_access"];
export const CIMD_HOSTS = ["claude.ai", "chatgpt.com"];
export const CODE_TTL_S = 60;
export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_S = 30 * 24 * 3600;
export const CIMD_TIMEOUT_MS = 3000;
export const CIMD_MAX_BYTES = 64 * 1024;
export const CIMD_TTL_MS = 24 * 3600 * 1000;
// DCR registrations an hour from one IP; a known assistant address (OpenAI's
// or Anthropic's ranges, src/callers.js) serves many readers.
export const DCR_PER_HOUR = 10;
export const DCR_ASSISTANT_PER_HOUR = 200;
const MAX_URI = 512;
const MAX_REDIRECTS = 10;
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

// Where this deployment's connector lives: https://afterword.fyi in
// production. CONNECTOR_ORIGIN overrides it (local testing); a Vercel preview
// uses its own *.vercel.app host, so the whole flow can be tried on a preview
// deployment with a preview Neon branch. Vercel routes by host, so on a
// preview the Host header can only be one of that deployment's own names.
export function connectorOrigin(req, env = process.env) {
  if (env.CONNECTOR_ORIGIN) return env.CONNECTOR_ORIGIN.replace(/\/+$/, "");
  const host = String(req?.headers?.host ?? "").toLowerCase();
  if (env.VERCEL_ENV === "preview" && /^[a-z0-9-]+\.vercel\.app$/.test(host)) return `https://${host}`;
  return PRODUCTION_ORIGIN;
}

export const resourceUrl = (origin) => `${origin}/mcp`;
export const resourceMetadataUrl = (origin) => `${origin}/.well-known/oauth-protected-resource`;

// RFC 9728.
export function protectedResourceMetadata(origin) {
  return {
    resource: resourceUrl(origin),
    authorization_servers: [origin],
    scopes_supported: SCOPES,
    bearer_methods_supported: ["header"],
    resource_name: "Afterword",
  };
}

// RFC 8414. Claude picks CIMD only with both client_id_metadata_document_supported
// and "none" here; ChatGPT rejects a response without iss once
// authorization_response_iss_parameter_supported is true.
export function authorizationServerMetadata(origin) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    scopes_supported: SCOPES,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

// The challenge on a 401 from /mcp, and in ChatGPT's _meta["mcp/www_authenticate"].
// A missing token carries no error code (RFC 6750 3.1); an expired, revoked
// or wrong-audience one says invalid_token.
export function wwwAuthenticate(origin, { error = null, description = null } = {}) {
  const parts = [error && `error="${error}"`, description && `error_description="${description}"`];
  parts.push(`resource_metadata="${resourceMetadataUrl(origin)}"`, `scope="${WORK_SCOPE}"`);
  return `Bearer ${parts.filter(Boolean).join(", ")}`;
}

export function bearerToken(req) {
  const match = /^Bearer\s+([A-Za-z0-9\-._~+/]+=*)\s*$/i.exec(String(req.headers?.authorization ?? ""));
  return match ? match[1] : null;
}

export const newSecret = () => crypto.randomBytes(32).toString("base64url");

export function pkceMatches(verifier, challenge) {
  if (typeof verifier !== "string" || !VERIFIER.test(verifier) || !CHALLENGE.test(String(challenge))) return false;
  const computed = crypto.createHash("sha256").update(verifier).digest("base64url");
  return crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(challenge));
}

export const isChallenge = (value) => CHALLENGE.test(String(value ?? ""));

// The scope to grant, or null if anything outside SCOPES was asked for. No
// scope means work; work is always granted, since it's the only thing this
// server does, and the consent page says so.
export function grantScope(value) {
  const asked = String(value ?? "").split(" ").filter(Boolean);
  if (asked.some((s) => !SCOPES.includes(s))) return null;
  return SCOPES.filter((s) => s === WORK_SCOPE || asked.includes(s)).join(" ");
}

// True when every scope in `asked` is in `granted` (a refresh may narrow, never widen).
export function withinScope(asked, granted) {
  const have = new Set(String(granted).split(" "));
  return String(asked ?? "").split(" ").filter(Boolean).every((s) => have.has(s));
}

function parseUri(value) {
  if (typeof value !== "string" || !value || value.length > MAX_URI) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash || value.includes("#")) return null;
    return url;
  } catch {
    return null;
  }
}

const loopback = (url) => url?.protocol === "http:" && LOOPBACK.has(url.hostname);

// A redirect URI an app may register: https anywhere, or http on loopback.
// No fragments, no user:password@, no custom schemes.
export function isRedirectUri(value) {
  const url = parseUri(value);
  return Boolean(url && (url.protocol === "https:" || loopback(url)));
}

// The requested redirect_uri against the app's registered list: an exact
// string match, or for loopback the same host, path and query on any port.
export function redirectMatches(registered, requested) {
  if (!isRedirectUri(requested)) return false;
  if (registered.includes(requested)) return true;
  const want = parseUri(requested);
  if (!loopback(want)) return false;
  return registered.some((uri) => {
    const have = parseUri(uri);
    return loopback(have) && have.hostname === want.hostname && have.pathname === want.pathname && have.search === want.search;
  });
}

export const onlyLoopback = (uris) => uris.length > 0 && uris.every((uri) => loopback(parseUri(uri)));
export const hostOf = (uri) => parseUri(uri)?.host ?? "";

// A CIMD client_id we may fetch: an https URL on an allowlisted host, no port,
// no credentials, a real path, written exactly as the URL parser would write
// it (so "https://claude.ai./x" or "HTTPS://Claude.ai/x" can't slip past).
// The allowlist is the SSRF guard: we never fetch any other host.
export function cimdUrl(clientId) {
  const url = parseUri(clientId);
  if (!url || url.protocol !== "https:" || url.port || url.pathname === "/" || url.href !== clientId) return null;
  return CIMD_HOSTS.includes(url.hostname) ? url : null;
}

export const looksLikeUrl = (clientId) => /^https?:\/\//i.test(String(clientId ?? ""));

const clean = (s, n) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, n);

// Checks a fetched metadata document. It must name itself, list 1 to 10
// redirect URIs we accept, and let the app sign in as a public client.
// ChatGPT's prefers private_key_jwt but lists "none" among the methods it
// supports, and picks from the overlap with ours.
export function parseClientMetadata(doc, clientId) {
  if (!doc || typeof doc !== "object") throw new Error("not a JSON object");
  if (doc.client_id !== clientId) throw new Error("client_id doesn't match its URL");
  const uris = doc.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > MAX_REDIRECTS || !uris.every(isRedirectUri)) throw new Error("bad redirect_uris");
  const methods = doc.token_endpoint_auth_methods_supported;
  const publicClient = Array.isArray(methods) ? methods.includes("none") : (doc.token_endpoint_auth_method ?? "none") === "none";
  if (!publicClient) throw new Error("not a public client");
  return { client_id: clientId, client_name: clean(doc.client_name, 100) || new URL(clientId).hostname, redirect_uris: uris };
}

async function readCapped(res, max) {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Error(`metadata over ${max} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// Fetches a client's metadata document: allowlisted host only, no redirects
// followed, 3 seconds, 64 KB.
export async function fetchClientMetadata(clientId, { fetchImpl = fetch } = {}) {
  if (!cimdUrl(clientId)) throw new Error("client_id host is not on the allowlist");
  const res = await fetchImpl(clientId, { redirect: "error", headers: { accept: "application/json" }, signal: AbortSignal.timeout(CIMD_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`metadata ${res.status}`);
  if (Number(res.headers.get("content-length")) > CIMD_MAX_BYTES) throw new Error(`metadata over ${CIMD_MAX_BYTES} bytes`);
  const text = await readCapped(res, CIMD_MAX_BYTES);
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error("metadata isn't JSON");
  }
  return parseClientMetadata(doc, clientId);
}

// What a DCR request asks for, or { error } in RFC 7591 terms. Public clients
// only: we have no client secrets to issue or check.
export function parseRegistration(body) {
  const uris = body?.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > MAX_REDIRECTS || !uris.every(isRedirectUri)) {
    return { error: "invalid_redirect_uri", description: "redirect_uris must be 1 to 10 https URLs, or http URLs on localhost or 127.0.0.1, without fragments" };
  }
  const method = body.token_endpoint_auth_method ?? "none";
  if (method !== "none") return { error: "invalid_client_metadata", description: "token_endpoint_auth_method must be none: this server registers public clients only" };
  const grants = body.grant_types ?? ["authorization_code", "refresh_token"];
  if (!Array.isArray(grants) || grants.some((g) => !["authorization_code", "refresh_token"].includes(g))) {
    return { error: "invalid_client_metadata", description: "grant_types may only be authorization_code and refresh_token" };
  }
  const responses = body.response_types ?? ["code"];
  if (!Array.isArray(responses) || responses.some((r) => r !== "code")) return { error: "invalid_client_metadata", description: "response_types may only be code" };
  return { client_name: clean(body.client_name, 100) || null, redirect_uris: [...new Set(uris)], grant_types: grants, response_types: responses };
}

export const newClientId = () => `dcr_${crypto.randomBytes(18).toString("base64url")}`;

// Only same-origin authorize paths may come back after sign-in, so return_to
// can't send a reader anywhere else (an open redirect).
export function safeReturnTo(value) {
  if (typeof value !== "string" || value.length > 4096 || !value.startsWith("/oauth/authorize?")) return null;
  if (/[\s\\\u0000-\u001f\u007f]/.test(value)) return null;
  try {
    const url = new URL(value, PRODUCTION_ORIGIN);
    if (url.origin !== PRODUCTION_ORIGIN || url.pathname !== "/oauth/authorize") return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

// --- Postgres (db/migrations/008_connector.sql) ---

export function createOAuthStore(sql) {
  // Revokes every token in a family, for a spent code or refresh token used again.
  const revokeFamily = (familyId) => sql`update oauth_tokens set revoked_at = now() where family_id = ${familyId} and revoked_at is null`;

  return {
    revokeFamily,

    async client(clientId) {
      const [row] = await sql`
        select client_id, kind, client_name, redirect_uris, fetched_at from oauth_clients where client_id = ${clientId}`;
      return row ?? null;
    },

    async saveCimdClient({ client_id, client_name, redirect_uris }, metadata) {
      await sql`
        insert into oauth_clients (client_id, kind, client_name, redirect_uris, metadata, fetched_at)
        values (${client_id}, 'cimd', ${client_name}, ${redirect_uris}::text[], ${JSON.stringify(metadata ?? {})}::jsonb, now())
        on conflict (client_id) do update
          set client_name = excluded.client_name, redirect_uris = excluded.redirect_uris, metadata = excluded.metadata, fetched_at = now()
          where oauth_clients.kind = 'cimd'`;
    },

    // Registers a DCR client unless this IP has registered `limit` in the last
    // hour. Registrations nobody finished, 30 days on, are deleted.
    async registerClient({ client_id, client_name, redirect_uris, metadata, ip, limit }) {
      const ipHash = hash(ip);
      await sql`
        delete from oauth_clients c where c.kind = 'dcr' and c.created_at < now() - interval '30 days'
          and not exists (select 1 from oauth_tokens t where t.client_id = c.client_id and t.expires_at > now())`;
      const [counts] = await sql`
        select count(*)::int as n from oauth_clients
        where kind = 'dcr' and ip_hash = ${ipHash} and created_at > now() - interval '1 hour'`;
      if (counts.n >= limit) return { limited: true };
      await sql`
        insert into oauth_clients (client_id, kind, client_name, redirect_uris, metadata, ip_hash)
        values (${client_id}, 'dcr', ${client_name}, ${redirect_uris}::text[], ${JSON.stringify(metadata ?? {})}::jsonb, ${ipHash})`;
      return { limited: false };
    },

    async createCode({ codeHash, clientId, userId, familyId, redirectUri, codeChallenge, scope, resource }) {
      await sql`
        insert into oauth_codes (code_hash, client_id, user_id, family_id, redirect_uri, code_challenge, scope, resource, expires_at)
        values (${codeHash}, ${clientId}, ${userId}, ${familyId}, ${redirectUri}, ${codeChallenge}, ${scope}, ${resource},
                now() + make_interval(secs => ${CODE_TTL_S}))`;
    },

    // Spends a code in one statement, so two requests can't both use it.
    // { code } when it was unspent (live says whether it was still in its 60
    // seconds), { reused: true } when it was already spent (its family is
    // revoked), {} when it never existed.
    async spendCode(codeHash) {
      const [code] = await sql`
        update oauth_codes set used_at = now() where code_hash = ${codeHash} and used_at is null
        returning client_id, user_id, family_id, redirect_uri, code_challenge, scope, resource, expires_at > now() as live`;
      if (code) return { code };
      const [spent] = await sql`select family_id from oauth_codes where code_hash = ${codeHash}`;
      if (!spent) return {};
      await revokeFamily(spent.family_id);
      return { reused: true };
    },

    async issueTokens({ familyId, clientId, userId, scope, resource, accessHash, refreshHash }) {
      await sql`
        insert into oauth_tokens (token_hash, kind, family_id, client_id, user_id, scope, resource, expires_at) values
          (${accessHash}, 'access', ${familyId}, ${clientId}, ${userId}, ${scope}, ${resource}, now() + make_interval(secs => ${ACCESS_TTL_S})),
          (${refreshHash}, 'refresh', ${familyId}, ${clientId}, ${userId}, ${scope}, ${resource}, now() + make_interval(secs => ${REFRESH_TTL_S}))`;
    },

    // Spends a refresh token in one statement. { token } when it was live;
    // { reused: true } when it was already spent or revoked (the family is
    // revoked: someone else may hold a copy); {} when unknown or expired.
    async rotateRefresh(tokenHash) {
      const [token] = await sql`
        update oauth_tokens set revoked_at = now(), last_used_at = now()
        where token_hash = ${tokenHash} and kind = 'refresh' and revoked_at is null and expires_at > now()
        returning family_id, client_id, user_id, scope, resource`;
      if (token) return { token };
      const [spent] = await sql`
        select family_id from oauth_tokens where token_hash = ${tokenHash} and kind = 'refresh' and revoked_at is not null`;
      if (!spent) return {};
      await revokeFamily(spent.family_id);
      return { reused: true };
    },

    // Codes and tokens 7 days past expiry.
    async purgeExpired() {
      await sql`delete from oauth_codes where expires_at < now() - interval '7 days'`;
      await sql`delete from oauth_tokens where expires_at < now() - interval '7 days'`;
    },

    // The live access token's reader and audience, or null.
    async accessToken(tokenHash) {
      const [row] = await sql`
        update oauth_tokens set last_used_at = now()
        where token_hash = ${tokenHash} and kind = 'access' and revoked_at is null and expires_at > now()
        returning user_id, client_id, scope, resource`;
      return row ?? null;
    },

    // The apps connected to a reader's account: those holding a live token.
    async connections(userId) {
      return sql`
        select c.client_id, c.kind, c.client_name, c.redirect_uris,
               min(t.created_at) as connected_at, max(t.last_used_at) as last_used_at
        from oauth_tokens t join oauth_clients c on c.client_id = t.client_id
        where t.user_id = ${userId} and t.revoked_at is null and t.expires_at > now()
        group by c.client_id, c.kind, c.client_name, c.redirect_uris
        order by min(t.created_at)`;
    },

    // Disconnect: revokes every token this app holds for the reader, every
    // family, and spends any code not yet exchanged.
    async disconnect(userId, clientId) {
      await sql`update oauth_codes set used_at = now() where user_id = ${userId} and client_id = ${clientId} and used_at is null`;
      const rows = await sql`
        update oauth_tokens set revoked_at = now()
        where user_id = ${userId} and client_id = ${clientId} and revoked_at is null
        returning 1 as ok`;
      return rows.length;
    },
  };
}

export function defaultOAuthStore(env = process.env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  return createOAuthStore(neon(env.DATABASE_URL));
}
