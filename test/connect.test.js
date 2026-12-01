import { describe, it, expect } from "vitest";
import { CONNECT_DESCRIPTION, CONNECT_PATH, CONNECT_TITLE, FIRST_MESSAGES, claudeCodeCommand, claudeCodePrompt, connectQrSvg, connectUrl, renderConnectPage } from "../src/connectPage.js";
import { accountMcpUrl, claudeInstallUrl, cursorConfig, cursorInstallUrl, grokBuildCommand, renderAccountPage } from "../src/accountPages.js";
import { ownCopy, renderIndexPage } from "../src/indexPage.js";
import { escapeHtml } from "../src/site.js";

const SERVER = "https://afterword.fyi/mcp";
// Cursor and Grok add the same connector at its second address.
const ACCOUNT = "https://afterword.fyi/account/mcp";
const CURSOR_CONFIG = '{"mcpServers":{"afterword":{"url":"https://afterword.fyi/account/mcp"}}}';
// base64 of {"url":"https://afterword.fyi/account/mcp"}, URL-encoded
const CURSOR_LINK = "cursor://anysphere.cursor-deeplink/mcp/install?name=afterword&config=eyJ1cmwiOiJodHRwczovL2FmdGVyd29yZC5meWkvYWNjb3VudC9tY3AifQ%3D%3D";
const INSTALL = "https://claude.ai/customize/connectors?modal=add-custom-connector&amp;connectorName=Afterword&amp;connectorUrl=https%3A%2F%2Fafterword.fyi%2Fmcp";
// The text of the block a Copy button copies, by its id.
const unescape = (text) => text?.replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const block = (html, id) => unescape(html.match(new RegExp(`id="${id}">([^<]*)<`))?.[1]);
// The guides list, as both /connect and the account page render it.
const guidesOf = (html) => html.slice(html.indexOf('<ul class="guides">'), html.indexOf("</ul>", html.indexOf('<ul class="guides">')));
// The guides one by one. The first five carry an id (GUIDE_IDS) so /welcome can link to /connect#cursor and so on.
const GUIDE_IDS = ["claude", "claude-code", "chatgpt", "cursor", "grok"];
const itemsOf = (html) => guidesOf(html).split(/<li(?: id="[^"]*")?>/).slice(1);
const FREE = /\b(free|gratis)\b|免费/i;

describe("/connect", () => {
  it("shows the server address, the guides, sign-in in plain words and a QR code back to the page", async () => {
    const qrSvg = await connectQrSvg();
    const html = renderConnectPage({ qrSvg });
    expect(html).toContain("<title>Connect your AI assistant to Afterword</title>");
    expect(html).toContain('<h1 class="title">Connect your AI assistant to Afterword</h1>');
    // The page is for anyone, not just SIGDOC attendees: no event name anywhere on it.
    expect(html).not.toContain("SIGDOC");
    expect(html).toContain('<p class="server"><code id="address">https://afterword.fyi/mcp</code></p>');
    expect(html).toContain("Customize → Connectors → Add custom connector");
    expect(html).toContain('<code class="cmd">claude mcp add --transport http afterword https://afterword.fyi/mcp</code>');
    expect(html).toContain("<strong>ChatGPT</strong> (Business, Enterprise or Edu)");
    expect(html).toContain("In Claude or ChatGPT, searching needs no account.");
    expect(html).toContain("Cursor and Grok ask you to sign in to Afterword when you add it.");
    expect(html).toContain('<a href="/privacy">privacy page</a>');
    expect(html).toContain('aria-label="QR code for https://afterword.fyi/connect"');
    expect(html).toMatch(/<div class="qr-code"[^>]*><svg[^>]*viewBox=/);
    // The five main guides are linkable (/connect#cursor); the page uses each id once.
    for (const id of GUIDE_IDS) {
      expect(html).toContain(`<li id="${id}"><strong>`);
      expect(html.match(new RegExp(`id="${id}"`, "g"))).toHaveLength(1);
    }
    expect(html).not.toMatch(FREE);
    expect(connectUrl()).toBe(`https://afterword.fyi${CONNECT_PATH}`);
  });

  it("is indexable: canonical, a plain-words description and share tags, no noindex", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(html).not.toContain('name="robots"');
    expect(html).not.toContain("noindex");
    expect(html).toContain('<link rel="canonical" href="https://afterword.fyi/connect">');
    expect(html).toContain(`<meta name="description" content="${CONNECT_DESCRIPTION}">`);
    expect(CONNECT_DESCRIPTION.length).toBeGreaterThanOrEqual(120);
    expect(CONNECT_DESCRIPTION.length).toBeLessThanOrEqual(160);
    for (const assistant of ["Claude", "ChatGPT", "Cursor", "Grok"]) expect(CONNECT_DESCRIPTION).toContain(assistant);
    expect(CONNECT_DESCRIPTION).not.toMatch(FREE);
    expect(html).toContain('<meta property="og:type" content="website">');
    expect(html).toContain('<meta property="og:site_name" content="Afterword">');
    expect(html).toContain('<meta property="og:url" content="https://afterword.fyi/connect">');
    expect(html).toContain(`<meta property="og:title" content="${CONNECT_TITLE}">`);
    expect(html).toContain(`<meta property="og:description" content="${CONNECT_DESCRIPTION}">`);
    expect(html).toContain('<meta name="twitter:card" content="summary">');
    expect(html).toContain(`<meta name="twitter:title" content="${CONNECT_TITLE}">`);
    expect(html).toContain(`<meta name="twitter:description" content="${CONNECT_DESCRIPTION}">`);
    // The title and heading are unchanged.
    expect(html).toContain(`<title>${CONNECT_TITLE}</title>`);
    expect(CONNECT_TITLE).toBe("Connect your AI assistant to Afterword");
  });

  it("names the production page as canonical even when rendered for another address", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>", pageUrl: "https://preview.example.test/connect" });
    expect(html).toContain('<link rel="canonical" href="https://afterword.fyi/connect">');
    expect(html).toContain('<meta property="og:url" content="https://afterword.fyi/connect">');
    expect(html).not.toMatch(/(href|content)="https:\/\/preview\.example\.test/);
  });

  it("has a copy-ready prompt for each assistant, each naming the server address", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(html).toContain('<script src="/copy.js" defer></script>');
    expect(block(html, "prompt-code")).toBe(claudeCodePrompt(SERVER));
    expect(claudeCodePrompt(SERVER)).toContain("claude mcp add --transport http afterword https://afterword.fyi/mcp");
    expect(claudeCodePrompt(SERVER)).toMatch(/run \/mcp, choose afterword and choose Authenticate/);
    expect(block(html, "command-code")).toBe(claudeCodeCommand(SERVER));
    expect(block(html, "address-claude")).toBe(SERVER);
    expect(block(html, "address")).toBe(SERVER);
    for (const id of ["prompt-code", "command-code", "address-claude", "address"]) expect(block(html, id)).toContain(SERVER);
    expect(block(html, "config-cursor")).toBe(CURSOR_CONFIG);
    expect(block(html, "config-cursor")).toBe(cursorConfig(ACCOUNT));
    expect(JSON.parse(block(html, "config-cursor"))).toEqual({ mcpServers: { afterword: { url: ACCOUNT } } });
    expect(block(html, "address-grok")).toBe(ACCOUNT);
    expect(block(html, "address-grok-bot")).toBe(ACCOUNT);
    expect(block(html, "command-grok-build")).toBe(`grok mcp add afterword ${ACCOUNT}`);
    expect(block(html, "command-grok-build")).toBe(grokBuildCommand(ACCOUNT));
    FIRST_MESSAGES.forEach((m, n) => expect(block(html, `message-${n + 1}`)).toBe(m));
    expect(FIRST_MESSAGES).toContain("Save what I’m stuck on to Afterword.");
    expect(html).toContain("Connect card");
    expect(html).toContain("Business, Enterprise or Edu adds the address under Plugins → Add custom MCP server");
    expect(html).toContain("Using the Code tab in the Claude desktop app? If a save says Afterword needs sign-in, save a note once from a claude.ai chat");
    for (const heading of ["Cursor", "Grok (grok.com and the Grok apps)", "Grok Bot (desktop app)", "Grok Build (the grok command)"]) expect(html).toContain(`<h3>${heading}</h3>`);
    expect(html).toContain('Go to <a href="https://grok.com/connectors">grok.com/connectors</a> and choose New Connector → Custom.');
    expect(html).toContain("Choose Connect apps → Add a custom connector → Remote HTTPS.");
    expect(html).toContain("then open <code>/mcps</code> in Grok Build and press <code>i</code> on afterword to sign in");
    expect(html).toContain("Cursor then opens your browser to sign in to Afterword.");
    expect(html).not.toMatch(FREE);
  });

  it("keeps /mcp for Claude and ChatGPT and gives Cursor and Grok their own address", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(accountMcpUrl()).toBe(ACCOUNT);
    expect(accountMcpUrl(SERVER)).toBe(ACCOUNT);
    // The top box and the Claude and Claude Code blocks never carry the second address.
    for (const id of ["address", "prompt-code", "command-code", "address-claude"]) expect(block(html, id)).not.toContain("/account/mcp");
    for (const id of ["config-cursor", "address-grok", "address-grok-bot", "command-grok-build"]) {
      expect(block(html, id)).toContain(ACCOUNT);
      expect(block(html, id)).not.toContain(SERVER);
    }
    // Each guide names its own address, and only Claude's and Claude Code's name /mcp.
    const items = itemsOf(html);
    const [claude, claudeCode, chatgpt, cursor, grok, grokBot, grokBuild] = items;
    expect(items).toHaveLength(7);
    expect(claude).toContain("connectorUrl=https%3A%2F%2Fafterword.fyi%2Fmcp");
    expect(claudeCode).toContain(`afterword ${SERVER}<`);
    expect(chatgpt).not.toContain("afterword.fyi");
    for (const item of [cursor, grok, grokBot, grokBuild]) expect(item).toContain(ACCOUNT.replaceAll('"', "&quot;"));
    for (const item of [cursor, grok, grokBot, grokBuild]) expect(item).not.toContain(SERVER);
  });

  it("follows a preview deployment's origin for both addresses", () => {
    const serverUrl = "https://p.vercel.app/mcp";
    const html = renderConnectPage({ qrSvg: "<svg></svg>", serverUrl });
    expect(accountMcpUrl(serverUrl)).toBe("https://p.vercel.app/account/mcp");
    expect(block(html, "address")).toBe(serverUrl);
    expect(block(html, "address-grok")).toBe("https://p.vercel.app/account/mcp");
    expect(block(html, "command-grok-build")).toBe("grok mcp add afterword https://p.vercel.app/account/mcp");
    expect(html).not.toContain("afterword.fyi/account/mcp");
    const account = renderAccountPage({ email: "ann@umn.edu", account: null, follows: [], next: { label: "Monday" }, serverUrl });
    expect(guidesOf(account)).toBe(guidesOf(html.replace(/<section class="prose prompts"[\s\S]*$/, "")));
    expect(guidesOf(account)).toContain("grok mcp add afterword https://p.vercel.app/account/mcp");
  });

  it("links to claude.ai's prefilled Add custom connector form", () => {
    expect(claudeInstallUrl(SERVER)).toBe(INSTALL.replaceAll("&amp;", "&"));
    expect(new URL(claudeInstallUrl(SERVER)).searchParams.get("connectorUrl")).toBe(SERVER);
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(html).toContain(`<a class="button" href="${INSTALL}">Add Afterword to Claude</a>`);
    // The Claude and Cursor buttons; the Cursor link in the guides is a plain link.
    expect(html.match(/class="button"/g)).toHaveLength(2);
  });

  it("links to Cursor's install link, which decodes back to exactly the account address", () => {
    const decode = (href) => {
      const url = new URL(href);
      expect(url.protocol).toBe("cursor:");
      expect(url.host).toBe("anysphere.cursor-deeplink");
      expect(url.pathname).toBe("/mcp/install");
      expect(url.searchParams.get("name")).toBe("afterword");
      return Buffer.from(url.searchParams.get("config"), "base64").toString("utf8");
    };
    expect(cursorInstallUrl(ACCOUNT)).toBe(CURSOR_LINK);
    expect(decode(cursorInstallUrl(ACCOUNT))).toBe('{"url":"https://afterword.fyi/account/mcp"}');
    // The page carries the same link twice: the button and the guide.
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const hrefs = [...html.matchAll(/href="(cursor:[^"]+)"/g)].map((m) => unescape(m[1]));
    expect(hrefs).toEqual([CURSOR_LINK, CURSOR_LINK]);
    expect(html).toContain(`<a class="button" href="${escapeHtml(CURSOR_LINK)}">Add Afterword to Cursor</a>`);
    expect(html).toContain(`<a href="${escapeHtml(CURSOR_LINK)}">Add Afterword to Cursor</a>, or add this to <code>~/.cursor/mcp.json</code>:`);
    for (const href of hrefs) expect(decode(href)).toBe('{"url":"https://afterword.fyi/account/mcp"}');
    // The config parameter is URL-encoded: no raw "+", "/" or "=" survives in it.
    expect(hrefs[0].split("&config=")[1]).toMatch(/^[A-Za-z0-9%]+$/);
  });

  it("escapes an address with &, a double quote, < and a non-ASCII character exactly once, and the Cursor link still decodes to it", () => {
    const odd = 'https://x.test/a&b"c<d>é/mcp';
    const escaped = escapeHtml(odd);
    expect(escaped).toBe("https://x.test/a&amp;b&quot;c&lt;d&gt;é/mcp");
    const decode = (href) => {
      const url = new URL(href);
      return Buffer.from(url.searchParams.get("config"), "base64").toString("utf8");
    };

    // The helpers return plain, unescaped text.
    expect(decode(cursorInstallUrl(odd))).toBe(JSON.stringify({ url: odd }));
    expect(JSON.parse(decode(cursorInstallUrl(odd)))).toEqual({ url: odd });
    expect(cursorConfig(odd)).toBe(JSON.stringify({ mcpServers: { afterword: { url: odd } } }));
    expect(JSON.parse(cursorConfig(odd))).toEqual({ mcpServers: { afterword: { url: odd } } });
    expect(grokBuildCommand(odd)).toBe(`grok mcp add afterword ${odd}`);

    const html = renderConnectPage({ qrSvg: "<svg></svg>", accountUrl: odd });
    // Nothing is escaped twice, and none of the raw characters reach the page.
    expect(html).not.toMatch(/&amp;(amp|quot|lt|gt|#39);/);
    expect(html).not.toContain('a&b"c<d>');
    expect(html).not.toContain("a&b");
    // Each block holds the value escaped once; the script reads it back as the original (block() decodes once).
    expect(html).toContain(`id="address-grok">${escaped}<`);
    expect(html).toContain(`id="address-grok-bot">${escaped}<`);
    expect(html).toContain(`id="command-grok-build">grok mcp add afterword ${escaped}<`);
    expect(html).toContain(`id="config-cursor">${escapeHtml(cursorConfig(odd))}<`);
    expect(block(html, "address-grok")).toBe(odd);
    expect(block(html, "address-grok-bot")).toBe(odd);
    expect(block(html, "command-grok-build")).toBe(grokBuildCommand(odd));
    expect(block(html, "config-cursor")).toBe(cursorConfig(odd));
    // The guides show it escaped once too: Grok, Grok Bot and Grok Build, and the Cursor snippet.
    const [, , , cursor, grok, grokBot, grokBuild] = itemsOf(html);
    expect(grok).toContain(`paste <code>${escaped}</code>`);
    expect(grokBot).toContain(`paste <code>${escaped}</code>`);
    expect(grokBuild).toContain(`<code class="cmd">grok mcp add afterword ${escaped}</code>`);
    expect(cursor).toContain(`<code class="cmd">${escapeHtml(cursorConfig(odd))}</code>`);
    // Both Cursor links (the button and the guide) are escaped once in the attribute and decode to the exact JSON.
    const rawHrefs = [...html.matchAll(/href="(cursor:[^"]+)"/g)].map((m) => m[1]);
    expect(rawHrefs).toEqual([escapeHtml(cursorInstallUrl(odd)), escapeHtml(cursorInstallUrl(odd))]);
    expect(rawHrefs[0]).toContain("?name=afterword&amp;config=");
    for (const raw of rawHrefs) expect(decode(unescape(raw))).toBe(JSON.stringify({ url: odd }));
    // Claude's and ChatGPT's address is unaffected.
    expect(block(html, "address")).toBe(SERVER);
  });

  it("gives every Copy button a block to copy, hidden until the script shows it", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const buttons = [...html.matchAll(/<button type="button" class="linkbutton copy" data-copy="([^"]+)" aria-label="[^"]+" hidden>Copy<\/button>/g)];
    expect(buttons.map((b) => b[1])).toEqual([
      "address",
      "prompt-code",
      "command-code",
      "address-claude",
      "message-1",
      "message-2",
      "config-cursor",
      "address-grok",
      "address-grok-bot",
      "command-grok-build",
    ]);
    expect(html.match(/data-copy=/g)).toHaveLength(buttons.length);
  });

  it("gives every data-copy id one button and one block, and labels each button differently", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const ids = [...html.matchAll(/data-copy="([^"]+)"/g)].map((m) => m[1]);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(html.match(new RegExp(`\\sid="${id}"`, "g"))).toHaveLength(1);
    // No id is used by two elements anywhere on the page.
    const allIds = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(allIds).size).toBe(allIds.length);
    const labels = [...html.matchAll(/data-copy="[^"]+" aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("uses the same guides as the account page", () => {
    const account = renderAccountPage({ email: "ann@umn.edu", account: null, follows: [], next: { label: "Monday" } });
    const connect = guidesOf(renderConnectPage({ qrSvg: "<svg></svg>" }));
    expect(connect).toBe(guidesOf(account));
    // All seven guides, in order, on both pages.
    const names = [...connect.matchAll(/<li(?: id="[^"]*")?><strong>([^<]+)<\/strong>/g)].map((m) => m[1]);
    expect(names).toEqual(["Claude", "Claude Code:", "ChatGPT", "Cursor:", "Grok", "Grok Bot", "Grok Build"]);
    expect(account).toContain('<p class="server"><code>https://afterword.fyi/mcp</code></p>');
    // The lead-in says the same as /connect: the box is for Claude or ChatGPT.
    const lead = "Paste this address where Claude or ChatGPT adds connectors. Cursor and Grok use a different address, shown in their steps.";
    expect(account).toContain(lead);
    expect(renderConnectPage({ qrSvg: "<svg></svg>" })).toContain(lead);
    expect(account).not.toContain("Add this address to it as a connector");
    expect(account).toContain("<strong>Grok</strong> (grok.com and the Grok apps)");
    expect(account).toContain(`<code class="cmd">grok mcp add afterword ${ACCOUNT}</code>`);
    expect(account).toContain(`<code class="cmd">${escapeHtml(CURSOR_CONFIG)}</code>`);
    expect(account).toContain(`<a href="${escapeHtml(CURSOR_LINK)}">Add Afterword to Cursor</a>`);
    expect(account).not.toMatch(FREE);
  });
});

describe("landing page", () => {
  // The landing page at / is built (src/indexPage.js), so test what it renders.
  const html = renderIndexPage();

  it("points people to /connect, with the address to copy", () => {
    expect(html).toContain("Ask from inside Claude or ChatGPT.");
    expect(html).toContain('<code id="address">https://afterword.fyi/mcp</code>');
    expect(html).toContain('data-copy="address"');
    expect(html).toContain('<script src="/copy.js" defer></script>');
    expect(html).toContain('<a href="/connect">');
    expect(ownCopy(html)).not.toMatch(/\bfree\b/i);
  });
});
