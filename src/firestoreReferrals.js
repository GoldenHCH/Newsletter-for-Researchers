import { COLLECTIONS, stamp, toDate, userOrNull } from "./firestoreSchema.js";
import { canonicalEmail, createUidByEmail, emailKey, isCode, multiplier, newCode } from "./referrals.js";

// The Firestore version of createReferralStore (src/referrals.js). Same
// methods and return shapes, keyed by Firebase uid.
//
// Documents:
//   accounts/{uid}.referralCode   the reader's invite code, made on first need
//   meetings/{uid}                metAt: when their call with us was recorded
//                                 (meet). Its own collection, as in Postgres:
//                                 a reader may have no accounts document.
//   accounts/{uid}.createdAt      when the account was made (src/firestoreAccounts.js)
//   accounts/{uid}.team           Afterword's own team (src/team.js), read by usePlan
//   accounts/{uid}.subscriptionStatus, .subscriptionPlan, .subscriptionPeriodEnd,
//                 .subscriptionCancelAtPeriodEnd
//                                 the reader's subscription (migrations 013 and
//                                 014), read by usePlan; written by the billing
//                                 store (src/firestoreBilling.js)
//   referrals/{refereeUid}        referrerId, emailKey, createdAt, countedAt
//
// The SQL makes email_key unique with a constraint. Here attribute checks it
// inside the same transaction that writes the referral: a query read in a
// transaction is locked until it commits, so two sign-ups from one inbox
// can't both get through.

export function createFirestoreReferralStore({ firestore, auth, now = () => new Date() }) {
  const col = (name) => firestore.collection(COLLECTIONS[name]);
  const countedBy = (uid) => col("referrals").where("referrerId", "==", uid).where("countedAt", "!=", null).count().get();
  const waitingFor = (uid) => col("referrals").where("referrerId", "==", uid).where("countedAt", "==", null).count().get();
  const hasMet = async (uid) => (await col("meetings").doc(uid).get()).exists;

  return {
    // The account's invite code, made the first time it is needed. Null when
    // there is no account.
    async code(uid) {
      const ref = col("accounts").doc(uid);
      return firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return null;
        const existing = snap.data().referralCode;
        if (existing) return existing;
        const fresh = newCode();
        tx.update(ref, { referralCode: fresh });
        return fresh;
      });
    },

    // Records a new account as the referral of the code's owner. Refused for
    // an unknown code, the owner's own account or inbox, and an inbox that
    // was already someone's referral. True when recorded.
    async attribute(refereeId, code, email) {
      if (!isCode(code)) return false;
      const { docs } = await col("accounts").where("referralCode", "==", code).limit(1).get();
      const ownerId = docs[0]?.id;
      if (!ownerId || ownerId === refereeId) return false;
      const owner = await userOrNull(auth, ownerId);
      if (!owner?.email) return false;
      if (canonicalEmail(owner.email) === canonicalEmail(email)) return false;
      const key = emailKey(email);
      const ref = col("referrals").doc(refereeId);
      return firestore.runTransaction(async (tx) => {
        const [mine, sameInbox] = [await tx.get(ref), await tx.get(col("referrals").where("emailKey", "==", key).limit(1))];
        if (mine.exists || !sameInbox.empty) return false;
        tx.create(ref, { referrerId: ownerId, emailKey: key, createdAt: stamp(now()), countedAt: null });
        return true;
      });
    },

    // The reader is using Afterword: counts their own referral the first
    // time, and returns their limit multiplier.
    async use(uid) {
      const ref = col("referrals").doc(uid);
      const invited = await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists && snap.data().countedAt === null) tx.update(ref, { countedAt: stamp(now()) });
        return snap.exists;
      });
      const [counted, met] = await Promise.all([countedBy(uid), hasMet(uid)]);
      return multiplier({ counted: counted.data().count, invited, met });
    },

    // What src/plan.js planFor needs, counting the reader's own referral the
    // first time as `use` does (count: false reads without counting).
    // onCounted runs when this call is the one that counted it. Same return
    // shape as the Neon store's usePlan.
    async usePlan(uid, onCounted, { count = true } = {}) {
      const ref = col("referrals").doc(uid);
      const { invited, justCounted } = await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const fresh = count && snap.exists && snap.data().countedAt === null;
        if (fresh) tx.update(ref, { countedAt: stamp(now()) });
        return { invited: snap.exists, justCounted: fresh };
      });
      if (justCounted) onCounted?.();
      const [counted, account, meeting] = await Promise.all([countedBy(uid), col("accounts").doc(uid).get(), col("meetings").doc(uid).get()]);
      const a = account.data() ?? {};
      return {
        userId: uid,
        createdAt: toDate(a.createdAt ?? null),
        metAt: toDate(meeting.data()?.metAt ?? null),
        subscriptionStatus: a.subscriptionStatus ?? null,
        subscriptionPlan: a.subscriptionPlan ?? null,
        subscriptionPeriodEnd: toDate(a.subscriptionPeriodEnd ?? null),
        subscriptionCancelAtPeriodEnd: Boolean(a.subscriptionCancelAtPeriodEnd),
        counted: counted.data().count,
        invited,
        team: a.team === true,
      };
    },

    // Whether the reader has had a call with us (vet_paper's cap).
    met: hasMet,

    // Records the call for the reader with this address, account document
    // or not. Null when no verified Firebase user has it; else { userId,
    // already }, already true when an earlier run recorded it (the first
    // date is kept).
    async meet(email) {
      const uid = await createUidByEmail(auth)(String(email ?? "").trim().toLowerCase());
      if (!uid) return null;
      const ref = col("meetings").doc(uid);
      return firestore.runTransaction(async (tx) => {
        const already = (await tx.get(ref)).exists;
        if (!already) tx.create(ref, { metAt: stamp(now()) });
        return { userId: uid, already };
      });
    },

    // For /account: the invite code and what it has earned.
    async summary(uid) {
      const code = await this.code(uid);
      const [counted, waiting, mine, met] = await Promise.all([countedBy(uid), waitingFor(uid), col("referrals").doc(uid).get(), hasMet(uid)]);
      const row = { counted: counted.data().count, waiting: waiting.data().count, invited: mine.exists, met };
      return { code, ...row, multiplier: multiplier(row) };
    },
  };
}
