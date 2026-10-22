import "dotenv/config";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { fetchRecentPapers } from "./fetchArxiv.js";
import { rankPapers } from "./rank.js";
import { summarizePapers } from "./summarize.js";
import { renderDigest } from "./render.js";
import { loadSeen, saveSeen } from "./state.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

function log(msg) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[${ts}] ${msg}`);
}

async function readIfExists(path) {
  if (!existsSync(path)) return "";
  return readFile(path, "utf8");
}

async function loadConfig() {
  const raw = await readFile(join(ROOT, "config.json"), "utf8");
  return JSON.parse(raw);
}

async function loadProfile() {
  const interests = await readIfExists(join(ROOT, "profile", "interests.md"));
  const reference = await readIfExists(join(ROOT, "profile", "reference.txt"));

  const placeholderHints = [
    "Replace this with a free-text description",
    "Optional: paste the abstract",
  ];
  const stripPlaceholder = (text) =>
    placeholderHints.some((hint) => text.includes(hint)) ? "" : text.trim();

  return {
    interests: stripPlaceholder(interests),
    reference: stripPlaceholder(reference),
    ...(await loadWork()),
  };
}

// What the researcher is working on and stuck on, from work.db
// (npm run sessions -- --distill, or the MCP server). Optional: the digest
// runs on the written profile alone when there is no work log.
async function loadWork() {
  if (!existsSync(join(ROOT, "work.db")) && !process.env.WORK_DB) return {};
  try {
    const { openWorkDb, recentItems } = await import("./workDb.js");
    const { contextText, focusAngles, focusText } = await import("./work.js");
    const db = openWorkDb();
    const items = recentItems(db, { days: 30 });
    db.close();
    return {
      work: contextText(items),
      focus: focusAngles(items).map((f) => ({ ...f, text: focusText(f) })),
    };
  } catch (err) {
    log(`work log skipped: ${err.message}`);
    return {};
  }
}

async function main() {
  log("loading config + profile");
  const config = await loadConfig();
  const profile = await loadProfile();

  if (!profile.interests && !profile.reference) {
    throw new Error(
      "Profile is empty — edit profile/interests.md (and optionally profile/reference.txt) before running.",
    );
  }

  const statePath = join(ROOT, "state.json");
  const digestsDir = join(ROOT, "digests");

  log(`fetching arXiv (${config.categories.join(", ")}, last ${config.lookbackDays}d)`);
  const fetched = await fetchRecentPapers({
    categories: config.categories,
    lookbackDays: config.lookbackDays,
    maxFetchPerCategory: config.maxFetchPerCategory ?? 200,
    requestDelayMs: config.arxivRequestDelayMs ?? 3500,
    log,
  });
  log(`fetched ${fetched.length} papers in window`);

  log("loading dedup state");
  const seen = await loadSeen(statePath);
  const fresh = fetched.filter((p) => !seen.has(p.id));
  log(`${fresh.length} fresh after dedup (${fetched.length - fresh.length} previously seen)`);

  if (fresh.length === 0) {
    log("nothing new — writing an empty digest and exiting");
    await renderDigest({
      digestMd: "## Themes this week\n\nNo new papers since the last run.\n",
      papers: [],
      digestsDir,
      date: new Date(),
      openOnFinish: config.openOnFinish ?? true,
      log,
    });
    await saveSeen(statePath, seen);
    return;
  }

  log("ranking by semantic similarity");
  const ranked = await rankPapers({
    papers: fresh,
    profile,
    model: config.embeddingModel,
    topN: config.topN,
    focusSlots: config.focusSlots ?? 3,
    log,
  });

  log(`top ${ranked.length}:`);
  ranked.forEach((p, i) => {
    log(`  ${String(i + 1).padStart(2, " ")}. ${p.similarity.toFixed(3)}  ${p.title}${p.focus ? `  (for: ${p.focus})` : ""}`);
  });

  log("summarizing with Claude");
  const digestMd = await summarizePapers({
    papers: ranked,
    profile,
    model: config.digestModel,
  });

  log("rendering digest");
  await renderDigest({
    digestMd,
    papers: ranked,
    digestsDir,
    date: new Date(),
    openOnFinish: config.openOnFinish ?? true,
    log,
  });

  for (const p of ranked) seen.add(p.id);
  await saveSeen(statePath, seen);
  log(`saved state (${seen.size} ids tracked)`);
  log("done.");
}

main().catch((err) => {
  console.error("[fatal]", err?.stack || err?.message || err);
  process.exit(1);
});
