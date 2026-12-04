import crypto from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";

// The vet card's store (docs/designs/vet-card.md, "Build contract"), in the
// Afterword app's Firestore through the Admin SDK only. Every collection here
// is server-only: firestore.rules names none of them, so clients are denied
// and no rules deploy is needed.
//
// - vetPapers/<id>v<n>: one paper read once (src/vet.js), shared by every
//   reader who gets a card for it. The same document holds the "reading"
//   marker while a vet is under way, so two calls never pay for two model
//   calls on one paper. A new arXiv version is a new document.
// - vetCards/<uid>_<id>v<n>: one reader's card for one paper: who, which
//   paper, the one line on their work (relevance), how it reached them
//   (source, origin), the link token and when it was made. Nothing of the
//   paper's text: the page reads that from vetPapers.
// - vetReports: "Something on this card is wrong" reports, at most
//   REPORTS_PER_TOKEN per card link.
// - vetSearches/<uid>: the arXiv ids a reader's find_papers results held in
//   the last 24 hours, so a vet that follows a search counts as origin
//   "search".
// - vetEmail/<uid>: the reader's card-email opt-out and which paper went out
//   on which day. vetEmail/_paused stops every card email after a wrong
//   report until Golden deletes it by hand.
//
// Lookups are by document id, or by one field's equality (token, uid,
// arxivId) with the rest sorted or filtered here, so no composite index is
// needed (no index deploy).
//
// Old-style arXiv ids carry a slash (hep-th/9901001), which a document id
// can't: it is stored as an underscore in the id, and as is in the fields.

export const PAPERS = "vetPapers";
export const CARDS = "vetCards";
export const REPORTS = "vetReports";
export const SEARCHES = "vetSearches";
export const EMAIL = "vetEmail";
export const PAUSED_ID = "_paused";

export const SEARCH_WINDOW_MS = 24 * 60 * 60 * 1000;
export const REPORTS_PER_TOKEN = 5;
// A reader's search memory keeps at most this many ids (the newest).
export const SEARCH_MEMORY = 200;

export const SOURCES = new Set(["connector", "seeded", "weekly_email", "whatsapp"]);
export const ORIGINS = new Set(["direct", "search", "card"]);

// 24 random bytes, base64url: 32 characters, unguessable.
export const TOKEN = /^[A-Za-z0-9_-]{32}$/;
export const isToken = (value) => typeof value === "string" && TOKEN.test(value);
export const newToken = () => crypto.randomBytes(24).toString("base64url");

const UID = /^[A-Za-z0-9_-]{1,128}$/;
const checkUid = (uid) => {
  if (typeof uid !== "string" || !UID.test(uid)) throw new Error("vetStore: bad uid");
  return uid;
};
const checkVersion = (version) => {
  if (!Number.isInteger(version) || version < 1) throw new Error("vetStore: version must be a whole number from 1");
  return version;
};

// "2410.05229" + 2 → "2410.05229v2"; "hep-th/9901001" + 1 → "hep-th_9901001v1".
export function paperKey(arxivId, version) {
  if (typeof arxivId !== "string" || !arxivId || arxivId.length > 64) throw new Error("vetStore: bad arXiv id");
  return `${arxivId.replace(/\//g, "_")}v${checkVersion(version)}`;
}
export const cardKey = (uid, arxivId, version) => `${checkUid(uid)}_${paperKey(arxivId, version)}`;

const toMillis = (ts) => (typeof ts?.toMillis === "function" ? ts.toMillis() : ts instanceof Date ? ts.getTime() : Number(ts ?? 0));
const iso = (ts) => new Date(toMillis(ts)).toISOString();

// A paper as stored: exactly the fields src/vet.js returns, nulls for the
// missing ones (Firestore refuses undefined).
function paperDoc(paper, createdAt) {
  const quotes = (paper.quotes ?? []).map((q) => ({ text: String(q.text ?? ""), section: q.section == null ? null : String(q.section) }));
  const readingPath = Array.isArray(paper.readingPath)
    ? paper.readingPath.map((s) => ({ section: String(s.section ?? ""), why: String(s.why ?? "") }))
    : null;
  return {
    arxivId: paper.arxivId,
    version: paper.version,
    title: String(paper.title ?? ""),
    claim: String(paper.claim ?? ""),
    experiment: String(paper.experiment ?? ""),
    quotes,
    notFound: (paper.notFound ?? []).map(String),
    readingPath,
    truncated: Boolean(paper.truncated),
    model: paper.model ?? null,
    usage: { inputTokens: paper.usage?.inputTokens ?? null, outputTokens: paper.usage?.outputTokens ?? null },
    seconds: paper.seconds ?? null,
    createdAt,
  };
}

