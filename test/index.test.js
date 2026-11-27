import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DATA } from "../src/site.js";
import { DECK_SCRIPT, DESCRIPTION, EXAMPLES, HEADLINE, TITLE, ownCopy, renderIndexPage } from "../src/indexPage.js";
import { writeIndexPage } from "../scripts/build-site.js";

describe("the landing page at /about", () => {
  it("is the one indexable page: headline, description, no find field", () => {
    const html = renderIndexPage();
    expect(html).not.toContain('name="robots"');
    expect(html).toContain(`<meta name="description" content="${DESCRIPTION}">`);
    expect(html).toContain(`<title>${TITLE}</title>`);
    expect(TITLE.length).toBeLessThanOrEqual(60);
    expect(html).toContain('<link rel="canonical" href="https://afterword.fyi/about">');
    expect(html).toContain('<meta property="og:url" content="https://afterword.fyi/about">');
    expect(html).toContain(`<meta property="og:title" content="${HEADLINE}">`);
    expect(html).toContain(`<meta property="og:description" content="${DESCRIPTION}">`);
    expect(html).toContain('<meta name="twitter:card" content="summary">');
    expect(html).toContain(`<h1 class="display">${HEADLINE}</h1>`);
    expect(html).not.toContain("data-find");
    expect(html).not.toContain("/find.js");
    expect(existsSync(new URL("../public/find.js", import.meta.url))).toBe(false);
  });

  it("has three example ideas to swipe through, with controls its script shows", () => {
    const html = renderIndexPage();
    expect(html.match(/<article class="card"/g)).toHaveLength(3);
    for (const n of [1, 2, 3]) expect(html).toContain(`<span>${n} of 3</span>`);
    expect(html).toContain('class="deck" id="ideas"');
    expect(html).toContain('<div class="deck-nav" hidden data-deck-nav>');
    expect(html.match(/data-deck-dot=/g)).toHaveLength(3);
    expect(html).toContain(`<script src="${DECK_SCRIPT}" defer></script>`);
    expect(existsSync(new URL(`../public${DECK_SCRIPT}`, import.meta.url))).toBe(true);
  });

  it("names no SIGDOC author and links to no author page", () => {
    const html = renderIndexPage({ openSignup: true });
    expect(html).not.toContain('href="/a/');
    for (const entry of [...DATA.slugs, ...DATA.publicAuthors]) expect(html).not.toContain(entry.name);
  });

  it("leads with the connector, and offers /start only when open sign-up is on", () => {
    const on = renderIndexPage({ openSignup: true });
    const off = renderIndexPage();
    for (const html of [on, off]) expect(html).toContain('<a class="button" href="/connect">Use it in Claude or ChatGPT</a>');
    expect(on).toContain('<a class="button ghost" href="/start">Find your paper</a>');
    expect(on).toContain('id="published"');
    expect(off).not.toContain('href="/start"');
    expect(off).not.toContain('id="published"');
  });

  it("positions Afterword as a research coworker, with the bottleneck cards as proof", () => {
    const html = renderIndexPage();
    expect(HEADLINE).toBe("A research coworker that reads the literature, so you don’t miss the paper your work needs.");
    expect(DESCRIPTION).toBe("Tell Afterword what you’re working on. It finds and screens the papers, and each week sends you the ones worth reading, in the order to read them.");
    expect(TITLE).toBe("Afterword · a research coworker that reads the literature");
    expect(html.match(/<span>You’re stuck on<\/span>/g)).toHaveLength(3);
    expect(html).not.toContain("Checked by");
  });

  it("cites a real paper on every example card, linked to arXiv", () => {
    const html = renderIndexPage();
    for (const e of EXAMPLES) {
      expect(e.url).toMatch(/^https:\/\/arxiv\.org\/abs\/\d{4}\.\d{4,5}$/);
      expect(html).toContain(`<a href="${e.url}">${e.cite}</a> got past it:`);
      expect(html).toContain(`<h3>${e.title}</h3>`);
    }
  });

  it("keeps the connector section, with the address to copy and its script", () => {
    const html = renderIndexPage();
    expect(html).toContain('id="assistant"');
    expect(html).toContain('<code id="address">https://afterword.fyi/mcp</code>');
    expect(html).toContain('data-copy="address"');
    expect(html).toContain('<script src="/copy.js" defer></script>');
    expect(html).toContain('<a href="/connect">All the ways to add it</a>');
    expect(html).toContain("claude.ai/customize/connectors?modal=add-custom-connector");
  });

  it("sends the header's Sign in to the app's Google sign-in, not the email account page", () => {
    const html = renderIndexPage();
    expect(html).toContain('<nav class="nav" aria-label="Site"><a href="/connect">Connect</a><a href="/sign-in">Sign in</a></nav>');
    expect(html).not.toContain('<a href="/account">Sign in</a>');
  });

  it("keeps the footer links and the copy rules", () => {
    const html = renderIndexPage();
    expect(html).toContain('<a href="/privacy">Privacy</a>');
    // "Your account" is the newsletter account page and stays at /account.
    expect(html).toContain('<a href="/account">Your account</a>');
    expect(ownCopy(html)).not.toMatch(/\bfree\b|AI-powered|effortless|supercharge/i);
  });

  it("the build writes public/about.html, which is never committed", async () => {
    const out = mkdtempSync(path.join(tmpdir(), "afterword-index-"));
    try {
      await writeIndexPage(out, { openSignup: true });
      expect(readFileSync(path.join(out, "about.html"), "utf8")).toBe(renderIndexPage({ openSignup: true }));
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
    expect(readFileSync(new URL("../.gitignore", import.meta.url), "utf8").split("\n")).toContain("public/about.html");
  });
});
