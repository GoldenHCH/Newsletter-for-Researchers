import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

// SIGDOC 2026 proceedings → author list → frozen slugs.json.
// Printed cards carry afterword.fyi/a/<slug> forever, so once slugs.json
// exists its entries are never re-minted (eng re-review SC1/D2).

const OPENALEX_ENDPOINT = "https://api.openalex.org/works";
export const PROCEEDINGS_DOI_PREFIX = "10.1145/3772063";
// Editors' Introduction: front matter, not a talk (plan Q5).
export const EXCLUDED_DOIS = new Set(["10.1145/3772063.3841646"]);

export const EXPECTED = { works: 48, authors: 98, multiPaper: 7 };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// AFTERWORD_SLUGS points at another file for dry runs.
export const SLUGS_PATH = process.env.AFTERWORD_SLUGS
  ? path.resolve(process.env.AFTERWORD_SLUGS)
  : path.join(ROOT, "slugs.json");

const APOSTROPHES = /['’‘ʼ]/g;
// Letters NFD can't split into base + combining mark.
const ASCII_FALLBACK = {
  ß: "ss", æ: "ae", Æ: "AE", ø: "o", Ø: "O", ł: "l", Ł: "L", đ: "d", Đ: "D",
  ı: "i", œ: "oe", Œ: "OE", þ: "th", Þ: "TH", ð: "d", Ð: "D",
};

export function slug(name) {
  return String(name)
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x00-\x7f]/g, (ch) => ASCII_FALLBACK[ch] ?? ch)
    .toLowerCase()
    .replace(APOSTROPHES, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function normalizeDoi(doi) {
  return String(doi ?? "")
    .trim()
    .replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")
    .toLowerCase();
}

// The ACM article number, e.g. 3841647 for 10.1145/3772063.3841647.
export function paperNumber(doi) {
  return normalizeDoi(doi).split(".").pop();
}

function cleanTitle(title) {
  return String(title ?? "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Main title before a subtitle colon; the card trims further to fit its line.
export function shortTitle(title) {
  const full = cleanTitle(title);
  const main = full.split(/:\s/)[0].trim();
  return (main || full).replace(/[\s.,;:]+$/, "");
}

export function keepWork(work) {
  const doi = normalizeDoi(work.doi);
  if (!doi.startsWith(`${PROCEEDINGS_DOI_PREFIX}.`)) return false;
  if (work.type === "paratext") return false;
  return !EXCLUDED_DOIS.has(doi);
}

export async function fetchProceedingsWorks({ fetchImpl = fetch } = {}) {
  const works = [];
  let cursor = "*";
  while (cursor) {
    const params = new URLSearchParams({
      filter: `doi_starts_with:${PROCEEDINGS_DOI_PREFIX}`,
      "per-page": "200",
      select: "id,doi,title,display_name,type,authorships",
      cursor,
    });
    const res = await fetchImpl(`${OPENALEX_ENDPOINT}?${params}`);
    if (!res.ok) {
      throw new Error(`OpenAlex ${res.status} ${res.statusText}`);
    }
    const body = await res.json();
    works.push(...(body.results ?? []));
    cursor = body.results?.length ? body.meta?.next_cursor : null;
  }
  return works;
}

// One entry per distinct display name, papers in DOI order.
export function buildAuthors(rawWorks) {
  const works = rawWorks
    .filter(keepWork)
    .map((w) => ({
      doi: normalizeDoi(w.doi),
      title: cleanTitle(w.title ?? w.display_name),
      authors: (w.authorships ?? [])
        .map((a) => a?.author?.display_name?.normalize("NFC").trim())
        .filter(Boolean),
    }))
    .sort((a, b) => a.doi.localeCompare(b.doi));

  const byName = new Map();
  for (const work of works) {
    for (const name of new Set(work.authors)) {
      if (!byName.has(name)) byName.set(name, { name, papers: [] });
      byName.get(name).papers.push({ doi: work.doi, title: work.title });
    }
  }
  return { works, authors: [...byName.values()] };
}

// Frozen entries are kept verbatim; only names missing from them get a slug.
// A collision appends the author's first paper number.
export function assignSlugs(authors, frozen = []) {
  const entries = frozen.map((e) => ({ ...e }));
  const frozenNames = new Set(entries.map((e) => e.name));
  const taken = new Set(entries.map((e) => e.slug));
  const minted = [];

  const fresh = authors
    .filter((a) => !frozenNames.has(a.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const author of fresh) {
    let s = slug(author.name);
    if (!s) throw new Error(`Empty slug for author name ${JSON.stringify(author.name)}`);
    if (taken.has(s)) s = `${s}-${paperNumber(author.papers[0].doi)}`;
    if (taken.has(s)) throw new Error(`Slug collision not resolved by paper number: ${s}`);
    taken.add(s);
    const entry = {
      name: author.name,
      slug: s,
      dois: author.papers.map((p) => p.doi),
      shortTitles: author.papers.map((p) => shortTitle(p.title)),
    };
    entries.push(entry);
    minted.push(entry);
  }

  const current = new Set(authors.map((a) => a.name));
  const missing = entries.filter((e) => !current.has(e.name)).map((e) => e.name);
  entries.sort((a, b) => a.slug.localeCompare(b.slug));
  return { entries, minted, missing };
}

export async function loadSlugs(slugsPath = SLUGS_PATH) {
  if (!existsSync(slugsPath)) return [];
  return JSON.parse(await readFile(slugsPath, "utf8"));
}

export async function saveSlugs(entries, slugsPath = SLUGS_PATH) {
  await writeFile(slugsPath, `${JSON.stringify(entries, null, 2)}\n`, "utf8");
}

async function main(argv) {
  // --from <file>: an OpenAlex /works response (or a bare results array)
  // saved by hand, for machines that can't reach api.openalex.org.
  const fromIdx = argv.indexOf("--from");
  let rawWorks;
  if (fromIdx !== -1) {
    const parsed = JSON.parse(await readFile(argv[fromIdx + 1], "utf8"));
    rawWorks = Array.isArray(parsed) ? parsed : parsed.results;
  } else {
    rawWorks = await fetchProceedingsWorks();
  }

  const { works, authors } = buildAuthors(rawWorks);
  const multiPaper = authors.filter((a) => a.papers.length > 1);
  console.log(
    `[authors] ${rawWorks.length} works fetched, ${works.length} kept, ` +
      `${authors.length} authors, ${multiPaper.length} multi-paper`
  );
  for (const [key, got] of [
    ["works", works.length],
    ["authors", authors.length],
    ["multiPaper", multiPaper.length],
  ]) {
    if (got !== EXPECTED[key]) {
      console.warn(`[authors] WARNING expected ${EXPECTED[key]} ${key}, got ${got}`);
    }
  }

  const frozen = await loadSlugs();
  const { entries, minted, missing } = assignSlugs(authors, frozen);
  for (const name of missing) {
    console.warn(`[authors] WARNING frozen name no longer in OpenAlex (kept): ${name}`);
  }
  if (minted.length) {
    await saveSlugs(entries);
    console.log(
      `[authors] ${frozen.length ? "added" : "wrote"} ${minted.length} slug(s) → ${SLUGS_PATH}`
    );
  } else {
    console.log(`[authors] slugs.json unchanged (${entries.length} entries)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error("[authors] Fatal:", err);
    process.exit(1);
  });
}
