import { SESSION_COOKIE, defaultStore, nextBriefing, readBody, readCookie, redirect, sameOriginPost, send, sessionCookie } from "../src/accounts.js";
import { appLabel, renderAccountPage, renderSignInPage, renderUnverifiedPage } from "../src/accountPages.js";
import { anonymousEvent, trackLater } from "../src/analytics.js";
import { FIREBASE_SESSION_COOKIE, SessionError, defaultFirebaseSession, firebaseSessionCookie } from "../src/firebaseSession.js";
import { isUnverified } from "../src/identity.js";
import { defaultNoteStore } from "../src/notes.js";
import { bearerToken, clientLabel, connectorOrigin, defaultOAuthStore, resourceUrl } from "../src/oauth.js";
import { openSignupEnabled } from "../src/openSignup.js";
import { defaultReferralStore, isCode, refCookie } from "../src/referrals.js";

// /account (vercel.json rewrite). GET: the signed-in view (followed papers,
// the next briefing date, the connector card and what the reader's assistant
// has saved) or, signed out, the email-code sign-in form.
// POST action=signout: end the session and clear the cookie.
// POST action=delete_note (note_id), pause (paused=1|0) or disconnect
// (client_id, which revokes every token that app holds for the reader): the
// connector controls (src/notes.js, src/oauth.js), then back to the card.
// With OPEN_SIGNUP on it also shows the reader's page request and the
// "Not at SIGDOC?" link.
// GET ?invite=<code> (vercel.json rewrites /invite/<code> here): sets the
// aw_ref cookie for 30 days and goes to /connect, so an account the visitor
// makes is credited to the inviter (api/verify.js, src/referrals.js). A code
// of the wrong shape goes to /connect with no cookie.
//
// /api/session (vercel.json rewrites it to ?session=1; it lives here because
// the Hobby plan's 12 functions are all taken): the Firebase session for the
// server pages (src/firebaseSession.js). The app's sign-in posts here before
// sending the reader back to /oauth/authorize.
//   POST   { idToken }  an ID token with a verified email → 204 and the
//                       __session cookie (7 days for a sign-in in the last 5
//                       minutes, else 15 minutes); 400 no_token, 401
//                       invalid_token, 403 unverified_email or cross_site, 503.
//   DELETE              ends both sessions and clears both cookies: revokes
//                       the reader's Firebase refresh tokens and clears
//                       __session, and ends and clears a Neon aw_session
//                       → 204 (503 if one couldn't be ended on the server,
//                       with both cookies cleared anyway). The app's
//                       sign-out (AuthService.signOut) calls it.
// Both must come from this site (src/accounts.js sameOriginPost).
//
// /api/connection (vercel.json rewrites it to ?connection=1): whether the
// reader's AI assistant has connected, for the app's /welcome pill. The app
// polls it every few seconds.
//   GET  Authorization: Bearer <Firebase ID token> (no recent sign-in
//        needed), or else the __session cookie
//        → 200 { connected, email?, client?, connectedAt? }; 401 no or bad
//        token; 403 from another site; 503 when Neon or Firebase can't be
//        reached. The ID token is not checked for revocation (no user lookup
//        on every poll; it lasts an hour at most). connected: a consent (oauth_families) not revoked that holds
//        a live access or refresh token; client: the app as /account names
//        it; connectedAt: when that consent was given; email: the verified
//        address on the token or cookie. No CORS: same-origin only.
//
// Signing out here (action=signout) ends the Neon session, clears both
// aw_session and __session, and goes to the app's /sign-in?signout=1, which
// signs out of the app too (AuthService.signOut, which calls DELETE
// /api/session). Otherwise the app's Firebase sign-in would stay in the
// browser and the next /oauth/authorize would mint a session for the last
// reader on a shared computer.
// A reader whose email matches an unverified app account (src/identity.js
// UnverifiedEmailError) gets a page saying so (409), not a 503.
//
// PostHog (docs/analytics/events.md), keyed by the reader's uid and sent
// without waiting: account_viewed (counts only), note_deleted,
// note_saving_changed and connector_disconnected for the connector controls.
// An invite link opened sends invite_link_opened with no reader. The
// session and connection routes send nothing: the app polls /api/connection.

