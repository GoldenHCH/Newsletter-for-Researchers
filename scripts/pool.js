import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { XMLParser } from "fast-xml-parser";
import papers from "../papers.json" with { type: "json" };
import abstracts from "../abstracts.json" with { type: "json" };
import { PROCEEDINGS_DOI_PREFIX } from "../src/authors.js";
import { rebuildAbstract } from "./abstracts.js";

// Candidate pool for the "three papers to read next" lists: for each SIGDOC
// paper, search OpenAlex and arXiv on its title and keep recent papers that
// have an abstract. Deduplicated across searches and never includes a SIGDOC
// paper. Written to pool.json (gitignored: it is only an input to ranking).
// Rerun by hand: npm run pool.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const POOL_PATH = path.join(ROOT, "pool.json");
const SINCE = "2026-01-01";
const OPENALEX = "https://api.openalex.org/works";
const ARXIV = "http://export.arxiv.org/api/query";
const ARXIV_DELAY_MS = 3500;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const queryText = (title) => clean(title).replace(/[:?"'’]/g, " ");

export function poolKey(c) {
  return clean(c.title).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// OpenAlex answers 429 when called quickly: wait and retry, then give up loudly.
async function getWithRetry(url, tries = 5) {
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(url);
    if (res.status !== 429 || attempt === tries) return res;
    await sleep(2000 * attempt);
  }
}

async function openAlex(query) {
  const params = new URLSearchParams({
    search: queryText(query),
    filter: `from_publication_date:${SINCE},has_abstract:true`,
    "per-page": "25",
    select: "doi,title,publication_date,abstract_inverted_index,authorships,primary_location",
  });
  const res = await getWithRetry(`${OPENALEX}?${params}`);
  if (!res.ok) throw new Error(`OpenAlex ${res.status} ${res.statusText}`);
  return ((await res.json()).results ?? []).map((w) => ({
    source: "openalex",
    title: clean(w.title),
    abstract: rebuildAbstract(w.abstract_inverted_index),
    date: w.publication_date,
    authors: (w.authorships ?? []).slice(0, 4).map((a) => a.author?.display_name).filter(Boolean),
    url: w.doi ?? w.primary_location?.landing_page_url ?? null,
    doi: w.doi ? w.doi.replace(/^https:\/\/doi\.org\//, "").toLowerCase() : null,
  }));
}

async function arxiv(title) {
  const params = new URLSearchParams({
    search_query: `all:${queryText(title).split(" ").filter((w) => w.length > 3).slice(0, 6).join(" OR all:")}`,
    max_results: "30",
    sortBy: "relevance",
  });
  const res = await fetch(`${ARXIV}?${params.toString().replace(/%3A/g, ":")}`);
  if (!res.ok) throw new Error(`arXiv ${res.status} ${res.statusText}`);
  const feed = new XMLParser({ ignoreAttributes: false }).parse(await res.text()).feed;
  const entries = [].concat(feed?.entry ?? []);
  return entries
    .filter((e) => String(e.published).slice(0, 10) >= SINCE)
    .map((e) => ({
      source: "arxiv",
      title: clean(e.title),
      abstract: clean(e.summary),
      date: String(e.published).slice(0, 10),
      authors: [].concat(e.author ?? []).slice(0, 4).map((a) => clean(a.name)),
      url: String(e.id).replace(/v\d+$/, "").replace("http://", "https://"),
      doi: null,
    }));
}

async function main() {
  const pool = new Map();
  const add = (c) => {
    if (!c.title || !c.abstract) return;
    if (c.doi?.startsWith(PROCEEDINGS_DOI_PREFIX.toLowerCase())) return;
    const key = poolKey(c);
    if (!pool.has(key)) pool.set(key, c);
  };
  for (const [i, paper] of papers.entries()) {
    // The title, then the paper's own OpenAlex keywords, on both sources.
    const keywords = (abstracts[paper.doi]?.keywords ?? []).join(" ");
    for (const query of [paper.title, keywords].filter(Boolean)) {
      try {
        await sleep(500);
        (await openAlex(query)).forEach(add);
      } catch (err) {
        console.warn(`[pool] openalex failed for ${paper.doi}: ${err.message}`);
      }
      await sleep(ARXIV_DELAY_MS);
      try {
        (await arxiv(query)).forEach(add);
      } catch (err) {
        console.warn(`[pool] arxiv failed for ${paper.doi}: ${err.message}`);
      }
    }
    console.log(`[pool] ${i + 1}/${papers.length} → ${pool.size} candidates`);
  }
  await writeFile(POOL_PATH, `${JSON.stringify([...pool.values()], null, 1)}\n`, "utf8");
  console.log(`[pool] wrote ${pool.size} candidates → ${POOL_PATH}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[pool] Fatal:", err);
    process.exit(1);
  });
}
