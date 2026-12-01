import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import {
  DATA,
  GONE_MESSAGE,
  authorStatus,
  buildAuthorPages,
  escapeHtml,
  firstName,
  contentHash,
  layout,
  REPLAY_SCRIPT,
  pageContent,
  renderAuthorPage,
} from "../src/site.js";
import { labels, mark } from "../scripts/review.js";
import { ROBOTS_TXT, SITEMAP_PATHS, sitemapXml, writeAuthorPages, writeRobotsTxt, writeSitemap } from "../scripts/build-site.js";
import { createHandler } from "../api/author.js";
import { EXPECTED } from "../src/authors.js";
import { renderAccountPage, renderPrivacyPage } from "../src/accountPages.js";
import { renderConnectPage } from "../src/connectPage.js";
import { renderIndexPage } from "../src/indexPage.js";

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

function request(slug, data) {
  const res = fakeRes();
  createHandler({ status: (s) => authorStatus(s, data) })({ query: { slug } }, res);
  return res;
}

// The full cohort, whatever removed.json holds today.
const noneRemoved = { ...DATA, removed: { authors: [], papers: [] } };
const page = (slug) => buildAuthorPages(noneRemoved).pages.find((p) => p.slug === slug).html;
// The page as it reads before an author's ideas exist (every author has them now).
const pageWithoutIdeas = (slug) => buildAuthorPages({ ...DATA, ideas: {} }).pages.find((p) => p.slug === slug).html;

// One removal case built from the real data: Kristen Moore's first paper
// is removed (its three single-paper coauthors lose their only paper),
// and Lisa Melonçon asked for her own page to come down.
const kristen = DATA.slugs.find((e) => e.slug === "kristen-moore");
const withRemovals = {
  ...DATA,
  removed: { authors: ["lisa-meloncon"], papers: [kristen.dois[0]] },
};

