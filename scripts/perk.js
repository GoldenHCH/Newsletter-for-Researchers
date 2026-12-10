import dotenv from "dotenv";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { maskEmail } from "../src/accounts.js";

// The Claude Pro perk, fulfilled by hand (src/billing.js, docs/build/billing.md).
// A reader's first annual subscription earns 3 months, their first quarterly
// one 1 month; the webhook records it and emails BILLING_NOTIFY_EMAIL.
//   npm run perk               lists every perk not yet marked sent
//   npm run perk -- <email>    marks that reader's perk sent, after you've
//                              sent it (a second run changes nothing)
// Needs DATABASE_URL. Marking sends perk_sent to PostHog under the reader's
// uid (POSTHOG_PROJECT_TOKEN).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const day = (date) => (date ? date.toISOString().slice(0, 10) : "unknown date");
const months = (n) => `${n} ${n === 1 ? "month" : "months"}`;

// store: { owedPerks() } (src/billing.js). Prints one line per owed perk,
// with the full address: it is what you send the perk to.
export async function listPerks({ store, log = console.log }) {
  const owed = await store.owedPerks();
  if (!owed.length) {
    log("[perk] no perks owed");
    return owed;
  }
  log(`[perk] ${owed.length} owed:`);
  for (const p of owed) log(`  ${p.email ?? `(no address, uid ${p.userId})`} · ${months(p.months)} of Claude Pro · ${p.plan} · owed since ${day(p.owedAt)}`);
  return owed;
}

// store: { markPerkSent(email) }; send: (event) => Promise, one PostHog event.
export async function markSent(email, { store, send, log = console.log }) {
  const result = await store.markPerkSent(email);
  if (!result) throw new Error(`no Afterword account for ${maskEmail(email)}: check the address they signed up with`);
  if (!result.perk) throw new Error(`${maskEmail(email)} has no Claude Pro perk`);
  if (result.already) {
    log(`[perk] ${maskEmail(email)}'s perk was already marked sent on ${day(result.perk.sentAt)}; nothing changed`);
    return { marked: false };
  }
  await send({ distinctId: result.userId, event: "perk_sent", properties: { months: result.perk.months } });
  log(`[perk] marked sent: ${maskEmail(email)}, ${months(result.perk.months)} of Claude Pro`);
  return { marked: true };
}

async function main() {
  dotenv.config({ path: path.join(ROOT, ".env") });
  dotenv.config({ path: path.join(ROOT, ".env.local") });
  const email = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const { defaultBillingStore } = await import("../src/billing.js");
  const store = defaultBillingStore();
  if (!email) return listPerks({ store });
  if (!email.includes("@")) throw new Error("usage: npm run perk [-- <email>]");
  const { track } = await import("../src/analytics.js");
  await markSent(email, { store, send: track });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[perk] Fatal:", err.message);
    process.exit(1);
  });
}
