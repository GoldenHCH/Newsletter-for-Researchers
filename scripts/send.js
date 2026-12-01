import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import config from "../config.json" with { type: "json" };
import slugsData from "../slugs.json" with { type: "json" };
import papersData from "../papers.json" with { type: "json" };
import abstractsData from "../abstracts.json" with { type: "json" };
import { nextBriefing } from "../src/accounts.js";
import { alias as aliasPerson, emailTokenId, posthogClient, track as trackEvent } from "../src/analytics.js";
import { publicSlugEntries } from "../src/publicAuthors.js";
import { buildProfiles } from "../src/profile.js";
import { getJson } from "../src/openalex.js";
import {
  buildReaderSet,
  checkEmail,
  contentWords,
  followedQueries,
  followedWorks,
  historyQueries,
  linkMap,
  newToken,
  nowQueries,
  planSlots,
  prepareReader,
  renderEmail,
  renderReview,
  seededRandom,
  sendWindow,
  shown,
} from "../src/send.js";

// The weekly send: three checked study ideas per reader and the email that
// carries them, written to files for Golden to read and send by hand.
//   npm run send -- --date 2026-11-02                 every reader in Neon
//   npm run send -- --date 2026-11-02 --only id,id    some readers, merged into that date's files
//   npm run send -- --date 2026-11-02 --redo id:2     regenerate slot 2 of one reader
//   npm run send -- --readers file.json               a trial run on readers from a file
//   npm run send -- ... --dry-run                     print what would be fetched and generated
// Options: --seed <s> draws the history slot's position reproducibly;
// --history <file> reads author profiles from there instead of history.json.
//
// Writes sends/<date>/ (sends/trial/<date>/ with --readers), all gitignored:
//   emails/<readerId>.txt and .html   the email (the .txt starts with To and Subject)
//   links.json     token → the links in that email (deployable: no reader data)
//   readers.json   token → reader, kinds, positions, fallbacks (local only)
//   state.json     everything, for --only and --redo
//   review.md      Golden's review sheet
// and sends/used.json, the papers each reader has been sent, by send date.
// A run on Neon readers also merges links.json into email-links.json, which
// api/email-open.js reads: commit and deploy it before sending.
// For each reader's new email (not --redo, not a trial) it also tells PostHog
// (docs/analytics/events.md): briefing_email_written with the idea count and
// kinds, and an alias from the email's link token (email:<token>) to the
// reader's uid, so api/email-open.js's clicks land on the reader. Golden
// sends the emails by hand, so "written" is as close to "sent" as the code
// gets. Needs POSTHOG_PROJECT_TOKEN in .env.local; without it nothing is sent.
// Needs OPENAI_API_KEY, DATABASE_URL (unless --readers), history.json for
// author readers (npm run history) and, optionally, OPENALEX_API_KEY and
// fulltext.json.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseArgs(argv) {
  const value = (flag) => {
    const at = argv.indexOf(flag);
    return at > -1 ? argv[at + 1] : null;
  };
  const date = value("--date") ?? nextBriefing().iso;
  if (!DATE.test(date) || Number.isNaN(Date.parse(date))) throw new Error(`--date must be YYYY-MM-DD, not ${date}`);
  const redoArg = value("--redo");
  let redo = null;
  if (redoArg) {
    const m = /^(.+):([1-3])$/.exec(redoArg);
    if (!m) throw new Error(`--redo must be <readerId>:<slot 1-3>, not ${redoArg}`);
    redo = { id: m[1], slot: Number(m[2]) };
  }
  return {
    date,
    readersFile: value("--readers"),
    historyFile: value("--history"),
    only: value("--only")?.split(",").filter(Boolean) ?? null,
    redo,
    seed: value("--seed"),
    dryRun: argv.includes("--dry-run"),
  };
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT" && fallback !== undefined) return fallback;
    throw err;
  }
}

async function writeAtomic(file, content) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, content, "utf8");
  await rename(`${file}.tmp`, file);
}

const json = (v) => `${JSON.stringify(v, null, 2)}\n`;

export function sendPaths(root, date, trial) {
  const base = trial ? path.join(root, "sends", "trial") : path.join(root, "sends");
  return {
    dir: path.join(base, date),
    used: path.join(base, "used.json"),
    authorSlugs: path.join(root, "sends", "author-slugs.json"),
    deployLinks: trial ? null : path.join(root, "email-links.json"),
  };
}

