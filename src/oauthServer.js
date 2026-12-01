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
  clientLabel,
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
import { renderUnverifiedPage } from "./accountPages.js";
import { trackLater } from "./analytics.js";
import { FIREBASE_SESSION_COOKIE, defaultFirebaseSession, firebaseSessionCookie } from "./firebaseSession.js";
import { isUnverified } from "./identity.js";
import { renderConnectErrorPage, renderConnectSignInPage, renderConsentPage } from "./oauthPages.js";

// Token calls, on average, between purges of expired codes and tokens.
export const PURGE_EVERY = 20;

// The HTTP side of the connector's authorization server (src/oauth.js has the
// rules). vercel.json rewrites each path to /api/mcp?oauth=<route>, and
// api/mcp.js hands the request here: the Hobby plan allows 12 functions per
// deployment and api/ already has 12, so the connector's sign-in shares the
// connector's function. Vercel won't rewrite /.well-known, so on a deployment
// the metadata documents are static files the build writes from the same
// functions (scripts/build-site.js writeDiscovery); /mcp?oauth=resource and
// ?oauth=server still answer, and keep local runs and tests on one path.
//
//   GET  /.well-known/oauth-protected-resource[/mcp|/account/mcp]  resource  RFC 9728
//   GET  /.well-known/oauth-authorization-server      server        RFC 8414
//   POST /oauth/register                              register      RFC 7591, public clients only
//   GET  /oauth/authorize                             authorize     sign in, then the consent page (see "Who is signing in")
//   POST /oauth/authorize                             authorize     the reader's Allow or Cancel
//   POST /oauth/token                                 token         form-encoded, RFC 6749
//
// Until the client and its redirect URI check out, an authorize error is a
// page of ours, never a redirect: the address could be anyone's. After that,
// a request error (response_type, PKCE, resource, Cancel) goes back to
// the app with error, state and iss; a cross-site post and a server fault
// stay as pages of ours.
//
// Who is signing in, for authorize (docs/designs/connect-first-onboarding.md,
// "Screen 3"): the app's Firebase session (__session, src/firebaseSession.js)
// first, so a reader already signed into the app with Google sees "Continue
// as …" and the code is issued for their Firebase uid. Then a Neon session
// (aw_session), whose id src/accounts.js sessionUser resolves to the uid.
// With neither, the reader goes to the app's /sign-in?returnUrl=<this
// request>, which sets __session and comes back. email_code=1 (the app's "Use
// an email code instead") skips the Firebase session and shows the 6-digit
// email-code form instead, for a reader with no app account; it is carried
// through the code sign-in and the consent form so both ends agree.
// A __session that fails to verify is cleared, and the redirect to /sign-in
// carries retry=1 so the app waits for a click instead of looping. If
// Firebase can't be reached at all, a Neon session still signs in.
//
// Each request logs one line for its outcome, so a failed connection can be
// traced in Vercel's runtime logs:
//   [oauth] authorize: consent shown | signin redirect | signin shown | code issued | denied | error=<code> client=<label>
//   [oauth] token: grant=<grant_type> client=<label> ok | error=<code> [reason=<why>]
//   [oauth] register: ok assistant=<anthropic|openai|cursor|none> | limited | error=<code>
// The client is named by clientLabel (src/oauth.js): its kind, plus the host
// for allowlisted CIMD hosts. Codes, tokens, verifiers, state, IP
// addresses and emails are never logged.
//
// PostHog (docs/analytics/events.md) gets connector_connected when a code is
// exchanged for the first tokens (the connection is complete), and
// connector_consent_denied when the reader presses Cancel. Both are keyed by
// the reader's uid and name the app by clientLabel; neither waits.

const GRANT_TYPES = ["authorization_code", "refresh_token"];
const AUTHORIZE_PARAMS = ["response_type", "client_id", "redirect_uri", "scope", "state", "code_challenge", "code_challenge_method", "resource"];
// Our own fields on an authorize request: sign in with the email code, and
// (on the consent form) the hash of the account the page named.
export const EMAIL_CODE = "email_code";
export const ACCOUNT = "account";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
// The consent page must not load in someone else's frame (clickjacking).
const PAGE_HEADERS = { "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'", "Referrer-Policy": "no-referrer" };

export const ERRORS = {
  duplicate: "The link repeats a setting, so Afterword can’t tell which one the app meant.",
  noClient: "The link doesn’t say which app is connecting.",
  offList: "Afterword recognises apps by their address only from claude.ai, chatgpt.com, cursor.com and grok.com. Other apps register first, and this one hasn’t.",
  unknownClient: "Afterword doesn’t know the app in this link. It may have been registered a long time ago.",
  cimdFailed: "Afterword couldn’t check this app’s details just now. Try again in a minute.",
  badRedirect: "The link would send you back to an address the app didn’t register.",
  crossSite: "That form came from another site, so Afterword didn’t act on it.",
  unavailable: "Afterword couldn’t open the connection just now. Try again in a few minutes.",
};

