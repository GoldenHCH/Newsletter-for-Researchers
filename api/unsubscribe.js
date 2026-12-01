import { defaultStore, readBody, send } from "../src/accounts.js";
import { renderUnsubscribePage } from "../src/accountPages.js";
import { trackLater } from "../src/analytics.js";

// /unsubscribe?t=<token> (vercel.json rewrite), the link in every weekly
// email. GET shows a confirm button, so link scanners that prefetch the URL
// can't unsubscribe anyone. POST stops weekly emails for that account, with
// no sign-in: from the button, or from a mail client's one-click
// List-Unsubscribe-Post (RFC 8058). Account deletion is a separate request.
// A POST that unsubscribes sends briefing_unsubscribed to PostHog, keyed by
// the account's uid, with via: "one_click" (the mail client's) or "page".

const TOKEN = /^[A-Za-z0-9_-]{32}$/;

export function createHandler({ store = () => defaultStore(), analytics = trackLater } = {}) {
  return async function handler(req, res) {
    const token = String(req.query?.t ?? "");
    const page = (status, state) => send(res, status, { html: renderUnsubscribePage({ state, token }) });
    if (!TOKEN.test(token)) return page(404, "invalid");
    try {
      const db = store();
      if (req.method === "POST") {
        const userId = await db.unsubscribe(token);
        if (!userId) return page(404, "invalid");
        report(userId, req);
        return page(200, "done");
      }
      return (await db.tokenExists(token)) ? page(200, "confirm") : page(404, "invalid");
    } catch (err) {
      console.error(`[unsubscribe] ${err.message}`);
      return page(503, "invalid");
    }
  };

  function report(userId, req) {
    try {
      let oneClick = false;
      try {
        oneClick = readBody(req)["List-Unsubscribe"] === "One-Click";
      } catch {
        // An unreadable body still unsubscribed.
      }
      if (typeof userId === "string") analytics({ distinctId: userId, event: "briefing_unsubscribed", properties: { via: oneClick ? "one_click" : "page" } });
    } catch (err) {
      console.error(`[unsubscribe] analytics: ${err.message}`);
    }
  }
}

export default createHandler();
