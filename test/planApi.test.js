import { readFileSync } from "node:fs";
import { describe, it, expect, vi } from "vitest";
import { PLAN_FEATURES, createHandler, planAnswer } from "../api/plan.js";
import { KEY_HEADER } from "../src/contract.js";
import { REVIEWER_ID, fallbackPlan, planFor } from "../src/plan.js";

// /api/plan (api/plan.js): what the projects callables and the app ask to
// learn whether a reader's plan includes shared projects (src/plan.js can()).

const ON = { PAYWALL_START: "2026-11-01", MCP_SHARED_KEY: "shared-key-for-tests" };
const OFF = { MCP_SHARED_KEY: "shared-key-for-tests" };
const NOW = new Date("2026-12-03T12:00:00Z");
const USER = "uidAnn000000000000000000001";
const KEYED = { [KEY_HEADER]: "shared-key-for-tests", "content-type": "application/json" };

const res = () => ({ statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b = "") { this.body = b; } });
const json = (response) => JSON.parse(response.body);
const starterRow = { userId: USER, createdAt: new Date("2026-10-01T00:00:00Z") };
const trialRow = { userId: USER, createdAt: new Date("2026-11-25T00:00:00Z") };
const callRow = { userId: USER, createdAt: new Date("2026-10-01T00:00:00Z"), metAt: new Date("2026-11-20T00:00:00Z") };
const subscriberRow = { ...starterRow, subscriptionStatus: "active", subscriptionPlan: "monthly" };

async function ask({ env = ON, row = starterRow, usePlan, method = "POST", headers = KEYED, body = { userId: USER }, idTokenUser } = {}) {
  const referrals = { usePlan: usePlan ?? vi.fn().mockResolvedValue(row) };
  const firebaseSession = { idTokenUser: idTokenUser ?? vi.fn().mockResolvedValue({ user_id: USER, email: "" }) };
  const response = res();
  await createHandler({ referrals: () => referrals, firebaseSession: () => firebaseSession, now: () => NOW, env })({ method, headers, body }, response);
  return { response, referrals, firebaseSession };
}

