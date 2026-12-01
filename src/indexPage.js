import { CONTACT, escapeHtml, layout } from "./site.js";
import { accountMcpUrl, claudeInstallUrl } from "./accountPages.js";
import { PRODUCTION_ORIGIN, resourceUrl } from "./oauth.js";

// The landing page at /about (public/about.html, written by scripts/build-site.js).
// Positioning (2026-11-26): a research coworker that reads the literature,
// so you don't miss the paper your work needs. The bottleneck example cards
// stay as proof. The first way in is the connector (/connect); /start (study
// ideas from your own paper) follows when OPEN_SIGNUP is on. It lists no
// authors: the SIGDOC 2026 pages stay at /a/<slug>, reached from the printed
// cards. Same tokens and faces as DESIGN.md (The Index Card); the landing
// layout and its example card are styled here, so no other page changes.

export const HEADLINE = "A research coworker that reads the literature, so you don’t miss the paper your work needs.";
export const DESCRIPTION =
  "Tell Afterword what you’re working on. It finds and screens the papers, and each week sends you the ones worth reading, in the order to read them.";
// The <title>: what a search result and a browser tab show. Under 60
// characters so a results page doesn't cut it.
export const TITLE = "Afterword · a research coworker that reads the literature";

export const SITE_NAME = "Afterword";

// Open Graph and Twitter tags, so a pasted link shows a title and description
// instead of a bare URL. /about uses the headline and description; /connect
// (src/connectPage.js) and /privacy (src/accountPages.js) pass their own.
// Every page shares one image, public/og.png (1200×630, the headline on an
// index card), so the card is the large kind. Re-render it with
// `node scripts/og-image.js` when the headline changes.
export const OG_IMAGE = `${PRODUCTION_ORIGIN}/og.png`;
export const OG_IMAGE_ALT = `${SITE_NAME}: ${HEADLINE}`;
export const socialTags = (url, title = HEADLINE, description = DESCRIPTION) =>
  [
    ["property", "og:type", "website"],
    ["property", "og:site_name", SITE_NAME],
    ["property", "og:url", url],
    ["property", "og:title", title],
    ["property", "og:description", description],
    ["property", "og:image", OG_IMAGE],
    ["property", "og:image:width", "1200"],
    ["property", "og:image:height", "630"],
    ["property", "og:image:alt", OG_IMAGE_ALT],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:title", title],
    ["name", "twitter:description", description],
    ["name", "twitter:image", OG_IMAGE],
  ]
    .map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escapeHtml(value)}">`)
    .join("\n");

// A <script type="application/ld+json"> tag. JSON.stringify leaves "<" alone,
// so a "</script>" inside a value would close the tag early; "<" becomes <
// (still the same string once the JSON is parsed), and so do ">" and "&", and
// the two line separators that older parsers read as a newline.
export const jsonLdScript = (data) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)}</script>`;

// Structured data for the landing page: the organization, the site and this
// page, tied together by @id so a crawler reads one graph. It states only what
// the page already says: no price, offer, rating or review, because none
// exists and Google penalises invented ones.
export function indexStructuredData(origin = PRODUCTION_ORIGIN) {
  const organization = `${origin}/#organization`;
  const website = `${origin}/#website`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": organization, name: SITE_NAME, url: `${origin}/` },
      { "@type": "WebSite", "@id": website, name: SITE_NAME, url: `${origin}/`, publisher: { "@id": organization } },
      { "@type": "WebPage", "@id": `${origin}/about#webpage`, url: `${origin}/about`, name: TITLE, description: DESCRIPTION, isPartOf: { "@id": website } },
    ],
  };
}

