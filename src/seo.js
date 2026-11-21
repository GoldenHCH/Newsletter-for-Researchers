import { escapeHtml } from "./site.js";
import { PRODUCTION_ORIGIN } from "./oauth.js";

// What search engines and link previews read on the pages we want found:
// /about (the landing page), /connect (how to add the connector) and /privacy.
// Every other server page stays noindex (layout's default): author pages,
// pages made on request, the account and sign-in pages. Each indexable page
// names its production URL as canonical, even when built on a preview, so a
// preview deployment never competes with afterword.fyi.

export const SITE_NAME = "Afterword";

// The share card (1200×630), committed at public/og.png. Rebuild it with
// `node scripts/og-image.js` when the headline changes.
export const OG_IMAGE = "/og.png";
export const OG_IMAGE_ALT = "Afterword: someone already figured out what you’re stuck on.";

// The pages listed in public/sitemap.xml, in the order they matter.
export const INDEXABLE_PAGES = [
  { path: "/about", priority: "1.0" },
  { path: "/connect", priority: "0.8" },
  { path: "/privacy", priority: "0.3" },
];

export const absoluteUrl = (pagePath) => `${PRODUCTION_ORIGIN}${pagePath}`;

// The <head> tags for one indexable page. title is the full <title> text;
// layout() still writes the <title> itself. jsonLd is an optional object (or
// array of objects) written as one application/ld+json script.
export function seoHead({ path: pagePath, title, description, type = "website", jsonLd = null }) {
  const url = absoluteUrl(pagePath);
  const image = absoluteUrl(OG_IMAGE);
  const tags = [
    `<link rel="canonical" href="${url}">`,
    `<meta name="description" content="${escapeHtml(description)}">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:site_name" content="${SITE_NAME}">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${image}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${escapeHtml(OG_IMAGE_ALT)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
    `<meta name="twitter:image" content="${image}">`,
  ];
  if (jsonLd) tags.push(`<script type="application/ld+json">${jsonLdText(jsonLd)}</script>`);
  return tags.join("\n");
}

// JSON inside a <script> must not close the tag early: escape "<" so no
// string in it can spell </script>.
export function jsonLdText(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

// The landing page's structured data: who runs it, the site, and what it is.
// It claims nothing a visitor can't check on the page (no price, no ratings).
export function landingJsonLd({ description, contact }) {
  const org = { "@type": "Organization", "@id": `${PRODUCTION_ORIGIN}/#organization`, name: SITE_NAME, url: PRODUCTION_ORIGIN, logo: absoluteUrl("/favicon.svg"), email: contact };
  return {
    "@context": "https://schema.org",
    "@graph": [
      org,
      { "@type": "WebSite", "@id": `${PRODUCTION_ORIGIN}/#website`, name: SITE_NAME, url: PRODUCTION_ORIGIN, publisher: { "@id": org["@id"] } },
      {
        "@type": "WebApplication",
        name: SITE_NAME,
        url: absoluteUrl("/about"),
        description,
        applicationCategory: "ResearchApplication",
        operatingSystem: "Any",
        publisher: { "@id": org["@id"] },
      },
    ],
  };
}

export function sitemapXml(pages = INDEXABLE_PAGES) {
  const urls = pages.map((p) => `  <url><loc>${absoluteUrl(p.path)}</loc><priority>${p.priority}</priority></url>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}
