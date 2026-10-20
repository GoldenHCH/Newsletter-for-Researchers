import {
  defaultStore,
  isChecked,
  isEmail,
  neonAuth,
  nextBriefing,
  normalizeEmail,
  pickDois,
  readBody,
  redirect,
  send,
  sessionCookie,
  wantsJson,
} from "../src/accounts.js";
import { codeStep, doneStep, emailStep, renderStepPage } from "../src/followForm.js";

// POST /api/verify: check the 6-digit code. A good code verifies the email,
// creates or signs in the Neon Auth account, follows the papers and sets the
// session cookie, all in one step. Then the optional profile question shows.

const CODE_ERRORS = new Set(["INVALID_OTP", "OTP_EXPIRED", "TOO_MANY_ATTEMPTS"]);

export function createHandler({ store = () => defaultStore(), auth = () => neonAuth(), now = () => new Date() } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      return send(res, 405, { json: { error: "method_not_allowed" }, headers: { Allow: "POST" } });
    }
    const body = readBody(req);
    const email = normalizeEmail(body.email);
    const code = String(body.code ?? "").replace(/\D/g, "");
    const dois = pickDois(body.doi);
    const author = isChecked(body.author);
    const mode = body.mode === "signin" ? "signin" : "follow";
    const json = wantsJson(req);
    const reply = (status, fragment, error, headers) =>
      json
        ? send(res, status, { json: { ok: !error, error, html: fragment }, headers })
        : send(res, status, { html: renderStepPage({ fragment }), headers });

    if (!isEmail(email)) {
      return reply(400, emailStep({ dois, author, mode, error: "invalid_email" }), "invalid_email");
    }
    if (code.length !== 6) {
      return reply(400, codeStep({ email, dois, author, mode, error: "invalid_code" }), "invalid_code");
    }

    let session;
    try {
      const result = await auth().signIn(email, code);
      if (!result.ok && CODE_ERRORS.has(result.data?.code)) {
        return reply(400, codeStep({ email, dois, author, mode, error: "invalid_code" }), "invalid_code");
      }
      const userId = result.data?.user?.id;
      if (!result.ok || !result.data?.token || !userId) {
        throw new Error(`Neon Auth ${result.status}: ${result.data?.code ?? "no session"}`);
      }
      await store().follow(userId, dois, author);
      session = result.data;
    } catch (err) {
      console.error(`[verify] ${err.message}`);
      return reply(502, codeStep({ email, dois, author, mode, error: "send_failed" }), "send_failed");
    }

    const cookie = { "Set-Cookie": sessionCookie(session.token, session.session?.expiresAt) };
    if (mode === "signin") {
      return json ? send(res, 200, { json: { ok: true, redirect: "/account" }, headers: cookie }) : redirect(res, "/account", cookie);
    }
    return reply(200, doneStep({ next: nextBriefing(now()) }), undefined, cookie);
  };
}

export default createHandler();
