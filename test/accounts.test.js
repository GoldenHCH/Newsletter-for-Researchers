import crypto from "node:crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { neon } from "@neondatabase/serverless";
import papers from "../papers.json" with { type: "json" };
import {
  LIMITS,
  createStore,
  isEmail,
  maskEmail,
  nextBriefing,
  pickDois,
  readBody,
  sessionCookie,
} from "../src/accounts.js";
import { createHandler as signupHandler } from "../api/signup.js";
import { createHandler as verifyHandler } from "../api/verify.js";
import { createHandler as profileHandler } from "../api/profile.js";
import { createHandler as accountHandler } from "../api/account.js";
import { createHandler as unsubscribeHandler } from "../api/unsubscribe.js";
import { createHandler as authEmailHandler } from "../api/auth-email.js";
import { codeEmail, verifyNeonWebhook } from "../src/authEmail.js";
import { renderPrivacyPage, renderUnsubscribePage } from "../src/accountPages.js";
import { codeStep, doneStep, emailStep, savedStep } from "../src/followForm.js";
import { DATA, buildAuthorPages } from "../src/site.js";

const DOI = papers[0].doi;
const USER = "8f4e2c1a-0000-4000-8000-000000000001";
const TOKEN = "a".repeat(32);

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

function req({ method = "POST", body = {}, json = true, cookie = "", query = {}, headers = {} } = {}) {
  return {
    method,
    body,
    query,
    headers: { accept: json ? "application/json" : "text/html", cookie, "x-real-ip": "198.51.100.7", ...headers },
  };
}

function fakeStore(overrides = {}) {
  return {
    logCodeRequest: vi.fn().mockResolvedValue({ id: 1, limited: false }),
    markSent: vi.fn().mockResolvedValue(),
    follow: vi.fn().mockResolvedValue(),
    sessionUser: vi.fn().mockResolvedValue({ user_id: USER, email: "ann@umn.edu" }),
    endSession: vi.fn().mockResolvedValue(),
    account: vi.fn().mockResolvedValue({ account: { unsubscribed_at: null }, follows: [{ doi: DOI, is_author: true }] }),
    saveWorkingOn: vi.fn().mockResolvedValue(),
    tokenExists: vi.fn().mockResolvedValue(true),
    unsubscribe: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function fakeAuth(overrides = {}) {
  return {
    sendCode: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { success: true } }),
    signIn: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { token: "sess-token", user: { id: USER } } }),
    ...overrides,
  };
}

