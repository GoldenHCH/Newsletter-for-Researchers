import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import papers from "../papers.json" with { type: "json" };
import { createStore, newPageId, pickDois } from "../src/accounts.js";
import { createHandler as accountHandler } from "../api/account.js";
import { createHandler as signupHandler } from "../api/signup.js";
import { createHandler as startHandler } from "../api/start.js";
import { createHandler as verifyHandler } from "../api/verify.js";
import { renderAccountPage, renderPrivacyPage } from "../src/accountPages.js";
import { codeStep, emailStep, requestedStep } from "../src/followForm.js";
import { getJson } from "../src/openalex.js";
import {
  lookupWork,
  normalizeAuthorId,
  openSignupEnabled,
  paperOf,
  parseWorkInput,
  pickRequest,
  searchWorks,
  venueLabel,
} from "../src/openSignup.js";
import {
  authorsLine,
  renderAuthorPickPage,
  renderEmailPage,
  renderLaterPage,
  renderResultsPage,
  renderStartOffPage,
  renderStartPage,
} from "../src/startPages.js";

// Sign-up for researchers outside SIGDOC, Phase 0 (docs/designs/open-signup.md).

const PROCEEDINGS_DOI = papers[0].doi;
const DOI = "10.1234/abc.1";
const USER = "8f4e2c1a-0000-4000-8000-000000000001";
const PAGE_ID = "p".repeat(32);

const work = (over = {}) => ({
  id: "https://openalex.org/W100",
  doi: `https://doi.org/${DOI}`,
  title: "Documenting <i>a thing</i> well",
  publication_year: 2025,
  primary_location: { source: { display_name: "Technical Communication Quarterly" } },
  authorships: [
    { author: { id: "https://openalex.org/A1001", display_name: "Ann Example" }, institutions: [{ display_name: "University of Minnesota" }] },
    { author: { id: "https://openalex.org/A1002", display_name: "Bo Second" }, institutions: [] },
    { author: { id: null, display_name: "No Id" }, institutions: [] },
  ],
  ...over,
});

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

const get = (query = {}, method = "GET") => ({ method, query, headers: {} });
const post = (body = {}, { json = true, cookie = "" } = {}) => ({
  method: "POST",
  body,
  query: {},
  headers: { accept: json ? "application/json" : "text/html", cookie, "x-real-ip": "198.51.100.7" },
});

let quiet;
beforeEach(() => {
  quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  // The flag is off unless a test turns it on, whatever the shell has set.
  vi.stubEnv("OPEN_SIGNUP", "");
});
afterEach(() => {
  quiet.mockRestore();
  vi.unstubAllEnvs();
});

describe("the OPEN_SIGNUP flag", () => {
  it("is off unless set to 1, true, on or yes", () => {
    for (const off of [undefined, "", "0", "false", "off", "no", "2"]) expect(openSignupEnabled({ OPEN_SIGNUP: off })).toBe(false);
    for (const on of ["1", "true", "TRUE", "on", " yes "]) expect(openSignupEnabled({ OPEN_SIGNUP: on })).toBe(true);
    expect(openSignupEnabled({})).toBe(false);
  });

  it("reads process.env by default", () => {
    expect(openSignupEnabled()).toBe(false);
    vi.stubEnv("OPEN_SIGNUP", "1");
    expect(openSignupEnabled()).toBe(true);
  });
});

describe("what the find-your-paper box was given", () => {
  it.each([
    ["10.1145/3772063.3841647", "10.1145/3772063.3841647"],
    ["doi:10.1145/3772063.3841647", "10.1145/3772063.3841647"],
    ["https://doi.org/10.1145/3772063.3841647", "10.1145/3772063.3841647"],
    ["http://dx.doi.org/10.1145/3772063.3841647.", "10.1145/3772063.3841647"],
    ["  See https://doi.org/10.1002/ABC.123), thanks ", "10.1002/abc.123"],
  ])("%s is a DOI", (input, doi) => {
    expect(parseWorkInput(input)).toEqual({ kind: "doi", doi });
  });

  it.each([
    ["https://openalex.org/W7222607511", "W7222607511"],
    ["https://openalex.org/works/w7222607511", "W7222607511"],
    ["https://api.openalex.org/works/W7222607511", "W7222607511"],
    ["W7222607511", "W7222607511"],
  ])("%s is an OpenAlex work", (input, id) => {
    expect(parseWorkInput(input)).toEqual({ kind: "id", id });
  });

  it("anything else is words to search for, trimmed and capped", () => {
    expect(parseWorkInput("  Michele   Simmons ")).toEqual({ kind: "query", query: "Michele Simmons" });
    expect(parseWorkInput("x".repeat(500)).query).toHaveLength(200);
    expect(parseWorkInput("   ")).toEqual({ kind: "empty" });
    expect(parseWorkInput(undefined)).toEqual({ kind: "empty" });
  });
});

