import { describe, it, expect, vi } from "vitest";
import {
  CALL_DAYS,
  PLUS,
  REVIEWER_ID,
  STARTER,
  TRIAL_DAYS,
  can,
  fallbackPlan,
  invitesCanRaise,
  legacyLimits,
  paywallOn,
  paywallStart,
  planFor,
  planProps,
  starterLimits,
  trialEnd,
} from "../src/plan.js";
import { REVIEWER_UID } from "../src/reviewer.js";
import { CALLS_PER_HOUR } from "../src/connector.js";
import { NOTES_PER_DAY, OPEN_NOTES } from "../src/notes.js";
import { VETS_PER_DAY } from "../src/vet.js";
import { inviteBlock, meetingBlock, planBlock, planLimitsText, renderAccountPage } from "../src/accountPages.js";
import { limitsHelp, renderConnectPage } from "../src/connectPage.js";
import { recordMeeting } from "../scripts/meeting.js";
import { createHandler as accountHandler } from "../api/account.js";

// The plan model (src/plan.js) and what the pages say about it.

const ON = { PAYWALL_START: "2026-12-20" };
const OFF = {};
const DAY = 24 * 3600 * 1000;
const at = (iso) => new Date(iso);
const START = at("2026-12-20T00:00:00Z");
const plus = (n) => new Date(START.getTime() + n * DAY);

describe("the launch switch", () => {
  it("is on only for a parseable ISO date", () => {
    expect(paywallStart(ON)).toEqual(START);
    expect(paywallStart({ PAYWALL_START: "2026-12-20T15:00:00Z" })).toEqual(at("2026-12-20T15:00:00Z"));
    for (const value of [undefined, "", "  ", "soon", "20/12/2026", "2026-13-45", "true"]) {
      expect(paywallStart({ PAYWALL_START: value })).toBeNull();
      expect(paywallOn({ PAYWALL_START: value })).toBe(false);
    }
    expect(paywallOn(ON)).toBe(true);
  });
});

