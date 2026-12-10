import { describe, it, expect, vi } from "vitest";
import { alias, anonymousEvent, background, connectorToolEvent, emailTokenId, mcpClientInfo, mcpToolCallEvent, posthogClient, signupEvent, track, trackLater, trackSignup } from "../src/analytics.js";
import { createHandler as verifyHandler } from "../api/verify.js";
import { createHandler as emailOpenHandler } from "../api/email-open.js";
import { createHandler as unsubscribeHandler } from "../api/unsubscribe.js";
import { createHandler as accountHandler } from "../api/account.js";
import { createHandler as profileHandler } from "../api/profile.js";
import { createHandler as startHandler } from "../api/start.js";
import { parseArgs as aliasArgs, planAliases, runAliases } from "../scripts/posthog-alias-neon-ids.js";

const USER = "8f4e2c1a-0000-4000-8000-000000000002";

function fakeRes() {
  const headers = {};
  return {
    headers,
    statusCode: 200,
    body: "",
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end(body = "") {
      this.body = body;
    },
    get json() {
      return JSON.parse(this.body);
    },
  };
}

const req = ({ body, cookie = "", method = "POST", query = {}, headers = {} }) => ({
  method,
  body,
  query,
  headers: { accept: "application/json", cookie, "x-real-ip": "198.51.100.7", ...headers },
});
const SAME_SITE = { "sec-fetch-site": "same-origin" };
// What analytics was handed, one event per call.
const events = (analytics) => analytics.mock.calls.map((c) => c[0]);

describe("src/analytics.js", () => {
  it("sends nothing without a project token", async () => {
    expect(posthogClient({})).toBeNull();
    await expect(trackSignup({ userId: USER, flow: "follow" }, { client: null })).resolves.toBeUndefined();
  });

  it("keys signed_up by user ID and carries no email", () => {
    const event = signupEvent({ userId: USER, flow: "follow", paperCount: 2, invited: true, pageRequest: false });
    expect(event).toEqual({
      distinctId: USER,
      event: "signed_up",
      properties: { flow: "follow", paper_count: 2, invited: true, page_request: false },
    });
    expect(JSON.stringify(event)).not.toMatch(/@/);
  });

  it("flushes before returning, and a failed or slow flush never throws", async () => {
    const client = { capture: vi.fn(), flush: vi.fn().mockResolvedValue() };
    await trackSignup({ userId: USER, flow: "signin" }, { client });
    expect(client.capture).toHaveBeenCalledWith(expect.objectContaining({ event: "signed_up", distinctId: USER }));
    expect(client.flush).toHaveBeenCalled();

    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await trackSignup({ userId: USER }, { client: { capture: vi.fn(), flush: vi.fn().mockRejectedValue(new Error("down")) } });
    await trackSignup({ userId: USER }, { client: { capture: vi.fn(), flush: () => new Promise(() => {}) }, timeoutMs: 5 });
    expect(quiet).toHaveBeenCalledWith("[analytics] down");
    expect(quiet).toHaveBeenCalledWith("[analytics] flush timed out");
    quiet.mockRestore();
  });
});

describe("track()", () => {
  it("captures any named event for a user, and skips one with no user or name", async () => {
    const client = { capture: vi.fn(), flush: vi.fn().mockResolvedValue() };
    const event = { distinctId: USER, event: "paper_saved", properties: { source: "email" } };
    await track(event, { client });
    expect(client.capture).toHaveBeenCalledWith(event);

    const skipped = { capture: vi.fn(), flush: vi.fn() };
    await track({ event: "paper_saved" }, { client: skipped });
    await track({ distinctId: USER }, { client: skipped });
    expect(skipped.capture).not.toHaveBeenCalled();
  });
});

