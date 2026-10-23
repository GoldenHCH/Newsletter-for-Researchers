import dotenv from "dotenv";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import papers from "../papers.json" with { type: "json" };
import slugs from "../slugs.json" with { type: "json" };
import { PROCEEDINGS_DOI_PREFIX, normalizeDoi } from "../src/authors.js";
import { rebuildAbstract } from "./abstracts.js";
import { getJson } from "../src/openalex.js";

// Each SIGDOC author's recent publication history from OpenAlex, for the
// "ideas for your next study" pages. Author IDs come from the SIGDOC papers'
// own authorships (matched by display name per DOI), never from a name
// search. Per author: the newest HISTORY_WORKS works from the last
// HISTORY_YEARS years, always including the SIGDOC paper. Serial requests,
// no email in them. Written to history.json, keyed by slug.
//   npm run history                    every author
//   npm run history -- --only a,b,c    some slugs, merged into history.json

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// OPENALEX_API_KEY (optional, .env or .env.local) lifts the shared daily budget:
// without a key, one IP gets about 1,000 credits a day and a search costs 10.
dotenv.config({ path: path.join(ROOT, ".env") });
dotenv.config({ path: path.join(ROOT, ".env.local") });
export const HISTORY_PATH = path.join(ROOT, "history.json");
export const HISTORY_WORKS = 10;
export const HISTORY_YEARS = 3;
const OPENALEX = "https://api.openalex.org";
export const WORK_FIELDS = "id,doi,title,publication_date,abstract_inverted_index,topics,keywords,authorships,related_works,referenced_works,cited_by_count";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const shortId = (id) => String(id ?? "").replace("https://openalex.org/", "");
const nameKey = (s) => clean(s).normalize("NFC").toLowerCase();
// Research outputs only: OpenAlex also lists datasets and the figures and
// tables of a paper ("Figure 2 from ...") as works of their own.
const TYPES = "article|conference-paper|preprint|book-chapter|book|review|dissertation|report";
// "Figure 2 from …", "Table S1 from …", "Supplementary material from …": one
// short token between the keyword and "from", so "Table-based reasoning from
// scratch" and "Data from the field" stay.
const FRAGMENT = /^(figure|table|data|supplementary)\s+\S{1,20}\s+from\b/i;

// getJson moved to src/openalex.js so the /start search can use it too;
// candidates.js and the tests still import it from here.
export { getJson };

// One work in the shape profile.js reads, seen from one author's side.
export function toHistoryWork(w, authorId) {
  const authorships = w.authorships ?? [];
  const mine = authorships.find((a) => shortId(a.author?.id) === authorId);
  return {
    id: shortId(w.id),
    doi: w.doi ? normalizeDoi(w.doi) : null,
    title: clean(w.title),
    date: w.publication_date,
    abstract: rebuildAbstract(w.abstract_inverted_index),
    topics: (w.topics ?? []).map((t) => ({ id: shortId(t.id), name: t.display_name, score: t.score, field: t.field?.display_name ?? null, subfield: t.subfield?.display_name ?? null })),
    keywords: (w.keywords ?? []).map((k) => ({ name: k.display_name, score: k.score })),
    position: mine?.author_position ?? "middle",
    authorCount: authorships.length,
    coauthors: authorships.map((a) => shortId(a.author?.id)).filter((id) => id && id !== authorId),
    related: (w.related_works ?? []).map(shortId),
    references: (w.referenced_works ?? []).map(shortId),
    citedBy: w.cited_by_count ?? 0,
  };
}

// slug → OpenAlex author ID, from the SIGDOC works' authorships.
export function matchAuthorIds(sigdocWorks, entries) {
  const byDoi = new Map(sigdocWorks.map((w) => [normalizeDoi(w.doi), w]));
  const ids = {};
  const missing = [];
  for (const entry of entries) {
    for (const doi of entry.dois) {
      const hit = (byDoi.get(doi)?.authorships ?? []).find((a) => nameKey(a.author?.display_name) === nameKey(entry.name));
      if (hit?.author?.id) {
        ids[entry.slug] = shortId(hit.author.id);
        break;
      }
    }
    if (!ids[entry.slug]) missing.push(entry.slug);
  }
  return { ids, missing };
}

