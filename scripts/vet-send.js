import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  BRIEFING_WINDOW_MS,
  FALLTHROUGH,
  SITE_URL,
  cardEmail,
  cardLinks,
  dayOf,
  emailKey,
  latestBriefings,
  parsePending,
  pendingMarker,
  resultLine,
  sendCardEmail,
  totalsLine,
  vettablePapers,
} from "../src/vetEmail.js";
import { cardText, parseArxivId } from "../src/vet.js";

// The card email script (docs/designs/vet-card.md, wave 1 item 5). Golden
// runs it by hand; nothing schedules it.
//
//   node scripts/vet-send.js --weekly [--dry-run] [--ignore-pause]
//       one card to each reader with a briefing built in the last 7 days: the
//       first arXiv paper in it that gets a card (one with no HTML text, a
//       withdrawn one, or one whose quotes don't survive the check falls
//       through to the next). Refuses to run while card emails are paused
//       after a wrong report (vetEmail/_paused), unless --ignore-pause.
//   node scripts/vet-send.js --seed <email|uid> <arXiv id or link> [--dry-run]
//       one card to one person (source "seeded").
//   node scripts/vet-send.js --whatsapp <email|uid> <arXiv id or link> [--dry-run]
//       builds and stores the card (source "whatsapp") and prints its text
//       and link for Golden to paste into WhatsApp. Sends no email.
//
// --dry-run makes no model call, no write and no send: it prints who would
// get which paper.
//
// No double send: a reader gets at most one card email a day. Before sending,
// vetEmail/<uid>.sent[day] is set to "pending:<id>v<n>"; after Resend accepts
// it, to the arXiv id. Every send for that reader and day carries the same
// Idempotency-Key, so a rerun after a failed or interrupted send rebuilds the
// same card email and sends it again, and Resend sends it at most once. A
// reader already marked sent that day is skipped.
//
// Prints one line per recipient (uid, paper, result; never the address) and
// a totals line. Events (vet_card_built, vet_card_emailed) are sent inline and
// flushed before the script exits. Exit code 0, or 1 when any recipient
// failed or the run was refused, 2 for bad arguments.
//
// Vets run one after another, never in parallel, so arXiv sees one request
// at a time. vetPaper retries an arXiv 429 once; a second one skips the reader.

const REQUIRED_ENV = {
  weekly: ["FIREBASE_SERVICE_ACCOUNT", "RESEND_API_KEY", "ANTHROPIC_API_KEY"],
  seed: ["FIREBASE_SERVICE_ACCOUNT", "RESEND_API_KEY", "ANTHROPIC_API_KEY"],
  whatsapp: ["FIREBASE_SERVICE_ACCOUNT", "ANTHROPIC_API_KEY"],
};

const USAGE = `Usage:
  node scripts/vet-send.js --weekly [--dry-run] [--ignore-pause]
  node scripts/vet-send.js --seed <email|uid> <arXiv id or link> [--dry-run]
  node scripts/vet-send.js --whatsapp <email|uid> <arXiv id or link> [--dry-run]`;

// argv (after "node script") → { mode, who, paper, dryRun, ignorePause } or { error }.
export function parseArgs(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const rest = argv.filter((a) => !a.startsWith("--"));
  const modes = ["weekly", "seed", "whatsapp"].filter((m) => flags.has(`--${m}`));
  const known = new Set(["--weekly", "--seed", "--whatsapp", "--dry-run", "--ignore-pause"]);
  const unknown = [...flags].filter((f) => !known.has(f));
  if (unknown.length) return { error: `Unknown option ${unknown.join(", ")}` };
  if (modes.length !== 1) return { error: "Choose one of --weekly, --seed or --whatsapp" };
  const [mode] = modes;
  const base = { mode, dryRun: flags.has("--dry-run"), ignorePause: flags.has("--ignore-pause") };
  if (mode === "weekly") return rest.length ? { error: "--weekly takes no other arguments" } : base;
  if (rest.length !== 2) return { error: `--${mode} takes <email|uid> and an arXiv id or link` };
  return { ...base, who: rest[0], paper: rest[1] };
}

