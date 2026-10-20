import { defaultStore, send } from "../src/accounts.js";
import { renderUnsubscribePage } from "../src/accountPages.js";

// /unsubscribe?t=<token> (vercel.json rewrite), the link in every weekly
// email. GET shows a confirm button, so link scanners that prefetch the URL
// can't unsubscribe anyone. POST stops weekly emails for that account, with
// no sign-in: from the button, or from a mail client's one-click
// List-Unsubscribe-Post (RFC 8058). Account deletion is a separate request.

const TOKEN = /^[A-Za-z0-9_-]{32}$/;

export function createHandler({ store = () => defaultStore() } = {}) {
  return async function handler(req, res) {
    const token = String(req.query?.t ?? "");
    const page = (status, state) => send(res, status, { html: renderUnsubscribePage({ state, token }) });
    if (!TOKEN.test(token)) return page(404, "invalid");
    try {
      const db = store();
      if (req.method === "POST") {
        return (await db.unsubscribe(token)) ? page(200, "done") : page(404, "invalid");
      }
      return (await db.tokenExists(token)) ? page(200, "confirm") : page(404, "invalid");
    } catch (err) {
      console.error(`[unsubscribe] ${err.message}`);
      return page(503, "invalid");
    }
  };
}

export default createHandler();
