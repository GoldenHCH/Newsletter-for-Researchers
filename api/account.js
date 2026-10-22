import { SESSION_COOKIE, defaultStore, nextBriefing, readBody, readCookie, redirect, send, sessionCookie } from "../src/accounts.js";
import { renderAccountPage, renderSignInPage } from "../src/accountPages.js";
import { openSignupEnabled } from "../src/openSignup.js";

// /account (vercel.json rewrite). GET: the signed-in view (followed papers
// and the next briefing date) or, signed out, the email-code sign-in form.
// POST action=signout: end the session and clear the cookie.
// With OPEN_SIGNUP on it also shows the reader's page request and the
// "Not at SIGDOC?" link.

export function createHandler({ store = () => defaultStore(), now = () => new Date() } = {}) {
  return async function handler(req, res) {
    const token = readCookie(req, SESSION_COOKIE);
    try {
      const db = store();
      if (req.method === "POST") {
        if (readBody(req).action === "signout") await db.endSession(token);
        return redirect(res, "/account", { "Set-Cookie": sessionCookie("") });
      }
      const user = await db.sessionUser(token);
      if (!user) return send(res, 200, { html: renderSignInPage() });
      const { account, follows } = await db.account(user.user_id);
      const openSignup = openSignupEnabled();
      const request = openSignup ? await db.pageRequest(user.user_id) : null;
      return send(res, 200, {
        html: renderAccountPage({ email: user.email, account, follows, next: nextBriefing(now()), openSignup, request }),
      });
    } catch (err) {
      console.error(`[account] ${err.message}`);
      return send(res, 503, { html: renderSignInPage() });
    }
  };
}

export default createHandler();
