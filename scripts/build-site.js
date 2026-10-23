import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { DATA, buildAuthorPages } from "../src/site.js";
import { renderPrivacyPage } from "../src/accountPages.js";
import { openSignupEnabled } from "../src/openSignup.js";
import { buildRequestPages } from "../src/requestPages.js";

// Vercel build step (vercel.json buildCommand): writes public/a/<slug>.html,
// public/privacy.html and public/robots.txt, and public/r/<id>.html for each
// page made on request (requests.json, docs/designs/open-signup.md).
// public/a/ and public/r/ are generated, never committed. Taken-down authors
// get no file, so /a/<slug> falls through to api/author.js, which answers 410.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// /o/ links log a row in `clicks` before redirecting (api/open.js), so
// crawlers stay out of them. Author pages stay crawlable: their noindex
// meta only works if bots can fetch them.
export const ROBOTS_TXT = "User-agent: *\nDisallow: /o/\nDisallow: /e/\n";

export async function writeRobotsTxt(outDir = path.join(ROOT, "public")) {
  await writeFile(path.join(outDir, "robots.txt"), ROBOTS_TXT, "utf8");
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
  writeFile(path.join(ROOT, "public", "privacy.html"), renderPrivacyPage({ openSignup: openSignupEnabled(), connectorRerank: Boolean(process.env.OPENAI_API_KEY) }), "utf8")
    .then(() => writeRobotsTxt())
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
