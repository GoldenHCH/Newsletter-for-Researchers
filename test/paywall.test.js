import http from "node:http";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ANON_LIMITED, FIND_PAPERS, SERVER_INSTRUCTIONS, TOOLS, VET_PAPER, VET_PAPER_PLANS, accountLimited, createHandler, dayLimit, openLimit, planRequired, toolsFor, vetLimited } from "../api/mcp.js";
import { ANTHROPIC_RANGES, ASSISTANT_CALLS_PER_HOUR, blockList } from "../src/callers.js";
import { connectorToolEvent, mcpToolCallEvent } from "../src/analytics.js";
import { PLUS, STARTER, planFor } from "../src/plan.js";
import { REVIEWER_UID } from "../src/reviewer.js";
import { createReferralStore, multiplier } from "../src/referrals.js";
import { createFirestoreReferralStore } from "../src/firestoreReferrals.js";
import { createFirestoreAccountStore } from "../src/firestoreAccounts.js";
import { stamp } from "../src/firestoreSchema.js";
import { createVetStore } from "../src/vetStore.js";
import { fakeAuth, fakeFirestore } from "./support/fakeFirestore.js";

// The connector with PAYWALL_START set (api/mcp.js, src/plan.js), through the
// real handler on a local server; the referral stores' usePlan; and the
// analytics it sends.

const ON = { PAYWALL_START: "2026-11-01" };
const NOW = new Date("2026-12-03T12:00:00Z");
const ORIGIN = "https://afterword.fyi";
const USER = "uidAnn000000000000000000001";
const IP = "198.51.100.7";
const ANTHROPIC_IP = "160.79.105.1";
const OPENAI_IP = "203.0.113.5";
const SUBJECT = "v1/8gLzXq0rTdbA3nKp2";
const HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream", "x-real-ip": IP, host: "afterword.fyi" };
const BEARER = { authorization: "Bearer live-token" };
const RANGES = { openai: blockList(["203.0.113.0/24"]), anthropic: blockList(ANTHROPIC_RANGES), cursor: blockList(["3.209.66.12/32"]) };
const tokenFor = (userId = USER) => ({ accessToken: vi.fn().mockResolvedValue({ user_id: userId, client_id: "dcr_x", scope: "work offline_access", resource: `${ORIGIN}/mcp` }) });

// Rows as referrals.usePlan returns them. Trial ended before NOW: Starter.
// Joined 2026-11-25: on their trial until 2026-12-09, so Plus at NOW.
const STARTER_ROW = { userId: USER, createdAt: new Date("2026-09-01"), metAt: null, subscriptionStatus: null, subscriptionPlan: null, subscriptionPeriodEnd: null, counted: 0, invited: false };
const PLUS_ROW = { ...STARTER_ROW, createdAt: new Date("2026-11-25") };
const SUBSCRIBED_ROW = { ...STARTER_ROW, subscriptionStatus: "active", subscriptionPlan: "monthly", subscriptionPeriodEnd: new Date("2027-01-03") };

