import { mkdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { buildAuthorPages } from "../src/site.js";
import { renderPrivacyPage } from "../src/accountPages.js";

// Vercel build step (vercel.json buildCommand): writes public/a/<slug>.html
// and public/privacy.html.
// public/a/ is generated, never committed. Taken-down authors get no file,
// so /a/<slug> falls through to api/author.js, which answers 410.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function writeAuthorPages(outDir = path.join(ROOT, "public", "a"), data) {
  const { pages, gone } = buildAuthorPages(data);
  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await Promise.all(pages.map((p) => writeFile(path.join(outDir, `${p.slug}.html`), p.html, "utf8")));
  return { pages, gone };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  writeFile(path.join(ROOT, "public", "privacy.html"), renderPrivacyPage(), "utf8")
    .then(() => writeAuthorPages())
    .then(({ pages, gone }) => {
      console.log(`[site] ${pages.length} author pages → public/a/, ${gone.length} taken down`);
    })
    .catch((err) => {
      console.error("[site] Fatal:", err);
      process.exit(1);
    });
}
