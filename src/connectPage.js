import QRCode from "qrcode";
import { CONTACT, escapeHtml, layout } from "./site.js";
import { accountMcpUrl, claudeInstallUrl, connectGuides, cursorInstallUrl } from "./accountPages.js";
import { PRODUCTION_ORIGIN, resourceUrl } from "./oauth.js";
import { socialTags } from "./indexPage.js";

// /connect (public/connect.html, written by scripts/build-site.js): how to add
// Afterword to Claude, ChatGPT, Cursor or Grok, for anyone, with or without a
// paper of their own. One button per app and almost no words (Golden,
// 2026-12-01: "WAY too many words"); the full steps sit folded under "ChatGPT,
// other apps and the address". Every app gets accountUrl (/account/mcp, see
// accountMcpUrl in src/accountPages.js), so people sign in when they add it;
// serverUrl (/mcp) is only the origin it is built from. The QR code points back to this page, so it can be
// shown on a screen or printed. Follows DESIGN.md (The Index Card). The page is
// indexable (listed in the sitemap): it has real content, and "add X to
// Claude" is something people search for.

export const CONNECT_PATH = "/connect";
export const connectUrl = (origin = PRODUCTION_ORIGIN) => `${origin}${CONNECT_PATH}`;

export const CONNECT_TITLE = "Connect your AI assistant to Afterword";
// The search-result snippet and the share card. 120 to 160 characters, so a
// results page shows all of it.
export const CONNECT_DESCRIPTION =
  "Add Afterword to Claude, ChatGPT, Cursor or Grok so your AI assistant can find recent research papers for what you’re working on.";

// The QR code as inline SVG in the page's ink colour.
export function connectQrSvg(url = connectUrl()) {
  return QRCode.toString(url, { type: "svg", errorCorrectionLevel: "M", margin: 2, color: { dark: "#1A1F27", light: "#FFFFFF" } });
}

const footer = `<footer class="wrap"><div class="col"><p><a href="/privacy">Privacy</a> · Questions? <a href="mailto:${CONTACT}">${CONTACT}</a></p></div></footer>`;

// The command Claude Code runs to add the connector, and the prompt that asks
// Claude Code to run it.
export const claudeCodeCommand = (serverUrl) => `claude mcp add --transport http afterword ${serverUrl}`;
export const claudeCodePrompt = (serverUrl) =>
  `Add the Afterword connector to Claude Code by running: ${claudeCodeCommand(serverUrl)}. Then tell me to run /mcp, choose afterword and choose Authenticate, so you can save notes about my work to my Afterword account.`;
export const FIRST_MESSAGES = ["Find recent papers on what I’m working on: …", "Save what I’m stuck on to Afterword."];

// The buttons, one per app, each a single tap. Claude's link also opens the
// Claude app's Add custom connector form on a phone (claude.ai's
// apple-app-site-association lists /customize/connectors?modal=add-custom-connector),
// and grok.com works in a phone's browser, so those two show everywhere.
// Cursor and Claude Code only run on a computer, so phones get one line
// instead (.desktop-only and .phone-only in src/site.js). data-track names the
// app for the connect_clicked event (public/copy.js, docs/analytics/events.md).
// data-copy-text is copied to the clipboard on the click: Grok needs the
// address pasted, Claude Code needs the prompt pasted. The Claude Code button
// is hidden until /copy.js shows it, since without JS it can't copy.
function buttons(serverUrl, accountUrl) {
  return `<div class="connect-buttons">
<a class="button" id="claude" href="${escapeHtml(claudeInstallUrl(accountUrl))}" data-track="claude">Add to Claude</a>
<a class="button ghost" id="grok" href="https://grok.com/connectors" target="_blank" rel="noopener" data-track="grok" data-copy-text="${escapeHtml(accountUrl)}" data-note="grok-note">Add to Grok</a>
<p class="note" id="grok-note">Copies the address. In Grok choose New Connector → Custom and paste it.</p>
<div class="desktop-only">
<a class="button ghost" id="cursor" href="${escapeHtml(cursorInstallUrl(accountUrl))}" data-track="cursor">Add to Cursor</a>
<button type="button" class="button ghost" id="claude-code" data-track="claude_code" data-copy-text="${escapeHtml(claudeCodePrompt(accountUrl))}" data-note="claude-code-note" hidden>Copy for Claude Code</button>
<p class="note" id="claude-code-note" hidden>Paste it into Claude Code.</p>
</div>
<p class="note phone-only">Cursor or Claude Code? Open this page on your computer.</p>
</div>`;
}

// analytics: the PostHog <script> from src/webAnalytics.js, which only a
// production build passes. Empty by default, so tests and previews send nothing.
export function renderConnectPage({ serverUrl = resourceUrl(PRODUCTION_ORIGIN), accountUrl = accountMcpUrl(serverUrl), qrSvg, pageUrl = connectUrl(), analytics = "" }) {
  const body = `<h1 class="title">${CONNECT_TITLE}</h1>
<p class="meta">Pick your app. Then ask it: “${escapeHtml(FIRST_MESSAGES[0])}”</p>
${buttons(serverUrl, accountUrl)}
<details class="more">
<summary>ChatGPT, other apps and the address</summary>
<p>The address, for any app that takes one:</p>
<div class="copyable"><p class="server"><code id="address">${escapeHtml(accountUrl)}</code></p><button type="button" class="linkbutton copy" data-copy="address" aria-label="Copy the address" hidden>Copy</button></div>
${connectGuides(serverUrl, accountUrl, { omitIds: ["claude", "claude-code", "cursor", "grok"] })}
<p class="note">Each app asks you to sign in to Afterword when you add it: we email you a 6-digit code. See or delete your notes on <a href="/account">your account page</a>.</p>
</details>
<section class="qr desktop-only" aria-labelledby="qr-heading">
<h2 id="qr-heading">On your phone?</h2>
<div class="qr-code" role="img" aria-label="QR code for ${escapeHtml(pageUrl)}">${qrSvg}</div>
<p class="meta">Scan to open this page there.</p>
</section>`;
  // The canonical URL and og:url name the production page even when pageUrl
  // is something else, so a preview never competes with afterword.fyi.
  const head = `<link rel="canonical" href="${connectUrl()}">\n<meta name="description" content="${escapeHtml(CONNECT_DESCRIPTION)}">\n${socialTags(connectUrl(), CONNECT_TITLE, CONNECT_DESCRIPTION)}${analytics ? `\n${analytics}` : ""}`;
  return layout({ title: CONNECT_TITLE, body, footer, script: "/copy.js", head, indexable: true });
}
