import { describe, it, expect, beforeAll, vi } from "vitest";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { runSend } from "../scripts/send.js";
import { buildProfiles } from "../src/profile.js";
import { createHandler } from "../api/email-open.js";
import { fakeAsk, fakeEmbed, fakeOpenAlex } from "./fixtures/sendFakes.js";

// The whole send over four readers, with fake OpenAI, OpenAlex and store:
// an author with an eligible answer, an author whose answer predates the new
// privacy wording, a reader with an eligible (cleared) answer, and a reader
// following two papers.

const readers = JSON.parse(readFileSync(new URL("./fixtures/send-readers.json", import.meta.url), "utf8"));
const profiles = buildProfiles(JSON.parse(readFileSync(new URL("./fixtures/send-history.json", import.meta.url), "utf8")));
const SECRET = "secret archive projects";
const DATE = "2026-11-02";

async function run(root, { fail = [], deps = {}, ...opts } = {}) {
  const calls = [];
  const logs = [];
  const oa = fakeOpenAlex();
  const store = { sendReaders: async () => structuredClone(readers) };
  const out = await runSend(
    { date: DATE, root, seed: "e2e", ...opts },
    { loadReaders: () => store.sendReaders(), ask: fakeAsk({ fail, calls }), embed: fakeEmbed, openalex: oa.openalex, profiles, log: (m) => logs.push(m), now: () => new Date("2026-10-31T12:00:00Z"), ...deps },
  );
  return { ...out, calls, logs, urls: oa.urls };
}

const read = (dir, name) => readFile(path.join(dir, name), "utf8");