let quiet;
beforeEach(() => {
  quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

async function serve(handler) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (raw) req.body = JSON.parse(raw);
      handler(req, res);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}/mcp`, close: () => new Promise((resolve) => server.close(resolve)) };
}

function fakeReferrals(row = STARTER_ROW, over = {}) {
  return { use: vi.fn().mockResolvedValue(1), met: vi.fn().mockResolvedValue(false), code: vi.fn().mockResolvedValue("AbCd1234"), usePlan: vi.fn().mockResolvedValue(row), ...over };
}
function fakeNotes(over = {}) {
  return { paused: vi.fn().mockResolvedValue(false), record: vi.fn().mockResolvedValue({ id: "n1" }), openItems: vi.fn().mockResolvedValue([]), item: vi.fn(), resolve: vi.fn(), forget: vi.fn(), ...over };
}

// One call to the handler. deps override the fakes; returns the result and
// the events sent.
async function call(name, args, { deps = {}, headers = {}, signedIn = true, meta } = {}) {
  const events = [];
  const handler = createHandler({
    ranges: async () => RANGES,
    env: ON,
    now: () => NOW,
    log: () => ({ logCall: vi.fn().mockResolvedValue({ limited: false }) }),
    find: vi.fn().mockResolvedValue([]),
    oauth: () => tokenFor(),
    referrals: () => fakeReferrals(),
    notes: () => fakeNotes(),
    analytics: (e) => events.push(e),
    ...deps,
  });
  const { url, close } = await serve(handler);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { ...HEADERS, ...(signedIn ? BEARER : {}), ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args, ...(meta ? { _meta: meta } : {}) } }),
    });
    const body = await res.json();
    const tool = events.filter((e) => e.event === "connector_tool_called");
    return { body, result: body.result, text: body.result?.content?.[0]?.text ?? "", events, tool };
  } finally {
    await close();
  }
}
const ABOUT = { about: "intercoder reliability" };

describe("find_papers with the paywall on", () => {
  it("holds a Starter reader to 3 searches an hour, and names Plus, a call and their invite link", async () => {
    const logCall = vi.fn().mockResolvedValue({ limited: false });
    const referrals = fakeReferrals();
    const ok = await call("find_papers", ABOUT, { deps: { log: () => ({ logCall }), referrals: () => referrals } });
    expect(ok.result.isError).toBeUndefined();
    expect(logCall).toHaveBeenCalledWith(expect.objectContaining({ caller: `user:${USER}`, callerLimit: STARTER.callsPerHour, ipLimit: Infinity }));
    expect(referrals.usePlan).toHaveBeenCalledWith(USER, expect.any(Function), { count: true });
    expect(referrals.use).not.toHaveBeenCalled();
    expect(ok.tool[0].properties).toMatchObject({ tier: "starter", plan_reason: null });

    const env = { ...ON, MEETING_URL: "https://cal.example/afterword" };
    const stopped = await call("find_papers", ABOUT, { deps: { env, log: () => ({ logCall: vi.fn().mockResolvedValue({ limited: true }) }) } });
    expect(stopped.result.isError).toBe(true);
    expect(stopped.text).toBe(
      `${accountLimited(3)} The user can raise it: Afterword Plus raises it to 30 an hour, at ${ORIGIN}/account#plan; or a short call with the people who make Afterword, booked at ${ORIGIN}/meet?from=limit, adds 30 days of Afterword Plus once the call has happened; or each colleague who joins Afterword through their invite link, ${ORIGIN}/invite/AbCd1234, and uses it raises it by half on Starter.`,
    );
    expect(stopped.text).not.toContain("cal.example");
    expect(stopped.tool[0].properties).toMatchObject({ outcome: "limited", tier: "starter", plan_reason: null });
  });

  it("offers no call once one is recorded, and no invite link at the most invites", async () => {
    // Paywall from 2026-09-01: the trial and the call's 30 days ended 2026-10-15.
    const env = { PAYWALL_START: "2026-09-01", MEETING_URL: "https://cal.example/afterword" };
    const row = { ...STARTER_ROW, metAt: new Date("2026-09-02"), counted: 9 };
    const referrals = fakeReferrals(row);
    const res = await call("find_papers", ABOUT, { deps: { env, referrals: () => referrals, log: () => ({ logCall: vi.fn().mockResolvedValue({ limited: true }) }) } });
    expect(res.text).toBe(`${accountLimited(9)} The user can raise it: Afterword Plus raises it to 30 an hour, at ${ORIGIN}/account#plan.`);
    expect(referrals.code).not.toHaveBeenCalled();
  });

  it("gives a team reader no limits, and sends plan_reason team", async () => {
    const logCall = vi.fn().mockResolvedValue({ limited: false });
    const has = vi.fn().mockResolvedValue(true);
    const ok = await call("find_papers", ABOUT, { deps: { log: () => ({ logCall }), team: () => ({ has }) } });
    expect(ok.result.isError).toBeUndefined();
    expect(has).toHaveBeenCalledWith(USER);
    expect(logCall.mock.calls[0][0]).toMatchObject({ caller: `user:${USER}`, callerLimit: Infinity, ipLimit: Infinity });
    expect(ok.tool[0].properties).toMatchObject({ tier: "plus", plan_reason: "team" });

    const notes = fakeNotes();
    const saved = await call("record_work", { kind: "stuck", summary: "Coding interviews" }, { deps: { notes: () => notes, team: () => ({ has }) } });
    expect(saved.result.isError).toBeUndefined();
    expect(notes.record.mock.calls[0][3]).toEqual({ perDay: Infinity, open: Infinity });
    expect(saved.tool[0].properties).toMatchObject({ tool: "record_work", tier: "plus", plan_reason: "team" });
  });

  it("gives a Plus reader 30 searches an hour, with nothing to raise", async () => {
    const logCall = vi.fn().mockResolvedValue({ limited: false });
    const ok = await call("find_papers", ABOUT, { deps: { log: () => ({ logCall }), referrals: () => fakeReferrals(PLUS_ROW) } });
    expect(logCall.mock.calls[0][0].callerLimit).toBe(PLUS.callsPerHour);
    expect(ok.tool[0].properties).toMatchObject({ tier: "plus", plan_reason: "trial" });

    const referrals = fakeReferrals(SUBSCRIBED_ROW);
    const stopped = await call("find_papers", ABOUT, { deps: { env: { ...ON, MEETING_URL: "https://cal.example/a" }, referrals: () => referrals, log: () => ({ logCall: vi.fn().mockResolvedValue({ limited: true }) }) } });
    expect(stopped.text).toBe(accountLimited(30));
    expect(referrals.code).not.toHaveBeenCalled();
    expect(stopped.tool[0].properties).toMatchObject({ tier: "plus", plan_reason: "subscription" });
  });

  it("caps a signed-out caller at Starter's searches an hour, but keeps an assistant's shared address cap", async () => {
    const calls = [];
    const logCall = vi.fn(async (args) => (calls.push(args), { limited: false }));
    const referrals = fakeReferrals();
    await call("find_papers", ABOUT, { signedIn: false, deps: { log: () => ({ logCall }), referrals: () => referrals } });
    expect(calls[0]).toMatchObject({ caller: IP, callerLimit: STARTER.callsPerHour, ipLimit: STARTER.callsPerHour });
    expect(referrals.usePlan).not.toHaveBeenCalled();

    // ChatGPT's per-user id: capped like one reader; OpenAI's address keeps its shared cap.
    await call("find_papers", ABOUT, { signedIn: false, headers: { "x-real-ip": OPENAI_IP }, meta: { "openai/subject": SUBJECT }, deps: { log: () => ({ logCall }) } });
    expect(calls[1]).toMatchObject({ caller: `openai:${SUBJECT}`, callerLimit: STARTER.callsPerHour, ipLimit: ASSISTANT_CALLS_PER_HOUR });

    // Claude's own address, shared by everyone on it signed out: unchanged.
    await call("find_papers", ABOUT, { signedIn: false, headers: { "x-real-ip": ANTHROPIC_IP }, deps: { log: () => ({ logCall }) } });
    expect(calls[2]).toMatchObject({ caller: ANTHROPIC_IP, callerLimit: ASSISTANT_CALLS_PER_HOUR, ipLimit: ASSISTANT_CALLS_PER_HOUR });

    const stopped = await call("find_papers", ABOUT, { signedIn: false, deps: { log: () => ({ logCall: vi.fn().mockResolvedValue({ limited: true }) }) } });
    expect(stopped.text).toBe(ANON_LIMITED);
    expect(stopped.text).not.toMatch(/\d/);
    expect(stopped.tool[0].properties).toMatchObject({ signed_in: false, tier: null, plan_reason: null });
  });

  it("marks vettable papers by the reader's plan", async () => {
    const papers = [{ title: "A", authors: "X", year: 2025, url: "https://arxiv.org/abs/2410.05229", abstract: "a b c" }];
    const starter = await call("find_papers", ABOUT, { deps: { find: vi.fn().mockResolvedValue(papers), vets: () => ({ rememberSearch: vi.fn() }) } });
    expect(starter.text).toContain("Can be vetted on Afterword Plus (arXiv:2410.05229); this account is on Starter.");
    const plus = await call("find_papers", ABOUT, { deps: { find: vi.fn().mockResolvedValue(papers), referrals: () => fakeReferrals(PLUS_ROW), vets: () => ({ rememberSearch: vi.fn() }) } });
    expect(plus.text).toContain("Can be vetted: call vet_paper with arXiv:2410.05229");
    const out = await call("find_papers", ABOUT, { signedIn: false, deps: { find: vi.fn().mockResolvedValue(papers) } });
    expect(out.text).toContain("Can be vetted with an Afterword account on Afterword Plus.");
  });
});

