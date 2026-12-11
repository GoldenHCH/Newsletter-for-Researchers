import { COLLECTIONS, validId } from "./firestoreSchema.js";

// Afterword's own team: accounts that are always on Afterword Plus with no
// limits (src/plan.js, reason "team"), for the people who build and test it.
// The mark lives in Firestore, on the reader's server-only account document,
// so it moves with the rest of the account data when Neon is retired
// (docs/designs/firestore-only.md):
//
//   accounts/{uid}.team   true for a team account; missing or anything else
//                         is not one
//
// Nothing in the product writes it. `npm run team -- <email>` sets it and
// `npm run team -- <email> --off` takes it away (scripts/team.js).
// src/firestoreReferrals.js usePlan reads the same document, so once the plan
// is read from Firestore this lookup can go.

export function createTeamStore({ firestore }) {
  const accountRef = (uid) => firestore.collection(COLLECTIONS.accounts).doc(uid);
  return {
    // Whether this uid is a team account. A uid we didn't hand out is not.
    async has(uid) {
      if (!validId(uid)) return false;
      const snap = await accountRef(uid).get();
      return snap.exists && snap.data()?.team === true;
    },

    // Marks the uid as a team account, or unmarks it (on: false). Merges, so
    // the rest of the document is kept, and makes the document if there is
    // none yet.
    async set(uid, on = true) {
      if (!validId(uid)) throw new Error("not a uid");
      await accountRef(uid).set({ team: on === true }, { merge: true });
    },
  };
}

// The store on the production Firestore. Without FIREBASE_SERVICE_ACCOUNT
// (local runs, tests) nobody is on the team, and nothing is logged.
export function defaultTeamStore(env = process.env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) return { has: async () => false };
  let store = null;
  return {
    async has(uid) {
      if (!store) {
        const { getFirebase } = await import("./firebase.js");
        store = createTeamStore(await getFirebase(env));
      }
      return store.has(uid);
    },
  };
}

// Whether the reader is on the team, false when it can't be read: a
// Firestore error never stops a plan from being read, it only means the
// reader gets the plan they'd have without the team mark.
export async function onTeam(team, uid) {
  try {
    return Boolean(await team().has(uid));
  } catch (err) {
    console.error(`[team] ${err.message}`);
    return false;
  }
}

// The reader's plan with the paywall on: their plan row from referrals
// (src/referrals.js usePlan) and the team mark, read at the same time, then
// src/plan.js planFor. When the row can't be read, fallbackPlan, which still
// knows the team mark. Never throws. logAs: what a failed read is logged
// under, as each caller logged it before ("[account] plan", "[mcp] plan").
export async function readPlan({ userId, referrals, team, planFor, fallbackPlan, onCounted, count = false, now, env, logAs = "[plan]" }) {
  const teamRead = onTeam(team, userId);
  try {
    const [row, isTeam] = await Promise.all([referrals().usePlan(userId, onCounted, { count }), teamRead]);
    return planFor({ ...row, team: isTeam }, { now, env });
  } catch (err) {
    console.error(`${logAs}${logAs.endsWith("]") ? "" : ":"} ${err.message}`);
    return fallbackPlan(userId, { env, team: await teamRead });
  }
}
