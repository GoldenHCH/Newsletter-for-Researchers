import fs from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHandler as signupHandler } from "../api/signup.js";
import { createHandler as verifyHandler } from "../api/verify.js";
import { createStore } from "../src/accounts.js";
import {
  FAILED_CODE_PREFIX,
  REVIEWER_FAILURES_PER_DAY,
  REVIEWER_UID,
  appSessionReturn,
  createReviewerSignIn,
  isReviewerEmail,
  reviewerCodeMatches,
  reviewerConfig,
} from "../src/reviewer.js";

// The directory reviewer's sign-in (src/reviewer.js). Every value here is
// made up: the real address and code live only in Vercel's environment.
const EMAIL = "reviewer@example.org";
const CODE = "246810";
const ENV = { REVIEWER_EMAIL: EMAIL, REVIEWER_CODE: CODE, FIREBASE_WEB_API_KEY: "test-web-key" };
const RETURN_TO = "/oauth/authorize?response_type=code&client_id=dcr_x&state=s1&email_code=1";
const USER = "8f4e2c1a-0000-4000-8000-000000000001";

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

const req = (body, { json = true } = {}) => ({
  method: "POST",
  body: { mode: "signin", return_to: RETURN_TO, ...body },
  query: {},
  headers: { accept: json ? "application/json" : "text/html", cookie: "", "x-real-ip": "198.51.100.7", host: "afterword.fyi" },
});

function fakeStore(overrides = {}) {
  return {
    logCodeRequest: vi.fn().mockResolvedValue({ id: 1, limited: false }),
    markSent: vi.fn().mockResolvedValue(),
    follow: vi.fn().mockResolvedValue({ created: true }),
    reserveCodeAttempt: vi.fn().mockResolvedValue({ id: 41, count: 1 }),
    releaseCodeAttempt: vi.fn().mockResolvedValue(),
    ...overrides,
  };
}

function fakeNeon() {
  return {
    sendCode: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { success: true } }),
    signIn: vi.fn().mockResolvedValue({ ok: false, status: 400, data: { code: "INVALID_OTP" } }),
  };
}

const signedIn = () => vi.fn().mockResolvedValue({ cookie: "reviewer-cookie", maxAge: 900 });

let quiet;
let said;
beforeEach(() => {
  quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  said = vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  quiet.mockRestore();
  said.mockRestore();
});

describe("reviewer settings", () => {
  it("is on only with a valid email, a 6-digit code and the web API key", () => {
    expect(reviewerConfig(ENV)).toEqual({ email: EMAIL, code: CODE, apiKey: "test-web-key" });
    expect(reviewerConfig({ ...ENV, REVIEWER_EMAIL: "  Reviewer@Example.org " }).email).toBe(EMAIL);
    for (const off of [
      {},
      { ...ENV, REVIEWER_EMAIL: undefined },
      { ...ENV, REVIEWER_EMAIL: "" },
      { ...ENV, REVIEWER_EMAIL: "not-an-email" },
      { ...ENV, REVIEWER_CODE: undefined },
      { ...ENV, REVIEWER_CODE: "" },
      { ...ENV, REVIEWER_CODE: "12345" },
      { ...ENV, REVIEWER_CODE: "1234567" },
      { ...ENV, REVIEWER_CODE: "abcdef" },
      { ...ENV, FIREBASE_WEB_API_KEY: "" },
      { ...ENV, FIREBASE_WEB_API_KEY: undefined },
    ]) {
      expect(reviewerConfig(off)).toBeNull();
    }
  });

  it("matches only the one address, and only the exact code", () => {
    const config = reviewerConfig(ENV);
    expect(isReviewerEmail(config, "REVIEWER@example.org")).toBe(true);
    expect(isReviewerEmail(config, "someone@example.org")).toBe(false);
    expect(isReviewerEmail(null, EMAIL)).toBe(false);
    expect(reviewerCodeMatches(config, CODE)).toBe(true);
    for (const wrong of ["246811", "000000", "", "2468100", undefined]) expect(reviewerCodeMatches(config, wrong)).toBe(false);
    expect(reviewerCodeMatches(null, CODE)).toBe(false);
  });

  it("goes back to the authorize request without email_code, so the app session counts", () => {
    expect(appSessionReturn(RETURN_TO)).toBe("/oauth/authorize?response_type=code&client_id=dcr_x&state=s1");
    expect(appSessionReturn("https://evil.example/oauth/authorize?x=1")).toBeNull();
    expect(appSessionReturn("/account")).toBeNull();
  });

  it("uses the same uid as the functions seed", () => {
    const constants = fs.readFileSync(new URL("../functions/src/seed/reviewer.constants.ts", import.meta.url), "utf8");
    expect(constants).toContain(`UID: '${REVIEWER_UID}'`);
  });
});