describe("planFor", () => {
  it("with the paywall off, gives today's limits and no tier", () => {
    const p = planFor({ userId: "u", createdAt: at("2026-01-01"), counted: 2, invited: false }, { now: at("2027-06-01"), env: OFF });
    expect(p).toMatchObject({ paywall: false, tier: null, reason: null, endsAt: null, trialEndsAt: null });
    expect(p.limits).toEqual({ callsPerHour: CALLS_PER_HOUR * 2, notesPerDay: NOTES_PER_DAY * 2, openNotes: OPEN_NOTES * 2, vetsPerDay: VETS_PER_DAY });
    // A call is 3x for good, vets included, as before plans.
    const met = planFor({ metAt: at("2026-01-01") }, { env: OFF });
    expect(met.limits).toEqual(legacyLimits({ met: true }));
    expect(met.limits.vetsPerDay).toBe(VETS_PER_DAY * 3);
    expect(can(p, "vet")).toBe(true);
    expect(can(p, "teams")).toBe(true);
    expect(planProps(p, OFF)).toEqual({});
    expect(planProps(null, OFF)).toEqual({});
  });

  it("puts a new reader on their trial for 14 days from sign-up", () => {
    const createdAt = at("2027-01-05T10:00:00Z");
    const p = planFor({ createdAt }, { now: at("2027-01-10"), env: ON });
    expect(p).toMatchObject({ paywall: true, tier: "plus", reason: "trial" });
    expect(p.endsAt).toEqual(new Date(createdAt.getTime() + TRIAL_DAYS * DAY));
    expect(p.limits).toEqual(PLUS);
    expect(can(p, "vet")).toBe(true);
    expect(can(p, "projects")).toBe(true);
    expect(can(p, "teams")).toBe(true);
    expect(planProps(p, ON)).toEqual({ tier: "plus", plan_reason: "trial" });
  });

  it("puts a reader whose trial ended on Starter", () => {
    const createdAt = at("2027-01-05T10:00:00Z");
    const end = new Date(createdAt.getTime() + TRIAL_DAYS * DAY);
    expect(planFor({ createdAt }, { now: new Date(end.getTime() - 1), env: ON }).tier).toBe("plus");
    const p = planFor({ createdAt }, { now: end, env: ON });
    expect(p).toMatchObject({ tier: "starter", reason: null, endsAt: null, trialEndsAt: end });
    expect(p.limits).toEqual(STARTER);
    expect(can(p, "vet")).toBe(false);
    expect(can(p, "projects")).toBe(false);
    expect(can(p, "teams")).toBe(false);
    expect(can(p, "anything-else")).toBe(false);
    expect(planProps(p, ON)).toEqual({ tier: "starter", plan_reason: null });
  });

  it("counts an account older than PAYWALL_START from PAYWALL_START", () => {
    const old = { createdAt: at("2026-03-01") };
    expect(trialEnd(old, START)).toEqual(plus(TRIAL_DAYS));
    expect(planFor(old, { now: plus(TRIAL_DAYS - 1), env: ON })).toMatchObject({ tier: "plus", reason: "trial", endsAt: plus(TRIAL_DAYS) });
    expect(planFor(old, { now: plus(TRIAL_DAYS), env: ON }).tier).toBe("starter");
    // Before the launch date, everyone is on their trial.
    expect(planFor(old, { now: at("2026-12-10"), env: ON }).tier).toBe("plus");
    // No account row at all: counted from PAYWALL_START too.
    expect(planFor({}, { now: plus(1), env: ON })).toMatchObject({ tier: "plus", endsAt: plus(TRIAL_DAYS) });
  });

  it("adds 30 days after the trial for a call during it", () => {
    const row = { createdAt: at("2026-03-01"), metAt: plus(3) };
    const end = plus(TRIAL_DAYS + CALL_DAYS);
    const p = planFor(row, { now: plus(TRIAL_DAYS + 5), env: ON });
    expect(p).toMatchObject({ tier: "plus", reason: "call", endsAt: end, met: true });
    expect(planFor(row, { now: plus(2), env: ON }).reason).toBe("call");
    expect(planFor(row, { now: end, env: ON }).tier).toBe("starter");
  });

  it("gives 30 days from the call for a call after the trial ended", () => {
    const metAt = plus(40);
    const row = { createdAt: at("2026-03-01"), metAt };
    expect(planFor(row, { now: plus(39), env: OFF }).tier).toBeNull();
    const p = planFor(row, { now: plus(41), env: ON });
    expect(p).toMatchObject({ tier: "plus", reason: "call", endsAt: new Date(metAt.getTime() + CALL_DAYS * DAY) });
    expect(planFor(row, { now: plus(40 + CALL_DAYS), env: ON }).tier).toBe("starter");
    // With the paywall on a call gives nothing for good, and no 3x.
    expect(planFor(row, { now: plus(40 + CALL_DAYS), env: ON }).limits).toEqual(STARTER);
  });

  it("puts active, trialing and past_due subscriptions on Plus, and no other status", () => {
    const ended = { createdAt: at("2026-03-01"), subscriptionPlan: "quarterly", subscriptionPeriodEnd: at("2027-04-01") };
    const now = plus(100);
    for (const status of ["active", "trialing", "past_due"]) {
      const p = planFor({ ...ended, subscriptionStatus: status }, { now, env: ON });
      expect(p).toMatchObject({ tier: "plus", reason: "subscription", endsAt: null });
      expect(p.subscription).toEqual({ status, plan: "quarterly", periodEnd: at("2027-04-01"), cancelAtPeriodEnd: false });
      expect(p.limits).toEqual(PLUS);
    }
    for (const status of ["canceled", "unpaid", "incomplete", "incomplete_expired", "paused", null, ""]) {
      expect(planFor({ ...ended, subscriptionStatus: status }, { now, env: ON }).tier).toBe("starter");
    }
    // An unknown plan name is not passed on.
    expect(planFor({ ...ended, subscriptionStatus: "active", subscriptionPlan: "weekly" }, { now, env: ON }).subscription.plan).toBeNull();
  });

  it("keeps the directory reviewer on Plus always", () => {
    expect(REVIEWER_ID).toBe(REVIEWER_UID);
    const p = planFor({ userId: REVIEWER_UID, createdAt: at("2020-01-01") }, { now: at("2030-01-01"), env: ON });
    expect(p).toMatchObject({ tier: "plus", reason: "reviewer" });
    expect(can(p, "vet")).toBe(true);
    expect(fallbackPlan(REVIEWER_UID, { env: ON })).toMatchObject({ tier: "plus", reason: "reviewer" });
  });

  it("lets invites raise Starter, never past Plus or into vets", () => {
    const now = plus(100);
    const base = { createdAt: at("2026-03-01") };
    expect(planFor({ ...base, invited: true }, { now, env: ON }).limits).toEqual({ callsPerHour: 4, notesPerDay: 7, openNotes: 30, vetsPerDay: 0 });
    expect(planFor({ ...base, counted: 2 }, { now, env: ON }).limits).toEqual({ callsPerHour: 6, notesPerDay: 10, openNotes: 40, vetsPerDay: 0 });
    const most = planFor({ ...base, counted: 9, invited: true }, { now, env: ON });
    expect(most.limits).toEqual({ callsPerHour: 9, notesPerDay: 15, openNotes: 60, vetsPerDay: 0 });
    expect(invitesCanRaise(most, "callsPerHour")).toBe(false);
    expect(invitesCanRaise(planFor(base, { now, env: ON }), "notesPerDay")).toBe(true);
    // The call doesn't count toward the invite multiplier.
    expect(planFor({ ...base, metAt: at("2026-03-02") }, { now, env: ON }).limits).toEqual(STARTER);
    // On Plus invites change nothing.
    const onPlus = planFor({ ...base, counted: 9, subscriptionStatus: "active" }, { now, env: ON });
    expect(onPlus.limits).toEqual(PLUS);
    expect(invitesCanRaise(onPlus, "callsPerHour")).toBe(false);
    for (const m of [1, 1.5, 2, 3, 10]) {
      const l = starterLimits(m);
      expect(l.callsPerHour).toBeLessThanOrEqual(PLUS.callsPerHour);
      expect(l.notesPerDay).toBeLessThanOrEqual(PLUS.notesPerDay);
      expect(l.openNotes).toBeLessThanOrEqual(PLUS.openNotes);
      expect(l.vetsPerDay).toBe(0);
    }
  });

  it("falls back to Starter's limits when the plan can't be read", () => {
    const p = fallbackPlan("someone", { env: ON });
    expect(p).toMatchObject({ paywall: true, tier: "starter", unread: true });
    expect(p.limits).toEqual(STARTER);
    expect(fallbackPlan("someone", { env: OFF }).paywall).toBe(false);
    expect(planProps(null, ON)).toEqual({ tier: null, plan_reason: null });
  });
});

