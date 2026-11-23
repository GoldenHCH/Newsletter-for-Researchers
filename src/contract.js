import contract from "../functions/src/mcp/connector.contract.json" with { type: "json" };

// The one connector contract, shared with the Cloud Functions: the header the
// shared key rides in, what searchPapers and searchLibrary accept, and the
// note document's collection, values and fields. The file lives under
// functions/ because only that folder is deployed to Cloud Functions; the
// functions' own constants are checked against it by their test
// (functions/src/mcp/connector-contract.test.ts), the connector's by
// test/contract.test.js. Change the JSON, then whichever side's constants the
// tests point at.

export const CONTRACT = contract;
export const KEY_HEADER = contract.keyHeader;
export const NOTES_COLLECTION = contract.notes.collection;
export const NOTE_KINDS = contract.notes.kinds;
export const NOTE_SOURCE_MCP = "mcp";
// What a note saved by the user's own daily scheduled task in Claude carries
// (record_work with source "daily_sync"): the app labels it and the user can
// pause it (src/settings.js).
export const NOTE_SOURCE_DAILY_SYNC = "daily_sync";
export const NOTE_FIELDS = [...contract.notes.requiredFields, ...contract.notes.optionalFields];