export const missingEnv = (mode, env) => REQUIRED_ENV[mode].filter((name) => !String(env[name] ?? "").trim());

// The run itself. deps:
//   store      src/vetStore.js's store
//   briefings  (since: Date) → briefings built since then
//              ({ userId, builtAt, status, sections })
//   readerFor  (email or uid) → { uid, email } or null
//   emailFor   (uid) → the reader's address or null
//   notesFor   (uid) → the reader's open notes
//   vet        ({ id, version }) → vetPaper's result
//   relevance  (paper, notes) → relevanceLine's result
//   send       ({ to, subject, text, html, idempotencyKey, stopUrl }) → Resend's reply
//   track      (event) → a promise; awaited before the run returns
//   now        () → Date
//   log        (line) → prints it
//   siteUrl    the card links' origin
// → { results: [{ uid, paper, result }], code }
export async function runVetSend(opts, deps) {
  const { store, log, track, now = () => new Date(), siteUrl = SITE_URL } = deps;
  const day = dayOf(now());
  const results = [];
  const events = [];
  const emit = (event) => events.push(Promise.resolve().then(() => track(event)).catch(() => {}));
  const built = (uid, source, shown, reason) =>
    emit({ distinctId: uid, event: "vet_card_built", properties: { source, shown, ...(reason ? { reason } : {}) } });
  const report = (uid, paper, result) => {
    results.push({ uid, paper, result });
    log(resultLine({ uid, paper, result }));
  };

  // The paper for a card: the first candidate that is stored or gets a card
  // now. → { paper } | { dry: candidate, stored } | { result } (skipped or failed).
  async function paperFor(uid, candidates, source) {
    const passed = [];
    for (const c of candidates) {
      const stored = await store.getPaper(c.id, c.version);
      if (stored) return opts.dryRun ? { dry: c, stored: true } : { paper: stored };
      if (opts.dryRun) return { dry: c, stored: false };
      // vetPaper always gives a whole-number version (v1 when arXiv's page
      // doesn't say), so the paper can be stored as it comes. A reason that
      // means the service, not the paper (no_key, model_*, bad_output) stops
      // this reader as "failed: <reason>" (rerun later), like fetch_failed's
      // skip: it never falls through to the next paper.
      const vetted = await deps.vet({ id: c.id, version: c.version });
      if (!vetted.ok) {
        built(uid, source, false, vetted.reason);
        if (FALLTHROUGH.has(vetted.reason)) {
          passed.push(`${c.id} ${vetted.reason}`);
          continue;
        }
        if (vetted.reason === "fetch_failed") return { result: `skipped: arXiv unavailable for ${c.id} (fetch_failed)`, paper: c };
        return { result: `failed: ${vetted.reason}`, paper: c };
      }
      const { checks, ...paper } = vetted.paper;
      return { paper: (await store.savePaper(paper)) ?? paper };
    }
    return { result: `skipped: no arXiv paper got a card (${passed.join(", ")})` };
  }

  async function relevanceFor(uid, paper) {
    try {
      const r = await deps.relevance(paper, await deps.notesFor(uid));
      return r.ok ? r.line : null;
    } catch {
      return null;
    }
  }

  // Marks, sends and marks again. → the result text.
  async function sendCard({ uid, email, paper, card, source }) {
    const { cardUrl, stopUrl } = cardLinks(card.token, siteUrl);
    const message = cardEmail({ paper, relevance: card.relevance, cardUrl, stopUrl });
    await store.markEmailed(uid, day, pendingMarker(paper));
    try {
      await deps.send({ to: email, ...message, idempotencyKey: emailKey(uid, day), stopUrl });
    } catch (err) {
      return `failed: send: ${String(err?.message ?? err).slice(0, 160)} (rerun to retry)`;
    }
    await store.markEmailed(uid, day, paper.arxivId);
    emit({ distinctId: uid, event: "vet_card_emailed", properties: { source } });
    return "sent";
  }

  // Before any new card: opted out, already sent today, or a send to finish.
  // → { result } to stop at, { retry } to resend, or {} to go on.
  async function gate(uid) {
    if (await store.isOptedOut(uid)) return { result: "skipped: opted out" };
    const today = await store.emailedOn(uid, day);
    if (!today) return {};
    const pending = parsePending(today);
    if (!pending) return { result: "skipped: already emailed today", paper: { arxivId: today } };
    return { retry: pending };
  }

  // Sends again a card whose send was interrupted, exactly as it was built.
  async function retry(uid, email, { arxivId, version }, source) {
    const paper = await store.getPaper(arxivId, version);
    const card = await store.getCard(uid, arxivId, version);
    if (!paper || !card) return { result: "failed: today's pending card is missing; nothing sent", paper: { arxivId, version } };
    if (opts.dryRun) return { result: "dry run: would retry today's pending send", paper };
    return { result: await sendCard({ uid, email, paper, card, source: card.source ?? source }), paper };
  }

  // One reader, one email. candidates: [{ id, version }] in the order to try.
  async function emailReader(uid, candidates, source) {
    const g = await gate(uid);
    if (g.result) return { result: g.result, paper: g.paper ?? null };
    const email = await deps.emailFor(uid);
    if (!email) return { result: "skipped: no email address", paper: null };
    if (g.retry) return retry(uid, email, g.retry, source);
    if (!candidates.length) return { result: "skipped: no arXiv paper", paper: null };

    const found = await paperFor(uid, candidates, source);
    if (found.dry) return { result: `dry run: would ${found.stored ? "send the stored card" : "vet, then send"}`, paper: found.dry };
    if (found.result) return found;
    const { paper } = found;
    const relevance = await relevanceFor(uid, paper);
    const card = await store.saveCard({ uid, arxivId: paper.arxivId, version: paper.version, relevance, source, origin: "direct" });
    built(uid, source, true);
    return { result: await sendCard({ uid, email, paper, card, source }), paper };
  }

  async function each(uid, fn) {
    try {
      const { result, paper } = await fn();
      report(uid, paper, result);
    } catch (err) {
      report(uid, null, `failed: ${String(err?.message ?? err).slice(0, 160)}`);
    }
  }

  let refused = false;
  if (opts.mode === "weekly") {
    const paused = await store.emailsPaused();
    if (paused && !opts.ignorePause) {
      log(`Card emails are paused since ${paused.pausedAt}: ${paused.reason}`);
      log("Look at the wrong report, then delete vetEmail/_paused, or rerun with --ignore-pause.");
      refused = true;
    } else {
      if (paused) log(`Card emails are paused (${paused.reason}); sending anyway (--ignore-pause).`);
      const since = new Date(now().getTime() - BRIEFING_WINDOW_MS);
      for (const briefing of latestBriefings(await deps.briefings(since), now())) {
        await each(briefing.userId, () => emailReader(briefing.userId, vettablePapers(briefing), "weekly_email"));
      }
    }
  } else {
    const parsed = parseArxivId(opts.paper);
    if (!parsed) {
      log(`Not an arXiv id or link: ${opts.paper}`);
      return { results, code: 2 };
    }
    const reader = await deps.readerFor(opts.who);
    if (!reader) {
      log(`No reader found for ${opts.who.includes("@") ? "that email address" : opts.who}`);
      return { results, code: 1 };
    }
    if (opts.mode === "seed") {
      await each(reader.uid, () => emailReader(reader.uid, [parsed], "seeded"));
    } else {
      await each(reader.uid, async () => {
        const found = await paperFor(reader.uid, [parsed], "whatsapp");
        if (found.dry) return { result: `dry run: would ${found.stored ? "store the card from the stored paper" : "vet, then store the card"}`, paper: found.dry };
        if (found.result) return found;
        const { paper } = found;
        const relevance = await relevanceFor(reader.uid, paper);
        const card = await store.saveCard({ uid: reader.uid, arxivId: paper.arxivId, version: paper.version, relevance, source: "whatsapp", origin: "direct" });
        built(reader.uid, "whatsapp", true);
        const { cardUrl } = cardLinks(card.token, siteUrl);
        log(`\n${cardText(paper, { relevance: card.relevance, url: cardUrl })}\n`);
        log(`Card link: ${cardUrl}\n`);
        return { result: "built", paper };
      });
    }
  }

  if (results.length || !refused) log(totalsLine(results));
  await Promise.all(events);
  const failed = results.some((r) => r.result.startsWith("failed"));
  return { results, code: refused || failed ? 1 : 0 };
}

