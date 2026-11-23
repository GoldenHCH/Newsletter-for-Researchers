import { Timestamp } from "firebase-admin/firestore";
import { hash } from "./accounts.js";
import { NOTES_COLLECTION, NOTE_SOURCE_DAILY_SYNC, NOTE_SOURCE_MCP } from "./contract.js";
import { createFirebaseUserFor, createResolver } from "./identity.js";
import { NOTES_PER_DAY, OPEN_NOTES } from "./notes.js";

// The connector's notes in the Afterword app's Firestore: what the reader's
// assistant saves with record_work lands in `notes/`, the collection the
// app's Notes page and weekly briefing read. It is the only note store
// (src/notes.js defaultNoteStore); the Neon work_items table is retired.
//
// Every method takes the user id that the access token or session gives: the
// reader's Firebase uid since src/identity.js resolves it, or a Neon Auth id
// from before. uidFor (the resolver) turns either into the uid. Pausing stays
// in Neon (accounts.work_paused), next to the rest of the account.
//
// Documents carry exactly the app's INote fields, with source "mcp", or
// "daily_sync" when the reader's scheduled sync task saved them. The app
// shows a note until the reader resolves or deletes it. Both caps hold: the
// open notes are counted in Firestore, the day's saves in Neon (see record).
//
// Note ids are Firestore document ids. One that isn't the shape of one (a
// slash would reach another collection) is treated as no note at all.

const NOTES = NOTES_COLLECTION;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
export const validId = (id) => typeof id === "string" && ID.test(id);

const iso = (ts) => (typeof ts?.toDate === "function" ? ts.toDate() : new Date(ts ?? 0)).toISOString();

// An INote with the empty optional fields left out: Firestore keeps a null,
// and refuses an undefined, and the app reads a missing field as "none".
export function toDoc(uid, note, now = Timestamp.now()) {
  const doc = { userId: uid, kind: note.kind, summary: note.summary };
  for (const field of ["detail", "angle"]) if (note[field]) doc[field] = note[field];
  doc.keywords = (note.keywords ?? []).filter(Boolean);
  if (note.project) doc.project = note.project;
  // "daily_sync" when the reader's daily task saved it (api/mcp.js), else "mcp".
  const source = note.source === NOTE_SOURCE_DAILY_SYNC ? NOTE_SOURCE_DAILY_SYNC : NOTE_SOURCE_MCP;
  return { ...doc, status: "open", source, createdAt: now };
}

// A document as src/work.js's contextText and focusAngles read an item.
export const toItem = (snap) => {
  const d = snap.data();
  return {
    id: snap.id,
    kind: d.kind,
    summary: d.summary,
    detail: d.detail ?? null,
    angle: d.angle ?? null,
    keywords: d.keywords ?? [],
    project: d.project ?? null,
    status: d.status,
    observedAt: iso(d.createdAt),
  };
};

// Neon user id → Firebase uid by the reader's email now lives in
// src/identity.js, next to the resolver that uses it.
export { UNVERIFIED, createUidFor } from "./identity.js";

export function createFirestoreNoteStore({ firestore, auth, sql, uidFor = createResolver({ sql, firebaseUserFor: createFirebaseUserFor({ auth, sql }) }) }) {
  const notes = () => firestore.collection(NOTES);
  // The reader's own note's snapshot, or null.
  const own = async (uid, id) => {
    if (!validId(id)) return null;
    const snap = await notes().doc(id).get();
    return snap.exists && snap.data().userId === uid ? snap : null;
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
    // The day's saves are counted in Neon's mcp_calls (tool record_work, the
    // account's hash standing in for the address), not in Firestore: counting
    // them there would need a new composite index in the app's project.
    async record(userId, clientId, note, limits = { perDay: NOTES_PER_DAY, open: OPEN_NOTES }) {
      const caller = hash(`user:${userId}`);
      const [day] = await sql`
        select count(*)::int as today from mcp_calls
        where tool = 'record_work' and caller_hash = ${caller} and ts > now() - interval '1 day'`;
      if (day.today >= limits.perDay) return { limited: "day" };
      const uid = await uidFor(userId);
      const counted = await notes().where("userId", "==", uid).where("status", "==", "open").count().get();
      if (counted.data().count >= limits.open) return { limited: "open" };
      const ref = await notes().add(toDoc(uid, note));
      // The note is saved either way: a save the log missed only loosens today's cap.
      try {
        await sql`insert into mcp_calls (tool, caller_hash, ip_hash) values ('record_work', ${caller}, ${caller})`;
      } catch (err) {
        console.error(`[notes] day count: ${err.message}`);
      }
      return { id: ref.id };
    },

    // The open notes, newest first (the userId, status, createdAt index).
    async openItems(userId) {
      const uid = await uidFor(userId);
      const snap = await notes().where("userId", "==", uid).where("status", "==", "open").orderBy("createdAt", "desc").get();
      return snap.docs.map(toItem);
    },

    async item(userId, id) {
      const snap = await own(await uidFor(userId), id);
      return snap ? toItem(snap) : null;
    },

    // Keeps the first resolvedAt if the note was resolved before.
    async resolve(userId, id) {
      const snap = await own(await uidFor(userId), id);
      if (!snap) return false;
      await snap.ref.update({ status: "resolved", ...(snap.data().resolvedAt ? {} : { resolvedAt: Timestamp.now() }) });
      return true;
    },

    // Deletes one note, or every note of the reader's. Returns how many.
    async forget(userId, { id = null, all = false } = {}) {
      const uid = await uidFor(userId);
      if (!all) {
        const snap = await own(uid, id);
        if (!snap) return 0;
        await snap.ref.delete();
        return 1;
      }
      const { docs } = await notes().where("userId", "==", uid).get();
      // A batch holds at most 500 writes.
      for (let i = 0; i < docs.length; i += 400) {
        const batch = firestore.batch();
        for (const d of docs.slice(i, i + 400)) batch.delete(d.ref);
        await batch.commit();
      }
      return docs.length;
    },

    // Every note of the reader's for /account, open first, then newest. Sorted
    // here, so the query needs no index beyond userId. Notes come from the app
    // as well as the assistant, so there is no app to name.
    async notes(userId) {
      const uid = await uidFor(userId);
      const { docs } = await notes().where("userId", "==", uid).get();
      return docs
        .map((snap) => {
          const it = toItem(snap);
          return { id: it.id, kind: it.kind, summary: it.summary, angle: it.angle, status: it.status, observed_at: it.observedAt, client_id: null, client_kind: null, client_name: null };
        })
        .sort((a, b) => (b.status === "open") - (a.status === "open") || b.observed_at.localeCompare(a.observed_at));
    },
  };
}
