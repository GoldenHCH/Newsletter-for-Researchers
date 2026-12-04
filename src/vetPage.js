import { CONTACT, REPLAY_SCRIPT, escapeHtml, layout } from "./site.js";

// The vet card page at /card/<token> (api/account.js, docs/designs/vet-card.md)
// and the pages around it: the removed-card page, the card-email stop pages
// and the thank-you after a wrong report. DESIGN.md, The Index Card: the
// shared layout, serif headings, ruled quotes, one primary button.
//
// The token in the address is the recipient's own link, so:
// - the page is noindex and sends no Referer (meta here, headers in
//   vercel.json), so the token never reaches arxiv.org or a search engine;
// - the replay script (public/replay.js) is left out, so a consenting
//   reader's recording never carries the token to PostHog;
// - the line about the reader's own work shows only to its owner, or to
//   whoever holds that card's token (the recipient).
// Opens are counted by a small inline script that POSTs once to
// /card/<token>/open, so a link scanner that only fetches the page counts
// nothing.
//
// Every value from the paper, the card or the request is escaped.

export const MAX_REPORT = 2000;
export const MODEL_LINE = "A model wrote this card. Each quote was checked against the paper’s text.";

const footer = `<footer class="wrap"><div class="col"><p><a href="/privacy">Privacy</a> · Questions? <a href="mailto:${CONTACT}">${CONTACT}</a></p></div></footer>`;

const NO_REFERRER = '<meta name="referrer" content="no-referrer">';
const CSS = `<style>
.vet .claim{margin-top:16px;font:600 19px/25px var(--serif)}
.vet .quotes{list-style:none;padding:0}
.vet .quotes li+li{margin-top:12px}
.vet blockquote{margin:0;padding-left:12px;border-left:2px solid var(--ruling)}
.vet .section{margin-top:2px;font-size:15px;line-height:22px;color:var(--muted)}
.vet .relevance{margin-top:16px;padding:12px 16px;background:var(--surface);border-radius:3px}
.vet .relevance strong{font-weight:600}
.vet .made{margin-top:32px}
.vet .error{margin-top:4px;color:var(--error)}
.vet form .button{margin-top:16px}
</style>`;

// The shared layout, without the replay script (see above).
function page({ title, body, script = "" }) {
  const html = layout({ title, body, footer, head: `${NO_REFERRER}\n${CSS}` }).replace(`<script src="${REPLAY_SCRIPT}" defer></script>\n`, "");
  return script ? html.replace("</body>", () => `${script}\n</body>`) : html;
}

const cardPath = (token) => `/card/${encodeURIComponent(String(token ?? ""))}`;

// arxiv.org/abs/<id>v<n>: the exact version the card read.
export const arxivUrl = (paper) => `https://arxiv.org/abs/${encodeURI(String(paper.arxivId ?? ""))}v${Number(paper.version) || 1}`;

// The open beacon. The path goes in as a JSON string with "<" escaped, so
// nothing in it can close the script.
function openScript(token) {
  const url = JSON.stringify(`${cardPath(token)}/open`).replace(/</g, "\\u003c");
  return `<script>(function(){var u=${url};try{if(navigator.sendBeacon&&navigator.sendBeacon(u))return}catch(e){}try{fetch(u,{method:"POST",keepalive:true,credentials:"same-origin"})}catch(e){}})();</script>`;
}

// The "Something on this card is wrong" form, folded until opened. error and
// text re-show a refused report (api/account.js answers 400 with this open).
function wrongForm(token, { error = "", text = "" } = {}) {
  const invalid = error ? ` aria-invalid="true" aria-describedby="wrong-error"` : "";
  return `<details class="more"${error ? " open" : ""}><summary>Something on this card is wrong</summary>
<form method="post" action="${escapeHtml(cardPath(token))}/wrong">
<div class="field"><label for="wrong-text">What’s wrong with it?</label>
<textarea class="input" id="wrong-text" name="text" rows="4" required maxlength="${MAX_REPORT}"${invalid}>${escapeHtml(text)}</textarea>
${error ? `<p class="error" id="wrong-error">${escapeHtml(error)}</p>\n` : ""}</div>
<button class="button" type="submit">Send</button>
</form></details>`;
}

