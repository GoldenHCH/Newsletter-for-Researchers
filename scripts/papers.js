import { writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { fetchProceedingsWorks, buildAuthors, EXPECTED } from "../src/authors.js";

// Snapshot of the 48 SIGDOC 2026 papers (DOI, full title, authors in byline
// order) for the static site build. Committed so the Vercel build never
// calls OpenAlex. Rerun by hand: npm run papers.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PAPERS_PATH = path.join(ROOT, "papers.json");

async function main() {
  const { works } = buildAuthors(await fetchProceedingsWorks());
  if (works.length !== EXPECTED.works) {
    console.warn(`[papers] WARNING expected ${EXPECTED.works} papers, got ${works.length}`);
  }
  await writeFile(PAPERS_PATH, `${JSON.stringify(works, null, 2)}\n`, "utf8");
  console.log(`[papers] wrote ${works.length} papers → ${PAPERS_PATH}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[papers] Fatal:", err);
    process.exit(1);
  });
}
