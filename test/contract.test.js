import { describe, expect, it } from "vitest";
import contract from "../functions/src/mcp/connector.contract.json" with { type: "json" };
import { LIBRARY_LIMIT_MAX, LIBRARY_QUERY_MAX } from "../api/mcp.js";
import { PAPER_QUERY } from "../src/afterwordApi.js";
import { KEY_HEADER, NOTES_COLLECTION, NOTE_FIELDS, NOTE_SOURCE_DAILY_SYNC } from "../src/contract.js";
import { toDoc } from "../src/firestoreNotes.js";
import { KINDS } from "../src/work.js";

// The connector's side of functions/src/mcp/connector.contract.json; the
// functions' side is functions/src/mcp/connector-contract.test.ts.
describe("connector contract", () => {
  it("is the one file both sides read", () => {
    expect(KEY_HEADER).toBe(contract.keyHeader);
    expect(NOTES_COLLECTION).toBe(contract.notes.collection);
    expect(KINDS).toEqual(contract.notes.kinds);
  });

  it("gives the connector searchPapers' and searchLibrary's caps", () => {
    expect(PAPER_QUERY).toEqual({
      angleMin: contract.searchPapers.angle.minLength,
      angleMax: contract.searchPapers.angle.maxLength,
      keywords: contract.searchPapers.keywords.maxCount,
      keyword: contract.searchPapers.keywords.maxLength,
    });
    expect(LIBRARY_QUERY_MAX).toBe(contract.searchLibrary.query.maxLength);
    expect(LIBRARY_LIMIT_MAX).toBe(contract.searchLibrary.limit.max);
  });

  it("writes note documents with only contract fields and values", () => {
    const full = toDoc("uid", { kind: "stuck", summary: "s", detail: "d", angle: "a", keywords: ["k"], project: "p" }, "now");
    const bare = toDoc("uid", { kind: "question", summary: "s" }, "now");
    const daily = toDoc("uid", { kind: "stuck", summary: "s", source: "daily_sync" }, "now");
    expect(daily.source).toBe(NOTE_SOURCE_DAILY_SYNC);
    expect(bare.source).toBe("mcp");
    // Only the daily task's value is carried; anything else is a chat save.
    expect(toDoc("uid", { kind: "stuck", summary: "s", source: "app" }, "now").source).toBe("mcp");
    for (const doc of [full, bare, daily]) {
      for (const field of Object.keys(doc)) expect(NOTE_FIELDS).toContain(field);
      for (const field of contract.notes.requiredFields) expect(doc).toHaveProperty(field);
      expect(contract.notes.kinds).toContain(doc.kind);
      expect(contract.notes.statuses).toContain(doc.status);
      expect(contract.notes.sources).toContain(doc.source);
    }
  });
});