describe("POST /api/signup for the reviewer", () => {
  it("sends no email for the reviewer on a connector sign-in, but still logs the request against the limits", async () => {
    const store = fakeStore();
    const auth = fakeNeon();
    const res = fakeRes();
    await signupHandler({ store: () => store, auth: () => auth, env: ENV })(req({ email: EMAIL }), res);
    expect(res.statusCode).toBe(200);
    expect(res.json.html).toContain('action="/api/verify"');
    expect(store.logCodeRequest).toHaveBeenCalledWith({ email: EMAIL, ip: "198.51.100.7" });
    expect(auth.sendCode).not.toHaveBeenCalled();
    expect(store.markSent).not.toHaveBeenCalled();
  });

  it("is still rate limited", async () => {
    const auth = fakeNeon();
    const res = fakeRes();
    await signupHandler({ store: () => fakeStore({ logCodeRequest: vi.fn().mockResolvedValue({ id: 1, limited: true }) }), auth: () => auth, env: ENV })(req({ email: EMAIL }), res);
    expect(res.statusCode).toBe(429);
    expect(auth.sendCode).not.toHaveBeenCalled();
  });

  it("emails a code as before with the variables unset, for other addresses, and off the connector sign-in", async () => {
    for (const [env, body] of [
      [{}, { email: EMAIL }],
      [{ ...ENV, REVIEWER_CODE: "" }, { email: EMAIL }],
      [ENV, { email: "someone@example.org" }],
      [ENV, { email: EMAIL, return_to: undefined }],
      [ENV, { email: EMAIL, mode: "follow" }],
    ]) {
      const store = fakeStore();
      const auth = fakeNeon();
      await signupHandler({ store: () => store, auth: () => auth, env })(req(body), fakeRes());
      expect(auth.sendCode).toHaveBeenCalledWith(body.email);
      expect(store.markSent).toHaveBeenCalledWith(1);
    }
  });
});