describe("/api/plan for the functions (the shared key)", () => {
  it("answers Starter without projects or teams once the trial is over", async () => {
    const { response, referrals } = await ask();
    expect(response.statusCode).toBe(200);
    expect(json(response)).toEqual({ paywall: true, tier: "starter", can: { projects: false, teams: false } });
    expect(referrals.usePlan).toHaveBeenCalledWith(USER, undefined, { count: false });
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it("answers Plus with both for a trial, call days, a subscription and the reviewer", async () => {
    for (const row of [trialRow, callRow, subscriberRow, { userId: REVIEWER_ID }]) {
      const { response } = await ask({ row, body: { userId: row.userId } });
      expect(json(response)).toEqual({ paywall: true, tier: "plus", can: { projects: true, teams: true } });
    }
  });

  it("with the paywall off, everything is included and nothing is read", async () => {
    const { response, referrals } = await ask({ env: OFF });
    expect(json(response)).toEqual({ paywall: false, tier: null, can: { projects: true, teams: true } });
    expect(referrals.usePlan).not.toHaveBeenCalled();
  });

  it("a plan that can't be read is Starter and says so; the reviewer stays on Plus", async () => {
    const usePlan = vi.fn().mockRejectedValue(new Error("neon is down"));
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { response } = await ask({ usePlan });
    expect(json(response)).toEqual({ paywall: true, tier: "starter", can: { projects: false, teams: false }, unread: true });
    const reviewer = await ask({ usePlan, body: { userId: REVIEWER_ID } });
    expect(json(reviewer.response)).toEqual({ paywall: true, tier: "plus", can: { projects: true, teams: true } });
    errors.mockRestore();
  });

  it("refuses a wrong key, a missing server key, a bad user id and any method but POST", async () => {
    expect((await ask({ headers: { [KEY_HEADER]: "wrong" } })).response.statusCode).toBe(401);
    expect((await ask({ headers: { [KEY_HEADER]: "" } })).response.statusCode).toBe(401);
    expect((await ask({ env: { PAYWALL_START: ON.PAYWALL_START } })).response.statusCode).toBe(503);
    for (const userId of [undefined, "", 7, "a/b", "has space", "x".repeat(129)]) {
      expect((await ask({ body: { userId } })).response.statusCode).toBe(400);
    }
    const get = await ask({ method: "GET" });
    expect(get.response.statusCode).toBe(405);
    expect(get.response.headers.allow).toBe("POST");
  });

  it("never reads a plan before the key is checked", async () => {
    const { referrals } = await ask({ headers: { [KEY_HEADER]: "wrong" } });
    expect(referrals.usePlan).not.toHaveBeenCalled();
  });
});

describe("/api/plan for the app (the reader's Firebase ID token)", () => {
  const BEARER = { authorization: "Bearer id-token", "sec-fetch-site": "same-origin", host: "afterword.fyi" };

  it("answers for the reader the token names, without checking revocation", async () => {
    const { response, referrals, firebaseSession } = await ask({ method: "GET", headers: BEARER, body: undefined });
    expect(json(response)).toEqual({ paywall: true, tier: "starter", can: { projects: false, teams: false } });
    expect(firebaseSession.idTokenUser).toHaveBeenCalledWith("id-token", { checkRevoked: false });
    expect(referrals.usePlan).toHaveBeenCalledWith(USER, undefined, { count: false });
  });

  it("is 401 without a good token, 403 from another site, 503 when Firebase can't be asked, 405 for a POST", async () => {
    const none = await ask({ method: "GET", headers: { host: "afterword.fyi" }, idTokenUser: vi.fn().mockResolvedValue(null) });
    expect(none.response.statusCode).toBe(401);
    expect(none.referrals.usePlan).not.toHaveBeenCalled();
    expect((await ask({ method: "GET", headers: { ...BEARER, "sec-fetch-site": "cross-site" } })).response.statusCode).toBe(403);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await ask({ method: "GET", headers: BEARER, idTokenUser: vi.fn().mockRejectedValue(new Error("Error fetching public keys")) })).response.statusCode).toBe(503);
    errors.mockRestore();
    expect((await ask({ method: "POST", headers: BEARER })).response.statusCode).toBe(405);
  });

  it("a user id in the body is ignored: the token decides", async () => {
    const { referrals } = await ask({ method: "GET", headers: BEARER, body: { userId: "someoneElse" } });
    expect(referrals.usePlan).toHaveBeenCalledWith(USER, undefined, { count: false });
  });
});

describe("planAnswer", () => {
  it("carries only the paywall, the tier, the two features and unread", () => {
    expect(PLAN_FEATURES).toEqual(["projects", "teams"]);
    expect(Object.keys(planAnswer(planFor(subscriberRow, { now: NOW, env: ON })))).toEqual(["paywall", "tier", "can"]);
    expect(planAnswer(fallbackPlan(USER, { env: ON })).unread).toBe(true);
    expect(planAnswer(fallbackPlan(USER, { env: OFF }))).toEqual({ paywall: false, tier: null, can: { projects: true, teams: true } });
  });
});

