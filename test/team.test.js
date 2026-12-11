import { describe, it, expect, vi, afterEach } from "vitest";
import { PLUS, UNLIMITED, can, fallbackPlan, planFor, planProps } from "../src/plan.js";
import { createTeamStore, defaultTeamStore, onTeam, readPlan } from "../src/team.js";
import { planBlock, planLimitsText } from "../src/accountPages.js";
import { createHandler as planHandler } from "../api/plan.js";
import { createHandler as accountHandler } from "../api/account.js";
import { setTeam } from "../scripts/team.js";
import { createFirestoreReferralStore } from "../src/firestoreReferrals.js";
import { KEY_HEADER } from "../src/contract.js";
import { fakeAuth, fakeFirestore } from "./support/fakeFirestore.js";

// Afterword's own team (src/team.js): accounts/{uid}.team in Firestore puts
// a reader on Afterword Plus with no limits while the paywall is on.

const ON = { PAYWALL_START: "2026-11-01", MCP_SHARED_KEY: "shared-key-for-tests" };
const OFF = { MCP_SHARED_KEY: "shared-key-for-tests" };
const NOW = new Date("2026-12-11T12:00:00Z");
const USER = "uidAnn000000000000000000001";
// Joined before the paywall, trial over: Starter without the team mark.
const STARTER_ROW = { userId: USER, createdAt: new Date("2026-09-01"), metAt: null, counted: 0, invited: false };

afterEach(() => vi.restoreAllMocks());

describe("planFor with the team mark", () => {
  it("puts a team reader on Plus with no limits, ahead of every other reason", () => {
    const plan = planFor({ ...STARTER_ROW, team: true }, { now: NOW, env: ON });
    expect(plan).toMatchObject({ paywall: true, tier: "plus", reason: "team", endsAt: null });
    expect(plan.limits).toEqual(UNLIMITED);
    expect(can(plan, "vet") && can(plan, "projects") && can(plan, "teams")).toBe(true);
    expect(planProps(plan, ON)).toEqual({ tier: "plus", plan_reason: "team" });
    const subscribed = planFor({ ...STARTER_ROW, team: true, subscriptionStatus: "active" }, { now: NOW, env: ON });
    expect(subscribed.reason).toBe("team");
  });

  it("needs team to be exactly true, and changes nothing with the paywall off", () => {
    expect(planFor({ ...STARTER_ROW, team: "yes" }, { now: NOW, env: ON }).tier).toBe("starter");
    expect(planFor({ ...STARTER_ROW, team: false }, { now: NOW, env: ON }).tier).toBe("starter");
    const off = planFor({ ...STARTER_ROW, team: true }, { now: NOW, env: OFF });
    expect(off).toMatchObject({ paywall: false, tier: null, reason: null });
    expect(off.limits.callsPerHour).not.toBe(Infinity);
  });

  it("keeps a team reader unlimited when the plan row can't be read", () => {
    expect(fallbackPlan(USER, { env: ON, team: true })).toMatchObject({ tier: "plus", reason: "team", limits: UNLIMITED });
    expect(fallbackPlan(USER, { env: ON })).toMatchObject({ tier: "starter", unread: true });
  });

  it("every cap compares below the team's limits", () => {
    for (const n of Object.values(UNLIMITED)) expect(Number.MAX_SAFE_INTEGER >= n).toBe(false);
  });
});

describe("the team store", () => {
  it("reads and writes accounts/{uid}.team, keeping the rest of the document", async () => {
    const firestore = fakeFirestore();
    await firestore.collection("accounts").doc(USER).set({ referralCode: "AbCd1234" });
    const team = createTeamStore({ firestore });
    expect(await team.has(USER)).toBe(false);
    await team.set(USER);
    expect(await team.has(USER)).toBe(true);
    expect((await firestore.collection("accounts").doc(USER).get()).data()).toEqual({ referralCode: "AbCd1234", team: true });
    await team.set(USER, false);
    expect(await team.has(USER)).toBe(false);
  });

  it("makes the document for a reader who has none, and refuses ids it didn't hand out", async () => {
    const firestore = fakeFirestore();
    const team = createTeamStore({ firestore });
    await team.set("uidBo0000000000000000000002");
    expect(await team.has("uidBo0000000000000000000002")).toBe(true);
    expect(await team.has("../oauthTokens/x")).toBe(false);
    await expect(team.set("a/b")).rejects.toThrow("not a uid");
  });

  it("finds nobody without FIREBASE_SERVICE_ACCOUNT", async () => {
    expect(await defaultTeamStore({}).has(USER)).toBe(false);
  });

  it("is read by the Firestore referral store's usePlan too", async () => {
    const firestore = fakeFirestore();
    const store = createFirestoreReferralStore({ firestore, auth: fakeAuth([]), now: () => NOW });
    expect((await store.usePlan(USER)).team).toBe(false);
    await createTeamStore({ firestore }).set(USER);
    expect((await store.usePlan(USER)).team).toBe(true);
  });
});

