import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createHandler, logOpen, paperId } from "../api/open.js";
import { DATA, buildAuthorPages, openTarget, pageLinks, renderAuthorPage } from "../src/site.js";
import { renderPrivacyPage } from "../src/accountPages.js";

function fakeRes() {
  const headers = {};
  return {
    headers,
    statusCode: 200,
    ended: false,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end() {
      this.ended = true;
    },
  };
}

const known = new Set(["april-l-obrien"]);
const PAPER = "https://doi.org/10.1145/3772318.3791022";
// Idea and pick positions 1-3 exist; anything else is not a link on the page.
const target = (slug, kind, n) => (slug === "april-l-obrien" && ["idea", "pick"].includes(kind) && n <= 3 ? PAPER : null);

const get = (query, method) => ({ method, query: { slug: "april-l-obrien", ...query } });

describe("/o/<slug>/<kind>/<n> paper open route", () => {
  it("logs the open and redirects to the paper", async () => {
    const log = vi.fn().mockResolvedValue();
    const res = fakeRes();
    await createHandler({ known, target, log })(get({ kind: "idea", n: "2" }), res);
    expect(log).toHaveBeenCalledWith({ slug: "april-l-obrien", kind: "idea", position: 2, url: PAPER });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(PAPER);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.ended).toBe(true);
  });

  it("takes the destination from the data, never from the request", async () => {
    const log = vi.fn().mockResolvedValue();
    const seen = vi.fn(target);
    const res = fakeRes();
    const query = { kind: "pick", n: "1", url: "https://evil.example/", to: "https://evil.example/", next: "//evil.example" };
    await createHandler({ known, target: seen, log })(get(query), res);
    expect(seen).toHaveBeenCalledWith("april-l-obrien", "pick", 1);
    expect(res.headers.location).toBe(PAPER);
    expect(log.mock.calls[0][0]).toEqual({ slug: "april-l-obrien", kind: "pick", position: 1, url: PAPER });
  });

  it("logs nothing but the slug, kind, position and paper", async () => {
    const log = vi.fn().mockResolvedValue();
    const req = { ...get({ kind: "idea", n: "1" }), headers: { "user-agent": "Mozilla/5.0", "x-forwarded-for": "203.0.113.9", cookie: "a=b" } };
    await createHandler({ known, target, log })(req, fakeRes());
    expect(Object.keys(log.mock.calls[0][0]).sort()).toEqual(["kind", "position", "slug", "url"]);
  });

  it("still redirects to the paper when the insert fails", async () => {
    const log = vi.fn().mockRejectedValue(new Error("neon down"));
    const res = fakeRes();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await createHandler({ known, target, log })(get({ kind: "pick", n: "3" }), res);
    err.mockRestore();
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(PAPER);
  });

  it("redirects a HEAD request without logging it", async () => {
    const log = vi.fn().mockResolvedValue();
    const res = fakeRes();
    await createHandler({ known, target, log })(get({ kind: "idea", n: "1" }, "HEAD"), res);
    expect(log).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(PAPER);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("logs a GET", async () => {
    const log = vi.fn().mockResolvedValue();
    await createHandler({ known, target, log })(get({ kind: "idea", n: "1" }, "GET"), fakeRes());
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("sends an unknown slug to the index without logging", async () => {
    const log = vi.fn();
    for (const slug of ["nobody-here", "", "../etc", undefined]) {
      const res = fakeRes();
      await createHandler({ known, target, log })({ query: { slug, kind: "idea", n: "1" } }, res);
      expect(res.headers.location).toBe("/about");
    }
    expect(log).not.toHaveBeenCalled();
  });

  it("sends an unknown kind or position back to the author page without logging", async () => {
    const log = vi.fn();
    const bad = [
      { kind: "paper", n: "1" },
      { kind: "constructor", n: "1" },
      { kind: "__proto__", n: "1" },
      { kind: "", n: "1" },
      { kind: undefined, n: "1" },
      { kind: "idea", n: "4" },
      { kind: "idea", n: "0" },
      { kind: "idea", n: "-1" },
      { kind: "idea", n: "01" },
      { kind: "idea", n: "1.5" },
      { kind: "idea", n: "1e1" },
      { kind: "idea", n: " 1" },
      { kind: "idea", n: "abc" },
      { kind: "idea", n: "100" },
      { kind: "idea", n: "" },
      { kind: "idea", n: undefined },
    ];
    for (const query of bad) {
      const res = fakeRes();
      await createHandler({ known, target, log })(get(query), res);
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe("/a/april-l-obrien");
      expect(res.headers["cache-control"]).toBe("no-store");
    }
    expect(log).not.toHaveBeenCalled();
  });

  it("sends the reader to the author page if resolving the target throws", async () => {
    const log = vi.fn();
    const res = fakeRes();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = () => {
      throw new Error("papers.json has no entry");
    };
    await createHandler({ known, target: broken, log })(get({ kind: "idea", n: "1" }), res);
    err.mockRestore();
    expect(res.headers.location).toBe("/a/april-l-obrien");
    expect(log).not.toHaveBeenCalled();
  });

  it("resolves every frozen slug's links from the deployed data by default", async () => {
    const log = vi.fn().mockResolvedValue();
    let opened = 0;
    for (const { slug } of DATA.slugs) {
      const links = pageLinks(slug);
      for (const kind of ["idea", "pick"]) {
        for (const [i, url] of (links?.[kind] ?? []).entries()) {
          const res = fakeRes();
          await createHandler({ log })({ query: { slug, kind, n: String(i + 1) } }, res);
          expect(res.headers.location).toBe(url.startsWith("https://") ? url : `/a/${slug}`);
          opened++;
        }
      }
    }
    expect(opened).toBeGreaterThan(0);
    const [slug] = DATA.slugs.map((e) => e.slug);
    const res = fakeRes();
    await createHandler({ log })({ query: { slug, kind: "idea", n: "99" } }, res);
    expect(res.headers.location).toBe(`/a/${slug}`);
  });
});

describe("paperId", () => {
  it("uses the lowercase DOI for doi.org links and the URL for anything else", () => {
    expect(paperId("https://doi.org/10.1145/3772318.3791726")).toBe("10.1145/3772318.3791726");
    expect(paperId("https://dx.doi.org/10.1016/J.IJHCS.2026.103")).toBe("10.1016/j.ijhcs.2026.103");
    expect(paperId("https://hdl.handle.net/2142/132985")).toBe("https://hdl.handle.net/2142/132985");
    expect(paperId("https://arxiv.org/abs/2601.00001")).toBe("https://arxiv.org/abs/2601.00001");
  });
});

describe("logOpen", () => {
  const env = { DATABASE_URL: "postgres://test" };
  const open = { slug: "april-l-obrien", kind: "idea", position: 2, url: "https://doi.org/10.1145/ABC.1" };

  it("inserts the slug, kind, position and paper as bound parameters", async () => {
    const sql = vi.fn().mockResolvedValue([]);
    const connect = vi.fn(() => sql);
    await logOpen(open, { env, connect });
    expect(connect).toHaveBeenCalledWith("postgres://test");
    const [strings, ...values] = sql.mock.calls[0];
    expect(strings.join("$")).toBe("insert into clicks (slug, kind, position, paper) values ($, $, $, $)");
    expect(values).toEqual(["april-l-obrien", "idea", 2, "10.1145/abc.1"]);
  });

  it("throws when the insert fails or DATABASE_URL is missing", async () => {
    const connect = () => vi.fn().mockRejectedValue(new Error("connection refused"));
    await expect(logOpen(open, { env, connect })).rejects.toThrow("connection refused");
    await expect(logOpen(open, { env: {}, connect })).rejects.toThrow("not set");
  });

  it("gives up on a hung insert so the redirect isn't held", async () => {
    vi.useFakeTimers();
    const connect = () => vi.fn(() => new Promise(() => {}));
    const pending = expect(logOpen(open, { env, connect })).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(1500);
    await pending;
    vi.useRealTimers();
  });
});

describe("tracked links on author pages", () => {
  const paper = (n) => ({ doi: `10.1145/x.${n}`, title: `Paper ${n}`, authors: ["Ann Lee"], date: "2026-06-01" });
  const rec = (title, url) => ({ title, authors: ["A B"], date: "2026-05-01", url, why: "w", summary: "s" });
  const idea = (n, url) => ({
    headline: `Idea ${n}`,
    study: "You could study it.",
    because: "It is timely.",
    paper: { title: `Idea paper ${n}`, authors: ["A B"], date: "2026-05-01", url },
    builtOn: "Paper 1",
  });
  const data = (over = {}) => ({
    slugs: [{ name: "Ann Lee", slug: "ann-lee", dois: ["10.1145/x.1", "10.1145/x.2"] }],
    papers: [paper(1), paper(2)],
    removed: {},
    recs: {
      "10.1145/x.1": [rec("Pick A", "https://doi.org/10.1/a"), rec("Pick B", "https://doi.org/10.1/b"), rec("Pick C", "https://doi.org/10.1/c")],
      "10.1145/x.2": [rec("Pick D", "https://doi.org/10.1/d"), rec("Pick E", "https://doi.org/10.1/e"), rec("Pick F", "https://arxiv.org/abs/f")],
    },
    ideas: {},
    ...over,
  });
  const html = (d) => buildAuthorPages(d).pages.find((p) => p.slug === "ann-lee").html;
  const links = (page, kind) => [...page.matchAll(new RegExp(`<a href="/o/ann-lee/${kind}/(\\d+)">([^<]*)</a>`, "g"))].map((m) => [Number(m[1]), m[2]]);

  it("numbers the picks down the page, across papers, and each number resolves to its own paper", () => {
    const d = data();
    const page = html(d);
    const picks = links(page, "pick");
    expect(picks.map(([n]) => n)).toEqual([1, 2, 3, 4, 5, 6]);
    const urlByTitle = Object.fromEntries(Object.values(d.recs).flat().map((r) => [r.title, r.url]));
    for (const [n, title] of picks) expect(openTarget("ann-lee", "pick", n, d)).toBe(urlByTitle[title]);
    expect(openTarget("ann-lee", "pick", 7, d)).toBeNull();
    expect(openTarget("ann-lee", "pick", 0, d)).toBeNull();
  });

  it("emits no direct paper links for picks, so the redirect is the only way out", () => {
    const page = html(data());
    expect(page).not.toMatch(/href="https?:\/\/(doi\.org|arxiv\.org)/);
    expect(page).toContain('<a href="/o/ann-lee/pick/1">Pick A</a>');
  });

  it("numbers study ideas and links the paper behind each one", () => {
    const d = data({ ideas: { "ann-lee": { basis: "sigdoc", worksUsed: 1, ideas: [idea(1, "https://doi.org/10.2/i1"), idea(2, "https://doi.org/10.2/i2"), idea(3, "https://hdl.handle.net/2142/3")] } } });
    const page = html(d);
    const ideas = links(page, "idea");
    expect(ideas).toEqual([[1, "Idea paper 1"], [2, "Idea paper 2"], [3, "Idea paper 3"]]);
    expect(openTarget("ann-lee", "idea", 3, d)).toBe("https://hdl.handle.net/2142/3");
    expect(page).not.toMatch(/href="https?:\/\//);
  });

  it("shows ideas instead of picks, so there are no pick links to open", () => {
    const d = data({ ideas: { "ann-lee": { basis: "sigdoc", worksUsed: 1, ideas: [idea(1, "https://doi.org/10.2/i1")] } } });
    expect(links(html(d), "pick")).toEqual([]);
    expect(pageLinks("ann-lee", d)).toEqual({ idea: ["https://doi.org/10.2/i1"], pick: [] });
    expect(openTarget("ann-lee", "pick", 1, d)).toBeNull();
  });

  it("leaves a paper's picks out of the numbering when it is taken down", () => {
    const d = data({ removed: { papers: ["10.1145/x.1"] } });
    const picks = links(html(d), "pick");
    expect(picks).toEqual([[1, "Pick D"], [2, "Pick E"], [3, "Pick F"]]);
    expect(openTarget("ann-lee", "pick", 1, d)).toBe("https://doi.org/10.1/d");
  });

  it("has no links to open until every paper on the page has picks", () => {
    const d = data({ recs: { "10.1145/x.1": data().recs["10.1145/x.1"] } });
    expect(links(html(d), "pick")).toEqual([]);
    expect(pageLinks("ann-lee", d)).toEqual({ idea: [], pick: [] });
  });

  it("opens nothing for a taken-down or unknown author", () => {
    expect(pageLinks("ann-lee", data({ removed: { authors: ["ann-lee"] } }))).toBeNull();
    expect(openTarget("ann-lee", "pick", 1, data({ removed: { authors: ["ann-lee"] } }))).toBeNull();
    expect(pageLinks("nobody", data())).toBeNull();
  });

  it("only ever redirects to https", () => {
    const bad = ["javascript:alert(1)", "http://doi.org/10.1/a", "//evil.example", "https:evil", "data:text/html,x", ""];
    for (const url of bad) {
      const d = data({ ideas: { "ann-lee": { basis: "sigdoc", worksUsed: 1, ideas: [idea(1, url)] } } });
      expect(openTarget("ann-lee", "idea", 1, d)).toBeNull();
      expect(html(d)).toContain('href="#"');
      expect(html(d)).not.toContain("/o/ann-lee/idea/1");
    }
    const picks = data({ recs: { ...data().recs, "10.1145/x.1": [rec("Pick A", "http://doi.org/10.1/a"), rec("Pick B", "https://doi.org/10.1/b"), rec("Pick C", "https://doi.org/10.1/c")] } });
    expect(openTarget("ann-lee", "pick", 1, picks)).toBeNull();
    expect(openTarget("ann-lee", "pick", 2, picks)).toBe("https://doi.org/10.1/b");
  });

  it("rejects kinds that are not a list on the page", () => {
    const d = data();
    for (const kind of ["paper", "constructor", "__proto__", "toString", "", undefined, null]) {
      expect(openTarget("ann-lee", kind, 1, d)).toBeNull();
    }
  });

  it("routes every paper link on every built page through /o/, numbered from 1, and each one resolves", () => {
    let seen = 0;
    for (const { slug, html: page } of buildAuthorPages().pages) {
      expect(page).not.toMatch(/href="https?:\/\//);
      const found = { idea: [], pick: [] };
      for (const m of page.matchAll(new RegExp(`href="/o/${slug}/(idea|pick)/(\\d+)"`, "g"))) found[m[1]].push(Number(m[2]));
      const expected = pageLinks(slug);
      for (const kind of ["idea", "pick"]) {
        expect(found[kind]).toEqual(expected[kind].map((_, i) => i + 1).filter((n) => openTarget(slug, kind, n)));
        for (const n of found[kind]) expect(openTarget(slug, kind, n)).toMatch(/^https:\/\//);
        seen += found[kind].length;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe("routing and storage", () => {
  it("vercel.json rewrites /o/:slug/:kind/:n to the open function", () => {
    const { rewrites } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
    expect(rewrites).toContainEqual({ source: "/o/:slug/:kind/:n", destination: "/api/open?slug=:slug&kind=:kind&n=:n" });
  });

  it("the clicks migration is additive and stores no IP, user agent or cookie", () => {
    const sql = readFileSync(new URL("../db/migrations/003_clicks.sql", import.meta.url), "utf8");
    const code = sql.replace(/--.*$/gm, "");
    expect(code).toMatch(/create table if not exists clicks \(/);
    expect(code).toMatch(/create index if not exists clicks_slug_idx on clicks \(slug\);/);
    expect(code).not.toMatch(/\b(drop|alter|truncate|delete|update)\b/i);
    expect(code).not.toMatch(/\b(ip|user_agent|ua|cookie|session|email|user_id)\b/i);
    const columns = [...code.matchAll(/^ {2}(\w+) /gm)].map((m) => m[1]);
    expect(columns).toEqual(["id", "slug", "kind", "position", "paper", "ts"]);
  });
});

describe("privacy page", () => {
  it("says an opened paper is counted by page and position only, and no more than that", () => {
    const html = renderPrivacyPage();
    expect(html).toContain("Opening a recommended paper from an author page is counted by page and position only, with no IP address, user agent or account.");
    expect(html).toContain("the paper it led to and the time");
    expect(html).toContain("Email opens are not tracked.");
    expect(html).not.toMatch(/\bfree\b/i);
  });

  it("keeps the click lines under Click tracking", () => {
    const html = renderPrivacyPage();
    const section = html.split("<h2>Click tracking</h2>")[1].split("<h2")[0];
    expect(section).toContain("Opening a recommended paper");
    expect(section).toContain("Each link in a weekly email goes through afterword.fyi first.");
  });
});

describe("renderAuthorPage without the data files", () => {
  it("keeps a plain href on the tracked link", () => {
    const entry = { name: "Ann Lee", slug: "ann-lee" };
    const papers = [{ doi: "10.1145/x.1", title: "My paper", authors: ["Ann Lee"] }];
    const recs = { "10.1145/x.1": [{ title: "Pick A", authors: ["A B"], date: "2026-05-01", url: "https://doi.org/10.1/a", why: "w", summary: "s" }] };
    const page = renderAuthorPage(entry, papers, recs, null);
    expect(page).toContain('<h3><a href="/o/ann-lee/pick/1">Pick A</a></h3>');
  });
});
