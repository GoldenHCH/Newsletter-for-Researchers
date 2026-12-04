import QRCode from "qrcode";
import { CONTACT, escapeHtml, layout } from "./site.js";
import { accountMcpUrl, claudeInstallUrl, connectGuides, cursorInstallUrl } from "./accountPages.js";
import { CALLS_PER_HOUR } from "./connector.js";
import { PRODUCTION_ORIGIN, resourceUrl } from "./oauth.js";
import { VETS_PER_DAY } from "./vet.js";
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

// The daily sync: a scheduled task in the person's AI that, every evening,
// reads the day's chats and keeps their Afterword notes current. The button
// opens a new chat with this message typed in; the person presses Send and
// approves the task. It is written for anyone, with or without notes, so the
// same link works in the signup email and for a first visit. The task's
// instructions match the app's /welcome prompts word for word
// (app/src/app/welcome/welcome.constants.ts, SYNC_FROM_CHATS and SYNC_RULES;
// test/connect.test.js checks they stay the same).
export const SYNC_TASK_NAME = "Sync my research to Afterword";
export const SYNC_FROM_CHATS = "Look through my chats from the last 24 hours for research I worked on.";
export const SYNC_RULES =
  "First read my open Afterword notes. Save anything new I'm working on or stuck on, update notes that have changed, and mark notes I've solved as solved. Only save research problems. Skip personal matters and anything I didn't work on. If nothing changed, save nothing. When you call get_work_context, record_work or resolve_work, set source to 'daily_sync'.";
const SETUP_FIRST_NOTES =
  "Read my open Afterword notes. Then, from what you know about my research, draft up to 3 short notes on what I'm working on or stuck on that aren't there yet. Show them to me and ask what to change. Save them to Afterword only after I say they're right. If you don't know enough about my research, ask me a few questions first.";
export const claudeSetupPrompt = (connectPageUrl = connectUrl()) =>
  [
    "I just connected Afterword, which finds research papers for what I'm stuck on. Please do two things.",
    `If you don't have the Afterword connector, tell me to add it at ${connectPageUrl} and stop.`,
    `1. ${SETUP_FIRST_NOTES}`,
    `2. Then set up a scheduled task that runs every day at 6 pm, called "${SYNC_TASK_NAME}", with these instructions:`,
    `"${SYNC_FROM_CHATS} ${SYNC_RULES}"`,
    "Show me the task so I can schedule it. If you can't create scheduled tasks here, tell me and stop after step 1.",
  ].join("\n");
export const grokSetupPrompt = (connectPageUrl = connectUrl()) =>
  [
    "@Afterword I just connected Afterword, which finds research papers for what I'm stuck on. Please do two things.",
    `If you don't have the Afterword connector, tell me to add it at ${connectPageUrl} and stop.`,
    `1. ${SETUP_FIRST_NOTES}`,
    `2. Then create an Automation that runs every day at 6 pm, called "${SYNC_TASK_NAME}". Start its instructions with @Afterword so it uses the Afterword connector, like this:`,
    `"@Afterword ${SYNC_FROM_CHATS} ${SYNC_RULES}"`,
    "Show me the Automation so I can turn it on. If you can't create Automations here, tell me and stop after step 1.",
  ].join("\n");
// claude.ai/new?q= opens a new chat with the message typed in, not sent; on a
// phone the Claude app takes the link (/new is in claude.ai's
// apple-app-site-association). grok.com/?q= does the same in Grok.
export const claudeSetupUrl = (connectPageUrl) => `https://claude.ai/new?q=${encodeURIComponent(claudeSetupPrompt(connectPageUrl))}`;
export const grokSetupUrl = (connectPageUrl) => `https://grok.com/?q=${encodeURIComponent(grokSetupPrompt(connectPageUrl))}`;

