import { CONTACT, escapeHtml, layout } from "./site.js";
import { claudeInstallUrl } from "./accountPages.js";
import { PRODUCTION_ORIGIN, resourceUrl } from "./oauth.js";

// The landing page at / (public/index.html, written by scripts/build-site.js).
// Positioning: find the paper that already figured out your current
// bottleneck. The first way in is the connector (/connect); /start (study
// ideas from your own paper) follows when OPEN_SIGNUP is on. It lists no
// authors: the SIGDOC 2026 pages stay at /a/<slug>, reached from the printed
// cards. Same tokens and faces as DESIGN.md (The Index Card); the landing
// layout and its example card are styled here, so no other page changes.

export const HEADLINE = "Someone already figured out what you’re stuck on.";
export const DESCRIPTION =
  "Tell Afterword what’s blocking your research, in your own words. It finds the recent papers that already worked it out, and says which to read first and why.";

// The example cards in the hero, one bottleneck each, and what a recent paper
// did about it: illustrative, from no one's research. Connector results aren't
// read by hand, so these cards carry no "Checked by" pill.
const EXAMPLES = [
  {
    stuck: "My spiking network won’t train past a few layers. Gradients die at the spikes.",
    found: "Use a surrogate gradient for the spike, and normalize membrane potentials across time steps.",
    why: "Same setup as yours: LIF neurons, backprop through time, accuracy collapsing as depth grows.",
    tryThis: "Widen the surrogate and log each layer’s firing rate to find the silent ones.",
  },
  {
    stuck: "My VLA policy works in sim but jitters and stalls on the real arm.",
    found: "Predict short chunks of actions instead of one step at a time, and blend overlapping chunks.",
    why: "Their single-step policy jittered for the same reason: inference slower than the control loop.",
    tryThis: "Predict 8-step chunks and rerun your ten hardest real-robot tasks.",
  },
  {
    stuck: "In my MoE model, a few experts get almost every token and the rest sit idle.",
    found: "Add a load-balancing loss to the router, and cap each expert’s capacity so overflow tokens reroute.",
    why: "Same symptom as yours: the router collapses early, before the experts specialize.",
    tryThis: "Plot tokens per expert every 500 steps, then add the auxiliary loss at 0.01.",
  },
];
export const DECK_SCRIPT = "/deck.js";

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
.stack{justify-self:center;width:100%;max-width:440px;margin:0;padding:12px 8px 0}
.pile{position:relative}
.pile::before,.pile::after{content:"";position:absolute;inset:0;border:1px solid color-mix(in srgb,var(--border) 40%,transparent);border-radius:3px;background:var(--surface)}
.pile::before{transform:rotate(-4deg) translate(-6px,10px)}
.pile::after{transform:rotate(2.5deg) translate(8px,4px);background:var(--bg)}
.deck{position:relative;z-index:1;display:grid;grid-auto-flow:column;grid-auto-columns:100%;gap:16px;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x mandatory;scrollbar-width:none;border-radius:3px}
.deck::-webkit-scrollbar{display:none}
@media (prefers-reduced-motion:no-preference){.deck{scroll-behavior:smooth}}
.card{min-width:0;scroll-snap-align:start;scroll-snap-stop:always;padding:16px 20px 26px;border:1px solid color-mix(in srgb,var(--border) 55%,transparent);border-top:3px solid var(--rule);border-radius:3px;background:linear-gradient(var(--bg),var(--bg)) 0 0/100% 16px no-repeat,linear-gradient(to bottom,transparent 25px,var(--ruling) 25px) 0 16px/100% 26px repeat-y,var(--bg);line-height:26px}
.card p,.card h2,.card h3{margin:0;line-height:26px}
.card .eyebrow{display:flex;justify-content:space-between;gap:8px}
.card h2{font:600 21px/26px var(--serif)}
.card h3{margin-top:26px;font:600 19px/26px var(--serif);text-wrap:balance}
.card .found{margin-top:26px;font-size:15px;color:var(--muted)}
.card .found+h3{margin-top:0}
.card strong{color:var(--text);font-weight:600}
.card .why,.card .source{font-size:15px}
.card .source{color:var(--muted)}
.card .arrow{color:var(--ink)}
.deck-nav{position:relative;display:flex;align-items:center;justify-content:center;gap:4px;margin-top:20px}
.deck-nav[hidden]{display:none}
.deck-nav .step{display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;padding:0;border:0;border-radius:3px;background:none;color:var(--ink);font:600 19px/1 var(--sans);cursor:pointer}
.deck-nav .step:hover{background:var(--surface)}
.deck-nav .step:disabled{color:var(--border);background:none;cursor:default}
.dot{display:inline-flex;align-items:center;justify-content:center;width:24px;height:44px;padding:0;border:0;background:none;cursor:pointer}
.dot::before{content:"";width:8px;height:8px;border-radius:50%;box-shadow:inset 0 0 0 1px var(--border);transition:background-color 150ms ease-out}
.dot[aria-current="true"]::before{background:var(--ink);box-shadow:none}
.caption{position:relative;margin-top:16px;font-size:14px;line-height:20px;color:var(--muted);text-align:center}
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
@media (min-width:900px){.hero{grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);align-items:center;padding:72px 0 96px}.display{font-size:64px;line-height:64px}.split{grid-template-columns:1fr 1fr;gap:64px}.section-head h2{font-size:40px;line-height:46px}.band{padding:96px 0}.closer{padding:112px 0}}
`.trim();

function exampleCard(e, n) {
  return `<article class="card" id="idea-${n + 1}" aria-roledescription="slide" aria-label="Example ${n + 1} of ${EXAMPLES.length}">
