import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { alias as aliasPerson, posthogClient } from "../src/analytics.js";

// One-off: joins each reader's old PostHog person to their current one.
// signed_up events sent before the switch to the Firebase uid (see
// docs/analytics/events.md, "Who") are keyed by the reader's Neon Auth id, so
// without this a reader who signed up then shows up as two PostHog persons.
// For every Neon Auth user with a verified Firebase user of the same email,
// it sends alias(uid ← Neon id), once.
//
//   node scripts/posthog-alias-neon-ids.js                 dry run: print the plan, send nothing
//   node scripts/posthog-alias-neon-ids.js --only <id>     one Neon id (try it on one reader first)
//   node scripts/posthog-alias-neon-ids.js --apply         send the aliases
//
// It never creates or changes a Firebase user (unlike src/identity.js, which
// creates one on sign-in): a Neon user with no Firebase user, or only an
// unverified one, is skipped and counted. It moves no Neon rows. Re-running
// is harmless: PostHog ignores an alias it already has.
// Prints counts and ids only, never emails. Needs DATABASE_URL,
// FIREBASE_SERVICE_ACCOUNT and, for --apply, POSTHOG_PROJECT_TOKEN
// (.env.local).

export function parseArgs(argv) {
  const opts = { apply: false, only: null };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--apply") opts.apply = true;
    else if (argv[i] === "--only") opts.only = argv[++i] ?? null;
    else throw new Error(`unknown option ${argv[i]}`);
  }
  if (argv.includes("--only") && !opts.only) throw new Error("--only needs a Neon user id");
  return opts;
}

// neonUsers: [{ id, email }]. firebaseUser(email): the Firebase user or null.
// Returns { aliases: [{ neonId, uid }], skipped: { no_firebase_user, unverified } }.
export async function planAliases(neonUsers, firebaseUser) {
  const aliases = [];
  const skipped = { no_firebase_user: 0, unverified: 0 };
  for (const { id, email } of neonUsers) {
    const user = email ? await firebaseUser(email) : null;
    if (!user) skipped.no_firebase_user++;
    else if (user.emailVerified !== true) skipped.unverified++;
    else aliases.push({ neonId: String(id), uid: user.uid });
  }
  return { aliases, skipped };
}

export async function runAliases(plan, { apply, alias = aliasPerson, log = console.log }) {
  for (const { neonId, uid } of plan.aliases) {
    if (apply) await alias({ userId: uid, alias: neonId });
    log(`[posthog-alias] ${apply ? "sent" : "would send"} ${uid} ← ${neonId}`);
  }
  log(`[posthog-alias] ${plan.aliases.length} alias(es) ${apply ? "sent" : "planned"}; skipped ${plan.skipped.no_firebase_user} with no Firebase user, ${plan.skipped.unverified} unverified`);
  if (!apply && plan.aliases.length) log("[posthog-alias] dry run: rerun with --apply to send");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const dotenv = (await import("dotenv")).default;
  dotenv.config({ path: path.join(root, ".env") });
  dotenv.config({ path: path.join(root, ".env.local") });
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  if (opts.apply && !posthogClient()) throw new Error("POSTHOG_PROJECT_TOKEN is not set: --apply would send nothing");
  const { neon } = await import("@neondatabase/serverless");
  const { getFirebase } = await import("../src/firebase.js");
  const sql = neon(process.env.DATABASE_URL);
  const { auth } = await getFirebase();
  const neonUsers = opts.only
    ? await sql`select id, email from neon_auth."user" where id::text = ${opts.only}`
    : await sql`select id, email from neon_auth."user" order by "createdAt"`;
  const firebaseUser = async (email) => {
    try {
      return await auth.getUserByEmail(email);
    } catch (err) {
      if (err?.code === "auth/user-not-found") return null;
      throw err;
    }
  };
  await runAliases(await planAliases(neonUsers, firebaseUser), { apply: opts.apply });
  await posthogClient()?.shutdown();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[posthog-alias] Fatal:", err.message);
    process.exit(1);
  });
}
