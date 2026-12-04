import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { DATA, buildAuthorPages } from "../src/site.js";
import { renderPrivacyPage } from "../src/accountPages.js";
import { openSignupEnabled } from "../src/openSignup.js";
import { buildRequestPages } from "../src/requestPages.js";
import { PRODUCTION_ORIGIN, authorizationServerMetadata, protectedResourceMetadata } from "../src/oauth.js";
import { connectQrSvg, renderConnectPage } from "../src/connectPage.js";
import { renderIndexPage } from "../src/indexPage.js";
import { webAnalyticsSettings, webAnalyticsTag } from "../src/webAnalytics.js";

// Vercel build step (vercel.json buildCommand): writes public/about.html (the
// landing page at /about; / is the web app, scripts/build-app.js), public/a/<slug>.html, public/privacy.html, public/robots.txt and public/sitemap.xml, and public/r/<id>.html for each
// page made on request (requests.json, docs/designs/open-signup.md).
// It also writes the connector's OAuth discovery documents under
// public/.well-known/. public/a/, public/r/ and public/.well-known/ are
// generated, never committed. Taken-down authors
// get no file, so /a/<slug> falls through to api/author.js, which answers 410.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// /o/ links log a row in `clicks` before redirecting (api/open.js), so
// crawlers stay out of them. Author pages stay crawlable: their noindex
// meta only works if bots can fetch them.
export const ROBOTS_TXT = `User-agent: *\nDisallow: /o/\nDisallow: /e/\n\nSitemap: ${PRODUCTION_ORIGIN}/sitemap.xml\n`;

export async function writeRobotsTxt(outDir = path.join(ROOT, "public")) {
  await writeFile(path.join(outDir, "robots.txt"), ROBOTS_TXT, "utf8");
}

// public/sitemap.xml lists the pages search engines should index, which today
// are the landing page, /connect and /privacy: / is the signed-in app, and
// every other page (author, request, account) carries noindex. Add a path here
// when a page is rendered with layout's `indexable: true`. It always names
// https://afterword.fyi, even on a preview.
export const SITEMAP_PATHS = ["/about", "/connect", "/privacy"];

export const sitemapXml = (paths = SITEMAP_PATHS) =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths.map((p) => `<url><loc>${PRODUCTION_ORIGIN}${p}</loc></url>`).join("\n")}\n</urlset>\n`;

export async function writeSitemap(outDir = path.join(ROOT, "public")) {
  await writeFile(path.join(outDir, "sitemap.xml"), sitemapXml(), "utf8");
}

// The origin the discovery documents name, chosen as src/oauth.js
// connectorOrigin chooses it per request: CONNECTOR_ORIGIN, else a preview's
// own host, else https://afterword.fyi. A build can't see the Host header, so
// a preview uses its branch URL (VERCEL_BRANCH_URL, the same across a branch's
// deployments), or the deployment URL when there is no branch URL. A request
// to the deployment's other preview hostname still gets the branch URL's
// metadata, which names a different resource than the one it asked for, so
// connect a preview through its branch URL.
export function discoveryOrigin(env = process.env) {
  if (env.CONNECTOR_ORIGIN) return env.CONNECTOR_ORIGIN.replace(/\/+$/, "");
  const host = env.VERCEL_ENV === "preview" ? env.VERCEL_BRANCH_URL || env.VERCEL_URL : null;
  return host ? `https://${host}` : PRODUCTION_ORIGIN;
}

// The documents /api/mcp?oauth=resource and ?oauth=server answer, as static
// files: Vercel reserves /.well-known, so the vercel.json rewrites to the
// function never apply there. vercel.json's headers give them JSON's
// Content-Type and CORS. Each connector address has its own path-inserted
// resource document (RFC 9728 3.1), because some clients compare the resource
// to the address they connected to exactly. The bare resource address is the
// folder's index.html, and keeps naming /mcp.
export const DISCOVERY_FILES = {
  "oauth-protected-resource/mcp": protectedResourceMetadata,
  "oauth-protected-resource/account/mcp": (origin) => protectedResourceMetadata(origin, "/account/mcp"),
  "oauth-protected-resource/index.html": protectedResourceMetadata,
  "oauth-authorization-server": authorizationServerMetadata,
};

