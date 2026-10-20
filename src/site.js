import slugsData from "../slugs.json" with { type: "json" };
import papersData from "../papers.json" with { type: "json" };
import removedData from "../removed.json" with { type: "json" };
import { FOLLOW_SCRIPT, renderFollowForm } from "./followForm.js";

// Static author pages at afterword.fyi/a/<slug> (Design Spec Issue 2, DESIGN.md
// "The Index Card"). Slugs come from the frozen slugs.json and never change.
// removed.json takes a page down: list the author's slug, or the DOIs of
// their papers. An author with no papers left gets the 410 page.

export const CONTACT = "hello@afterword.fyi";
export const FONT_PATH = "/fonts/SourceSerif4-Semibold-latin.woff2";
export const DATA = { slugs: slugsData, papers: papersData, removed: removedData };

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
.wrap{max-width:1040px;margin:0 auto;padding:0 16px}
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
.subscribe{margin-top:32px;padding:20px 16px;background:var(--surface);border-radius:3px}
.subscribe h2{font:600 21px/27px var(--serif)}
.subscribe p{margin-top:4px;font-size:15px;line-height:22px;color:var(--muted)}
.subscribe .button{margin-top:16px}
.subscribe .helper{margin-top:8px;font-size:14px;line-height:20px}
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
@media (min-width:400px){.wrap{padding:0 24px}}
@media (min-width:600px){.button,.button:visited{display:inline-flex;width:auto}}
@media (min-width:900px){.title{font-size:40px;line-height:46px}}
`.trim();

// script: an optional same-origin path (the follow form uses /follow.js).
export function layout({ title, body, footer = "", script = "" }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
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

function byline(paper) {
  return `${paper.authors.map(escapeHtml).join(", ")} · SIGDOC 2026`;
}

export function renderAuthorPage(entry, papers) {
  const multi = papers.length > 1;
  const path = `/a/${entry.slug}`;
  const heading = multi
    ? `<ul class="papers">
${papers.map((p) => `<li><h2>${escapeHtml(p.title)}</h2><p class="meta">${byline(p)}</p></li>`).join("\n")}
</ul>`
    : `<h2 class="title">${escapeHtml(papers[0].title)}</h2>
<p class="meta">${byline(papers[0])}</p>`;
  const pending = multi
    ? "Your reading lists are on their way: five recent papers matched to each of your papers, with why each one matters and one thing to try. They will appear here."
    : "Your reading list is on its way: five recent papers matched to this paper, each with why it matters and one thing to try. It will appear here.";
  const removeHref = mailto(`Remove ${path}`, "Please take this page down.");

  const body = `<h1 class="greeting">Hi, ${escapeHtml(firstName(entry.name))}</h1>
${heading}
<p class="jump"><a href="#weekly">Get these weekly ↓</a></p>
<p class="pending">${pending}</p>
<section class="subscribe" id="weekly" aria-labelledby="weekly-heading">
<h2 id="weekly-heading">Get next week’s</h2>
<p>Five new papers matched to your work, every Monday at 8am Central.</p>
${renderFollowForm({ dois: papers.map((p) => p.doi) })}
</section>`;
  const footer = `<footer class="wrap"><div class="col"><p>Not you, or want this page down? <a href="${escapeHtml(removeHref)}">Request removal</a>. We take it down within 24 hours. <a href="/privacy">Privacy</a></p></div></footer>`;
  return layout({ title: `${entry.name} · Afterword`, body, footer, script: FOLLOW_SCRIPT });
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
export function buildAuthorPages(data = DATA) {
  const pages = [];
  const gone = [];
  for (const entry of data.slugs) {
    const result = authorStatus(entry.slug, data);
    if (result.status === "live") {
      pages.push({ slug: entry.slug, html: renderAuthorPage(entry, result.papers) });
    } else {
      gone.push(entry.slug);
    }
  }
  return { pages, gone };
}
