import crypto from "node:crypto";
import { readBody, send } from "../src/accounts.js";
import { KEY_HEADER } from "../src/contract.js";
import { defaultFirebaseSession } from "../src/firebaseSession.js";
import { bearerToken } from "../src/oauth.js";
import { can, fallbackPlan, paywallOn, planFor } from "../src/plan.js";
import { defaultReferralStore } from "../src/referrals.js";

// /api/plan: whether a reader's plan includes shared projects and teams, for
// the two places that can't read src/plan.js themselves. The rules stay in
// src/plan.js; this only reads the plan and answers.
//
//   POST  x-afterword-key: MCP_SHARED_KEY, { userId }   the Cloud Functions,
//         before a projects callable that adds something
//         (functions/src/projects/project-plan.service.ts). The key is the
//         one the connector sends the functions, going the other way.
//   GET   Authorization: Bearer <Firebase ID token>      the app, to show
//         "part of Afterword Plus" in place of the controls
//         (app/src/app/projects/services/project-plan.service.ts). Same-origin
//         only, and the token is not checked for revocation, as on
//         /api/connection: this answer hides buttons, the functions decide.
//
//   → 200 { paywall, tier, can: { projects, teams }, unread? }
//     paywall: PAYWALL_START is set. tier: "starter" | "plus", null with the
//     paywall off. can.*: src/plan.js can(), true for everything with the
//     paywall off. unread: the plan couldn't be read, so this is Starter
//     (src/plan.js fallbackPlan); only ever with the paywall on.
//   400 bad_user; 401 unauthorized; 403 cross_site; 405; 503 unavailable
//   (no MCP_SHARED_KEY here, or Firebase can't be asked).
//
// With the paywall off nothing is read: the answer is the same for everyone.

export const PLAN_FEATURES = Object.freeze(["projects", "teams"]);

const digest = (value) => crypto.createHash("sha256").update(String(value)).digest();
const sameKey = (given, expected) => typeof given === "string" && given.length > 0 && crypto.timingSafeEqual(digest(given), digest(expected));
// A Firebase uid: at most 128 characters, and never a path.
const isUserId = (value) => typeof value === "string" && value.length > 0 && value.length <= 128 && !/[\s/]/.test(value);

// What /api/plan answers for a plan from src/plan.js.
export function planAnswer(plan) {
  return {
    paywall: Boolean(plan?.paywall),
    tier: plan?.tier ?? null,
    can: Object.fromEntries(PLAN_FEATURES.map((feature) => [feature, can(plan, feature)])),
    ...(plan?.unread ? { unread: true } : {}),
  };
}

export function createHandler({
  referrals = () => defaultReferralStore(env),
  firebaseSession = () => defaultFirebaseSession(env),
  now = () => new Date(),
  env = process.env,
} = {}) {
  return async function handler(req, res) {
    const fail = (status, error, headers = {}) => send(res, status, { json: { error }, headers });
    const key = req.headers?.[KEY_HEADER];
    let userId;
    if (key !== undefined) {
      if (req.method !== "POST") return fail(405, "method_not_allowed", { Allow: "POST" });
      if (!env.MCP_SHARED_KEY) return fail(503, "unavailable");
      if (!sameKey(key, env.MCP_SHARED_KEY)) return fail(401, "unauthorized");
      userId = readBody(req).userId;
      if (!isUserId(userId)) return fail(400, "bad_user");
    } else {
      if (req.method !== "GET") return fail(405, "method_not_allowed", { Allow: "GET" });
      const site = req.headers?.["sec-fetch-site"];
      if (site && site !== "same-origin" && site !== "none") return fail(403, "cross_site");
      let user;
      try {
        user = await firebaseSession().idTokenUser(bearerToken(req), { checkRevoked: false });
      } catch (err) {
        console.error(`[plan] firebase: ${err.message}`);
        return fail(503, "unavailable");
      }
      if (!user) return fail(401, "unauthorized", { "WWW-Authenticate": "Bearer" });
      userId = user.user_id;
    }
    if (!paywallOn(env)) return send(res, 200, { json: planAnswer(planFor({ userId }, { env })) });
    let plan;
    try {
      plan = planFor(await referrals().usePlan(userId, undefined, { count: false }), { now: now(), env });
    } catch (err) {
      console.error(`[plan] ${err.message}`);
      plan = fallbackPlan(userId, { env });
    }
    return send(res, 200, { json: planAnswer(plan) });
  };
}

export default createHandler();