<p class="eyebrow"><span>You’re stuck on</span><span>${n + 1} of ${EXAMPLES.length}</span></p>
<h2>“${escapeHtml(e.stuck)}”</h2>
<p class="found">A recent paper got past it:</p>
<h3>${escapeHtml(e.found)}</h3>
<p class="why"><strong>Why it fits:</strong> ${escapeHtml(e.why)}</p>
<p class="source"><span class="arrow">→</span> <strong>Try:</strong> ${escapeHtml(e.tryThis)}</p>
</article>`;
}

// A row of cards that scroll-snap, so a phone swipes and a trackpad scrolls
// through them with no JS. public/deck.js shows the arrows and dots.
function exampleDeck() {
  const dots = EXAMPLES.map((_, n) => `<button type="button" class="dot" data-deck-dot="${n}" aria-label="Example ${n + 1}"${n ? "" : ' aria-current="true"'}></button>`).join("");
  return `<figure class="stack" aria-labelledby="example-caption">
<div class="pile">
<div class="deck" id="ideas" tabindex="0" role="region" aria-roledescription="carousel" aria-label="Three example bottlenecks" data-deck>
${EXAMPLES.map(exampleCard).join("\n")}
</div>
</div>
<div class="deck-nav" hidden data-deck-nav><button type="button" class="step" data-deck-step="-1" aria-controls="ideas" aria-label="Previous example">←</button>${dots}<button type="button" class="step" data-deck-step="1" aria-controls="ideas" aria-label="Next example">→</button></div>
<figcaption class="caption" id="example-caption">Examples. Yours can be anything you’re stuck on.</figcaption>
</figure>`;
}

// openSignup: /start is live (OPEN_SIGNUP at build time), so the page also
// offers study ideas from your own paper.
export function renderIndexPage({ openSignup = false, serverUrl = resourceUrl(PRODUCTION_ORIGIN) } = {}) {
  const primary = `<a class="button" href="/connect">Use it in Claude or ChatGPT</a>`;
  const secondary = openSignup ? `<a href="#published">Already published? Start from your paper</a>` : `<a href="#how">How it works</a>`;
  const published = openSignup
    ? `