describe("signed_up and referral_recorded from POST /api/verify", () => {
  const UID = "fbUid0000000000000000000002";
  const auth = () => ({ signIn: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { token: "sess-token", user: { id: USER } } }) });
  const store = (created) => () => ({ follow: vi.fn().mockResolvedValue({ created, userId: UID }), createPageRequest: vi.fn() });
  const verify = async (created, body, cookie, { attribute = vi.fn().mockResolvedValue(true) } = {}) => {
    const track = vi.fn().mockResolvedValue();
    const analytics = vi.fn();
    const res = fakeRes();
    await verifyHandler({ auth, store: store(created), referrals: () => ({ attribute }), track, analytics })(
      req({ body: { email: "bo@umn.edu", code: "123456", ...body }, cookie }),
      res,
    );
    return { track, analytics, res };
  };

  it("tracks a new account once, with how it signed up, under the uid the store keyed it by", async () => {
    const { track, res } = await verify(true, { mode: "signin" }, "aw_ref=AbCd12_-");
    expect(res.json).toEqual({ ok: true, redirect: "/account" });
    expect(track).toHaveBeenCalledWith({ userId: UID, flow: "signin", paperCount: 0, invited: true, pageRequest: false });
  });

  it("an existing account signing in is not a sign-up", async () => {
    const { track, analytics } = await verify(false, { mode: "signin" }, "aw_ref=AbCd12_-");
    expect(track).not.toHaveBeenCalled();
    expect(analytics).not.toHaveBeenCalled();
  });

  it("a referral the store recorded sends referral_recorded; one it refused sends nothing", async () => {
    const recorded = await verify(true, { mode: "signin" }, "aw_ref=AbCd12_-");
    expect(events(recorded.analytics)).toEqual([{ distinctId: UID, event: "referral_recorded", properties: { flow: "signin" } }]);
    const refused = await verify(true, { mode: "signin" }, "aw_ref=AbCd12_-", { attribute: vi.fn().mockResolvedValue(false) });
    expect(refused.analytics).not.toHaveBeenCalled();
  });
});