describe("record_work with the paywall on", () => {
  const NOTE = { kind: "stuck", summary: "Coding interviews" };

  it("holds a Starter reader to 5 notes a day and 20 open notes", async () => {
    const notes = fakeNotes();
    const referrals = fakeReferrals();
    const ok = await call("record_work", NOTE, { deps: { notes: () => notes, referrals: () => referrals } });
    expect(ok.result.isError).toBeUndefined();
    expect(notes.record).toHaveBeenCalledWith(USER, "dcr_x", expect.anything(), { perDay: STARTER.notesPerDay, open: STARTER.openNotes });
    expect(referrals.usePlan).toHaveBeenCalledWith(USER, expect.any(Function), { count: true });
    expect(ok.tool[0].properties).toMatchObject({ tier: "starter", plan_reason: null });

    const day = await call("record_work", NOTE, { deps: { notes: () => fakeNotes({ record: vi.fn().mockResolvedValue({ limited: "day" }) }) } });
    expect(day.text).toBe(
      `${dayLimit(5)} The user can raise it: Afterword Plus raises it to 45 a day, at ${ORIGIN}/account#plan; or each colleague who joins Afterword through their invite link, ${ORIGIN}/invite/AbCd1234, and uses it raises it by half on Starter.`,
    );
    expect(day.tool[0].properties).toMatchObject({ outcome: "limited", limit: "day", tier: "starter" });

    const open = await call("record_work", NOTE, { deps: { notes: () => fakeNotes({ record: vi.fn().mockResolvedValue({ limited: "open" }) }) } });
    expect(open.text).toBe(`${openLimit(`${ORIGIN}/account`, 20)} The user can raise it: Afterword Plus raises it to 300, at ${ORIGIN}/account#plan; or each colleague who joins Afterword through their invite link, ${ORIGIN}/invite/AbCd1234, and uses it raises it by half on Starter.`);
  });

  it("counts the referral only once the pause and note checks pass, as with the paywall off", async () => {
    for (const [notes, args, outcome] of [
      [fakeNotes({ paused: vi.fn().mockResolvedValue(true) }), NOTE, "paused"],
      [fakeNotes(), { kind: "stuck" }, "tool_error"],
    ]) {
      const referrals = fakeReferrals();
      const res = await call("record_work", args, { deps: { notes: () => notes, referrals: () => referrals } });
      expect(res.tool[0].properties).toMatchObject({ outcome, tier: "starter", plan_reason: null });
      expect(referrals.usePlan).toHaveBeenCalledTimes(1);
      expect(referrals.usePlan).toHaveBeenCalledWith(USER, undefined, { count: false });
      expect(notes.record).not.toHaveBeenCalled();
    }
    const referrals = fakeReferrals();
    await call("record_work", NOTE, { deps: { referrals: () => referrals } });
    expect(referrals.usePlan).toHaveBeenCalledTimes(1);
    expect(referrals.usePlan).toHaveBeenCalledWith(USER, expect.any(Function), { count: true });
  });

  it("gives a Plus reader 45 notes a day and 300 open notes", async () => {
    const notes = fakeNotes({ record: vi.fn().mockResolvedValue({ limited: "day" }) });
    const res = await call("record_work", NOTE, { deps: { notes: () => notes, referrals: () => fakeReferrals(PLUS_ROW) } });
    expect(notes.record).toHaveBeenCalledWith(USER, "dcr_x", expect.anything(), { perDay: PLUS.notesPerDay, open: PLUS.openNotes });
    expect(res.text).toBe(dayLimit(45));
  });

  it("falls back to Starter's limits when the plan can't be read, and never throws", async () => {
    const notes = fakeNotes();
    const broken = fakeReferrals(STARTER_ROW, { usePlan: vi.fn().mockRejectedValue(new Error('column "subscription_status" does not exist')) });
    const res = await call("record_work", NOTE, { deps: { notes: () => notes, referrals: () => broken } });
    expect(res.result.isError).toBeUndefined();
    expect(notes.record).toHaveBeenCalledWith(USER, "dcr_x", expect.anything(), { perDay: STARTER.notesPerDay, open: STARTER.openNotes });
    expect(quiet).toHaveBeenCalledWith('[mcp] plan: column "subscription_status" does not exist');

    const logCall = vi.fn().mockResolvedValue({ limited: true });
    const env = { ...ON, MEETING_URL: "https://cal.example/afterword" };
    const find = await call("find_papers", ABOUT, { deps: { env, referrals: () => broken, log: () => ({ logCall }) } });
    expect(logCall.mock.calls[0][0].callerLimit).toBe(STARTER.callsPerHour);
    // Nothing is known about the reader: Plus is offered, not a call or invites.
    expect(find.text).toBe(`${accountLimited(3)} The user can raise it: Afterword Plus raises it to 30 an hour, at ${ORIGIN}/account#plan.`);

    // The reviewer stays on Plus even then.
    const reviewerNotes = fakeNotes();
    await call("record_work", NOTE, { deps: { oauth: () => tokenFor(REVIEWER_UID), notes: () => reviewerNotes, referrals: () => broken, env: { ...ON, REVIEWER_EMAIL: "r@example.com", REVIEWER_CODE: "123456", FIREBASE_WEB_API_KEY: "k" } } });
    expect(reviewerNotes.record).toHaveBeenCalledWith(REVIEWER_UID, "dcr_x", expect.anything(), { perDay: PLUS.notesPerDay, open: PLUS.openNotes });
  });

  it("other work tools carry the plan without counting a referral", async () => {
    const referrals = fakeReferrals(PLUS_ROW);
    const res = await call("get_work_context", {}, { deps: { referrals: () => referrals } });
    expect(referrals.usePlan).toHaveBeenCalledWith(USER, undefined, { count: false });
    expect(res.tool[0].properties).toMatchObject({ tool: "get_work_context", tier: "plus", plan_reason: "trial" });
  });
});

