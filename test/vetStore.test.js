import { describe, it, expect } from "vitest";
import { CARDS, EMAIL, PAPERS, REPORTS, REPORTS_PER_TOKEN, SEARCH_WINDOW_MS, TOKEN, createVetStore, paperKey } from "../src/vetStore.js";
import { fakeFirestore } from "./support/fakeFirestore.js";

// The vet card's Firestore store (src/vetStore.js) against the in-memory
// Firestore: the contract in docs/designs/vet-card.md, "Build contract".

const ANN = "uidAnn000000000000000000001";
const BO = "uidBo0000000000000000000002";
const HOUR = 3600 * 1000;

function clock(iso = "2026-12-03T12:00:00Z") {
  let t = new Date(iso).getTime();
  const now = () => new Date(t);
  now.advance = (ms) => {
    t += ms;
  };
  return now;
}

function setup() {
  const firestore = fakeFirestore();
  const now = clock();
  return { firestore, now, store: createVetStore({ firestore, now }) };
}

const paper = (over = {}) => ({
  arxivId: "2410.05229",
  version: 2,
  title: "A paper",
  claim: "It works.",
  experiment: "Table 2.",
  quotes: [{ text: "we find that it works", section: "Results" }],
  notFound: ["a baseline"],
  readingPath: [{ section: "Results", why: "the claim" }],
  truncated: false,
  model: "claude-sonnet-5-5",
  usage: { inputTokens: 100, outputTokens: 20 },
  seconds: 12.5,
  ...over,
});

describe("vetStore: papers", () => {
  it("stores a paper once and reads the same one back for every reader", async () => {
    const { store, firestore } = setup();
    await store.savePaper(paper());
    const a = await store.getPaper("2410.05229", 2);
    const b = await store.getPaper("2410.05229", 2);
    expect(a).toMatchObject({ arxivId: "2410.05229", version: 2, claim: "It works.", quotes: [{ text: "we find that it works", section: "Results" }] });
    expect(b).toEqual(a);
    expect(firestore.rows(PAPERS).size).toBe(1);
    expect(firestore.rows(PAPERS).has("2410.05229v2")).toBe(true);
  });

  it("stores a new version separately, and latestPaper picks the highest", async () => {
    const { store, firestore } = setup();
    await store.savePaper(paper({ version: 1, claim: "Old." }));
    await store.savePaper(paper({ version: 3, claim: "Newest." }));
    expect(firestore.rows(PAPERS).size).toBe(2);
    expect((await store.getPaper("2410.05229", 1)).claim).toBe("Old.");
    expect(await store.getPaper("2410.05229", 2)).toBeNull();
    expect((await store.latestPaper("2410.05229")).version).toBe(3);
    expect((await store.getPaper("2410.05229", null)).version).toBe(3);
  });

  it("keeps an old-style id with a slash out of the document path", async () => {
    const { store, firestore } = setup();
    expect(paperKey("hep-th/9901001", 1)).toBe("hep-th_9901001v1");
    await store.savePaper(paper({ arxivId: "hep-th/9901001", version: 1 }));
    expect(firestore.rows(PAPERS).has("hep-th_9901001v1")).toBe(true);
    expect((await store.getPaper("hep-th/9901001", 1)).arxivId).toBe("hep-th/9901001");
  });

  it("stores missing fields as null, never undefined", async () => {
    const { store } = setup();
    const saved = await store.savePaper({ arxivId: "2501.00001", version: 1, title: "T", claim: "C", experiment: "E", quotes: [], notFound: [], readingPath: null });
    expect(saved).toMatchObject({ readingPath: null, model: null, seconds: null, truncated: false });
  });
});

