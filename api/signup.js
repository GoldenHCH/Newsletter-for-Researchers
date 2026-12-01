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
import { codeStep, emailStep, renderStepPage, requestStepPage } from "../src/followForm.js";
import { safeReturnTo } from "../src/oauth.js";
import { openSignupEnabled, pickRequest } from "../src/openSignup.js";
import { isReviewerEmail, reviewerConfig } from "../src/reviewer.js";

// POST /api/signup: start email-code sign-up (or sign-in) for an email, the
// paper DOIs to follow and the author flag. Sends a 6-digit code through
// Neon Auth, within the eng A2 limits. A new address and an existing account
// get the same panel, so nobody can test who has signed up.
// edit=1 ("Wrong address?") just returns the email step, filled in.
// With OPEN_SIGNUP on, a post from /start also carries the DOI and OpenAlex
// author ID of a page request (or later=1). Without the flag they're ignored.
// A sign-in may carry return_to (the connector's consent page); it rides
// along to /api/verify only if it is a same-origin /oauth/authorize path.
// The directory reviewer's address, on a connector sign-in with the reviewer
// variables set (src/reviewer.js), is logged against the limits like any
// request but gets no email: they type the fixed code. The panel is the same.

export function createHandler({ store = () => defaultStore(), auth = () => neonAuth(), env = process.env } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      return send(res, 405, { json: { error: "method_not_allowed" }, headers: { Allow: "POST" } });
    }
    const body = readBody(req);
    const email = normalizeEmail(body.email);
    const request = openSignupEnabled() ? pickRequest(body) : null;
    const dois = pickDois(body.doi, undefined, request?.doi);
    const author = isChecked(body.author);
    const mode = body.mode === "signin" ? "signin" : "follow";
    const returnTo = mode === "signin" ? safeReturnTo(body.return_to) : null;
    const json = wantsJson(req);
    const reply = (status, fragment, error) =>
      json
        ? send(res, status, { json: { ok: !error, error, html: fragment } })
        : send(res, status, { html: renderStepPage({ ...requestStepPage(request), fragment }) });

    if (isChecked(body.edit)) return reply(200, emailStep({ dois, author, email, mode, request, returnTo }));
    if (!isEmail(email)) {
      return reply(400, emailStep({ dois, author, email, mode, request, returnTo, error: "invalid_email" }), "invalid_email");
    }

    try {
      const db = store();
      const { id, limited } = await db.logCodeRequest({ email, ip: clientIp(req) });
      if (limited) {
        return reply(429, emailStep({ dois, author, email, mode, request, returnTo, error: "rate_limited" }), "rate_limited");
      }
      if (returnTo && isReviewerEmail(reviewerConfig(env), email)) {
        console.log("[signup] reviewer code request: no email sent");
      } else {
        const result = await auth().sendCode(email);
        if (!result.ok) throw new Error(`Neon Auth ${result.status}: ${result.data?.code ?? "no code"}`);
        await db.markSent(id);
      }
    } catch (err) {
      console.error(`[signup] ${err.message}`);
      return reply(502, emailStep({ dois, author, email, mode, request, returnTo, error: "send_failed" }), "send_failed");
    }
    return reply(200, codeStep({ email, dois, author, mode, request, returnTo, resent: isChecked(body.resend) }));
  };
}

export default createHandler();
