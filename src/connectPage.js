import QRCode from "qrcode";
import { CONTACT, escapeHtml, layout } from "./site.js";
import { connectGuides } from "./accountPages.js";
import { PRODUCTION_ORIGIN, resourceUrl } from "./oauth.js";

// /connect (public/connect.html, written by scripts/build-site.js): how to add
// Afterword to Claude or ChatGPT, for anyone at the conference, with or
// without a paper of their own. The QR code points back to this page, so it
// can be shown on a screen or printed. Follows DESIGN.md (The Index Card).

export const CONNECT_PATH = "/connect";
export const connectUrl = (origin = PRODUCTION_ORIGIN) => `${origin}${CONNECT_PATH}`;

// The QR code as inline SVG in the page's ink colour.
export function connectQrSvg(url = connectUrl()) {
  return QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#1A1F27", light: "#FFFFFF" } });
}

const footer = `<footer class="wrap"><div class="col"><p><a href="/privacy">Privacy</a> · Questions? <a href="mailto:${CONTACT}">${CONTACT}</a></p></div></footer>`;

export function renderConnectPage({ serverUrl = resourceUrl(PRODUCTION_ORIGIN), qrSvg, pageUrl = connectUrl() }) {
  const body = `<p class="greeting">For SIGDOC 2026, with or without a paper</p>
<h1 class="title">Find papers from inside Claude or ChatGPT</h1>
<p class="meta">Tell your AI assistant what you’re working on or stuck on. Afterword finds recent research papers that bear on it, and your assistant explains how each one helps.</p>
<section class="subscribe connect" aria-labelledby="add-heading">
<h2 id="add-heading">Add Afterword to your assistant</h2>
<p>Paste this address where your assistant adds connectors:</p>
<p class="server"><code>${escapeHtml(serverUrl)}</code></p>
${connectGuides(serverUrl)}
</section>
<section class="prose">
<h2>Then ask it</h2>
<ul>
<li>“Find recent papers on getting reliable agreement between coders in a thematic analysis.”</li>
<li>“I’m stuck on how to recruit participants for a usability study of a technical manual. What has been published on that?”</li>
<li>“Save what I’m stuck on to Afterword.”</li>
</ul>
<p>Searching needs no account. The first time your assistant saves a note about your work, it asks you to sign in with your email: we send a 6-digit code, no password. You can see, delete or pause your notes on <a href="/account">your account page</a>, and the <a href="/privacy">privacy page</a> says exactly what is kept.</p>
</section>
<section class="qr" aria-labelledby="qr-heading">
<h2 id="qr-heading">Share this page</h2>
<div class="qr-code" role="img" aria-label="QR code for ${escapeHtml(pageUrl)}">${qrSvg}</div>
<p class="meta">${escapeHtml(pageUrl.replace(/^https:\/\//, ""))}</p>
</section>`;
  return layout({ title: "Use Afterword in Claude or ChatGPT", body, footer });
}
