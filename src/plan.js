import { CALLS_PER_HOUR } from "./connector.js";
import { NOTES_PER_DAY, OPEN_NOTES } from "./notes.js";
import { MAX_MULTIPLIER, multiplier, scaled } from "./referrals.js";
import { VETS_PER_DAY } from "./vet.js";

// Afterword's two plans, Starter and Afterword Plus, behind a launch switch.
// Pure: no I/O. The stores read what planFor needs (referrals.usePlan, in
// src/referrals.js and its Firestore twin) and api/mcp.js and api/account.js
// pass it here.
//
// The switch is PAYWALL_START, an ISO date such as 2026-12-20. Unset or
// unparseable, the paywall is off: paywallOn is false and every caller keeps
// the limits it had before plans (invites and a call scale them, a call gives
// 3x for good). Set, every reader has a plan:
//
//   Afterword Plus  when ANY of: a subscription whose status is active,
//                   trialing or past_due (db/migrations/013_plans.sql, written
//                   by Stripe's webhook, src/billing.js); now is before the
//                   end of their trial; they are the Claude directory
//                   reviewer's account (src/reviewer.js), so an open review
//                   never meets a paywall; they are on Afterword's own team
//                   (accounts/{uid}.team in Firestore, src/team.js), and
//                   then with no limits at all (UNLIMITED).
//   Starter         everyone else.
//
// The trial starts at the later of the account's creation and PAYWALL_START,
// so readers who joined before launch get their 14 days from launch. It lasts
// TRIAL_DAYS. A recorded call with us (meetings.met_at, `npm run meeting`)
// adds CALL_DAYS: the trial then ends at max(start + TRIAL_DAYS, met_at) +
// CALL_DAYS, so a call after the trial ended gives 30 days from the call.
// While the paywall is on a call gives nothing for good.
//
// Invites still count on Starter: the invite multiplier (counted referrals
// and being invited, never the call) scales Starter's searches an hour,
// notes a day and open notes, rounded down and never above Plus. It never
// gives vets. Plus is the same for everyone.
//
// The team mark only counts with the paywall on. Off, everyone keeps the
// limits from before plans, the team included.
//
// Setting PAYWALL_START to a date still ahead puts every reader on their
// trial until 14 days after it: the paywall is on, nobody is on Starter yet.

export const DAY_MS = 24 * 3600 * 1000;
export const TRIAL_DAYS = 14;
export const CALL_DAYS = 30;
export const TIERS = Object.freeze(["starter", "plus"]);
export const REASONS = Object.freeze(["subscription", "trial", "call", "reviewer", "team"]);
export const PLUS_STATUSES = Object.freeze(["active", "trialing", "past_due"]);
export const SUBSCRIPTION_PLANS = Object.freeze(["monthly", "quarterly", "annual"]);
export const FEATURES = Object.freeze(["vet", "projects", "teams"]);
export const TIER_NAMES = Object.freeze({ starter: "Starter", plus: "Afterword Plus" });
// The Claude directory reviewer's uid. src/reviewer.js holds the same value
// (REVIEWER_UID); it isn't imported so this file stays clear of the sign-in
// code. test/plan.test.js checks the two match.
export const REVIEWER_ID = "directory-reviewer";

export const STARTER = Object.freeze({ callsPerHour: 3, notesPerDay: 5, openNotes: 20, vetsPerDay: 0 });
export const PLUS = Object.freeze({ callsPerHour: 30, notesPerDay: 45, openNotes: 300, vetsPerDay: 30 });
// The team's limits: none. Every cap compares a count with these, and no
// count reaches Infinity.
export const UNLIMITED = Object.freeze({ callsPerHour: Infinity, notesPerDay: Infinity, openNotes: Infinity, vetsPerDay: Infinity });

// PAYWALL_START as a Date, or null when it is unset or not a date.
export function paywallStart(env = process.env) {
  const raw = String(env?.PAYWALL_START ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(raw)) return null;
  const t = Date.parse(raw);
  return Number.isNaN(t) ? null : new Date(t);
}

export const paywallOn = (env = process.env) => paywallStart(env) !== null;

const dateOf = (value) => {
  if (value == null || value === "") return null;
  const d = value instanceof Date ? value : typeof value?.toDate === "function" ? value.toDate() : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};
const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS);

// Starter's limits at an invite multiplier, never above Plus. No vets.
export function starterLimits(m = 1) {
  const capped = Math.min(Math.max(1, Number(m) || 1), MAX_MULTIPLIER);
  return {
    callsPerHour: Math.min(scaled(STARTER.callsPerHour, capped), PLUS.callsPerHour),
    notesPerDay: Math.min(scaled(STARTER.notesPerDay, capped), PLUS.notesPerDay),
    openNotes: Math.min(scaled(STARTER.openNotes, capped), PLUS.openNotes),
    vetsPerDay: 0,
  };
}

// The limits with the paywall off, as they were before plans: invites and a
// call scale searches, notes a day and open notes; a call triples vets.
export function legacyLimits({ counted = 0, invited = false, met = false } = {}) {
  const m = multiplier({ counted, invited, met });
  return {
    callsPerHour: scaled(CALLS_PER_HOUR, m),
    notesPerDay: scaled(NOTES_PER_DAY, m),
    openNotes: scaled(OPEN_NOTES, m),
    vetsPerDay: met ? scaled(VETS_PER_DAY, MAX_MULTIPLIER) : VETS_PER_DAY,
  };
}

