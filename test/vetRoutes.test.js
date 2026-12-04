import { describe, it, expect, vi } from "vitest";
import { CARD_SENDER, createHandler } from "../api/account.js";
import { createVetStore } from "../src/vetStore.js";
import { fakeFirestore } from "./support/fakeFirestore.js";

// The card routes on api/account.js (/card/<token>[/wrong|/open|/stop],
// vercel.json rewrites to ?card=<token>&act=…) against the real vet store on
// the in-memory Firestore.

const ANN = "uidAnn000000000000000000001";
const SAME = { "sec-fetch-site": "same-origin" };
const CROSS = { "sec-fetch-site": "cross-site" };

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
  };
}

const req = ({ method = "GET", token, act, body = {}, headers = {}, cookie = "" }) => ({
  method,
  body,
  query: { card: token, ...(act ? { act } : {}) },
  headers: { cookie, ...headers },
});

async function setup({ notify = vi.fn().mockResolvedValue({ id: "email1" }), session = null } = {}) {
  const firestore = fakeFirestore();
  const store = createVetStore({ firestore, now: () => new Date("2026-12-03T12:00:00Z") });
  await store.savePaper({
    arxivId: "2410.05229",
    version: 2,
    title: "Sampling under drift",
    claim: "Drift-aware sampling halves the error.",
    experiment: "Table 2.",
    quotes: [{ text: "halves the error", section: "Results" }],
    notFound: [],
    readingPath: null,
    truncated: false,
  });
  const card = await store.saveCard({ uid: ANN, arxivId: "2410.05229", version: 2, relevance: "Fits your drift problem.", source: "weekly_email" });
  const analytics = vi.fn();
  const firebaseSession = { user: vi.fn().mockResolvedValue(session) };
  const handler = createHandler({
    vet: () => store,
    notify,
    analytics,
    firebaseSession: () => firebaseSession,
    store: () => {
      throw new Error("the Neon store isn't used by card routes");
    },
    env: { VET_REPORT_TO: "golden@example.test" },
  });
  const run = async (r) => {
    const res = fakeRes();
    await handler(req(r), res);
    return res;
  };
  return { firestore, store, card, token: card.token, analytics, notify, firebaseSession, run };
}

const events = (analytics) => analytics.mock.calls.map(([e]) => e);