const CONNECTOR_ACTIONS = new Set(["delete_note", "pause", "disconnect"]);
// The signed-in page carries delete and disconnect buttons, so no other site may frame it.
const NO_FRAME = { "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" };

export function createHandler({
  store = () => defaultStore(),
  notes = () => defaultNoteStore(),
  oauth = () => defaultOAuthStore(),
  referrals = () => defaultReferralStore(),
  firebaseSession = () => defaultFirebaseSession(env),
  now = () => new Date(),
  env = process.env,
  analytics = trackLater,
} = {}) {
  const report = (event) => {
    try {
      analytics(event);
    } catch (err) {
      console.error(`[account] analytics: ${err.message}`);
    }
  };
  const readerEvent = (userId, event, properties = {}) => report({ distinctId: userId, event, properties });

  async function session(req, res) {
    const fail = (status, error) => send(res, status, { json: { error } });
    if (req.method !== "POST" && req.method !== "DELETE") {
      return send(res, 405, { json: { error: "method_not_allowed" }, headers: { Allow: "POST, DELETE" } });
    }
    if (!sameOriginPost(req)) return fail(403, "cross_site");
    if (req.method === "DELETE") {
      // Both sessions end and both cookies go, even when one can't be ended
      // on the server: this browser is signed out either way.
      const cleared = { "Set-Cookie": [firebaseSessionCookie(""), sessionCookie("")] };
      const ended = await Promise.allSettled([
        firebaseSession().end(readCookie(req, FIREBASE_SESSION_COOKIE)),
        (async () => {
          const token = readCookie(req, SESSION_COOKIE);
          if (token) await store().endSession(token);
        })(),
      ]);
      const failed = ended.filter((r) => r.status === "rejected");
      for (const r of failed) console.error(`[session] sign-out: ${r.reason?.message}`);
      return failed.length
        ? send(res, 503, { json: { error: "unavailable" }, headers: cleared })
        : send(res, 204, { html: "", headers: cleared });
    }
    try {
      const { cookie, maxAge } = await firebaseSession().start(readBody(req).idToken);
      return send(res, 204, { html: "", headers: { "Set-Cookie": firebaseSessionCookie(cookie, maxAge) } });
    } catch (err) {
      if (err instanceof SessionError) {
        console.log(`[session] refused: ${err.code}`);
        return fail(err.code === "no_token" ? 400 : err.code === "unverified_email" ? 403 : 401, err.code);
      }
      console.error(`[session] ${err.message}`);
      return send(res, 503, { json: { error: "unavailable" } });
    }
  }

  async function connection(req, res) {
    const fail = (status, error, headers = {}) => send(res, status, { json: { error }, headers });
    if (req.method !== "GET") return fail(405, "method_not_allowed", { Allow: "GET" });
    const site = req.headers?.["sec-fetch-site"];
    if (site && site !== "same-origin" && site !== "none") return fail(403, "cross_site");
    let user;
    try {
      // A header that is there decides, even when it is malformed: no falling back to the cookie.
      user = req.headers?.authorization
        ? await firebaseSession().idTokenUser(bearerToken(req), { checkRevoked: false })
        : await firebaseSession().user(readCookie(req, FIREBASE_SESSION_COOKIE));
    } catch (err) {
      console.error(`[connection] firebase: ${err.message}`);
      return fail(503, "unavailable");
    }
    if (!user) return fail(401, "unauthorized", { "WWW-Authenticate": "Bearer" });
    let row;
    try {
      row = await oauth().connectionStatus(user.user_id);
    } catch (err) {
      console.error(`[connection] ${err.message}`);
      return fail(503, "unavailable");
    }
    const email = user.email ? { email: user.email } : {};
    if (!row) return send(res, 200, { json: { connected: false, ...email } });
    return send(res, 200, { json: { connected: true, ...email, client: appLabel(row), connectedAt: new Date(row.connected_at).toISOString() } });
  }

  // The connector's half of the page. Null when it can't be loaded (say,
  // before migration 008 has run), so the rest of the page still shows.
  async function connector(userId) {
    try {
      const [list, paused, connections] = await Promise.all([notes().notes(userId), notes().paused(userId), oauth().connections(userId)]);
      return { notes: list, paused, connections };
    } catch (err) {
      console.error(`[account] connector: ${err.message}`);
      return null;
    }
  }

  // The invite link and what it has earned, or null when it can't be loaded
  // (before migration 009 has run), so the rest of the page still shows.
  async function invite(userId) {
    try {
      return await referrals().summary(userId);
    } catch (err) {
      console.error(`[account] invite: ${err.message}`);
      return null;
    }
  }

  async function connectorAction(userId, body) {
    if (body.action === "delete_note") {
      // Passed on as a string: a Neon row id or a Firestore document id, and
      // each store checks its own shape. This only drops what neither has.
      const id = typeof body.note_id === "string" ? body.note_id.trim() : "";
      if (/^[A-Za-z0-9_-]{1,128}$/.test(id) && (await notes().forget(userId, { id }))) readerEvent(userId, "note_deleted", { from: "account" });
    } else if (body.action === "pause") {
      const paused = body.paused === "1";
      await notes().setPaused(userId, paused);
      readerEvent(userId, "note_saving_changed", { paused, from: "account" });
    } else if (body.action === "disconnect" && typeof body.client_id === "string") {
      await oauth().disconnect(userId, body.client_id);
      readerEvent(userId, "connector_disconnected", { client: clientLabel(body.client_id), from: "account" });
    }
  }

  return async function handler(req, res) {
    if (req.query?.session !== undefined) return session(req, res);
    if (req.query?.connection !== undefined) return connection(req, res);
    const code = req.method === "GET" ? req.query?.invite : undefined;
    if (code !== undefined) {
      report(anonymousEvent("invite_link_opened", { valid: isCode(code) }));
      return redirect(res, "/connect", isCode(code) ? { "Set-Cookie": refCookie(code) } : {});
    }
    const token = readCookie(req, SESSION_COOKIE);
    try {
      const db = store();
      if (req.method === "POST") {
        // A post from another site, or one that doesn't say where it came from, does nothing.
        if (!sameOriginPost(req)) return redirect(res, "/account");
        const body = readBody(req);
        if (CONNECTOR_ACTIONS.has(body.action)) {
          const user = await db.sessionUser(token);
          if (!user) return redirect(res, "/account");
          await connectorAction(user.user_id, body);
          return redirect(res, "/account#assistant");
        }
        if (body.action === "signout") {
          const cleared = { "Set-Cookie": [sessionCookie(""), firebaseSessionCookie("")] };
          try {
            await db.endSession(token);
          } catch (err) {
            // This browser is signed out either way.
            console.error(`[account] signout: ${err.message}`);
          }
          return redirect(res, "/sign-in?signout=1", cleared);
        }
        return redirect(res, "/account");
      }
      const user = await db.sessionUser(token);
      if (!user) return send(res, 200, { html: renderSignInPage() });
      const { account, follows } = await db.account(user.user_id);
      const openSignup = openSignupEnabled();
      const request = openSignup ? await db.pageRequest(user.user_id) : null;
      const card = await connector(user.user_id);
      const invited = await invite(user.user_id);
      readerEvent(user.user_id, "account_viewed", {
        follow_count: follows.length,
        subscribed: Boolean(account) && !account.unsubscribed_at,
        note_count: card ? card.notes.length : null,
        connected_app_count: card ? card.connections.length : null,
        saving_paused: card ? Boolean(card.paused) : null,
        invites_counted: invited ? invited.counted : null,
      });
      return send(res, 200, {
        html: renderAccountPage({
          email: user.email,
          account,
          follows,
          next: nextBriefing(now()),
          openSignup,
          request,
          connector: card,
          invite: invited,
          origin: connectorOrigin(req, env),
          serverUrl: resourceUrl(connectorOrigin(req, env)),
        }),
        headers: NO_FRAME,
      });
    } catch (err) {
      console.error(`[account] ${err.message}`);
      if (isUnverified(err)) return send(res, 409, { html: renderUnverifiedPage(), headers: NO_FRAME });
      return send(res, 503, { html: renderSignInPage() });
    }
  };
}

export default createHandler();
