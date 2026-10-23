import publicAuthorsData from "../public-authors.json" with { type: "json" };

// Public author pages at /a/<slug> for researchers outside the SIGDOC 2026
// proceedings, added by hand. slugs.json stays the frozen proceedings list
// (cards, counts, npm run authors); these live in public-authors.json:
//   [{ slug, name, openalexAuthorId, label, paper: { doi, title, authors, venue, year } }]
// label is where the paper appeared ("SIGDOC 2025"), shown in place of
// "SIGDOC 2026". Build an author's ideas with npm run request -- --public <slug>.

export const PUBLIC_AUTHORS = publicAuthorsData;

// As slugs.json entries ({ name, slug, dois }), with the label.
export function publicSlugEntries(list = PUBLIC_AUTHORS) {
  return list.map((a) => ({ name: a.name, slug: a.slug, dois: [a.paper.doi], label: a.label }));
}

// As papers.json entries ({ doi, title, authors }), with the label.
export function publicPapers(list = PUBLIC_AUTHORS) {
  return list.map((a) => ({ doi: a.paper.doi, title: a.paper.title, authors: a.paper.authors, label: a.label }));
}
