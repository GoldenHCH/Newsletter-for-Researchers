import { CONTACT, DATA, authorEntries, authorStatus, escapeHtml, layout } from "./site.js";
import { PRODUCTION_ORIGIN, resourceUrl } from "./oauth.js";
import { surnameOf } from "../scripts/fix-candidate-leak.js";

// The index at / (public/index.html, written by scripts/build-site.js):
// DESIGN.md "Mode per surface: Index (/): Operate. Find your paper or name."
// No hero and no explainer: the wordmark, one line naming the outcome, a
// field that narrows the list, and every author with a live page, by surname.
// The field is a plain input that public/find.js upgrades; without JS the
// whole list is on the page and the browser's own find works on it.
// Taken-down authors (removed.json) are left out, the same as their pages.

export const FIND_SCRIPT = "/find.js";
export const INDEX_LABEL = "SIGDOC 2026";
export const HEADLINE = "What to read after your paper.";
export const DESCRIPTION =
  "Every author in the SIGDOC 2026 proceedings has a page: three ideas for their next study, built on their own papers, each with a recent paper to start from.";

// "Brian Le Lay" → "Le Lay"; a name surnameOf can't read sorts by its last word.
function surname(name) {
  try {
    return surnameOf(name);
  } catch {
    return String(name).trim().split(/\s+/).pop();
  }
}

const compare = new Intl.Collator("en", { sensitivity: "base" }).compare;

// Every author with a live page, sorted by surname: { name, slug, titles, label }.
// titles are the short titles from slugs.json (the full title for a public
// author), only for the papers still shown. label is where the paper appeared
// when that isn't SIGDOC 2026.
export function indexEntries(data = DATA) {
  const statusData = { ...data, publicAuthors: data.publicAuthors ?? [] };
  const entries = [];
  for (const entry of authorEntries(statusData)) {
    const result = authorStatus(entry.slug, statusData);
    if (result.status !== "live") continue;
    const titles = result.papers.map((p) => {
      const i = entry.dois.indexOf(p.doi);
      return entry.shortTitles?.[i] ?? p.title;
    });
    entries.push({ name: entry.name, slug: entry.slug, titles, label: entry.label && entry.label !== INDEX_LABEL ? entry.label : null });
  }
  return entries.sort((a, b) => compare(surname(a.name), surname(b.name)) || compare(a.name, b.name));
}

function renderEntry(e) {
  const meta = [...e.titles.map(escapeHtml), ...(e.label ? [escapeHtml(e.label)] : [])].join(" · ");
  return `<li><h2><a href="/a/${escapeHtml(e.slug)}">${escapeHtml(e.name)}</a></h2><p class="meta">${meta}</p></li>`;
}

// The connector for people without a paper (the old landing page's section,
// PR #16). It sits after the list so the field stays next to its results;
// the intro links down to it. The Copy button stays hidden until /copy.js.
function assistantSection(serverUrl) {
  return `<section class="subscribe" id="assistant" aria-labelledby="assistant-heading">
<h2 id="assistant-heading">Didn’t publish? Use Afterword in Claude or ChatGPT</h2>
<p>Tell your AI assistant what you’re working on or stuck on, and Afterword finds recent research papers that bear on it.</p>
<div class="copyable"><p class="server"><code id="address">${escapeHtml(serverUrl)}</code></p><button type="button" class="linkbutton copy" data-copy="address" aria-label="Copy the address" hidden>Copy</button></div>
<p><a href="/connect">How to add it to Claude or ChatGPT</a></p>
</section>`;
}

// openSignup: the "Not at SIGDOC?" way in (OPEN_SIGNUP at build time).
export function renderIndexPage({ entries = indexEntries(), openSignup = false, serverUrl = resourceUrl(PRODUCTION_ORIGIN) } = {}) {
  const count = `${entries.length} author${entries.length === 1 ? "" : "s"}, by surname`;
  const start = openSignup ? ` Not at SIGDOC? <a href="/start">Find your own paper</a>.` : "";
  const body = `<p class="greeting">For ${escapeHtml(INDEX_LABEL)} authors</p>
<h1 class="title">${escapeHtml(HEADLINE)}</h1>
<p class="meta">${escapeHtml(DESCRIPTION)} Find yours below, or scan the card you were handed. No paper? <a href="#assistant">Use Afterword in Claude or ChatGPT</a>.</p>
<section class="subscribe" aria-label="Find your page">
<div class="field">
<label for="find-q">Your name or your paper’s title</label>
<input class="input" id="find-q" type="search" autocomplete="off" spellcheck="false" maxlength="200" aria-controls="authors" data-find>
<p class="helper">Or scroll: every author is listed below, by surname.</p>
</div>
</section>
<p class="meta count" id="find-status" aria-live="polite" data-find-status>${count}</p>
<ul class="papers index" id="authors" data-find-list>
${entries.map(renderEntry).join("\n")}
</ul>
<p class="pending" hidden data-find-empty>No author here matches “<span data-find-query></span>”. If you presented at ${escapeHtml(INDEX_LABEL)} and your name is missing, write to <a href="mailto:${CONTACT}">${CONTACT}</a>.${start}</p>
${assistantSection(serverUrl)}`;
  const footer = `<footer class="wrap"><div class="col"><p><a href="/privacy">Privacy</a> · Questions? <a href="mailto:${CONTACT}">${CONTACT}</a>.${start}</p></div></footer>`;
  return layout({
    title: "Afterword",
    body,
    footer,
    script: FIND_SCRIPT,
    head: `<meta name="description" content="${escapeHtml(DESCRIPTION)}">\n<script src="/copy.js" defer></script>`,
    indexable: true,
  });
}
