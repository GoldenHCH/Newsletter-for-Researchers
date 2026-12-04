import { neon } from "@neondatabase/serverless";
import config from "../config.json" with { type: "json" };
import { rebuildAbstract } from "../scripts/abstracts.js";
import { hash } from "./accounts.js";
import { normalizeDoi } from "./authors.js";
import { cosine, embedTexts } from "./embed.js";
import { getJson } from "./openalex.js";
import { contentWords } from "./text.js";

// Afterword as a connector in Claude and ChatGPT, Phase 0
// (docs/designs/reader-work-connector.md): find_papers, with no sign-in.
// An OpenAlex works search over the last three years, re-ranked by embedding
// similarity to the reader's words when OPENAI_API_KEY is set. No model
// writes anything on our side: the reader's assistant explains the fit.
// Each call is logged as the tool name, a SHA-256 hash of the caller and of
// the IP (src/callers.js says who the caller is) and the time
// (db/migrations/007_mcp_calls.sql), for the rate limit and the Phase 1 count.
// The words themselves are never stored and never logged.

const OPENALEX = "https://api.openalex.org/works";
export const ABOUT_MIN = 3;
export const ABOUT_MAX = 500;
export const RESULTS = 5;
export const POOL = 25;
export const YEARS = 3;
export const CALLS_PER_HOUR = 10;
export const PURGE_EVERY = 20; // calls, on average, between purges of rows past 15 days
export const ABSTRACT_WORDS = 60;
// Up to ten words of the reader's text go to OpenAlex, never the whole text,
// as in the weekly send (src/send.js).
const SEARCH_WORDS = 10;
const EMBED_WORDS = 300;
const OPENALEX_TIMEOUT_MS = 8000;
// One wait on a 429 is capped here: a reader in a chat can't sit through the
// minute OpenAlex sometimes asks for.
const OPENALEX_WAIT_MS = 3000;
export const EMBED_TIMEOUT_MS = 8000;
const FIELDS = "id,doi,title,publication_year,authorships,abstract_inverted_index";
// Research outputs only, as in scripts/history.js.
const TYPES = "article|conference-paper|preprint|book-chapter|book|review|dissertation|report";
// "Figure 2 from …", "Table S1 from …", "Supplementary material from …": one
// short token between the keyword and "from", so "Table-based reasoning from
// scratch" and "Data from the field" stay. As in scripts/history.js.
const FRAGMENT = /^(figure|table|data|supplementary)\s+\S{1,20}\s+from\b/i;
const DOI_SHAPE = /^10\.[0-9]{4,9}\/\S+$/;

const clean = (s) => String(s ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
// DOIs hold characters a URL path can't ("<", ";", "#"); "/" and ":" stay.
const pathSafe = (s) => s.replace(/[^A-Za-z0-9\-._~:/()]/g, (c) => encodeURIComponent(c));

// Rejects with code "TIMEOUT", so a caller can tell a slow answer from a broken one.
export function withTimeout(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`${what} timed out after ${ms}ms`), { code: "TIMEOUT" })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// What goes to OpenAlex: the content words of the weekly send (src/text.js),
// plus the two-letter acronyms it drops as too short (AI, UX, VR), at most ten.
export function searchWords(about) {
  const acronyms = (String(about).match(/\b[A-Z]{2}\b/g) ?? []).map((w) => w.toLowerCase());
  return [...new Set([...acronyms, ...contentWords(about)])].slice(0, SEARCH_WORDS);
}

// The reader's words, or why they can't be searched, in plain words.
export function checkAbout(value) {
  const about = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (about.length < ABOUT_MIN) return { error: "Say what the user is stuck on or asking about, in at least 3 characters." };
  if (about.length > ABOUT_MAX) return { error: `That is ${about.length} characters. Keep it to ${ABOUT_MAX}: the problem in a sentence or two.` };
  if (!searchWords(about).length) return { error: "Name the topic, the method or the question in a few more words." };
  return { about };
}

