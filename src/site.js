import slugsData from "../slugs.json" with { type: "json" };
import papersData from "../papers.json" with { type: "json" };
import removedData from "../removed.json" with { type: "json" };
import recsData from "../recs.json" with { type: "json" };
import ideasData from "../ideas.json" with { type: "json" };
import abstractsData from "../abstracts.json" with { type: "json" };
import reviewedData from "../reviewed.json" with { type: "json" };
import publicAuthorsData from "../public-authors.json" with { type: "json" };
import { createHash } from "node:crypto";
import { FOLLOW_SCRIPT, renderFollowForm } from "./followForm.js";
import { openSignupEnabled } from "./openSignup.js";
import { surnameOf } from "../scripts/fix-candidate-leak.js";
import { publicPapers, publicSlugEntries } from "./publicAuthors.js";

// Static author pages at afterword.fyi/a/<slug> (Design Spec Issue 2, DESIGN.md
// "The Index Card"). Slugs come from the frozen slugs.json and never change,
// plus the authors outside SIGDOC 2026 in public-authors.json (src/publicAuthors.js).
// removed.json takes a page down: list the author's slug, or the DOIs of
// their papers. An author with no papers left gets the 410 page.
// reviewed.json records the pages read by hand (slug → hash of the text read);
// scripts/review.js writes it.

export const CONTACT = "hello@afterword.fyi";
export const FONT_PATH = "/fonts/SourceSerif4-Semibold-latin.woff2";
export const REVIEWER = "Golden Huang";
// The way into the connector (api/mcp.js), on /account and author pages.
export const CONNECTOR_NOTE = `Use Afterword in Claude or ChatGPT: <a href="/connect">add it as a connector</a>.`;
export const DATA = { slugs: slugsData, papers: papersData, removed: removedData, recs: recsData, ideas: ideasData, abstracts: abstractsData, reviewed: reviewedData, publicAuthors: publicAuthorsData };