<section class="band" id="published" aria-labelledby="published-heading">
<div class="wrap">
<div class="section-head">
<h2 id="published-heading">Already published? Start from your paper.</h2>
<p>Afterword reads a paper you wrote and suggests three directions for your next study, each built on your own words, with a recent paper to start from.</p>
</div>
<div class="ctas"><a class="button ghost" href="/start">Find your paper</a></div>
</div>
</section>
`
    : "";

  const body = `<div class="landing">
<section class="wrap hero">
<div class="hero-copy">
<p class="eyebrow">For researchers who are stuck</p>
<h1 class="display">${escapeHtml(HEADLINE)}</h1>
<p class="lede">${escapeHtml(DESCRIPTION)}</p>
<div class="ctas">${primary}${secondary}</div>
</div>
${exampleDeck()}
</section>

<section class="band tint" id="how" aria-labelledby="how-heading">
<div class="wrap">
<div class="section-head">
<h2 id="how-heading">Describe the problem. Get the paper that cleared it.</h2>
<p>Keyword search makes you guess what the answer is called. Afterword starts from the problem: what you tried, what broke, where you’re stuck.</p>
</div>
<ol class="steps">
<li><h3>Say what’s blocking you</h3><p>In Claude or ChatGPT, describe the bottleneck the way you’d tell a colleague.</p></li>
<li><h3>It searches recent research</h3><p>Afterword looks through papers from the last three years for ones that hit the same wall.</p></li>
<li><h3>Read the one that fits</h3><p>Your assistant says why each paper fits your situation and what to try first.</p></li>
</ol>
</div>
</section>

<section class="band" id="assistant" aria-labelledby="assistant-heading">
<div class="wrap split">
<div>
<div class="section-head">
<h2 id="assistant-heading">Ask from inside Claude or ChatGPT.</h2>
<p>Add Afterword as a connector once. Then, whenever you hit a wall, ask, and it brings back the papers that got past it.</p>
</div>
<div class="copyable"><p class="server"><code id="address">${escapeHtml(serverUrl)}</code></p><button type="button" class="linkbutton copy" data-copy="address" aria-label="Copy the address" hidden>Copy</button></div>
<div class="ctas"><a class="button ghost" href="${escapeHtml(claudeInstallUrl(serverUrl))}">Add to Claude</a><a href="/connect">All the ways to add it</a></div>
</div>
<div class="chat" aria-label="An example conversation">
<p class="msg you">My Mamba model is fine on short inputs but forgets facts placed early in long sequences. Has anyone figured this out?</p>
<p class="tool">Afterword · finding papers</p>
<p class="msg them">Five recent papers tested recall in state-space models on long inputs. Start with the second: it adds a few attention layers to the SSM stack, a hybrid that fits a model like yours.</p>
</div>
</div>
</section>
${published}
<section class="band tint" aria-labelledby="trust-heading">
<div class="wrap">
<div class="section-head">
<h2 id="trust-heading">Made for people who read closely.</h2>
</div>
<ul class="principles">
<li><h3>Your words, not keywords</h3><p>Describe the problem the way you’d explain it to a colleague. No search syntax.</p></li>
<li><h3>Real, recent papers</h3><p>Every result is a published paper from the last three years, with a DOI you can check.</p></li>
<li><h3>Yours to remove</h3><p>See, pause or delete your notes on <a href="/account">your account page</a>. Pages come down on request.</p></li>
</ul>
</div>
</section>

<section class="wrap closer" aria-labelledby="closer-heading">
<h2 id="closer-heading">Before you solve it from scratch, check who already did.</h2>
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
    head: `<meta name="description" content="${escapeHtml(DESCRIPTION)}">\n<style>${CSS}</style>\n<script src="/copy.js" defer></script>\n<script src="${DECK_SCRIPT}" defer></script>`,
    indexable: true,
  });
}
