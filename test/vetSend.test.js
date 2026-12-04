import { describe, it, expect, vi } from "vitest";
import { CARDS, EMAIL, PAPERS, createVetStore } from "../src/vetStore.js";
import { missingEnv, parseArgs, runVetSend } from "../scripts/vet-send.js";
import { fakeFirestore } from "./support/fakeFirestore.js";

// scripts/vet-send.js's run (runVetSend) with Firestore faked in memory and
// the model, Resend and PostHog mocked (docs/designs/vet-card.md, wave 1 item 5).

const ANN = "uidAnn";
const BO = "uidBo";
const CY = "uidCy";
const NOW = new Date("2026-12-07T14:00:00Z");
const DAY = "2026-12-07";

const vetted = (id, over = {}) => ({
  arxivId: id,
  version: 1,
  title: `Paper ${id}`,
  claim: "It works.",
  experiment: "Table 2.",
  quotes: [{ text: "we find that it works", section: "Results" }, { text: "and again", section: "Method" }],
  notFound: [],
  readingPath: null,
  truncated: false,
  model: "claude-sonnet-5-5",
  usage: { inputTokens: 10, outputTokens: 5 },
  seconds: 3,
  checks: { quotesProposed: 2, quotesKept: 2, readingPathKept: false },
  ...over,
});

const briefing = (userId, urls, over = {}) => ({
  id: `b-${userId}`,
  userId,
  status: "ready",
  builtAt: new Date("2026-12-07T08:00:00Z"),
  sections: [{ entries: urls.map((url, i) => ({ kind: "paper", title: `t${i}`, url, rank: i + 1 })) }],
  ...over,
});

function setup({ briefings = [], vet, emails = { [ANN]: "ann@example.com", [BO]: "bo@example.com", [CY]: "cy@example.com" } } = {}) {
  const firestore = fakeFirestore();
  const store = createVetStore({ firestore, now: () => NOW });
  const lines = [];
  const deps = {
    store,
    briefings: vi.fn(async () => briefings),
    readerFor: vi.fn(async (who) => {
      const uid = who.includes("@") ? Object.keys(emails).find((u) => emails[u] === who) : who;
      return uid && emails[uid] ? { uid, email: emails[uid] } : null;
    }),
    emailFor: vi.fn(async (uid) => emails[uid] ?? null),
    notesFor: vi.fn(async () => [{ kind: "problem", summary: "my note" }]),
    vet: vi.fn(vet ?? (async ({ id }) => ({ ok: true, paper: vetted(id) }))),
    relevance: vi.fn(async () => ({ ok: true, line: "It tests your idea." })),
    send: vi.fn(async () => ({ id: "em_1" })),
    track: vi.fn(async () => {}),
    now: () => NOW,
    log: (line) => lines.push(line),
  };
  return { firestore, store, deps, lines };
}

const events = (deps, name) => deps.track.mock.calls.map(([e]) => e).filter((e) => e.event === name);
const weekly = (extra = {}) => ({ mode: "weekly", dryRun: false, ignorePause: false, ...extra });

