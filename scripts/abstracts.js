import { writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import papers from "../papers.json" with { type: "json" };

// Snapshot of each SIGDOC paper's public abstract (OpenAlex rebuilds it from
// an inverted index), so the recommendation scripts and the Vercel build never
// call OpenAlex. A paper with no abstract is "title-only". Rerun by hand:
// npm run abstracts.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ABSTRACTS_PATH = path.join(ROOT, "abstracts.json");
const ENDPOINT = "https://api.openalex.org/works";

// No abstract runs to thousands of words: a position past MAX_POSITION is bad
// data, and honouring it would make the array below that long.
export const MAX_POSITION = 20_000;

export function rebuildAbstract(index) {
  if (!index) return null;
  const words = [];
  for (const [word, positions] of Object.entries(index)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (Number.isInteger(pos) && pos >= 0 && pos <= MAX_POSITION) words[pos] = word;
    }
  }
  const text = words.filter((w) => w !== undefined).join(" ").trim();
  return text || null;
}

async function fetchBatch(dois, fetchImpl = fetch) {
  const params = new URLSearchParams({
    filter: `doi:${dois.map((d) => `https://doi.org/${d}`).join("|")}`,
    "per-page": "50",
    select: "doi,abstract_inverted_index,keywords",
  });
  const res = await fetchImpl(`${ENDPOINT}?${params}`);
  if (!res.ok) throw new Error(`OpenAlex ${res.status} ${res.statusText}`);
  return (await res.json()).results ?? [];
}

async function main() {
  const dois = papers.map((p) => p.doi);
  const found = new Map();
  for (let i = 0; i < dois.length; i += 25) {
    for (const work of await fetchBatch(dois.slice(i, i + 25))) {
      const keywords = (work.keywords ?? []).filter((k) => k.score >= 0.5).slice(0, 5).map((k) => k.display_name);
      found.set(work.doi.replace(/^https:\/\/doi\.org\//, "").toLowerCase(), { abstract: rebuildAbstract(work.abstract_inverted_index), keywords });
    }
  }
  const out = {};
  for (const doi of dois) {
    const { abstract = null, keywords = [] } = found.get(doi.toLowerCase()) ?? {};
    out[doi] = { inputQuality: abstract ? "abstract" : "title-only", abstract, keywords };
  }
  await writeFile(ABSTRACTS_PATH, `${JSON.stringify(out, null, 2)}\n`, "utf8");
  const titleOnly = dois.filter((d) => !out[d].abstract);
  console.log(`[abstracts] ${dois.length - titleOnly.length} with abstract, ${titleOnly.length} title-only → ${ABSTRACTS_PATH}`);
  if (titleOnly.length) console.log(`[abstracts] title-only: ${titleOnly.join(", ")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[abstracts] Fatal:", err);
    process.exit(1);
  });
}
