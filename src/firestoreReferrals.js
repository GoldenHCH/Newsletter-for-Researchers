import { COLLECTIONS, stamp, userOrNull } from "./firestoreSchema.js";
import { canonicalEmail, emailKey, isCode, multiplier, newCode } from "./referrals.js";

// The Firestore version of createReferralStore (src/referrals.js). Same
// methods and return shapes, keyed by Firebase uid.
//
// Documents:
//   accounts/{uid}.referralCode   the reader's invite code, made on first need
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
      const counted = (await countedBy(uid)).data().count;
      return multiplier({ counted, invited });
    },

    // For /account: the invite code and what it has earned.
    async summary(uid) {
      const code = await this.code(uid);
      const [counted, waiting, mine] = await Promise.all([countedBy(uid), waitingFor(uid), col("referrals").doc(uid).get()]);
      const row = { counted: counted.data().count, waiting: waiting.data().count, invited: mine.exists };
      return { code, ...row, multiplier: multiplier(row) };
    },
  };
}
