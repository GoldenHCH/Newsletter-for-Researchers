import {
  clientIp,
  defaultStore,
  isChecked,
  isEmail,
  neonAuth,
  nextBriefing,
  normalizeEmail,
  pickDois,
  readBody,
  readCookie,
  redirect,
  send,
  sessionCookie,
  wantsJson,
} from "../src/accounts.js";
import { codeStep, doneStep, emailStep, errorStep, renderStepPage, requestedStep, requestStepPage } from "../src/followForm.js";
import { isUnverified } from "../src/identity.js";
import { firebaseSessionCookie } from "../src/firebaseSession.js";
import { connectorOrigin, safeReturnTo } from "../src/oauth.js";
import { openSignupEnabled, pickRequest } from "../src/openSignup.js";
import { REF_COOKIE, clearRefCookie, defaultReferralStore } from "../src/referrals.js";
import { trackLater, trackSignup } from "../src/analytics.js";
import {
  FAILED_CODE_PREFIX,
  REVIEWER_FAILURES_PER_DAY,
  appSessionReturn,
  defaultReviewerSignIn,
  isReviewerEmail,
  reviewerCodeMatches,
  reviewerConfig,
} from "../src/reviewer.js";

// POST /api/verify: check the 6-digit code. A good code verifies the email,
// creates or signs in the Neon Auth account, follows the papers and sets the
// session cookie, all in one step. Then the optional profile question shows.
// With OPEN_SIGNUP on, a post from /start also carries a page request (the DOI
// and OpenAlex author ID, or later=1): it is saved as a page_requests row, one
// per account, and the reader follows that paper. Without the flag it is ignored.
// A sign-in goes to /account, or to return_to when that is a same-origin
// /oauth/authorize path (src/oauth.js safeReturnTo): the connector's consent
// page. Anything else in return_to is dropped, so it can't be an open redirect.
// A new account made while the aw_ref cookie is set (an invite link, opened
// in the last 30 days) is recorded as the inviter's referral
// (src/referrals.js), and the cookie is cleared on any good code. A referral
// that can't be saved never blocks the sign-in.
// A new account also sends a signed_up event to PostHog (src/analytics.js),
// and a recorded referral sends referral_recorded. Both are keyed by the uid
// the store resolved the Neon id to (src/identity.js), the id every other
// event uses, so the reader is one PostHog person.
// The directory reviewer's address, on a connector sign-in with the reviewer
// variables set, never reaches Neon: the fixed code is checked here and a
// good one sets the app's __session cookie for the reviewer's Firebase user
// (src/reviewer.js). No account row, referral or event comes of it.
// Each outcome logs one line, without the address or the code:
//   [verify] reviewer: signed in | wrong code | limited | error

const CODE_ERRORS = new Set(["INVALID_OTP", "OTP_EXPIRED", "TOO_MANY_ATTEMPTS"]);

