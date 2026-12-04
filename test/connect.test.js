import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { CONNECT_DESCRIPTION, CONNECT_PATH, CONNECT_TITLE, SYNC_FROM_CHATS, SYNC_RULES, SYNC_TASK_NAME, TROUBLE_ID, claudeCodeCommand, claudeSetupPrompt, claudeSetupUrl, grokSetupPrompt, grokSetupUrl, claudeCodePrompt, connectQrSvg, connectUrl, renderConnectPage } from "../src/connectPage.js";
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

  it("leads with one button per app and few words", async () => {
    const html = renderConnectPage({ qrSvg: await connectQrSvg() });
    expect(html).toContain("<title>Connect your AI assistant to Afterword</title>");
    expect(html).toContain('<h1 class="title">Connect your AI assistant to Afterword</h1>');
    expect(html).not.toContain("SIGDOC");
    const labels = [...buttonsOf(html).matchAll(/class="button[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(labels).toEqual([
      "1. Add Afterword to Claude",
      "2. Turn on the daily sync",
      "1. Add Afterword to Grok",
      "2. Turn on the daily sync",
      "Add to Cursor",
      "Copy for Claude Code",
    ]);
    // One primary button; the rest are the quieter ghost style (DESIGN.md: one primary per surface).
    expect(html.match(/class="button"/g)).toHaveLength(1);
    // Everything above the fold: the visible words outside the folded section stay short.
    const shown = (html.slice(html.indexOf("<h1"), html.indexOf('<details class="more">')).replace(/<[^>]+>/g, " ").match(/[\p{L}’]+/gu) ?? []).length;
    expect(shown).toBeLessThanOrEqual(90);
    expect(html).not.toMatch(FREE);
    expect(connectUrl()).toBe(`https://afterword.fyi${CONNECT_PATH}`);
  });

  it("opens claude.ai's prefilled form, which the Claude phone app also handles", () => {
    expect(claudeInstallUrl(ACCOUNT)).toBe(INSTALL.replaceAll("&amp;", "&"));
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(html).toContain(`<a class="button" id="claude" href="${INSTALL}" data-track="claude">1. Add Afterword to Claude</a>`);
    expect(new URL(attr(html, "claude", "href")).searchParams.get("connectorUrl")).toBe(ACCOUNT);
  });

  it("copies the account address for Grok and opens grok.com in a new tab", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(attr(html, "grok", "href")).toBe("https://grok.com/connectors");
    expect(attr(html, "grok", "target")).toBe("_blank");
    expect(attr(html, "grok", "data-copy-text")).toBe(ACCOUNT);
    expect(attr(html, "grok", "data-note")).toBe("grok-note");
    expect(html).toContain('id="grok-note">Copies the address. Choose New Connector → Custom and paste it.</p>');
  });

  it("puts Cursor and Claude Code in a computer-only group, with one line for phones instead", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const desktop = html.slice(html.indexOf('<div class="desktop-only">'), html.indexOf('<p class="note phone-only">'));
    expect(desktop).toContain('id="cursor"');
    expect(desktop).toContain('id="claude-code"');
    expect(desktop).not.toContain('id="claude"');
    expect(desktop).not.toContain('id="grok"');
    expect(html).toContain('<p class="note phone-only">Cursor or Claude Code? Open this page on your computer.</p>');
    // The QR code is for moving to a phone, so it only shows on a computer.
    expect(html).toMatch(/<section class="qr desktop-only"[^>]*>\n<h2 id="qr-heading">On your phone\?<\/h2>/);
    expect(html).toContain('aria-label="QR code for https://afterword.fyi/connect"');
  });

  it("gives Cursor its install link and Claude Code a prompt to paste, both on the right address", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(attr(html, "cursor", "href")).toBe(CURSOR_LINK);
    expect(Buffer.from(new URL(CURSOR_LINK).searchParams.get("config"), "base64").toString("utf8")).toBe('{"url":"https://afterword.fyi/account/mcp"}');
    expect(attr(html, "claude-code", "data-copy-text")).toBe(claudeCodePrompt(ACCOUNT));
    expect(claudeCodePrompt(ACCOUNT)).toContain(`claude mcp add --transport http afterword ${ACCOUNT}`);
    expect(claudeCodePrompt(ACCOUNT)).toContain(claudeCodeCommand(ACCOUNT));
    expect(claudeCodePrompt(ACCOUNT)).toMatch(/run \/mcp, choose afterword and choose Authenticate/);
    // The Claude Code button can only copy with JS, so it starts hidden.
    expect(html).toMatch(/id="claude-code"[^>]*hidden>Copy for Claude Code<\/button>/);
    expect(html).toContain('<script src="/copy.js" defer></script>');
  });

  it("names each button's app for the connect_clicked event", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const tracked = [...html.matchAll(/data-track="([^"]+)"/g)].map((m) => m[1]);
    expect(tracked).toEqual(["claude", "claude_sync", "grok", "grok_sync", "cursor", "claude_code"]);
  });

  it("folds ChatGPT, the other apps and the address under one link", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const more = html.slice(html.indexOf('<details class="more">'), html.indexOf("</details>"));
    expect(more).toContain("<summary>ChatGPT, other apps and the address</summary>");
    expect(block(html, "address")).toBe(ACCOUNT);
    expect(more).toContain('data-copy="address"');
    expect(more).toContain('<li id="chatgpt"><strong>ChatGPT</strong> (Business, Enterprise or Edu)');
    for (const name of ["Grok Bot", "Grok Build"]) expect(more).toContain(`<strong>${name}</strong>`);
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

  it("uses each id once, so /connect#cursor lands on the button and #chatgpt on its guide", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    for (const id of GUIDE_IDS) expect(html.match(new RegExp(`\\sid="${id}"`, "g"))).toHaveLength(1);
    for (const id of ["claude", "claude-code", "cursor", "grok"]) expect(html).toMatch(new RegExp(`class="button[^"]*" id="${id}"`));
    const allIds = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(allIds).size).toBe(allIds.length);
    for (const id of [...html.matchAll(/data-(?:copy|note)="([^"]+)"/g)].map((m) => m[1])) expect(allIds).toContain(id);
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
    expect(attr(html, "grok", "data-copy-text")).toBe("https://p.vercel.app/account/mcp");
    expect(attr(html, "claude-code", "data-copy-text")).toContain("https://p.vercel.app/account/mcp");
    expect(new URL(attr(html, "claude", "href")).searchParams.get("connectorUrl")).toBe("https://p.vercel.app/account/mcp");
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
    expect(attr(html, "grok", "data-copy-text")).toBe(odd);
    expect(decodeCursor(attr(html, "cursor", "href"))).toBe(JSON.stringify({ url: odd }));
    expect(html).toContain(`<code class="cmd">grok mcp add afterword ${escapeHtml(odd)}</code>`);
    expect(block(html, "address")).toBe(odd);
    expect(new URL(attr(html, "claude", "href")).searchParams.get("connectorUrl")).toBe(odd);
  });

  it("shares its guides with the account page, which keeps every id", () => {
    const account = renderAccountPage({ email: "ann@umn.edu", account: null, follows: [], next: { label: "Monday" } });
    const names = (html) => [...guidesOf(html).matchAll(/<li(?: id="[^"]*")?><strong>([^<]+)<\/strong>/g)].map((m) => m[1]);
    const connect = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(names(connect)).toEqual(["Claude", "Claude Code:", "ChatGPT", "Cursor:", "Grok", "Grok Bot", "Grok Build"]);
    expect(names(account)).toEqual(names(connect));
    expect(guidesOf(connect).replace(/<li id="[^"]*">/g, "<li>")).toBe(guidesOf(account).replace(/<li id="[^"]*">/g, "<li>"));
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

  it("puts each app's add button before its sync button", () => {
    const html = buttonsOf(renderConnectPage({ qrSvg: "<svg></svg>" }));
    expect(html.indexOf('id="claude"')).toBeLessThan(html.indexOf('id="claude-sync"'));
    expect(html.indexOf('id="grok"')).toBeLessThan(html.indexOf('id="grok-sync"'));
    expect(html.indexOf('id="claude-sync"')).toBeLessThan(html.indexOf('id="grok"'));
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