describe("vetStore: reading marker", () => {
  it("lets one caller start, blocks a second until the marker expires", async () => {
    const { store, now } = setup();
    const owner = await store.claimReading("2410.05229", 2, 60_000);
    expect(owner).toMatch(TOKEN);
    expect(await store.claimReading("2410.05229", 2, 60_000)).toBe(false);
    // A marker alone is not a paper.
    expect(await store.getPaper("2410.05229", 2)).toBeNull();
    expect(await store.latestPaper("2410.05229")).toBeNull();
    now.advance(60_001);
    const next = await store.claimReading("2410.05229", 2, 60_000);
    expect(next).toMatch(TOKEN);
    expect(next).not.toBe(owner);
  });

  it("is released by a failed vet, and never claimed once the paper is stored", async () => {
    const { store, firestore } = setup();
    const owner = await store.claimReading("2410.05229", 2, 60_000);
    await store.releaseReading("2410.05229", 2, owner);
    expect(firestore.rows(PAPERS).size).toBe(0);
    const again = await store.claimReading("2410.05229", 2, 60_000);
    expect(again).toBeTruthy();
    await store.savePaper(paper());
    expect(firestore.rows(PAPERS).get("2410.05229v2").readingUntil).toBeUndefined();
    expect(await store.claimReading("2410.05229", 2, 60_000)).toBe(false);
    await store.releaseReading("2410.05229", 2, again);
    expect((await store.getPaper("2410.05229", 2)).claim).toBe("It works.");
  });

  it("releases only the caller's own marker", async () => {
    const { store, firestore, now } = setup();
    const slow = await store.claimReading("2410.05229", 2, 60_000);
    now.advance(60_001);
    // The slow vet's marker expired and another caller took the paper over.
    const fresh = await store.claimReading("2410.05229", 2, 60_000);
    await store.releaseReading("2410.05229", 2, slow);
    expect(firestore.rows(PAPERS).get("2410.05229v2").readingBy).toBe(fresh);
    expect(await store.claimReading("2410.05229", 2, 60_000)).toBe(false);
    // No owner, no release.
    await store.releaseReading("2410.05229", 2);
    expect(firestore.rows(PAPERS).size).toBe(1);
    await store.releaseReading("2410.05229", 2, fresh);
    expect(firestore.rows(PAPERS).size).toBe(0);
  });

  it("writes plain Dates, so firebase-admin isn't loaded with the module", async () => {
    const { store, firestore } = setup();
    await store.claimReading("2410.05229", 2, 60_000);
    expect(firestore.rows(PAPERS).get("2410.05229v2").readingUntil).toBeInstanceOf(Date);
    const source = await import("node:fs").then((fs) => fs.readFileSync(new URL("../src/vetStore.js", import.meta.url), "utf8"));
    expect(source).not.toMatch(/^import[^\n]*firebase-admin/m);
  });

  it("claims in a transaction", async () => {
    const { store, firestore } = setup();
    const before = firestore.stats.transactions;
    await store.claimReading("2410.05229", 2, 1000);
    expect(firestore.stats.transactions).toBe(before + 1);
  });
});

describe("vetStore: cards", () => {
  const card = (over = {}) => ({ uid: ANN, arxivId: "2410.05229", version: 2, relevance: "Fits your sampling problem.", source: "weekly_email", origin: null, ...over });

  it("gives a card an unguessable token and keeps it on a repeat save", async () => {
    const { store, firestore } = setup();
    await store.savePaper(paper());
    const first = await store.saveCard(card());
    expect(first.token).toMatch(TOKEN);
    const again = await store.saveCard(card({ relevance: "Newer line.", source: "connector", origin: "card" }));
    expect(again.token).toBe(first.token);
    expect(again).toMatchObject({ relevance: "Newer line.", source: "weekly_email", createdAt: first.createdAt });
    const other = await store.saveCard(card({ uid: BO }));
    expect(other.token).not.toBe(first.token);
    expect(firestore.rows(CARDS).has(`${ANN}_2410.05229v2`)).toBe(true);
  });

  it("holds who, which paper, how and the token, and none of the paper's text", async () => {
    const { store, firestore } = setup();
    await store.savePaper(paper());
    await store.saveCard(card());
    const doc = firestore.rows(CARDS).get(`${ANN}_2410.05229v2`);
    expect(Object.keys(doc).sort()).toEqual(["arxivId", "createdAt", "origin", "relevance", "source", "token", "uid", "version"]);
    expect(JSON.stringify(doc)).not.toContain("we find that it works");
  });

  it("finds a card and its paper by token, and nothing for an unknown or malformed one", async () => {
    const { store } = setup();
    await store.savePaper(paper());
    const saved = await store.saveCard(card());
    const found = await store.cardByToken(saved.token);
    expect(found.card).toMatchObject({ uid: ANN, source: "weekly_email", token: saved.token });
    expect(found.paper.claim).toBe("It works.");
    expect(await store.cardByToken("b".repeat(32))).toBeNull();
    expect(await store.cardByToken("../vetCards/x")).toBeNull();
    expect(await store.getCard(ANN, "2410.05229", 2)).toMatchObject({ token: saved.token });
  });

  it("refuses an unknown source or origin", async () => {
    const { store } = setup();
    await expect(store.saveCard(card({ source: "spam" }))).rejects.toThrow(/source/);
    await expect(store.saveCard(card({ origin: "elsewhere" }))).rejects.toThrow(/origin/);
  });

  it("removeCard leaves a tombstone: the token shows removed, a new save gets a new token", async () => {
    const { store, firestore } = setup();
    await store.savePaper(paper());
    const saved = await store.saveCard(card());
    expect(await store.removeCard(ANN, "2410.05229", 2)).toBe(true);
    expect(await store.cardByToken(saved.token)).toEqual({ removed: true, uid: ANN, source: "weekly_email" });
    expect(await store.getCard(ANN, "2410.05229", 2)).toBeNull();
    expect(firestore.rows(CARDS).get(`${ANN}_2410.05229v2`).relevance).toBeUndefined();
    expect(await store.removeCard(ANN, "2410.05229", 2)).toBe(false);
    const fresh = await store.saveCard(card());
    expect(fresh.token).not.toBe(saved.token);
    expect(await store.cardByToken(saved.token)).toBeNull();
    expect((await store.cardByToken(fresh.token)).card.uid).toBe(ANN);
  });

  it("counts a reader's cards made since midnight UTC", async () => {
    const { store, now } = setup();
    await store.saveCard(card({ arxivId: "2410.00001" }));
    now.advance(13 * HOUR); // 01:00 UTC the next day
    expect(await store.vetsToday(ANN)).toBe(0);
    await store.saveCard(card({ arxivId: "2410.00002" }));
    await store.saveCard(card({ arxivId: "2410.00003" }));
    await store.saveCard(card({ arxivId: "2410.00003" })); // a repeat save isn't a new card
    await store.saveCard(card({ uid: BO, arxivId: "2410.00004" }));
    await store.removeCard(ANN, "2410.00002", 2); // still built today
    expect(await store.vetsToday(ANN)).toBe(2);
    expect(await store.vetsToday(BO)).toBe(1);
  });

  it("counts today's failed attempts too, and keeps the search memory beside them", async () => {
    const { store, now } = setup();
    await store.noteAttempt(ANN);
    now.advance(13 * HOUR); // the next day: yesterday's attempt no longer counts
    expect(await store.vetsToday(ANN)).toBe(0);
    await store.rememberSearch(ANN, ["2410.00009"]);
    await store.noteAttempt(ANN);
    await store.noteAttempt(ANN);
    await store.saveCard(card({ arxivId: "2410.00002" }));
    await store.rememberSearch(ANN, ["2410.00010"]);
    expect(await store.vetsToday(ANN)).toBe(3);
    expect(await store.vetsToday(BO)).toBe(0);
    expect(await store.inRecentSearch(ANN, "2410.00009")).toBe(true);
    expect(await store.inRecentSearch(ANN, "2410.00010")).toBe(true);
  });

  it("caps the relevance line at 240 characters", async () => {
    const { store } = setup();
    const saved = await store.saveCard(card({ relevance: "x".repeat(500) }));
    expect(saved.relevance).toHaveLength(240);
  });
});