describe("vet_paper with the paywall on", () => {
  const PAPER = {
    arxivId: "2410.05229",
    version: 2,
    title: "GSM-Symbolic",
    claim: "Scores drop when only the numbers change.",
    experiment: "Templates over 25 models.",
    quotes: [{ text: "performance drops", section: "Results" }],
    notFound: [],
    readingPath: [],
    truncated: false,
    model: "m",
    usage: { inputTokens: 1, outputTokens: 1 },
    seconds: 1,
  };
  const vetSetup = (row, env = ON) => {
    const store = createVetStore({ firestore: fakeFirestore(), now: () => NOW });
    const vet = { vetPaper: vi.fn(async () => ({ ok: true, paper: PAPER })), relevanceLine: vi.fn(async () => ({ ok: false })), fetchPaper: vi.fn() };
    const fill = async (n) => {
      for (let i = 0; i < n; i++) await store.saveCard({ uid: USER, arxivId: `2501.${String(i).padStart(5, "0")}`, version: 1, source: "connector", origin: "direct" });
    };
    const deps = { env, referrals: () => fakeReferrals(row), vets: () => store, vet, uidFor: async (id) => id, waitMs: 1000, pollMs: 10, notes: () => fakeNotes() };
    return { store, vet, fill, run: (paper) => call("vet_paper", { paper }, { deps }) };
  };

  it("refuses a Starter reader as a fact, with the subscribe and call links, and doesn't count it", async () => {
    const t = vetSetup(STARTER_ROW, { ...ON, MEETING_URL: "https://cal.example/afterword" });
    await t.store.savePaper(PAPER);
    const res = await t.run("2410.05229v2");
    expect(res.result.isError).toBe(true);
    expect(res.text).toBe(planRequired(`${ORIGIN}/account#plan`, `${ORIGIN}/meet?from=limit`));
    expect(res.text).toBe(
      `Reading a paper in full is part of Afterword Plus, and this account is on Starter. The user can get Afterword Plus at ${ORIGIN}/account#plan. A short call with the people who make Afterword, booked at ${ORIGIN}/meet?from=limit, adds 30 days of Afterword Plus once the call has happened.`,
    );
    expect(await t.store.vetsToday(USER)).toBe(0);
    expect(t.vet.vetPaper).not.toHaveBeenCalled();
    expect(res.tool[0].properties).toMatchObject({ tool: "vet_paper", outcome: "plan_required", tier: "starter", plan_reason: null });
    expect(res.events.some((e) => e.event === "vet_paper_called")).toBe(false);
    const mcp = res.events.find((e) => e.event === "$mcp_tool_call");
    expect(mcp.properties).toMatchObject({ outcome: "plan_required", $mcp_is_error: true, $mcp_error_type: "permission" });

    // No call offered once one is recorded.
    const met = vetSetup({ ...STARTER_ROW, metAt: new Date("2026-09-02") }, { PAYWALL_START: "2026-09-01", MEETING_URL: "https://cal.example/afterword" });
    expect((await met.run("2410.05229v2")).text).toBe(planRequired(`${ORIGIN}/account#plan`));
  });

  it("keeps the tool's own reason beside the plan's plan_reason", async () => {
    const t = vetSetup(PLUS_ROW);
    const res = await t.run("not a paper");
    expect(res.tool[0].properties).toMatchObject({ tool: "vet_paper", reason: "not_arxiv", tier: "plus", plan_reason: "trial" });
  });

  it("lets a Plus reader vet up to 30 new papers a day", async () => {
    const t = vetSetup(PLUS_ROW);
    await t.fill(PLUS.vetsPerDay - 1);
    const ok = await t.run("2410.05229v2");
    expect(ok.result.isError).toBeUndefined();
    expect(ok.text).toContain("Vet card for arXiv:2410.05229v2");
    expect(ok.tool[0].properties).toMatchObject({ outcome: "ok", tier: "plus", plan_reason: "trial" });

    const stopped = await t.run("2410.05230v1");
    expect(stopped.result.isError).toBe(true);
    expect(stopped.text).toBe(vetLimited(30));
    expect(stopped.tool[0].properties).toMatchObject({ outcome: "limited", tier: "plus" });
  });
});