describe("readPlan", () => {
  const args = (over) => ({ userId: USER, planFor, fallbackPlan, now: NOW, env: ON, ...over });

  it("reads the row and the team mark side by side", async () => {
    const referrals = { usePlan: vi.fn().mockResolvedValue(STARTER_ROW) };
    const plan = await readPlan(args({ referrals: () => referrals, team: () => ({ has: async () => true }), count: true, onCounted: vi.fn() }));
    expect(plan).toMatchObject({ tier: "plus", reason: "team" });
    expect(referrals.usePlan).toHaveBeenCalledWith(USER, expect.any(Function), { count: true });
    const starter = await readPlan(args({ referrals: () => referrals, team: () => ({ has: async () => false }) }));
    expect(starter.tier).toBe("starter");
  });

  it("keeps the team when the row fails, and the row when the team read fails", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = { usePlan: vi.fn().mockRejectedValue(new Error("db down")) };
    expect(await readPlan(args({ referrals: () => broken, team: () => ({ has: async () => true }), logAs: "[account] plan" }))).toMatchObject({ reason: "team" });
    expect(errors).toHaveBeenCalledWith("[account] plan: db down");
    const trial = { usePlan: vi.fn().mockResolvedValue({ ...STARTER_ROW, createdAt: new Date("2026-12-05") }) };
    expect(await readPlan(args({ referrals: () => trial, team: () => ({ has: async () => Promise.reject(new Error("firestore down")) }) }))).toMatchObject({ reason: "trial" });
    expect(errors).toHaveBeenCalledWith("[team] firestore down");
    expect(await onTeam(() => { throw new Error("no firebase"); }, USER)).toBe(false);
  });
});

describe("the team on /account and /api/plan", () => {
  it("says the account has no limits and offers no subscription", () => {
    const plan = planFor({ ...STARTER_ROW, team: true }, { now: NOW, env: ON });
    expect(planLimitsText(UNLIMITED)).toBe("none");
    expect(planLimitsText(PLUS)).toContain("30 paper searches an hour");
    const html = planBlock(plan, { configured: true, notice: null, perk: null });
    expect(html).toContain("Your plan: Afterword Plus");
    expect(html).toContain("This is an Afterword team account, which is always on Afterword Plus with no limits.");
    expect(html).toContain("Your assistant’s limits now: none.");
    expect(html).not.toContain("/billing/checkout");
    expect(html).not.toContain("Infinity");
  });

  it("shows the team plan on the /account page", async () => {
    const res = { headers: {}, statusCode: 200, body: "", setHeader(n, v) { this.headers[n.toLowerCase()] = v; }, end(b = "") { this.body = b; } };
    const has = vi.fn().mockResolvedValue(true);
    await accountHandler({
      store: () => ({ sessionUser: vi.fn().mockResolvedValue({ user_id: USER, email: "ann@umn.edu" }), account: vi.fn().mockResolvedValue({ account: null, follows: [] }) }),
      referrals: () => ({ summary: vi.fn().mockResolvedValue(null), usePlan: vi.fn().mockResolvedValue(STARTER_ROW) }),
      team: () => ({ has }),
      notes: () => ({ notes: vi.fn().mockResolvedValue([]), paused: vi.fn().mockResolvedValue(false) }),
      oauth: () => ({ connections: vi.fn().mockResolvedValue([]) }),
      analytics: vi.fn(),
      now: () => NOW,
      env: ON,
    })({ method: "GET", body: {}, query: {}, headers: { accept: "text/html", cookie: "aw_session=s", host: "afterword.fyi" } }, res);
    expect(has).toHaveBeenCalledWith(USER);
    expect(res.body).toContain("Afterword team account");
  });

  it("lets the functions open shared projects for a team reader", async () => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b = "") { this.body = b; } };
    await planHandler({ referrals: () => ({ usePlan: vi.fn().mockResolvedValue(STARTER_ROW) }), team: () => ({ has: async () => true }), now: () => NOW, env: ON })(
      { method: "POST", headers: { [KEY_HEADER]: "shared-key-for-tests", "content-type": "application/json" }, body: { userId: USER } },
      res,
    );
    expect(JSON.parse(res.body)).toEqual({ paywall: true, tier: "plus", can: { projects: true, teams: true } });
  });
});

describe("npm run team", () => {
  it("marks a reader and sends team_access_granted under their uid, once", async () => {
    const firestore = fakeFirestore();
    const team = createTeamStore({ firestore });
    const uidByEmail = vi.fn().mockResolvedValue(USER);
    const send = vi.fn().mockResolvedValue();
    const log = vi.fn();
    expect(await setTeam("Ann@UMN.edu ", true, { uidByEmail, team, send, log })).toEqual({ changed: true, userId: USER });
    expect(uidByEmail).toHaveBeenCalledWith("ann@umn.edu");
    expect(send).toHaveBeenCalledWith({ distinctId: USER, event: "team_access_granted", properties: {} });
    expect(await team.has(USER)).toBe(true);
    expect(log.mock.calls[0][0]).not.toContain("ann@umn.edu");

    expect(await setTeam("ann@umn.edu", true, { uidByEmail, team, send, log })).toEqual({ changed: false, userId: USER });
    expect(send).toHaveBeenCalledTimes(1);

    await setTeam("ann@umn.edu", false, { uidByEmail, team, send, log });
    expect(send).toHaveBeenLastCalledWith({ distinctId: USER, event: "team_access_removed", properties: {} });
    expect(await team.has(USER)).toBe(false);
  });

  it("stops when nobody signs in with the address", async () => {
    const run = setTeam("nobody@x.org", true, { uidByEmail: vi.fn().mockResolvedValue(null), team: createTeamStore({ firestore: fakeFirestore() }), send: vi.fn(), log: vi.fn() });
    await expect(run).rejects.toThrow("no Afterword account");
  });
});
