import { describe, it, expect } from "vitest";
import { MODEL_LINE, renderCardPage, renderRemovedCardPage, renderStopConfirmPage, renderStoppedPage } from "../src/vetPage.js";

// The vet card page (src/vetPage.js): what it shows, what it hides, and that
// nothing from the paper, the card or the request reaches the page unescaped.

const TOKEN = "Tok_en-0123456789abcdefghijklmnop".slice(0, 32);

const paper = (over = {}) => ({
  arxivId: "2410.05229",
  version: 2,
  title: "Sampling under drift",
  claim: "Drift-aware sampling halves the error.",
  experiment: "Table 2 compares four samplers on three datasets.",
  quotes: [
    { text: "halves the error on all three", section: "5 Results" },
    { text: "we hold the budget fixed", section: "4 Setup" },
  ],
  notFound: ["a comparison with stratified sampling"],
  readingPath: [{ section: "5 Results", why: "where the claim is shown" }],
  truncated: false,
  ...over,
});

const card = (over = {}) => ({ uid: "uidAnn", arxivId: "2410.05229", version: 2, relevance: "Fits your drift problem.", source: "weekly_email", origin: null, token: TOKEN, ...over });

describe("renderCardPage", () => {
  it("shows the paper, its claim, the experiment, quotes with sections, what's missing and the reading path", () => {
    const html = renderCardPage({ paper: paper(), card: card(), token: TOKEN });
    expect(html).toContain('<a href="https://arxiv.org/abs/2410.05229v2" rel="noreferrer noopener">Sampling under drift</a>');
    expect(html).toContain("Drift-aware sampling halves the error.");
    expect(html).toContain("The experiment that carries it");
    expect(html).toContain("Table 2 compares four samplers");
    expect(html).toContain("“halves the error on all three”");
    expect(html).toContain('<p class="section">5 Results</p>');
    expect(html).toContain("Not found in the text");
    expect(html).toContain("a comparison with stratified sampling");
    expect(html).toContain("where the claim is shown");
    expect(html).toContain(MODEL_LINE);
    expect(html).not.toMatch(/\bfree\b/i);
  });

  it("carries noindex and no-referrer, and leaves the replay script out", () => {
    const html = renderCardPage({ paper: paper(), card: card(), token: TOKEN });
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
    expect(html).not.toContain("/replay.js");
  });

  it("has the wrong-report form posting to the card's own address, 1 to 2000 characters", () => {
    const html = renderCardPage({ paper: paper(), card: card(), token: TOKEN });
    expect(html).toContain("Something on this card is wrong");
    expect(html).toContain(`<form method="post" action="/card/${TOKEN}/wrong">`);
    expect(html).toMatch(/<textarea[^>]*name="text"[^>]*required maxlength="2000"/);
  });

  it("posts once to the open beacon from an inline script", () => {
    const html = renderCardPage({ paper: paper(), card: card(), token: TOKEN });
    expect(html).toContain(`var u="/card/${TOKEN}/open"`);
    expect(html).toContain("navigator.sendBeacon");
    expect(html).toContain("keepalive:true");
  });

  it("shows the relevance line to the owner or with the card's own token, and to no one else", () => {
    const line = "Fits your drift problem.";
    expect(renderCardPage({ paper: paper(), card: card(), token: TOKEN })).toContain(line);
    expect(renderCardPage({ paper: paper(), card: card(), isOwner: true })).toContain(line);
    expect(renderCardPage({ paper: paper(), card: card() })).not.toContain(line);
    expect(renderCardPage({ paper: paper(), card: card(), token: "x".repeat(32) })).not.toContain(line);
    expect(renderCardPage({ paper: paper(), card: card(), token: "" })).not.toContain(line);
    expect(renderCardPage({ paper: paper(), card: card({ relevance: null }), token: TOKEN })).not.toContain("For your work");
  });

  it("says when the text was truncated, and drops the reading path when there is none", () => {
    const html = renderCardPage({ paper: paper({ truncated: true, readingPath: null }), card: card(), token: TOKEN });
    expect(html).toContain("wasn’t read");
    expect(html).not.toContain("How to read it");
    expect(renderCardPage({ paper: paper(), card: card(), token: TOKEN })).not.toContain("wasn’t read");
  });

  it("offers the stop link only on emailed cards", () => {
    expect(renderCardPage({ paper: paper(), card: card(), token: TOKEN })).toContain(`/card/${TOKEN}/stop`);
    expect(renderCardPage({ paper: paper(), card: card({ source: "connector" }), token: TOKEN })).not.toContain("/stop");
  });

  it("escapes a script in every field", () => {
    const evil = '<script>alert(1)</script>"\'&';
    const html = renderCardPage({
      paper: paper({
        arxivId: evil,
        version: evil,
        title: evil,
        claim: evil,
        experiment: evil,
        quotes: [{ text: evil, section: evil }],
        notFound: [evil],
        readingPath: [{ section: evil, why: evil }],
        truncated: true,
      }),
      card: card({ relevance: evil, token: evil }),
      token: evil,
      report: { error: evil, text: evil },
    });
    // The one script on the page is the beacon.
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("</script>\"");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;");
    const beacon = html.slice(html.indexOf("<script>"), html.indexOf("</script>"));
    expect(beacon).not.toContain("alert(1)</");
    expect(beacon).not.toMatch(/<(?!script>)/);
  });

  it("re-shows a refused report with its error, the form open", () => {
    const html = renderCardPage({ paper: paper(), card: card(), token: TOKEN, report: { error: "Say what’s wrong before sending.", text: "" } });
    expect(html).toContain("<details class=\"more\" open>");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("Say what’s wrong before sending.");
  });
});

describe("other card pages", () => {
  it("the removed-card page names no card and is noindex, no-referrer", () => {
    const html = renderRemovedCardPage();
    expect(html).toContain("There’s no card at this address.");
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('<meta name="referrer" content="no-referrer">');
    expect(html).not.toContain("<script>");
  });

  it("the stop pages ask, then confirm", () => {
    expect(renderStopConfirmPage(TOKEN)).toContain(`<form method="post" action="/card/${TOKEN}/stop">`);
    expect(renderStopConfirmPage('"><script>x</script>')).not.toContain("<script>x");
    expect(renderStoppedPage()).toContain("No more card emails.");
  });
});