describe("tool descriptions with the paywall on", () => {
  it("state no number that is false for some reader", () => {
    const on = toolsFor("OpenAlex", { paywall: true });
    const vet = on.find((t) => t.name === "vet_paper");
    expect(vet).toBe(VET_PAPER_PLANS);
    expect(vet.description).not.toContain("Each account can vet 10");
    expect(vet.description).toContain("Vetting is part of Afterword Plus, which vets up to 30 new papers a day on an account.");
    for (const t of on) expect(t.description).not.toMatch(/\b10 (new papers|paper searches)\b/);
    expect(SERVER_INSTRUCTIONS).not.toMatch(/\d+ (paper|search|note|vet)/);
    // Off: the list is as before.
    expect(toolsFor("OpenAlex")).toBe(TOOLS);
    expect(toolsFor("OpenAlex").find((t) => t.name === "vet_paper")).toBe(VET_PAPER);
    expect(toolsFor("Afterword", { paywall: true }).find((t) => t.name === "find_papers").description).not.toBe(FIND_PAPERS.description);
  });

  it("serves the paywall list from the handler when PAYWALL_START is set", async () => {
    const handler = createHandler({ ranges: async () => RANGES, env: ON, analytics: () => {} });
    const { url, close } = await serve(handler);
    try {
      const res = await fetch(url, { method: "POST", headers: HEADERS, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });
      const { result } = await res.json();
      expect(result.tools.find((t) => t.name === "vet_paper").description).toBe(VET_PAPER_PLANS.description);
    } finally {
      await close();
    }
  });
});

