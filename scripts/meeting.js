import dotenv from "dotenv";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { maskEmail } from "../src/accounts.js";
import { MAX_MULTIPLIER } from "../src/referrals.js";
import { CALL_DAYS, TIER_NAMES, paywallOn } from "../src/plan.js";

// Records that a reader has had their call with us, which raises their
// assistant's limits to the most (src/referrals.js, migration 015): 3x paper
// searches an hour, notes a day, open notes and papers vetted a day. With
// PAYWALL_START set (src/plan.js) it adds 30 days of Afterword Plus instead,
// counted from the call or from the end of their trial, whichever is later.
//   npm run meeting -- <email>
// Run it after the call, with the address they sign in to Afterword with,
// on the site or in the app. A second run for the same reader changes
// nothing and sends nothing.
// Needs DATABASE_URL, and FIREBASE_SERVICE_ACCOUNT when the reader signed in
// through the app (no accounts row) or their account is still keyed by a
// Neon id (it is moved to their uid first). Sends meeting_boost_granted to
// PostHog under the reader's uid (POSTHOG_PROJECT_TOKEN).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// store: { meet(email) } (src/referrals.js); send: (event) => Promise, one PostHog event.
// env: for PAYWALL_START, which changes what the call gives.
export async function recordMeeting(email, { store, send, log = console.log, env = process.env }) {
  const met = await store.meet(email);
  if (!met) throw new Error(`no Afterword account for ${maskEmail(email)}: check the address they sign in with (an app account must have it verified)`);
  if (met.already) {
    log(`[meeting] ${maskEmail(email)} was already recorded; nothing changed`);
    return { granted: false };
  }
  if (paywallOn(env)) {
    await send({ distinctId: met.userId, event: "meeting_boost_granted", properties: { plus_days: CALL_DAYS } });
    log(`[meeting] recorded: ${maskEmail(email)} gets ${CALL_DAYS} days of ${TIER_NAMES.plus}, from today or from the end of their trial, whichever is later`);
    return { granted: true };
  }
  await send({ distinctId: met.userId, event: "meeting_boost_granted", properties: { multiplier: MAX_MULTIPLIER } });
  log(`[meeting] recorded: ${maskEmail(email)} is now at ${MAX_MULTIPLIER}x limits`);
  return { granted: true };
}

async function main() {
  dotenv.config({ path: path.join(ROOT, ".env") });
  dotenv.config({ path: path.join(ROOT, ".env.local") });
  const email = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (!email || !email.includes("@")) throw new Error("usage: npm run meeting -- <email>");
  const { defaultReferralStore } = await import("../src/referrals.js");
  const { track } = await import("../src/analytics.js");
  await recordMeeting(email, { store: defaultReferralStore(), send: track });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[meeting] Fatal:", err.message);
    process.exit(1);
  });
}