let quiet;
beforeEach(() => {
  quiet = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => quiet.mockRestore());

describe("helpers", () => {
  it("accepts real addresses and rejects junk", () => {
    expect(isEmail("ann@umn.edu")).toBe(true);
    expect(isEmail("a.b+c@mail.example.ac.uk")).toBe(true);
    for (const bad of ["", "ann", "ann@", "ann@umn", "a n@umn.edu", "ann@umn.e"]) expect(isEmail(bad)).toBe(false);
  });

  it("masks the address in the panel", () => {
    expect(maskEmail("ann@umn.edu")).toBe("a•••@umn.edu");
  });

  it("only follows DOIs of real proceedings papers", () => {
    expect(pickDois([DOI, DOI, "10.9999/not-a-paper", "<script>"])).toEqual([DOI]);
    expect(pickDois(undefined)).toEqual([]);
    expect(pickDois(DOI)).toEqual([DOI]);
  });

  it("dates the next briefing: Mondays 8am Central, first on Nov 2", () => {
    expect(nextBriefing(new Date("2026-10-19T20:00:00Z"))).toEqual({ iso: "2026-11-02", label: "Monday, Nov 2" });
    expect(nextBriefing(new Date("2026-11-02T12:59:00Z")).iso).toBe("2026-11-02"); // 6:59am CST
    expect(nextBriefing(new Date("2026-11-02T14:01:00Z")).iso).toBe("2026-11-09"); // 8:01am CST
    expect(nextBriefing(new Date("2026-11-04T18:00:00Z")).label).toBe("Monday, Nov 9");
  });

  it("parses JSON, form and repeated form fields", () => {
    expect(readBody({ body: { a: 1 } })).toEqual({ a: 1 });
    expect(readBody({ body: '{"a":1}' })).toEqual({ a: 1 });
    expect(readBody({ body: "email=x%40y.z&doi=1&doi=2" })).toEqual({ email: "x@y.z", doi: ["1", "2"] });
  });

  it("sets a secure, HttpOnly session cookie and clears it", () => {
    expect(sessionCookie("t")).toMatch(/^aw_session=t; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800$/);
    expect(sessionCookie("")).toMatch(/Max-Age=0$/);
  });
});

describe("POST /api/signup (start a code)", () => {
  it("sends a code and shows the code step", async () => {
    const store = fakeStore();
    const auth = fakeAuth();
    const res = fakeRes();
    await signupHandler({ store: () => store, auth: () => auth })(
      req({ body: { email: " Ann@UMN.edu ", doi: [DOI], author: "1" } }),
      res
    );
    expect(store.logCodeRequest).toHaveBeenCalledWith({ email: "ann@umn.edu", ip: "198.51.100.7" });
    expect(auth.sendCode).toHaveBeenCalledWith("ann@umn.edu");
    expect(store.markSent).toHaveBeenCalledWith(1);
    expect(res.statusCode).toBe(200);
    expect(res.json.html).toContain("Sent a code to a•••@umn.edu.");
    expect(res.json.html).toContain('autocomplete="one-time-code"');
    expect(res.json.html).toContain(`name="doi" value="${DOI}"`);
    expect(res.json.html).toContain('name="author" value="1"');
  });

  it("rejects a bad address without logging or sending", async () => {
    const store = fakeStore();
    const auth = fakeAuth();
    const res = fakeRes();
    await signupHandler({ store: () => store, auth: () => auth })(req({ body: { email: "ann@umn" } }), res);
    expect(res.statusCode).toBe(400);
    expect(res.json.error).toBe("invalid_email");
    expect(res.json.html).toContain("That doesn’t look like an email address.");
    expect(res.json.html).toContain('aria-invalid="true"');
    expect(store.logCodeRequest).not.toHaveBeenCalled();
    expect(auth.sendCode).not.toHaveBeenCalled();
  });

  it("over the send limit: friendly message, nothing sent", async () => {
    const store = fakeStore({ logCodeRequest: vi.fn().mockResolvedValue({ id: 2, limited: true }) });
    const auth = fakeAuth();
    const res = fakeRes();
    await signupHandler({ store: () => store, auth: () => auth })(req({ body: { email: "ann@umn.edu" } }), res);
    expect(res.statusCode).toBe(429);
    expect(res.json.html).toContain("Too many requests. Try again in an hour.");
    expect(auth.sendCode).not.toHaveBeenCalled();
    expect(store.markSent).not.toHaveBeenCalled();
  });

  it("a Neon failure shows the network error and isn't counted as sent", async () => {
    const store = fakeStore();
    const auth = fakeAuth({ sendCode: vi.fn().mockResolvedValue({ ok: false, status: 500, data: null }) });
    const res = fakeRes();
    await signupHandler({ store: () => store, auth: () => auth })(req({ body: { email: "ann@umn.edu" } }), res);
    expect(res.statusCode).toBe(502);
    expect(res.json.html).toContain("Couldn’t send.");
    expect(store.markSent).not.toHaveBeenCalled();
  });

  it("'Wrong address?' restores the form, filled in, without sending", async () => {
    const auth = fakeAuth();
    const res = fakeRes();
    await signupHandler({ store: () => fakeStore(), auth: () => auth })(
      req({ body: { email: "ann@umn.edu", doi: [DOI], author: "1", edit: "1" } }),
      res
    );
    expect(res.json.html).toContain('value="ann@umn.edu"');
    expect(res.json.html).toContain("checked");
    expect(auth.sendCode).not.toHaveBeenCalled();
  });

  it("without JS, a form post gets a full page", async () => {
    const res = fakeRes();
    await signupHandler({ store: () => fakeStore(), auth: () => fakeAuth() })(
      req({ json: false, body: { email: "ann@umn.edu", doi: DOI } }),
      res
    );
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    expect(res.body).toMatch(/^<!doctype html>/);
    expect(res.body).toContain("Sent a code to");
  });

  it("only takes POST", async () => {
    const res = fakeRes();
    await signupHandler({ store: () => fakeStore(), auth: () => fakeAuth() })(req({ method: "GET" }), res);
    expect(res.statusCode).toBe(405);
  });
});

describe("POST /api/verify (type the code)", () => {
  it("signs in, follows the papers, sets the cookie and asks the profile question", async () => {
    const store = fakeStore();
    const auth = fakeAuth();
    const res = fakeRes();
    await verifyHandler({ store: () => store, auth: () => auth, now: () => new Date("2026-10-23T15:00:00Z") })(
      req({ body: { email: "ann@umn.edu", code: "123 456", doi: [DOI], author: "1" } }),
      res
    );
    expect(auth.signIn).toHaveBeenCalledWith("ann@umn.edu", "123456");
    expect(store.follow).toHaveBeenCalledWith(USER, [DOI], true, "ann@umn.edu");
    expect(res.headers["set-cookie"]).toMatch(/^aw_session=sess-token;/);
    expect(res.json.html).toContain("You’re in.");
    expect(res.json.html).toContain("Monday, Nov 2");
    expect(res.json.html).toContain("What are you working on now? Your weekly ideas will start there.");
  });

  it("a wrong or expired code shows an inline error with Resend", async () => {
    for (const code of ["INVALID_OTP", "OTP_EXPIRED", "TOO_MANY_ATTEMPTS"]) {
      const store = fakeStore();
      const auth = fakeAuth({ signIn: vi.fn().mockResolvedValue({ ok: false, status: 400, data: { code } }) });
      const res = fakeRes();
      await verifyHandler({ store: () => store, auth: () => auth })(
        req({ body: { email: "ann@umn.edu", code: "000000", doi: [DOI] } }),
        res
      );
      expect(res.statusCode).toBe(400);
      expect(res.json.error).toBe("invalid_code");
      expect(res.json.html).toContain("That code didn’t work.");
      expect(res.json.html).toContain("Resend");
      expect(res.headers["set-cookie"]).toBeUndefined();
      expect(store.follow).not.toHaveBeenCalled();
    }
  });

  it("a short code never reaches Neon", async () => {
    const auth = fakeAuth();
    const res = fakeRes();
    await verifyHandler({ store: () => fakeStore(), auth: () => auth })(
      req({ body: { email: "ann@umn.edu", code: "12" } }),
      res
    );
    expect(res.json.error).toBe("invalid_code");
    expect(auth.signIn).not.toHaveBeenCalled();
  });

  it("sign-in mode goes to the account page", async () => {
    const res = fakeRes();
    await verifyHandler({ store: () => fakeStore(), auth: () => fakeAuth() })(
      req({ json: false, body: { email: "ann@umn.edu", code: "123456", mode: "signin" } }),
      res
    );
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe("/account");
    expect(res.headers["set-cookie"]).toMatch(/^aw_session=sess-token;/);
  });
});

describe("POST /api/profile (What are you working on now?)", () => {
  it("saves the answer for the signed-in reader", async () => {
    const store = fakeStore();
    const res = fakeRes();
    await profileHandler({ store: () => store, now: () => new Date("2026-10-23T15:00:00Z") })(
      req({ cookie: "aw_session=sess-token", body: { working_on: "  Plain-language risk maps.  " } }),
      res
    );
    expect(store.sessionUser).toHaveBeenCalledWith("sess-token");
    expect(store.saveWorkingOn).toHaveBeenCalledWith(USER, "Plain-language risk maps.");
    expect(res.json.html).toContain("Thanks. Your briefing on Monday, Nov 2 will start from this.");
  });

  it("skip is one tap and saves nothing", async () => {
    const store = fakeStore();
    const res = fakeRes();
    await profileHandler({ store: () => store })(req({ cookie: "aw_session=s", body: { skip: "1" } }), res);
    expect(store.saveWorkingOn).not.toHaveBeenCalled();
    expect(res.json.html).toContain("your account page");
  });

  it("needs a session", async () => {
    const store = fakeStore({ sessionUser: vi.fn().mockResolvedValue(null) });
    const res = fakeRes();
    await profileHandler({ store: () => store })(req({ body: { working_on: "x" } }), res);
    expect(res.statusCode).toBe(401);
    expect(store.saveWorkingOn).not.toHaveBeenCalled();
  });
});

describe("/account", () => {
  it("signed in: followed papers and the next briefing date", async () => {
    const res = fakeRes();
    await accountHandler({ store: () => fakeStore(), now: () => new Date("2026-10-23T15:00:00Z") })(
      req({ method: "GET", json: false, cookie: "aw_session=s" }),
      res
    );
    expect(res.body).toContain(papers[0].title.replace(/&/g, "&amp;").slice(0, 40));
    expect(res.body).toContain("You’re an author");
    expect(res.body).toContain("Next briefing: Monday, Nov 2, 8am Central");
    expect(res.body).toContain("Sign out");
  });

  it("signed out: the email-code sign-in form", async () => {
    const res = fakeRes();
    await accountHandler({ store: () => fakeStore({ sessionUser: vi.fn().mockResolvedValue(null) }) })(
      req({ method: "GET", json: false }),
      res
    );
    expect(res.body).toContain("Sign in");
    expect(res.body).toContain('name="mode" value="signin"');
    expect(res.body).not.toContain("I’m an author");
  });

  it("unsubscribed readers see that emails are off", async () => {
    const store = fakeStore({
      account: vi.fn().mockResolvedValue({ account: { unsubscribed_at: new Date() }, follows: [{ doi: DOI, is_author: false }] }),
    });
    const res = fakeRes();
    await accountHandler({ store: () => store })(req({ method: "GET", json: false, cookie: "aw_session=s" }), res);
    expect(res.body).toContain("Weekly emails are off.");
  });

  it("sign out ends the session and clears both cookies, the app's __session too", async () => {
    const store = fakeStore();
    const res = fakeRes();
    await accountHandler({ store: () => store })(req({ cookie: "aw_session=s; __session=app", body: { action: "signout" }, headers: { "sec-fetch-site": "same-origin" } }), res);
    expect(store.endSession).toHaveBeenCalledWith("s");
    const cookies = res.headers["set-cookie"];
    expect(cookies).toHaveLength(2);
    expect(cookies[0]).toMatch(/^aw_session=; .*Max-Age=0$/);
    expect(cookies[1]).toBe("__session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
    expect(res.statusCode).toBe(303);
    // On to the app, which signs out of its own Firebase sign-in too.
    expect(res.headers.location).toBe("/sign-in?signout=1");
  });

  it("sign out clears both cookies even when the Neon session can't be ended", async () => {
    const store = fakeStore({ endSession: vi.fn().mockRejectedValue(new Error("db down")) });
    const res = fakeRes();
    await accountHandler({ store: () => store })(req({ cookie: "aw_session=s", body: { action: "signout" }, headers: { "sec-fetch-site": "same-origin" } }), res);
    expect(res.statusCode).toBe(303);
    expect(res.headers["set-cookie"].map((c) => c.split("=")[0])).toEqual(["aw_session", "__session"]);
  });
});

describe("/unsubscribe", () => {
  it("GET only shows a button, so link scanners can't unsubscribe", async () => {
    const store = fakeStore();
    const res = fakeRes();
    await unsubscribeHandler({ store: () => store })(req({ method: "GET", query: { t: TOKEN } }), res);
    expect(res.body).toContain("Stop weekly briefings?");
    expect(store.unsubscribe).not.toHaveBeenCalled();
  });

  it("POST stops weekly emails without signing in (button or RFC 8058 one-click)", async () => {
    const store = fakeStore();
    const res = fakeRes();
    await unsubscribeHandler({ store: () => store })(
      req({ query: { t: TOKEN }, body: "List-Unsubscribe=One-Click" }),
      res
    );
    expect(store.unsubscribe).toHaveBeenCalledWith(TOKEN);
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("You’re unsubscribed.");
  });

  it("bad or unknown tokens get a way out", async () => {
    for (const [t, store] of [
      ["../x", fakeStore()],
      [TOKEN, fakeStore({ tokenExists: vi.fn().mockResolvedValue(false) })],
    ]) {
      const res = fakeRes();
      await unsubscribeHandler({ store: () => store })(req({ method: "GET", query: { t } }), res);
      expect(res.statusCode).toBe(404);
      expect(res.body).toContain("hello@afterword.fyi");
    }
  });
});

describe("Neon send.otp webhook → Resend", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "EdDSA" };
  const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ keys: [jwk] }) });

  function signed(payload, { key = privateKey, timestamp = Date.now() } = {}) {
    const raw = JSON.stringify(payload);
    const header = Buffer.from(JSON.stringify({ alg: "EdDSA", kid: "k1", b64: false })).toString("base64url");
    const body = Buffer.from(`${timestamp}.${Buffer.from(raw).toString("base64url")}`).toString("base64url");
    const sig = crypto.sign(null, Buffer.from(`${header}.${body}`), key).toString("base64url");
    return {
      raw,
      headers: { "x-neon-signature": `${header}..${sig}`, "x-neon-signature-kid": "k1", "x-neon-timestamp": String(timestamp) },
    };
  }

  const payload = {
    event_id: "evt_1",
    event_type: "send.otp",
    user: { email: "ann@umn.edu" },
    event_data: { otp_code: "123456", otp_type: "sign-in", expires_at: new Date(Date.now() + 300_000).toISOString() },
  };
  const verify = (raw, headers) => verifyNeonWebhook(raw, headers, { baseUrl: "https://auth.test", fetchImpl });

  it("verifies Neon's signature and sends the code from afterword.fyi", async () => {
    const deliver = vi.fn().mockResolvedValue({ id: "re_1" });
    const { raw, headers } = signed(payload);
    const res = fakeRes();
    await authEmailHandler({ verify, deliver })({ method: "POST", rawBody: raw, headers }, res);
    expect(res.statusCode).toBe(200);
    expect(deliver).toHaveBeenCalledWith(
      expect.objectContaining({ to: "ann@umn.edu", subject: "Your Afterword code: 123456", idempotencyKey: "evt_1" })
    );
  });

  it("rejects forged, stale and unsigned deliveries", async () => {
    const deliver = vi.fn();
    const forged = signed(payload, { key: crypto.generateKeyPairSync("ed25519").privateKey });
    const stale = signed(payload, { timestamp: Date.now() - 10 * 60_000 });
    for (const { raw, headers } of [forged, stale, { raw: JSON.stringify(payload), headers: {} }]) {
      const res = fakeRes();
      await authEmailHandler({ verify, deliver })({ method: "POST", rawBody: raw, headers }, res);
      expect(res.statusCode).toBe(401);
    }
    expect(deliver).not.toHaveBeenCalled();
  });

  it("a Resend failure is a 5xx, so Neon retries", async () => {
    const { raw, headers } = signed(payload);
    const res = fakeRes();
    await authEmailHandler({ verify, deliver: vi.fn().mockRejectedValue(new Error("down")) })(
      { method: "POST", rawBody: raw, headers },
      res
    );
    expect(res.statusCode).toBe(502);
  });

  it("the email is one sentence plus the ignore line", () => {
    const now = Date.parse("2026-10-23T15:00:00Z");
    const email = codeEmail({ code: "123456", expiresAt: "2026-10-23T15:05:00Z", now });
    expect(email.subject).toBe("Your Afterword code: 123456");
    expect(email.text).toContain("Your Afterword code is 123456. It works for 5 minutes.");
    expect(email.text).toContain("Didn't ask for this? Ignore it.");
    expect(email.html).toContain("border-top:3px solid #C4343F");
  });
});

