import { SESSION_COOKIE, defaultStore, readBody, readCookie, redirect, sameOriginPost, send } from "../src/accounts.js";
import { trackLater } from "../src/analytics.js";
import { sendWithResend } from "../src/authEmail.js";
import {
  BILLING_SENDER,
  billingConfigured,
  createCheckout,
  createPortal,
  defaultBillingStore,
  handleEvent,
  stripeClient,
  verifyEvent,
} from "../src/billing.js";
import { FIREBASE_SESSION_COOKIE, defaultFirebaseSession } from "../src/firebaseSession.js";
import { connectorOrigin } from "../src/oauth.js";
import { SUBSCRIPTION_PLANS } from "../src/plan.js";

// Stripe billing (src/billing.js, docs/build/billing.md). vercel.json
// rewrites each path here with ?route=:
//
//   POST /billing/checkout  form field plan=monthly|quarterly|annual, from
//                           the /account plan card. Signed in (Neon
//                           aw_session, else Firebase __session) and from
//                           this site (src/accounts.js sameOriginPost).
//                           → 303 to Stripe Checkout, or to the Billing
//                           Portal when the reader already has a live or
//                           paused subscription (on file, or at Stripe for
//                           their customer). Signed out → /account (the
//                           sign-in form); from another site or a bad plan →
//                           /account#plan, nothing done; Stripe or the
//                           database failing → /account?billing=error.
//                           Stripe sends the reader back to
//                           /account?billing=done or ?billing=cancel (no
//                           #fragment in a Stripe URL; api/account.js adds
//                           #plan), and the portal to ?billing=portal.
//   POST /billing/portal    Manage billing: the same checks → 303 to the
//                           Billing Portal, or /account#plan for a reader
//                           with no Stripe customer.
//   POST /billing/webhook   Stripe's events, verified against
//                           STRIPE_WEBHOOK_SECRET: 400 for a missing or bad
//                           Stripe-Signature, else handleEvent's answer (200,
//                           or 500 so Stripe retries).
//
// With STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET unset, checkout and portal
// answer 404 and the webhook 503 (so Stripe keeps retrying while the key is
// being set). Every other method gets 405.
//
// The webhook's signature is over the exact bytes Stripe sent, so the
// webhook reads the request stream itself (readRawBody) and never touches
// req.body. On Vercel's Node runtime req.body is a lazy getter: the body is
// parsed only when something reads it, and until then the stream still holds
// the raw bytes. api/auth-email.js reads Neon's signed webhook the same way.
//
// PostHog (docs/analytics/events.md), keyed by the reader's uid, without
// waiting: checkout_started { plan } when a Checkout Session is made,
// billing_portal_opened when a portal session is (from Manage billing, or
// from checkout for a reader already subscribed). The webhook's events
// (subscription_*, perk_owed) are sent from src/billing.js. No email, card
// details or Stripe ids go to PostHog.

const ROUTES = new Set(["checkout", "portal", "webhook"]);
const MAX_WEBHOOK_BYTES = 1_000_000;

// The request's bytes as sent. Vercel may already hold them as rawBody;
// otherwise the stream is read, up to max bytes.
export async function readRawBody(req, max = MAX_WEBHOOK_BYTES) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (typeof req.rawBody === "string") return Buffer.from(req.rawBody, "utf8");
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const bytes = Buffer.from(chunk);
    size += bytes.length;
    if (size > max) throw new Error("body too large");
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

export function createHandler({
  env = process.env,
  stripe = () => stripeClient(env),
  billing = () => defaultBillingStore(env),
  store = () => defaultStore(env),
  firebaseSession = () => defaultFirebaseSession(env),
  analytics = trackLater,
  notify = (message) => sendWithResend(message, { env: { ...env, EMAIL_FROM: BILLING_SENDER } }),
  verify = verifyEvent,
  readRaw = readRawBody,
} = {}) {
  const report = (event) => {
    try {
      analytics(event);
    } catch (err) {
      console.error(`[billing] analytics: ${err.message}`);
    }
  };

  // The signed-in reader, { userId, email }, or null. A Neon session first,
  // as /account reads it, then the app's Firebase session.
  async function reader(req) {
    const token = readCookie(req, SESSION_COOKIE);
    const neonUser = token ? await store().sessionUser(token) : null;
    if (neonUser) return { userId: neonUser.user_id, email: neonUser.email ?? "" };
    const appUser = await firebaseSession().user(readCookie(req, FIREBASE_SESSION_COOKIE));
    return appUser ? { userId: appUser.user_id, email: appUser.email ?? "" } : null;
  }

  async function webhook(req, res) {
    const fail = (status, error) => send(res, status, { json: { error } });
    const signature = req.headers?.["stripe-signature"];
    if (typeof signature !== "string" || !signature) return fail(400, "missing_signature");
    let event;
    try {
      event = verify(await readRaw(req), signature, env.STRIPE_WEBHOOK_SECRET.trim());
    } catch (err) {
      console.error(`[billing] webhook refused: ${err.type ?? "error"}`);
      return fail(400, "bad_signature");
    }
    let result;
    try {
      result = await handleEvent(event, { stripe: stripe(), store: billing(), notify, report, env });
    } catch (err) {
      // The ledger couldn't be written: nothing was handled, so Stripe retries.
      console.error(`[billing] ${event.type} ${event.id}: ${err.message}`);
      return fail(500, "unavailable");
    }
    if (result.status !== 200) return fail(result.status, result.outcome);
    return send(res, 200, { json: { received: true } });
  }

  // checkout and portal: a form post from the /account plan card.
  async function account(route, req, res) {
    if (!sameOriginPost(req)) return redirect(res, "/account#plan");
    let user;
    try {
      user = await reader(req);
    } catch (err) {
      console.error(`[billing] ${route}: session: ${err.message}`);
      return redirect(res, "/account?billing=error");
    }
    if (!user) return redirect(res, "/account");
    const origin = connectorOrigin(req, env);
    let result;
    try {
      if (route === "checkout") {
        const plan = readBody(req).plan;
        if (!SUBSCRIPTION_PLANS.includes(plan)) return redirect(res, "/account#plan");
        result = await createCheckout({ stripe: stripe(), store: billing(), user, plan, origin });
        if (result.kind === "checkout") report({ distinctId: user.userId, event: "checkout_started", properties: { plan } });
      } else {
        result = await createPortal({ stripe: stripe(), store: billing(), userId: user.userId, origin });
      }
    } catch (err) {
      console.error(`[billing] ${route}: ${err.type ?? ""} ${String(err.message).split("\n")[0].slice(0, 200)}`);
      return redirect(res, "/account?billing=error");
    }
    if (result.refused) {
      console.log(`[billing] ${route} refused: ${result.refused}`);
      return redirect(res, "/account#plan");
    }
    if (result.kind === "portal") report({ distinctId: user.userId, event: "billing_portal_opened", properties: {} });
    return redirect(res, result.url);
  }

  return async function handler(req, res) {
    const route = req.query?.route;
    if (!ROUTES.has(route)) return send(res, 404, { json: { error: "not_found" } });
    if (req.method !== "POST") return send(res, 405, { json: { error: "method_not_allowed" }, headers: { Allow: "POST" } });
    if (!billingConfigured(env)) {
      return route === "webhook" ? send(res, 503, { json: { error: "billing_not_configured" } }) : send(res, 404, { json: { error: "not_found" } });
    }
    if (route === "webhook") return webhook(req, res);
    return account(route, req, res);
  };
}

export default createHandler();
