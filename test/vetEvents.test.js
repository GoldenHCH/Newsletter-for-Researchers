import { describe, it, expect, vi } from "vitest";
import {
  VET_REASONS,
  track,
  vetCardBuiltEvent,
  vetCardEmailedEvent,
  vetCardEmailStoppedEvent,
  vetCardOpenedEvent,
  vetCardWrongReportedEvent,
  vetPaperCalledEvent,
} from "../src/analytics.js";

// The vet card's event builders (src/analytics.js). Each call site's own
// test checks the event it sends: test/mcpVet.test.js (vet_paper_called,
// vet_card_built from the connector), test/vetRoutes.test.js (opened, wrong
// reported, email stopped) and test/vetSend.test.js (built and emailed from
// the script).

const UID = "firebase-uid-1";
// What must never reach PostHog, passed alongside the real fields.
const LEAKS = {
  email: "ann@example.edu",
  arxivId: "2410.05229",
  paper: { title: "A paper", claim: "It works", quotes: [{ text: "We show", section: "1" }] },
  quote: "We show",
  notes: ["my open problem"],
  relevance: "Relevant to your note on X",
  text: "The second quote is wrong",
  token: "abcdefabcdefabcdefabcdef",
  ip: "1.2.3.4",
};

describe("vet_paper_called", () => {
  it.each(["direct", "search", "card"])("origin %s", (origin) => {
    expect(vetPaperCalledEvent({ userId: UID, origin })).toEqual({ distinctId: UID, event: "vet_paper_called", properties: { origin } });
  });
  it("refuses an origin off the list, or no reader", () => {
    expect(vetPaperCalledEvent({ userId: UID, origin: "email" })).toBeNull();
    expect(vetPaperCalledEvent({ userId: UID })).toBeNull();
    expect(vetPaperCalledEvent({ userId: null, origin: "direct" })).toBeNull();
    expect(vetPaperCalledEvent({ userId: "", origin: "direct" })).toBeNull();
    expect(vetPaperCalledEvent()).toBeNull();
  });
  it("carries nothing else", () => {
    expect(vetPaperCalledEvent({ userId: UID, origin: "search", ...LEAKS }).properties).toEqual({ origin: "search" });
  });
});

describe("vet_card_built", () => {
  it.each(["connector", "seeded", "weekly_email", "whatsapp"])("shown, source %s", (source) => {
    expect(vetCardBuiltEvent({ userId: UID, source, shown: true })).toEqual({ distinctId: UID, event: "vet_card_built", properties: { source, shown: true } });
  });
  it.each(VET_REASONS)("not shown, reason %s", (reason) => {
    expect(vetCardBuiltEvent({ userId: UID, source: "connector", shown: false, reason })).toEqual({
      distinctId: UID,
      event: "vet_card_built",
      properties: { source: "connector", shown: false, reason },
    });
  });
  it("drops a reason given with a card", () => {
    expect(vetCardBuiltEvent({ userId: UID, source: "seeded", shown: true, reason: "no_html" }).properties).toEqual({ source: "seeded", shown: true });
  });
  it("refuses a bad source, shown, or reason, or no reader", () => {
    expect(vetCardBuiltEvent({ userId: UID, source: "app", shown: true })).toBeNull();
    expect(vetCardBuiltEvent({ userId: UID, source: "connector", shown: "true" })).toBeNull();
    expect(vetCardBuiltEvent({ userId: UID, source: "connector" })).toBeNull();
    expect(vetCardBuiltEvent({ userId: UID, source: "connector", shown: false })).toBeNull();
    expect(vetCardBuiltEvent({ userId: UID, source: "connector", shown: false, reason: "The paper said X" })).toBeNull();
    expect(vetCardBuiltEvent({ userId: undefined, source: "connector", shown: true })).toBeNull();
  });
  it("carries nothing else", () => {
    expect(vetCardBuiltEvent({ userId: UID, source: "weekly_email", shown: false, reason: "withdrawn", ...LEAKS }).properties).toEqual({
      source: "weekly_email",
      shown: false,
      reason: "withdrawn",
    });
  });
});

describe("vet_card_emailed", () => {
  it.each(["seeded", "weekly_email"])("source %s", (source) => {
    expect(vetCardEmailedEvent({ userId: UID, source })).toEqual({ distinctId: UID, event: "vet_card_emailed", properties: { source } });
  });
  it("refuses a source that is never emailed, or no reader", () => {
    expect(vetCardEmailedEvent({ userId: UID, source: "connector" })).toBeNull();
    expect(vetCardEmailedEvent({ userId: UID, source: "whatsapp" })).toBeNull();
    expect(vetCardEmailedEvent({ userId: null, source: "seeded" })).toBeNull();
  });
  it("carries nothing else", () => {
    expect(vetCardEmailedEvent({ userId: UID, source: "seeded", ...LEAKS }).properties).toEqual({ source: "seeded" });
  });
});

describe.each([
  ["vet_card_opened", vetCardOpenedEvent],
  ["vet_card_wrong_reported", vetCardWrongReportedEvent],
  ["vet_card_email_stopped", vetCardEmailStoppedEvent],
])("%s", (name, build) => {
  it.each(["connector", "seeded", "weekly_email", "whatsapp"])("source %s", (source) => {
    expect(build({ userId: UID, source })).toEqual({ distinctId: UID, event: name, properties: { source } });
  });
  it("refuses a source off the list, or no reader", () => {
    expect(build({ userId: UID, source: "email" })).toBeNull();
    expect(build({ userId: UID })).toBeNull();
    expect(build({ source: "seeded" })).toBeNull();
  });
  it("carries nothing else", () => {
    expect(build({ userId: UID, source: "whatsapp", ...LEAKS }).properties).toEqual({ source: "whatsapp" });
  });
});

describe("a refused event", () => {
  it("is never sent", async () => {
    const client = { capture: vi.fn(), flush: vi.fn(async () => {}) };
    await track(vetPaperCalledEvent({ userId: UID, origin: "nope" }), { client });
    await track(vetCardOpenedEvent({ source: "seeded" }), { client });
    expect(client.capture).not.toHaveBeenCalled();
  });
});
