import { CONTACT, REVIEWER, escapeHtml, layout } from "./site.js";
import { claudeInstallUrl } from "./accountPages.js";
import { PRODUCTION_ORIGIN, resourceUrl } from "./oauth.js";

// The landing page at / (public/index.html, written by scripts/build-site.js).
// It names the product and sends people to its two ways in: /start (their own
// paper, when OPEN_SIGNUP is on) and the connector (/connect). It lists no
// authors: the SIGDOC 2026 pages stay at /a/<slug>, reached from the printed
// cards. Same tokens and faces as DESIGN.md (The Index Card); the landing
// layout and its example card are styled here, so no other page changes.

export const HEADLINE = "What to read after your paper.";
export const DESCRIPTION =
  "Afterword reads the papers you’ve published and points to what you’ve missed: three ideas for your next study, each built on your own words, with a recent paper to start from.";

// The example card in the hero: illustrative, built from no one's paper.
const EXAMPLE = {
  topic: "Onboarding in open-source documentation",
  idea: "Test whether first-week contributors finish setup faster with task-ordered docs.",
  quote: "Newcomers read the README last, not first.",
  why: "A 2026 study of 40 projects found setup guides are the page newcomers abandon most.",
  source: "With a 2026 paper on contributor guides",
};

const CSS = `
.landing{overflow-x:clip}
header.wrap{display:flex;align-items:center;justify-content:space-between;gap:16px;max-width:1120px}
.nav{display:flex;gap:4px 20px;font-size:15px;line-height:22px}
.nav a{display:inline-block;padding:11px 0}
.landing .wrap{max-width:1120px}
.hero{display:grid;gap:48px;padding:40px 0 64px}
.hero-copy{max-width:600px}
.eyebrow{font-size:15px;line-height:22px;color:var(--muted)}
.display{margin-top:12px;font:600 44px/46px var(--serif);letter-spacing:-.02em;text-wrap:balance}
.lede{margin-top:20px;font-size:19px;line-height:30px;color:var(--muted);max-width:34em}
.ctas{display:flex;flex-wrap:wrap;align-items:center;gap:12px 24px;margin-top:32px}
.ctas .button{width:auto}
.button.ghost,.button.ghost:visited{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1px var(--border)}
.button.ghost:hover{background:var(--surface)}
.stack{position:relative;justify-self:center;width:100%;max-width:440px;padding:12px 8px 0}
.stack::before,.stack::after{content:"";position:absolute;inset:12px 8px 64px;border:1px solid color-mix(in srgb,var(--border) 40%,transparent);border-radius:3px;background:var(--surface)}
.stack::before{transform:rotate(-4deg) translate(-6px,10px)}
.stack::after{transform:rotate(2.5deg) translate(8px,4px);background:var(--bg)}
.card{position:relative;z-index:1;padding:16px 20px 26px;border:1px solid color-mix(in srgb,var(--border) 55%,transparent);border-top:3px solid var(--rule);border-radius:3px;background:linear-gradient(var(--bg),var(--bg)) 0 0/100% 16px no-repeat,linear-gradient(to bottom,transparent 25px,var(--ruling) 25px) 0 16px/100% 26px repeat-y,var(--bg);line-height:26px}
.card p,.card h2,.card h3{margin:0;line-height:26px}
.card .eyebrow{display:flex;justify-content:space-between;gap:8px}
.card h2{font:600 21px/26px var(--serif)}
.card h3{margin-top:26px;font:600 19px/26px var(--serif);text-wrap:balance}
.card .quote{margin-top:26px;padding-left:12px;border-left:2px solid var(--border);font-size:15px;color:var(--muted)}
.card strong{color:var(--text);font-weight:600}
.card .why,.card .source{font-size:15px}
.card .source{color:var(--muted)}
.card .arrow{color:var(--ink)}
.card .checked{margin-top:26px}
.caption{position:relative;margin-top:32px;font-size:14px;line-height:20px;color:var(--muted);text-align:center}
.band{padding:64px 0;border-top:1px solid var(--ruling)}
.band.tint{background:var(--surface)}
.section-head{max-width:640px}
.section-head h2{font:600 32px/38px var(--serif);letter-spacing:-.01em;text-wrap:balance}
.section-head p{margin-top:12px;font-size:17px;line-height:26px;color:var(--muted)}
.steps{display:grid;gap:0 32px;margin-top:40px;padding:0;list-style:none;counter-reset:step}
.steps li{padding:20px 0 28px;border-top:1px solid var(--ruling);counter-increment:step}
.steps li::before{content:counter(step);display:block;font:600 56px/56px var(--serif);letter-spacing:-.02em;color:var(--text)}
.steps h3{margin:16px 0 0;font:600 21px/27px var(--serif)}
.steps p{margin-top:8px;color:var(--muted)}
.split{display:grid;gap:40px;align-items:start}
.split .copyable{margin-top:24px}
.server{margin:0;padding:10px 12px;background:var(--bg);border:1px solid var(--ruling);border-radius:3px;color:var(--text)}
.split .ctas{margin-top:24px}
.chat{display:grid;gap:12px;padding:20px;background:var(--bg);border:1px solid var(--ruling);border-radius:3px}
.msg{max-width:88%;padding:12px 14px;border-radius:3px;font-size:15px;line-height:22px}
.msg.you{justify-self:end;background:var(--ink);color:var(--on-ink)}
.msg.them{justify-self:start;background:var(--surface);border:1px solid var(--ruling)}
.tool{justify-self:start;display:inline-flex;align-items:center;gap:8px;font-size:14px;line-height:20px;color:var(--muted)}
.tool::before{content:"";width:8px;height:8px;border-radius:50%;background:var(--ink)}
.principles{display:grid;gap:0 32px;margin-top:40px;padding:0;list-style:none}
.principles li{padding:20px 0 24px;border-top:1px solid var(--ruling)}
.principles h3{margin:0;font:600 21px/27px var(--serif)}
.principles p{margin-top:8px;color:var(--muted)}
.principles .pill{margin-top:12px}
.closer{padding:80px 0}
.closer h2{max-width:14em;font:600 40px/44px var(--serif);letter-spacing:-.02em;text-wrap:balance}
footer.wrap{max-width:1120px}
main+footer{margin-top:0}
main+footer .col{max-width:none}
@media (max-width:340px){.display{font-size:38px;line-height:40px}}
@media (min-width:600px){.display{font-size:60px;line-height:60px}.steps,.principles{grid-template-columns:repeat(3,1fr)}.closer h2{font-size:52px;line-height:56px}}
@media (min-width:900px){.hero{grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);align-items:center;padding:72px 0 96px}.display{font-size:76px;line-height:74px}.split{grid-template-columns:1fr 1fr;gap:64px}.section-head h2{font-size:40px;line-height:46px}.band{padding:96px 0}.closer{padding:112px 0}}
`.trim();