// Papers sent to a reader on an earlier date; the date itself doesn't count,
// so rerunning or redoing a send never excludes its own papers.
const usedBefore = (used, id, date) => Object.entries(used[id] ?? {}).filter(([d]) => d < date).flatMap(([, keys]) => keys);

// Every file under sends/<date>/ from the state.
export function renderOutputs(state, { siteUrl } = {}) {
  const entries = Object.values(state.readers);
  const files = {};
  const warnings = {};
  for (const e of entries) {
    if (!shown(e.set).length) continue;
    const email = renderEmail({ set: e.set, token: e.token, date: state.date, unsubscribeToken: e.reader.unsubscribeToken, siteUrl });
    const problems = checkEmail(email);
    if (problems.length) warnings[e.reader.id] = problems;
    files[`emails/${e.reader.id}.txt`] = `To: ${e.reader.email ?? ""}\nSubject: ${email.subject}\nList-Unsubscribe: <${email.unsubscribe}>\n\n${email.text}`;
    files[`emails/${e.reader.id}.html`] = email.html;
  }
  files["links.json"] = json(linkMap(entries.filter((e) => shown(e.set).length)));
  files["readers.json"] = json(
    Object.fromEntries(
      entries.map((e) => [
        e.token,
        {
          readerId: e.reader.id,
          email: e.reader.email,
          slug: e.reader.slug,
          answer: e.reader.answerStatus,
          mix: e.plan.mix,
          historyPosition: e.plan.historyPosition,
          excludedFromComparison: e.set.excluded,
          ideas: shown(e.set).map((s, i) => ({ position: i + 1, slot: s.slot, slotKind: s.kind, kind: s.idea.kind, fallback: Boolean(s.idea.fallback), paper: s.idea.paper.key })),
        },
      ]),
    ),
  );
  const review = renderReview({ date: state.date, window: state.window, entries, generatedAt: state.generatedAt });
  const warned = Object.entries(warnings).map(([id, p]) => `- ${id}: email ${p.join(", ")} (likely a paper title; read before sending)`);
  files["review.md"] = warned.length ? review.replace("\nBefore sending:", `\n**Email warnings**\n${warned.join("\n")}\n\nBefore sending:`) : review;
  return files;
}

async function writeOutputs(paths, state, used) {
  for (const [name, content] of Object.entries(renderOutputs(state))) await writeAtomic(path.join(paths.dir, name), content);
  await writeAtomic(path.join(paths.dir, "state.json"), json(state));
  await writeAtomic(paths.used, json(used));
  if (paths.deployLinks) {
    const deployed = await readJson(paths.deployLinks, {});
    const mine = linkMap(Object.values(state.readers).filter((e) => shown(e.set).length));
    for (const e of Object.values(state.readers)) delete deployed[e.token];
    await writeAtomic(paths.deployLinks, json({ ...deployed, ...mine }));
  }
}

// Readers as the pipeline sees them: ineligible answers already dropped, and
// an author slug kept only when history.json has a profile for it.
function readersFrom(raw, { privacyV2At, authorSlugs, profiles }) {
  return raw.map((r) => {
    const reader = prepareReader(r, { privacyV2At, slugs: [...slugsData, ...publicSlugEntries()], authorSlugs });
    if (reader.slug && !profiles?.[reader.slug]) return { ...reader, slug: null, slugCandidates: [reader.slug], missingProfile: true };
    return reader;
  });
}

