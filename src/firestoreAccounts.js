import { LIMITS, hash, newPageId, newUnsubscribeToken } from "./accounts.js";
import { COLLECTIONS, DAY_MS, HOUR_MS, keyOf, later, stamp, toDate, userOrNull, usersByUid, validId } from "./firestoreSchema.js";

// The Firestore version of createStore (src/accounts.js): reader accounts,
// follows, the code-send log and page requests. Same methods, same return
// shapes, keyed by the Firebase uid instead of the Neon Auth user id.
//
// Not here: sessionUser and endSession. They read Neon Auth's sessions and
// stay on the Neon store until the Firebase sign-in replaces them
// (docs/designs/firebase-identity.md, "Sign-in").
//
// Email addresses are not copied into Firestore. Firebase Auth holds them,
// with emailVerified, and sendReaders and requestById ask it, as the SQL
// joins neon_auth."user".
//
// Documents:
//   accounts/{uid}        unsubscribeToken, unsubscribedAt, workingOn,
//                         workingOnSavedAt, workingOnClearedAt, workPaused,
//                         referralCode, createdAt
//   follows/{uid}_{sha256(doi)}  userId, doi, isAuthor, createdAt
//   sendLog/{auto}        emailHash, ipHash, sent, ts, expireAt (+1 day)
//   pageRequests/{uid}    userId, doi, openalexAuthorId, topicIds, status,
//                         pageId, createdAt

const followId = (uid, doi) => `${uid}_${keyOf(doi)}`;