function exampleCard() {
  const e = EXAMPLE;
  return `<figure class="stack" aria-labelledby="example-caption">
<div class="card">
<p class="eyebrow"><span>Study ideas for</span><span>1 of 3</span></p>
<h2>${escapeHtml(e.topic)}</h2>
<h3>${escapeHtml(e.idea)}</h3>
<p class="quote"><strong>You wrote:</strong> “${escapeHtml(e.quote)}”</p>
<p class="why"><strong>Why:</strong> ${escapeHtml(e.why)}</p>
<p class="source"><span class="arrow">→</span> ${escapeHtml(e.source)}</p>
<p class="checked"><span class="pill">Checked by ${escapeHtml(REVIEWER)}</span></p>
</div>
<figcaption class="caption" id="example-caption">An example card. Yours starts from your own papers.</figcaption>
</figure>`;
}

// openSignup: /start is live (OPEN_SIGNUP at build time). Without it the first
// way in is the connector.
export function renderIndexPage({ openSignup = false, serverUrl = resourceUrl(PRODUCTION_ORIGIN) } = {}) {
  const primary = openSignup
    ? `<a class="button" href="/start">Find your paper</a>`
    : `<a class="button" href="/connect">Use it in Claude or ChatGPT</a>`;
  const secondary = openSignup ? `<a href="#assistant">Or use it in Claude or ChatGPT</a>` : `<a href="#how">How it works</a>`;
  const firstStep = openSignup
    ? `<h3>Start from a paper you wrote</h3><p>Search by your name or a title, or paste a DOI. Pick the paper that’s yours.</p>`
    : `<h3>Start from what you’re working on</h3><p>Tell your assistant the project you’re on or the problem you’re stuck on, in your own words.</p>`;

  const body = `<div class="landing">
<section class="wrap hero">
<div class="hero-copy">
<p class="eyebrow">Reading lists for researchers</p>
<h1 class="display">${escapeHtml(HEADLINE)}</h1>
<p class="lede">${escapeHtml(DESCRIPTION)}</p>
<div class="ctas">${primary}${secondary}</div>
</div>
${exampleCard()}
</section>

<section class="band tint" id="how" aria-labelledby="how-heading">
<div class="wrap">
<div class="section-head">
<h2 id="how-heading">Directions you missed, from work you’ve already done.</h2>
<p>Most recommendations start from what’s popular. Afterword starts from you: your abstract, your phrasing, the question you left open.</p>
</div>
<ol class="steps">
<li>${firstStep}</li>
<li><h3>We read it against what’s new</h3><p>Your work is matched to papers from the past year, and a person reads every page before it goes out.</p></li>
<li><h3>Get three directions</h3><p>Each idea quotes your own words, says why it matters now, and names a recent paper to start from. Want more? Five new picks every Monday.</p></li>
</ol>
</div>
</section>

<section class="band" id="assistant" aria-labelledby="assistant-heading">
<div class="wrap split">
<div>
<div class="section-head">
<h2 id="assistant-heading">Ask from inside Claude or ChatGPT.</h2>
<p>Add Afterword as a connector. Tell your assistant what you’re working on or stuck on, and it finds recent research papers that bear on it, then explains how each one helps.</p>
</div>
<div class="copyable"><p class="server"><code id="address">${escapeHtml(serverUrl)}</code></p><button type="button" class="linkbutton copy" data-copy="address" aria-label="Copy the address" hidden>Copy</button></div>
<div class="ctas"><a class="button ghost" href="${escapeHtml(claudeInstallUrl(serverUrl))}">Add to Claude</a><a href="/connect">All the ways to add it</a></div>
</div>
<div class="chat" aria-label="An example conversation">
<p class="msg you">I’m stuck on recruiting participants for a usability study of a technical manual. What’s been published on that?</p>
<p class="tool">Afterword · finding papers</p>
<p class="msg them">Here are five recent papers on recruiting for usability studies. The second one tested the same kind of manual you’re writing for, so start there: it bears directly on who you invite.</p>
</div>
</div>
</section>

<section class="band tint" aria-labelledby="trust-heading">
<div class="wrap">
<div class="section-head">
<h2 id="trust-heading">Made for people who read closely.</h2>
</div>
<ul class="principles">
<li><h3>Your words, not ours</h3><p>Every idea quotes what you wrote, so you can see exactly where it came from.</p></li>
<li><h3>Read by a person</h3><p>Pages are read by hand before anyone sees them.</p><span class="pill">Checked by ${escapeHtml(REVIEWER)}</span></li>
<li><h3>Yours to remove</h3><p>See, pause or delete your notes on <a href="/account">your account page</a>. Pages come down on request.</p></li>
</ul>
</div>
</section>

<section class="wrap closer" aria-labelledby="closer-heading">
<h2 id="closer-heading">Your next study is probably hiding in your last paper.</h2>
<div class="ctas">${primary}</div>
</section>
</div>`;

  const footer = `<footer class="wrap"><div class="col"><p><a href="/privacy">Privacy</a> · <a href="/connect">Connect</a> · <a href="/account">Your account</a> · Questions? <a href="mailto:${CONTACT}">${CONTACT}</a></p><p>Got a card at SIGDOC 2026? Scan it to open your page.</p></div></footer>`;
  const nav = `<nav class="nav" aria-label="Site"><a href="/connect">Connect</a><a href="/account">Sign in</a></nav>`;
  return layout({
    title: "Afterword",
    body,
    footer,
    nav,
    bare: true,
    head: `<meta name="description" content="${escapeHtml(DESCRIPTION)}">\n<style>${CSS}</style>\n<script src="/copy.js" defer></script>`,
    indexable: true,
  });
}