// paper: as src/vetStore.js stores it. card: the reader's card. isOwner: the
// signed-in reader is the card's owner. token: the token the request came
// with. report: { error, text } to re-show a refused report.
export function renderCardPage({ paper, card, isOwner = false, token, report = null }) {
  const showRelevance = Boolean(card?.relevance) && (isOwner === true || (typeof token === "string" && token !== "" && token === card?.token));
  const quotes = (paper.quotes ?? [])
    .map((q) => `<li><blockquote><p>“${escapeHtml(q.text)}”</p></blockquote>${q.section ? `<p class="section">${escapeHtml(q.section)}</p>` : ""}</li>`)
    .join("\n");
  const notFound = (paper.notFound ?? []).length
    ? `<ul>\n${paper.notFound.map((n) => `<li>${escapeHtml(n)}</li>`).join("\n")}\n</ul>`
    : `<p>Nothing the card looked for was missing.</p>`;
  const path = Array.isArray(paper.readingPath) && paper.readingPath.length
    ? `<h2>How to read it</h2>
<ol>
${paper.readingPath.map((s) => `<li><strong>${escapeHtml(s.section)}</strong>: ${escapeHtml(s.why)}</li>`).join("\n")}
</ol>`
    : "";
  const emailed = card?.source === "seeded" || card?.source === "weekly_email";
  const body = `<div class="vet prose">
<p class="greeting">A paper read for you</p>
<h1 class="title"><a href="${escapeHtml(arxivUrl(paper))}" rel="noreferrer noopener">${escapeHtml(paper.title)}</a></h1>
<p class="meta">arXiv ${escapeHtml(paper.arxivId)}v${escapeHtml(paper.version)}</p>
${showRelevance ? `<p class="relevance"><strong>For your work:</strong> ${escapeHtml(card.relevance)}</p>\n` : ""}<p class="claim">${escapeHtml(paper.claim)}</p>
<h2>The experiment that carries it</h2>
<p>${escapeHtml(paper.experiment)}</p>
<h2>In the paper’s words</h2>
<ul class="quotes">
${quotes}
</ul>
<h2>Not found in the text</h2>
${notFound}
${path}
${paper.truncated ? `<p class="note">This paper is long, so the end of its text (references and appendices first) wasn’t read. Something listed as not found may be there.</p>\n` : ""}<p class="note made">${MODEL_LINE}</p>
${wrongForm(card?.token ?? token, report ?? {})}
${emailed ? `<p class="note"><a href="${escapeHtml(cardPath(card.token))}/stop">Stop these card emails</a></p>\n` : ""}</div>`;
  return page({ title: `${paper.title || "A paper"} · Afterword`, body, script: openScript(card?.token ?? token) });
}

// The same page for a removed card and an unknown link, so a link says
// nothing about whether a card ever stood behind it.
export function renderRemovedCardPage() {
  return page({
    title: "No card here · Afterword",
    body: `<h1 class="notice">There’s no card at this address.</h1>
<p>It may have been removed. Check the link you were sent, or write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`,
  });
}

export function renderReportThanksPage() {
  return page({
    title: "Thanks · Afterword",
    body: `<h1 class="notice">Thanks. Your report reached us.</h1>
<p>We read every report the day it comes in, and we’ll fix the card or take it down.</p>`,
  });
}

export function renderReportLimitPage() {
  return page({
    title: "Report not sent · Afterword",
    body: `<h1 class="notice">This card already has several reports.</h1>
<p>We’re looking at it. To add something, write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`,
  });
}

export function renderStopConfirmPage(token) {
  return page({
    title: "Stop card emails · Afterword",
    body: `<h1 class="notice">Stop card emails?</h1>
<p>You won’t be sent any more papers read for you by email. Your weekly briefing doesn’t change.</p>
<form method="post" action="${escapeHtml(cardPath(token))}/stop"><button class="button" type="submit">Stop card emails</button></form>`,
  });
}

export function renderStoppedPage() {
  return page({
    title: "Card emails stopped · Afterword",
    body: `<h1 class="notice">Done. No more card emails.</h1>
<p>Your weekly briefing doesn’t change. Changed your mind? Write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`,
  });
}

export function renderUnavailablePage() {
  return page({
    title: "Try again · Afterword",
    body: `<h1 class="notice">We couldn’t open this card just now.</h1>
<p>Try again in a minute. If it keeps happening, write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`,
  });
}

// A POST that didn't come from this site.
export function renderRefusedPage() {
  return page({
    title: "Not sent · Afterword",
    body: `<h1 class="notice">That didn’t come from this site, so nothing was changed.</h1>
<p>Open the card from the link you were sent and try again.</p>`,
  });
}