// ---------------------------------------------------------------------------
// The real dependencies: Firestore, Firebase Auth, Resend, Anthropic, PostHog.

async function liveDeps(env) {
  const [{ getFirebase }, { defaultVetStore }, { relevanceLine, vetPaper }, { track }, { NOTES_COLLECTION }] = await Promise.all([
    import("../src/firebase.js"),
    import("../src/vetStore.js"),
    import("../src/vet.js"),
    import("../src/analytics.js"),
    import("../src/contract.js"),
  ]);
  const { firestore, auth } = await getFirebase(env);
  const notFound = (err) => err?.code === "auth/user-not-found";

  // The address the live briefing mails (functions/src/brief/email.service.ts):
  // Firebase Auth's, else the users/<uid> profile's.
  async function emailFor(uid) {
    try {
      const user = await auth.getUser(uid);
      if (user.email) return user.email;
    } catch (err) {
      if (!notFound(err)) throw err;
    }
    const profile = await firestore.collection("users").doc(uid).get();
    return (profile.exists && profile.data().email) || null;
  }

  return {
    store: defaultVetStore(env),
    async briefings(since) {
      const { docs } = await firestore.collection("briefings").where("builtAt", ">=", since).get();
      return docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    async readerFor(who) {
      if (who.includes("@")) {
        try {
          const user = await auth.getUserByEmail(who);
          return { uid: user.uid, email: user.email };
        } catch (err) {
          if (notFound(err)) return null;
          throw err;
        }
      }
      const email = await emailFor(who).catch(() => null);
      if (email) return { uid: who, email };
      const profile = await firestore.collection("users").doc(who).get();
      return profile.exists ? { uid: who, email: null } : null;
    },
    emailFor,
    async notesFor(uid) {
      const { docs } = await firestore
        .collection(NOTES_COLLECTION)
        .where("userId", "==", uid)
        .where("status", "==", "open")
        .orderBy("createdAt", "desc")
        .get();
      return docs.map((d) => {
        const n = d.data();
        return { kind: n.kind, summary: n.summary, detail: n.detail ?? null, angle: n.angle ?? null, keywords: n.keywords ?? [] };
      });
    },
    vet: (paper) => vetPaper(paper, { env }),
    relevance: (paper, notes) => relevanceLine(paper, notes, { env }),
    send: (message) => sendCardEmail(message, { env }),
    track: (event) => track(event),
    now: () => new Date(),
    log: (line) => console.log(line),
    siteUrl: env.SITE_URL || SITE_URL,
  };
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.error) {
    console.error(`${opts.error}\n\n${USAGE}`);
    return 2;
  }
  const { default: dotenv } = await import("dotenv");
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  // .env first, then .env.local (both gitignored); the first one to set a name wins.
  dotenv.config({ path: path.join(root, ".env"), quiet: true });
  dotenv.config({ path: path.join(root, ".env.local"), quiet: true });

  const missing = missingEnv(opts.mode, process.env);
  if (missing.length) {
    console.error(`Missing ${missing.join(", ")}. Set ${missing.length === 1 ? "it" : "them"} in .env.local or the environment.`);
    return 1;
  }

  const { code } = await runVetSend(opts, await liveDeps(process.env));
  const { posthogClient } = await import("../src/analytics.js");
  await posthogClient()?.shutdown();
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(`vet-send: ${err?.message ?? err}`);
      process.exit(1);
    },
  );
}
