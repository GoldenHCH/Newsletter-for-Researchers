import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DATA, authorStatus } from "../src/site.js";
import { DESCRIPTION, FIND_SCRIPT, HEADLINE, indexEntries, renderIndexPage } from "../src/indexPage.js";
import { writeIndexPage } from "../scripts/build-site.js";
import { EXPECTED } from "../src/authors.js";

const kristen = DATA.slugs.find((e) => e.slug === "kristen-moore");
const withRemovals = { ...DATA, removed: { authors: ["lisa-meloncon"], papers: [kristen.dois[0]] } };
// The full cohort, whatever removed.json holds today.
const noneRemoved = { ...DATA, removed: { authors: [], papers: [] } };

const names = (html) => [...html.matchAll(/<li><h2><a href="\/a\/([^"]+)">([^<]+)<\/a><\/h2>/g)].map((m) => ({ slug: m[1], name: m[2] }));

describe("the index at / (DESIGN.md: Operate, find your paper or name)", () => {
  it("lists every author with a live page once, linking to /a/<slug>, with their short titles", () => {
    const entries = indexEntries(noneRemoved);
    expect(entries).toHaveLength(EXPECTED.authors + DATA.publicAuthors.length);
    expect(new Set(entries.map((e) => e.slug)).size).toBe(entries.length);
    const html = renderIndexPage({ entries });
    const listed = names(html);
    expect(listed).toHaveLength(entries.length);
    for (const entry of DATA.slugs) {
      const { papers } = authorStatus(entry.slug, noneRemoved);
      const item = entries.find((e) => e.slug === entry.slug);
      expect(item.titles).toEqual(papers.map((p) => entry.shortTitles[entry.dois.indexOf(p.doi)]));
      expect(html).toContain(`<a href="/a/${entry.slug}">`);
    }
    const aj = entries.find((e) => e.slug === "aj-siegel");
    expect(aj.titles).toHaveLength(2);
    expect(html).toContain(`<p class="meta">${aj.titles.join(" · ")}</p>`);
  });

  it("sorts by surname, keeping particles with the name", () => {
    const listed = names(renderIndexPage()).map((e) => e.name);
    const at = (name) => listed.indexOf(name);
    expect(at("Swechchha Adhikari")).toBe(0);
    expect(at("Brian Le Lay")).toBeLessThan(at("Lisa Melonçon"));
    expect(at("Brian Le Lay")).toBeGreaterThan(at("Kathryn Lambrecht"));
    expect(at("W. Michele Simmons")).toBeGreaterThan(at("Ghada Seifeddine"));
    expect(at("Zarah C. Moeggenberg")).toBeLessThan(at("Mariam Mohammed"));
    expect(at("H. A. Baker")).toBeGreaterThan(at("Neil Baird"));
  });

  it("shows where a public author's paper appeared, and nothing for SIGDOC 2026", () => {
    const html = renderIndexPage();
    const nathan = DATA.publicAuthors[0];
    expect(html).toContain(`<li><h2><a href="/a/${nathan.slug}">${nathan.name}</a></h2><p class="meta">${nathan.paper.title} · ${nathan.label}</p></li>`);
    expect(html).not.toContain("· SIGDOC 2026</p>");
  });

  it("leaves out taken-down authors and removed papers, like their pages", () => {
    const entries = indexEntries(withRemovals);
    expect(entries).toHaveLength(EXPECTED.authors + DATA.publicAuthors.length - 4);
    expect(entries.find((e) => e.slug === "lisa-meloncon")).toBeUndefined();
    expect(entries.find((e) => e.slug === "kristen-moore").titles).toEqual(kristen.shortTitles.slice(1));
    expect(renderIndexPage({ entries })).not.toContain("lisa-meloncon");
  });

  it("escapes names and titles", () => {
    const html = renderIndexPage({ entries: [{ name: "A <b>&</b>", slug: "a", titles: ['Say "hi" <i>'], label: "X & Y" }] });
    expect(html).toContain('<a href="/a/a">A &lt;b&gt;&amp;&lt;/b&gt;</a>');
    expect(html).toContain("<p class=\"meta\">Say &quot;hi&quot; &lt;i&gt; · X &amp; Y</p>");
    expect(html).toContain("1 author, by surname");
  });

  it("is the one indexable page: headline, description, the find field and its script, no hero copy", () => {
    const html = renderIndexPage({ entries: indexEntries(noneRemoved) });
    expect(html).not.toContain('name="robots"');
    expect(html).toContain(`<meta name="description" content="${DESCRIPTION}">`);
    expect(html).toContain("<title>Afterword</title>");
    expect(html).toContain(`<h1 class="title">${HEADLINE}</h1>`);
    expect(html).toContain('<input class="input" id="find-q" type="search"');
    expect(html).toContain('<label for="find-q">');
    expect(html).toContain(`<script src="${FIND_SCRIPT}" defer></script>`);
    expect(html).toContain(`${EXPECTED.authors + DATA.publicAuthors.length} authors, by surname`);
    expect(html).toContain('<p class="pending" hidden data-find-empty>');
    expect(html).toContain('<a href="/privacy">Privacy</a>');
    expect(html).toContain('<a href="/connect">How to add it to Claude or ChatGPT</a>');
    expect(html).not.toMatch(/\bfree\b|AI-powered|effortless|supercharge/i);
    expect(existsSync(new URL(`../public${FIND_SCRIPT}`, import.meta.url))).toBe(true);
  });

  it("keeps the connector section from the old landing page, after the list, with its copy script", () => {
    const html = renderIndexPage();
    expect(html).toContain("Didn’t publish? Use Afterword in Claude or ChatGPT");
    expect(html).toContain('<code id="address">https://afterword.fyi/mcp</code>');
    expect(html).toContain('<a href="/connect">How to add it to Claude or ChatGPT</a>');
    expect(html).toContain('<a href="#assistant">');
    expect(html).toContain('<script src="/copy.js" defer></script>');
    expect(html.indexOf('id="assistant"')).toBeGreaterThan(html.indexOf("data-find-list"));
  });

  it("offers /start only when open sign-up is on", () => {
    expect(renderIndexPage({ openSignup: true })).toContain('<a href="/start">Find your own paper</a>');
    expect(renderIndexPage()).not.toContain('href="/start"');
  });

  it("the build writes public/index.html, which is never committed", async () => {
    const out = mkdtempSync(path.join(tmpdir(), "afterword-index-"));
    try {
      const entries = await writeIndexPage(out, { data: withRemovals, openSignup: false });
      expect(entries).toHaveLength(EXPECTED.authors + DATA.publicAuthors.length - 4);
      const html = readFileSync(path.join(out, "index.html"), "utf8");
      expect(html).toBe(renderIndexPage({ entries }));
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
    expect(readFileSync(new URL("../.gitignore", import.meta.url), "utf8").split("\n")).toContain("public/index.html");
  });
});