// --- Pages ---

const NOW = plus(3);
const FREE = /\bfree\b/i;
const states = {
  trial: planFor({ createdAt: at("2026-03-01") }, { now: NOW, env: ON }),
  call: planFor({ createdAt: at("2026-03-01"), metAt: plus(1) }, { now: NOW, env: ON }),
  monthly: planFor({ createdAt: at("2026-03-01"), subscriptionStatus: "active", subscriptionPlan: "monthly", subscriptionPeriodEnd: at("2027-02-05T12:00:00Z") }, { now: plus(60), env: ON }),
  annual: planFor({ createdAt: at("2026-03-01"), subscriptionStatus: "past_due", subscriptionPlan: "annual", subscriptionPeriodEnd: at("2027-02-05T12:00:00Z") }, { now: plus(60), env: ON }),
  subTrial: planFor({ createdAt: at("2026-03-01"), subscriptionStatus: "trialing", subscriptionPlan: "quarterly", subscriptionPeriodEnd: at("2027-02-05T12:00:00Z") }, { now: plus(60), env: ON }),
  reviewer: planFor({ userId: REVIEWER_UID }, { now: plus(60), env: ON }),
  starter: planFor({ createdAt: at("2026-03-01") }, { now: plus(60), env: ON }),
  starterAfterCall: planFor({ createdAt: at("2026-03-01"), metAt: plus(1) }, { now: plus(60), env: ON }),
  canceled: planFor({ createdAt: at("2026-03-01"), subscriptionStatus: "canceled", subscriptionPlan: "monthly" }, { now: plus(60), env: ON }),
  unread: fallbackPlan("u", { env: ON }),
};
const INVITE = { code: "AbCd1234", counted: 1, waiting: 1, invited: false, met: false, multiplier: 1.5 };
const page = (plan, extra = {}) =>
  renderAccountPage({ email: "ann@umn.edu", account: null, follows: [], next: { label: "Monday" }, invite: INVITE, meet: "/meet?from=account", plan, ...extra });