const snake = (key) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

// A single string, or null when missing; undefined when sent more than once.
const one = (value) => (Array.isArray(value) ? undefined : value == null || value === "" ? null : String(value));

const authorizeQuery = (params) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v != null)).toString();

export function createOAuthHandler({
  store = () => defaultOAuthStore(),
  accounts = () => defaultStore(),
  firebaseSession = () => defaultFirebaseSession(env),
  fetchMetadata = (clientId) => fetchClientMetadata(clientId),
  ranges = defaultRanges(),
  env = process.env,
  now = Date.now,
  random = Math.random,
  analytics = trackLater,
} = {}) {
  const report = (event, userId, clientId) => {
    try {
      analytics({ distinctId: userId, event, properties: { client: clientLabel(clientId) } });
    } catch (err) {
      console.error(`[oauth] analytics: ${err.message}`);
    }
  };
  // The app behind a client_id: a fresh-enough CIMD document (fetched again
  // after 24 hours) or a DCR registration. { error } is the ERRORS key.
  async function resolveClient(db, clientId) {
    if (looksLikeUrl(clientId)) {
      if (!cimdUrl(clientId)) return { error: "offList" };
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
        return stale ? { client: cached } : { error: "cimdFailed" };
      }
    }
    const client = await db.client(clientId);
    return client?.kind === "dcr" ? { client } : { error: "unknownClient" };
  }

  async function authorize(req, res, origin) {
    const post = req.method === "POST";
    if (!post && req.method !== "GET") {
      console.log("[oauth] authorize: error=method_not_allowed client=none");
      return send(res, 405, { html: renderConnectErrorPage(ERRORS.unavailable), headers: { Allow: "GET, POST" } });
    }
    const source = post ? readBody(req) : (req.query ?? {});
    const params = Object.fromEntries(AUTHORIZE_PARAMS.map((k) => [k, one(source[k])]));
    const log = (outcome) => console.log(`[oauth] authorize: ${outcome} client=${clientLabel(params.client_id)}`);
    const page = (status, key) => {
      log(`error=${snake(key)}`);
      return send(res, status, { html: renderConnectErrorPage(ERRORS[key]), headers: PAGE_HEADERS });
    };
    if (Object.values(params).includes(undefined)) return page(400, "duplicate");
    if (!params.client_id) return page(400, "noClient");

    const db = store();
    const { client, error } = await resolveClient(db, params.client_id);
    if (error) return page(400, error);
    if (!params.redirect_uri || !redirectMatches(client.redirect_uris, params.redirect_uri)) return page(400, "badRedirect");

    // From here the redirect URI is the app's own, so errors go back to it.
    const back = (query) => {
      const url = new URL(params.redirect_uri);
      for (const [k, v] of Object.entries({ ...query, state: params.state, iss: origin })) if (v != null) url.searchParams.set(k, v);
      return redirect(res, url.href);
    };
    const fail = (error, error_description) => {
      log(error === "access_denied" ? "denied" : `error=${error}`);
      return back({ error, error_description });
    };
    if (params.response_type !== "code") return fail("unsupported_response_type", "response_type must be code");
    if (params.code_challenge_method !== "S256" || !isChallenge(params.code_challenge)) return fail("invalid_request", "PKCE with code_challenge_method S256 is required");
    // No resource still means /mcp, so existing clients keep the same audience.
    if (params.resource != null && !sameResource(params.resource, origin)) return fail("invalid_target", `resource must be ${resourceUrl(origin)} or ${resourceUrl(origin, "/account/mcp")}`);
    const scope = grantScope(params.scope);

    // The cookie is SameSite=Lax, so another site can't post with it; the post
    // must also say it came from this site (src/accounts.js sameOriginPost).
    if (post && !sameOriginPost(req)) return page(403, "crossSite");
    const emailCode = one(source[EMAIL_CODE]) === "1";
    const appCookie = emailCode ? "" : readCookie(req, FIREBASE_SESSION_COOKIE);
    let appUser = null;
    let appDown = false;
    if (appCookie) {
      try {
        appUser = await firebaseSession().user(appCookie);
      } catch (err) {
        // Firebase Admin couldn't load or answer: a Neon session, if there is one, still signs in.
        console.error(`[oauth] app session: ${err.message}`);
        appDown = true;
      }
    }
    // A __session that was sent and didn't verify (expired, revoked, signed
    // out elsewhere) is cleared, whatever happens next.
    const staleApp = Boolean(appCookie) && !appUser && !appDown;
    const headers = staleApp ? { ...PAGE_HEADERS, "Set-Cookie": firebaseSessionCookie("") } : PAGE_HEADERS;
    const user = appUser ?? (await accounts().sessionUser(readCookie(req, SESSION_COOKIE)));
    if (!user) {
      if (appDown) throw new Error("the app's session can't be checked and there is no Neon session");
      const returnTo = safeReturnTo(`/oauth/authorize?${authorizeQuery(params)}`);
      if (!emailCode && returnTo) {
        log("signin redirect");
        // retry=1 after a cookie that failed: the app shows its Google button
        // instead of continuing on its own, so a cookie this server can't
        // verify sends the reader round once, not in a loop.
        return redirect(res, `/sign-in?returnUrl=${encodeURIComponent(returnTo)}${staleApp ? "&retry=1" : ""}`, headers);
      }
      log("signin shown");
      const codeReturnTo = safeReturnTo(`/oauth/authorize?${authorizeQuery({ ...params, [EMAIL_CODE]: "1" })}`);
      return send(res, 200, { html: renderConnectSignInPage({ client, returnTo: codeReturnTo }), headers });
    }
    // The consent page carries a hash of the account it names; an Allow for
    // another account (the reader switched accounts in another tab meanwhile)
    // gets this account's consent page instead of a code.
    const account = hash(user.user_id);
    const consent = () => {
      const formParams = { ...params, [EMAIL_CODE]: emailCode ? "1" : null, [ACCOUNT]: account };
      const emailCodeUrl = appUser ? safeReturnTo(`/oauth/authorize?${authorizeQuery({ ...params, [EMAIL_CODE]: "1" })}`) : null;
      return send(res, 200, { html: renderConsentPage({ client, email: user.email, redirectUri: params.redirect_uri, params: formParams, continueAs: Boolean(appUser), emailCodeUrl }), headers });
    };
    if (!post) {
      log("consent shown");
      return consent();
    }

    if (one(readBody(req).decision) !== "allow") {
      report("connector_consent_denied", user.user_id, client.client_id);
      return fail("access_denied", "The reader chose Cancel");
    }
    if (one(source[ACCOUNT]) !== account) {
      log("consent shown reason=account_changed");
      return consent();
    }
    const code = newSecret();
    await db.createCode({
      codeHash: hash(code),
      clientId: client.client_id,
      userId: user.user_id,
      familyId: crypto.randomUUID(),
      redirectUri: params.redirect_uri,
      codeChallenge: params.code_challenge,
      scope,
      resource: params.resource == null ? resourceUrl(origin) : new URL(params.resource).href,
    });
    log("code issued");
    return back({ code });
  }

  async function token(req, res, origin) {
    // Until the body is read, the grant and the client are unknown.
    let grantType = "none";
    let clientId = null;
    const log = (outcome) => console.log(`[oauth] token: grant=${grantType} client=${clientLabel(clientId)} ${outcome}`);
    const fail = (status, error, error_description, reason) => {
      log(`error=${error}${reason ? ` reason=${reason}` : ""}`);
      return send(res, status, { json: { error, error_description }, headers: { ...CORS, Pragma: "no-cache" } });
    };
    if (req.method !== "POST") {
      log("error=method_not_allowed");
      return send(res, 405, { json: { error: "invalid_request", error_description: "Use POST" }, headers: { ...CORS, Allow: "POST" } });
    }
    let body;
    try {
      body = readBody(req);
    } catch {
      return fail(400, "invalid_request", "The request body can't be read", "unreadable_body");
    }
    const p = Object.fromEntries(["grant_type", "code", "redirect_uri", "client_id", "code_verifier", "refresh_token", "scope", "resource"].map((k) => [k, one(body[k])]));
    grantType = GRANT_TYPES.includes(p.grant_type) ? p.grant_type : p.grant_type == null ? "none" : "other";
    clientId = p.client_id;
    if (Object.values(p).includes(undefined)) return fail(400, "invalid_request", "A parameter was sent more than once", "duplicate_param");
    if (!p.client_id) return fail(400, "invalid_request", "client_id is required", "no_client_id");
    if (p.resource && !sameResource(p.resource, origin)) return fail(400, "invalid_target", `resource must be ${resourceUrl(origin)} or ${resourceUrl(origin, "/account/mcp")}`);

    const db = store();
    if (random() < 1 / PURGE_EVERY) await db.purgeExpired();
    let grant;
    if (p.grant_type === "authorization_code") {
      if (!p.code || !p.code_verifier) return fail(400, "invalid_request", "code and code_verifier are required", "no_code_or_verifier");
      // The code is spent before it is checked, so a wrong verifier also uses it up.
      const { code, reused } = await db.spendCode(hash(p.code));
      const reason = (() => {
        if (reused) return "reused";
        if (!code) return "unknown";
        if (!code.live) return "expired";
        if (code.client_id !== p.client_id) return "other_client";
        // OAuth 2.1 drops redirect_uri from the token request; when sent it must match.
        if (p.redirect_uri != null && code.redirect_uri !== p.redirect_uri) return "redirect_uri";
        if (!sameResource(code.resource, origin)) return "resource";
        if (!pkceMatches(p.code_verifier, code.code_challenge)) return "pkce";
        return null;
      })();
      if (reason) return fail(400, "invalid_grant", "The code is unknown, expired, already used, or doesn't match this request", reason);
      grant = { familyId: code.family_id, clientId: code.client_id, userId: code.user_id, scope: code.scope, resource: code.resource };
    } else if (p.grant_type === "refresh_token") {
      if (!p.refresh_token) return fail(400, "invalid_request", "refresh_token is required", "no_refresh_token");
      const { token: old, reused } = await db.rotateRefresh(hash(p.refresh_token));
      if (!old || !sameResource(old.resource, origin)) {
        return fail(400, "invalid_grant", "The refresh token is unknown, expired, revoked or already used", reused ? "reused" : old ? "resource" : "unknown_or_expired");
      }
      // Another app holding this app's refresh token: treat it as stolen.
      if (old.client_id !== p.client_id) {
        await db.revokeFamily(old.family_id);
        return fail(400, "invalid_grant", "The refresh token belongs to another app", "other_client");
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
    if (!issued) return fail(400, "invalid_grant", "This connection was revoked. Connect the app again", "revoked");
    log("ok");
    if (p.grant_type === "authorization_code") report("connector_connected", grant.userId, grant.clientId);
    return send(res, 200, {
      json: { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: grant.scope },
      headers: { ...CORS, Pragma: "no-cache" },
    });
  }

  async function register(req, res) {
    const log = (outcome) => console.log(`[oauth] register: ${outcome}`);
    if (req.method !== "POST") {
      log("error=method_not_allowed");
      return send(res, 405, { json: { error: "invalid_request", error_description: "Use POST" }, headers: { ...CORS, Allow: "POST" } });
    }
    let body = null;
    try {
      body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : null;
    } catch {
      body = null; // Vercel's body getter throws on malformed JSON
    }
    if (!body) {
      log("error=invalid_client_metadata reason=not_json_object");
      return send(res, 400, { json: { error: "invalid_client_metadata", error_description: "Send the registration as a JSON object" }, headers: CORS });
    }
    const meta = parseRegistration(body);
    if (meta.error) {
      log(`error=${meta.error}`);
      return send(res, 400, { json: { error: meta.error, error_description: meta.description }, headers: CORS });
    }
    const ip = clientIp(req);
    const { assistant } = identify(undefined, ip, await ranges());
    const limit = assistant ? DCR_ASSISTANT_PER_HOUR : DCR_PER_HOUR;
    const clientId = newClientId();
    const { limited } = await store().registerClient({ client_id: clientId, client_name: meta.client_name, redirect_uris: meta.redirect_uris, metadata: meta, ip, limit });
    if (limited) {
      log(`limited assistant=${assistant ?? "none"}`);
      return send(res, 429, { json: { error: "too_many_requests", error_description: "Too many registrations from this address. Try again in an hour." }, headers: CORS });
    }
    log(`ok assistant=${assistant ?? "none"}`);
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
      if (route === "resource" || route === "account-resource") return send(res, 200, { json: protectedResourceMetadata(origin, route === "account-resource" ? "/account/mcp" : "/mcp"), headers: CORS });
      if (route === "server") return send(res, 200, { json: authorizationServerMetadata(origin), headers: CORS });
      if (route === "register") return await register(req, res);
      if (route === "token") return await token(req, res, origin);
      if (route === "authorize") return await authorize(req, res, origin);
      return send(res, 404, { json: { error: "not_found" } });
    } catch (err) {
      console.error(`[oauth] ${route}: ${err.message}`);
      if (res.headersSent) return;
      // An unverified app account holds the reader's email (src/identity.js): say so, don't fail as if we were down.
      if (route === "authorize" && isUnverified(err)) return send(res, 409, { html: renderUnverifiedPage(), headers: PAGE_HEADERS });
      if (route === "authorize") return send(res, 503, { html: renderConnectErrorPage(ERRORS.unavailable), headers: PAGE_HEADERS });
      return send(res, 503, { json: { error: "temporarily_unavailable", error_description: "Try again in a minute" }, headers: CORS });
    }
  };
}