describe("pickRequest (what the email steps carry)", () => {
  it("needs both a DOI and an OpenAlex author ID", () => {
    expect(pickRequest({ doi: DOI, author_id: "A1001" })).toEqual({ doi: DOI, authorId: "A1001" });
    expect(pickRequest({ doi: [`https://doi.org/${DOI.toUpperCase()}`], author_id: "https://openalex.org/a1001" })).toEqual({
      doi: DOI,
      authorId: "A1001",
    });
    expect(pickRequest({ doi: DOI })).toBeNull();
    expect(pickRequest({ author_id: "A1001" })).toBeNull();
    expect(pickRequest({ doi: DOI, author_id: "Smith" })).toBeNull();
    expect(pickRequest({ doi: "not a doi", author_id: "A1001" })).toBeNull();
    expect(pickRequest({})).toBeNull();
    expect(pickRequest()).toBeNull();
  });

  it("'no paper yet' is later=1", () => {
    expect(pickRequest({ later: "1" })).toEqual({ later: true });
    expect(pickRequest({ later: "0" })).toBeNull();
    expect(normalizeAuthorId("A12")).toBeNull();
  });
});

describe("pickDois", () => {
  it("keeps the proceedings-only behavior", () => {
    expect(pickDois([PROCEEDINGS_DOI, PROCEEDINGS_DOI, "10.9999/not-a-paper", "<script>"])).toEqual([PROCEEDINGS_DOI]);
    expect(pickDois(undefined)).toEqual([]);
    expect(pickDois(PROCEEDINGS_DOI)).toEqual([PROCEEDINGS_DOI]);
    expect(pickDois(DOI)).toEqual([]);
  });

  it("also accepts the one DOI the reader asked about, and nothing else", () => {
    expect(pickDois([DOI, PROCEEDINGS_DOI, "10.9999/other"], undefined, DOI)).toEqual([DOI, PROCEEDINGS_DOI]);
    expect(pickDois(DOI.toUpperCase(), undefined, DOI)).toEqual([DOI]);
    expect(pickDois("10.9999/other", undefined, DOI)).toEqual([]);
    expect(pickDois(DOI, undefined, null)).toEqual([]);
    expect(pickDois(DOI, new Set(), DOI)).toEqual([DOI]);
  });
});