describe("POST /api/verify for the reviewer", () => {
  it("the fixed code signs in with the app's session cookie and returns to authorize, with no Neon call, account row or sign-up event", async () => {
    const store = fakeStore();
    const auth = fakeNeon();
    const track = vi.fn();
    const reviewerSignIn = signedIn();
    const res = fakeRes();
    await verifyHandler({ store: () => store, auth: () => auth, track, env: ENV, reviewerSignIn })(req({ email: EMAIL, code: CODE }, { json: false }), res);
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe("/oauth/authorize?response_type=code&client_id=dcr_x&state=s1");
    expect(res.headers["set-cookie"]).toBe("__session=reviewer-cookie; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=900");
    expect(reviewerSignIn).toHaveBeenCalledWith(reviewerConfig(ENV), "https://afterword.fyi");
    expect(auth.signIn).not.toHaveBeenCalled();
    expect(store.follow).not.toHaveBeenCalled();
    expect(store.reserveCodeAttempt).toHaveBeenCalledWith({ key: `${FAILED_CODE_PREFIX}${EMAIL}`, ip: "198.51.100.7" });
    expect(store.releaseCodeAttempt).toHaveBeenCalledWith(41);
    expect(track).not.toHaveBeenCalled();
    const logged = [...said.mock.calls, ...quiet.mock.calls].flat().join("\n");
    expect(logged).toContain("[verify] reviewer: signed in");
    expect(logged).not.toContain(EMAIL);
    expect(logged).not.toContain(CODE);
  });

  it("answers the JSON form with the redirect", async () => {
    const res = fakeRes();
    await verifyHandler({ store: () => fakeStore(), auth: () => fakeNeon(), env: ENV, reviewerSignIn: signedIn() })(req({ email: EMAIL, code: CODE }), res);
    expect(res.json).toEqual({ ok: true, redirect: "/oauth/authorize?response_type=code&client_id=dcr_x&state=s1" });
    expect(res.headers["set-cookie"]).toMatch(/^__session=reviewer-cookie;/);
  });

  it("a wrong code is refused and counted, with no session", async () => {
    const store = fakeStore();
    const auth = fakeNeon();
    const reviewerSignIn = signedIn();
    const res = fakeRes();
    await verifyHandler({ store: () => store, auth: () => auth, env: ENV, reviewerSignIn })(req({ email: EMAIL, code: "135791" }), res);
    expect(res.statusCode).toBe(400);
    expect(res.json.error).toBe("invalid_code");
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(store.reserveCodeAttempt).toHaveBeenCalledWith({ key: `${FAILED_CODE_PREFIX}${EMAIL}`, ip: "198.51.100.7" });
    expect(store.releaseCodeAttempt).not.toHaveBeenCalled();
    expect(reviewerSignIn).not.toHaveBeenCalled();
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it("after too many wrong codes in a day even the right one is refused", async () => {
    const store = fakeStore({ reserveCodeAttempt: vi.fn().mockResolvedValue({ id: 42, count: REVIEWER_FAILURES_PER_DAY + 1 }) });
    const reviewerSignIn = signedIn();
    const res = fakeRes();
    await verifyHandler({ store: () => store, auth: () => fakeNeon(), env: ENV, reviewerSignIn })(req({ email: EMAIL, code: CODE }), res);
    expect(res.statusCode).toBe(429);
    expect(res.json.error).toBe("rate_limited");
    expect(store.releaseCodeAttempt).toHaveBeenCalledWith(42);
    expect(reviewerSignIn).not.toHaveBeenCalled();
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("the fixed code is just a wrong code for any other address, with the variables unset, or off the connector sign-in", async () => {
    for (const [env, body] of [
      [ENV, { email: "someone@example.org" }],
      [{}, { email: EMAIL }],
      [{ ...ENV, REVIEWER_EMAIL: "" }, { email: EMAIL }],
      [{ ...ENV, REVIEWER_CODE: "" }, { email: EMAIL }],
      [{ ...ENV, FIREBASE_WEB_API_KEY: "" }, { email: EMAIL }],
      [ENV, { email: EMAIL, return_to: undefined }],
    ]) {
      const store = fakeStore();
      const auth = fakeNeon();
      const reviewerSignIn = signedIn();
      const res = fakeRes();
      await verifyHandler({ store: () => store, auth: () => auth, env, reviewerSignIn })(req({ ...body, code: CODE }), res);
      expect(auth.signIn).toHaveBeenCalledWith(body.email, CODE);
      expect(res.json.error).toBe("invalid_code");
      expect(reviewerSignIn).not.toHaveBeenCalled();
      expect(store.reserveCodeAttempt).not.toHaveBeenCalled();
    }
  });

  it("with the variables unset, the reviewer's address signs in through Neon exactly as before", async () => {
    const store = fakeStore();
    const auth = { ...fakeNeon(), signIn: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { token: "sess-token", user: { id: USER } } }) };
    const res = fakeRes();
    await verifyHandler({ store: () => store, auth: () => auth, env: {}, track: vi.fn(), reviewerSignIn: signedIn() })(req({ email: EMAIL, code: "123456" }, { json: false }), res);
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe(RETURN_TO);
    expect(res.headers["set-cookie"]).toMatch(/^aw_session=sess-token;/);
  });

  it("a reviewer account that can't sign in shows the usual send error", async () => {
    const res = fakeRes();
    const reviewerSignIn = vi.fn().mockRejectedValue(new Error("the reviewer account is disabled, unverified or has another email"));
    await verifyHandler({ store: () => fakeStore(), auth: () => fakeNeon(), env: ENV, reviewerSignIn })(req({ email: EMAIL, code: CODE }), res);
    expect(res.statusCode).toBe(502);
    expect(res.json.error).toBe("send_failed");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });
});

describe("createReviewerSignIn", () => {
  const now = Date.parse("2026-12-01T12:00:00Z");
  function fakeFirebase(user = {}) {
    const account = { uid: REVIEWER_UID, email: EMAIL, emailVerified: true, disabled: false, ...user };
    return {
      getUser: vi.fn(async (uid) => {
        if (uid !== REVIEWER_UID) throw Object.assign(new Error("no user"), { code: "auth/user-not-found" });
        return account;
      }),
      createCustomToken: vi.fn(async (uid) => `custom-token-for-${uid}`),
      verifyIdToken: vi.fn(async () => ({ uid: REVIEWER_UID, email: EMAIL, email_verified: true, auth_time: now / 1000 - 1 })),
      createSessionCookie: vi.fn(async () => "minted-cookie"),
    };
  }
  const exchange = () => vi.fn(async () => new Response(JSON.stringify({ idToken: "id-token" }), { status: 200 }));

  it("mints a session for the reviewer uid from a custom token with no claims", async () => {
    const auth = fakeFirebase();
    const fetchImpl = exchange();
    const { createFirebaseSession } = await import("../src/firebaseSession.js");
    const signIn = createReviewerSignIn({ auth, fetchImpl, session: createFirebaseSession({ auth, now: () => now }) });
    expect(await signIn(reviewerConfig(ENV), "https://afterword.fyi")).toEqual({ cookie: "minted-cookie", maxAge: 7 * 24 * 3600 });
    expect(auth.createCustomToken).toHaveBeenCalledWith(REVIEWER_UID);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=test-web-key");
    expect(JSON.parse(init.body)).toEqual({ token: `custom-token-for-${REVIEWER_UID}`, returnSecureToken: true });
    expect(init.headers.Referer).toBe("https://afterword.fyi/");
    expect(auth.verifyIdToken).toHaveBeenCalledWith("id-token", true);
  });

  it("refuses a disabled or unverified reviewer user, or one whose email isn't REVIEWER_EMAIL", async () => {
    for (const user of [{ disabled: true }, { emailVerified: false }, { email: "someone@example.org" }]) {
      const fetchImpl = exchange();
      const auth = fakeFirebase(user);
      await expect(createReviewerSignIn({ auth, fetchImpl })(reviewerConfig(ENV), "https://afterword.fyi")).rejects.toThrow(/reviewer account/);
      expect(auth.createCustomToken).not.toHaveBeenCalled();
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  });

  it("fails when the token swap fails, and when the feature is off", async () => {
    const auth = fakeFirebase();
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 400 }));
    await expect(createReviewerSignIn({ auth, fetchImpl })(reviewerConfig(ENV), "https://afterword.fyi")).rejects.toThrow("Firebase custom-token sign-in 400");
    await expect(createReviewerSignIn({ auth, fetchImpl })(null, "https://afterword.fyi")).rejects.toThrow("off");
  });
});

