import Stripe from "stripe";
import { neon } from "@neondatabase/serverless";
import { normalizeEmail } from "./accounts.js";
import { PLUS_STATUSES, SUBSCRIPTION_PLANS, TIER_NAMES } from "./plan.js";
import { escapeHtml } from "./site.js";

// Stripe subscriptions for Afterword Plus (docs/build/billing.md).
//
// A reader on /account picks monthly, quarterly or annual; POST
// /billing/checkout (api/billing.js) finds or makes their Stripe customer and
// sends them to Stripe Checkout. After they pay, Stripe calls POST
// /billing/webhook, and handleEvent below writes the subscription into the
// reader's account (migrations 013 and 014). src/plan.js then puts them on
// Afterword Plus while its status is active, trialing or past_due. There is
// no trial on Stripe's side: the 14-day trial is Afterword's own (src/plan.js).
//
// Billing is "configured" when STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are
// both set. Without them /account shows no subscribe buttons and the billing
// routes answer 404 or 503; nothing here is called.
//
// Prices are found by lookup_key, never by an id in the environment, so the
// sandbox and live accounts need no different settings: scripts/stripe-setup.js
// makes one product, "Afterword Plus", with the three prices below.
//
// The Stripe client uses the API version the installed SDK pins
// (stripe@23: 2026-11-18.endive). In that version a subscription's current
// period end is on each subscription item (items.data[].current_period_end),
// not on the subscription; each item carries its whole price
// (items.data[].price, a Price with lookup_key, not an expandable id), so a
// retrieved subscription needs no expand; and an invoice names its
// subscription under parent.subscription_details.subscription.
//
// The return URLs (success_url, cancel_url, the portal's return_url) carry
// no #fragment: /account?billing=done|cancel|portal, which api/account.js
// sends on to /account?plan=<notice>#plan so the reader lands on the plan card.
//
// Nothing here logs or stores card data, Stripe payloads or keys: only ids
// (customer, subscription, invoice, event), the status, the plan and dates.

export const PRODUCT_NAME = TIER_NAMES.plus;
export const LOOKUP_KEYS = Object.freeze({
  monthly: "afterword_plus_monthly",
  quarterly: "afterword_plus_quarterly",
  annual: "afterword_plus_annual",
});
// USD cents and the billing interval, as scripts/stripe-setup.js creates them.
export const PRICES = Object.freeze({
  monthly: Object.freeze({ amount: 1200, currency: "usd", interval: "month", intervalCount: 1 }),
  quarterly: Object.freeze({ amount: 3600, currency: "usd", interval: "month", intervalCount: 3 }),
  annual: Object.freeze({ amount: 10000, currency: "usd", interval: "year", intervalCount: 1 }),
});
// The Claude Pro perk: months earned by a reader's first purchase of each
// plan, once per reader ever, fulfilled by hand (scripts/perk.js).
export const PERK_KIND = "claude_pro";
export const PERK_MONTHS = Object.freeze({ monthly: 0, quarterly: 1, annual: 3 });
// The events the webhook endpoint is subscribed to (docs/build/billing.md).
export const WEBHOOK_EVENTS = Object.freeze([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
]);
export const DEFAULT_NOTIFY = "hello@afterword.fyi";
export const BILLING_SENDER = "Afterword billing <billing@afterword.fyi>";

const set = (value) => typeof value === "string" && value.trim() !== "";
export const billingConfigured = (env = process.env) => set(env?.STRIPE_SECRET_KEY) && set(env?.STRIPE_WEBHOOK_SECRET);
export const notifyAddress = (env = process.env) => (set(env?.BILLING_NOTIFY_EMAIL) ? env.BILLING_NOTIFY_EMAIL.trim() : DEFAULT_NOTIFY);

export const planOf = (lookupKey) => SUBSCRIPTION_PLANS.find((plan) => LOOKUP_KEYS[plan] === lookupKey) ?? null;

// "$12 a month", "$36 every 3 months", "$100 a year".
export function priceText(plan) {
  const p = PRICES[plan];
  const dollars = `$${p.amount % 100 ? (p.amount / 100).toFixed(2) : p.amount / 100}`;
  return p.intervalCount === 1 ? `${dollars} a ${p.interval}` : `${dollars} every ${p.intervalCount} ${p.interval}s`;
}