export function sinceDate(today, years = HISTORY_YEARS) {
  const d = new Date(today);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

// A reader outside SIGDOC (scripts/request.js): the same record as above for
// one author, with the paper they asked about in the SIGDOC paper's role (it
// goes in `sigdocDois`, which profile.js and ideas.js read as the anchor).
// authorId is the one the reader picked from that paper's own authorships.
// `anchor` is that paper as OpenAlex returns it, fetched with WORK_FIELDS.
export async function historyFor({ name, authorId, anchor, today = new Date(), fetchJson = getJson, pause = sleep }) {
  const since = sinceDate(today);
  const { works_count: totalWorks } = await fetchJson(`${OPENALEX}/authors/${authorId}?select=id,works_count`);
  await pause(300);
  const params = new URLSearchParams({
    filter: `author.id:${authorId},from_publication_date:${since},type:${TYPES}`,
    sort: "publication_date:desc",
    "per-page": String(HISTORY_WORKS + 1 + 5),
    select: WORK_FIELDS,
  });
  const recent = (await fetchJson(`${OPENALEX}/works?${params}`)).results ?? [];
  const doi = normalizeDoi(anchor.doi);
  const others = recent
    .filter((w) => w.id !== anchor.id && normalizeDoi(w.doi) !== doi && !FRAGMENT.test(clean(w.title)))
    .slice(0, HISTORY_WORKS - 1);
  const works = [anchor, ...others].map((w) => toHistoryWork(w, authorId)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { name, authorId, totalWorks: totalWorks ?? null, sigdocDois: [doi], since, works };
}

// How many works OpenAlex files under each of these works' topics, for the
// rarity weight. `have` is the topics already counted (history.json `topics`).
export async function topicSizesFor(works, have = {}, fetchJson = getJson) {
  const needed = [...new Set(works.flatMap((w) => w.topics.map((t) => t.id)))].filter((id) => !(id in have));
  const out = {};
  for (let i = 0; i < needed.length; i += 50) {
    const params = new URLSearchParams({ filter: `ids.openalex:${needed.slice(i, i + 50).join("|")}`, "per-page": "50", select: "id,works_count" });
    for (const t of (await fetchJson(`${OPENALEX}/topics?${params}`)).results ?? []) out[shortId(t.id)] = t.works_count;
  }
  return out;
}

async function main() {
  const onlyAt = process.argv.indexOf("--only");
  const only = onlyAt > -1 ? new Set(process.argv[onlyAt + 1].split(",")) : null;
  const entries = slugs.filter((e) => !only || only.has(e.slug));
  const since = sinceDate(new Date());

  const known = new Set(papers.map((p) => p.doi));
  const sigdoc = (
    await getJson(`${OPENALEX}/works?${new URLSearchParams({ filter: `doi_starts_with:${PROCEEDINGS_DOI_PREFIX}`, "per-page": "200", select: WORK_FIELDS })}`)
  ).results.filter((w) => known.has(normalizeDoi(w.doi)));
  const { ids, missing } = matchAuthorIds(sigdoc, entries);
  if (missing.length) console.warn(`[history] no OpenAlex author ID for: ${missing.join(", ")}`);

  // Lifetime works counts, 50 authors per request (for the merged-profile flag).
  const totals = {};
  const allIds = [...new Set(Object.values(ids))];
  for (let i = 0; i < allIds.length; i += 50) {
    const params = new URLSearchParams({ filter: `ids.openalex:${allIds.slice(i, i + 50).join("|")}`, "per-page": "50", select: "id,works_count" });
    for (const a of (await getJson(`${OPENALEX}/authors?${params}`)).results) totals[shortId(a.id)] = a.works_count;
  }

  const out = {};
  for (const [i, entry] of entries.entries()) {
    const authorId = ids[entry.slug];
    if (!authorId) continue;
    await sleep(300);
    const params = new URLSearchParams({
      filter: `author.id:${authorId},from_publication_date:${since},type:${TYPES}`,
      sort: "publication_date:desc",
      "per-page": String(HISTORY_WORKS + entry.dois.length + 5),
      select: WORK_FIELDS,
    });
    const recent = (await getJson(`${OPENALEX}/works?${params}`)).results;
    // The SIGDOC paper(s) always count, then the newest others up to the cap.
    const own = sigdoc.filter((w) => entry.dois.includes(normalizeDoi(w.doi)));
    const ownIds = new Set(own.map((w) => w.id));
    const others = recent.filter((w) => !ownIds.has(w.id) && !FRAGMENT.test(clean(w.title))).slice(0, Math.max(0, HISTORY_WORKS - own.length));
    const works = [...own, ...others].map((w) => toHistoryWork(w, authorId)).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    out[entry.slug] = { name: entry.name, authorId, totalWorks: totals[authorId] ?? null, sigdocDois: entry.dois, since, works };
    console.log(`[history] ${i + 1}/${entries.length} ${entry.slug}: ${works.length} works (${totals[authorId] ?? "?"} lifetime)`);
  }

  let previous = { authors: {}, topics: {} };
  if (only) {
    try {
      previous = JSON.parse(await readFile(HISTORY_PATH, "utf8"));
    } catch {}
  }
  const authors = { ...previous.authors, ...out };

  // How many works OpenAlex files under each topic, for the rarity weight.
  const topics = { ...previous.topics };
  const needed = [...new Set(Object.values(out).flatMap((a) => a.works.flatMap((w) => w.topics.map((t) => t.id))))].filter((id) => !(id in topics));
  for (let i = 0; i < needed.length; i += 50) {
    const params = new URLSearchParams({ filter: `ids.openalex:${needed.slice(i, i + 50).join("|")}`, "per-page": "50", select: "id,works_count" });
    for (const t of (await getJson(`${OPENALEX}/topics?${params}`)).results) topics[shortId(t.id)] = t.works_count;
  }

  await writeFile(HISTORY_PATH, `${JSON.stringify({ authors, topics }, null, 1)}\n`, "utf8");
  console.log(`[history] wrote ${Object.keys(authors).length} authors, ${Object.keys(topics).length} topics → ${HISTORY_PATH}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[history] Fatal:", err);
    process.exit(1);
  });
}