// When the reader's trial ends (a call included), or null without a paywall.
export function trialEnd({ createdAt = null, metAt = null } = {}, start) {
  if (!start) return null;
  const created = dateOf(createdAt);
  const from = created && created > start ? created : start;
  const base = addDays(from, TRIAL_DAYS);
  const met = dateOf(metAt);
  if (!met) return base;
  return addDays(met > base ? met : base, CALL_DAYS);
}

// row: what referrals.usePlan returns, { userId, createdAt, metAt,
// subscriptionStatus, subscriptionPlan, subscriptionPeriodEnd,
// subscriptionCancelAtPeriodEnd, counted, invited }, plus team (true for
// Afterword's own team, src/team.js); missing fields read as none.
// → {
//   paywall      whether PAYWALL_START is set
//   tier         "starter" | "plus"; null with the paywall off
//   reason       why Plus: "subscription" | "trial" | "call" | "reviewer" | "team"; null on Starter or with the paywall off
//   endsAt       when Plus ends for a trial or a call (a Date), else null
//   trialEndsAt  when the reader's trial ends or ended (a Date), null with the paywall off
//   met          whether a call is recorded
//   subscription { status, plan, periodEnd, cancelAtPeriodEnd } when a status
//                is on file, else null. cancelAtPeriodEnd: the reader
//                cancelled and it ends at periodEnd instead of renewing
//   invites      { counted, invited, multiplier } (the multiplier without the call)
//   limits       { callsPerHour, notesPerDay, openNotes, vetsPerDay }
// }
export function planFor(row, { now = new Date(), env = process.env } = {}) {
  const r = row ?? {};
  const counted = Number(r.counted) || 0;
  const invited = Boolean(r.invited);
  const met = Boolean(dateOf(r.metAt));
  const status = typeof r.subscriptionStatus === "string" && r.subscriptionStatus ? r.subscriptionStatus : null;
  const subscription = status
    ? {
        status,
        plan: SUBSCRIPTION_PLANS.includes(r.subscriptionPlan) ? r.subscriptionPlan : null,
        periodEnd: dateOf(r.subscriptionPeriodEnd),
        cancelAtPeriodEnd: r.subscriptionCancelAtPeriodEnd === true,
      }
    : null;
  const invites = { counted, invited, multiplier: multiplier({ counted, invited }) };
  const start = paywallStart(env);
  if (!start) {
    return { paywall: false, tier: null, reason: null, endsAt: null, trialEndsAt: null, met, subscription, invites, limits: legacyLimits({ counted, invited, met }) };
  }
  const at = dateOf(now) ?? new Date();
  const trialEndsAt = trialEnd(r, start);
  const plus = (reason, endsAt = null) => ({ paywall: true, tier: "plus", reason, endsAt, trialEndsAt, met, subscription, invites, limits: { ...PLUS } });
  if (r.team === true) return { ...plus("team"), limits: { ...UNLIMITED } };
  if (r.userId === REVIEWER_ID) return plus("reviewer");
  if (subscription && PLUS_STATUSES.includes(subscription.status)) return plus("subscription");
  if (at < trialEndsAt) return plus(met ? "call" : "trial", trialEndsAt);
  return { paywall: true, tier: "starter", reason: null, endsAt: null, trialEndsAt, met, subscription, invites, limits: starterLimits(invites.multiplier) };
}

// The plan when it can't be read (migration 013 not run, a database error):
// Starter's limits, no invites, so nobody gets more than they paid for. The
// reviewer's account stays on Plus, so a review in progress never breaks,
// and a team account (team: true, read from Firestore apart from the row)
// keeps having no limits.
export function fallbackPlan(userId = null, { env = process.env, team = false } = {}) {
  if (!paywallOn(env)) return planFor({ userId }, { env });
  if (userId === REVIEWER_ID || team === true) return planFor({ userId, team }, { env });
  return { paywall: true, tier: "starter", reason: null, endsAt: null, trialEndsAt: null, met: false, subscription: null, invites: { counted: 0, invited: false, multiplier: 1 }, limits: starterLimits(1), unread: true };
}

// Whether the plan includes a feature: "vet" (vet_paper), "projects",
// "teams". Everything is open with the paywall off; with it on, only Plus.
// An unknown feature is never included.
export function can(plan, feature) {
  if (!FEATURES.includes(feature)) return false;
  if (!plan?.paywall) return true;
  return plan.tier === "plus";
}

// Whether invites can still raise this Starter limit for the reader:
// they're on Starter, below the most invites give, and below Plus.
// key: "callsPerHour" | "notesPerDay" | "openNotes".
export function invitesCanRaise(plan, key) {
  if (!plan?.paywall || plan.tier !== "starter") return false;
  if (!["callsPerHour", "notesPerDay", "openNotes"].includes(key)) return false;
  if ((plan.invites?.multiplier ?? 1) >= MAX_MULTIPLIER) return false;
  return plan.limits[key] < Math.min(scaled(STARTER[key], MAX_MULTIPLIER), PLUS[key]);
}

// The analytics properties for a plan (docs/analytics/events.md): tier and
// plan_reason (the plan's reason), only with the paywall on. Named
// plan_reason so it never overwrites an event's own `reason` (vet_paper's
// not_arxiv and the rest). A call with no plan (signed out) sends both as
// null while the paywall is on.
export function planProps(plan, env = process.env) {
  if (plan) return plan.paywall ? { tier: plan.tier, plan_reason: plan.reason } : {};
  return paywallOn(env) ? { tier: null, plan_reason: null } : {};
}
