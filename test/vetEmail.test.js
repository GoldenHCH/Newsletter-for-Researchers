import { describe, it, expect, vi } from "vitest";
import { sendWithResend } from "../src/authEmail.js";
import {
  CARD_SENDER,
  cardEmail,
  cardLinks,
  dayOf,
  emailKey,
  latestBriefings,
  parsePending,
  pendingMarker,
  pickPaper,
  resultLine,
  sendCardEmail,
  totalsLine,
  vettablePapers,
} from "../src/vetEmail.js";

// The card email and the pure planning steps of scripts/vet-send.js
// (docs/designs/vet-card.md, wave 1 item 5).

const paper = (over = {}) => ({
  arxivId: "2410.05229",
  version: 2,
  title: "GSM-Symbolic: <Limits> & reasoning",
  claim: "Models fail when \"numbers\" change.",
  experiment: "Table 2.",
  quotes: [
    { text: "performance drops <b>sharply</b>", section: "Results & Discussion" },
    { text: "a second quote", section: "Method" },
  ],
  notFound: [],
  readingPath: null,
  model: "claude-sonnet-5-5",
  ...over,
});

const links = cardLinks("A".repeat(32));

describe("cardEmail", () => {
  it("escapes everything in the html", () => {
    const { html, subject } = cardEmail({ paper: paper(), relevance: "Bears on <your> note & more", ...links });
    expect(html).toContain("GSM-Symbolic: &lt;Limits&gt; &amp; reasoning");
    expect(html).toContain("performance drops &lt;b&gt;sharply&lt;/b&gt;");
    expect(html).toContain("Results &amp; Discussion");
    expect(html).toContain("Bears on &lt;your&gt; note &amp; more");
    expect(html).toContain("&quot;numbers&quot;");
    expect(html).not.toMatch(/<b>|<Limits>|<your>/);
    expect(subject).toContain("GSM-Symbolic");
  });

  it("links the card and the stop page, and says a model wrote it and the quotes were checked", () => {
    const { html, text } = cardEmail({ paper: paper(), ...links });
    expect(links.cardUrl).toBe(`https://afterword.fyi/card/${"A".repeat(32)}`);
    expect(links.stopUrl).toBe(`${links.cardUrl}/stop`);
    expect(html).toContain(`href="${links.cardUrl}"`);
    expect(html).toContain(">Read the card</a>");
    expect(html).toContain(`href="${links.stopUrl}"`);
    expect(text).toContain(`Read the card: ${links.cardUrl}`);
    expect(text).toContain(links.stopUrl);
    for (const body of [html, text]) {
      expect(body).toMatch(/A model wrote this card/);
      expect(body).toMatch(/each quote on it was checked word for word against the paper/);
    }
  });

  it("shows one quote with its section, and the relevance line only when there is one", () => {
    const { text } = cardEmail({ paper: paper(), ...links });
    expect(text).toContain("“performance drops <b>sharply</b>” (Results & Discussion)");
    expect(text).not.toContain("a second quote");
    expect(text).not.toContain("For your work");
    expect(cardEmail({ paper: paper(), relevance: "It tests your idea.", ...links }).text).toContain("For your work: It tests your idea.");
  });

  it("never says free", () => {
    const { subject, text, html } = cardEmail({ paper: paper(), relevance: "line", ...links });
    expect(`${subject}\n${text}\n${html}`).not.toMatch(/free|gratis/i);
  });

  it("follows the email rules: red top rule once, Georgia titles, no images", () => {
    const { html } = cardEmail({ paper: paper(), ...links });
    expect(html.match(/border-top:3px solid #C4343F/g)).toHaveLength(1);
    expect(html).toContain("Georgia,serif");
    expect(html).not.toMatch(/<img/i);
  });
});

describe("sendCardEmail", () => {
  const ok = () => vi.fn(async () => ({ ok: true, json: async () => ({ id: "em_1" }) }));

  it("sends from the card sender with List-Unsubscribe and the idempotency key", async () => {
    const fetchImpl = ok();
    const message = cardEmail({ paper: paper(), ...links });
    await sendCardEmail({ to: "ann@example.com", ...message, idempotencyKey: "vet-card/u1/2026-12-07", stopUrl: links.stopUrl }, { env: { RESEND_API_KEY: "k", EMAIL_FROM: "Afterword <codes@afterword.fyi>" }, fetchImpl });
    const [url, init] = fetchImpl.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(url).toBe("https://api.resend.com/emails");
    expect(body.from).toBe(CARD_SENDER);
    expect(body.from).not.toContain("codes@");
    expect(body.to).toEqual(["ann@example.com"]);
    expect(body.headers).toEqual({ "List-Unsubscribe": `<${links.stopUrl}>` });
    expect(init.headers["Idempotency-Key"]).toBe("vet-card/u1/2026-12-07");
  });

  it("takes VET_EMAIL_FROM over the default", async () => {
    const fetchImpl = ok();
    await sendCardEmail({ to: "a@b.c", subject: "s", text: "t", html: "h", stopUrl: links.stopUrl }, { env: { RESEND_API_KEY: "k", VET_EMAIL_FROM: "Cards <x@afterword.fyi>" }, fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).from).toBe("Cards <x@afterword.fyi>");
  });

  it("leaves sendWithResend's request unchanged for callers that pass no headers", async () => {
    const fetchImpl = ok();
    await sendWithResend({ to: "a@b.c", subject: "s", text: "t", html: "h" }, { env: { RESEND_API_KEY: "k" }, fetchImpl });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toEqual({ from: "Afterword <codes@afterword.fyi>", to: ["a@b.c"], subject: "s", text: "t", html: "h" });
  });
});

const entry = (url, rank, kind = "paper") => ({ kind, title: `t${rank}`, url, rank });

describe("pickPaper", () => {
  it("takes the first arXiv paper in section order, then rank", () => {
    const briefing = {
      sections: [
        { entries: [entry("https://doi.org/10.1000/xyz", 1), entry("https://x.com/a/status/1", 2, "post"), entry("https://citations.gxl.ai/papers/arx_2501.00001", 4), entry("https://arxiv.org/abs/2410.05229v2", 3)] },
        { entries: [entry("https://arxiv.org/abs/1706.03762", 1)] },
      ],
    };
    expect(pickPaper(briefing)).toMatchObject({ id: "2410.05229", version: 2 });
    expect(vettablePapers(briefing).map((p) => p.id)).toEqual(["2410.05229", "2501.00001", "1706.03762"]);
  });

  it("reads the three arXiv link shapes", () => {
    for (const [url, id] of [
      ["https://arxiv.org/abs/2410.05229", "2410.05229"],
      ["https://doi.org/10.48550/arXiv.2501.00001", "2501.00001"],
      ["https://citations.gxl.ai/papers/arx_1706.03762", "1706.03762"],
    ]) {
      expect(pickPaper({ sections: [{ entries: [entry(url, 1)] }] })?.id).toBe(id);
    }
  });

  it("returns null when no paper is an arXiv one, and skips papers hasHtml rules out", () => {
    expect(pickPaper({ sections: [{ entries: [entry("https://doi.org/10.1/x", 1)] }] })).toBeNull();
    expect(pickPaper({ sections: [] })).toBeNull();
    const briefing = { sections: [{ entries: [entry("https://arxiv.org/abs/2410.05229", 1), entry("https://arxiv.org/abs/2501.00001", 2)] }] };
    expect(pickPaper(briefing, { hasHtml: (p) => p.id !== "2410.05229" })?.id).toBe("2501.00001");
  });
});

describe("planning helpers", () => {
  const now = new Date("2026-12-07T14:00:00Z");
  const at = (iso) => new Date(iso);

  it("keeps each reader's newest ready briefing from the last 7 days", () => {
    const list = latestBriefings(
      [
        { id: "old", userId: "u2", status: "ready", builtAt: at("2026-11-29T08:00:00Z") },
        { id: "a1", userId: "u1", status: "ready", builtAt: at("2026-12-01T08:00:00Z") },
        { id: "a2", userId: "u1", status: "ready", builtAt: at("2026-12-07T08:00:00Z") },
        { id: "a3", userId: "u1", status: "failed", builtAt: at("2026-12-07T09:00:00Z") },
        { id: "b1", userId: "u0", status: "ready", builtAt: { toMillis: () => at("2026-12-06T08:00:00Z").getTime() } },
      ],
      now,
    );
    expect(list.map((b) => b.id)).toEqual(["b1", "a2"]);
  });

  it("names the day, the key and the pending marker", () => {
    expect(dayOf(now)).toBe("2026-12-07");
    expect(emailKey("u1", "2026-12-07")).toBe("vet-card/u1/2026-12-07");
    expect(parsePending(pendingMarker({ arxivId: "hep-th/9901001", version: 3 }))).toEqual({ arxivId: "hep-th/9901001", version: 3 });
    expect(parsePending("2410.05229")).toBeNull();
  });

  it("prints uid, paper and result, and totals", () => {
    expect(resultLine({ uid: "u1", paper: { arxivId: "2410.05229", version: 2 }, result: "sent" })).toBe("u1  2410.05229v2  sent");
    expect(resultLine({ uid: "u2", paper: null, result: "skipped: opted out" })).toBe("u2  -  skipped: opted out");
    expect(totalsLine([{ result: "sent" }, { result: "skipped: opted out" }, { result: "failed: send" }])).toBe("3 recipients: 1 sent, 1 skipped, 1 failed");
  });
});
