import slugsData from "../slugs.json" with { type: "json" };
import papersData from "../papers.json" with { type: "json" };
import removedData from "../removed.json" with { type: "json" };
import recsData from "../recs.json" with { type: "json" };
import ideasData from "../ideas.json" with { type: "json" };
import { FOLLOW_SCRIPT, renderFollowForm } from "./followForm.js";
import { openSignupEnabled } from "./openSignup.js";

// Static author pages at afterword.fyi/a/<slug> (Design Spec Issue 2, DESIGN.md
// "The Index Card"). Slugs come from the frozen slugs.json and never change.
// removed.json takes a page down: list the author's slug, or the DOIs of
// their papers. An author with no papers left gets the 410 page.

export const CONTACT = "hello@afterword.fyi";
export const FONT_PATH = "/fonts/SourceSerif4-Semibold-latin.woff2";
export const DATA = { slugs: slugsData, papers: papersData, removed: removedData, recs: recsData, ideas: ideasData };

export function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function mailto(subject, body) {
  return `mailto:${CONTACT}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

const INITIAL = /^\p{Lu}\.$/u;

// "W. Michele Simmons" → "Michele". If only initials come before the
// surname ("H. A. Baker"), the full name reads better than "Hi, H.".
export function firstName(name) {
  const words = String(name).trim().split(/\s+/);
  const given = words.slice(0, -1).find((w) => !INITIAL.test(w));
  return given ?? words.join(" ");
}

// "live" with the papers still shown, "gone" (410) or "unknown" (404).
export function authorStatus(slug, { slugs = slugsData, papers = papersData, removed = removedData } = {}) {
  const entry = slugs.find((e) => e.slug === slug);
  if (!entry) return { status: "unknown" };
  if ((removed.authors ?? []).includes(slug)) return { status: "gone", entry };
  const removedPapers = new Set(removed.papers ?? []);
  const byDoi = new Map(papers.map((p) => [p.doi, p]));
  const shown = entry.dois.filter((doi) => !removedPapers.has(doi)).map((doi) => {
    const paper = byDoi.get(doi);
    if (!paper) throw new Error(`papers.json has no entry for ${doi} (${slug})`);
    return paper;
  });
  if (!shown.length) return { status: "gone", entry };
  return { status: "live", entry, papers: shown };
}

const CSS = `
@font-face{font-family:"Source Serif 4";font-style:normal;font-weight:600;font-display:swap;src:url(${FONT_PATH}) format("woff2")}
:root{color-scheme:light dark;--bg:#FAFBFC;--surface:#F1F3F6;--text:#1A1F27;--muted:#556070;--ink:#1C3A8E;--ink-hover:#142C6E;--on-ink:#FFFFFF;--visited:#5A3A86;--border:#6A7C96;--ruling:#C7D5EA;--rule:#C4343F;--pill:#E8EBEF;--error:#A12A33;--serif:"Source Serif 4",Georgia,"Times New Roman",serif;--sans:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#11161D;--surface:#18202A;--text:#E7EAEF;--muted:#9BA6B5;--ink:#93B2FF;--ink-hover:#B0C6FF;--on-ink:#0B1020;--visited:#C3A6F0;--border:#5E6E84;--ruling:#26324A;--rule:#E06670;--pill:#1E2632;--error:#F2A0A6}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:400 17px/26px var(--sans);border-top:3px solid var(--rule)}
.wrap{max-width:1040px;margin-inline:auto;padding-inline:16px}
.col{max-width:640px}
header{padding-top:16px}
.wordmark{margin:0;font:600 19px/25px var(--serif)}
main{padding-top:24px}
h1,h2,p,ul{margin:0}
.greeting{font:400 17px/26px var(--sans);color:var(--muted)}
.title{margin-top:4px;font:600 30px/36px var(--serif);letter-spacing:-.005em;overflow-wrap:break-word}
.papers{list-style:none;padding:0;margin-top:12px;border-bottom:1px solid var(--ruling)}
.papers li{padding:20px 0 18px;border-top:1px solid var(--ruling)}
.papers h2{font:600 21px/27px var(--serif);overflow-wrap:break-word}
.meta{margin-top:4px;font-size:15px;line-height:22px;color:var(--muted)}
.jump{font-size:15px;line-height:22px}
.jump a{display:inline-block;padding:11px 0}
.pending{margin-top:12px;padding:20px 0 18px;border-top:1px solid var(--ruling);border-bottom:1px solid var(--ruling);color:var(--muted)}
.papers+.pending{margin-top:0;border-top:0}
.reading{margin-top:24px}
.reading>h2{font:600 21px/27px var(--serif)}
.picks{list-style:none;padding:0;margin-top:8px;border-bottom:1px solid var(--ruling)}
.picks li{padding:18px 0;border-top:1px solid var(--ruling)}
.picks h3{margin:0;font:600 19px/25px var(--serif);overflow-wrap:break-word}
.title,.papers h2,.picks h3{text-wrap:balance}
.picks p{margin-top:8px}
.picks .reason{margin-top:8px;font-size:17px;line-height:26px}
.picks .reason strong{font-weight:600}
.picks .why{color:var(--muted);font-size:15px;line-height:22px}
.picks .why strong{color:var(--text);font-weight:600}
.picks .why+.why{margin-top:4px}
.subscribe{margin-top:32px;padding:20px 16px;background:var(--surface);border-radius:3px}
.subscribe h2{font:600 21px/27px var(--serif)}
.subscribe p{margin-top:4px;font-size:15px;line-height:22px;color:var(--muted)}
.subscribe .button{margin-top:16px}
.subscribe .helper{margin-top:8px;font-size:14px;line-height:20px}
.subscribe>form:first-child>.field:first-of-type,.subscribe>form:first-child>fieldset:first-of-type,.subscribe>.follow:first-child>form:first-child>.field:first-of-type{margin-top:0}
.notice{font:600 21px/27px var(--serif)}
.notice+p{margin-top:12px}
a{color:var(--ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px}
a:visited{color:var(--visited)}
a:hover{text-decoration-thickness:2px}
.button,.button:visited{display:flex;align-items:center;justify-content:center;width:100%;min-height:48px;padding:0 20px;border-radius:3px;background:var(--ink);color:var(--on-ink);font:600 16px/20px var(--sans);text-align:center;text-decoration:none}
.button:hover{background:var(--ink-hover)}
.button:active{transform:translateY(1px)}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.subscribe .sent{margin-top:16px;color:var(--text)}
.field{margin-top:16px}
.field label{display:block;font:600 15px/22px var(--sans)}
.input{display:block;width:100%;height:48px;margin-top:4px;padding:0 12px;border:1px solid var(--border);border-radius:3px;background:var(--bg);color:var(--text);font:400 16px/24px var(--sans)}
textarea.input{height:auto;min-height:96px;padding:11px 12px}
.input[aria-invalid="true"]{border:2px solid var(--error)}
.subscribe .error{margin-top:4px;color:var(--error)}
.check{display:flex;align-items:center;gap:8px;min-height:44px;margin-top:8px;font-size:15px;line-height:22px}
.check input{flex:none;width:20px;height:20px;margin:0;accent-color:var(--ink)}
button.button{border:0;cursor:pointer}
button.button:disabled{background:var(--pill);color:var(--muted);cursor:default;transform:none}
.actions{display:flex;flex-wrap:wrap;align-items:center;gap:0 8px;margin-top:8px;font-size:15px;line-height:22px;color:var(--muted)}
.actions form{display:inline}
.linkbutton{min-height:44px;padding:0;border:0;background:none;color:var(--ink);font:inherit;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;cursor:pointer}
.linkbutton:hover{text-decoration-thickness:2px}
.linkbutton:disabled{color:var(--muted);text-decoration:none;cursor:default}
.next{margin-top:16px}
.signout{margin-top:8px}
.prose h2{margin-top:32px;font:600 21px/27px var(--serif)}
.prose p,.prose ul{margin-top:8px}
.prose ul{padding-left:20px}
.prose li+li{margin-top:4px}
footer{margin-top:48px;padding-bottom:48px;font-size:15px;line-height:22px;color:var(--muted)}
footer .col{padding-top:24px;border-top:1px solid var(--ruling)}
@media (max-width:340px){.title{font-size:26px;line-height:32px}}
@media (min-width:400px){.wrap{padding-inline:24px}}
@media (min-width:600px){.button,.button:visited{display:inline-flex;width:auto}}
@media (min-width:900px){.title{font-size:40px;line-height:46px}}
`.trim();

// script: an optional same-origin path (the follow form uses /follow.js).
// head: optional extra <head> markup (the /start pages and the private pages
// made on request use it; every other page leaves it empty).
export function layout({ title, body, footer = "", script = "", head = "" }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
${head ? `${head}\n` : ""}<title>${escapeHtml(title)}</title>
<link rel="preload" href="${FONT_PATH}" as="font" type="font/woff2" crossorigin>
<style>${CSS}</style>
${script ? `<script src="${escapeHtml(script)}" defer></script>\n` : ""}</head>
<body>
<header class="wrap"><p class="wordmark">Afterword</p></header>
<main class="wrap"><div class="col">
${body}
</div></main>
${footer}
</body>
</html>
`;
}

function byline(paper, label) {
  const authors = paper.authors.map(escapeHtml).join(", ");
  return label ? `${authors} · ${escapeHtml(label)}` : authors;
}

export const httpsOnly = (url) => (/^https:\/\//.test(url) ? url : "#");

// The link around a recommended paper goes through /o/<slug>/<kind>/<n>
// (api/open.js), which counts the open and redirects to the paper. n counts
// from 1 down the page. It is a plain href, so it works with JavaScript off.
// A paper without an https URL gets no link, as before.
function openHref(slug, kind, n, url) {
  return httpsOnly(url) === "#" ? "#" : `/o/${slug}/${kind}/${n}`;
}

// The paper URLs an author page links to, in page order: the study ideas when
// the author has them, else the reading-list picks (across all papers shown,
// in order). Rendering numbers the links the same way, so /o/<slug>/<kind>/<n>
// always means link n on that page. Null when the page isn't live.
export function pageLinks(slug, data = DATA) {
  const result = authorStatus(slug, data);
  if (result.status !== "live") return null;
  const ideas = data.ideas?.[slug]?.ideas ?? [];
  if (ideas.length) return { idea: ideas.map((i) => i.paper.url), pick: [] };
  const recs = data.recs ?? {};
  const complete = result.papers.every((p) => recs[p.doi]?.length);
  return { idea: [], pick: complete ? result.papers.flatMap((p) => recs[p.doi].map((r) => r.url)) : [] };
}

// Where /o/<slug>/<kind>/<n> goes: the https URL of link n on that page, or
// null if the page has no such link. The destination always comes from the
// deployed data, never from the request.
export function openTarget(slug, kind, position, data = DATA) {
  if (kind !== "idea" && kind !== "pick") return null;
  const url = pageLinks(slug, data)?.[kind][position - 1];
  return typeof url === "string" && httpsOnly(url) !== "#" ? url : null;
}

function renderPicks(slug, picks, before) {
  return `<ol class="picks">
${picks
  .map(
    (r, i) => `<li><h3><a href="${escapeHtml(openHref(slug, "pick", before + i + 1, r.url))}">${escapeHtml(r.title)}</a></h3>
<p class="meta">${r.authors.map(escapeHtml).join(", ")} · ${escapeHtml(r.date.slice(0, 4))}</p>
<p class="reason"><strong>Why read it.</strong> ${escapeHtml(r.why)}</p>
<p>${escapeHtml(r.summary)}</p>
${r.future ? `<p class="why"><strong>For your next steps.</strong> ${escapeHtml(r.future)}</p>` : ""}</li>`,
  )
  .join("\n")}
</ol>`;
}

// Three picks per paper from recs.json (keyed by DOI). Null until every
// paper on the page has picks; the page then keeps the "on its way" note.
function renderReading(slug, papers, recs, multi) {
  if (!papers.every((p) => recs[p.doi]?.length)) return null;
  let before = 0;
  const sections = papers.map((p) => {
    const html = `${multi ? `<h3 class="forpaper">For “${escapeHtml(p.title)}”</h3>\n` : ""}${renderPicks(slug, recs[p.doi], before)}`;
    before += recs[p.doi].length;
    return html;
  });
  return `<section class="reading" aria-labelledby="reading-heading">
<h2 id="reading-heading">Three papers to read next</h2>
${sections.join("\n")}
</section>`;
}

// Three study ideas for the author from ideas.json (keyed by slug), or null.
// The basis line says what the ideas were built from, so a one-paper author
// knows they rest on the SIGDOC paper alone.
// A private page made on request passes `papers` and `direct`: the basis
// "anchor" names that paper, and the paper links go straight to the paper
// (no /o/ click log) with no referrer, so the page's address isn't passed on.
function renderIdeas(entry, ideas, { papers = [], direct = false } = {}) {
  if (!ideas?.ideas?.length) return null;
  const basis =
    ideas.basis === "sigdoc"
      ? "Based on your SIGDOC paper."
      : ideas.basis === "anchor"
        ? `Based on your paper, “${papers[0]?.title}”.`
        : `Based on your ${ideas.worksUsed} most recent papers on OpenAlex, newest weighted most.`;
  return `<section class="reading" aria-labelledby="ideas-heading">
<h2 id="ideas-heading">Three ideas for your next study</h2>
<p class="meta">${escapeHtml(basis)} Suggestions drawn from abstracts only, so check the papers before you plan around them.</p>
<ol class="picks">
${ideas.ideas
  .map(
    (idea, i) => `<li><h3>${escapeHtml(idea.headline)}</h3>
<p class="reason"><strong>The study.</strong> ${escapeHtml(idea.study)}</p>
${idea.youWrote ? `<p class="why"><strong>From your paper.</strong> “${escapeHtml(idea.youWrote.quote)}”${idea.youWrote.from === idea.builtOn ? "" : ` (in “${escapeHtml(idea.youWrote.from)}”)`}</p>\n` : ""}<p class="why"><strong>The paper behind it.</strong> <a href="${escapeHtml(direct ? httpsOnly(idea.paper.url) : openHref(entry.slug, "idea", i + 1, idea.paper.url))}"${direct ? ' rel="noreferrer"' : ""}>${escapeHtml(idea.paper.title)}</a>, ${idea.paper.authors.map(escapeHtml).join(", ")} · ${escapeHtml(String(idea.paper.date).slice(0, 4))}</p>
<p class="why"><strong>Why now.</strong> ${escapeHtml(idea.because)}</p>
<p class="why"><strong>Builds on.</strong> Your “${escapeHtml(idea.builtOn)}”</p></li>`,
  )
  .join("\n")}
</ol>
</section>`;
}

// options: label is where the paper appeared, in place of "SIGDOC 2026";
// request ({ pageId }) makes it the private page of a reader outside SIGDOC
// (src/requestPages.js): served at /r/<pageId>, no sign-up block, no click log;
// openSignup adds the "Not at SIGDOC?" link to the footer.
const NO_REFERRER = '<meta name="referrer" content="no-referrer">';

export function renderAuthorPage(entry, papers, recs = {}, ideas = null, { label = "SIGDOC 2026", request = null, openSignup = false } = {}) {
  const multi = papers.length > 1;
  const path = request ? `/r/${request.pageId}` : `/a/${entry.slug}`;
  const heading = multi
    ? `<ul class="papers">
${papers.map((p) => `<li><h2>${escapeHtml(p.title)}</h2><p class="meta">${byline(p, label)}</p></li>`).join("\n")}
</ul>`
    : `<h2 class="title">${escapeHtml(papers[0].title)}</h2>
<p class="meta">${byline(papers[0], label)}</p>`;
  const pending = multi
    ? "Your reading lists are on their way: three recent papers matched to each of your papers, with why each one is worth reading and one thing to try. They will appear here."
    : "Your reading list is on its way: three recent papers matched to this paper, each with why it is worth reading and one thing to try. It will appear here.";
  const removeHref = mailto(`Remove ${path}`, "Please take this page down.");
  const ideasSection = renderIdeas(entry, ideas, request ? { papers, direct: true } : undefined);
  const reading = ideasSection ?? renderReading(entry.slug, papers, recs, multi);
  const weekly = ideasSection
    ? "This page is built from published papers. Sign up and tell us what you’re working on now, and from Nov 2 your three ideas each Monday at 8am Central will start there."
    : "Three new papers matched to your work, every Monday at 8am Central, starting Nov 2.";

  // A page made on request has no sign-up block: the reader already has an
  // account, and weekly picks for readers outside SIGDOC aren't built yet.
  const jump = request ? "" : `<p class="jump"><a href="#weekly">Get these weekly ↓</a></p>\n`;
  const subscribe = request
    ? ""
    : `
<section class="subscribe" id="weekly" aria-labelledby="weekly-heading">
<h2 id="weekly-heading">Get next week’s</h2>
<p>${weekly}</p>
${renderFollowForm({ dois: papers.map((p) => p.doi) })}
</section>`;
  const body = `<h1 class="greeting">Hi, ${escapeHtml(firstName(entry.name))}</h1>
${heading}
${jump}${reading ?? `<p class="pending">${pending}</p>`}${subscribe}`;
  const start = openSignup ? `<a href="/start">Not at SIGDOC? Find your own paper</a>. ` : "";
  const footer = `<footer class="wrap"><div class="col"><p>Not you, or want this page down? <a href="${escapeHtml(removeHref)}">Request removal</a>. We take it down within 24 hours. ${start}<a href="/privacy">Privacy</a></p></div></footer>`;
  return layout({
    title: `${entry.name} · Afterword`,
    body,
    footer,
    script: request ? "" : FOLLOW_SCRIPT,
    head: request ? NO_REFERRER : "",
  });
}

export const GONE_MESSAGE = "This page was taken down at the author’s request.";

export function renderGonePage() {
  return layout({ title: "Page taken down · Afterword", body: `<h1 class="notice">${GONE_MESSAGE}</h1>` });
}

export function renderNotFoundPage() {
  return layout({
    title: "Page not found · Afterword",
    body: `<h1 class="notice">There’s no author page at this address.</h1>
<p>Check the address on your card, or write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`,
  });
}

// Every frozen slug → one built page or one taken-down entry.
// openSignup: the "Not at SIGDOC?" footer link (OPEN_SIGNUP at build time).
export function buildAuthorPages(data = DATA, { openSignup = openSignupEnabled() } = {}) {
  const pages = [];
  const gone = [];
  for (const entry of data.slugs) {
    const result = authorStatus(entry.slug, data);
    if (result.status === "live") {
      pages.push({ slug: entry.slug, html: renderAuthorPage(entry, result.papers, data.recs ?? {}, data.ideas?.[entry.slug] ?? null, { openSignup }) });
    } else {
      gone.push(entry.slug);
    }
  }
  return { pages, gone };
}
