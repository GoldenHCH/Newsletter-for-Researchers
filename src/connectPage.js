import QRCode from "qrcode";
import { CONTACT, escapeHtml, layout } from "./site.js";
import { accountMcpUrl, claudeInstallUrl, connectGuides, cursorConfig, cursorInstallUrl, grokBuildCommand } from "./accountPages.js";
import { PRODUCTION_ORIGIN, resourceUrl } from "./oauth.js";
import { socialTags } from "./indexPage.js";

// /connect (public/connect.html, written by scripts/build-site.js): how to add
// Afterword to Claude, ChatGPT, Cursor or Grok, for anyone, with or without a
// paper of their own. Claude and ChatGPT take serverUrl (/mcp); Cursor and
// Grok take accountUrl (/account/mcp, see accountMcpUrl in
// src/accountPages.js). The QR code points back to this page, so it can be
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

// One block of text to copy. The Copy button stays hidden until /copy.js shows
// it, so without JS the text is still there to select.
function copyable(id, text, label, { code = false } = {}) {
  const inner = escapeHtml(text);
  const box = code ? `<code class="cmd" id="${id}">${inner}</code>` : `<p class="prompt" id="${id}">${inner}</p>`;
  return `<div class="copyable">${box}<button type="button" class="linkbutton copy" data-copy="${id}" aria-label="${escapeHtml(label)}" hidden>Copy</button></div>`;
}

function promptsSection(serverUrl, accountUrl) {
  return `<section class="prose prompts" aria-labelledby="prompts-heading">
<h2 id="prompts-heading">Copy and paste</h2>
<h3>Claude Code</h3>
<p>Paste this into Claude Code. It adds Afterword, then tells you how to sign in so it can save notes:</p>
${copyable("prompt-code", claudeCodePrompt(serverUrl), "Copy the prompt for Claude Code")}
<p>Or run the command yourself, then run <code>/mcp</code> and choose Authenticate for afterword:</p>
${copyable("command-code", claudeCodeCommand(serverUrl), "Copy the command", { code: true })}
<h3>Claude (claude.ai and Desktop)</h3>
<p><a class="button" href="${escapeHtml(claudeInstallUrl(serverUrl))}">Add Afterword to Claude</a></p>
<p>The link opens Customize → Connectors → Add custom connector with the address filled in. Check it and choose Add. Or paste the address there yourself:</p>
${copyable("address-claude", serverUrl, "Copy the address for Claude", { code: true })}
<p>Then send a first message, adding a sentence about your project after the colon:</p>
${FIRST_MESSAGES.map((m, n) => copyable(`message-${n + 1}`, m, `Copy: ${m}`)).join("\n")}
<p>The first time Claude saves a note, it shows a Connect card in the chat. Sign in there with your email.</p>
<h3>ChatGPT</h3>
<p>A workspace admin on Business, Enterprise or Edu adds the address under Plugins → Add custom MCP server. Then send the same first messages. On Pro it can find papers and read your notes but not save new ones.</p>
<p>Using the Code tab in the Claude desktop app? If a save says Afterword needs sign-in, save a note once from a claude.ai chat, or run <code>/mcp</code> in the Claude Code CLI.</p>
<h3>Cursor</h3>
<p><a class="button" href="${escapeHtml(cursorInstallUrl(accountUrl))}">Add Afterword to Cursor</a></p>
<p>Or add this to <code>~/.cursor/mcp.json</code> yourself:</p>
${copyable("config-cursor", cursorConfig(accountUrl), "Copy the Cursor configuration", { code: true })}
<p>Cursor then opens your browser to sign in to Afterword. Then send the same first messages.</p>
<h3>Grok (grok.com and the Grok apps)</h3>
<p>Go to <a href="https://grok.com/connectors">grok.com/connectors</a> and choose New Connector → Custom. Paste this address, then sign in:</p>
${copyable("address-grok", accountUrl, "Copy the address for Grok", { code: true })}
<p>Then send the same first messages.</p>
<h3>Grok Bot (desktop app)</h3>
<p>Choose Connect apps → Add a custom connector → Remote HTTPS. Paste this address, then sign in:</p>
${copyable("address-grok-bot", accountUrl, "Copy the address for Grok Bot", { code: true })}
<p>Then send the same first messages.</p>
<h3>Grok Build (the grok command)</h3>
<p>Run this, then open <code>/mcps</code> in Grok Build and press <code>i</code> on afterword to sign in:</p>
${copyable("command-grok-build", grokBuildCommand(accountUrl), "Copy the command for Grok Build", { code: true })}
<p>Then send the same first messages.</p>
</section>`;
}

// analytics: the PostHog <script> from src/webAnalytics.js, which only a
// production build passes. Empty by default, so tests and previews send nothing.
export function renderConnectPage({ serverUrl = resourceUrl(PRODUCTION_ORIGIN), accountUrl = accountMcpUrl(serverUrl), qrSvg, pageUrl = connectUrl(), analytics = "" }) {
  const body = `<h1 class="title">${CONNECT_TITLE}</h1>
<p class="meta">Tell your AI assistant what you’re working on or stuck on. Afterword finds recent research papers that bear on it, and your assistant explains how each one helps.</p>
<section class="subscribe connect" aria-labelledby="add-heading">
<h2 id="add-heading">Add Afterword to your assistant</h2>
<p>Paste this address where Claude or ChatGPT adds connectors. Cursor and Grok use a different address, shown in their steps.</p>
<div class="copyable"><p class="server"><code id="address">${escapeHtml(serverUrl)}</code></p><button type="button" class="linkbutton copy" data-copy="address" aria-label="Copy the address" hidden>Copy</button></div>
${connectGuides(serverUrl, accountUrl)}
</section>
${promptsSection(serverUrl, accountUrl)}
<section class="prose">
<h2>More to ask</h2>
<ul>
<li>“Find recent papers on getting reliable agreement between coders in a thematic analysis.”</li>
<li>“I’m stuck on how to recruit participants for a usability study of a technical manual. What has been published on that?”</li>
<li>“What did I save to my Afterword Library about intercoder reliability?” Your assistant searches the papers and posts you saved from your briefings.</li>
</ul>
<p>In Claude or ChatGPT, searching needs no account. The first time your assistant saves a note about your work, it asks you to sign in with your email: we send a 6-digit code, no password. Cursor and Grok ask you to sign in to Afterword when you add it. You can see, delete or pause your notes on <a href="/account">your account page</a>, and the <a href="/privacy">privacy page</a> says exactly what is kept.</p>
</section>
<section class="qr" aria-labelledby="qr-heading">
<h2 id="qr-heading">Share this page</h2>
<div class="qr-code" role="img" aria-label="QR code for ${escapeHtml(pageUrl)}">${qrSvg}</div>
<p class="meta">${escapeHtml(pageUrl.replace(/^https:\/\//, ""))}</p>
</section>`;
  // The canonical URL and og:url name the production page even when pageUrl
  // is something else, so a preview never competes with afterword.fyi.
  const head = `<link rel="canonical" href="${connectUrl()}">\n<meta name="description" content="${escapeHtml(CONNECT_DESCRIPTION)}">\n${socialTags(connectUrl(), CONNECT_TITLE, CONNECT_DESCRIPTION)}${analytics ? `\n${analytics}` : ""}`;
  return layout({ title: CONNECT_TITLE, body, footer, script: "/copy.js", head, indexable: true });
}