export function createFirestoreAccountStore({ firestore, auth, now = () => new Date() }) {
  const col = (name) => firestore.collection(COLLECTIONS[name]);
  const accountRef = (uid) => col("accounts").doc(uid);
  const byToken = async (token) => {
    if (typeof token !== "string" || !token) return null;
    const { docs } = await col("accounts").where("unsubscribeToken", "==", token).limit(1).get();
    return docs[0] ?? null;
  };
  const newAccount = (at) => ({
    unsubscribeToken: newUnsubscribeToken(),
    unsubscribedAt: null,
    workingOn: null,
    workingOnSavedAt: null,
    workingOnClearedAt: null,
    workPaused: false,
    referralCode: null,
    createdAt: stamp(at),
  });

  return {
    // Logs this code request and says whether it's over a limit. Requests
    // count against the IP for an hour; only emails actually sent count
    // against the address, for a day (the SQL keeps a day of rows).
    async logCodeRequest({ email, ip }) {
      const at = now();
      const emailHash = hash(email);
      const ipHash = hash(ip);
      const [byIp, byAddress] = await Promise.all([
        col("sendLog").where("ipHash", "==", ipHash).where("ts", ">", stamp(later(at, -HOUR_MS))).count().get(),
        col("sendLog").where("emailHash", "==", emailHash).where("sent", "==", true).where("ts", ">", stamp(later(at, -DAY_MS))).count().get(),
      ]);
      const ref = await col("sendLog").add({ emailHash, ipHash, sent: false, ts: stamp(at), expireAt: stamp(later(at, DAY_MS)) });
      const limited = byIp.data().count >= LIMITS.perIp || byAddress.data().count >= LIMITS.perAddress;
      return { id: ref.id, limited };
    },

    async markSent(id) {
      if (!validId(id)) return;
      const ref = col("sendLog").doc(id);
      if ((await ref.get()).exists) await ref.update({ sent: true });
    },

    // Creates the account if needed and follows the papers. Following again
    // after an unsubscribe is a new request, so it turns emails back on.
    // "I'm an author" sticks once given, as the SQL's OR does.
    async follow(uid, dois, isAuthor) {
      const at = now();
      return firestore.runTransaction(async (tx) => {
        const account = await tx.get(accountRef(uid));
        const existing = [];
        for (const doi of dois) existing.push(await tx.get(col("follows").doc(followId(uid, doi))));
        const created = !account.exists;
        if (created) tx.create(accountRef(uid), newAccount(at));
        if (!dois.length) return { created };
        if (!created) tx.update(accountRef(uid), { unsubscribedAt: null });
        dois.forEach((doi, i) => {
          const before = existing[i].exists ? existing[i].data() : null;
          tx.set(existing[i].ref, {
            userId: uid,
            doi,
            isAuthor: Boolean(before?.isAuthor) || Boolean(isAuthor),
            createdAt: before?.createdAt ?? stamp(at),
          });
        });
        return { created };
      });
    },

    async account(uid) {
      const [snap, follows] = await Promise.all([accountRef(uid).get(), col("follows").where("userId", "==", uid).get()]);
      const data = snap.exists ? snap.data() : null;
      return {
        account: data && { unsubscribed_at: toDate(data.unsubscribedAt), working_on: data.workingOn ?? null },
        follows: follows.docs
          .map((d) => d.data())
          .sort((a, b) => a.createdAt.toMillis() - b.createdAt.toMillis())
          .map((f) => ({ doi: f.doi, is_author: f.isAuthor, created_at: toDate(f.createdAt) })),
      };
    },

    // Does nothing for a reader with no account, as the SQL update does.
    async saveWorkingOn(uid, text) {
      const ref = accountRef(uid);
      if ((await ref.get()).exists) await ref.update({ workingOn: text, workingOnSavedAt: stamp(now()) });
    },

    // Everyone the weekly send goes to: verified, not unsubscribed, following
    // at least one paper. Follows come most recent first, with created_at as
    // an ISO string (as json_agg gave it). Readers are ordered by their first
    // follow. Every follow is read in one query: the send runs once a week
    // over a few readers, so one read per follow beats one query per reader.
    async sendReaders() {
      const [accounts, follows] = await Promise.all([col("accounts").where("unsubscribedAt", "==", null).get(), col("follows").get()]);
      const byUser = new Map();
      for (const d of follows.docs) {
        const f = d.data();
        if (!byUser.has(f.userId)) byUser.set(f.userId, []);
        byUser.get(f.userId).push(f);
      }
      const candidates = accounts.docs.filter((d) => byUser.has(d.id));
      const users = await usersByUid(auth, candidates.map((d) => d.id));
      return candidates
        .filter((d) => users.get(d.id)?.emailVerified === true && users.get(d.id)?.email)
        .map((d) => {
          const a = d.data();
          const own = byUser.get(d.id).sort((x, y) => y.createdAt.toMillis() - x.createdAt.toMillis());
          return {
            id: d.id,
            email: users.get(d.id).email,
            unsubscribe_token: a.unsubscribeToken,
            working_on: a.workingOn ?? null,
            working_on_saved_at: toDate(a.workingOnSavedAt),
            working_on_cleared_at: toDate(a.workingOnClearedAt),
            follows: own.map((f) => ({ doi: f.doi, is_author: f.isAuthor, created_at: f.createdAt.toDate().toISOString() })),
            first: own.at(-1).createdAt.toMillis(),
          };
        })
        .sort((x, y) => x.first - y.first)
        .map(({ first, ...reader }) => reader);
    },

    async tokenExists(token) {
      return Boolean(await byToken(token));
    },

    // Keeps the first unsubscribe time.
    async unsubscribe(token) {
      const snap = await byToken(token);
      if (!snap) return false;
      await firestore.runTransaction(async (tx) => {
        const fresh = await tx.get(snap.ref);
        if (fresh.exists && fresh.data().unsubscribedAt === null) tx.update(snap.ref, { unsubscribedAt: stamp(now()) });
      });
      return true;
    },

    // --- Pages made on request ---

    // One request per account; its id is the reader's uid. A reader who only
    // left an email for later (no doi) can still ask for a page afterwards;
    // any other second request does nothing and returns null.
    async createPageRequest(uid, { doi = null, authorId = null, pageId = newPageId() } = {}) {
      const ref = col("pageRequests").doc(uid);
      return firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) {
          tx.create(ref, { userId: uid, doi, openalexAuthorId: authorId, topicIds: [], status: "queued", pageId, createdAt: stamp(now()) });
          return { id: uid, status: "queued" };
        }
        if (snap.data().doi === null && doi !== null) {
          tx.update(ref, { doi, openalexAuthorId: authorId, status: "queued" });
          return { id: uid, status: "queued" };
        }
        return null;
      });
    },

    // The signed-in reader's own request, for /account.
    async pageRequest(uid) {
      const snap = await col("pageRequests").doc(uid).get();
      if (!snap.exists) return null;
      const r = snap.data();
      return { id: uid, doi: r.doi, status: r.status, page_id: r.pageId };
    },

    // For the builder's commands: a request (by the reader's uid) with the
    // reader's address. Null when either is missing, as the SQL join is.
    async requestById(id) {
      if (!validId(id)) return null;
      const snap = await col("pageRequests").doc(id).get();
      if (!snap.exists) return null;
      const user = await userOrNull(auth, id);
      if (!user?.email) return null;
      const r = snap.data();
      return { id, doi: r.doi, openalex_author_id: r.openalexAuthorId, status: r.status, page_id: r.pageId, created_at: toDate(r.createdAt), email: user.email };
    },

    async setRequestStatus(id, status) {
      if (!validId(id)) return false;
      const ref = col("pageRequests").doc(id);
      if (!(await ref.get()).exists) return false;
      await ref.update({ status });
      return true;
    },
  };
}