describe("connector_tool_called with the paywall on", () => {
  it("carries tier and plan_reason, and the plan_required outcome", () => {
    const plan = planFor(PLUS_ROW, { now: NOW, env: ON });
    expect(connectorToolEvent({ userId: USER, tool: "vet_paper", outcome: "plan_required", props: { tier: "starter", plan_reason: null } })).toEqual({
      distinctId: USER,
      event: "connector_tool_called",
      properties: { tool: "vet_paper", outcome: "plan_required", signed_in: true, client: null, assistant: null, tier: "starter", plan_reason: null },
    });
    expect(plan).toMatchObject({ tier: "plus", reason: "trial" });
    expect(mcpToolCallEvent({ userId: USER, sessionId: "s", client: {}, tool: "vet_paper", outcome: "plan_required", durationMs: 5 }).properties).toMatchObject({
      $mcp_error_type: "permission",
      $mcp_error_message: "This tool is part of Afterword Plus.",
    });
  });

  it("sends no plan properties with the paywall off", async () => {
    const res = await call("find_papers", ABOUT, { deps: { env: {} } });
    expect(res.tool[0].properties).not.toHaveProperty("tier");
    expect(res.tool[0].properties).not.toHaveProperty("plan_reason");
  });
});

// --- The stores' usePlan ---

const PLAN_KEYS = ["userId", "createdAt", "metAt", "subscriptionStatus", "subscriptionPlan", "subscriptionPeriodEnd", "subscriptionCancelAtPeriodEnd", "counted", "invited", "team"].sort();

const fakeSql = (answer) => {
  const queries = [];
  const sql = vi.fn(async (strings, ...values) => {
    const text = strings.join("?").replace(/\s+/g, " ").trim();
    queries.push({ text, values });
    return answer(text, values);
  });
  return { sql, queries };
};