describe("OpenAlex lookups", () => {
  it("reads a work as the pages use it", () => {
    const paper = paperOf(work());
    expect(paper).toEqual({
      id: "W100",
      doi: DOI,
      title: "Documenting a thing well",
      year: 2025,
      venue: "Technical Communication Quarterly",
      authors: [
        { id: "A1001", name: "Ann Example", institution: "University of Minnesota" },
        { id: "A1002", name: "Bo Second", institution: null },
      ],
    });
    expect(venueLabel(paper)).toBe("Technical Communication Quarterly 2025");
    expect(venueLabel({ venue: null, year: 2025 })).toBe("2025");
    expect(venueLabel({ venue: null, year: null })).toBe("");
  });

  it("looks a DOI up by path, escaping what a URL path can't hold, and answers null for a 404", async () => {
    const fetchJson = vi.fn().mockResolvedValue(work());
    await lookupWork({ doi: "10.1002/(sici)1097<4571>;a#b" }, { fetchJson });
    expect(fetchJson.mock.calls[0][0]).toContain("/works/doi:10.1002/(sici)1097%3C4571%3E%3Ba%23b?select=");
    await lookupWork({ id: "W100" }, { fetchJson });
    expect(fetchJson.mock.calls[1][0]).toContain("/works/W100?select=");
    const missing = vi.fn().mockRejectedValue(Object.assign(new Error("OpenAlex 404"), { status: 404 }));
    expect(await lookupWork({ doi: DOI }, { fetchJson: missing })).toBeNull();
    const down = vi.fn().mockRejectedValue(Object.assign(new Error("OpenAlex 500"), { status: 500 }));
    await expect(lookupWork({ doi: DOI }, { fetchJson: down })).rejects.toThrow("OpenAlex 500");
  });

  it("getJson tells callers the status of a failure, and backs off on 429 only", async () => {
    const res = (status) => ({ ok: status < 300, status, statusText: "x", headers: { get: () => "0" }, json: async () => ({ ok: true }) });
    await expect(getJson("https://api.openalex.org/works/W1", { fetchImpl: async () => res(404) })).rejects.toMatchObject({ status: 404 });
    const fetchImpl = vi.fn().mockResolvedValueOnce(res(429)).mockResolvedValueOnce(res(200));
    expect(await getJson("https://api.openalex.org/works", { fetchImpl })).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("a name is searched among the works' author names first, newest first; the title search fills in", async () => {
    const hits = Array.from({ length: 6 }, (_, i) => work({ id: `https://openalex.org/W${200 + i}`, doi: `https://doi.org/10.1/n${i}`, title: `Name hit ${i}` }));
    const fetchJson = vi.fn().mockResolvedValueOnce({ results: hits });
    const found = await searchWorks("Ann  Example", { fetchJson });
    expect(fetchJson).toHaveBeenCalledTimes(1);
    const url = decodeURIComponent(fetchJson.mock.calls[0][0].replace(/\+/g, " "));
    expect(url).toContain('filter=raw_author_name.search:"Ann Example",has_doi:true,type:');
    expect(url).toContain("sort=publication_date:desc");
    expect(found).toHaveLength(6);

    const few = vi.fn().mockResolvedValueOnce({ results: [hits[0]] }).mockResolvedValueOnce({ results: [hits[0], hits[1]] });
    const merged = await searchWorks("Ann Example", { fetchJson: few });
    expect(few).toHaveBeenCalledTimes(2);
    expect(decodeURIComponent(few.mock.calls[1][0].replace(/\+/g, " "))).toContain("search=Ann Example");
    expect(merged.map((p) => p.title)).toEqual(["Name hit 0", "Name hit 1"]);
  });

  it("a long title goes straight to the title search; works without a DOI or title are dropped", async () => {
    const results = [work(), work({ id: "https://openalex.org/W101", doi: null }), work({ id: "https://openalex.org/W102", title: "" }), work()];
    const fetchJson = vi.fn().mockResolvedValue({ results });
    const found = await searchWorks("Documenting a thing well for the people who use it", { fetchJson });
    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(decodeURIComponent(fetchJson.mock.calls[0][0].replace(/\+/g, " "))).toContain("search=Documenting a thing well for the people who use it");
    expect(found.map((p) => p.id)).toEqual(["W100"]);
    expect(await searchWorks("   ", { fetchJson })).toEqual([]);
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });
});

describe("/start", () => {
  // Never the network: a step a test doesn't expect to reach OpenAlex fails loudly.
  const unexpected = async () => {
    throw new Error("unexpected OpenAlex call");
  };
  const run = async (query, deps = {}, method = "GET") => {
    const res = fakeRes();
    await startHandler({ enabled: () => true, search: unexpected, lookup: unexpected, ...deps })(get(query, method), res);
    return res;
  };

  it("answers 404 and calls OpenAlex for nothing while OPEN_SIGNUP is off", async () => {
    const search = vi.fn();
    const lookup = vi.fn();
    const res = fakeRes();
    await startHandler({ search, lookup })(get({ q: "Ann Example" }), res);
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain("There’s nothing at this address.");
    expect(res.body).not.toContain("Find your paper");
    expect(search).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
  });

  it("is noindex and never cached", async () => {
    const res = await run({});
    expect(res.headers["x-robots-tag"]).toBe("noindex");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body).toContain('<meta name="robots" content="noindex">');
  });

  it("shows the search box, with a way in for readers with no paper", async () => {
    const res = await run({});
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain("<h1 class=\"title\">Find your paper</h1>");
    expect(res.body).toContain('<form method="get" action="/start">');
    expect(res.body).toContain('name="q"');
    expect(res.body).toContain("Or paste a DOI, a doi.org link or an OpenAlex work link.");
    expect(res.body).toContain('href="/start?later=1"');
  });

  it("lists matching papers with authors and year; each links to its author list", async () => {
    const found = [paperOf(work()), paperOf(work({ id: "https://openalex.org/W101", doi: "https://doi.org/10.1/b", title: "Second paper", publication_year: null, primary_location: null }))];
    const search = vi.fn().mockResolvedValue(found);
    const res = await run({ q: "Ann Example" }, { search });
    expect(search.mock.calls[0][0]).toBe("Ann Example");
    expect(res.body).toContain('<a href="/start?doi=10.1234%2Fabc.1&amp;q=Ann+Example">Documenting a thing well</a>');
    expect(res.body).toContain("Ann Example, Bo Second · Technical Communication Quarterly 2025");
    expect(res.body).toContain("No venue listed");
    expect(res.body).toContain('value="Ann Example"');
  });

  it("says so when nothing matches, and echoes the search escaped", async () => {
    const res = await run({ q: '<b>"x"</b>' }, { search: vi.fn().mockResolvedValue([]) });
    expect(res.body).toContain("No papers found for “&lt;b&gt;&quot;x&quot;&lt;/b&gt;”.");
    expect(res.body).not.toContain("<b>");
  });

  it.each([
    ["a DOI", `10.1234/abc.1`, { doi: DOI }],
    ["a doi.org link", `https://doi.org/${DOI}`, { doi: DOI }],
    ["an OpenAlex work URL", "https://openalex.org/W7222607511", { id: "W7222607511" }],
  ])("%s skips the search and goes straight to 'Which one are you?'", async (_, q, target) => {
    const search = vi.fn();
    const lookup = vi.fn().mockResolvedValue(work());
    const res = await run({ q }, { search, lookup });
    expect(search).not.toHaveBeenCalled();
    expect(lookup.mock.calls[0][0]).toEqual(target);
    expect(res.body).toContain("Which one are you?");
  });

  it("'Which one are you?' lists the paper's own authorships, with their OpenAlex IDs", async () => {
    const res = await run({ doi: DOI }, { lookup: vi.fn().mockResolvedValue(work()) });
    expect(res.body).toContain('<form method="get" action="/start">');
    expect(res.body).toContain(`<input type="hidden" name="doi" value="${DOI}">`);
    expect(res.body).toContain('<input type="radio" name="author" value="A1001" required>');
    expect(res.body).toContain("Ann Example · University of Minnesota");
    expect(res.body).toContain('<input type="radio" name="author" value="A1002" required>');
    expect(res.body).not.toContain("No Id");
    expect(res.body).toContain("Documenting a thing well");
    expect(res.body).toContain("Technical Communication Quarterly 2025");
  });

  it("'Search again' on the author list returns to the same search", async () => {
    const res = await run({ doi: DOI, q: "Ann Example" }, { lookup: vi.fn().mockResolvedValue(work()) });
    expect(res.body).toContain('<a href="/start?q=Ann+Example">Search again</a>');
  });

  it("picking a name goes on to the email steps, carrying the DOI and the author ID", async () => {
    const lookup = vi.fn().mockResolvedValue(work());
    const res = await run({ doi: DOI, author: "A1001" }, { lookup });
    expect(res.body).toContain("A page of study ideas for Ann Example, built from “Documenting a thing well”.");
    expect(res.body).toContain("It stays private");
    expect(res.body).toContain('action="/api/signup"');
    expect(res.body).toContain(`name="doi" value="${DOI}"`);
    expect(res.body).toContain('name="author_id" value="A1001"');
    expect(res.body).not.toContain('name="author" value');
    expect(res.body).toContain('<script src="/follow.js" defer></script>');
  });

  it("an author ID that isn't on that paper goes back to the list", async () => {
    const res = await run({ doi: DOI, author: "A9999" }, { lookup: vi.fn().mockResolvedValue(work()) });
    expect(res.body).toContain("Pick your name from the list.");
    expect(res.body).not.toContain('name="author_id"');
  });

  it("explains a DOI OpenAlex lacks, a paper with no DOI, and an OpenAlex outage", async () => {
    const missing = await run({ q: `10.1234/none` }, { lookup: vi.fn().mockResolvedValue(null) });
    expect(missing.body).toContain("OpenAlex doesn’t have that paper.");
    const noDoi = await run({ q: "W7222607511" }, { lookup: vi.fn().mockResolvedValue(work({ doi: null })) });
    expect(noDoi.body).toContain("That paper has no DOI");
    const down = await run({ q: "Ann Example" }, { search: vi.fn().mockRejectedValue(new Error("OpenAlex 429")) });
    expect(down.statusCode).toBe(502);
    expect(down.body).toContain("We couldn’t reach OpenAlex just now.");
    expect(down.body).toContain('value="Ann Example"');
  });

  it("'No paper yet?' leads to an email form that only keeps the address", async () => {
    const res = await run({ later: "1" });
    expect(res.body).toContain("Leave your email");
    expect(res.body).toContain('name="later" value="1"');
    expect(res.body).not.toContain('name="doi"');
  });

  it("only takes GET", async () => {
    const res = await run({}, {}, "POST");
    expect(res.statusCode).toBe(405);
    expect(res.headers.allow).toBe("GET, HEAD");
  });

  it("every page works without JS and says nothing about 'free'", () => {
    const paper = paperOf(work());
    const pages = [
      renderStartPage(),
      renderStartPage({ q: "x", error: "unavailable" }),
      renderResultsPage({ q: "x", papers: [paper] }),
      renderResultsPage({ q: "x", papers: [] }),
      renderAuthorPickPage({ paper }),
      renderEmailPage({ paper, author: paper.authors[0] }),
      renderLaterPage(),
      renderStartOffPage(),
      requestedStep({ created: true }),
      requestedStep({ created: false }),
      requestedStep({ later: true }),
    ];
    for (const html of pages) expect(html).not.toMatch(/\bfree\b/i);
    for (const html of pages.slice(0, 5)) expect(html).toMatch(/<form method="get" action="\/start">/);
    expect(authorsLine([{ name: "A" }, { name: "B" }])).toBe("A, B");
    expect(authorsLine(Array.from({ length: 7 }, (_, i) => ({ name: `N${i}` })))).toBe("N0, N1, N2, N3 and 3 more");
  });

  it("a long author list is capped, with a way out", () => {
    const paper = { ...paperOf(work()), authors: Array.from({ length: 80 }, (_, i) => ({ id: `A${1000 + i}`, name: `Author ${i}`, institution: null })) };
    const html = renderAuthorPickPage({ paper });
    expect(html.match(/type="radio"/g)).toHaveLength(60);
    expect(html).toContain("Showing the first 60 of 80 authors.");
    expect(html).toContain("Your name isn’t listed? Write to");
  });
});

describe("the email steps carry a page request", () => {
  it("emailStep and codeStep add the author ID, drop the author checkbox and change the button", () => {
    const request = { authorId: "A1001" };
    const email = emailStep({ dois: [DOI], request });
    expect(email).toContain(`name="doi" value="${DOI}"`);
    expect(email).toContain('name="author_id" value="A1001"');
    expect(email).not.toContain('type="checkbox"');
    expect(email).toContain(">Email me a code<");
    const code = codeStep({ email: "ann@umn.edu", dois: [DOI], request });
    expect(code).toContain(">Make my page<");
    expect(code.match(/name="author_id" value="A1001"/g)).toHaveLength(3); // verify, wrong address, resend
    expect(codeStep({ email: "ann@umn.edu", request: { later: true } })).toContain(">Save my email<");
  });

  it("without a request, the steps are what they were", () => {
    const email = emailStep({ dois: [PROCEEDINGS_DOI] });
    expect(email).toContain('type="checkbox"');
    expect(email).toContain(">Get next week’s<");
    expect(email).not.toContain("author_id");
    expect(codeStep({ email: "ann@umn.edu", dois: [PROCEEDINGS_DOI] })).toContain(">Start weekly briefings<");
  });
});

function fakeStore(overrides = {}) {
  return {
    logCodeRequest: vi.fn().mockResolvedValue({ id: 1, limited: false }),
    markSent: vi.fn().mockResolvedValue(),
    follow: vi.fn().mockResolvedValue(),
    createPageRequest: vi.fn().mockResolvedValue({ id: 7, status: "queued" }),
    ...overrides,
  };
}
const fakeAuth = () => ({
  sendCode: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { success: true } }),
  signIn: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { token: "sess-token", user: { id: USER } } }),
});

