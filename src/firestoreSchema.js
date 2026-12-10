import { Timestamp } from "firebase-admin/firestore";
import { hash } from "./accounts.js";

// The Firestore side of what Neon holds today (docs/designs/firestore-only.md).
// Every collection here is server-only: written and read with the Admin SDK
// from Vercel, denied to the app in firestore.rules. Fields are camelCase like
// the app's own collections. `expireAt` is the TTL field: Firestore deletes a
// document some time after it (usually within a day), so queries that care
// about expiry still compare times themselves.

export const COLLECTIONS = {
  accounts: "accounts",
  follows: "follows",
  sendLog: "sendLog",
  pageRequests: "pageRequests",
  referrals: "referrals",
  meetings: "meetings",
  mcpCalls: "mcpCalls",
  oauthClients: "oauthClients",
  oauthFamilies: "oauthFamilies",
  oauthCodes: "oauthCodes",
  oauthTokens: "oauthTokens",
  scans: "scans",
  clicks: "clicks",
  emailClicks: "emailClicks",
  stripeCustomers: "stripeCustomers",
  stripeEvents: "stripeEvents",
  perks: "perks",
};

// The collections that carry an expireAt TTL field.
export const TTL_COLLECTIONS = ["sendLog", "mcpCalls", "oauthFamilies", "oauthCodes", "oauthTokens"];

export const HOUR_MS = 3600 * 1000;
export const DAY_MS = 24 * HOUR_MS;

// A Date as a Firestore Timestamp, and back. toDate passes null through, so
// a field that was never set reads as null as it did from Postgres.
export const stamp = (date) => Timestamp.fromDate(date);
export const toDate = (value) => (value && typeof value.toDate === "function" ? value.toDate() : (value ?? null));
export const later = (date, ms) => new Date(date.getTime() + ms);

// A document id for a value that may hold "/" (a DOI, a CIMD client id URL).
export const keyOf = (value) => hash(value);

// A document id we handed out (auto ids, uids). Anything else, a slash above
// all, could reach another collection, so it is treated as no document.
const ID = /^[A-Za-z0-9_-]{1,128}$/;
export const validId = (id) => typeof id === "string" && ID.test(id);

// Firebase Auth users by uid, 100 per call (the getUsers limit). Missing
// uids are left out of the map.
export async function usersByUid(auth, uids) {
  const found = new Map();
  for (let i = 0; i < uids.length; i += 100) {
    const { users } = await auth.getUsers(uids.slice(i, i + 100).map((uid) => ({ uid })));
    for (const user of users) found.set(user.uid, user);
  }
  return found;
}

// One Firebase Auth user, or null when there is none.
export async function userOrNull(auth, uid) {
  try {
    return await auth.getUser(uid);
  } catch (err) {
    if (err?.code === "auth/user-not-found") return null;
    throw err;
  }
}