function dryRun({ opts, readers, window, profiles, log }) {
  log(`[send] dry run for ${opts.date}: candidates published ${window.from} to ${window.to}`);
  for (const r of readers) {
    const plan = planSlots({ author: Boolean(r.slug), answer: r.answer }, () => 0);
    log(`\n[send] ${r.id}: ${plan.mix}${plan.historyPosition ? " (history slot position drawn at random)" : ""}; answer ${r.answerStatus}`);
    if (r.missingProfile) log(`  author ${r.slugCandidates[0]} has no profile in history.json: treated as a reader of their followed papers`);
    else if (!r.slug && r.slugCandidates.length > 1) log(`  author of a shared paper, slug unknown (${r.slugCandidates.join(", ")}): treated as a reader of their followed papers`);
    const urls = [];
    if (plan.kinds.includes("history")) urls.push(...historyQueries(profiles[r.slug], window));
    if (plan.kinds.includes("followed") || (plan.kinds.includes("now") && !r.slug)) {
      const local = r.follows.slice(0, 3).map((f) => ({ f, p: papersData.find((p) => p.doi === f.doi) }));
      for (const { f, p } of local) if (!p) log(`  would fetch followed paper ${f.doi} from OpenAlex`);
      const works = local.filter(({ p }) => p).map(({ p }) => ({ title: p.title, keywords: abstractsData[p.doi]?.keywords ?? [] }));
      urls.push(...followedQueries(works, window).map((u) => `${u}${plan.kinds.includes("now") ? " (only if a now slot fails)" : ""}`));
    }
    for (const u of urls) log(`  OpenAlex: ${u}`);
    if (plan.kinds.includes("now")) log(`  OpenAlex: ${nowQueries(r.answer, window).length} search built from ${Math.min(contentWords(r.answer).length, 10)} content words of the eligible answer`);
    const kinds = [...new Set(plan.kinds)];
    log(`  OpenAI: embeddings, then up to 3 tries per kind (${kinds.join(", ")})${r.slug ? " plus the done/open notes" : ""}`);
  }
  log(`\n[send] would write ${sendPaths(opts.root ?? ROOT, opts.date, Boolean(opts.readersFile)).dir}`);
}

// deps: { loadReaders, ask, embed, openalex, profiles, fulltext, rng(id), log, now, privacyV2At, track, alias }
export async function runSend(opts, deps) {
  const log = deps.log ?? console.log;
  const root = opts.root ?? ROOT;
  const trial = Boolean(opts.readersFile ?? opts.trial);
  const paths = sendPaths(root, opts.date, trial);
  const window = sendWindow(opts.date);
  const privacyV2At = deps.privacyV2At !== undefined ? deps.privacyV2At : config.privacyV2At;
  const authorSlugs = await readJson(paths.authorSlugs, {});
  const profiles = deps.profiles ?? {};
  let readers = readersFrom(await deps.loadReaders(), { privacyV2At, authorSlugs, profiles });
  const pick = opts.redo ? [opts.redo.id] : opts.only;
  if (pick) {
    const missing = pick.filter((id) => !readers.some((r) => r.id === id));
    if (missing.length) throw new Error(`no such reader(s): ${missing.join(", ")}`);
    readers = readers.filter((r) => pick.includes(r.id));
  }
  if (opts.dryRun) return dryRun({ opts, readers, window, profiles, log });

  const state = await readJson(path.join(paths.dir, "state.json"), { date: opts.date, window, readers: {} });
  const used = await readJson(paths.used, {});
  const sendDeps = {
    ask: deps.ask,
    embed: deps.embed,
    openalex: deps.openalex,
    fulltext: deps.fulltext ?? {},
    profileFor: (slug) => profiles[slug],
    followedWorks: (reader) => followedWorks(reader, { papers: papersData, abstracts: abstractsData, openalex: deps.openalex }),
  };
  const rngFor = (id) => (deps.rng ? deps.rng(id) : opts.seed != null ? seededRandom(`${opts.seed}:${id}:${opts.date}`) : Math.random);

  if (opts.redo && !state.readers[opts.redo.id]) throw new Error(`${opts.redo.id} has no ideas for ${opts.date} yet: run the send first`);
  const build = async (reader, before) => {
    const sent = usedBefore(used, reader.id, opts.date);
    if (opts.redo) {
      const set = await buildReaderSet({ reader, plan: before.plan, window, used: sent, deps: sendDeps, redo: opts.redo.slot, previous: before.set });
      set.notes.unshift(`slot ${opts.redo.slot} redone`);
      return { ...before, reader, set };
    }
    const plan = planSlots({ author: Boolean(reader.slug), answer: reader.answer }, rngFor(reader.id));
    const set = await buildReaderSet({ reader, plan, window, used: sent, deps: sendDeps });
    if (reader.missingProfile) set.notes.unshift(`author ${reader.slugCandidates[0]} has no profile in history.json: sent followed-paper ideas instead`);
    return { reader, plan, token: before?.token ?? newToken(), set };
  };

  const failed = [];
  for (const [i, reader] of readers.entries()) {
    let entry;
    try {
      entry = await build(reader, state.readers[reader.id]);
    } catch (err) {
      // An outside call that keeps failing skips this reader; rerun with --only.
      failed.push(reader.id);
      log(`[send] ${i + 1}/${readers.length} ${reader.id} skipped: ${err.message}`);
      continue;
    }
    state.readers[reader.id] = entry;
    state.generatedAt = (deps.now ?? (() => new Date()))().toISOString();
    used[reader.id] = { ...used[reader.id], [opts.date]: shown(entry.set).map((s) => s.idea.paper.key) };
    // Saved after every reader, so a stopped run keeps its progress.
    await writeOutputs(paths, state, used);
    if (!trial && !opts.redo) await report(entry, deps);
    const kinds = shown(entry.set).map((s) => `${s.idea.kind}${s.idea.fallback ? "*" : ""}`);
    log(`[send] ${i + 1}/${readers.length} ${reader.id}: ${kinds.length} idea(s) [${kinds.join(", ")}]${entry.set.excluded ? ", excluded from comparison" : ""}`);
  }
  log(`[send] wrote ${paths.dir}${paths.deployLinks ? ` and merged links into ${paths.deployLinks}` : ""}`);
  if (failed.length) log(`[send] skipped (rerun with --only ${failed.join(",")}): ${failed.join(", ")}`);
  return { dir: paths.dir, state, failed };
}

