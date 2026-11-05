import { defaultUidFor } from "./notes.js";

// The Afterword app's two HTTP functions the connector calls (Phase 05), on
// AFTERWORD_API_ORIGIN (the app's Firebase Hosting origin), each with the
// shared key MCP_SHARED_KEY in x-afterword-key:
//   POST /searchPapers  { angle, keywords, limit }           → { papers: [...] }
//   POST /searchLibrary { userId, query?, noteId?, limit? }  → { items: [...] }
// searchPapers is the same paper source the weekly briefing uses, so
// find_papers and the briefing agree; searchLibrary reads what the reader saved
// to their Library. A failure throws with the HTTP status only: the request
// body holds the reader's words and is never put in an error or a log.

const TIMEOUT_MS = 10000;
export const KEY_HEADER = "x-afterword-key";
// The global fetch when called, not when a factory below was made.
const lateFetch = (...args) => fetch(...args);

async function call(path, body, env, fetchImpl) {
  if (!env.AFTERWORD_API_ORIGIN) throw new Error("AFTERWORD_API_ORIGIN is not set");
  if (!env.MCP_SHARED_KEY) throw new Error("MCP_SHARED_KEY is not set");
  const res = await fetchImpl(`${env.AFTERWORD_API_ORIGIN.replace(/\/+$/, "")}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", [KEY_HEADER]: env.MCP_SHARED_KEY },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw Object.assign(new Error(`${path} answered ${res.status}`), { status: res.status });
  try {
    return await res.json();
  } catch {
    throw Object.assign(new Error(`${path} answered ${res.status} with a body that isn't JSON`), { status: res.status });
  }
}

const shapeError = (path) => Object.assign(new Error(`${path} answered in an unexpected shape`), { status: "bad_shape" });

export async function searchPapers({ angle, keywords = [], limit }, env = process.env, fetchImpl = lateFetch) {
  const json = await call("searchPapers", { angle, keywords, limit }, env, fetchImpl);
  if (!Array.isArray(json?.papers)) throw shapeError("searchPapers");
  return json;
}

export async function searchLibrary({ userId, query, noteId, limit }, env = process.env, fetchImpl = lateFetch) {
  const body = Object.fromEntries(Object.entries({ userId, query, noteId, limit }).filter(([, v]) => v !== undefined));
  const json = await call("searchLibrary", body, env, fetchImpl);
  if (!Array.isArray(json?.items)) throw shapeError("searchLibrary");
  return json;
}

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// "A, B, C et al." as src/connector.js toPaper writes authors.
export function authorList(authors) {
  const names = (Array.isArray(authors) ? authors : []).map(clean).filter(Boolean);
  return names.length > 3 ? `${names.slice(0, 3).join(", ")} et al.` : names.join(", ");
}

const year = (iso) => {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : new Date(t).getUTCFullYear();
};

// One searchPapers paper as src/connector.js formatPapers prints it, or null
// without a title or a link.
export function fromAfterwordPaper(p) {
  const title = clean(p?.title);
  const url = clean(p?.url);
  if (!title || !/^https?:\/\//i.test(url)) return null;
  return { title, authors: authorList(p.authors), year: year(p.publishedAt), url, abstract: clean(p.text) || null };
}

// searchPapers' own caps on what it accepts: a request past them gets a 400.
// These and the library caps below are copies of the app's
// functions/src/mcp/connector.contract.json; src/afterwordContract.js checks
// them against it on every Vercel build.
export const PAPER_QUERY = { angleMin: 3, angleMax: 500, keywords: 8, keyword: 60 };

// searchLibrary's caps, which search_library's schema repeats.
export const LIBRARY_QUERY_MAX = 300;
export const LIBRARY_LIMIT_MAX = 50;

// What a note sends: its angle (or summary), trimmed and clipped, and its
// keywords within the caps. A note saved before the caps, or by the app, can
// hold an angle too short to search on; then `about` (the note's whole query,
// already checked by checkAbout) is the angle instead.
export function noteSearch(note, about) {
  const angle = clean(note.angle || note.summary).slice(0, PAPER_QUERY.angleMax);
  const keywords = (Array.isArray(note.keywords) ? note.keywords : [])
    .map((k) => clean(k).slice(0, PAPER_QUERY.keyword))
    .filter(Boolean)
    .slice(0, PAPER_QUERY.keywords);
  return { angle: angle.length >= PAPER_QUERY.angleMin ? angle : clean(about).slice(0, PAPER_QUERY.angleMax), keywords };
}

// find_papers through searchPapers: a note searches on its own angle and
// keywords; free text is the angle, with no keywords.
export function afterwordFind(env = process.env, { results, fetchImpl = lateFetch } = {}) {
  return async (about, note = null) => {
    const query = { ...(note ? noteSearch(note, about) : { angle: about, keywords: [] }), limit: results };
    const { papers } = await searchPapers(query, env, fetchImpl);
    return papers.map(fromAfterwordPaper).filter(Boolean).slice(0, results);
  };
}

// search_library's store: the reader's saved items, by their Firebase uid.
// Null when this deployment isn't wired to the app (no origin, or no service
// account to find the uid with).
export function defaultLibrary(env = process.env, { uidFor = defaultUidFor(env), fetchImpl = lateFetch } = {}) {
  if (!env.AFTERWORD_API_ORIGIN || !env.FIREBASE_SERVICE_ACCOUNT) return null;
  return {
    async search(userId, { query, noteId, limit } = {}) {
      const { items } = await searchLibrary({ userId: await uidFor(userId), query, noteId, limit }, env, fetchImpl);
      return items;
    },
  };
}
