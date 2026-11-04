// Firebase Admin for the connector's Phase 05 path: notes in the Afterword
// app's Firestore (src/firestoreNotes.js) and a Firebase uid for each reader
// (src/notes.js defaultUidFor). Only used when FIREBASE_SERVICE_ACCOUNT is set
// on Vercel, so firebase-admin is imported here on first use, not at module
// load: a deployment without it never pays for loading the SDK.
//
// FIREBASE_SERVICE_ACCOUNT holds the service-account JSON, as is or base64.
// It is never logged: a credential that can't be read throws a message that
// says which shape was wrong, not what was in it.

let loading = null;

// The service account as an object. Raw JSON starts with "{"; anything else
// is taken as base64 of that JSON.
export function readServiceAccount(value) {
  const raw = String(value ?? "").trim();
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT is not set");
  const json = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  let account;
  try {
    account = JSON.parse(json);
  } catch {
    throw new Error("FIREBASE_SERVICE_ACCOUNT is neither service-account JSON nor base64 of it");
  }
  if (!account?.project_id || !account?.client_email || !account?.private_key) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT lacks project_id, client_email or private_key");
  }
  return account;
}

// { firestore, auth } for the project in FIREBASE_SERVICE_ACCOUNT, set up
// once per instance. A failed setup is not cached, so the next call tries again.
export function getFirebase(env = process.env) {
  loading ??= (async () => {
    const account = readServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
    const [{ cert, getApps, initializeApp }, { getFirestore }, { getAuth }] = await Promise.all([
      import("firebase-admin/app"),
      import("firebase-admin/firestore"),
      import("firebase-admin/auth"),
    ]);
    const app = getApps().find((a) => a.name === "afterword") ?? initializeApp({ credential: cert(account), projectId: account.project_id }, "afterword");
    return { firestore: getFirestore(app), auth: getAuth(app) };
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}