// The Stripe client: the injected one (tests), else one made from
// STRIPE_SECRET_KEY and shared across requests, else null when billing isn't
// configured. A restricted key is preferred (docs/build/billing.md lists what
// it needs).
let shared = null;
export function stripeClient(env = process.env, { client = null } = {}) {
  if (client) return client;
  if (!billingConfigured(env)) return null;
  const key = env.STRIPE_SECRET_KEY.trim();
  if (shared?.key !== key) shared = { key, stripe: new Stripe(key, { maxNetworkRetries: 2, timeout: 10_000 }) };
  return shared.stripe;
}

// The event from a webhook request, or a throw when the Stripe-Signature
// header doesn't match. raw: the request's bytes exactly as Stripe sent them
// (a Buffer), never a parsed and re-serialized body, which would no longer
// match the signature. The SDK also refuses a timestamp more than five
// minutes old, so a captured request can't be replayed later.
export function verifyEvent(raw, signature, secret) {
  return Stripe.webhooks.constructEvent(raw, signature, secret);
}

// A Stripe field that is an id or an expanded object, as the id.
const idOf = (value) => (typeof value === "string" ? value : typeof value?.id === "string" ? value.id : null);

// What the account keeps of a subscription: its id, customer, status, plan
// (from its price's lookup_key; null for a price that isn't one of ours),
// when the current period ends and whether it ends then instead of renewing
// (cancel_at_period_end, or a cancel_at no later than the period end), plus
// the user_id Checkout put in its metadata.
export function subscriptionState(sub) {
  const items = sub?.items?.data ?? [];
  const plan = items.map((item) => planOf(item?.price?.lookup_key)).find(Boolean) ?? null;
  const ends = items.map((item) => Number(item?.current_period_end)).filter((n) => Number.isFinite(n) && n > 0);
  const periodEnd = ends.length ? new Date(Math.max(...ends) * 1000) : null;
  const cancelAt = Number(sub?.cancel_at);
  const cancelAtPeriodEnd = sub?.cancel_at_period_end === true || (Number.isFinite(cancelAt) && cancelAt > 0 && (!periodEnd || cancelAt * 1000 <= periodEnd.getTime()));
  return {
    subscriptionId: idOf(sub),
    customerId: idOf(sub?.customer),
    status: typeof sub?.status === "string" ? sub.status : null,
    plan,
    periodEnd,
    cancelAtPeriodEnd,
    userId: typeof sub?.metadata?.user_id === "string" && sub.metadata.user_id ? sub.metadata.user_id : null,
  };
}

export const isLive = (status) => PLUS_STATUSES.includes(status);
// A subscription the reader manages in the portal rather than buying
// another: a live one, or one that is paused.
export const HELD_STATUSES = Object.freeze([...PLUS_STATUSES, "paused"]);
const isHeld = (status) => HELD_STATUSES.includes(status);

// The active price for a plan, by lookup_key, or null.
export async function findPrice(stripe, plan) {
  const { data } = await stripe.prices.list({ lookup_keys: [LOOKUP_KEYS[plan]], active: true, limit: 1 });
  return data?.[0] ?? null;
}

// A Billing Portal session for the reader: Manage billing.
// → { kind: "portal", url } or { refused: "no_customer" } when they have
// never opened Checkout (or { refused: "no_account" } without an account).
export async function createPortal({ stripe, store, userId, origin }) {
  const state = await store.state(userId);
  if (!state) return { refused: "no_account" };
  if (!state.customerId) return { refused: "no_customer" };
  const session = await stripe.billingPortal.sessions.create({ customer: state.customerId, return_url: `${origin}/account?billing=portal` });
  return { kind: "portal", url: session.url };
}

// Whether Stripe holds a subscription for this customer that is live or
// paused. Asked before every Checkout for a customer we already have, so two
// tabs (or a webhook not yet arrived) can't make a second subscription.
export async function hasHeldSubscription(stripe, customerId) {
  const { data } = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
  return (data ?? []).some((sub) => isHeld(sub?.status));
}