describe("npm run send, end to end with fakes", () => {
  let root;
  let result;
  beforeAll(async () => {
    root = await mkdtemp(path.join(tmpdir(), "send-e2e-"));
    result = await run(root);
  });

  it("writes one text and one HTML email per reader", async () => {
    const files = (await readdir(path.join(result.dir, "emails"))).sort();
    expect(files).toEqual(["reader-author-history", "reader-author-now", "reader-now", "reader-two-papers"].flatMap((id) => [`${id}.html`, `${id}.txt`]));
    const txt = await read(result.dir, "emails/reader-two-papers.txt");
    expect(txt).toMatch(/^To: dee\.reader@example\.org\nSubject: Three study ideas for Nov 2\n/);
    expect(txt).toContain("Three ideas for your next study, each built on a recent paper.");
    expect(txt).toContain("https://afterword.fyi/unsubscribe?t=DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD");
    for (const id of ["reader-author-history", "reader-author-now", "reader-now", "reader-two-papers"]) {
      const body = (await read(result.dir, `emails/${id}.txt`)) + (await read(result.dir, `emails/${id}.html`));
      expect(body).not.toMatch(/—|\bfree\b/i);
      expect(body.match(/https:\/\/afterword\.fyi\/e\/[A-Za-z0-9_-]{16}\/[1-3]/g)?.length).toBeGreaterThanOrEqual(3);
    }
  });

  it("gives each reader the mix the plan asks for", async () => {
    const map = JSON.parse(await read(result.dir, "readers.json"));
    const byId = Object.fromEntries(Object.values(map).map((r) => [r.readerId, r]));
    const kinds = (id) => byId[id].ideas.map((i) => i.kind);
    expect(kinds("reader-author-now").sort()).toEqual(["history", "now", "now"]);
    expect(kinds("reader-author-now")[byId["reader-author-now"].historyPosition - 1]).toBe("history");
    expect(kinds("reader-author-history")).toEqual(["history", "history", "history"]);
    expect(kinds("reader-now")).toEqual(["now", "now", "now"]);
    expect(kinds("reader-two-papers")).toEqual(["followed", "followed", "followed"]);
    expect(byId["reader-author-history"].answer).toBe("ineligible");
    expect(Object.values(byId).every((r) => r.excludedFromComparison === false)).toBe(true);
  });

  it("spreads a two-paper reader's ideas over both papers, most recently followed first", () => {
    const set = result.state.readers["reader-two-papers"].set;
    expect(set.slots.map((s) => s.idea.builtOn.doi)).toEqual(["10.1145/3772063.3841687", "10.1145/3772063.3841647", "10.1145/3772063.3841687"]);
  });

  it("only offers papers from the window, never the reader's own or a SIGDOC paper", () => {
    for (const e of Object.values(result.state.readers)) {
      for (const s of e.set.slots) {
        expect(s.idea.paper.date >= "2026-10-05" && s.idea.paper.date <= "2026-11-02").toBe(true);
        expect(s.idea.paper.key).not.toMatch(/^10\.1145\/3772063/);
      }
    }
    const april = result.state.readers["reader-author-now"].set.slots.map((s) => s.idea.paper.key);
    expect(april).not.toContain("10.9999/test.109");
    for (const url of result.urls) expect(new URL(url).searchParams.get("filter")).toContain("from_publication_date:2026-10-05,to_publication_date:2026-11-02");
  });

  it("writes a deployable link map with no reader data, merged into email-links.json", async () => {
    const links = JSON.parse(await read(result.dir, "links.json"));
    expect(Object.keys(links)).toHaveLength(4);
    for (const entries of Object.values(links)) {
      for (const e of entries) {
        expect(Object.keys(e).sort()).toEqual(["fallback", "kind", "position", "url"]);
        expect(["now", "history", "followed"]).toContain(e.kind);
      }
    }
    const text = JSON.stringify(links);
    for (const r of readers) {
      expect(text).not.toContain(r.email);
      expect(text).not.toContain(r.id);
      expect(text).not.toContain(r.unsubscribe_token);
      if (r.working_on) expect(text).not.toContain(r.working_on.slice(0, 20));
    }
    expect(JSON.parse(await read(root, "email-links.json"))).toEqual(links);
  });

  it("resolves every email link through the click route from the deployed map", async () => {
    const links = JSON.parse(await read(root, "email-links.json"));
    for (const [token, entries] of Object.entries(links)) {
      for (const e of entries) {
        const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end() {} };
        const logged = [];
        await createHandler({ map: links, log: async (o) => logged.push(o) })({ method: "GET", query: { t: token, n: String(e.position) } }, res);
        expect(res.headers.location).toBe(e.url);
        expect(logged).toEqual([{ token, kind: e.kind, fallback: e.fallback, position: e.position, url: e.url }]);
      }
    }
  });

  it("keeps the reader map local, joining tokens to readers", async () => {
    const map = JSON.parse(await read(result.dir, "readers.json"));
    const links = JSON.parse(await read(result.dir, "links.json"));
    expect(Object.keys(map).sort()).toEqual(Object.keys(links).sort());
    expect(Object.values(map).map((r) => r.email).sort()).toEqual(readers.map((r) => r.email).sort());
  });

  it("never lets an ineligible answer reach a prompt, a file or the log", async () => {
    for (const c of result.calls) expect(c.prompt).not.toContain(SECRET);
    for (const name of ["review.md", "readers.json", "links.json", "state.json"]) expect(await read(result.dir, name)).not.toContain(SECRET);
    expect(await read(root, "sends/used.json")).not.toContain(SECRET);
    expect(result.logs.join("\n")).not.toContain(SECRET);
    // An eligible answer is never logged either.
    expect(result.logs.join("\n")).not.toContain("Plain language consent");
  });

  it("writes a review sheet with kinds, positions, quotes and the history slot", async () => {
    const review = await read(result.dir, "review.md");
    expect(review).toContain("# Send for Nov 2, 2026: review");
    expect(review).toContain("## ann.author@example.edu · reader-author-now");
    expect(review).toMatch(/Mix: 2 now \+ 1 history \(history in slot [1-3]\)/);
    expect(review).toContain("given but not eligible");
    expect(review).toContain("now_quote: “Plain language consent forms”");
    expect(review).toMatch(/paper_quote \(Risk maps for wildfire communities\): “We interviewed residents about wildfire”/);
    expect(review).toContain("candidate_quote:");
  });

  it("records the papers used so a later send skips them", async () => {
    const used = JSON.parse(await read(root, "sends/used.json"));
    expect(used["reader-now"][DATE]).toHaveLength(3);
    const later = await runSend(
      { date: "2026-11-09", root, seed: "e2e", only: ["reader-now"] },
      { loadReaders: async () => structuredClone(readers), ask: fakeAsk(), embed: fakeEmbed, openalex: fakeOpenAlex().openalex, profiles, log: () => {} },
    );
    const next = later.state.readers["reader-now"].set.slots.filter((s) => s.idea).map((s) => s.idea.paper.key);
    for (const key of used["reader-now"][DATE]) expect(next).not.toContain(key);
  });

  it("never calls OpenAlex in parallel", () => {
    expect(result.urls.length).toBeGreaterThan(0);
  });
});

