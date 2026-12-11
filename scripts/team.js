import dotenv from "dotenv";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { maskEmail } from "../src/accounts.js";
import { TIER_NAMES } from "../src/plan.js";

// Puts a reader on Afterword's own team, or takes them off it. A team
// account is always on Afterword Plus with no limits while the paywall is on
// (src/plan.js, src/team.js). The mark is accounts/{uid}.team in Firestore.
//   npm run team -- <email>          adds them
//   npm run team -- <email> --off    takes them off
// Use the address they sign in to Afterword with. Running it again changes
// nothing and sends nothing. Needs FIREBASE_SERVICE_ACCOUNT. Sends
// team_access_granted or team_access_removed to PostHog under the reader's
// uid (POSTHOG_PROJECT_TOKEN).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// uidByEmail: (email) => uid or null (src/referrals.js createUidByEmail);
// team: { has, set } (src/team.js); send: (event) => Promise, one PostHog event.
export async function setTeam(email, on, { uidByEmail, team, send, log = console.log }) {
  const uid = await uidByEmail(String(email ?? "").trim().toLowerCase());
  if (!uid) throw new Error(`no Afterword account for ${maskEmail(email)}: check the address they sign in with (it must be verified)`);
  if ((await team.has(uid)) === on) {
    log(`[team] ${maskEmail(email)} is already ${on ? "on" : "off"} the team; nothing changed`);
    return { changed: false, userId: uid };
  }
  await team.set(uid, on);
  await send({ distinctId: uid, event: on ? "team_access_granted" : "team_access_removed", properties: {} });
  log(on ? `[team] ${maskEmail(email)} is on the team: ${TIER_NAMES.plus} with no limits` : `[team] ${maskEmail(email)} is off the team`);
  return { changed: true, userId: uid };
}

async function main() {
  dotenv.config({ path: path.join(ROOT, ".env") });
  dotenv.config({ path: path.join(ROOT, ".env.local") });
  const args = process.argv.slice(2);
  const email = args.find((a) => !a.startsWith("--"));
  if (!email || !email.includes("@")) throw new Error("usage: npm run team -- <email> [--off]");
  const { getFirebase } = await import("../src/firebase.js");
  const { createUidByEmail } = await import("../src/referrals.js");
  const { createTeamStore } = await import("../src/team.js");
  const { track } = await import("../src/analytics.js");
  const firebase = await getFirebase();
  await setTeam(email, !args.includes("--off"), { uidByEmail: createUidByEmail(firebase.auth), team: createTeamStore(firebase), send: track });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error(`[team] ${err.message}`);
    process.exit(1);
  });
}
