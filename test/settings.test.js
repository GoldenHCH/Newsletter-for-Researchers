import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { DAILY_SYNC_PAUSED_FIELD, SETTINGS_COLLECTION, createSettingsStore, defaultSettingsStore } from "../src/settings.js";

// settings/{uid} as the app writes it: one document per reader, maybe missing.
function fakeFirestore(docs) {
  return {
    collection: vi.fn((name) => {
      if (name !== SETTINGS_COLLECTION) throw new Error(`unexpected collection ${name}`);
      return { doc: (id) => ({ get: async () => ({ exists: id in docs, data: () => docs[id] }) }) };
    }),
  };
}

describe("daily sync settings", () => {
  const uidFor = vi.fn(async (userId) => `uid-${userId}`);

  it("reads the reader's pause flag by their Firebase uid; a missing document or field means on", async () => {
    const store = createSettingsStore({ firestore: fakeFirestore({ "uid-ann": { dailySyncPaused: true }, "uid-bo": { dailySyncPaused: false }, "uid-cy": {} }), uidFor });
    expect(await store.dailySyncPaused("ann")).toBe(true);
    expect(await store.dailySyncPaused("bo")).toBe(false);
    expect(await store.dailySyncPaused("cy")).toBe(false);
    expect(await store.dailySyncPaused("di")).toBe(false);
    expect(uidFor).toHaveBeenCalledWith("ann");
  });

  it("counts only a true boolean as paused", async () => {
    const store = createSettingsStore({ firestore: fakeFirestore({ "uid-ann": { dailySyncPaused: "yes" } }), uidFor });
    expect(await store.dailySyncPaused("ann")).toBe(false);
  });

  it("needs FIREBASE_SERVICE_ACCOUNT", () => {
    expect(() => defaultSettingsStore({})).toThrow("FIREBASE_SERVICE_ACCOUNT is not set");
  });

  it("is a document only its owner can read, and write with nothing but the flag", () => {
    const rules = readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
    const block = rules.slice(rules.indexOf(`match /${SETTINGS_COLLECTION}/{userId} {`));
    expect(block).toContain("allow read: if isOwner(userId);");
    expect(block).toContain(`request.resource.data.keys().hasOnly(['${DAILY_SYNC_PAUSED_FIELD}'])`);
    expect(block).toContain(`request.resource.data.${DAILY_SYNC_PAUSED_FIELD} is bool`);
    expect(block).toContain("allow delete: if false;");
  });
});