// briefing_email_written and the token alias for one reader's new email.
// PostHog's failures are logged by src/analytics.js and never stop the run.
async function report(entry, deps) {
  const ideas = shown(entry.set).map((s) => s.idea);
  const userId = entry.reader.id;
  await (deps.alias ?? aliasPerson)({ userId, alias: emailTokenId(entry.token) });
  await (deps.track ?? trackEvent)({
    distinctId: userId,
    event: "briefing_email_written",
    properties: { idea_count: ideas.length, kinds: ideas.map((i) => i.kind), fallback_count: ideas.filter((i) => i.fallback).length, author: Boolean(entry.reader.slug) },
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const historyPath = opts.historyFile ? path.resolve(opts.historyFile) : path.join(ROOT, "history.json");
  const loadProfiles = async () => {
    if (!existsSync(historyPath)) return null;
    const exclude = await readJson(path.join(ROOT, "history-exclude.json"), {});
    return buildProfiles(await readJson(historyPath), { exclude });
  };
  const loadFile = async () => readJson(path.resolve(opts.readersFile));

  if (opts.dryRun) {
    if (!opts.readersFile) {
      console.log(`[send] dry run for ${opts.date}: would load verified, subscribed readers with follows from Neon (pass --readers file.json to see the plan per reader)`);
      return;
    }
    const profiles = await loadProfiles();
    if (!profiles) console.log(`[send] ${historyPath} not found: author readers are shown as followed-paper readers`);
    return runSend(opts, { loadReaders: loadFile, profiles: profiles ?? {} });
  }

  const dotenv = (await import("dotenv")).default;
  dotenv.config({ path: path.join(ROOT, ".env") });
  dotenv.config({ path: path.join(ROOT, ".env.local") });
  const model = process.env.IDEAS_MODEL ?? config.recsModel;
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set (add it to .env.local)");
  if (!config.privacyV2At) console.warn("[send] config.privacyV2At is null: no working-on answer will be used");
  const profiles = await loadProfiles();
  if (!profiles) console.warn(`[send] ${historyPath} not found: author readers get followed-paper ideas`);
  const OpenAI = (await import("openai")).default;
  const { embedCached } = await import("./ideas.js");
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const ask = async (prompt, format) => {
    const res = await client.chat.completions.create({ model, messages: [{ role: "user", content: prompt }], response_format: format, max_completion_tokens: 6000 });
    const content = res.choices[0]?.message?.content;
    if (!content) throw new Error("model returned no content");
    return JSON.parse(content);
  };
  const loadReaders = opts.readersFile
    ? loadFile
    : async () => {
        const { defaultStore } = await import("../src/accounts.js");
        return defaultStore().sendReaders();
      };
  await runSend(opts, {
    loadReaders,
    ask,
    embed: (texts) => embedCached(texts, config.embeddingModel),
    // One OpenAlex request at a time, with a pause; getJson backs off on 429.
    openalex: async (url) => {
      await sleep(300);
      return getJson(url);
    },
    profiles: profiles ?? {},
    fulltext: await readJson(path.join(ROOT, "fulltext.json"), {}),
  });
  await posthogClient()?.shutdown();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[send] Fatal:", err.message);
    process.exit(1);
  });
}