describe("the app's reading of /api/plan (app/src/app/projects/project-plan.helper.ts)", () => {
  it("needs Plus only when the paywall is on and projects are not included", async () => {
    const { planNeedsPlus } = await import("../app/src/app/projects/project-plan.helper.ts");
    expect(planNeedsPlus({ paywall: true, tier: "starter", can: { projects: false, teams: false } })).toBe(true);
    expect(planNeedsPlus({ paywall: true, tier: "plus", can: { projects: true, teams: true } })).toBe(false);
    expect(planNeedsPlus({ paywall: false, tier: null, can: { projects: true, teams: true } })).toBe(false);
  });

  it("shows the controls whenever the answer can't be read", async () => {
    const { planNeedsPlus } = await import("../app/src/app/projects/project-plan.helper.ts");
    for (const body of [null, undefined, "<!doctype html>", [], {}, { paywall: true }, { paywall: true, can: {} }, { error: "unauthorized" }]) {
      expect(planNeedsPlus(body)).toBe(false);
    }
  });

  it("knows a callable's plan refusal by its details, not its code", async () => {
    const { isPlanRequiredError } = await import("../app/src/app/projects/project-plan.helper.ts");
    expect(isPlanRequiredError({ code: "functions/permission-denied", details: { reason: "plan_required", feature: "teams" } })).toBe(true);
    expect(isPlanRequiredError({ code: "functions/permission-denied", message: "You are not a member of that project." })).toBe(false);
    expect(isPlanRequiredError({ code: "functions/unavailable", details: { reason: "plan_unread", feature: "teams" } })).toBe(false);
    expect(isPlanRequiredError(null)).toBe(false);
  });
});

describe("the three sides agree", () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
  const functionsConstants = read("../functions/src/projects/project-plan.constants.ts");
  const appConstants = read("../app/src/app/projects/project-plan.constants.ts");

  it("the functions ask this endpoint, and the gate ships off", () => {
    expect(functionsConstants).toContain("ENDPOINT: 'https://afterword.fyi/api/plan'");
    expect(functionsConstants).toMatch(/ENABLED: false,/);
    expect(appConstants).toContain("URL: '/api/plan'");
  });

  it("the features and the refusal reason are spelled the same everywhere", () => {
    for (const feature of PLAN_FEATURES) expect(functionsConstants).toContain(`'${feature}'`);
    expect(functionsConstants).toContain("PLAN_REQUIRED: 'plan_required'");
    expect(appConstants).toContain("PLAN_REQUIRED: 'plan_required'");
    expect(appConstants).toContain("FEATURE: 'projects'");
  });

  it("reader copy names the tiers and where to subscribe, and never says free", () => {
    for (const source of [functionsConstants, appConstants]) {
      expect(source).toContain("Afterword Plus");
      expect(source).toContain("Starter");
      expect(source).toContain("afterword.fyi/account#plan");
      expect(source).not.toMatch(/\bfree\b/i);
    }
  });

  it("the app counts a click on the Afterword Plus link, with only the place it was shown", () => {
    expect(read("../app/src/app/core/services/analytics.constants.ts")).toContain("PROJECT_PLUS_LINK_CLICKED: 'project_plus_link_clicked'");
    expect(read("../app/src/app/projects/plus-notice/plus-notice.component.ts")).toContain("capture(analyticsEvents.PROJECT_PLUS_LINK_CLICKED, { place: this.place })");
    const events = read("../docs/analytics/events.md");
    expect(events).toContain("| `project_plus_link_clicked` |");
    expect(events).toContain("| `project_plan_refused` |");
  });

  it("every callable that adds something asks the plan first, and the rest never do", () => {
    const callable = (name) => read(`../functions/src/projects/functions/${name}.function.ts`);
    const gated = { "create-project": "CREATE_PROJECT", "join-project": "JOIN_PROJECT", "add-project-paper": "ADD_PAPER", "set-project-paper-note": "SET_PAPER_NOTE", "add-project-comment": "ADD_COMMENT", "reset-project-join-link": "RESET_JOIN_LINK" };
    for (const [name, action] of Object.entries(gated)) {
      const source = callable(name);
      expect(source).toContain(`projectPlanActions.${action}`);
      expect(source.indexOf("new ProjectPlanService().require(")).toBeLessThan(source.indexOf("try {"));
      expect(source).toContain("secrets: gatedProjectSecrets");
    }
    for (const name of ["leave-project", "remove-project-member", "remove-project-paper", "delete-project-comment"]) {
      expect(callable(name)).not.toContain("ProjectPlanService");
    }
  });
});
