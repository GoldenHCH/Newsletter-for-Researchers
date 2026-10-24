import { describe, it, expect } from "vitest";
import { CONNECT_PATH, FIRST_MESSAGES, claudeCodeCommand, claudeCodePrompt, connectQrSvg, connectUrl, renderConnectPage } from "../src/connectPage.js";
import { claudeInstallUrl, renderAccountPage } from "../src/accountPages.js";
import { renderIndexPage } from "../src/indexPage.js";

const SERVER = "https://afterword.fyi/mcp";
const INSTALL = "https://claude.ai/customize/connectors?modal=add-custom-connector&amp;connectorName=Afterword&amp;connectorUrl=https%3A%2F%2Fafterword.fyi%2Fmcp";
// The text of the block a Copy button copies, by its id.
const block = (html, id) => html.match(new RegExp(`id="${id}">([^<]*)<`))?.[1];

describe("/connect", () => {
  it("shows the server address, the three guides, sign-in in plain words and a QR code back to the page", async () => {
    const qrSvg = await connectQrSvg();
    const html = renderConnectPage({ qrSvg });
    expect(html).toContain("<title>Use Afterword in Claude or ChatGPT</title>");
    expect(html).toContain("with or without a paper");
    expect(html).toContain('<p class="server"><code id="address">https://afterword.fyi/mcp</code></p>');
    expect(html).toContain("Customize → Connectors → Add custom connector");
    expect(html).toContain('<code class="cmd">claude mcp add --transport http afterword https://afterword.fyi/mcp</code>');
    expect(html).toContain("<strong>ChatGPT</strong> (Business, Enterprise or Edu)");
    expect(html).toContain("Searching needs no account.");
    expect(html).toContain('<a href="/privacy">privacy page</a>');
    expect(html).toContain('aria-label="QR code for https://afterword.fyi/connect"');
    expect(html).toMatch(/<div class="qr-code"[^>]*><svg[^>]*viewBox=/);
    expect(html).not.toMatch(/\bfree\b/i);
    expect(connectUrl()).toBe(`https://afterword.fyi${CONNECT_PATH}`);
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
    FIRST_MESSAGES.forEach((m, n) => expect(block(html, `message-${n + 1}`)).toBe(m));
    expect(FIRST_MESSAGES).toContain("Save what I’m stuck on to Afterword.");
    expect(html).toContain("Connect card");
    expect(html).toContain("Business, Enterprise or Edu adds the address under Plugins → Add custom MCP server");
    expect(html).toContain("Using the Code tab in the Claude desktop app? If a save says Afterword needs sign-in, save a note once from a claude.ai chat");
    expect(html).not.toMatch(/\bfree\b/i);
  });

  it("links to claude.ai's prefilled Add custom connector form", () => {
    expect(claudeInstallUrl(SERVER)).toBe(INSTALL.replaceAll("&amp;", "&"));
    expect(new URL(claudeInstallUrl(SERVER)).searchParams.get("connectorUrl")).toBe(SERVER);
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    expect(html).toContain(`<a class="button" href="${INSTALL}">Add Afterword to Claude</a>`);
    expect(html.match(/class="button"/g)).toHaveLength(1);
  });

  it("gives every Copy button a block to copy, hidden until the script shows it", () => {
    const html = renderConnectPage({ qrSvg: "<svg></svg>" });
    const buttons = [...html.matchAll(/<button type="button" class="linkbutton copy" data-copy="([^"]+)" aria-label="[^"]+" hidden>Copy<\/button>/g)];
    expect(buttons.map((b) => b[1])).toEqual(["address", "prompt-code", "command-code", "address-claude", "message-1", "message-2"]);
    expect(html.match(/data-copy=/g)).toHaveLength(buttons.length);
  });

  it("uses the same guides as the account page", () => {
    const account = renderAccountPage({ email: "ann@umn.edu", account: null, follows: [], next: { label: "Monday" } });
    const guides = (html) => html.slice(html.indexOf('<ul class="guides">'), html.indexOf("</ul>", html.indexOf('<ul class="guides">')));
    expect(guides(renderConnectPage({ qrSvg: "<svg></svg>" }))).toBe(guides(account));
  });
});

describe("landing page", () => {
  // The index at / is built (src/indexPage.js), so test what it renders.
  const html = renderIndexPage();

  it("points people without a paper to /connect, below the SIGDOC line, with the address to copy", () => {
    expect(html.indexOf("SIGDOC 2026 authors")).toBeLessThan(html.indexOf("Didn’t publish? Use Afterword in Claude or ChatGPT"));
    expect(html).toContain('<code id="address">https://afterword.fyi/mcp</code>');
    expect(html).toContain('data-copy="address"');
    expect(html).toContain('<script src="/copy.js" defer></script>');
    expect(html).toContain('<a href="/connect">');
    expect(html).not.toMatch(/\bfree\b/i);
  });
});