// Two numbered buttons per app that can schedule: 1 adds Afterword (and signs
// the person in), 2 opens a chat that drafts their first notes and turns on the
// daily sync. Claude's add link also opens the Claude app's Add custom
// connector form on a phone (claude.ai's apple-app-site-association lists
// /customize/connectors?modal=add-custom-connector), and grok.com works in a
// phone's browser, so those two show everywhere. Cursor and Claude Code only
// run on a computer and have no scheduler, so phones get one line instead
// (.desktop-only and .phone-only in src/site.js). data-track names the button
// for the connect_clicked event (public/copy.js, docs/analytics/events.md).
// data-copy-text is copied to the clipboard on the click: Grok needs the
// address pasted, Claude Code needs the prompt pasted. The Claude Code button
// is hidden until /copy.js shows it, since without JS it can't copy.
function buttons(accountUrl, pageUrl) {
  return `<div class="connect-buttons">
<h2 class="app">Claude</h2>
<a class="button" id="claude" href="${escapeHtml(claudeInstallUrl(accountUrl))}" data-track="claude">1. Add Afterword to Claude</a>
<a class="button ghost" id="claude-sync" href="${escapeHtml(claudeSetupUrl(pageUrl))}" target="_blank" rel="noopener" data-track="claude_sync">2. Turn on the daily sync</a>
<p class="note">Step 2 opens a chat ready to send. Send it, then approve the task.</p>
<h2 class="app">Grok</h2>
<a class="button ghost" id="grok" href="https://grok.com/connectors" target="_blank" rel="noopener" data-track="grok" data-copy-text="${escapeHtml(accountUrl)}" data-note="grok-note">1. Add Afterword to Grok</a>
<p class="note" id="grok-note">Copies the address. Choose New Connector → Custom and paste it.</p>
<a class="button ghost" id="grok-sync" href="${escapeHtml(grokSetupUrl(pageUrl))}" target="_blank" rel="noopener" data-track="grok_sync">2. Turn on the daily sync</a>
<div class="desktop-only">
<h2 class="app">Cursor or Claude Code</h2>
<a class="button ghost" id="cursor" href="${escapeHtml(cursorInstallUrl(accountUrl))}" data-track="cursor">Add to Cursor</a>
<button type="button" class="button ghost" id="claude-code" data-track="claude_code" data-copy-text="${escapeHtml(claudeCodePrompt(accountUrl))}" data-note="claude-code-note" hidden>Copy for Claude Code</button>
<p class="note" id="claude-code-note" hidden>Paste it into Claude Code.</p>
</div>
<p class="note phone-only">Cursor or Claude Code? Open this page on your computer.</p>
</div>`;
}

// "Trouble connecting?", folded like the guides: what to do when the code
// doesn't arrive, the tools don't show up, a limit is hit or the person wants
// the daily sync off. The Claude Connectors Directory asks a listing's
// documentation to say how to troubleshoot (policy 3C); the listing points
// here. The limits come from the code that enforces them.
export const TROUBLE_ID = "trouble";
function troubleshooting() {
  return `<details class="more trouble" id="${TROUBLE_ID}">
<summary>Trouble connecting?</summary>
<p><strong>No code by email?</strong> Check your spam folder. Codes expire after a few minutes, so ask for a new one if it’s late.</p>
<p><strong>Your assistant can’t see Afterword’s tools?</strong> In Claude, open Customize → Connectors and check Afterword is connected and turned on for the chat. If it asks you to sign in, choose Connect and sign in again.</p>
<p><strong>A tool says you’ve hit a limit?</strong> Each account gets ${CALLS_PER_HOUR} paper searches an hour and ${VETS_PER_DAY} new paper vets a day. The tool says when to try again.</p>
<p><strong>Daily sync not saving?</strong> In Claude it’s a scheduled task, which needs a paid plan. Allow Afterword’s tools when Claude asks: if they’re set to “Always ask”, the task can’t save.</p>
<p><strong>Want the daily sync off?</strong> Turn off Daily sync on <a href="/notes">your Notes page</a>, or delete the “${SYNC_TASK_NAME}” task in your assistant. Pause saving on <a href="/account">your account page</a> stops every app from saving notes, and Disconnect there removes an app.</p>
<p><strong>Still stuck?</strong> Write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>
</details>`;
}

// analytics: the PostHog <script> from src/webAnalytics.js, which only a
// production build passes. Empty by default, so tests and previews send nothing.
export function renderConnectPage({ serverUrl = resourceUrl(PRODUCTION_ORIGIN), accountUrl = accountMcpUrl(serverUrl), qrSvg, pageUrl = connectUrl(), analytics = "" }) {
  const body = `<h1 class="title">${CONNECT_TITLE}</h1>
<p class="meta">Two taps: add Afterword, then turn on the daily sync that keeps your notes current.</p>
${buttons(accountUrl, connectUrl(new URL(serverUrl).origin))}
<details class="more">
<summary>ChatGPT, other apps and the address</summary>
<p>The address, for any app that takes one:</p>
<div class="copyable"><p class="server"><code id="address">${escapeHtml(accountUrl)}</code></p><button type="button" class="linkbutton copy" data-copy="address" aria-label="Copy the address" hidden>Copy</button></div>
${connectGuides(serverUrl, accountUrl, { omitIds: ["claude", "claude-code", "cursor", "grok"] })}
<p class="note">Each app asks you to sign in to Afterword when you add it: we email you a 6-digit code. See or delete your notes on <a href="/account">your account page</a>.</p>
</details>
${troubleshooting()}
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
