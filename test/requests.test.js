import { existsSync, mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildIdeasPrompt } from "../src/ideas.js";
import { getJson } from "../src/openalex.js";
import { renderRequestPage, buildRequestPages } from "../src/requestPages.js";
import { pageUrl, readyEmail } from "../src/requestEmail.js";
import { DATA, buildAuthorPages, layout, renderAuthorPage } from "../src/site.js";
import { writeRequestPages } from "../scripts/build-site.js";
import * as history from "../scripts/history.js";
import { buildRequest, pathsIn } from "../scripts/request.js";
import { markReady } from "../scripts/request-ready.js";

// Pages made on request, Phase 0 (docs/designs/open-signup.md): the pipeline
// wrapper, the private pages, the build step and the "ready" email.

const DOI = "10.1234/abc.1";
const PAGE_ID = "Q".repeat(32);
const noop = () => {};

// The flag is off unless a test turns it on, whatever the shell has set.
beforeEach(() => vi.stubEnv("OPEN_SIGNUP", ""));
afterEach(() => vi.unstubAllEnvs());

const idea = (n, extra = {}) => ({
  headline: `Idea ${n}`,
  study: "You could interview <b>teachers</b>.",
  because: "The candidate shows why now.",
  paper: { title: `Candidate ${n}`, authors: ["X Y"], date: "2026-05-01", url: `https://example.org/${n}` },
  builtOn: "Documenting a thing well",
  ...extra,
});
const ideas = (over = {}) => ({
  basis: "anchor",
  model: "stub",
  worksUsed: 1,
  flagged: false,
  ideas: [
    idea(1, { youWrote: { kind: "limitation", quote: "we only studied one team", from: "Documenting a thing well" } }),
    idea(2),
    idea(3),
  ],
  done: [],
  open: [],
  ...over,
});
const entry = (over = {}) => ({
  slug: "r-7",
  pageId: PAGE_ID,
  name: "Ann Example",
  anchor: { doi: DOI, title: "Documenting a thing well", authors: ["Ann Example", "Bo Second"], venue: "Technical Communication Quarterly", year: 2025 },
  ...over,
});

describe("the author page renderer is unchanged by default", () => {
  const kristen = DATA.slugs.find((e) => e.slug === "kristen-moore");
  const papers = kristen.dois.map((doi) => DATA.papers.find((p) => p.doi === doi));
  const render = (opts) => renderAuthorPage(kristen, papers, DATA.recs, DATA.ideas[kristen.slug] ?? null, opts);

  it("says SIGDOC 2026, carries the sign-up block, and has no 'Not at SIGDOC?' link", () => {
    const html = render();
    expect(html).toContain("· SIGDOC 2026</p>");
    expect(html).toContain('id="weekly"');
    expect(html).toContain('action="/api/signup"');
    expect(html).toContain('<script src="/follow.js" defer></script>');
    expect(html).not.toContain("Not at SIGDOC?");
    expect(html).not.toContain("/start");
    expect(html).not.toContain('name="referrer"');
    expect(html).toBe(render({}));
    expect(html).toBe(render({ openSignup: false }));
  });

  it("adds the 'Not at SIGDOC?' link to the footer only when asked", () => {
    const html = render({ openSignup: true });
    expect(html).toContain('We take it down within 24 hours. <a href="/start">Not at SIGDOC? Find your own paper</a>. <a href="/privacy">Privacy</a>');
    expect(html.replace('<a href="/start">Not at SIGDOC? Find your own paper</a>. ', "")).toBe(render());
  });

  it("buildAuthorPages follows OPEN_SIGNUP unless told", () => {
    const off = buildAuthorPages();
    expect(off.pages.every((p) => !p.html.includes("Not at SIGDOC?"))).toBe(true);
    const on = buildAuthorPages(DATA, { openSignup: true });
    expect(on.pages.every((p) => p.html.includes('href="/start"'))).toBe(true);
    expect(on.pages).toHaveLength(off.pages.length);
  });

  it("layout adds <head> markup only when given", () => {
    const plain = layout({ title: "T", body: "<p>x</p>" });
    expect(plain).toContain('<meta name="robots" content="noindex">\n<title>T</title>');
    expect(layout({ title: "T", body: "<p>x</p>", head: "<meta name=\"referrer\" content=\"no-referrer\">" })).toContain(
      '<meta name="robots" content="noindex">\n<meta name="referrer" content="no-referrer">\n<title>T</title>',
    );
  });

  it("the ideas prompt still says SIGDOC 2026 unless a label is given", () => {
    const args = { works: [{ title: "T", abstract: "A", date: "2025-01-01" }], done: [], candidates: [], basis: "sigdoc" };
    expect(buildIdeasPrompt(args)).toContain("We only have this researcher's SIGDOC 2026 paper, so build every idea on it.");
    expect(buildIdeasPrompt({ ...args, anchorLabel: "CHI 2025" })).toContain("We only have this researcher's CHI 2025 paper, so build every idea on it.");
    expect(buildIdeasPrompt({ ...args, basis: "history", anchorLabel: "CHI 2025" })).not.toContain("We only have");
  });
});

