import dotenv from "dotenv";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { maskEmail } from "../src/accounts.js";
import { sendWithResend } from "../src/authEmail.js";
import { SITE_URL, pageUrl, readyEmail } from "../src/requestEmail.js";

// Marks a page made on request ready and emails the reader their link
// (docs/designs/open-signup.md, Phase 0).
//   npm run request:ready -- <request id>
// Run it after npm run request -- <id>, your read of the preview, and a deploy
// that carries ideas.json and requests.json. It checks the page is live first,
// sends "Your page is ready" through Resend, then sets the request to ready.
// A second run for a ready request does nothing (--resend sends again).
//   --failed        mark the request failed instead; no email
//   --dry-run       show the email and change nothing
//   --skip-check    don't fetch the live page first
//   --from file.json  read the request from a file instead of the database
//   --site url      check and link this site instead of https://afterword.fyi
// Needs RESEND_API_KEY (and EMAIL_FROM, if not the default sender), and
// DATABASE_URL unless --from is given.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// request: a page_requests row with the reader's email; entry: its requests.json entry.
// store: { setRequestStatus }; send: ({ to, subject, text, html, idempotencyKey }) => Promise.
export async function markReady(request, entry, { store, send, fetchImpl = fetch, siteUrl = SITE_URL, check = true, resend = false, dryRun = false, log = console.log }) {
  const id = request.id;
  if (!entry || entry.pageId !== request.page_id) {
    throw new Error(`requests.json has no page for request ${id}: run npm run request -- ${id} first`);
  }
  if (request.status === "ready" && !resend) {
    log(`[request:ready] request ${id} is already ready (use --resend to email again)`);
    return { sent: false };
  }
  const url = pageUrl(request.page_id, siteUrl);
  const email = readyEmail({ name: entry.name, url });
  if (dryRun) {
    log(`[request:ready] dry run: would email ${maskEmail(request.email)} “${email.subject}” with ${url}`);
    return { sent: false, dryRun: true, email, url };
  }
  if (check) {
    const res = await fetchImpl(url, { redirect: "manual" });
    if (res.status !== 200) {
      throw new Error(`${url} answered ${res.status}: deploy ideas.json and requests.json first (or --skip-check)`);
    }
  }
  // Email first: if the status write then fails, a rerun sends the same email
  // again with the same idempotency key, which Resend drops.
  await send({ to: request.email, ...email, idempotencyKey: `page-ready-${id}` });
  await store.setRequestStatus(id, "ready");
  log(`[request:ready] request ${id} is ready: emailed ${maskEmail(request.email)}`);
  return { sent: true, url };
}

function parseArgs(argv) {
  const flag = (name) => {
    const at = argv.indexOf(name);
    return at > -1 ? argv[at + 1] : undefined;
  };
  const id = argv.find((a, i) => !a.startsWith("--") && !["--from", "--site"].includes(argv[i - 1]));
  return {
    id,
    from: flag("--from"),
    site: flag("--site"),
    failed: argv.includes("--failed"),
    dryRun: argv.includes("--dry-run"),
    skipCheck: argv.includes("--skip-check"),
    resend: argv.includes("--resend"),
  };
}

async function main() {
  dotenv.config({ path: path.join(ROOT, ".env") });
  dotenv.config({ path: path.join(ROOT, ".env.local") });
  const args = parseArgs(process.argv.slice(2));
  if (!args.id) throw new Error("usage: npm run request:ready -- <request id> [--failed] [--dry-run] [--skip-check] [--resend] [--from file.json] [--site url]");
  const { defaultStore } = await import("../src/accounts.js");
  let store;
  let request;
  if (args.from) {
    request = JSON.parse(await readFile(path.resolve(args.from), "utf8"));
    store = { setRequestStatus: async () => true };
  } else {
    store = defaultStore();
    request = await store.requestById(args.id);
  }
  if (!request) throw new Error(`no request ${args.id}`);
  if (args.failed) {
    if (!args.dryRun) await store.setRequestStatus(request.id, "failed");
    console.log(`[request:ready] request ${request.id} ${args.dryRun ? "would be marked" : "marked"} failed; no email sent`);
    return;
  }
  const requests = JSON.parse(await readFile(path.join(ROOT, "requests.json"), "utf8"));
  await markReady(request, requests[String(request.id)], {
    store,
    send: sendWithResend,
    siteUrl: args.site ?? SITE_URL,
    check: !args.skipCheck,
    resend: args.resend,
    dryRun: args.dryRun,
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[request:ready] Fatal:", err.message);
    process.exit(1);
  });
}
