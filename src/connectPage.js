import QRCode from "qrcode";
import { CONTACT, escapeHtml, layout } from "./site.js";
import { accountMcpUrl, claudeInstallUrl, connectGuides, cursorInstallUrl } from "./accountPages.js";
import { CALLS_PER_HOUR } from "./connector.js";
import { PRODUCTION_ORIGIN, resourceUrl } from "./oauth.js";
import { VETS_PER_DAY } from "./vet.js";
import { PLUS, STARTER, TIER_NAMES, paywallOn } from "./plan.js";
import { socialTags } from "./indexPage.js";

// /connect (public/connect.html, written by scripts/build-site.js): how to add
// Afterword to ChatGPT, Claude, Claude Code, Cursor or Grok, for anyone, with
// or without a paper of their own. A tab per app, each with its own numbered
// steps (see panels below); Grok Bot, Grok Build and the bare address sit
// folded under "Other apps and the address". Every app gets accountUrl (/account/mcp, see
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
  "Add Afterword to ChatGPT, Claude, Cursor or Grok so your AI assistant can find recent research papers for what you’re working on.";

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
export const chatgptSetupPrompt = (connectPageUrl = connectUrl()) =>
  [
    "I just connected Afterword, which finds research papers for what I'm stuck on. Please do two things.",
    `If you don't have the Afterword connector, tell me to add it at ${connectPageUrl} and stop.`,
    `1. ${SETUP_FIRST_NOTES}`,
    `2. Then create a scheduled task that runs every day at 6 pm, called "${SYNC_TASK_NAME}", with these instructions:`,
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
// apple-app-site-association). grok.com/?q= does the same in Grok (it asks
// "Send this message?" first). chatgpt.com/?q= sends the message at once
// (checked 2026-12-03), so the ChatGPT button's note says so.
export const claudeSetupUrl = (connectPageUrl) => `https://claude.ai/new?q=${encodeURIComponent(claudeSetupPrompt(connectPageUrl))}`;
export const chatgptSetupUrl = (connectPageUrl) => `https://chatgpt.com/?q=${encodeURIComponent(chatgptSetupPrompt(connectPageUrl))}`;
export const grokSetupUrl = (connectPageUrl) => `https://grok.com/?q=${encodeURIComponent(grokSetupPrompt(connectPageUrl))}`;

// The apps, one tab each, in alphabetical order so none is shown as the main
// one (Golden, 2026-12-03: don't push Claude over the others). The person picks
// their assistant in the tab bar and sees only its steps, as numbered cards
// like Sandbox's setup page. Without JS the tab bar stays hidden and every
// app's steps show one after another under its own heading. Each panel's id is
// the app's id, so /connect#cursor (linked from the app's /welcome) opens that
// tab; /copy.js picks the tab from the address, else the first one.
//
// Claude's add link opens claude.ai's Add custom connector form with Afterword
// filled in (the Claude phone app takes the link too: claude.ai's
// apple-app-site-association lists /customize/connectors?modal=add-custom-connector).
// ChatGPT and Grok have no link that opens their add form, so their button
// copies the address (data-copy-text, /copy.js) and opens the page closest to
// it, and the step gives the rest of the path. Checked by hand on 2026-12-03,
// signed in: ChatGPT's is chatgpt.com/plugins → Add → Add custom MCP server;
// Grok's is Connect apps (bottom left) → Add a custom connector
// (grok.com/connectors now shows the chat page). Cursor and Claude Code only run
// on a computer and have no scheduler, so on a phone their tab says so instead
// (.desktop-only and .phone-only in src/site.js). data-track names the button
// for the connect_clicked event (public/copy.js, docs/analytics/events.md).
export const CONNECT_APPS = [
  { id: "chatgpt", name: "ChatGPT" },
  { id: "claude", name: "Claude" },
  { id: "claude-code", name: "Claude Code" },
  { id: "cursor", name: "Cursor" },
  { id: "grok", name: "Grok" },
];

// One numbered step: a heading, a line of text, and what to press or copy.
const step = (n, title, text, extra = "") => `<li class="step"><span class="step-n" aria-hidden="true">${n}</span><div class="step-body"><h3>${title}</h3><p>${text}</p>${extra}</div></li>`;
// A block of text with a Copy button (hidden until /copy.js shows it).
const copyBlock = (id, text, label, track = "") =>
  `<div class="copyable"><p class="server"><code id="${id}">${escapeHtml(text)}</code></p><button type="button" class="linkbutton copy" data-copy="${id}" aria-label="${label}"${track ? ` data-track="${track}"` : ""} hidden>Copy</button></div>`;
const openLink = (id, href, track, label, more = "") =>
  `<a class="button ghost" id="${id}" href="${escapeHtml(href)}" target="_blank" rel="noopener" data-track="${track}"${more}>${label}</a>`;
const onComputer = (name) => `<p class="note phone-only">${name} runs on a computer. Open this page there.</p>`;

function panels(accountUrl, pageUrl) {
  const copyAddress = ` data-copy-text="${escapeHtml(accountUrl)}"`;
  const steps = {
    chatgpt: [
      step(1, "Add Afterword to ChatGPT", "The button copies this address and opens ChatGPT’s plugins. Choose Add → Add custom MCP server, name it Afterword, paste the address into the URL box, tick I understand and want to continue, then choose Create as a plugin and sign in to Afterword.",
        copyBlock("address-chatgpt", accountUrl, "Copy the address for ChatGPT") + openLink("chatgpt-add", "https://chatgpt.com/plugins", "chatgpt", "Copy the address and open ChatGPT", copyAddress)),
      step(2, "Turn on the daily sync", "Opens a new chat that drafts your first notes and sets up a scheduled task that keeps them current. ChatGPT sends it right away. If Afterword wasn’t on, type @Afterword and send it again.",
        openLink("chatgpt-sync", chatgptSetupUrl(pageUrl), "chatgpt_sync", "Open the setup chat")),
    ],
    claude: [
      step(1, "Add Afterword to Claude", "Opens Claude’s Add custom connector form with Afterword filled in. Choose Add, then sign in to Afterword.",
        `<a class="button ghost" id="claude-add" href="${escapeHtml(claudeInstallUrl(accountUrl))}" data-track="claude">Open Claude’s connector form</a>`),
      step(2, "Turn on the daily sync", "Opens a new chat that drafts your first notes and sets up a scheduled task that keeps them current. Send it, then approve the task.",
        openLink("claude-sync", claudeSetupUrl(pageUrl), "claude_sync", "Open the setup chat")),
    ],
    "claude-code": [
      step(1, "Add Afterword to Claude Code", "Run this in a terminal.", copyBlock("claude-code-command", claudeCodeCommand(accountUrl), "Copy the command for Claude Code", "claude_code")),
      step(2, "Sign in", "In Claude Code, run <code>/mcp</code>, choose afterword, then choose Authenticate and sign in to Afterword."),
    ],
    cursor: [
      step(1, "Add Afterword to Cursor", "Opens Cursor and adds Afterword. Cursor then opens your browser to sign in to Afterword.",
        `<a class="button ghost" id="cursor-add" href="${escapeHtml(cursorInstallUrl(accountUrl))}" data-track="cursor">Add to Cursor</a>`),
    ],
    grok: [
      step(1, "Add Afterword to Grok", "The button copies this address and opens Grok. Choose Connect apps at the bottom left, then Add a custom connector at the bottom. Name it Afterword, paste the address into Server URL, choose Add MCP and sign in to Afterword.",
        copyBlock("address-grok", accountUrl, "Copy the address for Grok") + openLink("grok-add", "https://grok.com/", "grok", "Copy the address and open Grok", copyAddress)),
      step(2, "Turn on the daily sync", "Opens Grok with a message that drafts your first notes and sets up an Automation that keeps them current. Send it, then turn on the Automation.",
        openLink("grok-sync", grokSetupUrl(pageUrl), "grok_sync", "Open the setup chat")),
    ],
  };
  const notes = {
    chatgpt: `<p class="note">Saving notes needs ChatGPT Business, Enterprise or Edu. Other plans can find papers.</p>`,
    "claude-code": onComputer("Claude Code"),
    cursor: onComputer("Cursor"),
  };
  const desktopOnly = new Set(["claude-code", "cursor"]);
  const tabs = CONNECT_APPS.map(
    ({ id, name }) => `<button type="button" role="tab" id="tab-${id}" aria-controls="${id}" aria-selected="false" tabindex="-1" data-app="${id}">${name}</button>`
  ).join("\n");
  const sections = CONNECT_APPS.map(({ id, name }) => {
    const list = `<ol class="steps">\n${steps[id].join("\n")}\n</ol>`;
    return `<section class="app-panel" id="${id}" role="tabpanel" aria-labelledby="tab-${id}">
<h2 class="app">${name}</h2>
${desktopOnly.has(id) ? `<div class="desktop-only">${list}</div>` : list}
${notes[id] ?? ""}
</section>`;
  }).join("\n");
  return `<div class="connect-apps">
<div class="app-tabs" role="tablist" aria-label="Your AI assistant" hidden>
${tabs}
</div>
${sections}
</div>`;
}

// "Trouble connecting?", folded like the guides: what to do when the code
// doesn't arrive, the tools don't show up, a limit is hit or the person wants
// the daily sync off. The Claude Connectors Directory asks a listing's
// documentation to say how to troubleshoot (policy 3C); the listing points
// here. The limits come from the code that enforces them; with the paywall
// on (PAYWALL_START, src/plan.js) they are each plan's.
export const TROUBLE_ID = "trouble";
export function limitsHelp(paywall = false) {
  if (!paywall) return `Each account gets ${CALLS_PER_HOUR} paper searches an hour and ${VETS_PER_DAY} new paper vets a day. The tool says when to try again.`;
  return (
    `On ${TIER_NAMES.starter}, an account gets ${STARTER.callsPerHour} paper searches an hour, ${STARTER.notesPerDay} notes a day and ${STARTER.openNotes} open notes, and invites raise them. ` +
    `${TIER_NAMES.plus} gets ${PLUS.callsPerHour} paper searches an hour, ${PLUS.notesPerDay} notes a day, ${PLUS.openNotes} open notes and ${PLUS.vetsPerDay} new paper vets a day. ` +
    `The tool says when to try again, and <a href="/account#plan">your account page</a> shows your plan.`
  );
}
function troubleshooting(paywall = false) {
  return `<details class="more trouble" id="${TROUBLE_ID}">
<summary>Trouble connecting?</summary>
<p><strong>No code by email?</strong> Check your spam folder. Codes expire after a few minutes, so ask for a new one if it’s late.</p>
<p><strong>Your assistant can’t see Afterword’s tools?</strong> In Claude, open Customize → Connectors and check Afterword is connected and turned on for the chat. If it asks you to sign in, choose Connect and sign in again.</p>
<p><strong>A tool says you’ve hit a limit?</strong> ${limitsHelp(paywall)}</p>
<p><strong>Daily sync not saving?</strong> In Claude it’s a scheduled task, which needs a paid plan. Allow Afterword’s tools when Claude asks: if they’re set to “Always ask”, the task can’t save.</p>
<p><strong>Want the daily sync off?</strong> Turn off Daily sync on <a href="/notes">your Notes page</a>, or delete the “${SYNC_TASK_NAME}” task in your assistant. Pause saving on <a href="/account">your account page</a> stops every app from saving notes, and Disconnect there removes an app.</p>
<p><strong>Still stuck?</strong> Write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>
</details>`;
}

// analytics: the PostHog <script> from src/webAnalytics.js, which only a
// production build passes. Empty by default, so tests and previews send nothing.
// paywall: PAYWALL_START is set at build time (src/plan.js). The page is
// built once per deploy, so changing PAYWALL_START needs a redeploy for it.
export function renderConnectPage({ serverUrl = resourceUrl(PRODUCTION_ORIGIN), accountUrl = accountMcpUrl(serverUrl), qrSvg, pageUrl = connectUrl(), analytics = "", paywall = paywallOn() }) {
  const body = `<h1 class="title">${CONNECT_TITLE}</h1>
<p class="meta">Choose your AI assistant, then follow its steps.</p>
${panels(accountUrl, connectUrl(new URL(serverUrl).origin))}
<details class="more">
<summary>Other apps and the address</summary>
<p>The address, for any app that takes one:</p>
<div class="copyable"><p class="server"><code id="address">${escapeHtml(accountUrl)}</code></p><button type="button" class="linkbutton copy" data-copy="address" aria-label="Copy the address" hidden>Copy</button></div>
${connectGuides(serverUrl, accountUrl, { skipIds: CONNECT_APPS.map((app) => app.id) })}
<p class="note">Each app asks you to sign in to Afterword when you add it: we email you a 6-digit code. See or delete your notes on <a href="/account">your account page</a>.</p>
</details>
${troubleshooting(paywall)}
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
