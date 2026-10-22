import { normalizeDoi } from "./authors.js";
import { isChecked } from "./accounts.js";
import { getJson } from "./openalex.js";

// Sign-up for researchers outside SIGDOC, Phase 0 (docs/designs/open-signup.md).
// A reader finds one of their papers (a search over OpenAlex *works*, or a
// pasted DOI), then picks their name from that paper's own authorships. A
// name is only a way to find the paper; it never decides who they are. The
// DOI and the OpenAlex author ID then travel through the email-code steps
// (src/followForm.js) and become a row in page_requests.
// Everything here sits behind the OPEN_SIGNUP flag, off by default.

const OPENALEX = "https://api.openalex.org";
export const RESULTS = 8;
// Fewer name hits than this and the title search runs too.
const MIN_NAME_HITS = 5;
const MAX_INPUT = 300;
const MAX_QUERY = 200;
const SEARCH_FIELDS = "id,doi,title,publication_year,authorships,primary_location";
// Research outputs only, as in scripts/history.js.
const TYPES = "article|conference-paper|preprint|book-chapter|book|review|dissertation|report";

const DOI_SHAPE = /^10\.[0-9]{4,9}\/[^\s]{1,200}$/;
const DOI_IN_TEXT = /\b10\.\d{4,9}\/[^\s"'<>]+/;
const AUTHOR_ID = /^(?:https?:\/\/openalex\.org\/)?(A[0-9]{4,12})$/i;
// Two to four words of letters: worth trying as an author's name.
const NAME = /^[\p{L}][\p{L}.'’-]*(?: [\p{L}][\p{L}.'’-]*){1,3}$/u;

const clean = (s) => String(s ?? "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const shortId = (id) => String(id ?? "").replace("https://openalex.org/", "");

// OPEN_SIGNUP=1 (or true, on, yes) turns on /start, the "Not at SIGDOC?" links
// and the open-signup lines on the privacy page. Anything else is off.
export function openSignupEnabled(env = process.env) {
  return /^(1|true|on|yes)$/i.test(String(env.OPEN_SIGNUP ?? "").trim());
}

export function normalizeAuthorId(value) {
  const match = AUTHOR_ID.exec(String(value ?? "").trim());
  return match ? match[1].toUpperCase() : null;
}

export function isDoi(value) {
  return DOI_SHAPE.test(String(value ?? ""));
}

// What the /start search box was given: a DOI or doi.org link, an OpenAlex
// work URL (or bare W-id), or words to search for.
export function parseWorkInput(text) {
  const input = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_INPUT);
  if (!input) return { kind: "empty" };
  const doi = DOI_IN_TEXT.exec(input);
  if (doi) return { kind: "doi", doi: normalizeDoi(doi[0].replace(/[.,;:)\]]+$/, "")) };
  const work = /openalex\.org\/(?:works\/)?(W[0-9]{4,12})\b/i.exec(input) ?? /^(W[0-9]{4,12})$/i.exec(input);
  if (work) return { kind: "id", id: work[1].toUpperCase() };
  return { kind: "query", query: input.slice(0, MAX_QUERY) };
}

// What the email-code steps carry for a page request: the DOI and the OpenAlex
// author ID from /start, or `later` for a reader with no paper yet. Null when
// the post carries neither (an ordinary SIGDOC follow).
export function pickRequest(body = {}) {
  const doi = [body.doi].flat().map((d) => normalizeDoi(d)).find(isDoi);
  const authorId = normalizeAuthorId([body.author_id].flat().at(-1));
  if (doi && authorId) return { doi, authorId };
  if (isChecked(body.later)) return { later: true };
  return null;
}

// A work from OpenAlex as the /start pages and request commands read it.
export function paperOf(work) {
  return {
    id: shortId(work.id),
    doi: work.doi ? normalizeDoi(work.doi) : null,
    title: clean(work.title),
    year: work.publication_year ?? null,
    venue: clean(work.primary_location?.source?.display_name) || null,
    authors: (work.authorships ?? [])
      .filter((a) => a.author?.id)
      .map((a) => ({
        id: shortId(a.author.id),
        name: clean(a.author.display_name),
        institution: clean(a.institutions?.[0]?.display_name) || null,
      })),
  };
}

// "ACM International Conference on Design of Communication (SIGDOC) 2026":
// where the paper appeared, in place of "SIGDOC 2026" on a page made on request.
export function venueLabel(paper) {
  return [paper.venue, paper.year].filter(Boolean).join(" ");
}

// DOIs hold characters a URL path can't ("<", ";", "#"); "/" and ":" stay.
const pathSafe = (s) => s.replace(/[^A-Za-z0-9\-._~:/()]/g, (c) => encodeURIComponent(c));

// One work by DOI or OpenAlex ID, or null if OpenAlex doesn't have it. A
// lookup by ID costs nothing. `select` is the field list to ask for.
export async function lookupWork({ doi, id }, { fetchJson = getJson, select = SEARCH_FIELDS } = {}) {
  const key = doi ? `doi:${pathSafe(doi)}` : id;
  try {
    return await fetchJson(`${OPENALEX}/works/${key}?select=${select}`);
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

// Papers matching a name or a title, as paperOf() objects with a DOI. A name
// (two to four words) is tried as an exact phrase among the works' author
// names first, newest first; the title search fills in when that finds few.
// One search costs $0.001, a filter list far less, so this stays serial.
export async function searchWorks(text, { fetchJson = getJson } = {}) {
  const query = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY);
  if (!query) return [];
  const found = new Map();
  const add = (list) => {
    for (const work of list ?? []) {
      const paper = paperOf(work);
      if (paper.doi && paper.title && !found.has(paper.id)) found.set(paper.id, paper);
    }
  };
  if (NAME.test(query)) {
    const params = new URLSearchParams({
      filter: `raw_author_name.search:"${query}",has_doi:true,type:${TYPES}`,
      sort: "publication_date:desc",
      "per-page": String(RESULTS),
      select: SEARCH_FIELDS,
    });
    add((await fetchJson(`${OPENALEX}/works?${params}`)).results);
  }
  if (found.size < MIN_NAME_HITS) {
    const params = new URLSearchParams({ search: query, filter: `has_doi:true,type:${TYPES}`, "per-page": String(RESULTS), select: SEARCH_FIELDS });
    add((await fetchJson(`${OPENALEX}/works?${params}`)).results);
  }
  return [...found.values()].slice(0, RESULTS);
}