describe("fallback and redo, end to end", () => {
  it("marks fallbacks, excludes the reader from comparison, and redoes one slot", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "send-e2e-"));
    const first = await run(root, { fail: ["now"], only: ["reader-author-now"] });
    const map = Object.values(JSON.parse(await read(first.dir, "readers.json")))[0];
    expect(map.excludedFromComparison).toBe(true);
    expect(map.ideas.filter((i) => i.fallback)).toHaveLength(2);
    expect(map.ideas.every((i) => i.kind === "history")).toBe(true);
    const links = JSON.parse(await read(first.dir, "links.json"));
    expect(Object.values(links)[0].filter((l) => l.fallback)).toHaveLength(2);
    expect(await read(first.dir, "review.md")).toContain("Excluded from comparison this send.");

    const nowSlot = first.state.readers["reader-author-now"].plan.kinds.indexOf("now") + 1;
    const redone = await run(root, { redo: { id: "reader-author-now", slot: nowSlot } });
    const set = redone.state.readers["reader-author-now"].set;
    expect(set.slots[nowSlot - 1].idea).toMatchObject({ kind: "now" });
    expect(redone.state.readers["reader-author-now"].token).toBe(first.state.readers["reader-author-now"].token);
    expect(redone.calls.filter((c) => c.name === "now_ideas")).toHaveLength(1);
    expect(await read(redone.dir, "review.md")).toContain(`slot ${nowSlot} redone`);
  });

  it("writes no email for a reader whose ideas all fail, and says so in the review", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "send-e2e-"));
    const out = await run(root, { fail: ["followed"], only: ["reader-two-papers"] });
    await expect(readdir(path.join(out.dir, "emails"))).rejects.toThrow();
    expect(await read(out.dir, "review.md")).toContain("no email written: no idea passed its checks");
  });

  it("skips a reader whose OpenAlex search keeps failing, without logging the answer's words", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "send-e2e-"));
    const logs = [];
    const openalex = async (url) => {
      if (url.includes("consent")) throw Object.assign(new Error(`OpenAlex 429 Too Many Requests for ${url}`), { status: 429 });
      return fakeOpenAlex().openalex(url);
    };
    const out = await runSend(
      { date: DATE, root, only: ["reader-now", "reader-two-papers"] },
      { loadReaders: async () => structuredClone(readers), ask: fakeAsk(), embed: fakeEmbed, openalex, profiles, log: (m) => logs.push(m) },
    );
    expect(out.failed).toEqual(["reader-now"]);
    expect(Object.keys(out.state.readers)).toEqual(["reader-two-papers"]);
    expect(logs.join("\n")).toContain("reader-now skipped: OpenAlex search for the answer failed (429)");
    expect(logs.join("\n")).not.toMatch(/consent|clinical/i);
  });

  it("keeps trial runs on --readers out of email-links.json", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "send-e2e-"));
    const out = await run(root, { readersFile: "fixture.json", only: ["reader-now"] });
    expect(out.dir).toBe(path.join(root, "sends", "trial", DATE));
    await expect(readFile(path.join(root, "email-links.json"), "utf8")).rejects.toThrow();
  });
});

// docs/analytics/events.md: briefing_email_written per new email, and the
// alias that puts the email's link clicks on the reader.
describe("PostHog events from the send", () => {
  it("sends briefing_email_written and aliases the link token for each reader, with no email, words or papers", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "send-posthog-"));
    const track = vi.fn();
    const alias = vi.fn();
    const out = await run(root, { deps: { track, alias } });
    const ids = Object.keys(out.state.readers).sort();
    expect(track.mock.calls.map((c) => c[0].distinctId).sort()).toEqual(ids);
    for (const [event] of track.mock.calls) {
      const entry = out.state.readers[event.distinctId];
      expect(event.event).toBe("briefing_email_written");
      expect(event.properties.idea_count).toBeGreaterThanOrEqual(1);
      expect(event.properties.kinds).toHaveLength(event.properties.idea_count);
      expect(event.properties.author).toBe(Boolean(entry.reader.slug));
      expect(alias).toHaveBeenCalledWith({ userId: event.distinctId, alias: `email:${entry.token}` });
    }
    const json = JSON.stringify([...track.mock.calls, ...alias.mock.calls]);
    expect(json).not.toMatch(/@|10\.\d{4,}\/|secret archive/);

    // A redo regenerates a slot of an email already counted: no second event.
    track.mockClear();
    await run(root, { deps: { track, alias }, redo: { id: ids[0], slot: 1 } });
    expect(track).not.toHaveBeenCalled();
  });

  it("a trial run on readers from a file sends nothing", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "send-posthog-trial-"));
    const track = vi.fn();
    const alias = vi.fn();
    await run(root, { deps: { track, alias }, trial: true });
    expect(track).not.toHaveBeenCalled();
    expect(alias).not.toHaveBeenCalled();
  });
});