export function createHandler({
  store = () => defaultStore(),
  auth = () => neonAuth(),
  referrals = () => defaultReferralStore(),
  track = trackSignup,
  analytics = trackLater,
  now = () => new Date(),
  env = process.env,
  reviewerSignIn = defaultReviewerSignIn(env),
} = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      return send(res, 405, { json: { error: "method_not_allowed" }, headers: { Allow: "POST" } });
    }
    const body = readBody(req);
    const email = normalizeEmail(body.email);
    const code = String(body.code ?? "").replace(/\D/g, "");
    const mode = body.mode === "signin" ? "signin" : "follow";
    const returnTo = mode === "signin" ? safeReturnTo(body.return_to) : null;
    const request = openSignupEnabled() && mode === "follow" ? pickRequest(body) : null;
    const dois = pickDois(body.doi, undefined, request?.doi);
    const author = isChecked(body.author);
    const invite = readCookie(req, REF_COOKIE);
    const json = wantsJson(req);
    const reply = (status, fragment, error, headers) =>
      json
        ? send(res, status, { json: { ok: !error, error, html: fragment }, headers })
        : send(res, status, { html: renderStepPage({ ...requestStepPage(request), fragment }), headers });

    if (!isEmail(email)) {
      return reply(400, emailStep({ dois, author, mode, request, returnTo, error: "invalid_email" }), "invalid_email");
    }
    if (code.length !== 6) {
      return reply(400, codeStep({ email, dois, author, mode, request, returnTo, error: "invalid_code" }), "invalid_code");
    }

    const reviewer = returnTo ? reviewerConfig(env) : null;
    if (isReviewerEmail(reviewer, email)) {
      const key = `${FAILED_CODE_PREFIX}${email}`;
      let cookie;
      try {
        const db = store();
        // The attempt is written before the code is looked at, so a burst of
        // parallel guesses can't all slip under the cap (src/accounts.js).
        const attempt = await db.reserveCodeAttempt({ key, ip: clientIp(req) });
        if (attempt.count > REVIEWER_FAILURES_PER_DAY) {
          await db.releaseCodeAttempt(attempt.id);
          console.log("[verify] reviewer: limited");
          return reply(429, codeStep({ email, mode, returnTo, error: "rate_limited" }), "rate_limited");
        }
        if (!reviewerCodeMatches(reviewer, code)) {
          console.log("[verify] reviewer: wrong code");
          return reply(400, codeStep({ email, mode, returnTo, error: "invalid_code" }), "invalid_code");
        }
        await db.releaseCodeAttempt(attempt.id);
        const started = await reviewerSignIn(reviewer, connectorOrigin(req, env));
        cookie = { "Set-Cookie": firebaseSessionCookie(started.cookie, started.maxAge) };
      } catch (err) {
        console.error(`[verify] reviewer: error ${err.message}`);
        return reply(502, codeStep({ email, mode, returnTo, error: "send_failed" }), "send_failed");
      }
      console.log("[verify] reviewer: signed in");
      const next = appSessionReturn(returnTo);
      return json ? send(res, 200, { json: { ok: true, redirect: next }, headers: cookie }) : redirect(res, next, cookie);
    }

    let session;
    let created = true;
    try {
      const result = await auth().signIn(email, code);
      if (!result.ok && CODE_ERRORS.has(result.data?.code)) {
        return reply(400, codeStep({ email, dois, author, mode, request, returnTo, error: "invalid_code" }), "invalid_code");
      }
      const userId = result.data?.user?.id;
      if (!result.ok || !result.data?.token || !userId) {
        throw new Error(`Neon Auth ${result.status}: ${result.data?.code ?? "no session"}`);
      }
      // Picking their name on the paper's author list is the author claim.
      // The store keys the account by the reader's Firebase uid (resolved from
      // this Neon id) and keeps the verified address for the weekly send.
      const followed = await store().follow(userId, dois, author || Boolean(request?.authorId), email);
      const uid = followed?.userId ?? userId;
      if (request) created = Boolean(await store().createPageRequest(userId, request));
      let referred = false;
      if (followed?.created && invite) {
        try {
          referred = Boolean(await referrals().attribute(userId, invite, email));
        } catch (err) {
          console.error(`[verify] referral: ${err.message}`);
        }
      }
      if (referred) {
        try {
          analytics({ distinctId: uid, event: "referral_recorded", properties: { flow: mode } });
        } catch (err) {
          console.error(`[verify] analytics: ${err.message}`);
        }
      }
      if (followed?.created) {
        await track({ userId: uid, flow: mode, paperCount: dois.length, invited: Boolean(invite), pageRequest: Boolean(request) });
      }
      session = result.data;
    } catch (err) {
      console.error(`[verify] ${err.message}`);
      // An unverified app account holds this email (src/identity.js): retrying the code can't help.
      if (isUnverified(err)) return reply(409, errorStep("unverified_email"), "unverified_email");
      return reply(502, codeStep({ email, dois, author, mode, request, returnTo, error: "send_failed" }), "send_failed");
    }

    const signedIn = sessionCookie(session.token, session.session?.expiresAt);
    const cookie = { "Set-Cookie": invite ? [signedIn, clearRefCookie()] : signedIn };
    if (mode === "signin") {
      const next = returnTo ?? "/account";
      return json ? send(res, 200, { json: { ok: true, redirect: next }, headers: cookie }) : redirect(res, next, cookie);
    }
    if (request) return reply(200, requestedStep({ later: request.later, created }), undefined, cookie);
    return reply(200, doneStep({ next: nextBriefing(now()) }), undefined, cookie);
  };
}

export default createHandler();