// A Checkout Session for one of the three plans. user: { userId, email }.
// → { kind: "checkout", url }; { kind: "portal", url } when the reader
// already has a live or paused subscription, on file or at Stripe (they
// change plans in the portal, never with a second subscription); or
// { refused } with "bad_plan", "no_account" (no account row: Checkout never
// makes one, as that would start a new trial) or "subscribed" (live on
// file, but no customer to open a portal for).
// Throws when Stripe or the store fails, or when a plan's price is missing.
export async function createCheckout({ stripe, store, user, plan, origin }) {
  if (!SUBSCRIPTION_PLANS.includes(plan)) return { refused: "bad_plan" };
  const state = await store.state(user.userId);
  if (!state) return { refused: "no_account" };
  if (isHeld(state.status)) {
    if (!state.customerId) return { refused: "subscribed" };
    return createPortal({ stripe, store, userId: user.userId, origin });
  }
  if (state.customerId && (await hasHeldSubscription(stripe, state.customerId))) {
    return createPortal({ stripe, store, userId: user.userId, origin });
  }
  const price = await findPrice(stripe, plan);
  if (!price) throw new Error(`no active price with lookup_key ${LOOKUP_KEYS[plan]} (run npm run stripe:setup)`);
  let customerId = state.customerId;
  if (!customerId) {
    // The idempotency key makes a double click, or a retry after the store
    // failed, reuse one customer instead of making two.
    const customer = await stripe.customers.create(
      { ...(user.email ? { email: user.email } : {}), metadata: { user_id: user.userId } },
      { idempotencyKey: `afterword-customer-${user.userId}` },
    );
    customerId = (await store.linkCustomer(user.userId, customer.id)) ?? customer.id;
  }
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: user.userId,
    line_items: [{ price: price.id, quantity: 1 }],
    subscription_data: { metadata: { user_id: user.userId } },
    metadata: { user_id: user.userId, plan },
    success_url: `${origin}/account?billing=done`,
    cancel_url: `${origin}/account?billing=cancel`,
  });
  return { kind: "checkout", url: session.url };
}

// The email to BILLING_NOTIFY_EMAIL when a perk is owed: who, how many
// months, which plan, and what to do. email may be null (no address on file).
export function perkNotice({ email, userId, months, plan, invoiceId, env = process.env }) {
  const lines = [
    `A reader earned the Claude Pro perk with their first ${plan} purchase of ${TIER_NAMES.plus}.`,
    ``,
    `Reader: ${email ?? `no address on file (uid ${userId})`}`,
    `Claude Pro: ${months} ${months === 1 ? "month" : "months"}`,
    `Plan: ${plan}`,
    ``,
    `Send it by hand, then mark it sent: npm run perk -- ${email ?? "<their email>"}`,
    `npm run perk lists every perk still owed.`,
  ];
  const text = lines.join("\n");
  return {
    to: notifyAddress(env),
    subject: `Claude Pro perk owed: ${months} ${months === 1 ? "month" : "months"} (${plan})`,
    text,
    html: `<pre style="white-space:pre-wrap;font:14px/20px ui-monospace,Menlo,monospace">${escapeHtml(text)}</pre>`,
    idempotencyKey: `perk-${invoiceId}`,
  };
}

// The analytics event for a subscription written over its prior state, or
// null. prior: { subscriptionId, status, plan, cancelAtPeriodEnd } as the
// account held it; next: what was written (a null plan keeps the prior one).
//   started  it is live now and wasn't (a new subscription, or a first payment)
//   ended    it was live and isn't (canceled, unpaid, …)
//   changed  the same subscription, with a new status, plan or cancel flag
export function subscriptionEvent(userId, prior, next) {
  const same = prior?.subscriptionId === next.subscriptionId;
  const was = same && isLive(prior?.status);
  const now = isLive(next.status);
  const plan = next.plan ?? (same ? (prior?.plan ?? null) : null);
  const cancel = Boolean(next.cancelAtPeriodEnd);
  if (!was && now) return { distinctId: userId, event: "subscription_started", properties: { plan } };
  if (was && !now) return { distinctId: userId, event: "subscription_ended", properties: { plan } };
  if (same && (prior.status !== next.status || prior.plan !== plan || Boolean(prior.cancelAtPeriodEnd) !== cancel)) {
    return { distinctId: userId, event: "subscription_changed", properties: { plan, status: next.status, cancel_at_period_end: cancel } };
  }
  return null;
}