// As in scripts/history.js.
export function sinceDate(today, years = YEARS) {
  const d = new Date(today);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

// OpenAlex sorts a search by relevance. A few spare results cover the works
// toPaper drops.
export function searchUrl(search, today = new Date()) {
  const params = new URLSearchParams({
    search,
    filter: `from_publication_date:${sinceDate(today)},has_doi:true,has_abstract:true,type:${TYPES}`,
    "per-page": String(POOL + 5),
    select: FIELDS,
  });
  return `${OPENALEX}?${params}`;
}

// One OpenAlex work as find_papers returns it, or null without a title, for a
// figure or table listed as a work, or without a DOI (no https link to give).
export function toPaper(work) {
  const title = clean(work.title);
  const doi = normalizeDoi(work.doi);
  if (!title || FRAGMENT.test(title) || !DOI_SHAPE.test(doi)) return null;
  const names = (work.authorships ?? []).map((a) => clean(a.author?.display_name)).filter(Boolean);
  return {
    title,
    authors: names.length > 3 ? `${names.slice(0, 3).join(", ")} et al.` : names.join(", "),
    year: work.publication_year ?? null,
    url: `https://doi.org/${pathSafe(doi)}`,
    abstract: rebuildAbstract(work.abstract_inverted_index),
  };
}

export function firstWords(text, n = ABSTRACT_WORDS) {
  const words = clean(text).split(" ").filter(Boolean);
  return words.length > n ? `${words.slice(0, n).join(" ")}…` : words.join(" ");
}

// The pool sorted by closeness to the reader's words: one embeddings call
// for the words and each paper's title and abstract.
export async function rerank(about, pool, embed) {
  const texts = pool.map((p) => clean(`${p.title}. ${p.abstract ?? ""}`).split(" ").slice(0, EMBED_WORDS).join(" "));
  const [target, ...vectors] = await embed([about, ...texts]);
  return pool
    .map((p, i) => ({ p, score: cosine(target, vectors[i]) }))
    .sort((a, b) => b.score - a.score)
    .map(({ p }) => p);
}

// Embeddings only when OPENAI_API_KEY is set; otherwise OpenAlex's order. The
// call gives up when the re-rank does, with no retries, so a slow answer
// stops costing tokens once it's no longer wanted.
export function defaultEmbed(env = process.env) {
  return env.OPENAI_API_KEY ? (texts) => embedTexts(texts, { model: config.embeddingModel, timeoutMs: EMBED_TIMEOUT_MS, maxRetries: 0 }) : null;
}

export const fetchOpenAlex = (url) =>
  getJson(url, { tries: 2, maxWaitMs: OPENALEX_WAIT_MS, fetchImpl: (u) => fetch(u, { signal: AbortSignal.timeout(OPENALEX_TIMEOUT_MS) }) });

// The five papers for `about` (already passed through checkAbout). A failed
// or slow re-rank falls back to OpenAlex's order; a failed first search throws.
export async function findPapers(about, { fetchJson = fetchOpenAlex, embed = defaultEmbed(), today = new Date() } = {}) {
  const words = searchWords(about);
  const pool = [];
  const titles = new Set();
  const add = (works) => {
    for (const paper of (works ?? []).map(toPaper)) {
      const key = paper?.title.toLowerCase();
      if (!paper || titles.has(key) || pool.length >= POOL) continue;
      titles.add(key);
      pool.push(paper);
    }
  };
  add((await fetchJson(searchUrl(words.join(" "), today)))?.results);
  // A long, specific text can match too little with all its words: then any
  // of them will do, still in OpenAlex's relevance order. If that second
  // search fails, the first one's papers are still worth giving.
  if (pool.length < RESULTS && words.length > 1) {
    try {
      add((await fetchJson(searchUrl(words.join(" OR "), today)))?.results);
    } catch (err) {
      console.error(`[connector] widening skipped: ${err.status ?? err.name}`);
    }
  }
  let ranked = pool;
  if (embed && pool.length > 1) {
    try {
      ranked = await withTimeout(rerank(about, pool, embed), EMBED_TIMEOUT_MS, "re-rank");
    } catch (err) {
      console.error(`[connector] re-rank skipped: ${err.status ?? err.message}`);
    }
  }
  return ranked.slice(0, RESULTS);
}

// source names where the papers came from: OpenAlex here, "Afterword" when
// find_papers goes through the app's searchPapers (src/afterwordApi.js).
// vetLine: (paper) => one more line for that paper, or null. api/mcp.js uses
// it to mark the arXiv papers vet_paper can read.
export function formatPapers(papers, source = "OpenAlex", { vetLine = () => null } = {}) {
  if (!papers.length) {
    return "No papers from the last three years matched these words. Try naming the method, the setting or the outcome instead.";
  }
  const items = papers.map((p, i) => {
    const vet = vetLine(p);
    return [
      `${i + 1}. ${p.title}`,
      `   ${[p.authors, p.year].filter(Boolean).join(" · ")}`,
      `   ${p.url}`,
      `   ${p.abstract ? firstWords(p.abstract) : `No abstract on ${source}.`}`,
      ...(vet ? [`   ${vet}`] : []),
    ].join("\n");
  });
  const count = papers.length === 1 ? "1 paper" : `${papers.length} papers`;
  return `${count} from ${source}, published in the last three years:\n\n${items.join("\n\n")}`;
}

// --- The call log (db/migrations/007_mcp_calls.sql) ---

export function createCallLog(sql, { random = Math.random } = {}) {
  return {
    // Logs this call and says whether its caller, or its address, is over the
    // hourly cap (src/callers.js picks both). Every call to this tool counts,
    // limited ones too, as in send_log (src/accounts.js). Only this tool's rows
    // count: record_work logs its daily-cap rows under the same "user:<id>"
    // caller (src/firestoreNotes.js), and saving notes must not use up searches. Rows stay 15 days: the Phase 1
    // decision reads two weeks of calls. The purge runs on one call in
    // PURGE_EVERY, not every call.
    async logCall({ tool, caller, ip, callerLimit = CALLS_PER_HOUR, ipLimit = CALLS_PER_HOUR }) {
      const callerHash = hash(caller);
      const ipHash = hash(ip);
      if (random() < 1 / PURGE_EVERY) await sql`delete from mcp_calls where ts < now() - interval '15 days'`;
      const [counts] = await sql`
        select count(*) filter (where caller_hash = ${callerHash})::int as caller,
               count(*) filter (where ip_hash = ${ipHash})::int as ip
        from mcp_calls
        where tool = ${tool} and ts > now() - interval '1 hour' and (caller_hash = ${callerHash} or ip_hash = ${ipHash})`;
      await sql`insert into mcp_calls (tool, caller_hash, ip_hash) values (${tool}, ${callerHash}, ${ipHash})`;
      return { limited: counts.caller >= callerLimit || counts.ip >= ipLimit };
    },
  };
}

export function defaultCallLog(env = process.env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  return createCallLog(neon(env.DATABASE_URL));
}
