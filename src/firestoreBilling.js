import { PERK_KIND, isLive } from "./billing.js";
import { COLLECTIONS, stamp, toDate, userOrNull, usersByUid, validId } from "./firestoreSchema.js";

// The Firestore version of createBillingStore (src/billing.js). Same methods
// and return shapes, keyed by Firebase uid.
//
// Documents:
//   accounts/{uid}.stripeCustomerId   the reader's Stripe customer (migration 014)
//   accounts/{uid}.subscriptionId, .subscriptionStatus, .subscriptionPlan,
//                 .subscriptionPeriodEnd, .subscriptionCancelAtPeriodEnd
//                                     the subscription (013's columns plus
//                                     014's id and cancel flag)
//   stripeCustomers/{customerId}      userId: makes a customer one reader's,
//                                     as the SQL's unique column does, and
//                                     finds the reader from a customer id
//   stripeEvents/{eventId}            type, receivedAt: the webhook's ledger
//   perks/{uid}_{kind}                userId, kind, months, plan, invoiceId,
//                                     owedAt, sentAt (null until sent). The
//                                     document id is the SQL's unique
//                                     (user_id, kind); invoiceId is checked in
//                                     the same transaction that creates it.
//
// The SQL locks the account row while it writes a subscription; here a
// transaction reads and writes it, which Firestore retries on a conflict.

const ALREADY_EXISTS = 6;
const perkId = (uid, kind) => `${uid}_${kind}`;

const perkRow = (id, p) => ({
  id,
  userId: p.userId,
  kind: p.kind,
  months: p.months,
  plan: p.plan,
  invoiceId: p.invoiceId,
  owedAt: toDate(p.owedAt ?? null),
  sentAt: toDate(p.sentAt ?? null),
});

export function createFirestoreBillingStore({ firestore, auth, now = () => new Date() }) {
  const col = (name) => firestore.collection(COLLECTIONS[name]);
  const accountRef = (uid) => col("accounts").doc(uid);

  return {
    async state(uid) {
      if (!validId(uid)) return null;
      const snap = await accountRef(uid).get();
      if (!snap.exists) return null;
      const a = snap.data();
      return {
        customerId: a.stripeCustomerId ?? null,
        subscriptionId: a.subscriptionId ?? null,
        status: a.subscriptionStatus ?? null,
        plan: a.subscriptionPlan ?? null,
        periodEnd: toDate(a.subscriptionPeriodEnd ?? null),
        cancelAtPeriodEnd: Boolean(a.subscriptionCancelAtPeriodEnd),
      };
    },

    // A customer already on file wins. A customer that is another reader's
    // is refused with an error, as the SQL's unique constraint would.
    async linkCustomer(uid, customerId) {
      if (!validId(uid) || !validId(customerId)) return null;
      const ref = accountRef(uid);
      const owner = col("stripeCustomers").doc(customerId);
      return firestore.runTransaction(async (tx) => {
        const [snap, held] = [await tx.get(ref), await tx.get(owner)];
        if (!snap.exists) return null;
        const existing = snap.data().stripeCustomerId;
        if (existing) return existing;
        if (held.exists && held.data().userId !== uid) throw new Error("Stripe customer is linked to another account");
        tx.update(ref, { stripeCustomerId: customerId });
        tx.set(owner, { userId: uid, createdAt: stamp(now()) });
        return customerId;
      });
    },

    async userForCustomer(customerId) {
      if (!validId(customerId)) return null;
      const snap = await col("stripeCustomers").doc(customerId).get();
      return snap.exists ? (snap.data().userId ?? null) : null;
    },

    // A null plan (a price that isn't ours) keeps the plan on file.
    async writeSubscription(uid, { subscriptionId, status, plan, periodEnd, cancelAtPeriodEnd = false }) {
      if (!validId(uid)) return null;
      const ref = accountRef(uid);
      return firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return null;
        const a = snap.data();
        const prior = {
          subscriptionId: a.subscriptionId ?? null,
          status: a.subscriptionStatus ?? null,
          plan: a.subscriptionPlan ?? null,
          cancelAtPeriodEnd: Boolean(a.subscriptionCancelAtPeriodEnd),
        };
        const written = prior.subscriptionId === null || prior.subscriptionId === subscriptionId || isLive(status) || !isLive(prior.status);
        if (written) {
          tx.update(ref, {
            subscriptionId,
            subscriptionStatus: status,
            subscriptionPlan: plan ?? prior.plan,
            subscriptionPeriodEnd: periodEnd ? stamp(periodEnd) : null,
            subscriptionCancelAtPeriodEnd: Boolean(cancelAtPeriodEnd),
          });
        }
        return { written, prior };
      });
    },

    async recordEvent(id, type) {
      try {
        await col("stripeEvents").doc(id).create({ type, receivedAt: stamp(now()) });
        return true;
      } catch (err) {
        if (err?.code === ALREADY_EXISTS) return false;
        throw err;
      }
    },

    async forgetEvent(id) {
      await col("stripeEvents").doc(id).delete();
    },

    async addPerk({ userId, kind, months, plan, invoiceId }) {
      if (!validId(userId)) return null;
      const ref = col("perks").doc(perkId(userId, kind));
      return firestore.runTransaction(async (tx) => {
        const [mine, sameInvoice] = [await tx.get(ref), await tx.get(col("perks").where("invoiceId", "==", invoiceId).limit(1))];
        if (mine.exists || !sameInvoice.empty) return null;
        const data = { userId, kind, months, plan, invoiceId, owedAt: stamp(now()), sentAt: null };
        tx.create(ref, data);
        return perkRow(ref.id, data);
      });
    },

    async perk(uid, kind = PERK_KIND) {
      if (!validId(uid)) return null;
      const snap = await col("perks").doc(perkId(uid, kind)).get();
      return snap.exists ? perkRow(snap.id, snap.data()) : null;
    },

    async readerEmail(uid) {
      if (!validId(uid)) return null;
      return (await userOrNull(auth, uid))?.email ?? null;
    },

    // Sorted here rather than with orderBy, which would need a composite index.
    async owedPerks() {
      const { docs } = await col("perks").where("sentAt", "==", null).get();
      const rows = docs.map((d) => perkRow(d.id, d.data())).sort((a, b) => a.owedAt - b.owedAt);
      const users = await usersByUid(auth, [...new Set(rows.map((r) => r.userId))]);
      return rows.map((r) => ({ ...r, email: users.get(r.userId)?.email ?? null }));
    },

    async markPerkSent(email, kind = PERK_KIND) {
      let user;
      try {
        user = await auth.getUserByEmail(String(email ?? "").trim().toLowerCase());
      } catch (err) {
        if (err?.code !== "auth/user-not-found") throw err;
        return null;
      }
      const ref = col("perks").doc(perkId(user.uid, kind));
      return firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return { userId: user.uid, perk: null, already: false };
        const p = snap.data();
        if (p.sentAt) return { userId: user.uid, perk: perkRow(snap.id, p), already: true };
        const sentAt = stamp(now());
        tx.update(ref, { sentAt });
        return { userId: user.uid, perk: perkRow(snap.id, { ...p, sentAt }), already: false };
      });
    },
  };
}
