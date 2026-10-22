import { send } from "../src/accounts.js";
import { getJson } from "../src/openalex.js";
import {
  isDoi,
  lookupWork,
  normalizeAuthorId,
  openSignupEnabled,
  paperOf,
  parseWorkInput,
  searchWorks,
} from "../src/openSignup.js";
import { normalizeDoi } from "../src/authors.js";
import {
  renderAuthorPickPage,
  renderEmailPage,
  renderLaterPage,
  renderResultsPage,
  renderStartOffPage,
  renderStartPage,
} from "../src/startPages.js";

// /start (vercel.json rewrite): "Find your paper", the way in for researchers
// outside SIGDOC (docs/designs/open-signup.md, Phase 0). All GET, server
// rendered, working without JS:
//   /start                   the search box
//   /start?q=<words>         papers matching a name or title; a pasted DOI,
//                            doi.org link or OpenAlex work URL skips the search
//   /start?doi=<doi>         "Which one are you?", from that paper's authorships
//   /start?doi=<doi>&author=<id>   the email-code steps (api/signup, api/verify)
//   /start?later=1           "No paper yet?": an email for later
// Behind OPEN_SIGNUP: off, it answers 404. OpenAlex calls are serial, time out
// after 8 seconds, and never carry anything about the reader.

const ONE_SEARCH_TIMEOUT_MS = 8000;

const defaultFetchJson = (url) =>
  getJson(url, { tries: 2, fetchImpl: (u) => fetch(u, { signal: AbortSignal.timeout(ONE_SEARCH_TIMEOUT_MS) }) });

const one = (value) => String([value].flat().at(-1) ?? "").trim();

export function createHandler({
  enabled = openSignupEnabled,
  search = searchWorks,
  lookup = lookupWork,
  fetchJson = defaultFetchJson,
} = {}) {
  return async function handler(req, res) {
    if (!enabled()) return send(res, 404, { html: renderStartOffPage() });
    if (req.method && req.method !== "GET" && req.method !== "HEAD") {
      return send(res, 405, { html: renderStartOffPage(), headers: { Allow: "GET, HEAD" } });
    }
    const query = req.query ?? {};
    const q = one(query.q);

    // The paper's authors, or the page to show instead when it can't be used.
    const open = async (target) => {
      const work = await lookup(target, { fetchJson });
      if (!work) return { page: renderStartPage({ q, error: "not_found" }) };
      const paper = paperOf(work);
      if (!paper.doi) return { page: renderStartPage({ q, error: "no_doi" }) };
      return { paper };
    };

    try {
      if (one(query.later) === "1") return send(res, 200, { html: renderLaterPage() });

      const doi = normalizeDoi(one(query.doi));
      if (doi) {
        if (!isDoi(doi)) return send(res, 200, { html: renderStartPage({ error: "not_found" }) });
        const { paper, page } = await open({ doi });
        if (page) return send(res, 200, { html: page });
        const authorId = normalizeAuthorId(one(query.author));
        const author = authorId && paper.authors.find((a) => a.id === authorId);
        if (author) return send(res, 200, { html: renderEmailPage({ paper, author }) });
        return send(res, 200, { html: renderAuthorPickPage({ paper, q, error: authorId || one(query.author) ? "no_author" : "" }) });
      }

      if (!q) return send(res, 200, { html: renderStartPage() });
      const input = parseWorkInput(q);
      if (input.kind === "empty") return send(res, 200, { html: renderStartPage({ error: "empty" }) });
      if (input.kind === "doi" || input.kind === "id") {
        const { paper, page } = await open(input.kind === "doi" ? { doi: input.doi } : { id: input.id });
        if (page) return send(res, 200, { html: page });
        return send(res, 200, { html: renderAuthorPickPage({ paper, q }) });
      }
      const papers = await search(input.query, { fetchJson });
      return send(res, 200, { html: renderResultsPage({ q, papers }) });
    } catch (err) {
      console.error(`[start] ${err.message}`);
      return send(res, 502, { html: renderStartPage({ q, error: "unavailable" }) });
    }
  };
}

export default createHandler();