describe("GET /card/<token>", () => {
  it("shows the card with its relevance line, noindex and no-referrer", async () => {
    const { token, run, analytics } = await setup();
    const res = await run({ token });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Drift-aware sampling halves the error.");
    expect(res.body).toContain("Fits your drift problem.");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["x-robots-tag"]).toBe("noindex");
    expect(res.headers["cache-control"]).toBe("no-store");
    // Loading the page counts nothing: only the page's own script does.
    expect(analytics).not.toHaveBeenCalled();
  });

  it("checks no session: the token alone shows the relevance line", async () => {
    const { token, run, firebaseSession } = await setup({ session: { user_id: ANN } });
    const res = await run({ token, cookie: "__session=abc" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Fits your drift problem.");
    expect(firebaseSession.user).not.toHaveBeenCalled();
  });

  it("gives an unknown token, a malformed one and a removed card the same 404 page", async () => {
    const { token, store, run } = await setup();
    const unknown = await run({ token: "z".repeat(32) });
    const malformed = await run({ token: "../../etc" });
    await store.removeCard(ANN, "2410.05229", 2);
    const removed = await run({ token });
    for (const res of [unknown, malformed, removed]) expect(res.statusCode).toBe(404);
    expect(removed.body).toBe(unknown.body);
    expect(malformed.body).toBe(unknown.body);
    expect(removed.body).toContain("There’s no card at this address.");
  });
});

describe("POST /card/<token>/wrong", () => {
  const post = (token, text, headers = SAME) => ({ method: "POST", token, act: "wrong", body: { text }, headers });

  it("refuses an empty report with the form shown again", async () => {
    const { token, run, firestore, notify } = await setup();
    const res = await run(post(token, "   "));
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain("Say what’s wrong before sending.");
    expect(res.body).toContain('aria-invalid="true"');
    expect(firestore.rows("vetReports").size).toBe(0);
    expect(notify).not.toHaveBeenCalled();
  });

  it("counts a CRLF line break as one character", async () => {
    const { token, run, firestore } = await setup();
    // 1000 lines of one character: 1999 characters with LF, 2998 with CRLF.
    const text = Array.from({ length: 1000 }, () => "x").join("\r\n");
    const res = await run(post(token, text));
    expect(res.statusCode).toBe(200);
    const [report] = [...firestore.rows("vetReports").values()];
    expect(report.text).toBe(Array.from({ length: 1000 }, () => "x").join("\n"));
  });

  it("refuses a report over 2000 characters, keeping the text", async () => {
    const { token, run, firestore } = await setup();
    const res = await run(post(token, "x".repeat(2001)));
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain("Keep it to 2000 characters");
    expect(res.body).toContain("x".repeat(2001));
    expect(firestore.rows("vetReports").size).toBe(0);
  });

  it("stores the report, pauses card emails, sends the notice and thanks the reader", async () => {
    const { token, run, firestore, store, notify, analytics } = await setup();
    const res = await run(post(token, "The claim is about Table 3, not Table 2."));
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("Your report reached us.");
    expect([...firestore.rows("vetReports").values()]).toEqual([expect.objectContaining({ token, text: "The claim is about Table 3, not Table 2." })]);
    expect(await store.emailsPaused()).toMatchObject({ reason: "wrong_report" });
    expect(notify).toHaveBeenCalledTimes(1);
    const notice = notify.mock.calls[0][0];
    expect(notice.to).toBe("golden@example.test");
    expect(notice.text).toContain("2410.05229v2");
    expect(notice.text).toContain(token);
    expect(notice.text).toContain("The claim is about Table 3, not Table 2.");
    expect(events(analytics)).toEqual([{ distinctId: ANN, event: "vet_card_wrong_reported", properties: { source: "weekly_email" } }]);
    expect(JSON.stringify(events(analytics))).not.toContain("Table 3");
  });

  it("sends the notice from cards@ to hello@ by default", async () => {
    expect(CARD_SENDER).toBe("Afterword cards <cards@afterword.fyi>");
    const firestore = fakeFirestore();
    const store = createVetStore({ firestore });
    await store.savePaper({ arxivId: "2410.05229", version: 2, title: "T", claim: "C", experiment: "E", quotes: [], notFound: [], readingPath: null });
    const card = await store.saveCard({ uid: ANN, arxivId: "2410.05229", version: 2, source: "seeded" });
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ id: "e" }) });
    const original = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
      const handler = createHandler({ vet: () => store, analytics: vi.fn(), env: { RESEND_API_KEY: "re_test", EMAIL_FROM: "Afterword <codes@afterword.fyi>" } });
      const res = fakeRes();
      await handler(req({ method: "POST", token: card.token, act: "wrong", body: { text: "wrong" }, headers: SAME }), res);
      expect(res.statusCode).toBe(200);
    } finally {
      globalThis.fetch = original;
    }
    const sent = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(sent.from).toBe(CARD_SENDER);
    expect(sent.to).toEqual(["hello@afterword.fyi"]);
  });

  it("keeps the report when the notice fails, and logs it", async () => {
    const notify = vi.fn().mockRejectedValue(new Error("Resend 500"));
    const { token, run, firestore, store } = await setup({ notify });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await run(post(token, "Quote two isn't in the paper."));
    expect(res.statusCode).toBe(200);
    expect(firestore.rows("vetReports").size).toBe(1);
    expect(await store.emailsPaused()).not.toBeNull();
    expect(logged.mock.calls.flat().join(" ")).toMatch(/stored, notice failed: Resend 500/);
    logged.mockRestore();
  });

  it("takes at most five reports per link", async () => {
    const { token, run, firestore, notify } = await setup();
    for (let i = 0; i < 5; i++) expect((await run(post(token, `report ${i}`))).statusCode).toBe(200);
    const sixth = await run(post(token, "report 6"));
    expect(sixth.statusCode).toBe(429);
    expect(firestore.rows("vetReports").size).toBe(5);
    expect(notify).toHaveBeenCalledTimes(5);
  });

  it("refuses a cross-site post, and one that doesn't say where it came from", async () => {
    const { token, run, firestore, notify } = await setup();
    expect((await run(post(token, "spam", CROSS))).statusCode).toBe(403);
    expect((await run(post(token, "spam", {}))).statusCode).toBe(403);
    expect(firestore.rows("vetReports").size).toBe(0);
    expect(notify).not.toHaveBeenCalled();
  });

  it("gives a removed card's link the 404 page", async () => {
    const { token, run, store } = await setup();
    await store.removeCard(ANN, "2410.05229", 2);
    expect((await run(post(token, "wrong"))).statusCode).toBe(404);
  });
});

