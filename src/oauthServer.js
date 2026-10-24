import crypto from "node:crypto";
import { SESSION_COOKIE, clientIp, defaultStore, hash, readBody, readCookie, redirect, sameOriginPost, send } from "./accounts.js";
import { defaultRanges, identify } from "./callers.js";
import {
  ACCESS_TTL_S,
  CIMD_TTL_MS,
  DCR_ASSISTANT_PER_HOUR,
  DCR_PER_HOUR,
  authorizationServerMetadata,
  cimdUrl,
  connectorOrigin,
  defaultOAuthStore,
  fetchClientMetadata,
  grantScope,
  isChallenge,
  looksLikeUrl,
  newClientId,
  newSecret,
  parseRegistration,
  pkceMatches,
  protectedResourceMetadata,
  redirectMatches,
  resourceUrl,
  safeReturnTo,
  sameResource,
} from "./oauth.js";
import { PURGE_EVERY } from "./notes.js";
import { renderConnectErrorPage, renderConnectSignInPage, renderConsentPage } from "./oauthPages.js";

// The HTTP side of the connector's authorization server (src/oauth.js has the
// rules). vercel.json rewrites each path to /api/mcp?oauth=<route>, and
// api/mcp.js hands the request here: the Hobby plan allows 12 functions per
// deployment and api/ already has 12, so the connector's sign-in shares the
// connector's function. Vercel won't rewrite /.well-known, so on a deployment
// the two metadata documents are static files the build writes from the same
// functions (scripts/build-site.js writeDiscovery); /mcp?oauth=resource and
// ?oauth=server still answer, and keep local runs and tests on one path.
//
//   GET  /.well-known/oauth-protected-resource[/mcp]  resource      RFC 9728
//   GET  /.well-known/oauth-authorization-server      server        RFC 8414
//   POST /oauth/register                              register      RFC 7591, public clients only
//   GET  /oauth/authorize                             authorize     sign in, then the consent page
//   POST /oauth/authorize                             authorize     the reader's Allow or Cancel
//   POST /oauth/token                                 token         form-encoded, RFC 6749
//
// Until the client and its redirect URI check out, an authorize error is a
// page of ours, never a redirect: the address could be anyone's. After that,
// a request error (response_type, PKCE, resource, scope, Cancel) goes back to
// the app with error, state and iss; a cross-site post and a server fault
// stay as pages of ours.
// Codes, tokens and verifiers are never logged.

const AUTHORIZE_PARAMS = ["response_type", "client_id", "redirect_uri", "scope", "state", "code_challenge", "code_challenge_method", "resource"];
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
// The consent page must not load in someone else's frame (clickjacking).
const PAGE_HEADERS = { "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'", "Referrer-Policy": "no-referrer" };

export const ERRORS = {
  duplicate: "The link repeats a setting, so Afterword can’t tell which one the app meant.",
  noClient: "The link doesn’t say which app is connecting.",
  offList: "Afterword recognises apps by their address only from claude.ai and chatgpt.com. Other apps register first, and this one hasn’t.",
  unknownClient: "Afterword doesn’t know the app in this link. It may have been registered a long time ago.",
  cimdFailed: "Afterword couldn’t check this app’s details just now. Try again in a minute.",
  badRedirect: "The link would send you back to an address the app didn’t register.",
  crossSite: "That form came from another site, so Afterword didn’t act on it.",
  unavailable: "Afterword couldn’t open the connection just now. Try again in a few minutes.",
};

// A single string, or null when missing; undefined when sent more than once.
const one = (value) => (Array.isArray(value) ? undefined : value == null || value === "" ? null : String(value));

const authorizeQuery = (params) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString();

