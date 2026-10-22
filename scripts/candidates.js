import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { PROCEEDINGS_DOI_PREFIX, normalizeDoi } from "../src/authors.js";
import { buildProfiles } from "../src/profile.js";
import { rebuildAbstract } from "./abstracts.js";
import { HISTORY_PATH, getJson, sinceDate } from "./history.js";

// Candidate papers for each author's study ideas, drawn from their history
// instead of title words: recent papers in their top niche topics, the
// related works of their most weighted papers, and recent papers citing
// them. Never their own work or a SIGDOC paper. Written to idea-pool.json
// (gitignored), keyed by slug. Leaves pool.json alone: the reading-list
// fallback (npm run pool / npm run recs) still reads it.
//   npm run candidates                  every author
//   npm run candidates -- --only a,b,c  some slugs, merged into idea-pool.json

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const IDEA_POOL_PATH = path.join(ROOT, "idea-pool.json");
const OPENALEX = "https://api.openalex.org/works";
const TOPICS = 3;
const SEED_WORKS = 5;
const KEYWORDS = 4;
const FIELDS = "id,doi,title,publication_date,abstract_inverted_index,authorships,primary_location";
const TYPES = "article|conference-paper|preprint|book-chapter|review";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const shortId = (id) => String(id ?? "").replace("https://openalex.org/", "");

async function works(filter, perPage = 40, search = null) {
  await sleep(300);
  const params = new URLSearchParams({ filter, "per-page": String(perPage), select: FIELDS });
  // With a search, OpenAlex sorts by relevance; without one, newest first.
  if (search) params.set("search", search);
  else params.set("sort", "publication_date:desc");
  return (await getJson(`${OPENALEX}?${params}`)).results ?? [];
}

export function toCandidate(w, via) {
  return {
    id: shortId(w.id),
    title: clean(w.title),
    abstract: rebuildAbstract(w.abstract_inverted_index),
    date: w.publication_date,
    authors: (w.authorships ?? []).slice(0, 4).map((a) => a.author?.display_name).filter(Boolean),
    authorIds: (w.authorships ?? []).map((a) => shortId(a.author?.id)),
    url: w.doi ?? w.primary_location?.landing_page_url ?? null,
    doi: w.doi ? normalizeDoi(w.doi) : null,
    via,
  };
}

export async function poolFor(profile, today) {
  const recent = sinceDate(today, 1);
  const window = sinceDate(today, 3);
  const base = `has_abstract:true,type:${TYPES}`;
  const out = new Map();
  const add = (w, via) => {
    const c = toCandidate(w, via);
    // Front matter and one-word "papers" ("Colophon", "Storytelling") have no study to build on.
    if (!c.title || c.title.split(" ").length < 3 || String(c.abstract ?? "").split(" ").length < 60) return;
    if (c.doi?.startsWith(PROCEEDINGS_DOI_PREFIX)) return;
    if (c.authorIds.includes(profile.authorId)) return;
    if (!out.has(c.id)) out.set(c.id, c);
  };
  const topicIds = profile.topics.slice(0, TOPICS).map((t) => t.id);
  // The author's rarest-weighted topics, ranked by their own top keywords, so
  // the newest papers in a broad topic don't crowd out the close ones.
  const keywords = profile.tags.filter((t) => t.kind === "keyword").slice(0, KEYWORDS).map((t) => `"${t.name.replace(/"/g, "")}"`);
  if (topicIds.length) (await works(`primary_topic.id:${topicIds.join("|")},from_publication_date:${recent},${base}`, 50, keywords.join(" OR ") || null)).forEach((w) => add(w, "topic"));
  const seeds = [...profile.works].sort((a, b) => b.weight - a.weight).slice(0, SEED_WORKS);
  const related = [...new Set(seeds.flatMap((w) => w.related))].slice(0, 50);
  if (related.length) (await works(`ids.openalex:${related.join("|")},from_publication_date:${window},${base}`, 50)).forEach((w) => add(w, "related"));
  const cited = profile.works.map((w) => w.id).slice(0, 25);
  if (cited.length) (await works(`cites:${cited.join("|")},from_publication_date:${window},${base}`, 40)).forEach((w) => add(w, "cites"));
  return [...out.values()];
}

async function main() {
  const onlyAt = process.argv.indexOf("--only");
  const only = onlyAt > -1 ? new Set(process.argv[onlyAt + 1].split(",")) : null;
  const today = new Date();
  const profiles = buildProfiles(JSON.parse(await readFile(HISTORY_PATH, "utf8")), { today });
  const slugs = Object.keys(profiles).filter((s) => !only || only.has(s));
  // Saved after every author, so a run cut off by the OpenAlex budget can
  // resume with --only on the slugs it hadn't reached.
  let previous = {};
  try {
    previous = JSON.parse(await readFile(IDEA_POOL_PATH, "utf8"));
  } catch {}
  const out = {};
  for (const [i, slug] of slugs.entries()) {
    out[slug] = await poolFor(profiles[slug], today);
    await writeFile(IDEA_POOL_PATH, `${JSON.stringify({ ...previous, ...out }, null, 1)}\n`, "utf8");
    const by = (v) => out[slug].filter((c) => c.via === v).length;
    console.log(`[candidates] ${i + 1}/${slugs.length} ${slug}: ${out[slug].length} (topic ${by("topic")}, related ${by("related")}, cites ${by("cites")})`);
  }
  console.log(`[candidates] wrote ${Object.keys({ ...previous, ...out }).length} authors → ${IDEA_POOL_PATH}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[candidates] Fatal:", err);
    process.exit(1);
  });
}
