import http from "node:http";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import Stripe from "stripe";
import { createHandler as billingHandler, readRawBody } from "../api/billing.js";
import { createHandler as accountHandler } from "../api/account.js";
import {
  LOOKUP_KEYS,
  PERK_MONTHS,
  WEBHOOK_EVENTS,
  billingConfigured,
  createBillingStore,
  handleEvent,
  notifyAddress,
  perkNotice,
  priceText,
  stripeClient,
  subscriptionEvent,
  subscriptionState,
} from "../src/billing.js";
import { createFirestoreBillingStore } from "../src/firestoreBilling.js";
import { createFirestoreAccountStore } from "../src/firestoreAccounts.js";
import { createFirestoreReferralStore } from "../src/firestoreReferrals.js";
import { COLLECTIONS } from "../src/firestoreSchema.js";
import { planActions, planBlock, renderAccountPage, renderPrivacyPage } from "../src/accountPages.js";
import { REVIEWER_ID, planFor } from "../src/plan.js";
import { keyMode, setupPrices } from "../scripts/stripe-setup.js";
import { listPerks, markSent } from "../scripts/perk.js";
import { fakeAuth, fakeFirestore } from "./support/fakeFirestore.js";

// Stripe billing (src/billing.js, api/billing.js): Checkout and the portal
// through the handler, the webhook through a real HTTP server with Stripe's
// own signature check, the Claude Pro perk, both billing stores, the /account
// plan card and the scripts. Stripe and Resend are always fakes; the keys
// below are obviously fake.

const ANN = "uidAnn000000000000000000001";
const BO = "uidBo0000000000000000000002";
const SECRET = "whsec_test_fake_secret";
const ENV = { STRIPE_SECRET_KEY: "sk_test_fake", STRIPE_WEBHOOK_SECRET: SECRET, PAYWALL_START: "2026-11-01" };
const NOW = new Date("2026-12-09T12:00:00Z");
const PERIOD_END = 1_799_000_000; // 2027-01-03

const signer = new Stripe("sk_test_fake");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

// --- Fakes ---

const PRICE_LIST = Object.entries(LOOKUP_KEYS).map(([plan, key]) => ({ id: `price_${plan}`, lookup_key: key, active: true }));

function sub({ id = "sub_1", status = "active", plan = "monthly", userId = ANN, customer = "cus_ann", end = PERIOD_END } = {}) {
  return {
    id,
    object: "subscription",
    customer,
    status,
    metadata: userId ? { user_id: userId } : {},
    items: { data: [{ id: `si_${id}`, price: { id: `price_${plan}`, lookup_key: LOOKUP_KEYS[plan] ?? "someone_elses_price" }, current_period_end: end }] },
  };
}