describe("referrals.usePlan (Neon)", () => {
  const ROW = { counted: 2, invited: true, just_counted: true, created_at: new Date("2026-09-01"), met_at: null, subscription_status: "active", subscription_plan: "annual", subscription_period_end: "2027-09-01T00:00:00Z", subscription_cancel_at_period_end: true };

  it("reads the plan's fields in one query, counting the referral on first use", async () => {
    const { sql, queries } = fakeSql(() => [ROW]);
    const onCounted = vi.fn();
    const row = await createReferralStore(sql).usePlan(USER, onCounted);
    expect(Object.keys(row).sort()).toEqual(PLAN_KEYS);
    expect(row).toEqual({ userId: USER, createdAt: new Date("2026-09-01"), metAt: null, subscriptionStatus: "active", subscriptionPlan: "annual", subscriptionPeriodEnd: new Date("2027-09-01T00:00:00Z"), subscriptionCancelAtPeriodEnd: true, counted: 2, invited: true, team: false });
    expect(onCounted).toHaveBeenCalledTimes(1);
    expect(queries).toHaveLength(1);
    expect(queries[0].text).toContain("update referrals set counted_at = now()");
    expect(queries[0].text).toContain("a.subscription_status, a.subscription_plan, a.subscription_period_end, a.subscription_cancel_at_period_end");
    expect(queries[0].values).toContain(true);
  });

  it("reads the call from meetings at every level, so a reader with no account row keeps it", async () => {
    const full = fakeSql(() => [{ ...ROW, created_at: null, met_at: "2026-09-02T00:00:00Z" }]);
    expect((await createReferralStore(full.sql).usePlan(USER)).metAt).toEqual(new Date("2026-09-02T00:00:00Z"));
    const missing = Object.assign(new Error("column a.subscription_status does not exist"), { code: "42703" });
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const bare = fakeSql((text) => {
      if (text.includes("subscription_")) throw missing;
      return [{ counted: 0, invited: false, just_counted: false, created_at: null, met_at: "2026-09-02T00:00:00Z" }];
    });
    await createReferralStore(bare.sql).usePlan(USER);
    quiet.mockRestore();
    expect(bare.queries).toHaveLength(3);
    for (const q of [...full.queries, ...bare.queries]) {
      expect(q.text).toContain("(select m.met_at from meetings m where m.user_id = ?) as met_at");
      expect(q.text).not.toContain("a.met_at");
    }
  });

  it("can read without counting, and gives nulls without an account row", async () => {
    const { sql, queries } = fakeSql(() => [{ counted: 0, invited: false, just_counted: false, created_at: null, met_at: null, subscription_status: null, subscription_plan: null, subscription_period_end: null }]);
    const onCounted = vi.fn();
    const row = await createReferralStore(sql).usePlan(USER, onCounted, { count: false });
    expect(queries[0].values).toContain(false);
    expect(onCounted).not.toHaveBeenCalled();
    expect(row).toMatchObject({ createdAt: null, metAt: null, subscriptionStatus: null, counted: 0, invited: false });
  });

  it("reads again without the subscription columns before migration 013", async () => {
    const missing = Object.assign(new Error('column a.subscription_status does not exist'), { code: "42703" });
    const { sql, queries } = fakeSql((text) => {
      if (text.includes("subscription_status")) throw missing;
      return [{ counted: 1, invited: false, just_counted: false, created_at: "2026-09-01T00:00:00Z", met_at: null }];
    });
    const row = await createReferralStore(sql).usePlan(USER);
    expect(queries).toHaveLength(3);
    expect(row).toMatchObject({ createdAt: new Date("2026-09-01T00:00:00Z"), subscriptionStatus: null, subscriptionPlan: null, subscriptionPeriodEnd: null, subscriptionCancelAtPeriodEnd: false, counted: 1 });
    expect(planFor(row, { now: NOW, env: ON }).tier).toBe("starter");
    // Any other error is the caller's to handle.
    const broken = fakeSql(() => {
      throw new Error("connection refused");
    });
    await expect(createReferralStore(broken.sql).usePlan(USER)).rejects.toThrow("connection refused");
  });
});

