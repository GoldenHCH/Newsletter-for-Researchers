import { CONTACT, escapeHtml, layout } from "./site.js";
import { FOLLOW_SCRIPT, emailStep } from "./followForm.js";
import { venueLabel } from "./openSignup.js";

// Server-rendered pages of /start, "Find your paper" (docs/designs/open-signup.md):
//   renderStartPage      the search box
//   renderResultsPage    papers matching a name or title
//   renderAuthorPickPage "Which one are you?", from the paper's own authorships
//   renderEmailPage      the email-code steps, carrying the DOI and author ID
//   renderLaterPage      "No paper yet?": an email for later
// All plain forms and links (GET until the email step), so they work without
// JS. The email step uses /follow.js like the other forms, and still works
// without it. No cards, icons or explainer: DESIGN.md "The Index Card".

const footer = `<footer class="wrap"><div class="col"><p><a href="/privacy">Privacy</a> · Questions? <a href="mailto:${CONTACT}">${CONTACT}</a></p></div></footer>`;

// The radio list's fieldset, the only thing the shared stylesheet lacks.
const HEAD = `<style>fieldset{min-width:0;margin:16px 0 0;padding:0;border:0}legend{padding:0;font:600 15px/22px var(--sans)}</style>`;

const MESSAGES = {
  empty: "Type your name, the title of a paper, or a DOI.",
  not_found: "OpenAlex doesn’t have that paper. Check the DOI, or search by title.",
  no_doi: "That paper has no DOI, so we can’t start from it. Try another of your papers.",
  no_author: "Pick your name from the list.",
  unavailable: "We couldn’t reach OpenAlex just now. Try again in a minute, or paste a DOI.",
};

const startHref = (params) => `/start?${new URLSearchParams(params)}`;

// "A, B, C, D and 3 more"
export function authorsLine(authors, shown = 4) {
  const names = authors.map((a) => a.name);
  if (names.length <= shown) return names.join(", ");
  return `${names.slice(0, shown).join(", ")} and ${names.length - shown} more`;
}

function searchForm({ q = "", error = "" } = {}) {
  const message = MESSAGES[error];
  return `<section class="subscribe" aria-label="Find your paper">
<form method="get" action="/start">
<div class="field">
<label for="start-q">Your name or a paper title</label>
<input class="input" id="start-q" name="q" type="text" value="${escapeHtml(q)}" autocomplete="off" spellcheck="false" maxlength="300" required${message ? ` aria-invalid="true" aria-describedby="start-q-error"` : ""}>
${message ? `<p class="error" id="start-q-error" role="alert">${message}</p>` : ""}
<p class="helper">Or paste a DOI, a doi.org link or an OpenAlex work link.</p>
</div>
<button class="button" type="submit">Find my paper</button>
</form>
</section>`;
}

export function renderStartPage({ q = "", error = "" } = {}) {
  const body = `<h1 class="title">Find your paper</h1>
<p class="meta">Three study ideas built on your own papers. Start from one you have published.</p>
${searchForm({ q, error })}
<p class="meta">No paper yet? <a href="${startHref({ later: "1" })}">Leave your email</a> and we’ll write when we can start from your topics.</p>`;
  return layout({ title: "Find your paper · Afterword", body, footer, head: HEAD });
}

export function renderResultsPage({ q, papers }) {
  const list = papers.length
    ? `<ul class="papers">
${papers
  .map(
    (p) => `<li><h2><a href="${escapeHtml(startHref({ doi: p.doi, q }))}">${escapeHtml(p.title)}</a></h2><p class="meta">${escapeHtml(authorsLine(p.authors))}${p.authors.length ? " · " : ""}${escapeHtml(venueLabel(p) || "No venue listed")}</p></li>`,
  )
  .join("\n")}
</ul>
<p class="meta">Not here? Search by the paper’s title instead, or paste its DOI.</p>`
    : `<p class="pending">No papers found for “${escapeHtml(q)}”. Try the title of one of your papers, or paste its DOI.</p>`;
  const body = `<h1 class="title">Find your paper</h1>
${searchForm({ q })}
${papers.length ? `<p class="meta">Pick the paper that’s yours.</p>\n` : ""}${list}`;
  return layout({ title: "Find your paper · Afterword", body, footer, head: HEAD });
}

// "Which one are you?": the author ID comes from this list, never from the search.
export function renderAuthorPickPage({ paper, q = "", error = "" }) {
  const message = MESSAGES[error];
  const shown = paper.authors.slice(0, 60);
  const radios = shown
    .map(
      (a) => `<label class="check"><input type="radio" name="author" value="${escapeHtml(a.id)}" required> <span>${escapeHtml(a.name)}${a.institution ? ` · ${escapeHtml(a.institution)}` : ""}</span></label>`,
    )
    .join("\n");
  const back = q ? startHref({ q }) : "/start";
  const body = `<h1 class="title">Which one are you?</h1>
<p class="meta">“${escapeHtml(paper.title)}”, ${escapeHtml(venueLabel(paper) || "venue not listed")}.</p>
<section class="subscribe" aria-label="Which one are you?">
<form method="get" action="/start">
<input type="hidden" name="doi" value="${escapeHtml(paper.doi)}">
<fieldset>
<legend>Pick your name</legend>
${radios}
</fieldset>
${message ? `<p class="error" role="alert">${message}</p>` : ""}
<button class="button" type="submit">Continue</button>
</form>
</section>
<p class="meta">${paper.authors.length > shown.length ? `Showing the first ${shown.length} of ${paper.authors.length} authors. ` : ""}Wrong paper? <a href="${escapeHtml(back)}">Search again</a>. Your name isn’t listed? Write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`;
  return layout({ title: "Which one are you? · Afterword", body, footer, head: HEAD });
}

// The email-code steps. Nothing is saved until the code is typed.
export function renderEmailPage({ paper, author }) {
  const body = `<h1 class="title">Make my page</h1>
<p class="meta">A page of study ideas for ${escapeHtml(author.name)}, built from “${escapeHtml(paper.title)}”. It stays private: only the link we email you opens it.</p>
<section class="subscribe" aria-labelledby="start-email-heading">
<h2 id="start-email-heading">Where should we send it?</h2>
<p>We email you a code to confirm the address, then your link when the page is ready.</p>
${emailStep({ dois: [paper.doi], request: { authorId: author.id } })}
</section>`;
  return layout({ title: "Make my page · Afterword", body, footer, script: FOLLOW_SCRIPT });
}

export function renderLaterPage() {
  const body = `<h1 class="title">Leave your email</h1>
<p class="meta">No paper yet? We’ll write to you when we can start from your topics instead.</p>
<section class="subscribe" aria-label="Leave your email">
${emailStep({ request: { later: true } })}
</section>`;
  return layout({ title: "Leave your email · Afterword", body, footer, script: FOLLOW_SCRIPT });
}

// What /start answers while OPEN_SIGNUP is off: a plain 404.
export function renderStartOffPage() {
  return layout({
    title: "Page not found · Afterword",
    body: `<h1 class="notice">There’s nothing at this address.</h1>
<p>Check the address, or write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`,
  });
}
