import { neon } from "@neondatabase/serverless";
import { KINDS, redact } from "./work.js";

// The notes a reader's AI assistant saves through the connector (api/mcp.js
// record_work and friends), Phase 1 of docs/designs/reader-work-connector.md.
// The item model is the local prototype's (src/work.js). Notes are written by
// a model, so they are untrusted: capped, redacted, stored as data and never
// pasted into a prompt as instructions. Kept 90 days, renewed when a note is
// read or resolved (db/migrations/008_connector.sql).
//
// Since Phase 05 the notes can live in the Afterword app's Firestore instead
// (src/firestoreNotes.js): defaultNoteStore picks that store when
// FIREBASE_SERVICE_ACCOUNT is set, and this Neon one otherwise. Note ids are
// strings at the tool boundary for both; here they are the integer row ids,
// written as text.

export const NOTES_PER_DAY = 15;
export const OPEN_NOTES = 100;
export const PURGE_EVERY = 20; // note calls, on average, between purges of expired notes
export const LIMITS = { summary: 300, detail: 800, angle: 300, keyword: 60, keywords: 8, project: 100 };
export const KIND_LABELS = { working_on: "Working on", stuck: "Stuck on", question: "Open question" };

// Whitespace first, then stray control and format characters: Postgres text can't hold NUL.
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

// A note id as this store keeps it: a positive integer, from the string the
// tools pass (or a number, from a client that still has the old schema). Null
// for anything else, which no row matches.
export function rowId(id) {
  const s = typeof id === "number" ? String(id) : id;
  if (typeof s !== "string" || !/^[1-9][0-9]{0,15}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

// A row as src/work.js's contextText and focusAngles read it.
export const toItem = (row) => ({
  id: String(row.id),
  kind: row.kind,
  summary: row.summary,
  detail: row.detail,
  angle: row.angle,
  keywords: row.keywords ?? [],
  project: row.project,
  status: row.status,
  observedAt: new Date(row.observed_at).toISOString(),
});

// What find_papers searches for a note: its angle (or summary), then its keywords.
export const noteQuery = (item) => [item.angle || item.summary, ...(item.keywords ?? [])].join(" ");

export function createNoteStore(sql, { random = Math.random } = {}) {
  const maybePurge = async () => {
    if (random() < 1 / PURGE_EVERY) await sql`delete from work_items where expires_at < now()`;
  };

  return {
    async paused(userId) {
      const [row] = await sql`select work_paused from accounts where user_id = ${userId}`;
      return Boolean(row?.work_paused);
    },

    async setPaused(userId, paused) {
      await sql`update accounts set work_paused = ${paused} where user_id = ${userId}`;
    },

    // Saves a note unless the account is over a limit: { id } or { limited: "day" | "open" }.
    // limits: this account's caps, raised by invites (src/referrals.js).
    async record(userId, clientId, note, limits = { perDay: NOTES_PER_DAY, open: OPEN_NOTES }) {
      await maybePurge();
      const [counts] = await sql`
        select count(*) filter (where observed_at > now() - interval '1 day')::int as today,
               count(*) filter (where status = 'open' and expires_at > now())::int as open
        from work_items where user_id = ${userId}`;
      if (counts.today >= limits.perDay) return { limited: "day" };
      if (counts.open >= limits.open) return { limited: "open" };
      const [row] = await sql`
        insert into work_items (user_id, client_id, kind, summary, detail, angle, keywords, project)
        values (${userId}, ${clientId}, ${note.kind}, ${note.summary}, ${note.detail}, ${note.angle}, ${note.keywords}::text[], ${note.project})
        returning id`;
      return { id: String(row.id) };
    },

    // The open notes, newest first. Reading them renews them for 90 days, but
    // only the ones with under 60 days left, so a busy assistant isn't
    // rewriting every row on every read.
    async openItems(userId) {
      await maybePurge();
      const rows = await sql`
        with renewed as (
          update work_items set expires_at = now() + interval '90 days'
          where user_id = ${userId} and status = 'open' and expires_at > now() and expires_at < now() + interval '60 days')
        select id, kind, summary, detail, angle, keywords, project, status, observed_at
        from work_items where user_id = ${userId} and status = 'open' and expires_at > now()`;
      return rows.map(toItem).sort((a, b) => b.observedAt.localeCompare(a.observedAt));
    },

    // One of the reader's own notes (renewed), or null.
    async item(userId, noteId) {
      const id = rowId(noteId);
      if (!id) return null;
      const [row] = await sql`
        with renewed as (
          update work_items set expires_at = now() + interval '90 days'
          where id = ${id} and user_id = ${userId} and expires_at > now() and expires_at < now() + interval '60 days')
        select id, kind, summary, detail, angle, keywords, project, status, observed_at
        from work_items where id = ${id} and user_id = ${userId} and expires_at > now()`;
      return row ? toItem(row) : null;
    },

    async resolve(userId, noteId) {
      const id = rowId(noteId);
      if (!id) return false;
      const [row] = await sql`
        update work_items set status = 'resolved', resolved_at = coalesce(resolved_at, now()), expires_at = now() + interval '90 days'
        where id = ${id} and user_id = ${userId} and expires_at > now()
        returning id`;
      return Boolean(row);
    },

    // Deletes one note, or every note on the account. Returns how many.
    async forget(userId, { id: noteId = null, all = false } = {}) {
      const id = all ? null : rowId(noteId);
      if (!all && !id) return 0;
      const rows = all
        ? await sql`delete from work_items where user_id = ${userId} returning id`
        : await sql`delete from work_items where id = ${id} and user_id = ${userId} returning id`;
      return rows.length;
    },

    // Every live note with the app that saved it, for /account. The reader's
    // expired notes go first, so "kept 90 days" holds however quiet the site is.
    async notes(userId) {
      await sql`delete from work_items where user_id = ${userId} and expires_at < now()`;
      return sql`
        select w.id, w.kind, w.summary, w.angle, w.status, w.observed_at, c.client_id, c.kind as client_kind, c.client_name
        from work_items w left join oauth_clients c on c.client_id = w.client_id
        where w.user_id = ${userId} and w.expires_at > now()
        order by w.status, w.observed_at desc`;
    },
  };
}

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

export function defaultNoteStore(env = process.env) {
  if (env.FIREBASE_SERVICE_ACCOUNT) {
    return lazyStore(async () => {
      const [{ getFirebase }, { createFirestoreNoteStore }] = await Promise.all([import("./firebase.js"), import("./firestoreNotes.js")]);
      const { firestore, auth } = await getFirebase(env);
      return createFirestoreNoteStore({ firestore, auth, sql: neonSql(env), uidFor: defaultUidFor(env) });
    });
  }
  return createNoteStore(neonSql(env));
}
