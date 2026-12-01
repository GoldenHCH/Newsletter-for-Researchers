// The reader's own Afterword app settings, in the app's Firestore
// `settings/{uid}` document. The app's Notes page writes it (firestore.rules
// lets the owner write only `dailySyncPaused`); the connector only reads it,
// through firebase-admin.
//
// dailySyncPaused: true stops the reader's daily scheduled task in Claude
// from saving. record_work with source "daily_sync" is refused while it is
// set (api/mcp.js); notes the reader asks for in a chat still save. A
// missing document or field means daily sync is on.
//
// Every method takes the user id the access token gives (a Firebase uid, or a
// Neon Auth id from before), turned into the uid by the same resolver the
// notes use (src/notes.js defaultUidFor, which is src/identity.js
// defaultResolver), so settings and notes always land on one uid.

export const SETTINGS_COLLECTION = "settings";
export const DAILY_SYNC_PAUSED_FIELD = "dailySyncPaused";

export function createSettingsStore({ firestore, uidFor }) {
  return {
    async dailySyncPaused(userId) {
      const uid = await uidFor(userId);
      const snap = await firestore.collection(SETTINGS_COLLECTION).doc(uid).get();
      return snap.exists && snap.data()?.[DAILY_SYNC_PAUSED_FIELD] === true;
    },
  };
}

// The store for a deployment, set up on first use so firebase-admin loads
// only when a daily-sync save asks. A failed setup is tried again next call.
export function defaultSettingsStore(env = process.env) {
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error("FIREBASE_SERVICE_ACCOUNT is not set");
  let loading = null;
  const store = () =>
    (loading ??= (async () => {
      const [{ getFirebase }, { defaultUidFor }] = await Promise.all([import("./firebase.js"), import("./notes.js")]);
      const { firestore } = await getFirebase(env);
      return createSettingsStore({ firestore, uidFor: defaultUidFor(env) });
    })().catch((err) => {
      loading = null;
      throw err;
    }));
  return { dailySyncPaused: async (userId) => (await store()).dailySyncPaused(userId) };
}