describe("vetStore: wrong reports", () => {
  it("stores up to five reports per link, then refuses", async () => {
    const { store, firestore } = setup();
    const token = "c".repeat(32);
    for (let i = 0; i < REPORTS_PER_TOKEN; i++) expect((await store.saveReport({ token, text: `wrong ${i}` })).id).toBeTruthy();
    expect(await store.saveReport({ token, text: "one more" })).toEqual({ limited: true });
    expect(firestore.rows(REPORTS).size).toBe(REPORTS_PER_TOKEN);
    expect((await store.saveReport({ token: "d".repeat(32), text: "other card" })).id).toBeTruthy();
  });
});

describe("vetStore: search memory", () => {
  it("remembers a search's ids for 24 hours", async () => {
    const { store, now } = setup();
    await store.rememberSearch(ANN, ["2410.05229", "2501.00001"]);
    expect(await store.inRecentSearch(ANN, "2410.05229")).toBe(true);
    expect(await store.inRecentSearch(ANN, "2601.00009")).toBe(false);
    expect(await store.inRecentSearch(BO, "2410.05229")).toBe(false);
    now.advance(SEARCH_WINDOW_MS - 1000);
    await store.rememberSearch(ANN, ["2501.00001"]); // seen again: its clock restarts
    now.advance(2000);
    expect(await store.inRecentSearch(ANN, "2410.05229")).toBe(false);
    expect(await store.inRecentSearch(ANN, "2501.00001")).toBe(true);
  });
});

describe("vetStore: card email", () => {
  it("opts a reader out", async () => {
    const { store } = setup();
    expect(await store.isOptedOut(ANN)).toBe(false);
    await store.optOut(ANN);
    expect(await store.isOptedOut(ANN)).toBe(true);
    expect(await store.isOptedOut(BO)).toBe(false);
  });

  it("records which paper went out on which day, and keeps other days and the opt-out", async () => {
    const { store, firestore } = setup();
    expect(await store.emailedOn(ANN, "2026-12-07")).toBeNull();
    await store.markEmailed(ANN, "2026-12-07", "2410.05229");
    await store.optOut(ANN);
    await store.markEmailed(ANN, "2026-12-14", "2501.00001");
    expect(await store.emailedOn(ANN, "2026-12-07")).toBe("2410.05229");
    expect(await store.emailedOn(ANN, "2026-12-14")).toBe("2501.00001");
    expect(await store.emailedOn(BO, "2026-12-07")).toBeNull();
    expect(await store.isOptedOut(ANN)).toBe(true);
    expect(firestore.rows(EMAIL).get(ANN).sent).toEqual({ "2026-12-07": "2410.05229", "2026-12-14": "2501.00001" });
  });

  it("pauses every card email until the pause is cleared by hand", async () => {
    const { store, firestore } = setup();
    expect(await store.emailsPaused()).toBeNull();
    await store.pauseEmails("wrong_report");
    expect(await store.emailsPaused()).toEqual({ reason: "wrong_report", pausedAt: "2026-12-03T12:00:00.000Z" });
    firestore.rows(EMAIL).delete("_paused");
    expect(await store.emailsPaused()).toBeNull();
  });
});