describe("the plan card", () => {
  it("names the tier, why and the limits now, in each state", () => {
    expect(planBlock(states.trial)).toContain('id="plan"');
    expect(planBlock(states.trial)).toContain("Your plan: Afterword Plus");
    expect(planBlock(states.trial)).toContain(`You’re on your trial: 14 days of Afterword Plus, until Jan 2, 2027 at 6:00 PM CST.`);
    expect(planBlock(states.trial)).toContain(`Your assistant’s limits now: 30 paper searches an hour, 45 notes a day, 300 open notes and 30 papers read in full a day.`);
    expect(planBlock(states.call)).toContain(`Your call with us added 30 days of Afterword Plus. It runs until Feb 1, 2027 at 6:00 PM CST.`);
    expect(planBlock(states.monthly)).toContain("You subscribe to Afterword Plus, billed monthly. It renews Feb 5, 2027.");
    expect(planBlock(states.annual)).toContain("billed yearly. It renews Feb 5, 2027. Your last payment didn’t go through.");
    expect(planBlock(states.subTrial)).toContain("billed every three months. Your first payment is due Feb 5, 2027.");
    expect(planBlock(states.reviewer)).toContain("Claude directory review account");
    expect(planBlock(states.starter)).toContain("Your plan: Starter");
    expect(planBlock(states.starter)).toContain("Your 14 days of Afterword Plus ended Jan 2, 2027 at 6:00 PM CST.");
    expect(planBlock(states.starter)).toContain(`Your assistant’s limits now: 3 paper searches an hour, 5 notes a day and 20 open notes. Reading papers in full is part of Afterword Plus.`);
    expect(planBlock(states.starterAfterCall)).toContain("Your trial and the 30 days from your call ended Feb 1, 2027 at 6:00 PM CST.");
    expect(planBlock(states.canceled)).toContain("Your Afterword Plus subscription has ended.");
    expect(planBlock(states.unread)).toContain("can’t be shown just now");
  });

  it("is on the account page only with the paywall on", () => {
    expect(page(states.trial)).toContain('<h2 class="title" id="plan">');
    expect(page(null)).not.toContain('id="plan"');
    expect(page(planFor({}, { env: OFF }))).not.toContain('id="plan"');
  });

  it("never says free in the plan, invite or call cards", () => {
    for (const [name, plan] of Object.entries(states)) {
      const blocks = [planBlock(plan), inviteBlock(INVITE, undefined, plan), meetingBlock(INVITE, "/meet?from=account", plan), meetingBlock({ ...INVITE, met: true }, null, plan)];
      for (const html of blocks) expect(html, name).not.toMatch(FREE);
      expect(page(plan), name).not.toMatch(FREE);
    }
    expect(inviteBlock(INVITE)).not.toMatch(FREE);
    expect(meetingBlock(INVITE, "/meet")).not.toMatch(FREE);
  });
});

describe("the invite and call cards with the paywall on", () => {
  it("say invites raise Starter only, with the numbers they give", () => {
    const html = inviteBlock(INVITE, "https://afterword.fyi", states.starter);
    expect(html).toContain("raises your Starter limits by half, up to 3 times Starter’s");
    expect(html).toContain("Invites don’t change Afterword Plus");
    // A new reader starts on their Plus trial, so the extra half is on Starter, not a start.
    expect(html).toContain("Joining through it raises their own Starter limits by half too.");
    expect(html).not.toContain("start with");
    expect(html).toContain(`Starter with your invites: ${planLimitsText(starterLimits(1.5))}.`);
    expect(html).not.toContain("That’s the most");
    const most = inviteBlock({ ...INVITE, counted: 9 }, "https://afterword.fyi", states.starter);
    expect(most).toContain(`Starter with your invites: ${planLimitsText(starterLimits(3))}. That’s the most invites can raise them.`);
    // Off, the card is as before plans.
    expect(inviteBlock(INVITE, "https://afterword.fyi")).toBe(inviteBlock(INVITE, "https://afterword.fyi", null));
  });

  it("say what a call gives in each state, and nothing untrue", () => {
    const ask = (plan) => meetingBlock(INVITE, "/meet?from=account", plan);
    const met = (plan) => meetingBlock({ ...INVITE, met: true }, null, plan);
    // No call yet: on Starter the days count from the call; on the trial, from its end.
    expect(ask(states.starter)).toContain("After the call, you get 30 days of Afterword Plus: 30 paper searches an hour");
    expect(ask(states.trial)).toContain("A call adds 30 days of Afterword Plus after your trial ends: 30 paper searches an hour");
    // A subscriber or the reviewer gets nothing from a call, so only the ask.
    for (const plan of [states.monthly, states.reviewer]) {
      expect(ask(plan)).toContain("Book a short call and tell us how you use Afterword.</p>");
      expect(ask(plan)).not.toMatch(/adds|you get/);
    }
    // Had the call: its days running, its days over, or (a subscriber) just thanks.
    expect(met(states.call)).toContain("Thanks for the call. It added 30 days of Afterword Plus, which run until Feb 1, 2027 at 6:00 PM CST.");
    expect(met(states.starterAfterCall)).toContain("Thanks for the call. The 30 days of Afterword Plus it added ended Feb 1, 2027 at 6:00 PM CST.");
    const subscriberAfterCall = planFor({ createdAt: at("2026-03-01"), metAt: plus(1), subscriptionStatus: "active", subscriptionPlan: "monthly" }, { now: plus(3), env: ON });
    for (const plan of [states.monthly, subscriberAfterCall, states.reviewer, states.unread]) expect(met(plan)).toContain('<p class="meta">Thanks for the call.</p>');
    // The plan knowing of the call is enough, even when the invite summary doesn't say.
    expect(meetingBlock(INVITE, null, states.call)).toContain("It added 30 days");
    expect(meetingBlock(INVITE, null, states.starter)).toBe("");
    expect(meetingBlock(INVITE, "/meet")).toBe(meetingBlock(INVITE, "/meet", null));
  });
});