describe("copy", () => {
  it("never says free", () => {
    const next = nextBriefing(new Date("2026-10-23T15:00:00Z"));
    const pages = [
      emailStep({ dois: [DOI] }),
      codeStep({ email: "ann@umn.edu", dois: [DOI] }),
      doneStep({ next }),
      savedStep({ next, saved: true }),
      renderPrivacyPage(),
      renderUnsubscribePage({ state: "confirm", token: TOKEN }),
      renderUnsubscribePage({ state: "done" }),
      codeEmail({ code: "123456", expiresAt: "2026-10-23T15:05:00Z" }).text,
      // Without ideas: paper titles are third-party text (see the site test).
      ...buildAuthorPages({ ...DATA, ideas: {} }).pages.map((p) => p.html),
    ];
    for (const html of pages) expect(html).not.toMatch(/\bfree\b/i);
  });

  it("author pages carry the follow form for every paper on the page", () => {
    const { pages } = buildAuthorPages();
    const page = pages[0].html;
    expect(page).toContain('action="/api/signup"');
    expect(page).toContain('<script src="/follow.js" defer></script>');
    expect(page).toContain('href="/privacy"');
    expect(page).not.toContain("Email me to get these weekly");
  });

  it("the privacy page says what each provenance label means", () => {
    const html = renderPrivacyPage();
    expect(html).toContain('<h2 id="how">How these lists are made</h2>');
    expect(html).toContain("“Checked by Golden Huang” means Golden read that exact text by hand");
    expect(html).toContain("“Not yet checked”");
    expect(html).toContain("“Title only”");
  });

  it("the privacy page says the model reads the followed papers and the answer", () => {
    const html = renderPrivacyPage();
    expect(html).toContain(
      "When they pick your weekly ideas, they also read the papers you follow and your answer to “What are you working on now?”. They never see your email address."
    );
    expect(html).not.toContain("never see your email address, the papers you follow");
    expect(html).not.toContain("receives no reader data");
    expect(html).toContain("with the time you saved it");
  });

  it("the sign-up box asks what the reader is working on now", () => {
    const entry = Object.keys(DATA.ideas)[0];
    const page = buildAuthorPages(DATA).pages.find((p) => p.slug === entry).html;
    expect(page).toContain(
      "This page is built from published papers. Sign up and tell us what you’re working on now, and from Nov 2 your three ideas each Monday at 8am Central will start there."
    );
  });

  it("the profile step asks first, skips for now, and dates the next ideas", () => {
    const next = { iso: "2026-11-02", label: "Monday, Nov 2" };
    const done = doneStep({ next });
    expect(done).toContain("What are you working on now? Your weekly ideas will start there.");
    expect(done).toContain(">Skip for now</button>");
    expect(savedStep({ next, saved: true })).toContain("Thanks. Your briefing on Monday, Nov 2 will start from this.");
    const later = { iso: "2026-11-09", label: "Monday, Nov 9" };
    expect(savedStep({ next: later, saved: true })).toContain("Monday, Nov 9 will start from this");
    expect(savedStep({ next, saved: false })).not.toContain("will start from this");
  });

  it("saving the answer records when it was saved", async () => {
    const calls = [];
    const sql = async (strings, ...values) => {
      calls.push({ text: strings.join("?").replace(/\s+/g, " ").trim(), values });
      return [];
    };
    await createStore(sql).saveWorkingOn(USER, "Risk maps.");
    expect(calls).toHaveLength(1);
    expect(calls[0].text).toContain("set working_on = ?, working_on_saved_at = now()");
    expect(calls[0].values).toEqual(["Risk maps.", USER]);
  });

  it("the privacy page says what a paper card sends, stores and records", () => {
    for (const html of [renderPrivacyPage(), renderPrivacyPage({ signupAnalytics: true, appSearch: true, connectorRerank: true })]) {
      expect(html).toContain('<h2 id="cards">Paper cards</h2>');
      expect(html).toContain("To write a card, the paper’s full text from arXiv and your saved notes are sent to Anthropic’s Claude. Claude never sees your email address.");
      expect(html).toContain("The part about the paper is stored once for each version of the paper and shared by everyone who gets a card for it. The line on your work is stored only with your own card.");
      expect(html).toContain("Each card has its own page at a long random link that can’t be guessed");
      expect(html).toContain("What you write there is stored with the card’s link and emailed to Afterword");
      expect(html).toContain("Card emails have their own stop link, separate from the weekly email’s unsubscribe link.");
      expect(html).toContain("Card pages are never recorded by session replay");
      expect(html).toContain("every page of afterword.fyi (except paper card pages) and the Afterword app loads PostHog");
      expect(html).toContain("and writes paper cards from a paper’s text and your saved notes, never your email address.</li>");
      expect(html.toLowerCase()).not.toMatch(/\bfree\b/);
    }
    expect(renderPrivacyPage({ signupAnalytics: true })).toContain("<li>paper cards: asking your assistant to vet a paper");
    expect(renderPrivacyPage()).not.toContain("<li>paper cards:");
  });

  it("the privacy page names Neon and Resend and explains deletion", () => {
    const html = renderPrivacyPage();
    for (const s of ["Neon", "Resend", "Delete your account", "working on now", "unsubscribe token"]) {
      expect(html).toContain(s);
    }
  });

  it("the privacy page says Neon sends codes, OpenAlex gets search words and clicks use our own links", () => {
    const html = renderPrivacyPage();
    expect(html).toContain("<strong>Neon</strong> hosts the database, runs sign-in (accounts, sessions and codes) and sends the sign-in codes.");
    expect(html).toContain("<strong>Resend</strong> sends the weekly emails, app briefings and card emails, and the “Something on this card is wrong” reports to Afterword.");
    expect(html).toContain("<strong>OpenAlex</strong> receives the search words described above, never your email address.");
    expect(html).toContain("up to ten words taken from your answer (never the whole answer) are sent to OpenAlex as a search. OpenAlex is a public index of research papers.");
    expect(html).toContain("Each link in a weekly email goes through afterword.fyi first. We count the open with a random code made for that email, the link’s place in it, the paper it led to and the time, with no IP address, user agent or cookie. We can match the code to your account, so we know which ideas you open. Email opens are not tracked.");
    expect(html).not.toContain("Resend</strong> sends sign-in codes");
    expect(html).not.toContain("handles click tracking");
  });
});

// Runs against the real database when DATABASE_URL is set (vercel env run).
describe.skipIf(!process.env.DATABASE_URL)("send limits in Postgres (eng A2)", () => {
  const store = createStore(neon(process.env.DATABASE_URL ?? "postgres://x"));
  const tag = crypto.randomUUID();

  it(`allows ${LIMITS.perAddress} code emails per address per day, then limits`, async () => {
    const email = `limit-${tag}@example.test`;
    for (let i = 0; i < LIMITS.perAddress; i++) {
      const { id, limited } = await store.logCodeRequest({ email, ip: `ip-a-${tag}-${i}` });
      expect(limited).toBe(false);
      await store.markSent(id);
    }
    expect((await store.logCodeRequest({ email, ip: `ip-a-${tag}-x` })).limited).toBe(true);
  });

  it(`allows ${LIMITS.perIp} code requests per IP per hour, then limits`, async () => {
    const ip = `ip-b-${tag}`;
    for (let i = 0; i < LIMITS.perIp; i++) {
      expect((await store.logCodeRequest({ email: `ip-${i}-${tag}@example.test`, ip })).limited).toBe(false);
    }
    expect((await store.logCodeRequest({ email: `ip-x-${tag}@example.test`, ip })).limited).toBe(true);
  });
});