// Logs an error without what it might carry: a Stripe error's type and code
// and the first line of its message, never a payload.
const brief = (err) => [err?.type, err?.code, String(err?.message ?? err).split("\n")[0].slice(0, 200)].filter(Boolean).join(" ");

// Handles one verified webhook event (api/billing.js checks the signature).
// deps: { stripe, store, notify(message), report(event), env }.
// → { status, outcome }: 200 for everything Stripe needn't send again
// (handled, a repeat, a type we don't use, an unknown user or price, which
// are logged), 500 when Stripe or the store failed, so Stripe retries. The
// event id is recorded first, so a repeat is skipped, and released again on
// a 500, so the retry is handled in full.
export async function handleEvent(event, { stripe, store, notify, report = () => {}, env = process.env }) {
  if (typeof event?.id !== "string" || typeof event?.type !== "string") return { status: 400, outcome: "bad_event" };
  if (!WEBHOOK_EVENTS.includes(event.type)) return { status: 200, outcome: "ignored" };
  if (!(await store.recordEvent(event.id, event.type))) return { status: 200, outcome: "duplicate" };

  const send = (e) => {
    if (!e) return;
    try {
      report(e);
    } catch (err) {
      console.error(`[billing] analytics: ${err.message}`);
    }
  };

  // Reads the subscription from Stripe (never the event's copy: events can
  // come out of order) and writes it to the reader's account.
  async function sync(subscriptionId, { userId: hint = null, linkCustomer = false } = {}) {
    const state = subscriptionState(await stripe.subscriptions.retrieve(subscriptionId));
    const userId = state.userId ?? hint ?? (state.customerId ? await store.userForCustomer(state.customerId) : null);
    if (!userId) {
      console.error(`[billing] ${event.type} ${event.id}: no reader for subscription ${state.subscriptionId}`);
      return { outcome: "unknown_user" };
    }
    if (!state.plan) {
      // A price that isn't one of ours. The subscription on file still gets
      // its status written (keeping the plan on file), so a cancellation is
      // never lost; any other subscription is left alone.
      const onFile = await store.state(userId);
      if (onFile?.subscriptionId !== state.subscriptionId) {
        console.error(`[billing] ${event.type} ${event.id}: subscription ${state.subscriptionId} has no Afterword Plus price`);
        return { outcome: "unknown_price", userId };
      }
      console.error(`[billing] ${event.type} ${event.id}: subscription ${state.subscriptionId} has no Afterword Plus price; its status is written, its plan kept`);
    }
    if (linkCustomer && state.customerId) await store.linkCustomer(userId, state.customerId);
    const result = await store.writeSubscription(userId, state);
    if (!result) {
      console.error(`[billing] ${event.type} ${event.id}: no account for the reader of subscription ${state.subscriptionId}`);
      return { outcome: "unknown_user" };
    }
    if (!result.written) {
      console.log(`[billing] ${event.type} ${event.id}: kept the reader's live subscription over ${state.subscriptionId} (${state.status})`);
      return { outcome: "stale", userId, state };
    }
    send(subscriptionEvent(userId, result.prior, state));
    return { outcome: "written", userId, state };
  }

  // The Claude Pro perk, on the first invoice of a subscription. The store's
  // unique constraints decide whether it is owed (once per reader, once per
  // invoice); a notice that fails to send leaves the perk owed and listed.
  async function perk(invoice, { userId, state }) {
    if (invoice.billing_reason !== "subscription_create") return "written";
    const months = PERK_MONTHS[state.plan] ?? 0;
    if (!months) return "written";
    const owed = await store.addPerk({ userId, kind: PERK_KIND, months, plan: state.plan, invoiceId: invoice.id });
    if (!owed) return "perk_exists";
    send({ distinctId: userId, event: "perk_owed", properties: { months, plan: state.plan } });
    try {
      const email = (await store.readerEmail(userId)) ?? (typeof invoice.customer_email === "string" ? invoice.customer_email : null);
      await notify(perkNotice({ email, userId, months, plan: state.plan, invoiceId: invoice.id, env }));
    } catch (err) {
      console.error(`[billing] perk ${owed.id} owed, notice not sent: ${brief(err)}`);
    }
    return "perk_owed";
  }

  try {
    const object = event.data?.object ?? {};
    let outcome = "ignored";
    if (event.type === "checkout.session.completed") {
      const subscriptionId = idOf(object.subscription);
      if (object.mode === "subscription" && subscriptionId) {
        const hint = object.client_reference_id || object.metadata?.user_id || null;
        outcome = (await sync(subscriptionId, { userId: hint, linkCustomer: true })).outcome;
      }
    } else if (event.type.startsWith("customer.subscription.")) {
      if (idOf(object)) outcome = (await sync(idOf(object))).outcome;
    } else if (event.type === "invoice.paid") {
      const subscriptionId = idOf(object.parent?.subscription_details?.subscription) ?? idOf(object.subscription);
      if (subscriptionId) {
        const synced = await sync(subscriptionId);
        outcome = synced.state ? await perk(object, synced) : synced.outcome;
      }
    }
    return { status: 200, outcome };
  } catch (err) {
    console.error(`[billing] ${event.type} ${event.id} failed, Stripe will retry: ${brief(err)}`);
    try {
      await store.forgetEvent(event.id);
    } catch (forgetErr) {
      console.error(`[billing] ${event.id} is still recorded, so its retries will be skipped; delete it from stripe_events: ${brief(forgetErr)}`);
    }
    return { status: 500, outcome: "retry" };
  }
}

