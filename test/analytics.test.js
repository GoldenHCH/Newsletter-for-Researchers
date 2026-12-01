import { describe, it, expect, vi } from "vitest";
import { posthogClient, signupEvent, track, trackSignup } from "../src/analytics.js";
import { createHandler as verifyHandler } from "../api/verify.js";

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

const req = ({ body, cookie = "" }) => ({
  method: "POST",
  body,
  query: {},
  headers: { accept: "application/json", cookie, "x-real-ip": "198.51.100.7" },
});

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

describe("signed_up from POST /api/verify", () => {
  const auth = () => ({ signIn: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { token: "sess-token", user: { id: USER } } }) });
  const store = (created) => () => ({ follow: vi.fn().mockResolvedValue({ created }), createPageRequest: vi.fn() });
  const verify = async (created, body, cookie) => {
    const track = vi.fn().mockResolvedValue();
    const res = fakeRes();
    await verifyHandler({ auth, store: store(created), referrals: () => ({ attribute: vi.fn() }), track })(
      req({ body: { email: "bo@umn.edu", code: "123456", ...body }, cookie }),
      res,
    );
    return { track, res };
  };

  it("tracks a new account once, with how it signed up", async () => {
    const { track, res } = await verify(true, { mode: "signin" }, "aw_ref=AbCd12_-");
    expect(res.json).toEqual({ ok: true, redirect: "/account" });
    expect(track).toHaveBeenCalledWith({ userId: USER, flow: "signin", paperCount: 0, invited: true, pageRequest: false });
  });

  it("an existing account signing in is not a sign-up", async () => {
    const { track } = await verify(false, { mode: "signin" });
    expect(track).not.toHaveBeenCalled();
  });
});
