import { DATA, renderAuthorPage } from "./site.js";
import { venueLabel } from "./openSignup.js";

// The private pages made on request for readers outside SIGDOC
// (docs/designs/open-signup.md, Phase 0). requests.json, written by
// scripts/request.js, says for each request where its page lives and which
// paper it was built from:
//   { "<request id>": { slug: "r-<id>", pageId, name, anchor: { doi, title, authors, venue, year } } }
// and ideas.json holds the ideas under the slug. The page is the author page
// (renderAuthorPage) with the anchor paper's venue and year in place of
// "SIGDOC 2026", written to public/r/<pageId>.html: unlisted, noindex, and
// never at /a/<slug>.

export const PAGE_ID = /^[A-Za-z0-9_-]{32}$/;

// One request's page, or null if it can't be built yet.
export function renderRequestPage(request, ideas) {
  const { slug, pageId, name, anchor } = request ?? {};
  if (!PAGE_ID.test(String(pageId)) || !slug || !name || !anchor?.title || !ideas?.ideas?.length) return null;
  const entry = { slug, name, dois: [anchor.doi] };
  const paper = { doi: anchor.doi, title: anchor.title, authors: anchor.authors ?? [] };
  return renderAuthorPage(entry, [paper], {}, ideas, { label: venueLabel(anchor), request: { pageId } });
}

// Every request in requests.json that has its ideas → { pageId, html }.
// `skipped` lists the ids that don't, with the reason.
export function buildRequestPages({ requests = {}, ideas = DATA.ideas } = {}) {
  const pages = [];
  const skipped = [];
  for (const [id, request] of Object.entries(requests)) {
    const html = renderRequestPage(request, ideas?.[request?.slug]);
    if (html) pages.push({ id, pageId: request.pageId, html });
    else skipped.push(id);
  }
  return { pages, skipped };
}
