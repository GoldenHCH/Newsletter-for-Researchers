import {
  clientIp,
  defaultStore,
  isChecked,
  isEmail,
  neonAuth,
  normalizeEmail,
  pickDois,
  readBody,
  send,
  wantsJson,
} from "../src/accounts.js";
import { codeStep, emailStep, renderStepPage } from "../src/followForm.js";

// POST /api/signup: start email-code sign-up (or sign-in) for an email, the
// paper DOIs to follow and the author flag. Sends a 6-digit code through
// Neon Auth, within the eng A2 limits. A new address and an existing account
// get the same panel, so nobody can test who has signed up.
// edit=1 ("Wrong address?") just returns the email step, filled in.

export function createHandler({ store = () => defaultStore(), auth = () => neonAuth() } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      return send(res, 405, { json: { error: "method_not_allowed" }, headers: { Allow: "POST" } });
    }
    const body = readBody(req);
    const email = normalizeEmail(body.email);
    const dois = pickDois(body.doi);
    const author = isChecked(body.author);
    const mode = body.mode === "signin" ? "signin" : "follow";
    const json = wantsJson(req);
    const reply = (status, fragment, error) =>
      json
        ? send(res, status, { json: { ok: !error, error, html: fragment } })
        : send(res, status, { html: renderStepPage({ fragment }) });

    if (isChecked(body.edit)) return reply(200, emailStep({ dois, author, email, mode }));
    if (!isEmail(email)) {
      return reply(400, emailStep({ dois, author, email, mode, error: "invalid_email" }), "invalid_email");
    }

    try {
      const db = store();
      const { id, limited } = await db.logCodeRequest({ email, ip: clientIp(req) });
      if (limited) {
        return reply(429, emailStep({ dois, author, email, mode, error: "rate_limited" }), "rate_limited");
      }
      const result = await auth().sendCode(email);
      if (!result.ok) throw new Error(`Neon Auth ${result.status}: ${result.data?.code ?? "no code"}`);
      await db.markSent(id);
    } catch (err) {
      console.error(`[signup] ${err.message}`);
      return reply(502, emailStep({ dois, author, email, mode, error: "send_failed" }), "send_failed");
    }
    return reply(200, codeStep({ email, dois, author, mode, resent: isChecked(body.resend) }));
  };
}

export default createHandler();