// The example cards in the hero: an illustrative bottleneck each, and a real
// paper that got past it (checked against arXiv on 2026-10-29; every one is
// inside the connector's three-year window). Each card's text says only what
// the paper's abstract says. Connector results aren't read by hand, so these
// cards carry no "Checked by" pill.
export const EXAMPLES = [
  {
    stuck: "My spiking network won’t train deeper. Gradients vanish before the early layers.",
    cite: "Guo et al., NeurIPS 2024",
    url: "https://arxiv.org/abs/2401.04486",
    title: "Take A Shortcut Back: Mitigating the Gradient Vanishing for Training Spiking Neural Networks",
    did: "Send the gradient straight from the loss to the shallow layers, with no cost at inference.",
    why: "Surrogate gradients alone still leave shallow layers with vanishing gradients.",
    tryThis: "Log per-layer gradient norms, then add loss shortcuts to your shallowest blocks.",
  },
  {
    stuck: "My VLA policy works in sim but pauses and jerks on the real arm.",
    cite: "Black et al., NeurIPS 2025",
    url: "https://arxiv.org/abs/2506.07339",
    title: "Real-Time Execution of Action Chunking Flow Policies",
    did: "Generate the next action chunk while the current one runs, freezing actions already committed.",
    why: "Same diagnosis: slow inference causes pauses and jerky moves at chunk boundaries.",
    tryThis: "If your VLA is diffusion- or flow-based, add real-time chunking at inference.",
  },
  {
    stuck: "In my MoE model, a few experts get almost every token and the rest sit idle.",
    cite: "Wang et al., arXiv 2024",
    url: "https://arxiv.org/abs/2408.15664",
    title: "Auxiliary-Loss-Free Load Balancing Strategy for Mixture-of-Experts",
    did: "Drop the balancing loss. Bias each expert’s routing score instead, updated from its recent load.",
    why: "A large balancing loss adds interfering gradients that hurt quality. The bias doesn’t.",
    tryThis: "Log tokens per expert, then add a load-updated bias before top-K routing.",
  },
];
// The landing copy without the cited paper titles, which are the authors'
// words: the copy rules (no "free", etc.) apply to our words only.
export const ownCopy = (html) => EXAMPLES.reduce((text, e) => text.split(e.title).join(""), html);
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
<p class="found"><a href="${escapeHtml(e.url)}">${escapeHtml(e.cite)}</a> got past it:</p>
<h3>${escapeHtml(e.title)}</h3>
<p class="why"><strong>What they did:</strong> ${escapeHtml(e.did)}</p>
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
// analytics: the PostHog <script> from src/webAnalytics.js, which only a
// production build passes. Empty by default, so tests and previews send nothing.
export function renderIndexPage({ openSignup = false, serverUrl = resourceUrl(PRODUCTION_ORIGIN), analytics = "" } = {}) {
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
<div class="copyable"><p class="server"><code id="address">${escapeHtml(accountMcpUrl(serverUrl))}</code></p><button type="button" class="linkbutton copy" data-copy="address" aria-label="Copy the address" hidden>Copy</button></div>
<div class="ctas"><a class="button ghost" href="${escapeHtml(claudeInstallUrl(accountMcpUrl(serverUrl)))}">Add to Claude</a><a href="/connect">All the ways to add it</a></div>
</div>
<div class="chat" aria-label="An example conversation">
<p class="msg you">My Mamba model falls behind a Transformer on tasks that need copying from the context. Has anyone figured this out?</p>
<p class="tool">Afterword · finding papers</p>
<p class="msg them">Waleffe et al. (2024) hit the same wall at 8B scale: pure Mamba lagged Transformers on copying and in-context learning. Their hybrid, with attention in 7% of layers, beat the Transformer on all 12 standard tasks they tested. Start there: <a href="https://arxiv.org/abs/2406.07887">An Empirical Study of Mamba-based Language Models</a>.</p>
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
  const nav = `<nav class="nav" aria-label="Site"><a href="/connect">Connect</a><a href="/sign-in">Sign in</a></nav>`;
  return layout({
    title: TITLE,
    body,
    footer,
    nav,
    bare: true,
    head: `<link rel="canonical" href="${PRODUCTION_ORIGIN}/about">\n<meta name="description" content="${escapeHtml(DESCRIPTION)}">\n${socialTags(`${PRODUCTION_ORIGIN}/about`)}\n${jsonLdScript(indexStructuredData())}\n<style>${CSS}</style>\n<script src="/copy.js" defer></script>\n<script src="${DECK_SCRIPT}" defer></script>${analytics ? `\n${analytics}` : ""}`,
    indexable: true,
  });
}