describe("POST /card/<token>/open", () => {
  it("counts a same-site open of a live card, with the card's source only", async () => {
    const { token, run, analytics } = await setup();
    const res = await run({ method: "POST", token, act: "open", headers: SAME });
    expect(res.statusCode).toBe(204);
    expect(events(analytics)).toEqual([{ distinctId: ANN, event: "vet_card_opened", properties: { source: "weekly_email" } }]);
  });

  it("answers 204 and counts nothing for an unknown, malformed or removed token, or a cross-site post", async () => {
    const { token, run, analytics, store } = await setup();
    for (const r of [
      { method: "POST", token: "q".repeat(32), act: "open", headers: SAME },
      { method: "POST", token: "<script>", act: "open", headers: SAME },
      { method: "POST", token, act: "open", headers: CROSS },
    ]) {
      expect((await run(r)).statusCode).toBe(204);
    }
    await store.removeCard(ANN, "2410.05229", 2);
    expect((await run({ method: "POST", token, act: "open", headers: SAME })).statusCode).toBe(204);
    expect(analytics).not.toHaveBeenCalled();
  });

  it("counts nothing for a GET (a link scanner)", async () => {
    const { token, run, analytics } = await setup();
    expect((await run({ method: "GET", token, act: "open" })).statusCode).toBe(405);
    expect(analytics).not.toHaveBeenCalled();
  });
});

describe("/card/<token>/stop", () => {
  it("asks on GET and changes nothing", async () => {
    const { token, run, store } = await setup();
    const res = await run({ token, act: "stop" });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain(`action="/card/${token}/stop"`);
    expect(await store.isOptedOut(ANN)).toBe(false);
  });

  it("opts the card's reader out on POST", async () => {
    const { token, run, store, analytics } = await setup();
    const res = await run({ method: "POST", token, act: "stop", headers: SAME });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("No more card emails.");
    expect(await store.isOptedOut(ANN)).toBe(true);
    expect(events(analytics)).toEqual([{ distinctId: ANN, event: "vet_card_email_stopped", properties: { source: "weekly_email" } }]);
  });

  it("refuses a cross-site stop", async () => {
    const { token, run, store } = await setup();
    expect((await run({ method: "POST", token, act: "stop", headers: CROSS })).statusCode).toBe(403);
    expect(await store.isOptedOut(ANN)).toBe(false);
  });

  it("gives an unknown token the 404 page", async () => {
    const { run } = await setup();
    expect((await run({ token: "n".repeat(32), act: "stop" })).statusCode).toBe(404);
  });

  it("still works for a removed card, whose page stays the 404 page", async () => {
    const { token, run, store, analytics } = await setup();
    await store.removeCard(ANN, "2410.05229", 2);
    const ask = await run({ token, act: "stop" });
    expect(ask.statusCode).toBe(200);
    expect(ask.body).toContain(`action="/card/${token}/stop"`);
    const res = await run({ method: "POST", token, act: "stop", headers: SAME });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("No more card emails.");
    expect(await store.isOptedOut(ANN)).toBe(true);
    expect(events(analytics)).toEqual([{ distinctId: ANN, event: "vet_card_email_stopped", properties: { source: "weekly_email" } }]);
    const page = await run({ token });
    expect(page.statusCode).toBe(404);
    expect(page.body).toContain("There’s no card at this address.");
    // Only stop: a report on a removed card is still refused.
    expect((await run({ method: "POST", token, act: "wrong", body: { text: "x" }, headers: SAME })).statusCode).toBe(404);
  });
});