describe("the private page of a request", () => {
  const html = renderRequestPage(entry(), ideas());

  it("is the author page with the anchor paper's venue and year in place of SIGDOC 2026", () => {
    expect(html).toContain("<h1 class=\"greeting\">Hi, Ann</h1>");
    expect(html).toContain('<h2 class="title">Documenting a thing well</h2>');
    expect(html).toContain("Ann Example, Bo Second · Technical Communication Quarterly 2025");
    expect(html).not.toMatch(/SIGDOC/);
    expect(html).toContain("Based on your paper, “Documenting a thing well”.");
    expect(html).toContain("<title>Ann Example · Afterword</title>");
    expect(html.match(/<li><h3>/g)).toHaveLength(3);
    expect(html).toContain("<strong>From your paper.</strong> “we only studied one team”");
  });

  it("is noindex, passes no referrer, and links straight to the papers with no click log", () => {
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
    expect(html).toContain('<a href="https://example.org/1" rel="noreferrer">Candidate 1</a>');
    expect(html).not.toContain("/o/");
  });

  it("has no sign-up block, because weekly picks for outside readers aren't built", () => {
    expect(html).not.toContain("/api/signup");
    expect(html).not.toContain("follow.js");
    expect(html).not.toContain("Get these weekly");
    expect(html).not.toContain("Get next week");
    expect(html).not.toContain("every Monday");
  });

  it("asks for removal by its private address, and says nothing about 'free'", () => {
    expect(html).toContain(`subject=Remove%20%2Fr%2F${PAGE_ID}`);
    expect(html).toContain("Request removal");
    expect(html).not.toMatch(/\bfree\b/i);
  });

  it("escapes everything it was given", () => {
    const evil = renderRequestPage(
      entry({ name: "<i>Ann</i> Example", anchor: { ...entry().anchor, title: "<script>x</script>", venue: "<b>V</b>", authors: ["<u>A</u>"] } }),
      ideas(),
    );
    expect(evil).not.toContain("<script>x</script>");
    expect(evil).not.toContain("<b>V</b>");
    expect(evil).toContain("&lt;b&gt;V&lt;/b&gt; 2025");
    expect(evil).toContain("&lt;b&gt;teachers&lt;/b&gt;");
  });

  it("drops the venue or year it doesn't have, rather than leaving a stray separator", () => {
    const noVenue = renderRequestPage(entry({ anchor: { ...entry().anchor, venue: null } }), ideas());
    expect(noVenue).toContain("Ann Example, Bo Second · 2025</p>");
    const neither = renderRequestPage(entry({ anchor: { ...entry().anchor, venue: null, year: null } }), ideas());
    expect(neither).toContain('<p class="meta">Ann Example, Bo Second</p>');
  });

  it("the history basis reads as on a SIGDOC page", () => {
    const h = renderRequestPage(entry(), ideas({ basis: "history", worksUsed: 6 }));
    expect(h).toContain("Based on your 6 most recent papers on OpenAlex, newest weighted most.");
  });

  it("can't be built without ideas, a name, a title or a well-formed page ID", () => {
    expect(renderRequestPage(entry(), null)).toBeNull();
    expect(renderRequestPage(entry(), ideas({ ideas: [] }))).toBeNull();
    for (const pageId of ["short", "../etc/passwd" + "x".repeat(20), undefined]) expect(renderRequestPage(entry({ pageId }), ideas())).toBeNull();
    expect(renderRequestPage(entry({ name: "" }), ideas())).toBeNull();
    expect(renderRequestPage(entry({ anchor: { doi: DOI } }), ideas())).toBeNull();
    expect(renderRequestPage(undefined, ideas())).toBeNull();
  });
});

