import { neon } from "@neondatabase/serverless";
import { KINDS, redact } from "./work.js";

// The notes a reader's AI assistant saves through the connector (api/mcp.js
// record_work and friends), Phase 1 of docs/designs/reader-work-connector.md.
// The item model is the local prototype's (src/work.js). Notes are written by
// a model, so they are untrusted: capped, redacted, stored as data and never
// pasted into a prompt as instructions.
//
// Notes live only in the Afterword app's Firestore `notes/` collection
// (src/firestoreNotes.js), the one the app's Notes page and weekly briefing
// read. The old Neon work_items table is retired (db/migrations/010). This
// file keeps the checks and labels the tools share, and builds the store.

export const NOTES_PER_DAY = 15;
export const OPEN_NOTES = 100;
export const LIMITS = { summary: 300, detail: 800, angle: 300, keyword: 60, keywords: 8, project: 100 };
export const KIND_LABELS = { working_on: "Working on", stuck: "Stuck on", question: "Open question" };

// Whitespace first, then stray control and format characters.
const squash = (s) => String(s).replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}]/gu, "").trim();
// Redacted first, then clipped: "[secret]" can be longer than what it replaced.
const tidy = (s, n) => redact(squash(s)).slice(0, n);

// The note to save, or { error } in plain words for the assistant.
export function checkNote(args) {
  const a = args ?? {};
  if (!KINDS.includes(a.kind)) return { error: `kind must be one of ${KINDS.join(", ")}.` };
  const text = (field, max, min = 0) => {
    const value = a[field];
    if (value == null || value === "") return min ? { error: `${field} is required.` } : { value: null };
    if (typeof value !== "string") return { error: `${field} must be text.` };
    const s = squash(value);
    if (s.length < min) return { error: `${field} needs at least ${min} characters.` };
    if (s.length > max) return { error: `${field} is ${s.length} characters. Keep it to ${max}.` };
    return { value: s ? tidy(s, max) : null };
  };
  const fields = { summary: text("summary", LIMITS.summary, 3), detail: text("detail", LIMITS.detail), angle: text("angle", LIMITS.angle), project: text("project", LIMITS.project) };
  for (const f of Object.values(fields)) if (f.error) return { error: f.error };
  const raw = a.keywords ?? [];
  if (!Array.isArray(raw) || raw.length > LIMITS.keywords || raw.some((k) => typeof k !== "string" || squash(k).length > LIMITS.keyword)) {
    return { error: `keywords must be a list of up to ${LIMITS.keywords} short terms, each under ${LIMITS.keyword} characters.` };
  }
  const keywords = [...new Set(raw.map((k) => tidy(k, LIMITS.keyword)).filter(Boolean))];
  return { note: { kind: a.kind, summary: fields.summary.value, detail: fields.detail.value, angle: fields.angle.value, keywords, project: fields.project.value } };
}

// What find_papers searches for a note: its angle (or summary), then its keywords.
export const noteQuery = (item) => [item.angle || item.summary, ...(item.keywords ?? [])].join(" ");

const METHODS = ["paused", "setPaused", "record", "openItems", "item", "resolve", "forget", "notes"];

// A store whose methods wait for `load` the first time any is called, so
// making one costs nothing and firebase-admin loads only when a note is used.
// A failed load is tried again on the next call.
function lazyStore(load) {
  let loading = null;
  const store = () =>
    (loading ??= load().catch((err) => {
      loading = null;
      throw err;
    }));
  return Object.fromEntries(METHODS.map((m) => [m, async (...args) => (await store())[m](...args)]));
}

const neonSql = (env) => {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  return neon(env.DATABASE_URL);
};

// Neon user id → Firebase uid (src/firestoreNotes.js createUidFor), for the
// Firestore notes and for search_library. Set up once per instance; each
// call still looks the uid up afresh.
let uidFor = null;
export function defaultUidFor(env = process.env) {
  return async (userId) => {
    uidFor ??= (async () => {
      const [{ getFirebase }, { createUidFor }] = await Promise.all([import("./firebase.js"), import("./firestoreNotes.js")]);
      const { auth } = await getFirebase(env);
      return createUidFor({ auth, sql: neonSql(env) });
    })().catch((err) => {
      uidFor = null;
      throw err;
    });
    return (await uidFor)(userId);
  };
}

// The Firestore note store. Pausing and the day's save count stay in Neon
// (accounts.work_paused, mcp_calls), so both settings are needed.
export function defaultNoteStore(env = process.env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error("FIREBASE_SERVICE_ACCOUNT is not set");
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  return lazyStore(async () => {
    const [{ getFirebase }, { createFirestoreNoteStore }] = await Promise.all([import("./firebase.js"), import("./firestoreNotes.js")]);
    const { firestore, auth } = await getFirebase(env);
    return createFirestoreNoteStore({ firestore, auth, sql: neonSql(env), uidFor: defaultUidFor(env) });
  });
}