export function createOAuthHandler({
  store = () => defaultOAuthStore(),
  accounts = () => defaultStore(),
  fetchMetadata = (clientId) => fetchClientMetadata(clientId),
  ranges = defaultRanges(),
  env = process.env,
  now = Date.now,
  random = Math.random,
} = {}) {
  // The app behind a client_id: a fresh-enough CIMD document (fetched again
  // after 24 hours) or a DCR registration. { error } names the reason.
  async function resolveClient(db, clientId) {
    if (looksLikeUrl(clientId)) {
      if (!cimdUrl(clientId)) return { error: ERRORS.offList };
      const cached = await db.client(clientId);
      if (cached?.kind === "cimd" && cached.fetched_at && now() - new Date(cached.fetched_at).getTime() < CIMD_TTL_MS) return { client: cached };
      try {
        const doc = await fetchMetadata(clientId);
        await db.saveCimdClient(doc, doc);
        return { client: { ...doc, kind: "cimd" } };
      } catch (err) {
        const stale = cached?.kind === "cimd";
        console.error(`[oauth] client metadata for ${new URL(clientId).hostname}: ${err.message}${stale ? " (using the cached copy)" : ""}`);
        // A day-old copy beats turning every reader away while the host hiccups.
        return stale ? { client: cached } : { error: ERRORS.cimdFailed };
      }
    }
    const client = await db.client(clientId);
    return client?.kind === "dcr" ? { client } : { error: ERRORS.unknownClient };
  }

  async function authorize(req, res, origin) {
    const post = req.method === "POST";
    if (!post && req.method !== "GET") return send(res, 405, { html: renderConnectErrorPage(ERRORS.unavailable), headers: { Allow: "GET, POST" } });
    const source = post ? readBody(req) : (req.query ?? {});
    const params = Object.fromEntries(AUTHORIZE_PARAMS.map((k) => [k, one(source[k])]));
    const page = (status, reason) => send(res, status, { html: renderConnectErrorPage(reason), headers: PAGE_HEADERS });
    if (Object.values(params).includes(undefined)) return page(400, ERRORS.duplicate);
    if (!params.client_id) return page(400, ERRORS.noClient);

    const db = store();
    const { client, error } = await resolveClient(db, params.client_id);
    if (error) return page(400, error);
    if (!params.redirect_uri || !redirectMatches(client.redirect_uris, params.redirect_uri)) return page(400, ERRORS.badRedirect);

    // From here the redirect URI is the app's own, so errors go back to it.
    const back = (query) => {
      const url = new URL(params.redirect_uri);
      for (const [k, v] of Object.entries({ ...query, state: params.state, iss: origin })) if (v != null) url.searchParams.set(k, v);
      return redirect(res, url.href);
    };
    const fail = (error, error_description) => back({ error, error_description });
    if (params.response_type !== "code") return fail("unsupported_response_type", "response_type must be code");
    if (params.code_challenge_method !== "S256" || !isChallenge(params.code_challenge)) return fail("invalid_request", "PKCE with code_challenge_method S256 is required");
    // No resource means ours: this server has only one (RFC 8707 makes it optional).
    if (params.resource != null && !sameResource(params.resource, origin)) return fail("invalid_target", `resource must be ${resourceUrl(origin)}`);
    const scope = grantScope(params.scope);
    if (!scope) return fail("invalid_scope", "scope may only be work and offline_access");

    // The cookie is SameSite=Lax, so another site can't post with it; the post
    // must also say it came from this site (src/accounts.js sameOriginPost).
    if (post && !sameOriginPost(req)) return page(403, ERRORS.crossSite);
    const user = await accounts().sessionUser(readCookie(req, SESSION_COOKIE));
    if (!user) {
      const returnTo = safeReturnTo(`/oauth/authorize?${authorizeQuery(params)}`);
      return send(res, 200, { html: renderConnectSignInPage({ client, returnTo }), headers: PAGE_HEADERS });
    }
    if (!post) return send(res, 200, { html: renderConsentPage({ client, email: user.email, redirectUri: params.redirect_uri, params }), headers: PAGE_HEADERS });

    if (one(readBody(req).decision) !== "allow") return fail("access_denied", "The reader chose Cancel");
    const code = newSecret();
    await db.createCode({
      codeHash: hash(code),
      clientId: client.client_id,
      userId: user.user_id,
      familyId: crypto.randomUUID(),
      redirectUri: params.redirect_uri,
      codeChallenge: params.code_challenge,
      scope,
      resource: resourceUrl(origin),
    });
    return back({ code });
  }

  async function token(req, res, origin) {
    const fail = (status, error, error_description) => send(res, status, { json: { error, error_description }, headers: { ...CORS, Pragma: "no-cache" } });
    if (req.method !== "POST") return send(res, 405, { json: { error: "invalid_request", error_description: "Use POST" }, headers: { ...CORS, Allow: "POST" } });
    let body;
    try {
      body = readBody(req);
    } catch {
      return fail(400, "invalid_request", "The request body can't be read");
    }
    const p = Object.fromEntries(["grant_type", "code", "redirect_uri", "client_id", "code_verifier", "refresh_token", "scope", "resource"].map((k) => [k, one(body[k])]));
    if (Object.values(p).includes(undefined)) return fail(400, "invalid_request", "A parameter was sent more than once");
    if (!p.client_id) return fail(400, "invalid_request", "client_id is required");
    if (p.resource && !sameResource(p.resource, origin)) return fail(400, "invalid_target", `resource must be ${resourceUrl(origin)}`);
    if (p.scope && !grantScope(p.scope)) return fail(400, "invalid_scope", "scope may only be work and offline_access");

    const db = store();
    if (random() < 1 / PURGE_EVERY) await db.purgeExpired();
    let grant;
    if (p.grant_type === "authorization_code") {
      if (!p.code || !p.code_verifier) return fail(400, "invalid_request", "code and code_verifier are required");
      // The code is spent before it is checked, so a wrong verifier also uses it up.
      const { code } = await db.spendCode(hash(p.code));
      const ok =
        code?.live &&
        code.client_id === p.client_id &&
        // OAuth 2.1 drops redirect_uri from the token request; when sent it must match.
        (p.redirect_uri == null || code.redirect_uri === p.redirect_uri) &&
        code.resource === resourceUrl(origin) &&
        pkceMatches(p.code_verifier, code.code_challenge);
      if (!ok) return fail(400, "invalid_grant", "The code is unknown, expired, already used, or doesn't match this request");
      grant = { familyId: code.family_id, clientId: code.client_id, userId: code.user_id, scope: code.scope, resource: code.resource };
    } else if (p.grant_type === "refresh_token") {
      if (!p.refresh_token) return fail(400, "invalid_request", "refresh_token is required");
      const { token: old } = await db.rotateRefresh(hash(p.refresh_token));
      if (!old || old.resource !== resourceUrl(origin)) return fail(400, "invalid_grant", "The refresh token is unknown, expired, revoked or already used");
      // Another app holding this app's refresh token: treat it as stolen.
      if (old.client_id !== p.client_id) {
        await db.revokeFamily(old.family_id);
        return fail(400, "invalid_grant", "The refresh token belongs to another app");
      }
      grant = { familyId: old.family_id, clientId: old.client_id, userId: old.user_id, scope: old.scope, resource: old.resource };
    } else {
      return fail(400, "unsupported_grant_type", "grant_type must be authorization_code or refresh_token");
    }
    const access = newSecret();
    const refresh = newSecret();
    // Refused when the family was revoked after the code or refresh token was
    // spent: a Disconnect, or the same code or token used again meanwhile.
    const { issued } = await db.issueTokens({ ...grant, accessHash: hash(access), refreshHash: hash(refresh) });
    if (!issued) return fail(400, "invalid_grant", "This connection was revoked. Connect the app again");
    return send(res, 200, {
      json: { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: grant.scope },
      headers: { ...CORS, Pragma: "no-cache" },
    });
  }

  async function register(req, res) {
    if (req.method !== "POST") return send(res, 405, { json: { error: "invalid_request", error_description: "Use POST" }, headers: { ...CORS, Allow: "POST" } });
    let body = null;
    try {
      body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : null;
    } catch {
      body = null; // Vercel's body getter throws on malformed JSON
    }
    if (!body) return send(res, 400, { json: { error: "invalid_client_metadata", error_description: "Send the registration as a JSON object" }, headers: CORS });
    const meta = parseRegistration(body);
    if (meta.error) return send(res, 400, { json: { error: meta.error, error_description: meta.description }, headers: CORS });
    const ip = clientIp(req);
    const limit = identify(undefined, ip, await ranges()).assistant ? DCR_ASSISTANT_PER_HOUR : DCR_PER_HOUR;
    const clientId = newClientId();
    const { limited } = await store().registerClient({ client_id: clientId, client_name: meta.client_name, redirect_uris: meta.redirect_uris, metadata: meta, ip, limit });
    if (limited) return send(res, 429, { json: { error: "too_many_requests", error_description: "Too many registrations from this address. Try again in an hour." }, headers: CORS });
    return send(res, 201, {
      json: {
        client_id: clientId,
        client_id_issued_at: Math.floor(now() / 1000),
        client_name: meta.client_name ?? undefined,
        redirect_uris: meta.redirect_uris,
        grant_types: meta.grant_types,
        response_types: meta.response_types,
        token_endpoint_auth_method: "none",
      },
      headers: CORS,
    });
  }

  return async function oauthHandler(req, res, route) {
    const origin = connectorOrigin(req, env);
    if (req.method === "OPTIONS" && route !== "authorize") return send(res, 204, { json: undefined, html: "", headers: CORS });
    try {
      if (route === "resource") return send(res, 200, { json: protectedResourceMetadata(origin), headers: CORS });
      if (route === "server") return send(res, 200, { json: authorizationServerMetadata(origin), headers: CORS });
      if (route === "register") return await register(req, res);
      if (route === "token") return await token(req, res, origin);
      if (route === "authorize") return await authorize(req, res, origin);
      return send(res, 404, { json: { error: "not_found" } });
    } catch (err) {
      console.error(`[oauth] ${route}: ${err.message}`);
      if (res.headersSent) return;
      if (route === "authorize") return send(res, 503, { html: renderConnectErrorPage(ERRORS.unavailable), headers: PAGE_HEADERS });
      return send(res, 503, { json: { error: "temporarily_unavailable", error_description: "Try again in a minute" }, headers: CORS });
    }
  };
}