function fakeStripe({ subs = {}, fail = null } = {}) {
  const stripe = {
    subs,
    prices: { list: vi.fn(async ({ lookup_keys }) => ({ data: PRICE_LIST.filter((p) => lookup_keys.includes(p.lookup_key)) })) },
    customers: { create: vi.fn(async (params) => ({ id: "cus_new", email: params.email, metadata: params.metadata })) },
    checkout: { sessions: { create: vi.fn(async () => ({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" })) } },
    billingPortal: { sessions: { create: vi.fn(async () => ({ url: "https://billing.stripe.com/p/session/test_1" })) } },
    subscriptions: {
      list: vi.fn(async ({ customer }) => ({ data: Object.values(stripe.subs).filter((one) => one.customer === customer) })),
      retrieve: vi.fn(async (id) => {
        if (fail) throw fail;
        if (!stripe.subs[id]) throw Object.assign(new Error(`No such subscription: '${id}'`), { type: "StripeInvalidRequestError" });
        return stripe.subs[id];
      }),
    },
  };
  return stripe;
}

// Firestore with Ann and Bo's accounts (made by the account store, so they
// look as the app makes them), and the billing and referral stores on it.
async function world({ users = [{ uid: ANN, email: "ann@uni.edu" }, { uid: BO, email: "bo@uni.edu" }], now = () => NOW } = {}) {
  const firestore = fakeFirestore();
  const auth = fakeAuth(users);
  const accounts = createFirestoreAccountStore({ firestore, auth, now: () => new Date("2026-09-01T00:00:00Z") });
  for (const u of users) await accounts.follow(u.uid, [], false);
  return {
    firestore,
    auth,
    billing: createFirestoreBillingStore({ firestore, auth, now }),
    referrals: createFirestoreReferralStore({ firestore, auth, now }),
  };
}

function fakeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: "",
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    end(b = "") {
      this.body = String(b);
    },
  };
}

const formReq = (route, body = {}, { cookie = "aw_session=good", site = "same-origin", method = "POST" } = {}) => ({
  method,
  query: { route },
  headers: { host: "afterword.fyi", ...(cookie ? { cookie } : {}), ...(site ? { "sec-fetch-site": site } : {}) },
  body,
});

const sessions = () => ({ sessionUser: vi.fn(async (t) => (t === "good" ? { user_id: ANN, email: "ann@uni.edu" } : null)) });
const noAppSession = () => ({ user: vi.fn(async () => null) });

// --- Checkout and the portal ---

describe("POST /billing/checkout", () => {
  const setup = async ({ env = ENV, stripe = fakeStripe(), w = null } = {}) => {
    const w2 = w ?? (await world());
    const events = [];
    const handler = billingHandler({ env, stripe: () => stripe, billing: () => w2.billing, store: sessions, firebaseSession: noAppSession, analytics: (e) => events.push(e) });
    const run = async (req) => {
      const res = fakeRes();
      await handler(req, res);
      return res;
    };
    return { ...w2, stripe, events, run };
  };

  for (const plan of ["monthly", "quarterly", "annual"]) {
    it(`makes a customer and a Checkout Session for ${plan}`, async () => {
      const t = await setup();
      const res = await t.run(formReq("checkout", { plan }));
      expect(res.statusCode).toBe(303);
      expect(res.headers.location).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
      expect(t.stripe.prices.list).toHaveBeenCalledWith({ lookup_keys: [LOOKUP_KEYS[plan]], active: true, limit: 1 });
      expect(t.stripe.customers.create).toHaveBeenCalledWith({ email: "ann@uni.edu", metadata: { user_id: ANN } }, { idempotencyKey: `afterword-customer-${ANN}` });
      expect(t.stripe.checkout.sessions.create).toHaveBeenCalledWith({
        mode: "subscription",
        customer: "cus_new",
        client_reference_id: ANN,
        line_items: [{ price: `price_${plan}`, quantity: 1 }],
        subscription_data: { metadata: { user_id: ANN } },
        metadata: { user_id: ANN, plan },
        success_url: "https://afterword.fyi/account?billing=done",
        cancel_url: "https://afterword.fyi/account?billing=cancel",
      });
      // Stripe's URLs carry no #fragment: api/account.js adds #plan.
      const [params] = t.stripe.checkout.sessions.create.mock.calls[0];
      for (const url of [params.success_url, params.cancel_url]) expect(url).not.toContain("#");
      // A new customer has no subscriptions to ask Stripe about.
      expect(t.stripe.subscriptions.list).not.toHaveBeenCalled();
      // No Stripe-side trial: the trial is Afterword's own.
      expect(JSON.stringify(t.stripe.checkout.sessions.create.mock.calls)).not.toContain("trial");
      expect((await t.billing.state(ANN)).customerId).toBe("cus_new");
      expect(await t.billing.userForCustomer("cus_new")).toBe(ANN);
      expect(t.events).toEqual([{ distinctId: ANN, event: "checkout_started", properties: { plan } }]);
    });
  }

  it("reuses a returning reader's customer", async () => {
    const t = await setup();
    await t.billing.linkCustomer(ANN, "cus_ann");
    await t.billing.writeSubscription(ANN, { subscriptionId: "sub_old", status: "canceled", plan: "monthly", periodEnd: null });
    const res = await t.run(formReq("checkout", { plan: "annual" }));
    expect(res.headers.location).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
    expect(t.stripe.customers.create).not.toHaveBeenCalled();
    expect(t.stripe.subscriptions.list).toHaveBeenCalledWith({ customer: "cus_ann", status: "all", limit: 100 });
    expect(t.stripe.checkout.sessions.create.mock.calls[0][0].customer).toBe("cus_ann");
  });

  it("asks Stripe first, so a second tab can't make a second subscription", async () => {
    for (const status of ["active", "trialing", "past_due", "paused"]) {
      const t = await setup();
      await t.billing.linkCustomer(ANN, "cus_ann");
      // The first tab's subscription exists at Stripe; its webhook hasn't arrived.
      t.stripe.subs.sub_tab1 = sub({ id: "sub_tab1", status, customer: "cus_ann" });
      t.stripe.subs.sub_other = sub({ id: "sub_other", status: "active", customer: "cus_someone_else" });
      const res = await t.run(formReq("checkout", { plan: "monthly" }));
      expect(res.headers.location).toBe("https://billing.stripe.com/p/session/test_1");
      expect(t.stripe.checkout.sessions.create).not.toHaveBeenCalled();
      expect(t.events).toEqual([{ distinctId: ANN, event: "billing_portal_opened", properties: {} }]);
    }
    // Ended ones don't count.
    const t = await setup();
    await t.billing.linkCustomer(ANN, "cus_ann");
    t.stripe.subs.sub_old = sub({ id: "sub_old", status: "canceled", customer: "cus_ann" });
    t.stripe.subs.sub_inc = sub({ id: "sub_inc", status: "incomplete_expired", customer: "cus_ann" });
    expect((await t.run(formReq("checkout", { plan: "monthly" }))).headers.location).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
  });

  it("sends a reader whose subscription on file is paused to the portal", async () => {
    const t = await setup();
    await t.billing.linkCustomer(ANN, "cus_ann");
    await t.billing.writeSubscription(ANN, { subscriptionId: "sub_1", status: "paused", plan: "monthly", periodEnd: null });
    expect((await t.run(formReq("checkout", { plan: "annual" }))).headers.location).toBe("https://billing.stripe.com/p/session/test_1");
    expect(t.stripe.subscriptions.list).not.toHaveBeenCalled();
  });

  it("sends a reader who already subscribes to the portal instead", async () => {
    const t = await setup();
    await t.billing.linkCustomer(ANN, "cus_ann");
    await t.billing.writeSubscription(ANN, { subscriptionId: "sub_1", status: "past_due", plan: "monthly", periodEnd: null });
    const res = await t.run(formReq("checkout", { plan: "annual" }));
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe("https://billing.stripe.com/p/session/test_1");
    expect(t.stripe.billingPortal.sessions.create).toHaveBeenCalledWith({ customer: "cus_ann", return_url: "https://afterword.fyi/account?billing=portal" });
    expect(t.stripe.checkout.sessions.create).not.toHaveBeenCalled();
    expect(t.events).toEqual([{ distinctId: ANN, event: "billing_portal_opened", properties: {} }]);
  });

  it("sends a signed-out reader to sign in, and touches nothing", async () => {
    const t = await setup();
    const res = await t.run(formReq("checkout", { plan: "monthly" }, { cookie: "aw_session=expired" }));
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe("/account");
    expect(t.stripe.customers.create).not.toHaveBeenCalled();
    expect(t.events).toEqual([]);
  });

  it("takes the app's Firebase session when there is no Neon one", async () => {
    const t = await setup();
    const handler = billingHandler({
      env: ENV,
      stripe: () => t.stripe,
      billing: () => t.billing,
      store: () => {
        throw new Error("no Neon session to read");
      },
      firebaseSession: () => ({ user: vi.fn(async (c) => (c === "fb" ? { user_id: ANN, email: "ann@uni.edu" } : null)) }),
      analytics: () => {},
    });
    const res = fakeRes();
    await handler(formReq("checkout", { plan: "monthly" }, { cookie: "__session=fb" }), res);
    expect(res.headers.location).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
  });

  it("does nothing for a post from another site, or one that doesn't say", async () => {
    const t = await setup();
    for (const site of ["cross-site", "same-site", null]) {
      const res = await t.run(formReq("checkout", { plan: "monthly" }, { site }));
      expect(res.statusCode).toBe(303);
      expect(res.headers.location).toBe("/account#plan");
    }
    expect(t.stripe.prices.list).not.toHaveBeenCalled();
    expect(t.events).toEqual([]);
  });

  it("refuses a plan that isn't one of the three", async () => {
    const t = await setup();
    for (const plan of ["weekly", "", undefined, ["monthly", "annual"]]) {
      const res = await t.run(formReq("checkout", { plan }));
      expect(res.headers.location).toBe("/account#plan");
    }
    expect(t.stripe.customers.create).not.toHaveBeenCalled();
    expect(t.stripe.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it("answers 404 when billing isn't configured, and 405 to a GET", async () => {
    for (const env of [{}, { STRIPE_SECRET_KEY: "sk_test_fake" }, { STRIPE_WEBHOOK_SECRET: SECRET }, { STRIPE_SECRET_KEY: " ", STRIPE_WEBHOOK_SECRET: SECRET }]) {
      const t = await setup({ env });
      for (const route of ["checkout", "portal"]) expect((await t.run(formReq(route, { plan: "monthly" }))).statusCode).toBe(404);
      expect(t.stripe.prices.list).not.toHaveBeenCalled();
    }
    const t = await setup();
    const res = await t.run(formReq("checkout", {}, { method: "GET" }));
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe("POST");
    expect((await t.run({ method: "POST", query: { route: "nope" }, headers: {} })).statusCode).toBe(404);
  });

  it("goes back to the plan card with a line when Stripe fails, and when there is no account row", async () => {
    const stripe = fakeStripe();
    stripe.checkout.sessions.create.mockRejectedValue(Object.assign(new Error("Stripe is down"), { type: "StripeAPIError" }));
    const t = await setup({ stripe });
    const res = await t.run(formReq("checkout", { plan: "monthly" }));
    expect(res.headers.location).toBe("/account?billing=error");
    expect(t.events).toEqual([]);

    const noRow = await setup({ w: await world({ users: [{ uid: BO, email: "bo@uni.edu" }] }) });
    const refused = await noRow.run(formReq("checkout", { plan: "monthly" }));
    expect(refused.headers.location).toBe("/account#plan");
    expect(noRow.stripe.customers.create).not.toHaveBeenCalled();
  });
});

describe("POST /billing/portal", () => {
  it("opens the portal for a reader with a customer, and sends billing_portal_opened", async () => {
    const w = await world();
    await w.billing.linkCustomer(ANN, "cus_ann");
    const stripe = fakeStripe();
    const events = [];
    const handler = billingHandler({ env: ENV, stripe: () => stripe, billing: () => w.billing, store: sessions, firebaseSession: noAppSession, analytics: (e) => events.push(e) });
    const res = fakeRes();
    await handler(formReq("portal"), res);
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe("https://billing.stripe.com/p/session/test_1");
    expect(stripe.billingPortal.sessions.create).toHaveBeenCalledWith({ customer: "cus_ann", return_url: "https://afterword.fyi/account?billing=portal" });
    expect(events).toEqual([{ distinctId: ANN, event: "billing_portal_opened", properties: {} }]);

    // No customer yet, cross-site, signed out: nothing opened.
    const none = fakeRes();
    await billingHandler({ env: ENV, stripe: () => stripe, billing: () => w.billing, store: () => ({ sessionUser: async () => ({ user_id: BO, email: "bo@uni.edu" }) }), firebaseSession: noAppSession, analytics: (e) => events.push(e) })(formReq("portal"), none);
    expect(none.headers.location).toBe("/account#plan");
    const cross = fakeRes();
    await handler(formReq("portal", {}, { site: "cross-site" }), cross);
    expect(cross.headers.location).toBe("/account#plan");
    const out = fakeRes();
    await handler(formReq("portal", {}, { cookie: "" }), out);
    expect(out.headers.location).toBe("/account");
    expect(stripe.billingPortal.sessions.create).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(1);
  });
});

// --- The webhook, over HTTP, with Stripe's own verifier ---

// A local server that hands the handler the request untouched, as Vercel
// does: the body is left in the stream for the handler to read.
async function serve(handler) {
  const server = http.createServer((req, res) => {
    req.query = Object.fromEntries(new URL(req.url, "http://x").searchParams);
    handler(req, res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

const evt = (id, type, object, extra = {}) => ({ id, object: "event", type, created: 1_765_000_000, livemode: false, data: { object }, ...extra });

async function webhookWorld({ stripe = fakeStripe(), env = ENV, notify = vi.fn().mockResolvedValue({ id: "re_1" }), w = null } = {}) {
  const w2 = w ?? (await world());
  const events = [];
  const handler = billingHandler({ env, stripe: () => stripe, billing: () => w2.billing, notify, analytics: (e) => events.push(e) });
  const server = await serve(handler);
  // payload: the exact text to send; signature: a header to send instead of a good one (null for none).
  const post = async (event, { payload = JSON.stringify(event), signature, secret = SECRET } = {}) => {
    const header = signature === undefined ? signer.webhooks.generateTestHeaderString({ payload, secret }) : signature;
    const res = await fetch(`${server.url}/api/billing?route=webhook`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(header ? { "stripe-signature": header } : {}) },
      body: payload,
    });
    return { status: res.status, json: await res.json() };
  };
  return { ...w2, stripe, events, notify, post, url: server.url, close: server.close };
}

describe("POST /billing/webhook", () => {
  let t;
  afterEach(async () => t?.close());

  it("verifies the signature over the raw bytes and writes the subscription", async () => {
    t = await webhookWorld();
    t.stripe.subs.sub_1 = sub({ status: "active", plan: "annual" });
    const res = await t.post(evt("evt_1", "customer.subscription.created", sub({ status: "incomplete" })));
    expect(res).toEqual({ status: 200, json: { received: true } });
    expect(t.stripe.subscriptions.retrieve).toHaveBeenCalledWith("sub_1");
    expect(await t.billing.state(ANN)).toEqual({ customerId: null, subscriptionId: "sub_1", status: "active", plan: "annual", periodEnd: new Date(PERIOD_END * 1000), cancelAtPeriodEnd: false });
    expect(t.events).toEqual([{ distinctId: ANN, event: "subscription_started", properties: { plan: "annual" } }]);
  });

  it("refuses a missing or bad signature, and a body that was re-serialized", async () => {
    t = await webhookWorld();
    t.stripe.subs.sub_1 = sub();
    const event = evt("evt_1", "customer.subscription.updated", sub());
    expect(await t.post(event, { signature: null })).toEqual({ status: 400, json: { error: "missing_signature" } });
    expect(await t.post(event, { secret: "whsec_someone_else" })).toEqual({ status: 400, json: { error: "bad_signature" } });
    expect(await t.post(event, { signature: "t=1,v1=deadbeef" })).toEqual({ status: 400, json: { error: "bad_signature" } });
    // Signed over the compact JSON, sent pretty-printed: the bytes differ.
    const compact = JSON.stringify(event);
    const header = signer.webhooks.generateTestHeaderString({ payload: compact, secret: SECRET });
    expect((await t.post(event, { payload: JSON.stringify(event, null, 2), signature: header })).status).toBe(400);
    // A signature from long ago (a replay) is refused by Stripe's tolerance.
    const old = signer.webhooks.generateTestHeaderString({ payload: compact, secret: SECRET, timestamp: Math.floor(Date.now() / 1000) - 3600 });
    expect((await t.post(event, { signature: old })).status).toBe(400);
    expect(t.stripe.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(t.firestore.rows(COLLECTIONS.stripeEvents).size).toBe(0);
  });

  it("skips an event id it has already handled", async () => {
    t = await webhookWorld();
    t.stripe.subs.sub_1 = sub();
    const event = evt("evt_1", "customer.subscription.updated", sub());
    expect((await t.post(event)).status).toBe(200);
    expect((await t.post(event)).status).toBe(200);
    expect(t.stripe.subscriptions.retrieve).toHaveBeenCalledTimes(1);
    expect(t.events).toHaveLength(1);
    expect([...t.firestore.rows(COLLECTIONS.stripeEvents).entries()]).toEqual([["evt_1", { type: "customer.subscription.updated", receivedAt: expect.anything() }]]);
  });

  it("writes Stripe's current state whatever order the events come in", async () => {
    t = await webhookWorld();
    // The subscription is active now; an older "past_due" snapshot arrives last.
    t.stripe.subs.sub_1 = sub({ status: "active" });
    await t.post(evt("evt_2", "customer.subscription.updated", sub({ status: "active" })));
    await t.post(evt("evt_1", "customer.subscription.updated", sub({ status: "past_due" })));
    expect((await t.billing.state(ANN)).status).toBe("active");
    // A stale event for an older, canceled subscription never replaces the live one.
    t.stripe.subs.sub_old = sub({ id: "sub_old", status: "canceled" });
    await t.post(evt("evt_3", "customer.subscription.deleted", sub({ id: "sub_old", status: "canceled" })));
    expect(await t.billing.state(ANN)).toMatchObject({ subscriptionId: "sub_1", status: "active" });
    expect(t.events.map((e) => e.event)).toEqual(["subscription_started"]);
  });

  it("puts a subscriber on Plus, and back on Starter after the subscription is deleted once the trial is over", async () => {
    t = await webhookWorld();
    const plan = async () => planFor(await t.referrals.usePlan(ANN, undefined, { count: false }), { now: NOW, env: ENV });
    expect(await plan()).toMatchObject({ tier: "starter" });
    t.stripe.subs.sub_1 = sub({ status: "active", plan: "monthly" });
    await t.post(evt("evt_1", "checkout.session.completed", { id: "cs_1", object: "checkout.session", mode: "subscription", subscription: "sub_1", customer: "cus_ann", client_reference_id: ANN }));
    expect(await plan()).toMatchObject({ tier: "plus", reason: "subscription", subscription: { status: "active", plan: "monthly" } });
    expect((await t.billing.state(ANN)).customerId).toBe("cus_ann");

    t.stripe.subs.sub_1 = sub({ status: "past_due", plan: "annual" });
    await t.post(evt("evt_2", "customer.subscription.updated", t.stripe.subs.sub_1));
    expect(await plan()).toMatchObject({ tier: "plus", reason: "subscription" });

    t.stripe.subs.sub_1 = sub({ status: "canceled", plan: "annual" });
    await t.post(evt("evt_3", "customer.subscription.deleted", t.stripe.subs.sub_1));
    expect(await plan()).toMatchObject({ tier: "starter", reason: null, subscription: { status: "canceled" } });
    expect(t.events).toEqual([
      { distinctId: ANN, event: "subscription_started", properties: { plan: "monthly" } },
      { distinctId: ANN, event: "subscription_changed", properties: { plan: "annual", status: "past_due", cancel_at_period_end: false } },
      { distinctId: ANN, event: "subscription_ended", properties: { plan: "annual" } },
    ]);
  });

  it("finds the reader by customer when the subscription has no user_id", async () => {
    t = await webhookWorld();
    await t.billing.linkCustomer(BO, "cus_bo");
    t.stripe.subs.sub_bo = sub({ id: "sub_bo", userId: null, customer: "cus_bo" });
    await t.post(evt("evt_1", "customer.subscription.updated", t.stripe.subs.sub_bo));
    expect((await t.billing.state(BO)).status).toBe("active");
  });

  it("logs and answers 200 for an unknown reader or an unknown price, writing nothing", async () => {
    t = await webhookWorld();
    t.stripe.subs.sub_x = sub({ id: "sub_x", userId: null, customer: "cus_nobody" });
    t.stripe.subs.sub_ghost = sub({ id: "sub_ghost", userId: "uidGhost00000000000000000001" });
    t.stripe.subs.sub_odd = sub({ id: "sub_odd", plan: "weekly" });
    for (const [n, id] of [["1", "sub_x"], ["2", "sub_ghost"], ["3", "sub_odd"]]) {
      expect(await t.post(evt(`evt_${n}`, "customer.subscription.updated", t.stripe.subs[id]))).toEqual({ status: 200, json: { received: true } });
    }
    expect((await t.billing.state(ANN)).subscriptionId).toBeNull();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("no reader for subscription sub_x"));
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("no account for the reader of subscription sub_ghost"));
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("sub_odd has no Afterword Plus price"));
    expect(t.events).toEqual([]);
  });

  it("answers 500 when Stripe fails and keeps nothing, so the retry is handled in full", async () => {
    t = await webhookWorld({ stripe: fakeStripe({ fail: Object.assign(new Error("Stripe is down"), { type: "StripeAPIError" }) }) });
    const event = evt("evt_1", "customer.subscription.updated", sub());
    expect(await t.post(event)).toEqual({ status: 500, json: { error: "retry" } });
    expect(t.firestore.rows(COLLECTIONS.stripeEvents).size).toBe(0);
    expect((await t.billing.state(ANN)).status).toBeNull();
    // Stripe is back: the same event is handled.
    t.stripe.subscriptions.retrieve.mockImplementation(async () => sub());
    expect((await t.post(event)).status).toBe(200);
    expect((await t.billing.state(ANN)).status).toBe("active");
  });

  it("answers 500 when the event ledger can't be written", async () => {
    const w = await world();
    w.billing.recordEvent = vi.fn().mockRejectedValue(new Error("database unavailable"));
    t = await webhookWorld({ w });
    expect((await t.post(evt("evt_1", "customer.subscription.updated", sub()))).status).toBe(500);
    expect(t.stripe.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("answers 503 when billing isn't configured, 405 to a GET, and 200 to an event type it doesn't use", async () => {
    t = await webhookWorld({ env: { STRIPE_SECRET_KEY: "sk_test_fake" } });
    expect((await t.post(evt("evt_1", "customer.subscription.updated", sub()))).status).toBe(503);
    await t.close();
    t = await webhookWorld();
    const get = await fetch(`${t.url}/api/billing?route=webhook`);
    expect(get.status).toBe(405);
    expect(await t.post(evt("evt_9", "charge.refunded", { id: "ch_1" }))).toEqual({ status: 200, json: { received: true } });
    expect(t.firestore.rows(COLLECTIONS.stripeEvents).size).toBe(0);
  });
});

describe("readRawBody", () => {
  it("returns the stream's bytes untouched, and a rawBody Vercel already holds", async () => {
    const bytes = Buffer.from('{"a": 1,\n "é": "x"}');
    const fromStream = await readRawBody({ async *[Symbol.asyncIterator]() { yield bytes.subarray(0, 5); yield bytes.subarray(5); } });
    expect(fromStream.equals(bytes)).toBe(true);
    expect((await readRawBody({ rawBody: bytes })).equals(bytes)).toBe(true);
    await expect(readRawBody({ async *[Symbol.asyncIterator]() { yield Buffer.alloc(11); } }, 10)).rejects.toThrow("body too large");
  });
});

// --- The Claude Pro perk ---

const invoice = ({ id = "in_1", subscription = "sub_1", reason = "subscription_create", email = "ann@pay.example" } = {}) => ({
  id,
  object: "invoice",
  billing_reason: reason,
  customer_email: email,
  parent: { type: "subscription_details", subscription_details: { subscription } },
});

describe("invoice.paid and the Claude Pro perk", () => {
  let t;
  afterEach(async () => t?.close());

  const pay = async (plan, inv = invoice(), id = `evt_${inv.id}`) => {
    t.stripe.subs[inv.parent.subscription_details.subscription] = sub({ id: inv.parent.subscription_details.subscription, plan });
    return t.post(evt(id, "invoice.paid", inv));
  };

  it("records 3 months for the first annual invoice, emails the owner, and sends perk_owed", async () => {
    t = await webhookWorld();
    expect((await pay("annual")).status).toBe(200);
    expect(await t.billing.perk(ANN)).toMatchObject({ userId: ANN, kind: "claude_pro", months: 3, plan: "annual", invoiceId: "in_1", sentAt: null });
    expect(t.notify).toHaveBeenCalledTimes(1);
    const [message] = t.notify.mock.calls[0];
    expect(message).toMatchObject({ to: "hello@afterword.fyi", idempotencyKey: "perk-in_1" });
    expect(message.text).toContain("Reader: ann@uni.edu");
    expect(message.text).toContain("Claude Pro: 3 months");
    expect(message.text).toContain("Plan: annual");
    expect(t.events).toContainEqual({ distinctId: ANN, event: "perk_owed", properties: { months: 3, plan: "annual" } });
    // The invoice also brings the subscription up to date.
    expect((await t.billing.state(ANN)).plan).toBe("annual");
  });

  it("records 1 month for quarterly and none for monthly", async () => {
    t = await webhookWorld();
    await pay("quarterly");
    expect(await t.billing.perk(ANN)).toMatchObject({ months: 1, plan: "quarterly" });
    await t.close();
    t = await webhookWorld();
    await pay("monthly");
    expect(await t.billing.perk(ANN)).toBeNull();
    expect(t.notify).not.toHaveBeenCalled();
    expect(t.events.map((e) => e.event)).not.toContain("perk_owed");
  });

  it("gives nothing for a second annual invoice, or to a reader who already had a perk", async () => {
    t = await webhookWorld();
    await pay("annual");
    await pay("annual", invoice({ id: "in_2", reason: "subscription_cycle" }));
    // A new annual subscription later: still once per reader ever.
    await pay("annual", invoice({ id: "in_3", subscription: "sub_2" }));
    // The same invoice again under a new event id.
    await pay("annual", invoice(), "evt_again");
    expect(t.firestore.rows(COLLECTIONS.perks).size).toBe(1);
    expect(t.notify).toHaveBeenCalledTimes(1);
    expect(t.events.filter((e) => e.event === "perk_owed")).toHaveLength(1);
  });

  it("keeps the perk owed and answers 200 when the notice can't be sent", async () => {
    t = await webhookWorld({ notify: vi.fn().mockRejectedValue(new Error("Resend 500")) });
    expect((await pay("annual")).status).toBe(200);
    expect(await t.billing.perk(ANN)).toMatchObject({ months: 3, sentAt: null });
    expect((await t.billing.owedPerks()).map((p) => p.email)).toEqual(["ann@uni.edu"]);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("notice not sent"));
  });

  it("uses BILLING_NOTIFY_EMAIL and the invoice's address when the account has none", () => {
    expect(notifyAddress({})).toBe("hello@afterword.fyi");
    expect(notifyAddress({ BILLING_NOTIFY_EMAIL: " golden@example.com " })).toBe("golden@example.com");
    const message = perkNotice({ email: null, userId: ANN, months: 1, plan: "quarterly", invoiceId: "in_9", env: { BILLING_NOTIFY_EMAIL: "golden@example.com" } });
    expect(message.to).toBe("golden@example.com");
    expect(message.text).toContain(`no address on file (uid ${ANN})`);
    expect(message.subject).toBe("Claude Pro perk owed: 1 month (quarterly)");
  });
});

// --- handleEvent and the pure parts ---

describe("handleEvent", () => {
  const deps = async (over = {}) => {
    const w = await world();
    return { w, stripe: fakeStripe(), store: w.billing, notify: vi.fn(), report: vi.fn(), env: ENV, ...over };
  };

  it("subscribes to exactly the five events the runbook lists, and ignores the rest without recording them", async () => {
    expect([...WEBHOOK_EVENTS]).toEqual(["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "invoice.paid"]);
    const d = await deps();
    expect(await handleEvent({ id: "evt_1", type: "customer.created", data: { object: {} } }, d)).toEqual({ status: 200, outcome: "ignored" });
    expect(await handleEvent({ type: "invoice.paid" }, d)).toEqual({ status: 400, outcome: "bad_event" });
    expect(await d.store.recordEvent("evt_1", "x")).toBe(true);
  });

  it("ignores a one-time Checkout and an invoice without a subscription", async () => {
    const d = await deps();
    expect(await handleEvent({ id: "evt_1", type: "checkout.session.completed", data: { object: { mode: "payment" } } }, d)).toEqual({ status: 200, outcome: "ignored" });
    expect(await handleEvent({ id: "evt_2", type: "invoice.paid", data: { object: { id: "in_1", parent: null } } }, d)).toEqual({ status: 200, outcome: "ignored" });
    expect(d.stripe.subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it("names its outcomes", async () => {
    const d = await deps();
    d.stripe.subs.sub_1 = sub({ plan: "annual" });
    expect(await handleEvent(evt("evt_1", "invoice.paid", invoice()), d)).toEqual({ status: 200, outcome: "perk_owed" });
    expect(await handleEvent(evt("evt_1", "invoice.paid", invoice()), d)).toEqual({ status: 200, outcome: "duplicate" });
    expect(await handleEvent(evt("evt_2", "invoice.paid", invoice({ id: "in_2", reason: "subscription_cycle" })), d)).toEqual({ status: 200, outcome: "written" });
    expect(await handleEvent(evt("evt_3", "invoice.paid", invoice()), d)).toEqual({ status: 200, outcome: "perk_exists" });
  });

  it("reads the subscription's period end from its items, and its plan from the price's lookup_key", () => {
    const s = sub({ plan: "quarterly" });
    s.items.data.push({ price: { lookup_key: LOOKUP_KEYS.quarterly }, current_period_end: PERIOD_END + 10 });
    expect(subscriptionState(s)).toEqual({ subscriptionId: "sub_1", customerId: "cus_ann", status: "active", plan: "quarterly", periodEnd: new Date((PERIOD_END + 10) * 1000), cancelAtPeriodEnd: false, userId: ANN });
    expect(subscriptionState({ id: "sub_2", customer: { id: "cus_x" }, status: "canceled", items: { data: [] } })).toEqual({ subscriptionId: "sub_2", customerId: "cus_x", status: "canceled", plan: null, periodEnd: null, cancelAtPeriodEnd: false, userId: null });
    // Cancelled at period end, or with a cancel_at no later than it; a cancel_at further out still renews first.
    expect(subscriptionState({ ...sub(), cancel_at_period_end: true }).cancelAtPeriodEnd).toBe(true);
    expect(subscriptionState({ ...sub(), cancel_at: PERIOD_END }).cancelAtPeriodEnd).toBe(true);
    expect(subscriptionState({ ...sub(), cancel_at: PERIOD_END + 86400 * 90 }).cancelAtPeriodEnd).toBe(false);
  });

  it("names the analytics event for each change", () => {
    const next = { subscriptionId: "sub_1", status: "active", plan: "monthly" };
    expect(subscriptionEvent(ANN, { subscriptionId: null, status: null, plan: null }, next)?.event).toBe("subscription_started");
    expect(subscriptionEvent(ANN, { subscriptionId: "sub_1", status: "incomplete", plan: "monthly" }, next)?.event).toBe("subscription_started");
    expect(subscriptionEvent(ANN, { subscriptionId: "sub_0", status: "active", plan: "monthly" }, next)?.event).toBe("subscription_started");
    expect(subscriptionEvent(ANN, { subscriptionId: "sub_1", status: "active", plan: "monthly" }, next)).toBeNull();
    expect(subscriptionEvent(ANN, { subscriptionId: "sub_1", status: "active", plan: "monthly" }, { ...next, plan: "annual" })).toEqual({ distinctId: ANN, event: "subscription_changed", properties: { plan: "annual", status: "active", cancel_at_period_end: false } });
    expect(subscriptionEvent(ANN, { subscriptionId: "sub_1", status: "active", plan: "monthly", cancelAtPeriodEnd: false }, { ...next, cancelAtPeriodEnd: true })).toEqual({ distinctId: ANN, event: "subscription_changed", properties: { plan: "monthly", status: "active", cancel_at_period_end: true } });
    // A price that isn't ours keeps the plan on file in the event too.
    expect(subscriptionEvent(ANN, { subscriptionId: "sub_1", status: "active", plan: "monthly" }, { ...next, plan: null, status: "canceled" })).toEqual({ distinctId: ANN, event: "subscription_ended", properties: { plan: "monthly" } });
    expect(subscriptionEvent(ANN, { subscriptionId: "sub_1", status: "trialing", plan: "monthly" }, { ...next, status: "unpaid" })).toEqual({ distinctId: ANN, event: "subscription_ended", properties: { plan: "monthly" } });
  });

  it("knows when billing is configured, prices in words, and makes no client without keys", () => {
    expect(billingConfigured({})).toBe(false);
    expect(billingConfigured({ STRIPE_SECRET_KEY: "sk_test_fake", STRIPE_WEBHOOK_SECRET: SECRET })).toBe(true);
    expect(stripeClient({})).toBeNull();
    const injected = fakeStripe();
    expect(stripeClient({}, { client: injected })).toBe(injected);
    expect(stripeClient(ENV)).toBeInstanceOf(Stripe);
    expect(["monthly", "quarterly", "annual"].map(priceText)).toEqual(["$12 a month", "$36 every 3 months", "$100 a year"]);
    expect(PERK_MONTHS).toEqual({ monthly: 0, quarterly: 1, annual: 3 });
  });
});

// --- Both stores ---

// A tagged-template stand-in for Neon's sql: records each query and answers
// from answer(text, values).
const fakeSql = (answer) => {
  const queries = [];
  const sql = vi.fn(async (strings, ...values) => {
    const text = strings.join("?").replace(/\s+/g, " ").trim();
    queries.push({ text, values });
    return answer(text, values);
  });
  return { sql, queries };
};

describe("billing stores (Neon and Firestore) return the same shapes", () => {
  const OWED = new Date("2026-12-09T12:00:00Z");
  const neonPerk = { id: 7, user_id: ANN, kind: "claude_pro", months: 3, plan: "annual", invoice_id: "in_1", owed_at: OWED, sent_at: null };
  const shape = (value) => (value && typeof value === "object" && !(value instanceof Date) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, shape(v)])) : value instanceof Date ? "date" : value === null ? null : typeof value);

  it("state, writeSubscription, addPerk, perk, owedPerks and markPerkSent", async () => {
    const w = await world({ now: () => OWED });
    const fs = w.billing;
    await fs.linkCustomer(ANN, "cus_ann");
    const fsWrite = await fs.writeSubscription(ANN, { subscriptionId: "sub_1", status: "active", plan: "annual", periodEnd: new Date(PERIOD_END * 1000) });
    const fsState = await fs.state(ANN);
    const fsPerk = await fs.addPerk({ userId: ANN, kind: "claude_pro", months: 3, plan: "annual", invoiceId: "in_1" });
    const fsOwed = await fs.owedPerks();
    const fsMarked = await fs.markPerkSent("ann@uni.edu");

    const neon = createBillingStore(
      fakeSql((text) => {
        if (text.startsWith("select stripe_customer_id")) return [{ stripe_customer_id: "cus_ann", subscription_id: "sub_1", subscription_status: "active", subscription_plan: "annual", subscription_period_end: new Date(PERIOD_END * 1000), subscription_cancel_at_period_end: false }];
        if (text.startsWith("with prior")) return [{ subscription_id: null, subscription_status: null, subscription_plan: null, subscription_cancel_at_period_end: false, written: true }];
        if (text.startsWith("insert into perks")) return [neonPerk];
        if (text.startsWith("select p.id")) return [{ ...neonPerk, email: "ann@uni.edu" }];
        if (text.startsWith("select a.user_id")) return [{ user_id: ANN }];
        if (text.startsWith("update perks")) return [{ ...neonPerk, sent_at: OWED }];
        return [];
      }).sql,
    );
    expect(shape(await neon.state(ANN))).toEqual(shape(fsState));
    expect(await neon.state(ANN)).toEqual(fsState);
    expect(await neon.writeSubscription(ANN, { subscriptionId: "sub_1", status: "active", plan: "annual", periodEnd: null })).toEqual(fsWrite);
    const neonAdded = await neon.addPerk({ userId: ANN, kind: "claude_pro", months: 3, plan: "annual", invoiceId: "in_1" });
    expect(shape(neonAdded)).toEqual(shape(fsPerk));
    expect({ ...neonAdded, id: "x" }).toEqual({ ...fsPerk, id: "x" });
    expect((await neon.owedPerks()).map(shape)).toEqual(fsOwed.map(shape));
    const neonMarked = await neon.markPerkSent("ann@uni.edu");
    expect(shape(neonMarked)).toEqual(shape(fsMarked));
    expect(neonMarked.already).toBe(false);
  });

  it("Neon: the SQL keeps one customer, one ledger row, one perk, and never replaces a live subscription with an ended one", async () => {
    const { sql, queries } = fakeSql((text) => {
      if (text.startsWith("update accounts set stripe_customer_id")) return [{ stripe_customer_id: "cus_first" }];
      if (text.startsWith("insert into stripe_events")) return [];
      if (text.startsWith("with prior")) return [];
      if (text.startsWith("insert into perks")) return [];
      return [];
    });
    const neon = createBillingStore(sql);
    expect(await neon.linkCustomer(ANN, "cus_second")).toBe("cus_first");
    expect(queries.at(-1).text).toContain("coalesce(stripe_customer_id, ?)");
    expect(await neon.recordEvent("evt_1", "invoice.paid")).toBe(false);
    expect(queries.at(-1).text).toContain("on conflict (id) do nothing");
    expect(await neon.writeSubscription(ANN, { subscriptionId: "sub_2", status: "canceled", plan: "monthly", periodEnd: null })).toBeNull();
    const write = queries.at(-1);
    expect(write.text).toContain("for update");
    expect(write.text).toContain("prior.subscription_id is null or prior.subscription_id = ?");
    expect(write.values).toContain(false);
    expect(write.values).toContainEqual(["active", "trialing", "past_due"]);
    expect(await neon.addPerk({ userId: ANN, kind: "claude_pro", months: 3, plan: "annual", invoiceId: "in_1" })).toBeNull();
    expect(queries.at(-1).text).toContain("on conflict do nothing");
    await neon.forgetEvent("evt_1");
    expect(queries.at(-1)).toEqual({ text: "delete from stripe_events where id = ?", values: ["evt_1"] });
  });

  it("Firestore: a customer on file wins, events and perks are unique, and an ended subscription doesn't replace a live one", async () => {
    const { billing, firestore } = await world();
    expect(await billing.linkCustomer(ANN, "cus_first")).toBe("cus_first");
    expect(await billing.linkCustomer(ANN, "cus_second")).toBe("cus_first");
    await expect(billing.linkCustomer(BO, "cus_first")).rejects.toThrow("another account");
    expect(await billing.linkCustomer("uidNobody0000000000000000001", "cus_x")).toBeNull();
    expect(await billing.recordEvent("evt_1", "invoice.paid")).toBe(true);
    expect(await billing.recordEvent("evt_1", "invoice.paid")).toBe(false);
    await billing.forgetEvent("evt_1");
    expect(await billing.recordEvent("evt_1", "invoice.paid")).toBe(true);

    await billing.writeSubscription(ANN, { subscriptionId: "sub_live", status: "active", plan: "monthly", periodEnd: null });
    expect(await billing.writeSubscription(ANN, { subscriptionId: "sub_old", status: "canceled", plan: "annual", periodEnd: null })).toEqual({ written: false, prior: { subscriptionId: "sub_live", status: "active", plan: "monthly", cancelAtPeriodEnd: false } });
    expect(await billing.writeSubscription(ANN, { subscriptionId: "sub_new", status: "trialing", plan: "annual", periodEnd: null })).toMatchObject({ written: true });
    expect(await billing.writeSubscription("uidNobody0000000000000000001", { subscriptionId: "sub_x", status: "active", plan: "monthly", periodEnd: null })).toBeNull();

    expect(await billing.addPerk({ userId: ANN, kind: "claude_pro", months: 3, plan: "annual", invoiceId: "in_1" })).toMatchObject({ months: 3 });
    expect(await billing.addPerk({ userId: ANN, kind: "claude_pro", months: 1, plan: "quarterly", invoiceId: "in_2" })).toBeNull();
    expect(await billing.addPerk({ userId: BO, kind: "claude_pro", months: 1, plan: "quarterly", invoiceId: "in_1" })).toBeNull();
    expect(firestore.rows(COLLECTIONS.perks).size).toBe(1);
    expect(await billing.markPerkSent("nobody@uni.edu")).toBeNull();
    expect(await billing.markPerkSent("bo@uni.edu")).toEqual({ userId: BO, perk: null, already: false });
    expect((await billing.markPerkSent("ann@uni.edu")).already).toBe(false);
    expect((await billing.markPerkSent("ann@uni.edu")).already).toBe(true);
    expect(await billing.owedPerks()).toEqual([]);
  });
});

// --- The /account plan card ---

const planOf = (row, env = ENV) => planFor({ userId: ANN, createdAt: new Date("2026-09-01"), ...row }, { now: NOW, env });
const STARTER = () => planOf({});
const SUBSCRIBED = () => planOf({ subscriptionStatus: "active", subscriptionPlan: "annual", subscriptionPeriodEnd: new Date("2027-12-01T18:00:00Z") });
const ON = { configured: true, notice: null, perk: null };
const noFree = (html) => expect(html).not.toMatch(/\bfree\b/i);

describe("the plan card's billing actions", () => {
  it("offers the three plans, each a form to /billing/checkout, with the perk where it applies", () => {
    const html = planBlock(STARTER(), ON);
    expect(html.match(/<form method="post" action="\/billing\/checkout">/g)).toHaveLength(3);
    for (const plan of ["monthly", "quarterly", "annual"]) expect(html).toContain(`<input type="hidden" name="plan" value="${plan}">`);
    expect(html).toContain("$12 a month, in US dollars.</p>");
    expect(html).toContain("$36 every 3 months, in US dollars. Your first 3-month subscription also brings 1 month of Claude Pro, which we email to you.");
    expect(html).toContain("$100 a year, in US dollars. Your first yearly subscription also brings 3 months of Claude Pro, which we email to you.");
    expect(html).toContain("It renews until you cancel it. You can cancel any time in Manage billing.");
    expect(html).not.toContain("/billing/portal");
    expect(html).not.toContain('class="button"');
    noFree(html);
    // A reader on their trial can subscribe too.
    expect(planBlock(planOf({ createdAt: new Date("2026-12-01") }), ON)).toContain("/billing/checkout");
  });

  it("drops the perk lines for a reader who already had one, and says an owed one will be emailed", () => {
    const owed = { months: 3, plan: "annual", sentAt: null };
    const html = planBlock(STARTER(), { ...ON, perk: owed });
    expect(html).not.toContain("also brings");
    expect(html).toContain("Your 3 months of Claude Pro will be emailed to you.");
    const sent = planBlock(SUBSCRIBED(), { ...ON, perk: { ...owed, sentAt: new Date() } });
    expect(sent).not.toContain("Claude Pro");
  });

  it("gives a subscriber their plan, renewal date and Manage billing", () => {
    const html = planBlock(SUBSCRIBED(), ON);
    expect(html).toContain("Your plan: Afterword Plus");
    expect(html).toContain("You subscribe to Afterword Plus, billed yearly. It renews Dec 1, 2027.");
    expect(html).toContain('<form method="post" action="/billing/portal"><button class="linkbutton" type="submit">Manage billing</button></form>');
    expect(html).toContain("It renews until you cancel it. Manage or cancel your subscription in Manage billing.");
    expect(html).not.toMatch(/invoices|card there/);
    expect(html).not.toContain("/billing/checkout");
    noFree(html);
    expect(planBlock(planOf({ subscriptionStatus: "past_due", subscriptionPlan: "monthly" }), ON)).toContain("Manage billing");
    expect(planBlock(planOf({ subscriptionStatus: "canceled", subscriptionPlan: "monthly" }), ON)).toContain("/billing/checkout");
  });

  it("says the plan may take a moment after Checkout, and when Checkout couldn't open", () => {
    const done = planBlock(STARTER(), { ...ON, notice: "done" });
    expect(done).toContain("Thanks for subscribing. Your plan may take a moment to show here");
    expect(planBlock(STARTER(), { ...ON, notice: "error" })).toContain("We couldn’t open the payment page just now.");
    expect(planBlock(STARTER(), { ...ON, notice: "cancel" })).toContain("You left the payment page before paying, so nothing changed.");
    expect(planBlock(SUBSCRIBED(), { ...ON, notice: "portal" })).toContain("Back from Manage billing. A change you made there may take a moment to show here.");
    expect(planBlock(STARTER(), { ...ON, notice: "nonsense" })).not.toContain('class="next"');
    noFree(done);
  });

  it("shows no buttons when billing isn't configured, for the reviewer, or without billing", () => {
    const off = planBlock(STARTER(), { ...ON, configured: false });
    expect(off).not.toContain("/billing/");
    noFree(off);
    expect(planBlock(planOf({ userId: REVIEWER_ID }), ON)).not.toContain("/billing/");
    expect(planActions(STARTER())).toBe("");
    expect(planBlock(STARTER())).toBe(planBlock(STARTER(), null));
  });

  it("the whole page, in every state, never says free", () => {
    const page = (plan, billing) =>
      renderAccountPage({ email: "ann@uni.edu", account: { unsubscribed_at: null }, follows: [], next: { label: "Monday, Dec 14" }, invite: { code: "AbCd1234", counted: 0, waiting: 0, invited: false, met: false, multiplier: 1 }, plan, billing });
    for (const plan of [STARTER(), SUBSCRIBED(), planOf({ createdAt: new Date("2026-12-01") })]) {
      for (const billing of [null, ON, { ...ON, configured: false }, { ...ON, notice: "done", perk: { months: 1, plan: "quarterly", sentAt: null } }]) noFree(page(plan, billing));
    }
    expect(page(STARTER(), ON)).toContain('id="plan"');
  });
});

describe("the plan card after a cancel, and for paused and unfinished subscriptions", () => {
  it("says a cancelled subscription ends on its date instead of renewing", () => {
    const plan = planOf({ subscriptionStatus: "active", subscriptionPlan: "annual", subscriptionPeriodEnd: new Date("2027-12-01T18:00:00Z"), subscriptionCancelAtPeriodEnd: true });
    const html = planBlock(plan, ON);
    expect(html).toContain("You subscribe to Afterword Plus, billed yearly. You cancelled it, so it ends Dec 1, 2027 at 12:00 PM CST instead of renewing.");
    expect(html).not.toContain("renews");
    expect(html).toContain("Manage your subscription in Manage billing.");
  });

  it("says ended only for canceled, unpaid and incomplete_expired", () => {
    for (const status of ["canceled", "unpaid", "incomplete_expired"]) {
      expect(planBlock(planOf({ subscriptionStatus: status, subscriptionPlan: "monthly" }), ON)).toContain("Your Afterword Plus subscription has ended.");
    }
    const incomplete = planBlock(planOf({ subscriptionStatus: "incomplete", subscriptionPlan: "monthly" }), ON);
    expect(incomplete).toContain("Your Afterword Plus subscription isn’t active yet: its first payment hasn’t gone through. Choose a plan below to pay again.");
    expect(incomplete).toContain("/billing/checkout");
    expect(incomplete).not.toContain("has ended");
    const paused = planBlock(planOf({ subscriptionStatus: "paused", subscriptionPlan: "monthly" }), ON);
    expect(paused).toContain("Your Afterword Plus subscription is paused. Manage billing below shows it.");
    expect(paused).toContain("/billing/portal");
    expect(paused).not.toContain("/billing/checkout");
    // Without the buttons, no pointer to them.
    const off = planBlock(planOf({ subscriptionStatus: "paused", subscriptionPlan: "monthly" }), { ...ON, configured: false });
    expect(off).toContain("Your Afterword Plus subscription is paused.");
    expect(off).not.toContain("below");
  });
});

describe("the cancel flag end to end", () => {
  let t;
  afterEach(async () => t?.close());

  it("is written from Stripe, read by usePlan and shown by the card", async () => {
    t = await webhookWorld();
    t.stripe.subs.sub_1 = { ...sub({ status: "active", plan: "annual" }), cancel_at_period_end: true };
    await t.post(evt("evt_1", "customer.subscription.updated", t.stripe.subs.sub_1));
    expect((await t.billing.state(ANN)).cancelAtPeriodEnd).toBe(true);
    const plan = planFor(await t.referrals.usePlan(ANN, undefined, { count: false }), { now: NOW, env: ENV });
    expect(plan).toMatchObject({ tier: "plus", subscription: { cancelAtPeriodEnd: true } });
    expect(planBlock(plan, ON)).toContain("You cancelled it, so it ends");
    expect(t.events).toEqual([{ distinctId: ANN, event: "subscription_started", properties: { plan: "annual" } }]);
    // Renewed again in the portal.
    t.stripe.subs.sub_1 = sub({ status: "active", plan: "annual" });
    await t.post(evt("evt_2", "customer.subscription.updated", t.stripe.subs.sub_1));
    expect(t.events.at(-1)).toEqual({ distinctId: ANN, event: "subscription_changed", properties: { plan: "annual", status: "active", cancel_at_period_end: false } });
  });
});

describe("a price that isn't ours on the subscription on file", () => {
  let t;
  afterEach(async () => t?.close());

  it("still writes its status, keeping the plan, so a cancelled reader loses Plus", async () => {
    t = await webhookWorld();
    t.stripe.subs.sub_1 = sub({ status: "active", plan: "monthly" });
    await t.post(evt("evt_1", "customer.subscription.created", t.stripe.subs.sub_1));
    // The price was replaced by one without our lookup_key, then the reader cancelled.
    t.stripe.subs.sub_1 = sub({ status: "canceled", plan: "retired" });
    expect(await t.post(evt("evt_2", "customer.subscription.deleted", t.stripe.subs.sub_1))).toEqual({ status: 200, json: { received: true } });
    expect(await t.billing.state(ANN)).toMatchObject({ subscriptionId: "sub_1", status: "canceled", plan: "monthly" });
    expect(planFor(await t.referrals.usePlan(ANN, undefined, { count: false }), { now: NOW, env: ENV }).tier).toBe("starter");
    expect(t.events.at(-1)).toEqual({ distinctId: ANN, event: "subscription_ended", properties: { plan: "monthly" } });
    // A different subscription with a foreign price is still left alone.
    t.stripe.subs.sub_2 = sub({ id: "sub_2", status: "active", plan: "retired" });
    await t.post(evt("evt_3", "customer.subscription.created", t.stripe.subs.sub_2));
    expect((await t.billing.state(ANN)).subscriptionId).toBe("sub_1");
  });
});

describe("/privacy names Stripe", () => {
  it("lists it as a processor with what it receives, and what an account keeps", () => {
    const html = renderPrivacyPage();
    expect(html).toContain("<strong>Stripe</strong> takes payment if you subscribe to Afterword Plus. It receives your email address and the payment details you enter on its checkout page, which Afterword never sees or stores.");
    expect(html).toContain("Stripe renews your subscription until you cancel it");
    expect(html).toContain("your Stripe customer and subscription IDs");
    noFree(html.replace(/free of charge/g, ""));
  });
});

// --- /account with billing ---

describe("/account with billing configured", () => {
  const deps = (env, perk = null) => {
    const analytics = vi.fn();
    return {
      env,
      now: () => NOW,
      analytics,
      store: () => ({
        sessionUser: vi.fn(async (t) => (t === "s" ? { user_id: ANN, email: "ann@uni.edu" } : null)),
        account: vi.fn().mockResolvedValue({ account: { unsubscribed_at: null }, follows: [] }),
        pageRequest: vi.fn().mockResolvedValue(null),
      }),
      notes: () => ({ notes: vi.fn().mockResolvedValue([]), paused: vi.fn().mockResolvedValue(false) }),
      oauth: () => ({ connections: vi.fn().mockResolvedValue([]) }),
      referrals: () => ({
        summary: vi.fn().mockResolvedValue({ code: "AbCd1234", counted: 0, waiting: 0, invited: false, met: false, multiplier: 1 }),
        usePlan: vi.fn().mockResolvedValue({ userId: ANN, createdAt: new Date("2026-09-01"), metAt: null, subscriptionStatus: null, subscriptionPlan: null, subscriptionPeriodEnd: null, counted: 0, invited: false }),
      }),
      billing: () => ({ perk: typeof perk === "function" ? perk : vi.fn().mockResolvedValue(perk) }),
    };
  };
  const view = async (d, query = {}) => {
    const res = fakeRes();
    await accountHandler(d)({ method: "GET", query, headers: { cookie: "aw_session=s", host: "afterword.fyi" } }, res);
    return res;
  };

  it("shows the choices, the done line and an owed perk, and account_viewed carries tier and reason", async () => {
    const d = deps(ENV, { months: 3, plan: "annual", sentAt: null });
    const res = await view(d, { plan: "done" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('action="/billing/checkout"');
    expect(res.body).toContain("Thanks for subscribing.");
    expect(res.body).toContain("Your 3 months of Claude Pro will be emailed to you.");
    noFree(res.body);
    const [[viewed]] = d.analytics.mock.calls;
    expect(viewed.event).toBe("account_viewed");
    expect(viewed.properties).toMatchObject({ tier: "starter", plan_reason: null });
  });

  it("sends a return from Stripe on to the plan card, without a loop", async () => {
    const d = deps(ENV);
    for (const notice of ["done", "cancel", "portal", "error"]) {
      const res = await view(d, { billing: notice });
      expect(res.statusCode).toBe(303);
      expect(res.headers.location).toBe(`/account?plan=${notice}#plan`);
    }
    // The page it lands on shows the line and doesn't redirect again.
    const landed = await view(d, { plan: "cancel" });
    expect(landed.statusCode).toBe(200);
    expect(landed.body).toContain("You left the payment page before paying, so nothing changed.");
    // Anything else is the plain page.
    expect((await view(d, { billing: "nonsense" })).statusCode).toBe(200);
    expect(d.analytics).toHaveBeenCalledTimes(2);
  });

  it("still shows the page when the perk can't be read, and shows no buttons without Stripe keys", async () => {
    const broken = deps(ENV, vi.fn().mockRejectedValue(new Error("relation perks does not exist")));
    const res = await view(broken);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('action="/billing/checkout"');
    const d = deps({ PAYWALL_START: "2026-11-01" });
    const off = await view(d);
    expect(off.body).not.toContain("/billing/");
    expect(d.analytics.mock.calls[0][0].properties).toMatchObject({ tier: "starter", plan_reason: null });
  });

  it("with PAYWALL_START unset the page and account_viewed are as before", async () => {
    const d = deps({ STRIPE_SECRET_KEY: "sk_test_fake", STRIPE_WEBHOOK_SECRET: SECRET });
    const res = await view(d);
    expect(res.body).not.toContain("/billing/");
    expect(res.body).not.toContain('id="plan"');
    expect(Object.keys(d.analytics.mock.calls[0][0].properties)).not.toContain("tier");
  });
});

// --- Scripts ---

describe("npm run stripe:setup", () => {
  const fakeCatalog = () => {
    const prices = [];
    const products = [];
    let n = 0;
    return {
      prices: {
        list: vi.fn(async ({ lookup_keys }) => ({ data: prices.filter((p) => lookup_keys.includes(p.lookup_key)).map((p) => ({ ...p, product: products.find((x) => x.id === p.product) })) })),
        create: vi.fn(async (params) => {
          if (params.transfer_lookup_key) for (const p of prices) if (p.lookup_key === params.lookup_key) p.lookup_key = null;
          const price = { id: `price_${++n}`, active: true, product: params.product, currency: params.currency, unit_amount: params.unit_amount, recurring: params.recurring, lookup_key: params.lookup_key };
          prices.push(price);
          return price;
        }),
      },
      products: {
        list: vi.fn(async () => ({ data: products })),
        create: vi.fn(async (params) => {
          const product = { id: `prod_${++n}`, ...params };
          products.push(product);
          return product;
        }),
      },
      all: prices,
    };
  };

  it("creates the product and three prices once, then finds them", async () => {
    const stripe = fakeCatalog();
    const log = vi.fn();
    const first = await setupPrices(stripe, { log });
    expect(Object.values(first.prices).map((p) => p.action)).toEqual(["created", "created", "created"]);
    expect(stripe.products.create).toHaveBeenCalledWith({ name: "Afterword Plus", metadata: { afterword: "plus" } });
    expect(stripe.all.map((p) => [p.lookup_key, p.unit_amount, p.currency, p.recurring.interval, p.recurring.interval_count])).toEqual([
      ["afterword_plus_monthly", 1200, "usd", "month", 1],
      ["afterword_plus_quarterly", 3600, "usd", "month", 3],
      ["afterword_plus_annual", 10000, "usd", "year", 1],
    ]);
    const again = await setupPrices(stripe, { log });
    expect(Object.values(again.prices).map((p) => p.action)).toEqual(["found", "found", "found"]);
    expect(stripe.products.create).toHaveBeenCalledTimes(1);
    expect(stripe.prices.create).toHaveBeenCalledTimes(3);
    // A wrong amount is replaced, moving the lookup_key.
    stripe.all[0].unit_amount = 999;
    const fixed = await setupPrices(stripe, { log });
    expect(fixed.prices.monthly.action).toBe("replaced");
    expect(stripe.prices.create.mock.calls.at(-1)[0]).toMatchObject({ lookup_key: "afterword_plus_monthly", transfer_lookup_key: true, unit_amount: 1200 });
  });

  it("tells live keys from test keys", () => {
    expect(["sk_test_fake", "rk_test_fake", "sk_live_fake", "rk_live_fake", "pk_test_fake", "", undefined].map(keyMode)).toEqual(["test", "test", "live", "live", null, null, null]);
  });
});

describe("npm run perk", () => {
  it("lists owed perks and marks one sent, sending perk_sent once", async () => {
    const w = await world();
    await w.billing.addPerk({ userId: ANN, kind: "claude_pro", months: 3, plan: "annual", invoiceId: "in_1" });
    const log = vi.fn();
    const owed = await listPerks({ store: w.billing, log });
    expect(owed).toHaveLength(1);
    expect(log.mock.calls.flat().join("\n")).toContain("ann@uni.edu · 3 months of Claude Pro · annual");
    const send = vi.fn();
    expect(await markSent("ann@uni.edu", { store: w.billing, send, log })).toEqual({ marked: true });
    expect(send).toHaveBeenCalledWith({ distinctId: ANN, event: "perk_sent", properties: { months: 3 } });
    expect(await markSent("ann@uni.edu", { store: w.billing, send, log })).toEqual({ marked: false });
    expect(send).toHaveBeenCalledTimes(1);
    await expect(markSent("bo@uni.edu", { store: w.billing, send, log })).rejects.toThrow("has no Claude Pro perk");
    await expect(markSent("nobody@uni.edu", { store: w.billing, send, log })).rejects.toThrow("no Afterword account");
    await listPerks({ store: w.billing, log });
    expect(log).toHaveBeenLastCalledWith("[perk] no perks owed");
  });
});

describe("billing events carry no email, card data or Stripe ids", () => {
  it("every property is a plan, a status, a count or nothing", async () => {
    const t = await webhookWorld();
    try {
      t.stripe.subs.sub_1 = sub({ plan: "annual" });
      await t.post(evt("evt_1", "checkout.session.completed", { mode: "subscription", subscription: "sub_1", customer: "cus_ann", client_reference_id: ANN }));
      await t.post(evt("evt_2", "invoice.paid", invoice()));
      expect(t.events.map((e) => e.event)).toEqual(["subscription_started", "perk_owed"]);
      expect(JSON.stringify(t.events)).not.toMatch(/@|cus_|sub_|in_1|evt_|price_/);
    } finally {
      await t.close();
    }
  });
});