describe("/connect's limits", () => {
  it("state each plan's numbers with the paywall on, and today's with it off", () => {
    expect(limitsHelp(false)).toBe(`Each account gets ${CALLS_PER_HOUR} paper searches an hour and ${VETS_PER_DAY} new paper vets a day. The tool says when to try again.`);
    const on = limitsHelp(true);
    expect(on).toContain("On Starter, an account gets 3 paper searches an hour, 5 notes a day and 20 open notes");
    expect(on).toContain("Afterword Plus gets 30 paper searches an hour, 45 notes a day, 300 open notes and 30 new paper vets a day.");
    expect(on).toContain('href="/account#plan"');
    const html = renderConnectPage({ qrSvg: "<svg></svg>", paywall: true });
    expect(html).toContain(on);
    expect(html).not.toMatch(FREE);
    expect(renderConnectPage({ qrSvg: "<svg></svg>", paywall: false })).toContain(limitsHelp(false));
  });
});

describe("npm run meeting with the paywall on", () => {
  it("records 30 days of Afterword Plus instead of 3x", async () => {
    const send = vi.fn();
    const log = vi.fn();
    const store = { meet: vi.fn().mockResolvedValue({ userId: "uidAnn", already: false }) };
    expect(await recordMeeting("ann@umn.edu", { store, send, log, env: ON })).toEqual({ granted: true });
    expect(send).toHaveBeenCalledWith({ distinctId: "uidAnn", event: "meeting_boost_granted", properties: { plus_days: 30 } });
    expect(log.mock.calls[0][0]).toContain("gets 30 days of Afterword Plus");
    expect(log.mock.calls[0][0]).not.toContain("3x");
    await recordMeeting("ann@umn.edu", { store, send, log, env: OFF });
    expect(send).toHaveBeenLastCalledWith({ distinctId: "uidAnn", event: "meeting_boost_granted", properties: { multiplier: 3 } });
  });
});

describe("/account with the paywall on", () => {
  const fakeRes = () => ({ headers: {}, statusCode: 200, body: "", setHeader(n, v) { this.headers[n.toLowerCase()] = v; }, end(b = "") { this.body = b; } });
  const get = { method: "GET", body: {}, query: {}, headers: { accept: "text/html", cookie: "aw_session=s", host: "afterword.fyi" } };
  const run = async (env, usePlan) => {
    const res = fakeRes();
    const referrals = { summary: vi.fn().mockResolvedValue(INVITE), usePlan };
    await accountHandler({
      store: () => ({ sessionUser: vi.fn().mockResolvedValue({ user_id: "uidAnn", email: "ann@umn.edu" }), account: vi.fn().mockResolvedValue({ account: null, follows: [] }) }),
      referrals: () => referrals,
      notes: () => ({ notes: vi.fn().mockResolvedValue([]), paused: vi.fn().mockResolvedValue(false) }),
      oauth: () => ({ connections: vi.fn().mockResolvedValue([]) }),
      analytics: vi.fn(),
      now: () => NOW,
      env,
    })(get, res);
    return res;
  };

  it("passes the reader's plan to the page, read without counting a referral", async () => {
    const usePlan = vi.fn().mockResolvedValue({ userId: "uidAnn", createdAt: at("2026-03-01"), metAt: null, counted: 1, invited: false });
    const res = await run(ON, usePlan);
    expect(usePlan).toHaveBeenCalledWith("uidAnn", undefined, { count: false });
    expect(res.body).toContain('id="plan"');
    expect(res.body).toContain("You’re on your trial: 14 days of Afterword Plus");
    expect(res.body).not.toMatch(FREE);
  });

  it("shows Starter's limits when the plan can't be read, and no plan card with the paywall off", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = vi.fn().mockRejectedValue(new Error("db down"));
    const res = await run(ON, broken);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Your plan: Starter");
    expect(console.error).toHaveBeenCalledWith("[account] plan: db down");
    const off = vi.fn();
    expect((await run({}, off)).body).not.toContain('id="plan"');
    expect(off).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