describe("referrals.usePlan before migration 014", () => {
  it("reads the subscription without the cancel flag, so a subscriber keeps Plus", async () => {
    const missing = Object.assign(new Error("column a.subscription_cancel_at_period_end does not exist"), { code: "42703" });
    const { sql, queries } = fakeSql((text) => {
      if (text.includes("subscription_cancel_at_period_end")) throw missing;
      return [{ counted: 0, invited: false, just_counted: false, created_at: "2026-09-01T00:00:00Z", met_at: null, subscription_status: "active", subscription_plan: "monthly", subscription_period_end: null }];
    });
    const row = await createReferralStore(sql).usePlan(USER);
    expect(queries).toHaveLength(2);
    expect(row).toMatchObject({ subscriptionStatus: "active", subscriptionCancelAtPeriodEnd: false });
    expect(planFor(row, { now: NOW, env: ON })).toMatchObject({ tier: "plus", subscription: { cancelAtPeriodEnd: false } });
  });
});

describe("referrals.usePlan (Firestore)", () => {
  const ANN = "uidAnn000000000000000000001";
  const BO = "uidBo0000000000000000000002";
  const setup = async () => {
    const firestore = fakeFirestore();
    const auth = fakeAuth([
      { uid: ANN, email: "ann@gmail.com" },
      { uid: BO, email: "bo@gmail.com" },
    ]);
    const now = () => new Date("2026-11-21T12:00:00Z");
    const accounts = createFirestoreAccountStore({ firestore, auth, now });
    await accounts.follow(ANN, [], false);
    await accounts.follow(BO, [], false);
    return { firestore, store: createFirestoreReferralStore({ firestore, auth, now }) };
  };

  it("returns the Neon store's shape, and counts the referral once", async () => {
    const { firestore, store } = await setup();
    const code = await store.code(ANN);
    await store.attribute(BO, code, "bo@gmail.com");
    const onCounted = vi.fn();
    expect(await store.usePlan(BO, onCounted, { count: false })).toMatchObject({ invited: true, counted: 0 });
    expect(onCounted).not.toHaveBeenCalled();
    expect((await store.summary(ANN)).waiting).toBe(1);

    const bo = await store.usePlan(BO, onCounted);
    expect(Object.keys(bo).sort()).toEqual(PLAN_KEYS);
    expect(bo).toEqual({ userId: BO, createdAt: new Date("2026-11-21T12:00:00Z"), metAt: null, subscriptionStatus: null, subscriptionPlan: null, subscriptionPeriodEnd: null, subscriptionCancelAtPeriodEnd: false, counted: 0, invited: true, team: false });
    expect(onCounted).toHaveBeenCalledTimes(1);
    await store.usePlan(BO, onCounted);
    expect(onCounted).toHaveBeenCalledTimes(1);
    expect(await store.usePlan(ANN)).toMatchObject({ counted: 1, invited: false });
    expect(multiplier(await store.usePlan(ANN))).toBe(1.5);

    await firestore.collection("accounts").doc(ANN).update({ subscriptionStatus: "past_due", subscriptionPlan: "monthly", subscriptionPeriodEnd: stamp(new Date("2027-01-01T00:00:00Z")) });
    await firestore.collection("meetings").doc(ANN).set({ metAt: stamp(new Date("2026-11-22T00:00:00Z")) });
    const ann = await store.usePlan(ANN);
    expect(ann).toMatchObject({ subscriptionStatus: "past_due", subscriptionPlan: "monthly", subscriptionPeriodEnd: new Date("2027-01-01T00:00:00Z"), metAt: new Date("2026-11-22T00:00:00Z") });
    expect(planFor(ann, { now: NOW, env: ON })).toMatchObject({ tier: "plus", reason: "subscription" });
  });

  it("gives nulls for a reader with no account document", async () => {
    const { store } = await setup();
    expect(await store.usePlan("uidNobody0000000000000000009")).toEqual({ userId: "uidNobody0000000000000000009", createdAt: null, metAt: null, subscriptionStatus: null, subscriptionPlan: null, subscriptionPeriodEnd: null, subscriptionCancelAtPeriodEnd: false, counted: 0, invited: false, team: false });
  });

  it("a reader with no account document keeps their recorded call", async () => {
    const firestore = fakeFirestore();
    const auth = fakeAuth([{ uid: ANN, email: "ann@gmail.com" }]);
    const store = createFirestoreReferralStore({ firestore, auth, now: () => new Date("2026-11-22T00:00:00Z") });
    expect(await store.meet("ann@gmail.com")).toEqual({ userId: ANN, already: false });
    expect(await store.usePlan(ANN)).toMatchObject({ createdAt: null, metAt: new Date("2026-11-22T00:00:00Z") });
  });
});
