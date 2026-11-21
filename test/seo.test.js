import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { INDEXABLE_PAGES, OG_IMAGE, jsonLdText, landingJsonLd, seoHead, sitemapXml } from "../src/seo.js";
import { DESCRIPTION, TITLE, renderIndexPage } from "../src/indexPage.js";
import { CONNECT_DESCRIPTION, renderConnectPage } from "../src/connectPage.js";
import { renderPrivacyPage, renderSignInPage } from "../src/accountPages.js";
import { writeSitemap } from "../scripts/build-site.js";

const jsonLdOf = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);

describe("seoHead", () => {
  const head = seoHead({ path: "/about", title: "A & B", description: "Say “hi” <now>" });

  it("names the production URL as canonical, and escapes text", () => {
    expect(head).toContain('<link rel="canonical" href="https://afterword.fyi/about">');
    expect(head).toContain('<meta name="description" content="Say “hi” &lt;now&gt;">');
    expect(head).toContain('<meta property="og:title" content="A &amp; B">');
  });

  it("gives link previews a large image that exists", () => {
    expect(head).toContain(`<meta property="og:image" content="https://afterword.fyi${OG_IMAGE}">`);
    expect(head).toContain('<meta name="twitter:card" content="summary_large_image">');
    const png = readFileSync(new URL(`../public${OG_IMAGE}`, import.meta.url));
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });

  it("keeps JSON-LD from closing its script tag", () => {
    expect(jsonLdText({ a: "</script><b>" })).toBe('{"a":"\\u003c/script>\\u003cb>"}');
  });
});

describe("indexable pages", () => {
  it("/about has its title, preview tags and structured data, and claims no price", () => {
    const html = renderIndexPage();
    expect(html).toContain(`<meta property="og:title" content="${TITLE}">`);
    expect(html).toContain('<meta property="og:url" content="https://afterword.fyi/about">');
    const ld = jsonLdOf(html);
    expect(ld["@graph"].map((n) => n["@type"])).toEqual(["Organization", "WebSite", "WebApplication"]);
    expect(ld["@graph"][2].description).toBe(DESCRIPTION);
    expect(JSON.stringify(ld)).not.toMatch(/"(offers|price|aggregateRating|review)"/i);
    expect(landingJsonLd({ description: "d", contact: "x@y.z" })["@graph"][0].email).toBe("x@y.z");
  });

  it("/connect and /privacy are indexable, with canonical and description", () => {
    const connect = renderConnectPage({ qrSvg: "<svg></svg>" });
    const privacy = renderPrivacyPage();
    for (const html of [connect, privacy]) expect(html).not.toContain('name="robots"');
    expect(connect).toContain('<link rel="canonical" href="https://afterword.fyi/connect">');
    expect(connect).toContain(`content="${CONNECT_DESCRIPTION}"`);
    expect(privacy).toContain('<link rel="canonical" href="https://afterword.fyi/privacy">');
  });

  it("every other page keeps noindex and gets no canonical", () => {
    const html = renderSignInPage();
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).not.toContain('rel="canonical"');
  });
});

describe("sitemap.xml", () => {
  it("lists exactly the indexable pages at the production origin", async () => {
    const xml = sitemapXml();
    expect([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1])).toEqual(INDEXABLE_PAGES.map((p) => `https://afterword.fyi${p.path}`));
    const out = mkdtempSync(path.join(tmpdir(), "afterword-sitemap-"));
    try {
      await writeSitemap(out);
      expect(readFileSync(path.join(out, "sitemap.xml"), "utf8")).toBe(xml);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe("the web app shell at /", () => {
  it("points crawlers and link previews at /about", () => {
    const html = readFileSync(new URL("../app/src/index.html", import.meta.url), "utf8");
    expect(html).toContain('<link rel="canonical" href="https://afterword.fyi/about">');
    expect(html).toContain('<meta property="og:image" content="https://afterword.fyi/og.png">');
    expect(existsSync(new URL("../public/og.png", import.meta.url))).toBe(true);
  });
});
