import { SESSION_COOKIE, defaultStore, nextBriefing, readBody, readCookie, redirect, sameOriginPost, send, sessionCookie } from "../src/accounts.js";
import { renderAccountPage, renderSignInPage } from "../src/accountPages.js";
import { defaultNoteStore } from "../src/notes.js";
import { connectorOrigin, defaultOAuthStore, resourceUrl } from "../src/oauth.js";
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

const CONNECTOR_ACTIONS = new Set(["delete_note", "pause", "disconnect"]);
// The signed-in page carries delete and disconnect buttons, so no other site may frame it.
const NO_FRAME = { "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" };

export function createHandler({
  store = () => defaultStore(),
  notes = () => defaultNoteStore(),
  oauth = () => defaultOAuthStore(),
  referrals = () => defaultReferralStore(),
  now = () => new Date(),
  env = process.env,
} = {}) {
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
      if (/^[A-Za-z0-9_-]{1,128}$/.test(id)) await notes().forget(userId, { id });
    } else if (body.action === "pause") {
      await notes().setPaused(userId, body.paused === "1");
    } else if (body.action === "disconnect" && typeof body.client_id === "string") {
      await oauth().disconnect(userId, body.client_id);
    }
  }

  return async function handler(req, res) {
    const code = req.method === "GET" ? req.query?.invite : undefined;
    if (code !== undefined) return redirect(res, "/connect", isCode(code) ? { "Set-Cookie": refCookie(code) } : {});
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
          await db.endSession(token);
          return redirect(res, "/account", { "Set-Cookie": sessionCookie("") });
        }
        return redirect(res, "/account");
      }
      const user = await db.sessionUser(token);
      if (!user) return send(res, 200, { html: renderSignInPage() });
      const { account, follows } = await db.account(user.user_id);
      const openSignup = openSignupEnabled();
      const request = openSignup ? await db.pageRequest(user.user_id) : null;
      return send(res, 200, {
        html: renderAccountPage({
          email: user.email,
          account,
          follows,
          next: nextBriefing(now()),
          openSignup,
          request,
          connector: await connector(user.user_id),
          invite: await invite(user.user_id),
          origin: connectorOrigin(req, env),
          serverUrl: resourceUrl(connectorOrigin(req, env)),
        }),
        headers: NO_FRAME,
      });
    } catch (err) {
      console.error(`[account] ${err.message}`);
      return send(res, 503, { html: renderSignInPage() });
    }
  };
}

export default createHandler();