// Every author with a page: the frozen slugs, then the public authors (each
// entry carrying its label).
export function authorEntries(data = DATA) {
  return [...data.slugs, ...publicSlugEntries(data.publicAuthors ?? [])];
}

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
export function authorStatus(slug, { slugs = slugsData, papers = papersData, removed = removedData, publicAuthors = publicAuthorsData } = {}) {
  const entry = authorEntries({ slugs, publicAuthors }).find((e) => e.slug === slug);
  if (!entry) return { status: "unknown" };
  if ((removed.authors ?? []).includes(slug)) return { status: "gone", entry };
  const removedPapers = new Set(removed.papers ?? []);
  const byDoi = new Map([...papers, ...publicPapers(publicAuthors)].map((p) => [p.doi, p]));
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
:root{color-scheme:light dark;--bg:#FAFBFC;--surface:#F1F3F6;--text:#1A1F27;--muted:#556070;--ink:#1C3A8E;--ink-hover:#142C6E;--on-ink:#FFFFFF;--visited:#5A3A86;--border:#6A7C96;--ruling:#C7D5EA;--rule:#C4343F;--pill:#E8EBEF;--on-pill:#3B4451;--error:#A12A33;--serif:"Source Serif 4",Georgia,"Times New Roman",serif;--sans:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#11161D;--surface:#18202A;--text:#E7EAEF;--muted:#9BA6B5;--ink:#93B2FF;--ink-hover:#B0C6FF;--on-ink:#0B1020;--visited:#C3A6F0;--border:#5E6E84;--ruling:#26324A;--rule:#E06670;--pill:#1E2632;--on-pill:#C6CDD7;--error:#F2A0A6}}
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
.index li{padding:12px 0 10px}
.index h2{font:600 19px/25px var(--serif)}
.index h2 a{color:var(--text);text-decoration-color:var(--ruling)}
.index h2 a:hover{text-decoration-color:var(--ink)}
.count{margin-top:24px}
.provenance{display:flex;flex-wrap:wrap;align-items:center;gap:0 8px;margin-top:4px;font-size:15px;line-height:22px;color:var(--muted)}
.pill{display:inline-block;padding:1px 6px;border-radius:3px;background:var(--pill);color:var(--on-pill);font-size:14px;line-height:20px}
.provenance summary{display:inline-flex;align-items:center;min-height:44px;color:var(--ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;cursor:pointer;list-style:none}
.provenance summary::-webkit-details-marker{display:none}
.provenance summary:hover{text-decoration-thickness:2px}
.provenance details[open]{flex-basis:100%}
.provenance ul{margin:0 0 8px;padding-left:20px}
.provenance li+li{margin-top:4px}
.jump{font-size:15px;line-height:22px}
.jump a{display:inline-block;padding:11px 0}
.pending{margin-top:12px;padding:20px 0 18px;border-top:1px solid var(--ruling);border-bottom:1px solid var(--ruling);color:var(--muted)}
.papers+.pending{margin-top:0;border-top:0}
.reading{margin-top:24px}
.reading>h2{font:600 21px/27px var(--serif)}
.picks{list-style:none;padding:0;margin-top:8px;border-bottom:1px solid var(--ruling)}
.picks li{padding:18px 0;border-top:1px solid var(--ruling)}
.picks h3{margin:0;font:600 19px/25px var(--serif);overflow-wrap:break-word}
.title,.papers h2,.picks h3,.ideas h3{text-wrap:balance}
.picks p{margin-top:8px}
.picks .reason{margin-top:8px;font-size:17px;line-height:26px}
.picks .reason strong{font-weight:600}
.picks .why{color:var(--muted);font-size:15px;line-height:22px}
.picks .why strong{color:var(--text);font-weight:600}
.picks .why+.why{margin-top:4px}
.ideas{list-style:none;padding:0;margin-top:12px}
.ideas li{padding:16px;background:var(--surface);border:1px solid var(--ruling);border-radius:3px}
.ideas li+li{margin-top:12px}
.ideas h3{margin:0;font:600 19px/25px var(--serif);overflow-wrap:break-word}
.ideas p{margin-top:8px}
.ideas strong{font-weight:600}
.ideas .quote,.ideas .source{font-size:15px;line-height:22px;color:var(--muted)}
.ideas .quote{padding-left:12px;border-left:2px solid var(--ruling)}
.ideas .quote strong{color:var(--text)}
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
.link-button{padding:0;border:0;background:none;color:var(--ink);font:inherit;text-decoration:underline;cursor:pointer}
.link-button[hidden]{display:none}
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
code{font:15px/22px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-wrap:anywhere}
.subscribe .server{margin-top:8px;padding:8px 12px;background:var(--bg);border:1px solid var(--ruling);border-radius:3px;color:var(--text)}
.guides{margin:12px 0 0;padding-left:20px;font-size:15px;line-height:22px}
.guides li+li{margin-top:8px}
.cmd{display:block;margin-top:4px;padding:8px 12px;background:var(--bg);border:1px solid var(--ruling);border-radius:3px;color:var(--text)}
.connect+.title{margin-top:32px}
.inline{display:inline}
.apps{list-style:none;padding:0;margin-top:8px;font-size:15px;line-height:22px;color:var(--muted)}
.notes p+p{margin-top:4px}
.consent{margin-top:24px}
.connect .guides{color:var(--text)}
.connect-apps{max-width:640px;margin-top:24px}
.app-tabs{display:flex;flex-wrap:wrap;gap:4px;padding:4px;background:var(--surface);border-radius:3px}
.app-tabs[hidden]{display:none}
.app-tabs [role=tab]{flex:1 0 auto;min-height:44px;padding:0 14px;border:0;border-radius:3px;background:transparent;color:var(--muted);font:600 15px/20px var(--sans);white-space:nowrap;cursor:pointer}
.app-tabs [role=tab]:hover{color:var(--text)}
.app-tabs [role=tab][aria-selected=true]{background:var(--bg);color:var(--ink);box-shadow:inset 0 0 0 1px var(--border)}
.app-panel{margin-top:32px}
.app-panel[hidden]{display:none}
.app-panel>.app{font:600 21px/27px var(--serif)}
.tabs-on .app-panel{margin-top:24px}
.tabs-on .app-panel>.app{display:none}
.steps{margin:16px 0 0;padding:0;list-style:none}
.tabs-on .steps{margin-top:0}
.step{position:relative;display:flex;gap:16px;padding-bottom:24px}
.step:not(:last-child)::before{content:"";position:absolute;top:36px;bottom:8px;left:14px;width:1px;background:var(--ruling)}
.step-n{flex:none;display:flex;align-items:center;justify-content:center;width:29px;height:29px;border:1px solid var(--border);border-radius:3px;font:600 15px/20px var(--sans)}
.step-body{flex:1;min-width:0}
.step h3{margin:2px 0 0;font:600 19px/25px var(--serif)}
.step p{margin-top:4px;font-size:15px;line-height:22px;color:var(--muted)}
.step .copyable{display:flex;align-items:center;gap:12px;margin-top:12px}
.step .copyable .server{flex:1;min-width:0;margin:0;padding:8px 12px;background:var(--surface);border:1px solid var(--ruling);border-radius:3px;color:var(--text);overflow-wrap:anywhere}
.step .copyable .copy{min-height:44px}
.connect-apps .button,.connect-apps .button:visited{display:flex;width:100%;margin-top:12px}
.connect-apps .button.ghost,.connect-apps .button.ghost:visited{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1px var(--border)}
.connect-apps .button.ghost:hover{background:var(--surface)}
.app-panel>.note{margin-top:0}
.note{margin-top:4px;font-size:14px;line-height:20px;color:var(--muted)}
.more{margin-top:32px;font-size:15px;line-height:22px}
.more summary{display:inline-flex;align-items:center;min-height:44px;color:var(--ink);text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;cursor:pointer}
.more summary:hover{text-decoration-thickness:2px}
.trouble p{margin-top:8px}
.more .server{margin-top:8px;padding:8px 12px;border:1px solid var(--ruling);border-radius:3px}
.phone-only{display:none}
@media (hover:none) and (pointer:coarse){.desktop-only{display:none}.phone-only{display:block}}
.qr{margin-top:32px;text-align:center}
.qr h2{font:600 21px/27px var(--serif)}
.qr-code{display:inline-block;margin-top:12px;padding:8px;background:#FFFFFF;border:1px solid var(--ruling);border-radius:3px}
.qr-code svg{display:block;width:200px;height:200px}
.prose h2{margin-top:32px;font:600 21px/27px var(--serif)}
.prose p,.prose ul{margin-top:8px}
.prose ul{padding-left:20px}
.prose li+li{margin-top:4px}
.prose h3{margin:24px 0 0;font:600 19px/25px var(--serif)}
.copyable{margin-top:8px}
.copyable .cmd,.subscribe .copyable .server{margin-top:0}
.prompt{padding:8px 12px;background:var(--surface);border:1px solid var(--ruling);border-radius:3px;color:var(--text);font-size:15px;line-height:22px;overflow-wrap:anywhere}
.prompts .cmd{background:var(--surface)}
.copy{font-size:15px;line-height:22px}
footer{margin-top:48px;padding-bottom:48px;font-size:15px;line-height:22px;color:var(--muted)}
footer .col{padding-top:24px;border-top:1px solid var(--ruling)}
footer p+p{margin-top:8px}
@media (max-width:340px){.title{font-size:26px;line-height:32px}}
@media (min-width:400px){.wrap{padding-inline:24px}}
@media (min-width:600px){.button,.button:visited,.connect-apps .button,.connect-apps .button:visited{display:inline-flex;width:auto}}
@media (min-width:900px){.title{font-size:40px;line-height:46px}}
`.trim();

// Every page loads PostHog's browser SDK for session replay (public/replay.js).
export const REPLAY_SCRIPT = "/replay.js";

// script: an optional same-origin path (the follow form uses /follow.js).
// head: optional extra <head> markup (the /start pages and the private pages
// made on request use it; every other page leaves it empty).
// indexable: leave out the noindex meta (only the landing page at /about is indexable).
// nav: optional links after the wordmark. bare: body goes straight into
// <main>, without the reading column, for the landing page's own sections.
export function layout({ title, body, footer = "", script = "", head = "", indexable = false, nav = "", bare = false }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${indexable ? "" : `<meta name="robots" content="noindex">\n`}${head ? `${head}\n` : ""}<title>${escapeHtml(title)}</title>
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="preload" href="${FONT_PATH}" as="font" type="font/woff2" crossorigin>
<style>${CSS}</style>
<script src="${REPLAY_SCRIPT}" defer></script>
${script ? `<script src="${escapeHtml(script)}" defer></script>\n` : ""}</head>
<body>
<header class="wrap"><p class="wordmark">Afterword</p>${nav}</header>
${bare ? `<main>\n${body}\n</main>` : `<main class="wrap"><div class="col">\n${body}\n</div></main>`}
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

// "Lestari et al." for a paper with several authors, "KC" for one. A name
// that is all initials keeps its last word rather than failing the page.
function citeAuthors(authors = []) {
  if (!authors.length) return "";
  let surname;
  try {
    surname = surnameOf(authors[0]);
  } catch {
    surname = String(authors[0]).trim().split(/\s+/).pop();
  }
  return `${surname}${authors.length > 1 ? " et al." : ""}`;
}

// Three study ideas for the author from ideas.json (keyed by slug), or null,
// each on a flat card (DESIGN.md "Idea card"). The basis line says what the
// ideas were built from, so a one-paper author knows they rest on the SIGDOC
// paper alone.
// A private page made on request passes `papers` and `direct`: the basis
// "anchor" names that paper, and the paper links go straight to the paper
// (no /o/ click log) with no referrer, so the page's address isn't passed on.
// fromTitle: the ideas rest on a title alone, so the basis line says so.
// Ideas saved before the one-line shape (headline, study, because) still
// render: headline as the title and because as Why.
function renderIdeas(entry, ideas, { papers = [], direct = false, fromTitle = false } = {}) {
  if (!ideas?.ideas?.length) return null;
  const basis = fromTitle
    ? "From your paper’s title."
    : ideas.basis === "sigdoc"
      ? "From your SIGDOC paper."
      : ideas.basis === "anchor"
        ? `From your paper, “${papers[0]?.title}”.`
        : `From your ${ideas.worksUsed} most recent papers.`;
  const card = (idea, i) => {
    const { youWrote, paper } = idea;
    const href = direct ? httpsOnly(paper.url) : openHref(entry.slug, "idea", i + 1, paper.url);
    const cite = [citeAuthors(paper.authors), String(paper.date ?? "").slice(0, 4)].filter(Boolean).join(", ");
    const quote = youWrote
      ? `<p class="quote"><strong>You wrote:</strong> “${escapeHtml(youWrote.quote)}”${youWrote.from && youWrote.from !== idea.builtOn ? `, in “${escapeHtml(youWrote.from)}”` : ""}</p>\n`
      : "";
    return `<li><h3>${escapeHtml(idea.idea ?? idea.headline)}</h3>
${quote}<p><strong>Why:</strong> ${escapeHtml(idea.why ?? idea.because)}</p>
<p class="source">With <a href="${escapeHtml(href)}"${direct ? ' rel="noreferrer"' : ""}>${escapeHtml(paper.title)}</a> · ${escapeHtml(cite)}</p></li>`;
  };
  return `<section class="reading" aria-labelledby="ideas-heading">
<h2 id="ideas-heading">Three ideas for your next study</h2>
<p class="meta">${escapeHtml(basis)}</p>
<ol class="ideas">
${ideas.ideas.map(card).join("\n")}
</ol>
</section>`;
}

// What a person can check by hand on the page: the ideas, or else the picks
// for each paper. Null while the page has neither.
export function pageContent(papers, recs = {}, ideas = null) {
  if (ideas?.ideas?.length) return { basis: ideas.basis, worksUsed: ideas.worksUsed, ideas: ideas.ideas };
  if (papers.length && papers.every((p) => recs[p.doi]?.length)) return { picks: papers.map((p) => recs[p.doi]) };
  return null;
}

export const contentHash = (content) => createHash("sha256").update(JSON.stringify(content)).digest("hex");

// The provenance pill (DESIGN.md "Provenance line"; plan decision D22): the
// page says it was checked only while its text hashes to the text that was
// read, so any rewrite puts it back to "Not yet checked". Ideas built from the
// SIGDOC paper alone, when that paper has no abstract, say "Title only".
export function provenanceOf(entry, papers, recs = {}, ideas = null, data = DATA) {
  const content = pageContent(papers, recs, ideas);
  if (!content) return null;
  const fromTitle =
    (!ideas || ideas.basis === "sigdoc") && papers.every((p) => data.abstracts?.[p.doi]?.inputQuality === "title-only");
  const state = fromTitle ? "title" : data.reviewed?.[entry.slug] === contentHash(content) ? "checked" : "unchecked";
  return { state, fromTitle };
}

const PILL = { checked: `Checked by ${REVIEWER}`, unchecked: "Not yet checked", title: "Title only" };

function renderProvenance(prov, papers, ideas) {
  const several = ideas ? ideas.basis === "history" : papers.length > 1;
  const source = `${prov.fromTitle ? "title" : "abstract"}${several ? "s" : ""}`;
  const yours = !ideas
    ? `${several ? "Your papers: their" : "Your paper: its"} SIGDOC 2026 proceedings record${several ? "s" : ""}.`
    : ideas.basis === "history"
      ? `Your papers: your ${ideas.worksUsed} most recent on OpenAlex, found through the author ID on your SIGDOC paper.`
      : ideas.basis === "anchor"
        ? "Your paper: its OpenAlex record."
        : "Your paper: its SIGDOC 2026 proceedings record.";
  const lines = [
    `${yours}${prov.fromTitle ? ` It has no abstract, so only the title was used.` : ""}`,
    `${ideas ? "The papers behind the ideas" : "The picks"}: recent papers found on OpenAlex and arXiv.`,
    "An OpenAI model wrote the text, and a program checked it before the page went up.",
  ];
  return `<div class="provenance">
<p>${ideas ? "Ideas" : "Picks"} from your ${source} <span aria-hidden="true">·</span> <span class="pill">${escapeHtml(PILL[prov.state])}</span></p>
<details><summary>Details</summary><ul>
${lines.map((l) => `<li>${escapeHtml(l)}</li>`).join("\n")}
<li><a href="/privacy#how">How these pages are made</a></li>
</ul></details>
</div>
`;
}

// options: label is where the paper appeared, in place of "SIGDOC 2026";
// request ({ pageId }) makes it the private page of a reader outside SIGDOC
// (src/requestPages.js): served at /r/<pageId>, no sign-up block, no click log;
// openSignup adds the "Not at SIGDOC?" link to the footer.
const NO_REFERRER = '<meta name="referrer" content="no-referrer">';

// data supplies the abstracts and the hand-review record for the label.
export function renderAuthorPage(entry, papers, recs = {}, ideas = null, { label = "SIGDOC 2026", request = null, openSignup = false, data = DATA } = {}) {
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
  const prov = provenanceOf(entry, papers, recs, ideas, data);
  const ideasSection = renderIdeas(entry, ideas, { papers, direct: Boolean(request), fromTitle: Boolean(prov?.fromTitle) });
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
${prov ? renderProvenance(prov, papers, ideas) : ""}${jump}${reading ?? `<p class="pending">${pending}</p>`}${subscribe}`;
  const start = openSignup ? `<a href="/start">Not at SIGDOC? Find your own paper</a>. ` : "";
  const footer = `<footer class="wrap"><div class="col"><p>Not you, or want this page down? <a href="${escapeHtml(removeHref)}">Request removal</a>. We take it down within 24 hours. ${start}<a href="/privacy">Privacy</a></p><p>${CONNECTOR_NOTE}</p></div></footer>`;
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
  const statusData = { ...data, publicAuthors: data.publicAuthors ?? [] };
  for (const entry of authorEntries(data)) {
    const result = authorStatus(entry.slug, statusData);
    if (result.status === "live") {
      const options = { openSignup, data, ...(entry.label ? { label: entry.label } : {}) };
      pages.push({ slug: entry.slug, html: renderAuthorPage(entry, result.papers, data.recs ?? {}, data.ideas?.[entry.slug] ?? null, options) });
    } else {
      gone.push(entry.slug);
    }
  }
  return { pages, gone };
}
