import { describe, it, expect } from "vitest";
import { CONNECT_PATH, connectQrSvg, connectUrl, renderConnectPage } from "../src/connectPage.js";
import { renderAccountPage } from "../src/accountPages.js";

describe("/connect", () => {
  it("shows the server address, the three guides, sign-in in plain words and a QR code back to the page", async () => {
    const qrSvg = await connectQrSvg();
    const html = renderConnectPage({ qrSvg });
    expect(html).toContain("<title>Use Afterword in Claude or ChatGPT</title>");
    expect(html).toContain("with or without a paper");
    expect(html).toContain('<p class="server"><code>https://afterword.fyi/mcp</code></p>');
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

  it("uses the same guides as the account page", () => {
    const account = renderAccountPage({ email: "ann@umn.edu", account: null, follows: [], next: { label: "Monday" } });
    const guides = (html) => html.slice(html.indexOf('<ul class="guides">'), html.indexOf("</ul>", html.indexOf('<ul class="guides">')));
    expect(guides(renderConnectPage({ qrSvg: "<svg></svg>" }))).toBe(guides(account));
  });
});
