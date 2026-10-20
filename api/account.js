import { SESSION_COOKIE, defaultStore, nextBriefing, readBody, readCookie, redirect, send, sessionCookie } from "../src/accounts.js";
import { renderAccountPage, renderSignInPage } from "../src/accountPages.js";

// /account (vercel.json rewrite). GET: the signed-in view (followed papers
// and the next briefing date) or, signed out, the email-code sign-in form.
// POST action=signout: end the session and clear the cookie.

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
      return send(res, 200, {
        html: renderAccountPage({ email: user.email, account, follows, next: nextBriefing(now()) }),
      });
    } catch (err) {
      console.error(`[account] ${err.message}`);
      return send(res, 503, { html: renderSignInPage() });
    }
  };
}

export default createHandler();