// send_log in memory. Every call gives way to the other requests first, the
// way a database round trip does, so parallel requests really interleave.
function memoryCodeLog() {
  const rows = [];
  let nextId = 1;
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  return {
    rows,
    logCodeRequest: vi.fn().mockResolvedValue({ id: 1, limited: false }),
    markSent: vi.fn().mockResolvedValue(),
    follow: vi.fn().mockResolvedValue({ created: true }),
    async reserveCodeAttempt({ key }) {
      await roundTrip();
      const id = nextId++;
      rows.push({ id, key });
      await roundTrip();
      return { id, count: rows.filter((row) => row.key === key).length };
    },
    async releaseCodeAttempt(id) {
      await roundTrip();
      const at = rows.findIndex((row) => row.id === id);
      if (at !== -1) rows.splice(at, 1);
    },
  };
}

describe("the wrong-code cap under a parallel burst", () => {
  const verifyWith = (store, reviewerSignIn, code) => {
    const res = fakeRes();
    return verifyHandler({ store: () => store, auth: () => fakeNeon(), env: ENV, reviewerSignIn })(req({ email: EMAIL, code }), res).then(() => res);
  };
  const tally = (results) => ({
    guessed: results.filter((res) => res.json.error === "invalid_code").length,
    refused: results.filter((res) => res.json.error === "rate_limited").length,
  });

  it("lets through no more guesses than the cap, however many arrive at once", async () => {
    const store = memoryCodeLog();
    const reviewerSignIn = signedIn();
    const burst = 40;
    const results = await Promise.all(Array.from({ length: burst }, (_, i) => verifyWith(store, reviewerSignIn, String(100000 + i))));
    const { guessed, refused } = tally(results);
    expect(guessed).toBeLessThanOrEqual(REVIEWER_FAILURES_PER_DAY);
    expect(guessed + refused).toBe(burst);
    expect(store.rows).toHaveLength(guessed);
    expect(reviewerSignIn).not.toHaveBeenCalled();
  });

  it("holds across waves of parallel guesses, and then refuses the right code too", async () => {
    const store = memoryCodeLog();
    const reviewerSignIn = signedIn();
    let guessed = 0;
    for (let wave = 0; wave < 8; wave += 1) {
      const results = await Promise.all(Array.from({ length: 3 }, (_, i) => verifyWith(store, reviewerSignIn, String(200000 + wave * 3 + i))));
      guessed += tally(results).guessed;
    }
    for (let i = 0; i < REVIEWER_FAILURES_PER_DAY; i += 1) guessed += tally([await verifyWith(store, reviewerSignIn, String(300000 + i))]).guessed;
    expect(guessed).toBe(REVIEWER_FAILURES_PER_DAY);
    expect(store.rows).toHaveLength(REVIEWER_FAILURES_PER_DAY);

    const late = await verifyWith(store, reviewerSignIn, CODE);
    expect(late.statusCode).toBe(429);
    expect(reviewerSignIn).not.toHaveBeenCalled();
    expect(store.rows).toHaveLength(REVIEWER_FAILURES_PER_DAY);
  });

  it("a right code leaves nothing behind, so signing in often never locks the address", async () => {
    const store = memoryCodeLog();
    const reviewerSignIn = signedIn();
    for (let i = 0; i < REVIEWER_FAILURES_PER_DAY * 2; i += 1) {
      const res = await verifyWith(store, reviewerSignIn, CODE);
      expect(res.json.ok).toBe(true);
    }
    expect(store.rows).toHaveLength(0);
  });
});

describe("wrong-code counting SQL", () => {
  it("writes the attempt before counting it, under the key's hash and never as an email sent", async () => {
    const queries = [];
    const sql = (strings, ...values) => {
      queries.push({ text: strings.join("?"), values });
      return Promise.resolve([{ id: 7, n: 3 }]);
    };
    const store = createStore(sql);
    expect(await store.reserveCodeAttempt({ key: "reviewer-failed:a@b.co", ip: "198.51.100.7" })).toEqual({ id: 7, count: 3 });
    expect(queries).toHaveLength(2);
    expect(queries[0].text).toContain("insert into send_log (email_hash, ip_hash)");
    expect(queries[0].text).not.toContain("sent");
    expect(queries[1].text).toContain("count(*)");
    expect(queries[1].text).toContain("interval '1 day'");
    expect(queries[1].values[0]).toBe(queries[0].values[0]);
    await store.releaseCodeAttempt(7);
    expect(queries[2].text).toContain("delete from send_log where id = ?");
    expect(queries[2].values).toEqual([7]);
    for (const q of queries) expect(q.values.join(" ")).not.toContain("a@b.co");
  });
});