describe("POST /api/signup and /api/verify with a page request", () => {
  const body = { email: "ann@umn.edu", doi: [DOI], author_id: "A1001" };

  it("signup carries the DOI and author ID on to the code step", async () => {
    vi.stubEnv("OPEN_SIGNUP", "1");
    const res = fakeRes();
    await signupHandler({ store: () => fakeStore(), auth: () => fakeAuth() })(post(body), res);
    expect(res.statusCode).toBe(200);
    expect(res.json.html).toContain(`name="doi" value="${DOI}"`);
    expect(res.json.html).toContain('name="author_id" value="A1001"');
    expect(res.json.html).toContain(">Make my page<");
  });

  it("without JS the same post gets a full page headed for the request", async () => {
    vi.stubEnv("OPEN_SIGNUP", "1");
    const res = fakeRes();
    await signupHandler({ store: () => fakeStore(), auth: () => fakeAuth() })(post(body, { json: false }), res);
    expect(res.body).toMatch(/^<!doctype html>/);
    expect(res.body).toContain("<title>Find your paper · Afterword</title>");
    expect(res.body).toContain("Make my page");
  });

  it("with the flag off the request fields are ignored: the DOI isn't followed and nothing is carried", async () => {
    const res = fakeRes();
    await signupHandler({ store: () => fakeStore(), auth: () => fakeAuth() })(post(body), res);
    expect(res.json.html).not.toContain("author_id");
    expect(res.json.html).not.toContain(DOI);
    expect(res.json.html).toContain(">Start weekly briefings<");
  });

  it("verify saves the request, follows the paper as its author and says the page is being made", async () => {
    vi.stubEnv("OPEN_SIGNUP", "1");
    const store = fakeStore();
    const res = fakeRes();
    await verifyHandler({ store: () => store, auth: () => fakeAuth() })(post({ ...body, code: "123456" }), res);
    expect(store.follow).toHaveBeenCalledWith(USER, [DOI], true, "ann@umn.edu");
    expect(store.createPageRequest).toHaveBeenCalledWith(USER, { doi: DOI, authorId: "A1001" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["set-cookie"]).toMatch(/^aw_session=sess-token;/);
    expect(res.json.html).toContain("Your page is being made. We’ll email you when it’s ready");
    expect(res.json.html).not.toContain("working-on");
  });

  it("a second request on the same account is kept as it was", async () => {
    vi.stubEnv("OPEN_SIGNUP", "1");
    const store = fakeStore({ createPageRequest: vi.fn().mockResolvedValue(null) });
    const res = fakeRes();
    await verifyHandler({ store: () => store, auth: () => fakeAuth() })(post({ ...body, code: "123456" }), res);
    expect(res.json.html).toContain("You already asked for a page.");
  });

  it("'no paper yet' keeps just the address: no follow, a request with no paper", async () => {
    vi.stubEnv("OPEN_SIGNUP", "1");
    const store = fakeStore();
    const res = fakeRes();
    await verifyHandler({ store: () => store, auth: () => fakeAuth() })(post({ email: "ann@umn.edu", later: "1", code: "123456" }), res);
    expect(store.follow).toHaveBeenCalledWith(USER, [], false, "ann@umn.edu");
    expect(store.createPageRequest).toHaveBeenCalledWith(USER, { later: true });
    expect(res.json.html).toContain("You’re on the list.");
  });

  it("a post with a DOI but no author ID, or a sign-in, makes no request", async () => {
    vi.stubEnv("OPEN_SIGNUP", "1");
    for (const extra of [{ doi: [DOI] }, { ...body, mode: "signin" }]) {
      const store = fakeStore();
      const res = fakeRes();
      await verifyHandler({ store: () => store, auth: () => fakeAuth() })(post({ email: "ann@umn.edu", code: "123456", ...extra }), res);
      expect(store.createPageRequest).not.toHaveBeenCalled();
      expect(store.follow.mock.calls[0][1]).toEqual([]);
    }
  });

  it("with the flag off verify makes no request and follows nothing outside the proceedings", async () => {
    const store = fakeStore();
    const res = fakeRes();
    await verifyHandler({ store: () => store, auth: () => fakeAuth() })(post({ ...body, doi: [DOI, PROCEEDINGS_DOI], code: "123456" }), res);
    expect(store.createPageRequest).not.toHaveBeenCalled();
    expect(store.follow).toHaveBeenCalledWith(USER, [PROCEEDINGS_DOI], false, "ann@umn.edu");
    expect(res.json.html).toContain("First briefing");
  });
});

describe("/account with OPEN_SIGNUP", () => {
  const next = { label: "Monday, Nov 2" };
  const account = { unsubscribed_at: null };
  const render = (over) => renderAccountPage({ email: "ann@umn.edu", account, next, follows: [{ doi: PROCEEDINGS_DOI, is_author: true }], ...over });

  it("with the flag off the page is what it was: no link, no request line", () => {
    const html = render({});
    expect(html).not.toContain("Not at SIGDOC?");
    expect(html).not.toContain("/start");
    expect(html).toContain("Next briefing: Monday, Nov 2, 8am Central");
    expect(html).toContain("You’re an author · SIGDOC 2026");
  });

  it("offers 'Not at SIGDOC?' until a paper is on file", () => {
    expect(render({ openSignup: true })).toContain('<a href="/start">Not at SIGDOC? Find your own paper</a>');
    const later = render({ openSignup: true, request: { doi: null, status: "queued", page_id: PAGE_ID } });
    expect(later).toContain("You’re on the list");
    expect(later).toContain('href="/start"');
    const queued = render({ openSignup: true, request: { doi: DOI, status: "queued", page_id: PAGE_ID } });
    expect(queued).toContain("Your page is being made. We’ll email ann@umn.edu when it’s ready");
    expect(queued).not.toContain('href="/start"');
  });

  it("links the finished page, and reports a failed one", () => {
    const ready = render({ openSignup: true, request: { doi: DOI, status: "ready", page_id: PAGE_ID } });
    expect(ready).toContain(`<a href="/r/${PAGE_ID}">open it</a>`);
    expect(render({ openSignup: true, request: { doi: DOI, status: "failed", page_id: PAGE_ID } })).toContain("We couldn’t make your page.");
  });

  it("a followed paper outside the proceedings shows its DOI, and promises no weekly briefing", () => {
    const html = render({ openSignup: true, follows: [{ doi: DOI, is_author: true }], request: { doi: DOI, status: "queued", page_id: PAGE_ID } });
    expect(html).toContain(`<h2>${DOI}</h2><p class="meta">You’re an author · Your paper</p>`);
    expect(html).not.toContain("Next briefing");
  });

  it("the handler reads the reader's request only with the flag on", async () => {
    const store = {
      sessionUser: vi.fn().mockResolvedValue({ user_id: USER, email: "ann@umn.edu" }),
      account: vi.fn().mockResolvedValue({ account, follows: [] }),
      pageRequest: vi.fn().mockResolvedValue({ doi: DOI, status: "ready", page_id: PAGE_ID }),
    };
    const off = fakeRes();
    await accountHandler({ store: () => store })({ method: "GET", headers: { cookie: "aw_session=t" } }, off);
    expect(store.pageRequest).not.toHaveBeenCalled();
    expect(off.body).not.toContain("open it");
    vi.stubEnv("OPEN_SIGNUP", "1");
    const on = fakeRes();
    await accountHandler({ store: () => store })({ method: "GET", headers: { cookie: "aw_session=t" } }, on);
    expect(store.pageRequest).toHaveBeenCalledWith(USER);
    expect(on.body).toContain(`<a href="/r/${PAGE_ID}">open it</a>`);
  });
});

describe("privacy page", () => {
  it("lists every cookie, including PostHog's, describes session replay, and covers the app and its processors", () => {
    const html = renderPrivacyPage();
    expect(html).toContain('<h2 id="cookies">Cookies and browser storage</h2>');
    expect(html).toContain("<strong>aw_session</strong>");
    expect(html).toContain("<strong>aw_ref</strong>");
    expect(html).toContain("<strong>ph_</strong>");
    expect(html).toContain("We use no advertising cookies");
    expect(html).not.toContain("no analytics cookies");
    expect(html).not.toContain("nothing is collected in your browser");
    expect(html).toContain("session replays");
    expect(html).toContain("<strong>aw_consent</strong>");
    expect(html).toContain("Until you choose <strong>Allow</strong>, PostHog sets no cookie and keeps nothing in your browser, on any page or in the Afterword app.");
    expect(html).toContain('<h2 id="recordings">Session recordings</h2>');
    expect(html).toContain("If you choose <strong>No thanks</strong>, no recording is made and PostHog is not loaded for it.");
    expect(html).toContain('<button type="button" class="link-button" data-consent-reset hidden>Change your choice</button>');
    expect(html).toContain('<h2 id="app">The Afterword app</h2>');
    for (const name of ["Google", "Anthropic", "Paperclip", "PostHog", "Neon", "OpenAI", "Resend", "Vercel"]) {
      expect(html).toContain(`<strong>${name}</strong>`);
    }
    expect(html).toContain("What you type into form fields");
    expect(html).toContain("<title>Privacy and cookies · Afterword</title>");
  });

  it("covers pages made on request only while OPEN_SIGNUP is on", () => {
    expect(renderPrivacyPage()).not.toContain("afterword.fyi/start");
    expect(renderPrivacyPage()).toBe(renderPrivacyPage({ openSignup: false }));
    const on = renderPrivacyPage({ openSignup: true });
    expect(on).toContain("afterword.fyi/start");
    expect(on).toContain("the OpenAlex author ID you picked");
    expect(on).not.toMatch(/\bfree\b/i);
  });
});

describe("page_requests in Postgres", () => {
  function fakeSql(rows = []) {
    const calls = [];
    const sql = async (strings, ...values) => {
      calls.push({ text: strings.join("?").replace(/\s+/g, " ").trim(), values });
      return rows;
    };
    return { sql, calls };
  }

  it("creates one request per account; asking again changes nothing unless it was only an email for later", async () => {
    const created = fakeSql([{ id: "7", status: "queued" }]);
    const store = createStore(created.sql);
    expect(await store.createPageRequest(USER, { doi: DOI, authorId: "A1001", pageId: PAGE_ID })).toEqual({ id: "7", status: "queued" });
    const { text, values } = created.calls[0];
    expect(text).toContain("insert into page_requests (user_id, doi, openalex_author_id, page_id)");
    expect(text).toContain("on conflict (user_id) do update");
    expect(text).toContain("where page_requests.doi is null and excluded.doi is not null");
    expect(values).toEqual([USER, DOI, "A1001", PAGE_ID]);

    const again = createStore(fakeSql([]).sql);
    expect(await again.createPageRequest(USER, { doi: DOI, authorId: "A1001" })).toBeNull();

    const later = fakeSql([{ id: "8", status: "queued" }]);
    await createStore(later.sql).createPageRequest(USER, { later: true });
    expect(later.calls[0].values.slice(0, 3)).toEqual([USER, null, null]);
    expect(later.calls[0].values[3]).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });

  it("reads a request for /account and for the builder's commands, and sets its status", async () => {
    const one = fakeSql([{ id: "7", doi: DOI, status: "queued", page_id: PAGE_ID }]);
    const store = createStore(one.sql);
    expect((await store.pageRequest(USER)).page_id).toBe(PAGE_ID);
    expect(one.calls[0].text).toContain("from page_requests where user_id =");
    await store.requestById(7);
    expect(one.calls[1].text).toContain('left join neon_auth."user" u on u.id::text = r.user_id left join accounts a on a.user_id = r.user_id');
    expect(one.calls[1].text).toContain("coalesce(u.email, a.email) as email");
    expect(await store.setRequestStatus(7, "ready")).toBe(true);
    expect(one.calls[2].text).toContain("update page_requests set status =");
    expect(await createStore(fakeSql([]).sql).setRequestStatus(9, "ready")).toBe(false);
  });

  it("page ids are 32 random URL-safe characters", () => {
    const ids = new Set(Array.from({ length: 50 }, newPageId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });
});

describe("db/migrations/004_page_requests.sql", () => {
  const sql = readFileSync(new URL("../db/migrations/004_page_requests.sql", import.meta.url), "utf8");
  const code = sql.replace(/^\s*--.*$/gm, "");

  it("holds one request per account, with the columns the plan names", () => {
    expect(code).toContain("create table if not exists page_requests (");
    expect(code).toContain('user_id uuid not null unique references neon_auth."user" (id) on delete cascade');
    expect(code).toMatch(/doi text check/);
    expect(code).toMatch(/openalex_author_id text check/);
    expect(code).toContain("topic_ids text[] not null default '{}'");
    expect(code).toContain("status text not null default 'queued' check (status in ('queued', 'ready', 'failed'))");
    expect(code).toContain("created_at timestamptz not null default now()");
    expect(code).toContain("page_id text not null unique");
    expect(code).toContain("check ((doi is null) = (openalex_author_id is null))");
  });

  it("is safe to re-run and splits into statements the way scripts/migrate.js reads them", () => {
    expect(code).not.toMatch(/create (table|index) (?!if not exists)/);
    const statements = code.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean);
    expect(statements).toHaveLength(2);
    expect(statements[1]).toContain("create index if not exists page_requests_status_idx");
  });

  it("matches the DOI and author ID shapes the app accepts", () => {
    expect(code).toContain(String.raw`'^10\.[0-9]{4,9}/[^[:space:]]{1,200}$'`);
    expect(code).toContain("'^A[0-9]{4,12}$'");
    expect(DOI).toMatch(/^10\.[0-9]{4,9}\/[^\s]{1,200}$/);
  });
});