export async function writeDiscovery(outDir = path.join(ROOT, "public", ".well-known"), origin = discoveryOrigin()) {
  await rm(outDir, { recursive: true, force: true });
  await mkdir(path.join(outDir, "oauth-protected-resource", "account"), { recursive: true });
  await Promise.all(Object.entries(DISCOVERY_FILES).map(([file, doc]) => writeFile(path.join(outDir, file), `${JSON.stringify(doc(origin), null, 2)}\n`, "utf8")));
  return origin;
}

// public/connect.html, and public/connect-qr.svg on its own for printing or
// showing on a screen. Both name https://afterword.fyi, even on a preview.
// Both pages carry the PostHog snippet on a production build only
// (src/webAnalytics.js).
export async function writeConnectPage(outDir = path.join(ROOT, "public"), { analytics = webAnalyticsTag() } = {}) {
  const qrSvg = await connectQrSvg();
  await writeFile(path.join(outDir, "connect.html"), renderConnectPage({ qrSvg, analytics }), "utf8");
  await writeFile(path.join(outDir, "connect-qr.svg"), qrSvg, "utf8");
}

// public/about.html: the landing page (src/indexPage.js), served at /about by
// cleanUrls. public/index.html is the web app's, put there by build-app.js.
export async function writeIndexPage(outDir = path.join(ROOT, "public"), { openSignup = openSignupEnabled(), analytics = webAnalyticsTag() } = {}) {
  await writeFile(path.join(outDir, "about.html"), renderIndexPage({ openSignup, analytics }), "utf8");
}

export async function writeAuthorPages(outDir = path.join(ROOT, "public", "a"), data) {
  const { pages, gone } = buildAuthorPages(data);
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await Promise.all(pages.map((p) => writeFile(path.join(outDir, `${p.slug}.html`), p.html, "utf8")));
  return { pages, gone };
}

// public/r/<pageId>.html for each request in requests.json that has its ideas.
// Without requests.json (or with it empty) nothing is read, written or removed,
// so a build with no requests is exactly the build without this step.
export async function writeRequestPages(outDir = path.join(ROOT, "public", "r"), { requests, ideas = DATA.ideas } = {}) {
  if (!requests) {
    try {
      requests = JSON.parse(await readFile(path.join(ROOT, "requests.json"), "utf8"));
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
      requests = {};
    }
  }
  if (!Object.keys(requests).length) return { pages: [], skipped: [] };
  const { pages, skipped } = buildRequestPages({ requests, ideas });
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await Promise.all(pages.map((p) => writeFile(path.join(outDir, `${p.pageId}.html`), p.html, "utf8")));
  return { pages, skipped };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // The privacy page describes this deployment: which services its settings turn on.
  const privacy = renderPrivacyPage({
    openSignup: openSignupEnabled(),
    connectorRerank: Boolean(process.env.OPENAI_API_KEY),
    appSearch: Boolean(process.env.AFTERWORD_API_ORIGIN),
    signupAnalytics: Boolean(process.env.POSTHOG_PROJECT_TOKEN),
    webAnalytics: Boolean(webAnalyticsSettings()),
  });
  writeFile(path.join(ROOT, "public", "privacy.html"), privacy, "utf8")
    .then(() => writeRobotsTxt())
    .then(() => writeSitemap())
    .then(() => writeConnectPage())
    .then(() => writeDiscovery())
    .then((origin) => console.log(`[site] OAuth discovery for ${origin} → public/.well-known/`))
    .then(() => writeIndexPage())
    .then(() => console.log("[site] landing page → public/about.html"))
    .then(() => writeAuthorPages())
    .then(async ({ pages, gone }) => {
      console.log(`[site] ${pages.length} author pages → public/a/, ${gone.length} taken down`);
      const requests = await writeRequestPages();
      if (requests.pages.length || requests.skipped.length) {
        console.log(`[site] ${requests.pages.length} request pages → public/r/, ${requests.skipped.length} not built yet${requests.skipped.length ? ` (${requests.skipped.join(", ")})` : ""}`);
      }
    })
    .catch((err) => {
      console.error("[site] Fatal:", err);
      process.exit(1);
    });
}