describe("frozen slugs → /a/ pages (eng re-review SC1)", () => {
  it.each([
    ["nothing removed", noneRemoved, 0],
    ["one author and one paper removed", withRemovals, 4],
  ])("every slug in slugs.json is a built page or a taken-down entry that returns 410 (%s)", async (_, data, goneCount) => {
    const out = mkdtempSync(path.join(tmpdir(), "afterword-a-"));
    try {
      const { gone } = await writeAuthorPages(out, data);
      expect(DATA.slugs).toHaveLength(EXPECTED.authors);
      expect(gone).toHaveLength(goneCount);
      for (const { slug } of DATA.slugs) {
        const built = existsSync(path.join(out, `${slug}.html`));
        const isGone = gone.includes(slug);
        expect(built !== isGone, `${slug}: built=${built} gone=${isGone}`).toBe(true);
        if (isGone) expect(request(slug, data).statusCode).toBe(410);
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("builds all 98 pages, plus the public authors', when nothing is removed", () => {
    const { pages, gone } = buildAuthorPages(noneRemoved);
    expect(pages).toHaveLength(EXPECTED.authors + DATA.publicAuthors.length);
    expect(gone).toEqual([]);
  });

  it("papers.json covers every DOI in slugs.json", () => {
    const dois = new Set(DATA.papers.map((p) => p.doi));
    expect(DATA.papers).toHaveLength(EXPECTED.works);
    for (const e of DATA.slugs) for (const d of e.dois) expect(dois.has(d), d).toBe(true);
  });
});

describe("removal", () => {
  it("an author on the removed list gets the 410 page", () => {
    const res = request("lisa-meloncon", withRemovals);
    expect(res.statusCode).toBe(410);
    expect(res.body).toContain(GONE_MESSAGE);
    expect(res.headers["x-robots-tag"]).toBe("noindex");
  });

  it("a removed paper disappears from its authors' pages; the others stay listed", () => {
    const { status, papers } = authorStatus("kristen-moore", withRemovals);
    expect(status).toBe("live");
    expect(papers.map((p) => p.doi)).toEqual(kristen.dois.slice(1));
  });

  it("an author whose only paper is removed gets the 410 page", () => {
    const solo = DATA.slugs.find((e) => e.slug === "om-samuel");
    expect(solo.dois).toEqual([kristen.dois[0]]);
    expect(authorStatus("om-samuel", withRemovals).status).toBe("gone");
    expect(request("om-samuel", withRemovals).statusCode).toBe(410);
  });

  it("an unknown slug is a 404, not a 410", () => {
    const res = request("nobody-here", withRemovals);
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain(GONE_MESSAGE);
  });

  it("the footer mailto names the page", () => {
    expect(page("april-l-obrien")).toContain(
      "mailto:hello@afterword.fyi?subject=Remove%20%2Fa%2Fapril-l-obrien&amp;body=Please%20take%20this%20page%20down."
    );
  });
});

describe("author page content", () => {
  it.each([
    ["April L. O’Brien", "April"],
    ["W. Michele Simmons", "Michele"],
    ["H. A. Baker", "H. A. Baker"],
    ["AJ Siegel", "AJ"],
    ["Fátima Gutiérrez Jhong", "Fátima"],
  ])("firstName(%s) → %s", (name, expected) => {
    expect(firstName(name)).toBe(expected);
  });

  it.each([
    ["april-l-obrien", "Hi, April", "April L. O’Brien"],
    ["lisa-meloncon", "Hi, Lisa", "Lisa Melonçon"],
    ["fatima-gutierrez-jhong", "Hi, Fátima", "Fátima Gutiérrez Jhong"],
    ["michaela-moura-kocoglu", "Hi, Michaela", "Michaela Moura–Koçoğlu"],
  ])("%s keeps its accents (%s, %s)", (slug, greeting, name) => {
    const html = page(slug);
    expect(html).toContain(`<h1 class="greeting">${greeting}</h1>`);
    expect(html).toContain(name);
    expect(html).toContain('<meta charset="utf-8">');
  });

  it("a single-paper author gets the paper title as the page title", () => {
    const html = pageWithoutIdeas("april-l-obrien");
    expect(html).toContain(
      '<h2 class="title">Designing for Place: Community Engagement and Environmental Technical Communication</h2>'
    );
    expect(html).toContain("Your reading list is on its way");
  });

  it("Kristen Moore's page lists all 3 papers", () => {
    const html = pageWithoutIdeas("kristen-moore");
    expect(html.match(/<li><h2>/g)).toHaveLength(3);
    expect(html).toContain("<h1 class=\"greeting\">Hi, Kristen</h1>");
    expect(html).toContain("Your reading lists are on their way");
  });

  it("every multi-paper author lists each paper", () => {
    const multi = DATA.slugs.filter((e) => e.dois.length > 1);
    expect(multi).toHaveLength(EXPECTED.multiPaper);
    for (const e of multi) expect(page(e.slug).match(/<li><h2>/g)).toHaveLength(e.dois.length);
  });

  it("escapes titles and names", () => {
    const entry = { name: "Ann <b>Lee</b>", slug: "ann-lee" };
    const html = renderAuthorPage(entry, [
      { doi: "10.1145/x.1", title: `A "Quoted" <script>alert(1)</script> Title`, authors: ["Ann <b>Lee</b>"] },
    ]);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>Lee");
    expect(html).toContain(escapeHtml(`A "Quoted" <script>alert(1)</script> Title`));
  });

  it("shows study ideas keyed by slug, with what they are based on", () => {
    const entry = { name: "Ann Lee", slug: "ann-lee" };
    const papers = [{ doi: "10.1145/x.1", title: "My paper", authors: ["Ann Lee"] }];
    const idea = {
      idea: "Log <how> teachers revise",
      why: "Your teachers pushed back, and Sun’s study shows they keep the final call.",
      paper: { title: "Teachers and automation", authors: ["Xinzhu Sun"], date: "2026-05-01", url: "javascript:alert(1)" },
      builtOn: "My paper",
      youWrote: { kind: "abstract", quote: "teachers pushed back", from: "My paper" },
    };
    const thin = renderAuthorPage(entry, papers, {}, { basis: "sigdoc", worksUsed: 1, ideas: [idea, idea, idea] });
    expect(thin).toContain("Three ideas for your next study");
    expect(thin).toContain('<p class="meta">From your SIGDOC paper.</p>');
    expect(thin).toContain("tell us what you’re working on now");
    expect(thin).toContain("<h3>Log &lt;how&gt; teachers revise</h3>");
    expect(thin).not.toContain("javascript:");
    const full = renderAuthorPage(entry, papers, {}, { basis: "history", worksUsed: 7, ideas: [idea] });
    expect(full).toContain('<p class="meta">From your 7 most recent papers.</p>');
    const none = renderAuthorPage(entry, papers, {}, null);
    expect(none).not.toContain("Three ideas");
    expect(none).toContain("Three new papers matched to your work");
  });

  it("puts each idea on a card: title, the author's own words, one Why line and the paper", () => {
    const entry = { name: "Ann Lee", slug: "ann-lee" };
    const papers = [{ doi: "10.1145/x.1", title: "My paper", authors: ["Ann Lee"] }];
    const idea = (extra) => ({
      idea: "Ask editors how they revise",
      why: "Your editors disagreed, and Lestari’s study adds a way to compare them.",
      paper: { title: "Editing in public", authors: ["Sri Lestari", "M. Zia Al-Ayyubi"], date: "2026-04-27", url: "https://doi.org/10.2/1" },
      builtOn: "My paper",
      youWrote: { kind: "limitation", quote: "editors disagreed", from: "My paper" },
      ...extra,
    });
    const html = renderAuthorPage(entry, papers, {}, {
      basis: "history",
      worksUsed: 3,
      ideas: [
        idea(),
        idea({ youWrote: { kind: "next_step", quote: "study more editors", from: "Older paper" } }),
        idea({ paper: { title: "Solo", authors: ["Rathiulung Elias KC"], date: "2026-09-02", url: "https://doi.org/10.2/3" } }),
      ],
    });
    const cards = html.match(/<ol class="ideas">[\s\S]*?<\/ol>/)[0].split("<li>").slice(1);
    expect(cards).toHaveLength(3);
    expect(cards[0]).toBe(`<h3>Ask editors how they revise</h3>
<p class="quote"><strong>You wrote:</strong> “editors disagreed”</p>
<p><strong>Why:</strong> Your editors disagreed, and Lestari’s study adds a way to compare them.</p>
<p class="source">With <a href="/o/ann-lee/idea/1">Editing in public</a> · Lestari et al., 2026</p></li>
`);
    expect(cards[1]).toContain("<strong>You wrote:</strong> “study more editors”, in “Older paper”</p>");
    expect(cards[2]).toContain('With <a href="/o/ann-lee/idea/3">Solo</a> · KC, 2026</p>');
    expect(html).not.toMatch(/Builds on|Why now|The study\.|The paper behind it|check the papers before/);
    // Reading-list picks keep their ruled list; only the ideas sit on cards.
    expect(html).toContain(".ideas li{padding:16px;background:var(--surface);border:1px solid var(--ruling);border-radius:3px}");
    expect(html).toContain(".ideas li+li{margin-top:12px}");
    expect(html).toContain(".picks li{padding:18px 0;border-top:1px solid var(--ruling)}");
  });

  it("still renders ideas saved in the older headline / study / because shape", () => {
    const entry = { name: "Ann Lee", slug: "ann-lee" };
    const papers = [{ doi: "10.1145/x.1", title: "My paper", authors: ["Ann Lee"] }];
    const old = {
      headline: "Compare meanings across communities",
      study: "You could run workshops.",
      because: "Lestari’s paper makes this timely.",
      paper: { title: "Contextualising fasad", authors: ["Sri Lestari"], date: "2026-04-27", url: "https://doi.org/10.2/1" },
      builtOn: "My paper",
    };
    const html = renderAuthorPage(entry, papers, {}, { basis: "history", worksUsed: 2, ideas: [old, { ...old, youWrote: { kind: "limitation", quote: "a difference across schools", from: "My paper" } }] });
    const cards = html.match(/<ol class="ideas">[\s\S]*?<\/ol>/)[0].split("<li>").slice(1);
    expect(cards[0]).toBe(`<h3>Compare meanings across communities</h3>
<p><strong>Why:</strong> Lestari’s paper makes this timely.</p>
<p class="source">With <a href="/o/ann-lee/idea/1">Contextualising fasad</a> · Lestari, 2026</p></li>
`);
    expect(cards[1]).toContain("<strong>You wrote:</strong> “a difference across schools”</p>");
  });

  it("is noindex, self-hosts the serif and never says free", () => {
    for (const { html } of buildAuthorPages().pages) {
      expect(html).toContain('<meta name="robots" content="noindex">');
      expect(html).toContain('href="/fonts/SourceSerif4-Semibold-latin.woff2"');
    }
    // Paper titles are other people's words ("free text comments" is a research
    // term), so the page copy is checked without ideas and the generated idea
    // text is checked on its own.
    for (const { html } of buildAuthorPages({ ...DATA, ideas: {} }).pages) expect(html).not.toMatch(/\bfree\b/i);
    for (const [slug, entry] of Object.entries(DATA.ideas)) {
      for (const idea of entry.ideas) expect(`${idea.idea ?? idea.headline} ${idea.why ?? idea.because} ${idea.study ?? ""}`, slug).not.toMatch(/\bfree\b/i);
    }
  });
});

describe("provenance label (DESIGN.md, plan D22)", () => {
  const entry = { name: "Ann Lee", slug: "ann-lee", dois: ["10.1145/x.1"] };
  const papers = [{ doi: "10.1145/x.1", title: "My paper", authors: ["Ann Lee"] }];
  const idea = (n) => ({
    idea: `Log revisions for idea ${n}`,
    why: "Sun’s study shows teachers keep the final call.",
    paper: { title: "Teachers and automation", authors: ["Xinzhu Sun"], date: "2026-05-01", url: "https://doi.org/10.2/1" },
    builtOn: "My paper",
    youWrote: { kind: "abstract", quote: "teachers pushed back", from: "My paper" },
  });
  const ideas = { basis: "history", worksUsed: 4, ideas: [idea(1), idea(2), idea(3)] };
  const data = (extra = {}) => ({ ...DATA, abstracts: {}, reviewed: {}, ...extra });
  const pill = (html) => html.match(/<span class="pill">([^<]*)<\/span>/)?.[1];

  it("says not yet checked until the page is read by hand", () => {
    const html = renderAuthorPage(entry, papers, {}, ideas, { data: data() });
    expect(pill(html)).toBe("Not yet checked");
    expect(html).toContain("Ideas from your abstracts");
    expect(html).toContain("<summary>Details</summary>");
    expect(html).toContain("Your papers: your 4 most recent on OpenAlex");
    expect(html).toContain('href="/privacy#how"');
  });

  it("says checked only while the text matches what was read", () => {
    const reviewed = { "ann-lee": contentHash(pageContent(papers, {}, ideas)) };
    expect(pill(renderAuthorPage(entry, papers, {}, ideas, { data: data({ reviewed }) }))).toBe("Checked by Golden Huang");
    const rewritten = { ...ideas, ideas: [idea(1), idea(2), { ...idea(3), why: "Sun’s study suggests surveying editors." }] };
    expect(pill(renderAuthorPage(entry, papers, {}, rewritten, { data: data({ reviewed }) }))).toBe("Not yet checked");
  });

  it("says title only when the ideas rest on a paper with no abstract", () => {
    const abstracts = { "10.1145/x.1": { inputQuality: "title-only" } };
    const thin = { basis: "sigdoc", worksUsed: 1, ideas: [idea(1)] };
    const reviewed = { "ann-lee": contentHash(pageContent(papers, {}, thin)) };
    const html = renderAuthorPage(entry, papers, {}, thin, { data: data({ abstracts, reviewed }) });
    expect(pill(html)).toBe("Title only");
    expect(html).toContain("Ideas from your title");
    expect(html).toContain("It has no abstract, so only the title was used.");
    expect(html).toContain('<p class="meta">From your paper’s title.</p>');
    expect(html).not.toContain("drawn from abstracts");
    // History-based ideas read other abstracts, so the label stays honest about that.
    expect(pill(renderAuthorPage(entry, papers, {}, ideas, { data: data({ abstracts }) }))).toBe("Not yet checked");
  });

  it("shows no label while the page has nothing to check", () => {
    expect(renderAuthorPage(entry, papers, {}, null, { data: data() })).not.toContain('class="pill"');
  });

  it("puts a label on every built page, gray in every state", () => {
    for (const { html } of buildAuthorPages().pages) expect(pill(html)).toMatch(/^(Not yet checked|Checked by Golden Huang|Title only)$/);
    expect(labels().filter((l) => l.state === "title").map((l) => l.slug).sort()).toEqual(
      ["cleopatra-ntombezinhle-mabaso", "durga-bhusal", "iria-lopez", "rofiat-olaitan-bello"],
    );
  });

  it("npm run review marks and unmarks a page by its current text", () => {
    const slug = DATA.slugs.find((e) => DATA.ideas[e.slug]).slug;
    const marked = mark({}, [slug]);
    expect(labels({ ...DATA, reviewed: marked }).find((l) => l.slug === slug).state).toBe("checked");
    expect(mark(marked, [slug], { unmark: true })).toEqual({});
    expect(() => mark({}, ["no-such-author"])).toThrow(/no live author page/);
  });
});

describe("deploy config", () => {
  const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));

  it("serves only public/ and builds the pages first", () => {
    expect(vercel.outputDirectory).toBe("public");
    expect(vercel.buildCommand).toBe("npm run build");
  });

  it("emits robots.txt that keeps crawlers off the /o/ click-logging redirects and nothing else", async () => {
    const out = mkdtempSync(path.join(tmpdir(), "afterword-public-"));
    try {
      await writeRobotsTxt(out);
      const robots = readFileSync(path.join(out, "robots.txt"), "utf8");
      expect(robots).toBe(ROBOTS_TXT);
      expect(robots.split("\n").filter(Boolean)).toEqual(["User-agent: *", "Disallow: /o/", "Disallow: /e/", "Sitemap: https://afterword.fyi/sitemap.xml"]);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
    expect(vercel.rewrites.some((r) => r.source.startsWith("/o/") && r.destination.startsWith("/api/open"))).toBe(true);
  });

  it("emits a sitemap.xml that lists the landing page, /connect and /privacy, on the production origin", async () => {
    const out = mkdtempSync(path.join(tmpdir(), "afterword-public-"));
    try {
      await writeSitemap(out);
      const xml = readFileSync(path.join(out, "sitemap.xml"), "utf8");
      expect(xml).toBe(sitemapXml());
      expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')).toBe(true);
      expect(xml.match(/<loc>[^<]+<\/loc>/g)).toEqual(["<loc>https://afterword.fyi/about</loc>", "<loc>https://afterword.fyi/connect</loc>", "<loc>https://afterword.fyi/privacy</loc>"]);
      expect(SITEMAP_PATHS).toEqual(["/about", "/connect", "/privacy"]);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("lists exactly the pages that are indexable, and every other page stays noindex", async () => {
    const qrSvg = "<svg></svg>";
    const robots = (html) => html.includes('<meta name="robots" content="noindex">');
    const listed = { "/about": renderIndexPage(), "/connect": renderConnectPage({ qrSvg }), "/privacy": renderPrivacyPage() };
    expect(Object.keys(listed)).toEqual(SITEMAP_PATHS);
    for (const [route, html] of Object.entries(listed)) {
      expect(robots(html), route).toBe(false);
      expect(html, route).toContain(`<link rel="canonical" href="https://afterword.fyi${route}">`);
    }
    // Pages left out of the sitemap keep the noindex meta.
    expect(robots(renderAccountPage({ email: "ann@umn.edu", account: null, follows: [], next: { label: "Monday" } }))).toBe(true);
    for (const { html } of buildAuthorPages().pages) expect(robots(html)).toBe(true);
  });

  it("ships the unmodified font with its license", () => {
    const font = readFileSync(new URL("../public/fonts/SourceSerif4-Semibold-latin.woff2", import.meta.url));
    expect(font.subarray(0, 4).toString("latin1")).toBe("wOF2");
    expect(existsSync(new URL("../public/fonts/OFL.txt", import.meta.url))).toBe(true);
  });
});

describe("the link-preview image", () => {
  it("is a committed 1200×630 PNG that every indexable page and the app shell name", () => {
    const png = readFileSync(new URL("../public/og.png", import.meta.url));
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
    const tag = '<meta property="og:image" content="https://afterword.fyi/og.png">';
    for (const html of [renderIndexPage(), renderConnectPage({ qrSvg: "<svg></svg>" }), renderPrivacyPage()]) expect(html).toContain(tag);
    expect(readFileSync(new URL("../app/src/index.html", import.meta.url), "utf8")).toContain(tag);
  });
});

describe("session replay", () => {
  it("every server page loads the PostHog script, and so does the web app", () => {
    expect(layout({ title: "T", body: "<p>x</p>" })).toContain(`<script src="${REPLAY_SCRIPT}" defer></script>`);
    expect(existsSync(path.join("public", REPLAY_SCRIPT))).toBe(true);
    // The app's copy only asks; the app starts PostHog itself (AnalyticsService).
    expect(readFileSync("app/src/index.html", "utf8")).toContain(`<script src="${REPLAY_SCRIPT}" data-posthog="app" defer></script>`);
  });

  it("the script records on the live site but stays off on localhost", () => {
    const js = readFileSync(path.join("public", REPLAY_SCRIPT), "utf8");
    expect(js).toContain('api_host: "https://us.i.posthog.com"');
    expect(js).toMatch(/host === "localhost"/);
    expect(js).not.toMatch(/disable_session_recording:\s*true/);
  });
});

// public/replay.js runs in a browser. Here it runs in a vm with just enough of
// a fake document to see what it does: whether it fetches PostHog's script,
// whether it shows the banner, and what it stores.
class FakeStorage {
  getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; }
  setItem(k, v) { this[k] = String(v); }
  removeItem(k) { delete this[k]; }
}

function fakeElement(tag) {
  const attrs = {};
  return {
    tagName: tag, attrs, hidden: false, removed: false, listeners: {},
    setAttribute(k, v) { attrs[k] = v; },
    getAttribute(k) { return attrs[k] ?? null; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    remove() { this.removed = true; },
  };
}

// appMode: loaded as the web app loads it (data-posthog="app"). posthog: a
// PostHog already on the page, as the cookieless snippet leaves on /about.
function runReplay({ hostname = "afterword.fyi", stored = {}, resetButtons = 0, appMode = false, posthog } = {}) {
  const localStorage = Object.assign(new FakeStorage(), stored);
  const appended = [];
  const fetched = [];
  const docListeners = {};
  const resets = Array.from({ length: resetButtons }, () => ({ hidden: true }));
  const document = {
    cookie: "",
    body: { appendChild: (el) => appended.push(el) },
    head: { appendChild: (el) => appended.push(el) },
    createElement: fakeElement,
    getElementById: (id) => appended.find((el) => el.id === id) ?? null,
    getElementsByTagName: () => [{ parentNode: { insertBefore: (el) => fetched.push(el.src) } }],
    querySelectorAll: () => resets,
    addEventListener: (type, fn) => { docListeners[type] = fn; },
    currentScript: { getAttribute: (name) => (appMode && name === "data-posthog" ? "app" : null) },
  };
  const announced = [];
  const ctx = {
    location: { hostname, reloads: 0, reload() { this.reloads += 1; } },
    document,
    localStorage,
    sessionStorage: new FakeStorage(),
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    dispatchEvent: (event) => announced.push([event.type, event.detail.choice]),
  };
  if (posthog) ctx.posthog = posthog;
  ctx.window = ctx;
  vm.runInNewContext(readFileSync(path.join("public", REPLAY_SCRIPT), "utf8"), ctx);
  const banner = () => appended.find((el) => /^aw-consent\b/.test(el.className ?? "") && !el.removed);
  const press = (value) => banner().listeners.click({ target: { closest: () => ({ getAttribute: () => value }) } });
  const reset = () => docListeners.click({ target: { closest: () => resets[0] } });
  return { ctx, localStorage, fetched, resets, banner, press, reset, announced };
}

describe("replay consent banner", () => {
  it("asks first, and loads nothing from PostHog until someone allows it", () => {
    const run = runReplay();
    expect(run.banner()).toBeTruthy();
    expect(run.banner().innerHTML).toContain('data-consent="yes">Allow</button>');
    expect(run.banner().innerHTML).toContain('data-consent="no">No thanks</button>');
    expect(run.banner().innerHTML).toContain('href="/privacy#cookies"');
    expect(run.fetched).toEqual([]);
    expect(run.ctx.posthog).toBeUndefined();
  });

  it("Allow stores yes, hides the banner and starts PostHog", () => {
    const run = runReplay();
    run.press("yes");
    expect(run.localStorage.getItem("aw_consent")).toBe("yes");
    expect(run.banner()).toBeUndefined();
    expect(run.fetched).toEqual(["https://us-assets.i.posthog.com/static/array.js"]);
    expect(run.ctx.posthog._i[0][0]).toMatch(/^phc_/);
  });

  it("No thanks stores no, hides the banner and loads nothing", () => {
    const run = runReplay();
    run.press("no");
    expect(run.localStorage.getItem("aw_consent")).toBe("no");
    expect(run.banner()).toBeUndefined();
    expect(run.fetched).toEqual([]);
    expect(run.ctx.posthog).toBeUndefined();
    expect(run.announced).toEqual([["aw-consent", "no"]]);
  });

  it("Allow sends consent_allowed once and tells the page", () => {
    const run = runReplay();
    run.press("yes");
    expect(Array.from(run.ctx.posthog, (call) => Array.from(call))).toEqual([["capture", "consent_allowed", { surface: "page" }]]);
    expect(run.announced).toEqual([["aw-consent", "yes"]]);
    // A remembered yes is not a new answer.
    const later = runReplay({ stored: { aw_consent: "yes" } });
    expect(Array.from(later.ctx.posthog)).toEqual([]);
    expect(later.announced).toEqual([]);
  });

  it("in the web app it only asks: the app starts PostHog itself", () => {
    const run = runReplay({ appMode: true, stored: { ph_phc_x_posthog: "{}" } });
    expect(run.banner()).toBeTruthy();
    // PostHog data set before the banner existed is cleared until there is a yes.
    expect(run.localStorage.getItem("ph_phc_x_posthog")).toBeNull();
    run.press("yes");
    expect(run.localStorage.getItem("aw_consent")).toBe("yes");
    expect(run.announced).toEqual([["aw-consent", "yes"]]);
    expect(run.fetched).toEqual([]);
    expect(run.ctx.posthog).toBeUndefined();

    // With a yes the app's own PostHog owns ph_ storage, so nothing is cleared or loaded here.
    const allowed = runReplay({ appMode: true, stored: { aw_consent: "yes", ph_phc_x_posthog: "{}" } });
    expect(allowed.banner()).toBeUndefined();
    expect(allowed.fetched).toEqual([]);
    expect(allowed.localStorage.getItem("ph_phc_x_posthog")).toBe("{}");
  });

  it("does not load a second PostHog where the cookieless snippet already runs", () => {
    const sent = [];
    const run = runReplay({ posthog: { capture: (...call) => sent.push(call) } });
    run.press("yes");
    expect(run.localStorage.getItem("aw_consent")).toBe("yes");
    expect(run.fetched).toEqual([]);
    expect(sent).toEqual([["consent_allowed", { surface: "page" }]]);
  });

  it("remembers the choice on the next page", () => {
    const yes = runReplay({ stored: { aw_consent: "yes" } });
    expect(yes.banner()).toBeUndefined();
    expect(yes.fetched).toHaveLength(1);
    const no = runReplay({ stored: { aw_consent: "no" } });
    expect(no.banner()).toBeUndefined();
    expect(no.fetched).toEqual([]);
  });

  it("Change your choice forgets the answer and PostHog's storage, and asks again", () => {
    const run = runReplay({ stored: { aw_consent: "no", ph_phc_x_posthog: "{}" }, resetButtons: 1 });
    expect(run.resets[0].hidden).toBe(false);
    run.reset();
    expect(run.localStorage.getItem("aw_consent")).toBeNull();
    expect(run.localStorage.getItem("ph_phc_x_posthog")).toBeNull();
    expect(run.banner()).toBeTruthy();
  });

  it("Change your choice after Allow stops PostHog and reloads, so it can't write its cookie back", () => {
    const run = runReplay({ stored: { aw_consent: "yes" }, resetButtons: 1 });
    run.reset();
    expect(run.localStorage.getItem("aw_consent")).toBeNull();
    expect(run.ctx.posthog.map((call) => call[0])).toEqual(["opt_out_capturing", "set_config"]);
    expect(run.ctx.location.reloads).toBe(1);
  });

  it("clears PostHog's leftovers on any page without a yes", () => {
    const run = runReplay({ stored: { aw_consent: "no", ph_phc_x_posthog: "{}", __ph_opt_in_out_phc_x: "0" } });
    expect(Object.keys(run.localStorage)).toEqual(["aw_consent"]);
  });

  it("does nothing on localhost", () => {
    const run = runReplay({ hostname: "localhost" });
    expect(run.banner()).toBeUndefined();
    expect(run.fetched).toEqual([]);
  });
});