// A paper document → the paper object, or null for a document that only
// holds a reading marker.
function toPaper(data) {
  if (!data || typeof data.claim !== "string") return null;
  return {
    arxivId: data.arxivId,
    version: data.version,
    title: data.title,
    claim: data.claim,
    experiment: data.experiment,
    quotes: data.quotes ?? [],
    notFound: data.notFound ?? [],
    readingPath: data.readingPath ?? null,
    truncated: Boolean(data.truncated),
    model: data.model ?? null,
    usage: data.usage ?? null,
    seconds: data.seconds ?? null,
    createdAt: iso(data.createdAt),
  };
}

function toCard(data) {
  return {
    uid: data.uid,
    arxivId: data.arxivId,
    version: data.version,
    relevance: data.relevance ?? null,
    source: data.source,
    origin: data.origin ?? null,
    token: data.token,
    createdAt: iso(data.createdAt),
  };
}

export function createVetStore({ firestore, now = () => new Date() }) {
  const col = (name) => firestore.collection(name);
  const stamp = () => Timestamp.fromDate(now());

  async function getPaper(arxivId, version) {
    if (version == null) return latestPaper(arxivId);
    const snap = await col(PAPERS).doc(paperKey(arxivId, version)).get();
    return snap.exists ? toPaper(snap.data()) : null;
  }

  // The highest stored version of a paper, or null.
  async function latestPaper(arxivId) {
    const { docs } = await col(PAPERS).where("arxivId", "==", arxivId).get();
    const papers = docs.map((d) => toPaper(d.data())).filter(Boolean);
    papers.sort((a, b) => b.version - a.version);
    return papers[0] ?? null;
  }

  async function cardByToken(token) {
    if (!isToken(token)) return null;
    const { docs } = await col(CARDS).where("token", "==", token).limit(1).get();
    if (!docs.length) return null;
    const data = docs[0].data();
    if (data.removed) return { removed: true };
    const paper = await getPaper(data.arxivId, data.version);
    // A card whose paper is gone has nothing to show.
    return paper ? { card: toCard(data), paper } : null;
  }

  return {
    getPaper,
    latestPaper,

    // Stores a finished paper (and clears its reading marker). Returns it as read back.
    async savePaper(paper) {
      const doc = paperDoc(paper, stamp());
      await col(PAPERS).doc(paperKey(paper.arxivId, paper.version)).set(doc);
      return toPaper(doc);
    },

    // True when this caller may start the model call for this paper: no
    // paper is stored and no other caller's marker is still fresh. The
    // marker is written in the same transaction, so of two racing callers
    // only one gets true. An expired marker (a vet that died) can be claimed.
    async claimReading(arxivId, version, ttlMs) {
      const ref = col(PAPERS).doc(paperKey(arxivId, version));
      return firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.exists ? snap.data() : null;
        if (toPaper(data)) return false;
        if (data?.readingUntil && toMillis(data.readingUntil) > now().getTime()) return false;
        tx.set(ref, { arxivId, version, readingUntil: Timestamp.fromMillis(now().getTime() + ttlMs) });
        return true;
      });
    },

    // Drops the marker (a vet that failed), leaving a stored paper as it is.
    async releaseReading(arxivId, version) {
      const ref = col(PAPERS).doc(paperKey(arxivId, version));
      await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return;
        const { readingUntil, ...rest } = snap.data();
        if (toPaper(rest)) {
          if (readingUntil !== undefined) tx.set(ref, rest);
        } else {
          tx.delete(ref);
        }
      });
    },

    // Saves a reader's card and returns it with its link token. Saving the
    // same card again keeps its token, when it was made, and how it first
    // reached the reader (source, origin), so a link already sent keeps
    // working and keeps counting as what it was; a new relevance line
    // replaces the old one. A card that was removed starts over with a new
    // token, so the old link stays dead.
    async saveCard({ uid, arxivId, version, relevance = null, source, origin = null }) {
      if (!SOURCES.has(source)) throw new Error(`vetStore: unknown source ${source}`);
      if (origin !== null && !ORIGINS.has(origin)) throw new Error(`vetStore: unknown origin ${origin}`);
      const ref = col(CARDS).doc(cardKey(uid, arxivId, version));
      return firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const old = snap.exists && !snap.data().removed ? snap.data() : null;
        const doc = old
          ? { ...old, relevance: typeof relevance === "string" ? relevance : (old.relevance ?? null) }
          : { uid, arxivId, version, relevance: typeof relevance === "string" ? relevance : null, source, origin, token: newToken(), createdAt: stamp() };
        tx.set(ref, doc);
        return toCard(doc);
      });
    },

    async getCard(uid, arxivId, version) {
      const snap = await col(CARDS).doc(cardKey(uid, arxivId, version)).get();
      return snap.exists && !snap.data().removed ? toCard(snap.data()) : null;
    },

    // { card, paper }, { removed: true } for a removed card, or null for a
    // token that is unknown or the wrong shape.
    cardByToken,

    // Leaves a tombstone: the token and who it was for stay, so the link
    // shows the removed-card page and the day's count still holds the build;
    // the relevance line (the reader's own work) goes. False when there was
    // no card.
    async removeCard(uid, arxivId, version) {
      const ref = col(CARDS).doc(cardKey(uid, arxivId, version));
      const snap = await ref.get();
      if (!snap.exists || snap.data().removed) return false;
      const { token, createdAt, source } = snap.data();
      await ref.set({ uid, arxivId, version, token, createdAt, source, removed: true, removedAt: stamp() });
      return true;
    },

    // Stores a wrong report: { id }, or { limited: true } once the link has
    // REPORTS_PER_TOKEN reports. The caller checks the text's length.
    async saveReport({ token, text }) {
      if (!isToken(token)) throw new Error("vetStore: bad token");
      const ref = col(REPORTS).doc();
      return firestore.runTransaction(async (tx) => {
        const { docs } = await tx.get(col(REPORTS).where("token", "==", token));
        if (docs.length >= REPORTS_PER_TOKEN) return { limited: true };
        tx.create(ref, { token, text: String(text), createdAt: stamp() });
        return { id: ref.id };
      });
    },

    // Cards made for this reader since midnight UTC, removed ones included
    // (they cost a model call all the same).
    async vetsToday(uid) {
      const t = now();
      const midnight = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate());
      const { docs } = await col(CARDS).where("uid", "==", checkUid(uid)).get();
      return docs.filter((d) => toMillis(d.data().createdAt) >= midnight).length;
    },

    // Remembers the arXiv ids a reader's search returned, for 24 hours.
    async rememberSearch(uid, arxivIds) {
      const ids = [...new Set((arxivIds ?? []).filter((id) => typeof id === "string" && id))];
      if (!ids.length) return;
      const ref = col(SEARCHES).doc(checkUid(uid));
      const at = now().getTime();
      await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const fresh = new Set(ids);
        const kept = (snap.exists ? (snap.data().entries ?? []) : []).filter((e) => !fresh.has(e.id) && at - toMillis(e.at) < SEARCH_WINDOW_MS);
        const entries = [...ids.map((id) => ({ id, at: Timestamp.fromMillis(at) })), ...kept].slice(0, SEARCH_MEMORY);
        tx.set(ref, { entries });
      });
    },

    async inRecentSearch(uid, arxivId) {
      const snap = await col(SEARCHES).doc(checkUid(uid)).get();
      if (!snap.exists) return false;
      const since = now().getTime() - SEARCH_WINDOW_MS;
      return (snap.data().entries ?? []).some((e) => e.id === arxivId && toMillis(e.at) > since);
    },

    async optOut(uid) {
      await col(EMAIL).doc(checkUid(uid)).set({ optedOut: true, optedOutAt: stamp() }, { merge: true });
    },

    async isOptedOut(uid) {
      const snap = await col(EMAIL).doc(checkUid(uid)).get();
      return snap.exists && snap.data().optedOut === true;
    },

    // day: "YYYY-MM-DD", the send script's day. Read and written whole, so
    // the record of other days stays.
    async markEmailed(uid, day, arxivId) {
      const ref = col(EMAIL).doc(checkUid(uid));
      await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const sent = { ...((snap.exists && snap.data().sent) || {}), [day]: arxivId };
        tx.set(ref, { ...(snap.exists ? snap.data() : {}), sent });
      });
    },

    // The arXiv id emailed to this reader on that day, or null.
    async emailedOn(uid, day) {
      const snap = await col(EMAIL).doc(checkUid(uid)).get();
      return (snap.exists && snap.data().sent?.[day]) || null;
    },

    async pauseEmails(reason) {
      await col(EMAIL).doc(PAUSED_ID).set({ reason: String(reason), pausedAt: stamp() });
    },

    // { reason, pausedAt } while card emails are paused, else null.
    async emailsPaused() {
      const snap = await col(EMAIL).doc(PAUSED_ID).get();
      return snap.exists ? { reason: snap.data().reason, pausedAt: iso(snap.data().pausedAt) } : null;
    },
  };
}

// The store for this deployment, Firebase Admin loaded on first use.
export function defaultVetStore(env = process.env) {
  let store = null;
  const load = async () => {
    if (!store) {
      const { getFirebase } = await import("./firebase.js");
      const { firestore } = await getFirebase(env);
      store = createVetStore({ firestore });
    }
    return store;
  };
  const methods = [
    "getPaper", "latestPaper", "savePaper", "claimReading", "releaseReading",
    "saveCard", "getCard", "cardByToken", "removeCard", "saveReport", "vetsToday",
    "rememberSearch", "inRecentSearch", "optOut", "isOptedOut", "markEmailed", "emailedOn",
    "pauseEmails", "emailsPaused",
  ];
  return Object.fromEntries(methods.map((m) => [m, async (...args) => (await load())[m](...args)]));
}