describe("the build step for request pages", () => {
  const tmp = () => mkdtempSync(path.join(tmpdir(), "afterword-r-"));

  it("lists what has its ideas and what doesn't", () => {
    const { pages, skipped } = buildRequestPages({ requests: { 7: entry(), 8: entry({ slug: "r-8", pageId: "R".repeat(32) }) }, ideas: { "r-7": ideas() } });
    expect(pages.map((p) => [p.id, p.pageId])).toEqual([["7", PAGE_ID]]);
    expect(skipped).toEqual(["8"]);
  });

  it("writes public/r/<page id>.html and nothing else, replacing what was there", async () => {
    const out = path.join(tmp(), "r");
    try {
      mkdirSync(out, { recursive: true });
      writeFileSync(path.join(out, "stale.html"), "old");
      const { pages } = await writeRequestPages(out, { requests: { 7: entry() }, ideas: { "r-7": ideas() } });
      expect(pages).toHaveLength(1);
      expect(existsSync(path.join(out, `${PAGE_ID}.html`))).toBe(true);
      expect(existsSync(path.join(out, "stale.html"))).toBe(false);
      expect(readFileSync(path.join(out, `${PAGE_ID}.html`), "utf8")).toContain("Technical Communication Quarterly 2025");
    } finally {
      rmSync(path.dirname(out), { recursive: true, force: true });
    }
  });

  it("with no requests it touches nothing: no folder is made or emptied", async () => {
    const root = tmp();
    const out = path.join(root, "r");
    try {
      expect(await writeRequestPages(out, { requests: {} })).toEqual({ pages: [], skipped: [] });
      expect(existsSync(out)).toBe(false);
      mkdirSync(out);
      writeFileSync(path.join(out, "keep.html"), "x");
      await writeRequestPages(out, { requests: {} });
      expect(existsSync(path.join(out, "keep.html"))).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("never writes outside the folder, whatever the page ID says", async () => {
    const root = tmp();
    const out = path.join(root, "r");
    try {
      const { pages, skipped } = await writeRequestPages(out, { requests: { 9: entry({ pageId: "../../evil" + "x".repeat(24) }) }, ideas: { "r-7": ideas() } });
      expect(pages).toEqual([]);
      expect(skipped).toEqual(["9"]);
      expect(existsSync(path.join(root, "evil"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("public/r/ is never committed", () => {
    expect(readFileSync(new URL("../.gitignore", import.meta.url), "utf8").split("\n")).toContain("public/r/");
  });

  it("vercel.json serves /start from the function and keeps /r/ pages out of search and referrers", () => {
    const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
    expect(config.rewrites).toContainEqual({ source: "/start", destination: "/api/start" });
    const headers = config.headers.find((h) => h.source === "/r/(.*)").headers;
    expect(headers).toContainEqual({ key: "X-Robots-Tag", value: "noindex" });
    expect(headers).toContainEqual({ key: "Referrer-Policy", value: "no-referrer" });
  });

  it("npm run request and request:ready exist", () => {
    const { scripts } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    expect(scripts.request).toBe("node scripts/request.js");
    expect(scripts["request:ready"]).toBe("node scripts/request-ready.js");
  });
});

// A stand-in for OpenAlex, routed by URL.
const authored = (id, name, position = "first") => ({ author: { id: `https://openalex.org/${id}`, display_name: name }, author_position: position, institutions: [] });
const openAlexWork = (n, over = {}) => ({
  id: `https://openalex.org/W${n}`,
  doi: `https://doi.org/10.1234/w${n}`,
  title: `Work ${n}`,
  publication_date: `2025-0${n}-01`,
  publication_year: 2025,
  abstract_inverted_index: { We: [0], studied: [1], documentation: [2], practice: [3] },
  topics: [{ id: "https://openalex.org/T1", display_name: "Technical Communication", score: 0.9, field: { display_name: "Social Sciences" }, subfield: { display_name: "Communication" } }],
  keywords: [{ display_name: "documentation", score: 0.6 }],
  authorships: [authored("A1001", "Ann Example"), authored("A1002", "Bo Second", "last")],
  related_works: [],
  referenced_works: [],
  cited_by_count: 1,
  primary_location: { source: { display_name: "Technical Communication Quarterly" } },
  ...over,
});
const anchorWork = openAlexWork(3, { id: "https://openalex.org/W100", doi: `https://doi.org/${DOI}`, title: "Documenting a thing well", publication_date: "2025-03-01" });

function fakeOpenAlex() {
  const urls = [];
  const fetchJson = vi.fn(async (url) => {
    urls.push(url);
    if (url.includes("/authors/A1001")) return { id: "https://openalex.org/A1001", works_count: 12 };
    if (url.includes("/topics?")) return { results: [{ id: "https://openalex.org/T1", works_count: 5000 }] };
    if (url.includes("/works?")) {
      return {
        results: [
          openAlexWork(5),
          openAlexWork(4, { id: anchorWork.id, doi: anchorWork.doi }), // the anchor again
          openAlexWork(2, { title: "Figure 2 from a study of documentation" }),
          openAlexWork(1),
        ],
      };
    }
    throw new Error(`unexpected ${url}`);
  });
  return { urls, fetchJson };
}

describe("historyFor (the history step for one requested paper)", () => {
  it("puts the asked-about paper in the SIGDOC paper's role, first among the author's recent works", async () => {
    const { fetchJson, urls } = fakeOpenAlex();
    const pause = vi.fn().mockResolvedValue();
    const author = await history.historyFor({ name: "Ann Example", authorId: "A1001", anchor: anchorWork, today: new Date("2026-10-22"), fetchJson, pause });
    expect(author).toMatchObject({ name: "Ann Example", authorId: "A1001", totalWorks: 12, sigdocDois: [DOI], since: "2023-10-22" });
    // The anchor once (its second appearance in the list is dropped), no figure fragments.
    expect(author.works.map((w) => w.title)).toEqual(["Work 5", "Documenting a thing well", "Work 1"]);
    expect(author.works.find((w) => w.doi === DOI).position).toBe("first");
    expect(urls[0]).toContain("/authors/A1001?select=id,works_count");
    expect(decodeURIComponent(urls[1])).toContain("filter=author.id:A1001,from_publication_date:2023-10-22,type:");
    expect(pause).toHaveBeenCalledTimes(1);
  });

  it("topic sizes are fetched only for topics not already counted", async () => {
    const { fetchJson } = fakeOpenAlex();
    const works = [openAlexWork(1)].map((w) => history.toHistoryWork(w, "A1001"));
    expect(await history.topicSizesFor(works, {}, fetchJson)).toEqual({ T1: 5000 });
    expect(await history.topicSizesFor(works, { T1: 1 }, fetchJson)).toEqual({});
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it("getJson still comes from scripts/history.js, now moved to src/openalex.js", () => {
    expect(history.getJson).toBe(getJson);
  });
});

describe("npm run request (history → candidates → ideas for r-<id>)", () => {
  const request = { id: 7, doi: DOI, openalex_author_id: "A1001", page_id: PAGE_ID, status: "queued" };
  const other = {
    name: "Other Person",
    authorId: "A9",
    totalWorks: 3,
    sigdocDois: ["10.1145/x"],
    since: "2023-01-01",
    works: [{ id: "W9", doi: "10.1145/x", title: "Other paper", date: "2026-01-01", abstract: "Words.", topics: [], keywords: [], position: "first", authorCount: 1, coauthors: [], related: [], references: [], citedBy: 0 }],
  };

  function setup(over = {}) {
    const dir = mkdtempSync(path.join(tmpdir(), "afterword-req-"));
    const paths = pathsIn(dir);
    writeFileSync(paths.history, JSON.stringify({ authors: { other }, topics: { T0: 10 } }));
    writeFileSync(paths.pool, JSON.stringify({ other: [{ id: "C0" }] }));
    writeFileSync(paths.ideas, JSON.stringify({ other: { ideas: [] } }));
    const { fetchJson } = fakeOpenAlex();
    const poolFor = vi.fn(async () => [{ id: "C1", title: "Candidate one here", abstract: "x", authorIds: [], via: "topic" }]);
    const ideasFor = vi.fn(async () => ({ basis: "sigdoc", model: "stub", worksUsed: 1, flagged: false, ideas: ideas().ideas, done: [], open: [] }));
    const openai = vi.fn(async () => ({ client: {}, model: "stub-model" }));
    const deps = {
      fields: "id,doi",
      lookupWork: vi.fn(async () => anchorWork),
      historyFor: (args) => history.historyFor({ ...args, fetchJson, pause: async () => {} }),
      topicSizesFor: (works, have) => history.topicSizesFor(works, have, fetchJson),
      poolFor,
      ideasFor,
      openai,
      ...over,
    };
    return { dir, paths, deps, poolFor, ideasFor, openai };
  }
  const read = (file) => JSON.parse(readFileSync(file, "utf8"));
  const run = (s, req = request, extra = {}) => buildRequest(req, { paths: s.paths, deps: s.deps, today: new Date("2026-10-22"), log: noop, ...extra });

  it("builds the three steps for one synthetic slug and records the page", async () => {
    const s = setup();
    try {
      const out = await run(s);
      expect(out.slug).toBe("r-7");

      const hist = read(s.paths.history);
      expect(Object.keys(hist.authors)).toEqual(["other", "r-7"]);
      expect(hist.authors.other).toEqual(other);
      expect(hist.authors["r-7"].sigdocDois).toEqual([DOI]);
      expect(hist.topics).toEqual({ T0: 10, T1: 5000 });

      const profile = s.poolFor.mock.calls[0][0];
      expect(profile).toMatchObject({ authorId: "A1001", sigdocDois: [DOI], basis: "history" });
      expect(read(s.paths.pool)).toMatchObject({ other: [{ id: "C0" }], "r-7": [{ id: "C1" }] });

      const call = s.ideasFor.mock.calls[0][0];
      expect(call).toMatchObject({ slug: "r-7", model: "stub-model", fulltext: {}, anchorLabel: "Technical Communication Quarterly 2025" });
      expect(call.profile.sigdocDois).toEqual([DOI]);
      const saved = read(s.paths.ideas);
      expect(saved.other).toEqual({ ideas: [] });
      expect(saved["r-7"].basis).toBe("anchor");
      expect(saved["r-7"].ideas).toHaveLength(3);

      expect(read(s.paths.requests)).toEqual({
        7: {
          slug: "r-7",
          pageId: PAGE_ID,
          name: "Ann Example",
          anchor: { doi: DOI, title: "Documenting a thing well", authors: ["Ann Example", "Bo Second"], venue: "Technical Communication Quarterly", year: 2025 },
        },
      });
      const preview = readFileSync(out.preview, "utf8");
      expect(out.preview).toBe(path.join(s.paths.preview, "request-7.html"));
      expect(preview).toContain("Technical Communication Quarterly 2025");
      expect(preview).not.toContain("SIGDOC");
    } finally {
      rmSync(s.dir, { recursive: true, force: true });
    }
  });

  it("the author ID comes from the requested paper's own authorships, whatever the request says", async () => {
    const s = setup();
    try {
      await expect(run(s, { ...request, openalex_author_id: "A7777" })).rejects.toThrow("A7777 is not on the author list of 10.1234/abc.1");
      expect(s.poolFor).not.toHaveBeenCalled();
      expect(read(s.paths.history).authors).not.toHaveProperty("r-7");
    } finally {
      rmSync(s.dir, { recursive: true, force: true });
    }
  });

  it("refuses an email-for-later, a DOI OpenAlex lacks, and a request already ready", async () => {
    const s = setup();
    try {
      await expect(run(s, { ...request, doi: null, openalex_author_id: null })).rejects.toThrow("has no paper");
      await expect(run(s, request, {})).resolves.toBeTruthy();
      await expect(run(s, { ...request, status: "ready" })).rejects.toThrow("already ready");
      await expect(run(s, { ...request, status: "ready" }, { force: true })).resolves.toBeTruthy();
      s.deps.lookupWork.mockResolvedValueOnce(null);
      await expect(run(s)).rejects.toThrow("OpenAlex has no work with DOI 10.1234/abc.1");
      await expect(run(s, request, { through: "everything" })).rejects.toThrow("--through must be one of");
    } finally {
      rmSync(s.dir, { recursive: true, force: true });
    }
  });

  it("--through stops early, and never asks OpenAI before the ideas step", async () => {
    const s = setup();
    try {
      await run(s, request, { through: "history" });
      expect(s.poolFor).not.toHaveBeenCalled();
      expect(read(s.paths.history).authors).toHaveProperty("r-7");
      await run(s, request, { through: "candidates" });
      expect(s.poolFor).toHaveBeenCalledTimes(1);
      expect(s.openai).not.toHaveBeenCalled();
      expect(s.ideasFor).not.toHaveBeenCalled();
      expect(read(s.paths.ideas)).not.toHaveProperty("r-7");
      expect(existsSync(s.paths.requests)).toBe(false);
    } finally {
      rmSync(s.dir, { recursive: true, force: true });
    }
  });

  it("a failed ideas step leaves ideas.json and requests.json alone", async () => {
    const s = setup({ ideasFor: vi.fn().mockRejectedValue(new Error("r-7 failed checks: idea 1: duplicate candidate")) });
    try {
      await expect(run(s)).rejects.toThrow("failed checks");
      expect(read(s.paths.ideas)).toEqual({ other: { ideas: [] } });
      expect(existsSync(s.paths.requests)).toBe(false);
    } finally {
      rmSync(s.dir, { recursive: true, force: true });
    }
  });
});

describe("the ready email and npm run request:ready", () => {
  const request = { id: 7, status: "queued", page_id: PAGE_ID, email: "ann@umn.edu" };
  const setup = (over = {}) => ({
    store: { setRequestStatus: vi.fn().mockResolvedValue(true) },
    send: vi.fn().mockResolvedValue({ id: "re_1" }),
    fetchImpl: vi.fn().mockResolvedValue({ status: 200 }),
    log: noop,
    ...over,
  });

  it("the email links the private page and says nothing about 'free'", () => {
    const url = pageUrl(PAGE_ID);
    expect(url).toBe(`https://afterword.fyi/r/${PAGE_ID}`);
    const email = readyEmail({ name: "Ann Example", url });
    expect(email.subject).toBe("Your Afterword page is ready");
    expect(email.text).toContain("Hi Ann,");
    expect(email.text).toContain(url);
    expect(email.text).toContain("The link is private.");
    expect(email.html).toContain(`href="${url}"`);
    expect(email.html).toContain("border-top:3px solid #C4343F");
    expect(`${email.subject} ${email.text} ${email.html}`).not.toMatch(/\bfree\b/i);
  });

  it("checks the page is live, emails the reader, then marks the request ready", async () => {
    const s = setup();
    const out = await markReady(request, entry(), s);
    expect(out).toEqual({ sent: true, url: pageUrl(PAGE_ID) });
    expect(s.fetchImpl).toHaveBeenCalledWith(pageUrl(PAGE_ID), { redirect: "manual" });
    expect(s.send).toHaveBeenCalledWith(expect.objectContaining({ to: "ann@umn.edu", subject: "Your Afterword page is ready", idempotencyKey: "page-ready-7" }));
    expect(s.send.mock.calls[0][0].text).toContain(pageUrl(PAGE_ID));
    expect(s.store.setRequestStatus).toHaveBeenCalledWith(7, "ready");
    expect(s.send.mock.invocationCallOrder[0]).toBeLessThan(s.store.setRequestStatus.mock.invocationCallOrder[0]);
  });

  it("won't send before the page is deployed", async () => {
    const s = setup({ fetchImpl: vi.fn().mockResolvedValue({ status: 404 }) });
    await expect(markReady(request, entry(), s)).rejects.toThrow("answered 404: deploy ideas.json and requests.json first");
    expect(s.send).not.toHaveBeenCalled();
    expect(s.store.setRequestStatus).not.toHaveBeenCalled();
    await expect(markReady(request, entry(), { ...s, check: false })).resolves.toMatchObject({ sent: true });
  });

  it("a failed send leaves the request queued", async () => {
    const s = setup({ send: vi.fn().mockRejectedValue(new Error("Resend 500")) });
    await expect(markReady(request, entry(), s)).rejects.toThrow("Resend 500");
    expect(s.store.setRequestStatus).not.toHaveBeenCalled();
  });

  it("does nothing twice, and a dry run does nothing at all", async () => {
    const ready = setup();
    expect(await markReady({ ...request, status: "ready" }, entry(), ready)).toEqual({ sent: false });
    expect(ready.send).not.toHaveBeenCalled();
    await markReady({ ...request, status: "ready" }, entry(), { ...ready, resend: true });
    expect(ready.send).toHaveBeenCalledTimes(1);

    const dry = setup();
    const out = await markReady(request, entry(), { ...dry, dryRun: true });
    expect(out.dryRun).toBe(true);
    expect(out.email.subject).toBe("Your Afterword page is ready");
    expect(dry.fetchImpl).not.toHaveBeenCalled();
    expect(dry.send).not.toHaveBeenCalled();
    expect(dry.store.setRequestStatus).not.toHaveBeenCalled();
  });

  it("needs the page built for this request first", async () => {
    const s = setup();
    await expect(markReady(request, undefined, s)).rejects.toThrow("run npm run request -- 7 first");
    await expect(markReady(request, entry({ pageId: "Z".repeat(32) }), s)).rejects.toThrow("run npm run request -- 7 first");
    expect(s.send).not.toHaveBeenCalled();
  });
});