describe("track helpers", () => {
  it("trackLater hands the flush to Vercel's waitUntil and returns at once", async () => {
    const waitUntil = vi.fn();
    const key = Symbol.for("@vercel/request-context");
    globalThis[key] = { get: () => ({ waitUntil }) };
    try {
      let release;
      const client = { capture: vi.fn(), flush: vi.fn(() => new Promise((r) => (release = r))) };
      const pending = trackLater({ distinctId: USER, event: "thing_done" }, { client });
      expect(waitUntil).toHaveBeenCalledWith(pending);
      expect(client.capture).toHaveBeenCalled();
      release();
      await pending;
    } finally {
      delete globalThis[key];
    }
    // No Vercel context: the promise just runs.
    await expect(background(Promise.resolve("ran"))).resolves.toBe("ran");
  });

  it("anonymousEvent makes a fresh id each time and no PostHog person", () => {
    const a = anonymousEvent("start_step_viewed", { step: "search" });
    const b = anonymousEvent("start_step_viewed", { step: "search" });
    expect(a.distinctId).not.toBe(b.distinctId);
    expect(a.properties).toEqual({ step: "search", $process_person_profile: false });
  });

  it("alias joins an email token's id to the reader, and skips a missing one", async () => {
    const client = { alias: vi.fn(), flush: vi.fn().mockResolvedValue() };
    await alias({ userId: USER, alias: emailTokenId("tok123") }, { client });
    expect(client.alias).toHaveBeenCalledWith({ distinctId: USER, alias: "email:tok123" });
    await alias({ userId: USER }, { client });
    expect(client.alias).toHaveBeenCalledTimes(1);
  });

  it("mcpClientInfo names the app from the handshake, the request's _meta or the User-Agent's product token only", () => {
    const init = { method: "initialize", params: { protocolVersion: "2025-11-25", clientInfo: { name: "cursor-vscode", version: "1.0.0" } } };
    expect(mcpClientInfo({ body: init, userAgent: "node" })).toEqual({ name: "cursor-vscode", version: "1.0.0", protocolVersion: "2025-11-25" });
    const modern = { method: "tools/call", params: { _meta: { "io.modelcontextprotocol/clientInfo": { name: "claude-ai", version: "0.1" }, "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } };
    expect(mcpClientInfo({ body: modern })).toEqual({ name: "claude-ai", version: "0.1", protocolVersion: "2026-07-28" });
    expect(mcpClientInfo({ body: { method: "tools/call", params: {} }, userAgent: "openai-mcp/1.0 (Linux; 10.0.0.1)" }).name).toBe("openai-mcp");
    expect(mcpClientInfo({ body: { method: "tools/call", params: {} }, userAgent: "x/1", fallback: "claude.ai" }).name).toBe("claude.ai");
    expect(mcpClientInfo({})).toEqual({ name: null, version: null, protocolVersion: null });
  });

  it("mcpToolCallEvent is shaped for MCP Analytics and anonymous signed out", () => {
    const ok = mcpToolCallEvent({ userId: USER, sessionId: "ses_1", client: { name: "claude-ai" }, tool: "find_papers", outcome: "ok", durationMs: 12.6, label: "cimd:claude.ai" });
    expect(ok).toEqual({
      distinctId: USER,
      event: "$mcp_tool_call",
      properties: { $mcp_source: "posthog_mcp_analytics", $mcp_server_name: "afterword", $mcp_server_version: "0.2.0", $session_id: "ses_1", $mcp_client_name: "claude-ai", $mcp_tool_name: "find_papers", $mcp_resource_name: "find_papers", $mcp_is_error: false, $mcp_duration_ms: 13, outcome: "ok", signed_in: true, client: "cimd:claude.ai" },
    });
    const anon = mcpToolCallEvent({ sessionId: "ses_2", tool: "record_work", outcome: "signin_required", durationMs: 1 });
    expect(anon.distinctId).toBe("ses_2");
    expect(anon.properties).toMatchObject({ $mcp_is_error: true, $mcp_error_type: "permission", $process_person_profile: false });
  });

  it("connectorToolEvent is the reader's when signed in and anonymous when not", () => {
    expect(connectorToolEvent({ userId: USER, tool: "get_work_context", outcome: "ok", client: "dcr", props: { open_note_count: 2 } })).toEqual({
      distinctId: USER,
      event: "connector_tool_called",
      properties: { tool: "get_work_context", outcome: "ok", signed_in: true, client: "dcr", assistant: null, open_note_count: 2 },
    });
    const anon = connectorToolEvent({ tool: "find_papers", outcome: "ok", assistant: "anthropic" });
    expect(anon.distinctId).not.toBe(USER);
    expect(anon.properties).toMatchObject({ signed_in: false, assistant: "anthropic", $process_person_profile: false });
  });
});

describe("briefing_link_clicked from /e/<token>/<n>", () => {
  const TOKEN = "abcdefghijklmnop";
  const map = { [TOKEN]: [{ position: 2, kind: "history", fallback: true, url: "https://doi.org/10.1145/ABC.1" }] };
  const open = async (method, analytics = vi.fn()) => {
    const res = fakeRes();
    await emailOpenHandler({ map, log: vi.fn().mockResolvedValue(), analytics })({ method, query: { t: TOKEN, n: "2" } }, res);
    return { res, analytics };
  };

  it("sends the click under the token's id, with no paper", async () => {
    const { res, analytics } = await open("GET");
    expect(res.headers.location).toBe("https://doi.org/10.1145/ABC.1");
    expect(events(analytics)).toEqual([{ distinctId: `email:${TOKEN}`, event: "briefing_link_clicked", properties: { kind: "history", fallback: true, position: 2 } }]);
    expect(JSON.stringify(events(analytics))).not.toContain("10.1145");
  });

  it("a HEAD from a link checker sends nothing, and a broken analytics call still redirects", async () => {
    expect((await open("HEAD")).analytics).not.toHaveBeenCalled();
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const { res } = await open("GET", vi.fn(() => {
      throw new Error("down");
    }));
    quiet.mockRestore();
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("https://doi.org/10.1145/ABC.1");
  });
});

describe("briefing_unsubscribed from /unsubscribe", () => {
  const TOKEN = "a".repeat(32);
  const run = async ({ method = "POST", body, unsubscribe = vi.fn().mockResolvedValue(USER) }) => {
    const analytics = vi.fn();
    const res = fakeRes();
    await unsubscribeHandler({ store: () => ({ unsubscribe, tokenExists: vi.fn().mockResolvedValue(true) }), analytics })(req({ method, body, query: { t: TOKEN } }), res);
    return { res, analytics };
  };

  it("keys it by the account and says whether the mail client's one-click sent it", async () => {
    expect(events((await run({ body: "List-Unsubscribe=One-Click" })).analytics)).toEqual([{ distinctId: USER, event: "briefing_unsubscribed", properties: { via: "one_click" } }]);
    expect(events((await run({ body: {} })).analytics)[0].properties).toEqual({ via: "page" });
  });

  it("the confirm page and an unknown token send nothing", async () => {
    expect((await run({ method: "GET" })).analytics).not.toHaveBeenCalled();
    const unknown = await run({ unsubscribe: vi.fn().mockResolvedValue(null) });
    expect(unknown.res.statusCode).toBe(404);
    expect(unknown.analytics).not.toHaveBeenCalled();
  });
});

describe("/account events", () => {
  const deps = (over = {}) => {
    const analytics = vi.fn();
    return {
      analytics,
      store: () => ({
        sessionUser: vi.fn(async (t) => (t === "s" ? { user_id: USER, email: "ann@umn.edu" } : null)),
        account: vi.fn().mockResolvedValue({ account: { unsubscribed_at: null }, follows: [{ doi: "10.1/a", is_author: false }, { doi: "10.1/b", is_author: true }] }),
        pageRequest: vi.fn().mockResolvedValue(null),
      }),
      notes: () => ({ notes: vi.fn().mockResolvedValue([{ id: "n1", kind: "stuck", summary: "Coding interviews", status: "open", observed_at: "2026-11-20T12:00:00Z", client_kind: "dcr", client_id: "dcr_x" }]), paused: vi.fn().mockResolvedValue(false), forget: vi.fn().mockResolvedValue(1), setPaused: vi.fn() }),
      oauth: () => ({ connections: vi.fn().mockResolvedValue([]), disconnect: vi.fn().mockResolvedValue(2) }),
      referrals: () => ({ summary: vi.fn().mockResolvedValue({ code: "AbCd1234", counted: 1, waiting: 0, invited: false, multiplier: 1.5 }) }),
      ...over,
    };
  };
  const call = async (d, options) => {
    const res = fakeRes();
    await accountHandler(d)(req(options), res);
    return res;
  };

  it("a signed-in view sends account_viewed with counts only", async () => {
    const d = deps();
    const res = await call(d, { method: "GET", cookie: "aw_session=s" });
    expect(res.statusCode).toBe(200);
    expect(events(d.analytics)).toEqual([
      { distinctId: USER, event: "account_viewed", properties: { follow_count: 2, subscribed: true, note_count: 1, connected_app_count: 0, saving_paused: false, invites_counted: 1, met: false } },
    ]);
    expect(JSON.stringify(events(d.analytics))).not.toMatch(/@|10\.1\/|Coding/);
  });

  it("signed out sends nothing", async () => {
    const d = deps();
    await call(d, { method: "GET" });
    expect(d.analytics).not.toHaveBeenCalled();
  });

  it("the connector controls each send their event", async () => {
    const d = deps();
    const post = (body) => call(d, { cookie: "aw_session=s", body, headers: SAME_SITE });
    await post({ action: "delete_note", note_id: "n1" });
    await post({ action: "pause", paused: "1" });
    await post({ action: "disconnect", client_id: "dcr_test-client" });
    expect(events(d.analytics)).toEqual([
      { distinctId: USER, event: "note_deleted", properties: { from: "account" } },
      { distinctId: USER, event: "note_saving_changed", properties: { paused: true, from: "account" } },
      { distinctId: USER, event: "connector_disconnected", properties: { client: "dcr", from: "account" } },
    ]);
  });

  it("an invite link sends invite_link_opened with no reader", async () => {
    const d = deps();
    const res = await call(d, { method: "GET", query: { invite: "AbCd1234" } });
    expect(res.statusCode).toBe(303);
    const [event] = events(d.analytics);
    expect(event.event).toBe("invite_link_opened");
    expect(event.properties).toEqual({ valid: true, $process_person_profile: false });
    expect(JSON.stringify(event)).not.toContain("AbCd1234");
  });
});

describe("working_on_answered from POST /api/profile", () => {
  const run = async (body) => {
    const analytics = vi.fn();
    const store = { sessionUser: vi.fn().mockResolvedValue({ user_id: USER, email: "ann@umn.edu" }), saveWorkingOn: vi.fn() };
    await profileHandler({ store: () => store, analytics })(req({ body, cookie: "aw_session=s" }), fakeRes());
    return events(analytics);
  };

  it("says whether the answer was saved, never the answer", async () => {
    const saved = await run({ working_on: "A survey of flood maps" });
    expect(saved).toEqual([{ distinctId: USER, event: "working_on_answered", properties: { saved: true } }]);
    expect(JSON.stringify(saved)).not.toContain("flood");
    expect((await run({ skip: "1" }))[0].properties).toEqual({ saved: false });
  });
});

describe("start_step_viewed from /start", () => {
  const run = async (query, deps = {}, method = "GET") => {
    const analytics = vi.fn();
    const fail = async () => {
      throw new Error("unexpected OpenAlex call");
    };
    await startHandler({ enabled: () => true, search: fail, lookup: fail, analytics, ...deps })({ method, query, headers: {} }, fakeRes());
    return events(analytics);
  };

  it("names the step, counts results, and never carries the search words", async () => {
    expect((await run({}))[0].properties).toEqual({ step: "search", $process_person_profile: false });
    expect((await run({ later: "1" }))[0].properties.step).toBe("later");
    const results = await run({ q: "Ann Example flood maps" }, { search: vi.fn().mockResolvedValue([]) });
    expect(results[0].event).toBe("start_step_viewed");
    expect(results[0].properties).toMatchObject({ step: "results", result_count: 0 });
    expect(JSON.stringify(results)).not.toMatch(/Ann|flood/);
  });

  it("an OpenAlex failure is an error step, and HEAD sends nothing", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const down = await run({ q: "Ann Example" }, { search: vi.fn().mockRejectedValue(new Error("502")) });
    quiet.mockRestore();
    expect(down[0].properties).toMatchObject({ step: "error", error: "unavailable" });
    expect(await run({}, {}, "HEAD")).toEqual([]);
  });
});

describe("scripts/posthog-alias-neon-ids.js", () => {
  const NEON = "8f4e2c1a-0000-4000-8000-000000000009";
  const users = { "ann@umn.edu": { uid: "fbAnn", emailVerified: true }, "cy@umn.edu": { uid: "fbCy", emailVerified: false } };
  const lookup = async (email) => users[email] ?? null;

  it("plans one alias per Neon user with a verified Firebase user, and skips the rest", async () => {
    const plan = await planAliases([{ id: NEON, email: "ann@umn.edu" }, { id: "n2", email: "bo@umn.edu" }, { id: "n3", email: "cy@umn.edu" }, { id: "n4", email: null }], lookup);
    expect(plan).toEqual({ aliases: [{ neonId: NEON, uid: "fbAnn" }], skipped: { no_firebase_user: 2, unverified: 1 } });
  });

  it("is a dry run unless --apply, and never prints an email", async () => {
    const plan = await planAliases([{ id: NEON, email: "ann@umn.edu" }], lookup);
    const alias = vi.fn();
    const logs = [];
    await runAliases(plan, { apply: false, alias, log: (m) => logs.push(m) });
    expect(alias).not.toHaveBeenCalled();
    await runAliases(plan, { apply: true, alias, log: (m) => logs.push(m) });
    expect(alias).toHaveBeenCalledWith({ userId: "fbAnn", alias: NEON });
    expect(logs.join("\n")).not.toContain("@");
    expect(aliasArgs([])).toEqual({ apply: false, only: null });
    expect(aliasArgs(["--only", NEON, "--apply"])).toEqual({ apply: true, only: NEON });
    expect(() => aliasArgs(["--only"])).toThrow("--only needs a Neon user id");
  });
});