// --- The billing store, Neon (migrations 013 and 014) ---
// The Firestore twin is src/firestoreBilling.js: same methods, same shapes.

const asDate = (value) => {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

const perkRow = (r) => ({
  id: String(r.id),
  userId: r.user_id,
  kind: r.kind,
  months: Number(r.months),
  plan: r.plan,
  invoiceId: r.invoice_id,
  owedAt: asDate(r.owed_at),
  sentAt: asDate(r.sent_at),
});

export function createBillingStore(sql) {
  // The account with this address, as meet() in src/referrals.js first looks
  // for it (meet goes on to the reader's Firebase user; billing needs the row).
  async function userByEmail(email) {
    const [found] = await sql`
      select a.user_id
      from accounts a left join neon_auth."user" u on u.id::text = a.user_id
      where lower(coalesce(u.email, a.email)) = ${normalizeEmail(email)}
      order by a.created_at limit 1`;
    return found?.user_id ?? null;
  }

  return {
    // The reader's billing fields, or null when they have no account row.
    // → { customerId, subscriptionId, status, plan, periodEnd }
    async state(userId) {
      const [row] = await sql`
        select stripe_customer_id, subscription_id, subscription_status, subscription_plan, subscription_period_end,
               subscription_cancel_at_period_end
        from accounts where user_id = ${userId}`;
      if (!row) return null;
      return {
        customerId: row.stripe_customer_id ?? null,
        subscriptionId: row.subscription_id ?? null,
        status: row.subscription_status ?? null,
        plan: row.subscription_plan ?? null,
        periodEnd: asDate(row.subscription_period_end),
        cancelAtPeriodEnd: Boolean(row.subscription_cancel_at_period_end),
      };
    },

    // Keeps the reader's Stripe customer. A customer already on file wins.
    // → the customer id now on the account, or null without an account row.
    async linkCustomer(userId, customerId) {
      const [row] = await sql`
        update accounts set stripe_customer_id = coalesce(stripe_customer_id, ${customerId})
        where user_id = ${userId} returning stripe_customer_id`;
      return row?.stripe_customer_id ?? null;
    },

    async userForCustomer(customerId) {
      const [row] = await sql`select user_id from accounts where stripe_customer_id = ${customerId}`;
      return row?.user_id ?? null;
    },

    // Writes a subscription's state, in one statement that locks the row, so
    // two events at once can't both read the old state. A live subscription
    // on file is never replaced by another subscription that isn't live. A
    // null plan (a price that isn't ours) keeps the plan on file.
    // → null without an account row, else { written, prior: { subscriptionId,
    // status, plan, cancelAtPeriodEnd } } with what the account held before.
    async writeSubscription(userId, { subscriptionId, status, plan, periodEnd, cancelAtPeriodEnd = false }) {
      const [row] = await sql`
        with prior as (
          select user_id, subscription_id, subscription_status, subscription_plan, subscription_cancel_at_period_end
          from accounts where user_id = ${userId} for update
        ),
        changed as (
          update accounts a
          set subscription_id = ${subscriptionId}, subscription_status = ${status},
              subscription_plan = coalesce(${plan}, a.subscription_plan), subscription_period_end = ${periodEnd},
              subscription_cancel_at_period_end = ${Boolean(cancelAtPeriodEnd)}
          from prior
          where a.user_id = prior.user_id
            and (prior.subscription_id is null or prior.subscription_id = ${subscriptionId}
                 or ${isLive(status)}::boolean or not coalesce(prior.subscription_status = any(${[...PLUS_STATUSES]}::text[]), false))
          returning a.user_id
        )
        select prior.subscription_id, prior.subscription_status, prior.subscription_plan, prior.subscription_cancel_at_period_end,
               exists (select 1 from changed) as written
        from prior`;
      if (!row) return null;
      return {
        written: Boolean(row.written),
        prior: {
          subscriptionId: row.subscription_id ?? null,
          status: row.subscription_status ?? null,
          plan: row.subscription_plan ?? null,
          cancelAtPeriodEnd: Boolean(row.subscription_cancel_at_period_end),
        },
      };
    },

    // The webhook's ledger. True the first time an event id is recorded.
    async recordEvent(id, type) {
      const rows = await sql`insert into stripe_events (id, type) values (${id}, ${type}) on conflict (id) do nothing returning id`;
      return rows.length > 0;
    },

    async forgetEvent(id) {
      await sql`delete from stripe_events where id = ${id}`;
    },

    // Records a perk if the reader has none of this kind and the invoice
    // earned none yet (both unique constraints, no read first).
    // → the perk, or null when it already existed.
    async addPerk({ userId, kind, months, plan, invoiceId }) {
      const [row] = await sql`
        insert into perks (user_id, kind, months, plan, invoice_id)
        values (${userId}, ${kind}, ${months}, ${plan}, ${invoiceId})
        on conflict do nothing
        returning id, user_id, kind, months, plan, invoice_id, owed_at, sent_at`;
      return row ? perkRow(row) : null;
    },

    // The reader's perk of a kind, or null. → { months, plan, owedAt, sentAt }
    async perk(userId, kind = PERK_KIND) {
      const [row] = await sql`
        select id, user_id, kind, months, plan, invoice_id, owed_at, sent_at
        from perks where user_id = ${userId} and kind = ${kind}`;
      return row ? perkRow(row) : null;
    },

    // The reader's address: Neon Auth's while their row has a Neon id, else
    // accounts.email. Null when neither has one.
    async readerEmail(userId) {
      const [row] = await sql`
        select coalesce(u.email, a.email) as email
        from accounts a left join neon_auth."user" u on u.id::text = a.user_id
        where a.user_id = ${userId}`;
      return row?.email ?? null;
    },

    // Perks not yet marked sent, oldest first, each with the reader's address.
    async owedPerks() {
      const rows = await sql`
        select p.id, p.user_id, p.kind, p.months, p.plan, p.invoice_id, p.owed_at, p.sent_at, coalesce(u.email, a.email) as email
        from perks p
        left join accounts a on a.user_id = p.user_id
        left join neon_auth."user" u on u.id::text = p.user_id
        where p.sent_at is null
        order by p.owed_at`;
      return rows.map((r) => ({ ...perkRow(r), email: r.email ?? null }));
    },

    // Marks the perk of the reader with this address sent (the first date is
    // kept). → null when no account has the address; { userId, perk: null }
    // when they have no perk; else { userId, perk, already }.
    async markPerkSent(email, kind = PERK_KIND) {
      const userId = await userByEmail(email);
      if (!userId) return null;
      const [marked] = await sql`
        update perks set sent_at = now()
        where user_id = ${userId} and kind = ${kind} and sent_at is null
        returning id, user_id, kind, months, plan, invoice_id, owed_at, sent_at`;
      if (marked) return { userId, perk: perkRow(marked), already: false };
      const perk = await this.perk(userId, kind);
      return { userId, perk, already: Boolean(perk) };
    },
  };
}

export function defaultBillingStore(env = process.env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  return createBillingStore(neon(env.DATABASE_URL));
}
