import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import {  CONNECT_DESCRIPTION, CONNECT_PATH, CONNECT_TITLE, SYNC_FROM_CHATS, SYNC_RULES, SYNC_TASK_NAME, TROUBLE_ID, claudeCodeCommand, claudeSetupPrompt, claudeSetupUrl, grokSetupPrompt, grokSetupUrl, claudeCodePrompt, connectQrSvg, connectUrl, renderConnectPage , chatgptSetupPrompt, chatgptSetupUrl, CONNECT_APPS } from "../src/connectPage.js";
import { accountMcpUrl, claudeInstallUrl, cursorConfig, cursorInstallUrl, grokBuildCommand, renderAccountPage } from "../src/accountPages.js";
import { ownCopy, renderIndexPage } from "../src/indexPage.js";
import { CALLS_PER_HOUR } from "../src/connector.js";
import { CONTACT, escapeHtml } from "../src/site.js";
import { VETS_PER_DAY } from "../src/vet.js";

const SERVER = "https://afterword.fyi/mcp";
// Cursor and Grok add the same connector at its second address.
const ACCOUNT = "https://afterword.fyi/account/mcp";
const CURSOR_CONFIG = '{"mcpServers":{"afterword":{"url":"https://afterword.fyi/account/mcp"}}}';
// base64 of {"url":"https://afterword.fyi/account/mcp"}, URL-encoded
const CURSOR_LINK = "cursor://anysphere.cursor-deeplink/mcp/install?name=afterword&config=eyJ1cmwiOiJodHRwczovL2FmdGVyd29yZC5meWkvYWNjb3VudC9tY3AifQ%3D%3D";
// Every app, Claude included, adds the sign-in address (/account/mcp).
const INSTALL = "https://claude.ai/customize/connectors?modal=add-custom-connector&amp;connectorName=Afterword&amp;connectorUrl=https%3A%2F%2Fafterword.fyi%2Faccount%2Fmcp";
// The text of the block a Copy button copies, by its id.
const unescape = (text) => text?.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const block = (html, id) => unescape(html.match(new RegExp(`id="${id}">([^<]*)<`))?.[1]);
// The guides list, as both /connect and the account page render it.
const guidesOf = (html) => html.slice(html.indexOf('<ul class="guides">'), html.indexOf("</ul>", html.indexOf('<ul class="guides">')));
// The guides one by one. The first five carry an id (GUIDE_IDS) so /welcome can link to /connect#cursor and so on.
const GUIDE_IDS = ["claude", "claude-code", "chatgpt", "cursor", "grok"];
const itemsOf = (html) => guidesOf(html).split(/<li(?: id="[^"]*")?>/).slice(1);
const decodeCursor = (href) => Buffer.from(new URL(href).searchParams.get("config"), "base64").toString("utf8");
const FREE = /\b(free|gratis)\b|免费/i;

describe("/connect", () => {
  // The value of an attribute on the element with this id.
  const attr = (html, id, name) => unescape(html.match(new RegExp(`<[^>]*\\sid="${id}"[^>]*>`))?.[0].match(new RegExp(`\\s${name}="([^"]*)"`))?.[1]);
  const buttonsOf = (html) => html.slice(html.indexOf('<div class="connect-buttons">'), html.indexOf('<details class="more">'));

  const APP_IDS = ["chatgpt", "claude", "claude-code", "cursor", "grok"];
  const panelOf = (html, id) => {
    const start = html.indexOf(`<section class="app-panel" id="${id}"`);
    return html.slice(start, html.indexOf("</section>", start));
  };
  const stepTitles = (html, id) => [...panelOf(html, id).matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1]);

  it("has a tab for each app, in alphabetical order, none picked out over the others", async () => {
    const html = renderConnectPage({ qrSvg: await connectQrSvg() });
    expect(html).toContain('<h1 class="title">Connect your AI assistant to Afterword</h1>');
    expect(html).toContain('<p class="meta">Choose your AI assistant, then follow its steps.</p>');
    expect(CONNECT_APPS.map((app) => app.id)).toEqual(APP_IDS);
    const tabs = [...html.matchAll(/<button type="button" role="tab" id="tab-([^"]+)" aria-controls="([^"]+)" aria-selected="false" tabindex="-1" data-app="([^"]+)">([^<]+)<\/button>/g)];
    expect(tabs.map((m) => m[4])).toEqual(["ChatGPT", "Claude", "Claude Code", "Cursor", "Grok"]);
    for (const m of tabs) expect([m[1], m[2], m[3]]).toEqual([m[1], m[1], m[1]]);
    // The tab bar needs JS, so it starts hidden and every panel shows under its own heading.
    expect(html).toContain('<div class="app-tabs" role="tablist" aria-label="Your AI assistant" hidden>');
    for (const { id, name } of CONNECT_APPS) {
      expect(html).toContain(`<section class="app-panel" id="${id}" role="tabpanel" aria-labelledby="tab-${id}">\n<h2 class="app">${name}</h2>`);
      expect(panelOf(html, id)).not.toContain(" hidden>\n<h2");
    }
    // No primary button: every app's buttons look the same (DESIGN.md allows at most one).
    expect(html.match(/class="button"/g)).toBeNull();
    expect(html).not.toMatch(FREE);
    expect(html).not.toContain("SIGDOC");
    expect(connectUrl()).toBe(`https://afterword.fyi${CONNECT_PATH}`);
  });

  it("gives each app numbered steps", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(stepTitles(html, "chatgpt")).toEqual(["Add Afterword to ChatGPT", "Turn on the daily sync"]);
    expect(stepTitles(html, "claude")).toEqual(["Add Afterword to Claude", "Turn on the daily sync"]);
    expect(stepTitles(html, "claude-code")).toEqual(["Add Afterword to Claude Code", "Sign in"]);
    expect(stepTitles(html, "cursor")).toEqual(["Add Afterword to Cursor"]);
    expect(stepTitles(html, "grok")).toEqual(["Add Afterword to Grok", "Turn on the daily sync"]);
    for (const id of APP_IDS) {
      const numbers = [...panelOf(html, id).matchAll(/<span class="step-n" aria-hidden="true">(\d)<\/span>/g)].map((m) => Number(m[1]));
      expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    }
  });

  it("opens claude.ai's prefilled form, which the Claude phone app also handles", () => {
    expect(claudeInstallUrl(ACCOUNT)).toBe(INSTALL.replaceAll("&amp;", "&"));
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(html).toContain(`<a class="button ghost" id="claude-add" href="${INSTALL}" data-track="claude">Open Claude’s connector form</a>`);
    expect(new URL(attr(html, "claude-add", "href")).searchParams.get("connectorUrl")).toBe(ACCOUNT);
  });

  // grok.com/connectors shows the chat page when signed in (checked
  // 2026-12-03), so the button opens grok.com and the step gives the path.
  it("copies the account address for Grok, opens grok.com and names the real path to the add form", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(attr(html, "grok-add", "href")).toBe("https://grok.com/");
    expect(attr(html, "grok-add", "target")).toBe("_blank");
    expect(attr(html, "grok-add", "data-copy-text")).toBe(ACCOUNT);
    expect(block(html, "address-grok")).toBe(ACCOUNT);
    expect(panelOf(html, "grok")).toContain("Choose Connect apps at the bottom left, then Add a custom connector at the bottom. Name it Afterword, paste the address into Server URL, choose Add MCP and sign in to Afterword.");
    expect(html).not.toContain("grok.com/connectors");
    expect(html).not.toContain("New Connector");
  });

  it("copies the account address for ChatGPT and opens chatgpt.com/plugins", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(attr(html, "chatgpt-add", "href")).toBe("https://chatgpt.com/plugins");
    expect(attr(html, "chatgpt-add", "target")).toBe("_blank");
    expect(attr(html, "chatgpt-add", "data-copy-text")).toBe(ACCOUNT);
    expect(block(html, "address-chatgpt")).toBe(ACCOUNT);
    expect(panelOf(html, "chatgpt")).toContain("Choose Add → Add custom MCP server, name it Afterword, paste the address into the URL box, tick I understand and want to continue, then choose Create as a plugin and sign in to Afterword.");
    expect(panelOf(html, "chatgpt")).toContain("Saving notes needs ChatGPT Business, Enterprise or Edu.");
  });

  it("turns on the daily sync in ChatGPT as a scheduled task, and says ChatGPT sends it at once", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const url = new URL(attr(html, "chatgpt-sync", "href"));
    expect(`${url.origin}${url.pathname}`).toBe("https://chatgpt.com/");
    expect(url.searchParams.get("q")).toBe(chatgptSetupPrompt());
    expect(chatgptSetupPrompt()).toContain(`called "${SYNC_TASK_NAME}"`);
    expect(chatgptSetupPrompt()).toContain(`"${SYNC_FROM_CHATS} ${SYNC_RULES}"`);
    expect(chatgptSetupPrompt()).toContain("If you can't create scheduled tasks here, tell me and stop after step 1.");
    expect(chatgptSetupUrl()).toBe(attr(html, "chatgpt-sync", "href"));
    // chatgpt.com/?q= sends at once (checked 2026-12-03), so the step says so.
    expect(panelOf(html, "chatgpt")).toContain("ChatGPT sends it right away. If Afterword wasn’t on, type @Afterword and send it again.");
  });

  it("shows Cursor's and Claude Code's steps only on a computer, with one line for phones instead", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    for (const [id, name] of [["cursor", "Cursor"], ["claude-code", "Claude Code"]]) {
      expect(panelOf(html, id)).toContain('<div class="desktop-only"><ol class="steps">');
      expect(panelOf(html, id)).toContain(`<p class="note phone-only">${name} runs on a computer. Open this page there.</p>`);
    }
    // The QR code is for moving to a phone, so it only shows on a computer.
    expect(html).toMatch(/<section class="qr desktop-only"[^>]*>\n<h2 id="qr-heading">On your phone\?<\/h2>/);
    expect(html).toContain('aria-label="QR code for https://afterword.fyi/connect"');
  });

  it("gives Cursor its install link and Claude Code the command to run, both on the right address", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(attr(html, "cursor-add", "href")).toBe(CURSOR_LINK);
    expect(Buffer.from(new URL(CURSOR_LINK).searchParams.get("config"), "base64").toString("utf8")).toBe('{"url":"https://afterword.fyi/account/mcp"}');
    expect(block(html, "claude-code-command")).toBe(claudeCodeCommand(ACCOUNT));
    expect(claudeCodeCommand(ACCOUNT)).toBe(`claude mcp add --transport http afterword ${ACCOUNT}`);
    expect(panelOf(html, "claude-code")).toContain("In Claude Code, run <code>/mcp</code>, choose afterword, then choose Authenticate and sign in to Afterword.");
    expect(html).toContain('<script src="/copy.js" defer></script>');
  });

  it("names each button's app for the connect_clicked event", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const tracked = [...html.matchAll(/data-track="([^"]+)"/g)].map((m) => m[1]);
    expect(tracked).toEqual(["chatgpt", "chatgpt_sync", "claude", "claude_sync", "claude_code", "cursor", "grok", "grok_sync"]);
  });

  it("folds the other apps and the address under one link", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const more = html.slice(html.indexOf('<details class="more">'), html.indexOf("</details>"));
    expect(more).toContain("<summary>Other apps and the address</summary>");
    expect(block(html, "address")).toBe(ACCOUNT);
    expect(more).toContain('data-copy="address"');
    // The tabs cover the main apps, so the folded list keeps only the rest.
    expect(itemsOf(html).map((item) => item.match(/<strong>([^<]+)<\/strong>/)[1])).toEqual(["Grok Bot", "Grok Build"]);
    expect(more).toContain(`<code class="cmd">grok mcp add afterword ${ACCOUNT}</code>`);
    expect(more).toContain("Each app asks you to sign in to Afterword when you add it");
    expect(more).toContain('<a href="/account">your account page</a>');
  });

  it("folds a troubleshooting section after the guides, with the limits the tools enforce", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const start = html.indexOf(`<details class="more trouble" id="${TROUBLE_ID}">`);
    expect(start).toBeGreaterThan(html.indexOf('<details class="more">'));
    const trouble = html.slice(start, html.indexOf("</details>", start));
    expect(trouble).toContain("<summary>Trouble connecting?</summary>");
    expect(trouble).toContain("Customize → Connectors");
    expect(trouble).toContain(`${CALLS_PER_HOUR} paper searches an hour and ${VETS_PER_DAY} new paper vets a day`);
    expect(trouble).toContain('Turn off Daily sync on <a href="/notes">your Notes page</a>');
    expect(trouble).toContain(`delete the “${SYNC_TASK_NAME}” task`);
    expect(trouble).toContain('Pause saving on <a href="/account">your account page</a>');
    expect(trouble).toContain(`<a href="mailto:${CONTACT}">${CONTACT}</a>`);
    expect(trouble).not.toMatch(FREE);
  });

  it("uses each id once, so /connect#cursor and /connect#chatgpt open those tabs", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    for (const id of APP_IDS) expect(html.match(new RegExp(`\\sid="${id}"`, "g"))).toHaveLength(1);
    const allIds = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(allIds).size).toBe(allIds.length);
    for (const id of [...html.matchAll(/(?:data-copy|aria-controls|aria-labelledby)="([^"]+)"/g)].map((m) => m[1])) expect(allIds).toContain(id);
  });

  it("is indexable: canonical, a plain-words description and share tags, no noindex", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(html).not.toContain("noindex");
    expect(html).toContain('<link rel="canonical" href="https://afterword.fyi/connect">');
    expect(html).toContain(`<meta name="description" content="${CONNECT_DESCRIPTION}">`);
    expect(CONNECT_DESCRIPTION.length).toBeGreaterThanOrEqual(120);
    expect(CONNECT_DESCRIPTION.length).toBeLessThanOrEqual(160);
    for (const assistant of ["Claude", "ChatGPT", "Cursor", "Grok"]) expect(CONNECT_DESCRIPTION).toContain(assistant);
    expect(CONNECT_DESCRIPTION).not.toMatch(FREE);
    expect(html).toContain('<meta property="og:url" content="https://afterword.fyi/connect">');
    expect(html).toContain(`<meta property="og:title" content="${CONNECT_TITLE}">`);
    expect(CONNECT_TITLE).toBe("Connect your AI assistant to Afterword");
  });

  it("names the production page as canonical even when rendered for another address", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>", pageUrl: "https://preview.example.test/connect" });
    expect(html).toContain('<link rel="canonical" href="https://afterword.fyi/connect">');
    expect(html).not.toMatch(/(href|content)="https:\/\/preview\.example\.test/);
  });

  it("follows a preview deployment's origin for both addresses", () => {
    const serverUrl = "https://p.vercel.app/mcp";
    const html = renderConnectPage({ qrSvg: "<svg></svg>", serverUrl });
    expect(accountMcpUrl(serverUrl)).toBe("https://p.vercel.app/account/mcp");
    expect(block(html, "address")).toBe("https://p.vercel.app/account/mcp");
    expect(attr(html, "grok-add", "data-copy-text")).toBe("https://p.vercel.app/account/mcp");
    expect(block(html, "claude-code-command")).toContain("https://p.vercel.app/account/mcp");
    expect(new URL(attr(html, "claude-add", "href")).searchParams.get("connectorUrl")).toBe("https://p.vercel.app/account/mcp");
    expect(html).not.toContain("afterword.fyi/account/mcp");
    expect(html).not.toContain("afterword.fyi/mcp");
  });

  it("escapes an odd address exactly once in every attribute and block", () => {
    const odd = 'https://x.test/a&b"c<d>é/mcp';
    expect(decodeCursor(cursorInstallUrl(odd))).toBe(JSON.stringify({ url: odd }));
    expect(cursorConfig(odd)).toBe(JSON.stringify({ mcpServers: { afterword: { url: odd } } }));
    expect(grokBuildCommand(odd)).toBe(`grok mcp add afterword ${odd}`);
    const html = renderConnectPage({ qrSvg: "<svg></svg>", accountUrl: odd });
    expect(html).not.toMatch(/&amp;(amp|quot|lt|gt|#39);/);
    expect(html).not.toContain('a&b"c<d>');
    expect(attr(html, "grok-add", "data-copy-text")).toBe(odd);
    expect(block(html, "address-chatgpt")).toBe(odd);
    expect(decodeCursor(attr(html, "cursor-add", "href"))).toBe(JSON.stringify({ url: odd }));
    expect(html).toContain(`<code class="cmd">grok mcp add afterword ${escapeHtml(odd)}</code>`);
    expect(block(html, "address")).toBe(odd);
    expect(new URL(attr(html, "claude-add", "href")).searchParams.get("connectorUrl")).toBe(odd);
  });

  it("shares its guides with the account page, which keeps every app and id", () => {
    const account = renderAccountPage({ email: "ann@umn.edu", account: null, follows: [], next: { label: "Monday" } });
    const names = (html) => [...guidesOf(html).matchAll(/<li(?: id="[^"]*")?><strong>([^<]+)<\/strong>/g)].map((m) => m[1]);
    const connect = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(names(account)).toEqual(["Claude", "Claude Code:", "ChatGPT", "Cursor:", "Grok", "Grok Bot", "Grok Build"]);
    expect(names(connect)).toEqual(["Grok Bot", "Grok Build"]);
    for (const item of itemsOf(connect)) expect(itemsOf(account)).toContain(item);
    for (const id of GUIDE_IDS) expect(guidesOf(account)).toContain(`<li id="${id}">`);
    expect(itemsOf(account)).toHaveLength(7);
    expect(account).toContain("Paste this address where your assistant adds connectors, then sign in to Afterword.");
    expect(account).toContain(`<a href="${escapeHtml(CURSOR_LINK)}">Add Afterword to Cursor</a>`);
    expect(account).not.toMatch(FREE);
  });

  it("turns on the daily sync: a new Claude chat with the setup message typed in", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const href = attr(html, "claude-sync", "href");
    const url = new URL(href);
    expect(`${url.origin}${url.pathname}`).toBe("https://claude.ai/new");
    expect(url.searchParams.get("q")).toBe(claudeSetupPrompt());
    expect(href).toBe(claudeSetupUrl());
    expect(attr(html, "claude-sync", "target")).toBe("_blank");
    const prompt = claudeSetupPrompt();
    expect(prompt).toContain(`called "${SYNC_TASK_NAME}"`);
    expect(prompt).toContain("runs every day at 6 pm");
    expect(prompt).toContain(`"${SYNC_FROM_CHATS} ${SYNC_RULES}"`);
    // Works for people with notes already, and stops cleanly when the connector isn't there yet.
    expect(prompt).toContain("Read my open Afterword notes.");
    expect(prompt).toContain("If you don't have the Afterword connector, tell me to add it at https://afterword.fyi/connect and stop.");
    expect(prompt).toContain("If you can't create scheduled tasks here, tell me and stop after step 1.");
    expect(prompt).not.toMatch(FREE);
  });

  it("turns on the daily sync in Grok as an Automation that mentions @Afterword", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const url = new URL(attr(html, "grok-sync", "href"));
    expect(`${url.origin}${url.pathname}`).toBe("https://grok.com/");
    expect(url.searchParams.get("q")).toBe(grokSetupPrompt());
    expect(grokSetupPrompt()).toMatch(/^@Afterword /);
    expect(grokSetupPrompt()).toContain(`"@Afterword ${SYNC_FROM_CHATS} ${SYNC_RULES}"`);
    expect(grokSetupUrl()).toBe(attr(html, "grok-sync", "href"));
  });

  it("gives the daily sync the same instructions as the app's /welcome prompts", () => {
    const constants = readFileSync(new URL("../app/src/app/welcome/welcome.constants.ts", import.meta.url), "utf8");
    const value = (key) => constants.match(new RegExp(`${key}:\\s*\n?\\s*(["'])((?:(?!\\1).)*)\\1`))?.[2];
    expect(value("SYNC_FROM_CHATS")).toBe(SYNC_FROM_CHATS);
    expect(value("SYNC_RULES").replaceAll("\\'", "'")).toBe(SYNC_RULES);
    expect(value("TASK_NAME")).toBe(`"${SYNC_TASK_NAME}"`);
  });
});

describe("landing page", () => {
  // The landing page at / is built (src/indexPage.js), so test what it renders.
  const html = renderIndexPage();

  it("points people to /connect, with the address to copy", () => {
    expect(html).toContain("Ask from inside Claude or ChatGPT.");
    expect(html).toContain('<code id="address">https://afterword.fyi/account/mcp</code>');
    expect(html).toContain('data-copy="address"');
    expect(html).toContain('<script src="/copy.js" defer></script>');
    expect(html).toContain('<a href="/connect">');
    expect(ownCopy(html)).not.toMatch(/\bfree\b/i);
  });
});
