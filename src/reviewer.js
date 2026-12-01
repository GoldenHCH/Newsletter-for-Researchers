import crypto from "node:crypto";
import { isEmail, normalizeEmail } from "./accounts.js";
import { createFirebaseSession } from "./firebaseSession.js";
import { safeReturnTo } from "./oauth.js";
import { EMAIL_CODE } from "./oauthServer.js";

// A sign-in for the Claude Connectors Directory reviewer, who can't read an
// inbox (docs/marketing/claude-directory-submission.md, fix 1). A signed-out
// reader connecting an assistant lands on the app's /sign-in, whose "Use an
// email code instead" opens the code form (src/oauthPages.js). For one
// address only, that form takes a fixed code instead of emailing one:
//
//   REVIEWER_EMAIL         the reviewer's address
//   REVIEWER_CODE          exactly 6 digits, typed where the emailed code goes
//   FIREBASE_WEB_API_KEY   the app's public web API key (app/src/environments)
//
// With any of the three unset, empty or malformed, reviewerConfig is null and
// every path behaves as before: the address gets an emailed code like anyone
// else, and the connector refuses tokens held by the reviewer's account
// (api/mcp.js), so turning the variables off also cuts off a connection made
// while they were on.
//
// What the shortcut can and can't do:
// - It works only on the connector's sign-in (mode=signin with a return_to
//   the authorize step accepts), never on /start or the account page.
// - The code is compared in constant time. Each wrong code is logged in
//   send_log under its own hash (never as an email sent), and after
//   REVIEWER_FAILURES_PER_DAY wrong codes in a day the address is refused
//   until the oldest falls out of the window. Every attempt is written
//   before its code is compared, so the cap holds for guesses sent in
//   parallel too; a right code's row is taken back. The usual per-IP limit
//   on code requests (src/accounts.js LIMITS) still applies to the code form.
// - It signs in exactly one Firebase user: uid REVIEWER_UID, made by the
//   seed (functions/src/seed/reviewer-seed-live.ts), and only while that
//   user's verified email is REVIEWER_EMAIL. It never adopts or creates
//   anyone else. The user is ordinary: no custom claims, no admin rights,
//   only its own notes and Library.
// - The session is the app's own Firebase session cookie (__session,
//   src/firebaseSession.js), minted from a custom token. The authorize step
//   then shows its usual "Continue as" consent page, and the Allow issues the
//   code for that uid. Nothing in src/oauthServer.js knows about reviewers.
// - No Neon Auth account, no accounts row, no follows, no referral and no
//   signed_up event (src/analytics.js) come from it. docs/analytics/events.md
//   says how to leave REVIEWER_UID out of the counts.
//
// Turn it off after the review: unset the three variables and redeploy
// (docs/build/go-live.md, "Directory reviewer account").

export const REVIEWER_UID = "directory-reviewer";
export const REVIEWER_FAILURES_PER_DAY = 10;
export const FAILED_CODE_PREFIX = "reviewer-failed:";
const CODE = /^\d{6}$/;
const SIGN_IN_TIMEOUT_MS = 4000;
const CUSTOM_TOKEN_URL = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken";

// { email, code, apiKey } when all three variables are usable, else null.
export function reviewerConfig(env = process.env) {
  const email = normalizeEmail(env.REVIEWER_EMAIL);
  const code = String(env.REVIEWER_CODE ?? "").trim();
  const apiKey = String(env.FIREBASE_WEB_API_KEY ?? "").trim();
  if (!isEmail(email) || !CODE.test(code) || !apiKey) return null;
  return { email, code, apiKey };
}

export function isReviewerEmail(config, email) {
  return Boolean(config) && normalizeEmail(email) === config.email;
}

// Constant time whatever the input's length: both sides are hashed first.
export function reviewerCodeMatches(config, code) {
  if (!config) return false;
  const digest = (value) => crypto.createHash("sha256").update(String(value ?? "")).digest();
  return crypto.timingSafeEqual(digest(code), digest(config.code));
}

// The authorize request to go back to, without email_code=1: that flag makes
// the authorize step skip the app's session cookie, and the reviewer's
// session is that cookie. null for anything safeReturnTo refuses.
export function appSessionReturn(returnTo) {
  const safe = safeReturnTo(returnTo);
  if (!safe) return null;
  const url = new URL(safe, "https://afterword.invalid");
  url.searchParams.delete(EMAIL_CODE);
  return safeReturnTo(`${url.pathname}${url.search}`);
}

// auth: Firebase Admin's Auth. session: createFirebaseSession({ auth }).
// Returns async (config, origin) => { cookie, maxAge } for the __session
// cookie, or throws when the reviewer account isn't set up as described above.
export function createReviewerSignIn({ auth, session = createFirebaseSession({ auth }), fetchImpl = fetch }) {
  return async function reviewerSignIn(config, origin) {
    if (!config) throw new Error("the reviewer sign-in is off");
    const user = await auth.getUser(REVIEWER_UID);
    if (user.disabled || user.emailVerified !== true || normalizeEmail(user.email) !== config.email) {
      throw new Error("the reviewer account is disabled, unverified or has another email");
    }
    const token = await auth.createCustomToken(REVIEWER_UID);
    // The web API key may be limited to the site's referrers, so say where we are.
    const res = await fetchImpl(`${CUSTOM_TOKEN_URL}?key=${encodeURIComponent(config.apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Referer: `${origin}/` },
      body: JSON.stringify({ token, returnSecureToken: true }),
      signal: AbortSignal.timeout(SIGN_IN_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`Firebase custom-token sign-in ${res.status}`);
    const { idToken } = await res.json();
    return session.start(idToken);
  };
}

// For this deployment: Firebase Admin from FIREBASE_SERVICE_ACCOUNT, loaded on first use.
export function defaultReviewerSignIn(env = process.env) {
  return async (config, origin) => {
    const { getFirebase } = await import("./firebase.js");
    const { auth } = await getFirebase(env);
    return createReviewerSignIn({ auth })(config, origin);
  };
}
