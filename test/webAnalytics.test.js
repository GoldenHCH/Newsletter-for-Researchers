import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import { CONSENT_KEY, POSTHOG_DEFAULT_HOST, WEB_ANALYTICS_OPTIONS, webAnalyticsSettings, webAnalyticsTag } from "../src/webAnalytics.js";
import { renderIndexPage } from "../src/indexPage.js";
import { renderConnectPage } from "../src/connectPage.js";
import { renderPrivacyPage } from "../src/accountPages.js";
import { writeConnectPage, writeIndexPage } from "../scripts/build-site.js";

const TOKEN = "phc_TestToken123";
const PROD = { VERCEL_ENV: "production", POSTHOG_PROJECT_TOKEN: TOKEN };

// Run the tag's script against a fake document, as a browser would before
// posthog-js arrives, and return what it queued and the script it inserted.
function runTag(tag, { consent } = {}) {
  const code = tag.replace(/^<script>\n/, "").replace(/\n<\/script>$/, "");
  const inserted = [];
  const anchor = { parentNode: { insertBefore: (el) => inserted.push(el) } };
  const document = { createElement: () => ({}), getElementsByTagName: () => [anchor] };
  const context = { document };
  if (consent !== undefined) context.localStorage = { getItem: (key) => (key === CONSENT_KEY ? consent : null) };
  context.window = context;
  vm.runInNewContext(code, context);
  if (!context.posthog) return { queued: [], inserted };
  // The queue was built in another realm; copy it so toEqual compares values.
  const queued = Array.from(context.posthog._i, ([token, options, name]) => [token, JSON.parse(JSON.stringify(options)), name]);
  return { queued, inserted };
}

describe("web analytics (src/webAnalytics.js)", () => {
  it("is on only for a production build with a PostHog project token", () => {
    expect(webAnalyticsSettings(PROD)).toEqual({ token: TOKEN, host: POSTHOG_DEFAULT_HOST });
    expect(webAnalyticsSettings({ ...PROD, POSTHOG_HOST: "https://us.i.posthog.com/" })).toEqual({ token: TOKEN, host: "https://us.i.posthog.com" });
    expect(webAnalyticsSettings({ ...PROD, VERCEL_ENV: "preview" })).toBeNull();
    expect(webAnalyticsSettings({ POSTHOG_PROJECT_TOKEN: TOKEN })).toBeNull();
    expect(webAnalyticsSettings({ VERCEL_ENV: "production" })).toBeNull();
    expect(webAnalyticsSettings({ ...PROD, POSTHOG_PROJECT_TOKEN: "phx_personal" })).toBeNull();
    expect(webAnalyticsSettings({ ...PROD, POSTHOG_PROJECT_TOKEN: 'phc_a"</script>' })).toBeNull();
    expect(webAnalyticsSettings({ ...PROD, POSTHOG_HOST: "http://us.i.posthog.com" })).toBeNull();
    expect(webAnalyticsTag(null)).toBe("");
  });

  it("runs cookieless and anonymous, with only pageviews, pageleaves and web vitals", () => {
    expect(WEB_ANALYTICS_OPTIONS).toMatchObject({
      cookieless_mode: "always",
      person_profiles: "never",
      capture_pageview: true,
      capture_pageleave: true,
      capture_performance: { web_vitals: true, network_timing: false },
      autocapture: false,
      disable_session_recording: true,
      capture_heatmaps: false,
      disable_surveys: true,
      advanced_disable_flags: true,
    });
  });

  it("queues init with the token and options and loads posthog-js from the asset host", () => {
    const { queued, inserted } = runTag(webAnalyticsTag({ token: TOKEN, host: POSTHOG_DEFAULT_HOST }));
    expect(queued).toEqual([[TOKEN, { api_host: POSTHOG_DEFAULT_HOST, ...WEB_ANALYTICS_OPTIONS }, "posthog"]]);
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({ src: "https://us-assets.i.posthog.com/static/array.js", async: true, crossOrigin: "anonymous" });
  });

  it("steps aside for someone who chose Allow on the banner, and runs for everyone else", () => {
    const tag = webAnalyticsTag({ token: TOKEN, host: POSTHOG_DEFAULT_HOST });
    // public/replay.js loads the full PostHog for a yes; two copies would count the page twice.
    expect(runTag(tag, { consent: "yes" })).toEqual({ queued: [], inserted: [] });
    for (const consent of ["no", null]) {
      const { queued, inserted } = runTag(tag, { consent });
      expect(queued).toHaveLength(1);
      expect(inserted).toHaveLength(1);
    }
    // The key is the one the banner writes.
    expect(readFileSync("public/replay.js", "utf8")).toContain(`var KEY = "${CONSENT_KEY}";`);
  });

  it("goes on /about and /connect only when the build passes it", () => {
    const tag = webAnalyticsTag({ token: TOKEN, host: POSTHOG_DEFAULT_HOST });
    expect(renderIndexPage()).not.toContain("posthog");
    expect(renderConnectPage({ qrSvg: "<svg></svg>" })).not.toContain("posthog");
    for (const html of [renderIndexPage({ analytics: tag }), renderConnectPage({ qrSvg: "<svg></svg>", analytics: tag })]) {
      const head = html.slice(0, html.indexOf("</head>"));
      expect(head).toContain(tag);
      expect(html.match(/posthog\.init\(/g)).toHaveLength(1);
    }
    expect(renderPrivacyPage()).not.toContain("posthog.init");
  });

  it("the build writes the tag into about.html and connect.html", async () => {
    const out = mkdtempSync(path.join(tmpdir(), "afterword-analytics-"));
    try {
      await writeIndexPage(out, { openSignup: false, analytics: "<script>/*tag*/</script>" });
      await writeConnectPage(out, { analytics: "<script>/*tag*/</script>" });
      expect(readFileSync(path.join(out, "about.html"), "utf8")).toContain("<script>/*tag*/</script>");
      expect(readFileSync(path.join(out, "connect.html"), "utf8")).toContain("<script>/*tag*/</script>");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("the privacy page describes page visits only when this build sends them", () => {
    const plain = renderPrivacyPage();
    expect(plain).not.toContain("Page visits");
    expect(plain).not.toContain("page-visit");

    const visits = renderPrivacyPage({ webAnalytics: true });
    expect(visits).toContain('<h2 id="visits">Page visits</h2>');
    expect(visits).toContain("Two pages, afterword.fyi/about and afterword.fyi/connect, send PostHog an anonymous record of each visit");
    expect(visits).toContain("These records set no cookie and store nothing on your device.");
    expect(visits).toContain("If you chose <strong>Allow</strong> on the banner, these two pages are recorded like every other page instead");
    expect(visits).toContain("On afterword.fyi/connect it also records which app you chose (ChatGPT, Claude, Claude Code, Cursor or Grok) and which of its buttons you pressed.");
    expect(visits).toContain("<li><strong>PostHog</strong> receives session recordings, if you allow them on the banner; the anonymous page-visit records described under “Page visits”.</li>");

    const both = renderPrivacyPage({ webAnalytics: true, signupAnalytics: true });
    expect(both).toContain("the anonymous page-visit records described under “Page visits”; the records described under “Product analytics”: what happened and a few counts, under a random account ID.");
    expect(both.indexOf('<h2 id="visits">')).toBeLessThan(both.indexOf('<h2 id="analytics">'));
    expect(both.match(/<strong>PostHog<\/strong>/g)).toHaveLength(1);
  });
});