describe("vet-send --weekly", () => {
  it("vets, stores, sends and marks one card per reader, and prints one line each", async () => {
    const { deps, store, lines, firestore } = setup({ briefings: [briefing(ANN, ["https://doi.org/10.1/x", "https://arxiv.org/abs/2410.05229"])] });
    const { code, results } = await runVetSend(weekly(), deps);
    expect(code).toBe(0);
    expect(results).toEqual([{ uid: ANN, paper: expect.objectContaining({ arxivId: "2410.05229", version: 1 }), result: "sent" }]);
    expect(lines).toEqual([`${ANN}  2410.05229v1  sent`, "1 recipient: 1 sent"]);

    const [message] = deps.send.mock.calls[0];
    const card = await store.getCard(ANN, "2410.05229", 1);
    expect(card).toMatchObject({ source: "weekly_email", origin: "direct", relevance: "It tests your idea." });
    expect(message).toMatchObject({ to: "ann@example.com", idempotencyKey: `vet-card/${ANN}/${DAY}`, stopUrl: `https://afterword.fyi/card/${card.token}/stop` });
    expect(message.html).toContain(`https://afterword.fyi/card/${card.token}`);
    expect(await store.emailedOn(ANN, DAY)).toBe("2410.05229");
    expect(firestore.rows(PAPERS).size).toBe(1);
    expect(deps.notesFor).toHaveBeenCalledWith(ANN);
  });

  it("never prints or tracks the reader's address, paper text or notes", async () => {
    const { deps, lines } = setup({ briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"])] });
    await runVetSend(weekly(), deps);
    const out = `${lines.join("\n")}\n${JSON.stringify(deps.track.mock.calls)}`;
    expect(out).not.toMatch(/ann@example\.com|we find that it works|It works\.|my note|It tests your idea/);
  });

  it("sends the events with the expected names and properties", async () => {
    const { deps } = setup({ briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"])] });
    await runVetSend(weekly(), deps);
    expect(events(deps, "vet_card_built")).toEqual([{ distinctId: ANN, event: "vet_card_built", properties: { source: "weekly_email", shown: true } }]);
    expect(events(deps, "vet_card_emailed")).toEqual([{ distinctId: ANN, event: "vet_card_emailed", properties: { source: "weekly_email" } }]);
  });

  it("skips and prints an opted-out reader", async () => {
    const { deps, store, lines } = setup({ briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"])] });
    await store.optOut(ANN);
    const { code } = await runVetSend(weekly(), deps);
    expect(code).toBe(0);
    expect(lines[0]).toBe(`${ANN}  -  skipped: opted out`);
    expect(deps.vet).not.toHaveBeenCalled();
    expect(deps.send).not.toHaveBeenCalled();
  });

  it("sends nothing on a second run the same day", async () => {
    const { deps, lines } = setup({ briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"])] });
    await runVetSend(weekly(), deps);
    lines.length = 0;
    deps.send.mockClear();
    deps.vet.mockClear();
    const { code } = await runVetSend(weekly(), deps);
    expect(code).toBe(0);
    expect(deps.send).not.toHaveBeenCalled();
    expect(deps.vet).not.toHaveBeenCalled();
    expect(lines).toEqual([`${ANN}  2410.05229  skipped: already emailed today`, "1 recipient: 1 skipped"]);
  });

  it("skips a reader whose briefing holds no arXiv paper", async () => {
    const { deps, lines } = setup({ briefings: [briefing(BO, ["https://doi.org/10.1/x"])] });
    await runVetSend(weekly(), deps);
    expect(lines[0]).toBe(`${BO}  -  skipped: no arXiv paper`);
    expect(deps.vet).not.toHaveBeenCalled();
  });

  it("falls through to the next paper on no_html, and records the failed vet", async () => {
    const vet = async ({ id }) => (id === "2410.05229" ? { ok: false, reason: "no_html" } : { ok: true, paper: vetted(id) });
    const { deps, lines, store } = setup({ vet, briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229", "https://citations.gxl.ai/papers/arx_2501.00001"])] });
    await runVetSend(weekly(), deps);
    expect(deps.vet.mock.calls.map(([p]) => p.id)).toEqual(["2410.05229", "2501.00001"]);
    expect(lines[0]).toBe(`${ANN}  2501.00001v1  sent`);
    expect(await store.emailedOn(ANN, DAY)).toBe("2501.00001");
    expect(events(deps, "vet_card_built").map((e) => e.properties)).toEqual([
      { source: "weekly_email", shown: false, reason: "no_html" },
      { source: "weekly_email", shown: true },
    ]);
  });

  it("skips the reader when every arXiv paper falls through", async () => {
    const { deps, lines } = setup({ vet: async () => ({ ok: false, reason: "withdrawn" }), briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"])] });
    await runVetSend(weekly(), deps);
    expect(lines[0]).toBe(`${ANN}  -  skipped: no arXiv paper got a card (2410.05229 withdrawn)`);
    expect(deps.send).not.toHaveBeenCalled();
  });

  it("skips and prints a reader when arXiv stays rate limited", async () => {
    const { deps, lines } = setup({ vet: async () => ({ ok: false, reason: "fetch_failed" }), briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229", "https://arxiv.org/abs/2501.00001"])] });
    await runVetSend(weekly(), deps);
    expect(deps.vet).toHaveBeenCalledTimes(1);
    expect(lines[0]).toBe(`${ANN}  2410.05229  skipped: arXiv unavailable for 2410.05229 (fetch_failed)`);
  });

  it("reuses a stored paper without a model call", async () => {
    const { deps, store } = setup({ briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"]), briefing(BO, ["https://arxiv.org/abs/2410.05229"])] });
    const { checks, ...paper } = vetted("2410.05229");
    await store.savePaper(paper);
    await runVetSend(weekly(), deps);
    expect(deps.vet).not.toHaveBeenCalled();
    expect(deps.send).toHaveBeenCalledTimes(2);
  });

  it("vets one reader after another, never in parallel", async () => {
    let running = 0;
    let most = 0;
    const vet = async ({ id }) => {
      running++;
      most = Math.max(most, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return { ok: true, paper: vetted(id) };
    };
    const { deps } = setup({ vet, briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"]), briefing(BO, ["https://arxiv.org/abs/2501.00001"])] });
    await runVetSend(weekly(), deps);
    expect(most).toBe(1);
    expect(deps.vet).toHaveBeenCalledTimes(2);
  });

  it("leaves a failed send pending, and a rerun resends the same email under the same key", async () => {
    const { deps, store, lines } = setup({ briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"])] });
    deps.send.mockRejectedValueOnce(new Error("Resend 500: boom"));
    const first = await runVetSend(weekly(), deps);
    expect(first.code).toBe(1);
    expect(lines[0]).toBe(`${ANN}  2410.05229v1  failed: send: Resend 500: boom (rerun to retry)`);
    expect(await store.emailedOn(ANN, DAY)).toBe("pending:2410.05229v1");
    expect(events(deps, "vet_card_emailed")).toEqual([]);

    lines.length = 0;
    const second = await runVetSend(weekly(), deps);
    expect(second.code).toBe(0);
    expect(lines[0]).toMatch(/ {2}sent$/);
    expect(deps.vet).toHaveBeenCalledTimes(1);
    const [a, b] = deps.send.mock.calls.map(([m]) => m);
    expect(b).toEqual(a);
    expect(await store.emailedOn(ANN, DAY)).toBe("2410.05229");
    expect(events(deps, "vet_card_emailed")).toHaveLength(1);
  });

  it("marks the send pending before Resend is called", async () => {
    const { deps, store } = setup({ briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"])] });
    let seen;
    deps.send.mockImplementation(async () => {
      seen = await store.emailedOn(ANN, DAY);
      return { id: "em_1" };
    });
    await runVetSend(weekly(), deps);
    expect(seen).toBe("pending:2410.05229v1");
  });

  it("refuses to run while card emails are paused, unless --ignore-pause", async () => {
    const { deps, store, lines } = setup({ briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"])] });
    await store.pauseEmails("wrong report on 2410.05229");
    const refused = await runVetSend(weekly(), deps);
    expect(refused.code).toBe(1);
    expect(lines[0]).toMatch(/^Card emails are paused since .*: wrong report on 2410\.05229$/);
    expect(deps.briefings).not.toHaveBeenCalled();
    expect(deps.send).not.toHaveBeenCalled();

    const forced = await runVetSend(weekly({ ignorePause: true }), deps);
    expect(forced.code).toBe(0);
    expect(deps.send).toHaveBeenCalledTimes(1);
  });

  it("reads only the week's briefings, and the newest ready one per reader", async () => {
    const { deps } = setup({
      briefings: [
        briefing(ANN, ["https://arxiv.org/abs/2410.05229"], { builtAt: new Date("2026-11-20T08:00:00Z") }),
        briefing(BO, ["https://arxiv.org/abs/2501.00001"], { status: "building" }),
      ],
    });
    const { results } = await runVetSend(weekly(), deps);
    expect(deps.briefings).toHaveBeenCalledWith(new Date("2026-11-30T14:00:00Z"));
    expect(results).toEqual([]);
  });

  it("skips a reader with no address before any model call", async () => {
    const { deps, lines } = setup({ emails: {}, briefings: [briefing(CY, ["https://arxiv.org/abs/2410.05229"])] });
    await runVetSend(weekly(), deps);
    expect(lines[0]).toBe(`${CY}  -  skipped: no email address`);
    expect(deps.vet).not.toHaveBeenCalled();
  });

  it("prints each reader's result and a totals line", async () => {
    const { deps, store, lines } = setup({
      briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"]), briefing(BO, ["https://doi.org/10.1/x"]), briefing(CY, ["https://arxiv.org/abs/2501.00001"])],
    });
    await store.optOut(CY);
    deps.send.mockRejectedValueOnce(new Error("Resend 422: bad"));
    await runVetSend(weekly(), deps);
    expect(lines).toEqual([
      `${ANN}  2410.05229v1  failed: send: Resend 422: bad (rerun to retry)`,
      `${BO}  -  skipped: no arXiv paper`,
      `${CY}  -  skipped: opted out`,
      "3 recipients: 2 skipped, 1 failed",
    ]);
  });

  it("dry run: makes no model call, no write and no send, and says who would get which paper", async () => {
    const { deps, store, firestore, lines } = setup({ briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229"]), briefing(BO, ["https://arxiv.org/abs/2501.00001"])] });
    const { checks, ...paper } = vetted("2501.00001");
    await store.savePaper(paper);
    const before = firestore.rows(PAPERS).size;
    const { code } = await runVetSend(weekly({ dryRun: true }), deps);
    expect(code).toBe(0);
    expect(deps.vet).not.toHaveBeenCalled();
    expect(deps.relevance).not.toHaveBeenCalled();
    expect(deps.send).not.toHaveBeenCalled();
    expect(deps.track).not.toHaveBeenCalled();
    expect(firestore.rows(PAPERS).size).toBe(before);
    expect(firestore.rows(CARDS).size).toBe(0);
    expect(firestore.rows(EMAIL).size).toBe(0);
    expect(lines).toEqual([
      `${ANN}  2410.05229  dry run: would vet, then send`,
      `${BO}  2501.00001  dry run: would send the stored card`,
      "2 recipients: 2 dry run",
    ]);
  });
});

describe("vet-send --seed", () => {
  const seed = (who, paper, extra = {}) => ({ mode: "seed", who, paper, dryRun: false, ignorePause: false, ...extra });

  it("sends one seeded card to one person found by email", async () => {
    const { deps, store, lines } = setup();
    const { code } = await runVetSend(seed("bo@example.com", "https://arxiv.org/abs/2410.05229v1"), deps);
    expect(code).toBe(0);
    expect(lines[0]).toBe(`${BO}  2410.05229v1  sent`);
    expect(await store.getCard(BO, "2410.05229", 1)).toMatchObject({ source: "seeded", origin: "direct" });
    expect(deps.send.mock.calls[0][0].to).toBe("bo@example.com");
    expect(events(deps, "vet_card_emailed")[0].properties).toEqual({ source: "seeded" });
    expect(events(deps, "vet_card_built")[0].properties).toEqual({ source: "seeded", shown: true });
  });

  it("refuses a link that isn't arXiv, and a person it can't find", async () => {
    const { deps, lines } = setup();
    expect((await runVetSend(seed(BO, "https://doi.org/10.1/x"), deps)).code).toBe(2);
    expect((await runVetSend(seed("nobody@example.com", "2410.05229"), deps)).code).toBe(1);
    expect(lines.join("\n")).not.toContain("nobody@example.com");
    expect(deps.send).not.toHaveBeenCalled();
  });

  it("reports a vet that fails without sending", async () => {
    const { deps, lines } = setup({ vet: async () => ({ ok: false, reason: "model_overloaded" }) });
    const { code } = await runVetSend(seed(BO, "2410.05229"), deps);
    expect(code).toBe(1);
    expect(lines[0]).toBe(`${BO}  2410.05229  failed: model_overloaded`);
    expect(deps.send).not.toHaveBeenCalled();
  });

  it.each(["model_error", "model_timeout", "no_key", "bad_output"])("%s stops this reader without falling through to the next paper", async (reason) => {
    const { deps, lines } = setup({ vet: async () => ({ ok: false, reason }), briefings: [briefing(ANN, ["https://arxiv.org/abs/2410.05229", "https://arxiv.org/abs/2501.00001"])] });
    const { code } = await runVetSend(weekly(), deps);
    expect(code).toBe(1);
    expect(lines[0]).toBe(`${ANN}  2410.05229  failed: ${reason}`);
    expect(deps.vet).toHaveBeenCalledTimes(1);
    expect(deps.send).not.toHaveBeenCalled();
  });

  it("dry run sends and writes nothing", async () => {
    const { deps, firestore, lines } = setup();
    await runVetSend(seed(BO, "2410.05229", { dryRun: true }), deps);
    expect(deps.vet).not.toHaveBeenCalled();
    expect(deps.send).not.toHaveBeenCalled();
    expect(firestore.rows(CARDS).size).toBe(0);
    expect(lines[0]).toBe(`${BO}  2410.05229  dry run: would vet, then send`);
  });
});

describe("vet-send --whatsapp", () => {
  it("stores a whatsapp card and prints its text and link, with no email", async () => {
    const { deps, store, lines } = setup();
    const { code } = await runVetSend({ mode: "whatsapp", who: ANN, paper: "2410.05229", dryRun: false, ignorePause: false }, deps);
    expect(code).toBe(0);
    const card = await store.getCard(ANN, "2410.05229", 1);
    expect(card).toMatchObject({ source: "whatsapp", origin: "direct" });
    expect(deps.send).not.toHaveBeenCalled();
    expect(await store.emailedOn(ANN, DAY)).toBeNull();
    const out = lines.join("\n");
    expect(out).toContain("Claim: It works.");
    expect(out).toContain(`Card link: https://afterword.fyi/card/${card.token}`);
    expect(out).toContain(`${ANN}  2410.05229v1  built`);
    expect(events(deps, "vet_card_built")[0].properties).toEqual({ source: "whatsapp", shown: true });
    expect(events(deps, "vet_card_emailed")).toEqual([]);
  });
});

describe("vet-send arguments", () => {
  it("parses the three modes and the flags", () => {
    expect(parseArgs(["--weekly", "--dry-run"])).toEqual({ mode: "weekly", dryRun: true, ignorePause: false });
    expect(parseArgs(["--seed", "a@b.c", "2410.05229"])).toMatchObject({ mode: "seed", who: "a@b.c", paper: "2410.05229" });
    expect(parseArgs(["--whatsapp", "uid1"]).error).toBeTruthy();
    expect(parseArgs(["--weekly", "--seed"]).error).toBeTruthy();
    expect(parseArgs(["--weekly", "--force"]).error).toMatch(/Unknown option --force/);
  });

  it("names the missing variables", () => {
    expect(missingEnv("weekly", {})).toEqual(["FIREBASE_SERVICE_ACCOUNT", "RESEND_API_KEY", "ANTHROPIC_API_KEY"]);
    expect(missingEnv("whatsapp", { FIREBASE_SERVICE_ACCOUNT: "x", ANTHROPIC_API_KEY: "y" })).toEqual([]);
  });
});
