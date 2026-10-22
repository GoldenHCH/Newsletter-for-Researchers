import dotenv from "dotenv";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import OpenAI from "openai";
import config from "../config.json" with { type: "json" };
import { embedTexts } from "../src/embed.js";
import { buildProfiles, dropOffTopic } from "../src/profile.js";
import { cosine } from "../src/embed.js";
import {
  DONE_FORMAT,
  IDEAS_FORMAT,
  buildDonePrompt,
  buildIdeasPrompt,
  checkIdeas,
  checkNotes,
  dropCited,
  openText,
  orderIdeas,
  profileVector,
  shortlist,
  toIdea,
  workText,
} from "../src/ideas.js";
import { HISTORY_PATH } from "./history.js";
import { IDEA_POOL_PATH } from "./candidates.js";
import { FULLTEXT_PATH } from "./fulltext.js";

// Writes ideas.json: three study ideas per author, keyed by slug.
//   npm run ideas                    every author in idea-pool.json
//   npm run ideas -- --only a,b,c    some slugs, merged into ideas.json
//   npm run ideas -- --out file.json write there instead of ideas.json (a trial run)
// Each author is saved as soon as it passes, so a stopped run keeps its progress.
// Needs OPENAI_API_KEY in .env or .env.local, history.json (npm run history),
// idea-pool.json (npm run candidates) and config.recsModel (IDEAS_MODEL in
// the environment overrides it). An author whose
// ideas fail the checks twice is left out and listed at the end.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: path.join(ROOT, ".env") });
dotenv.config({ path: path.join(ROOT, ".env.local") });
const outAt = process.argv.indexOf("--out");
const IDEAS_PATH = outAt > -1 ? path.resolve(process.argv[outAt + 1]) : path.join(ROOT, "ideas.json");
const CACHE_DIR = path.join(ROOT, ".cache");
const CACHE_PATH = path.join(CACHE_DIR, "embeddings.json");

const sha = (s) => createHash("sha256").update(s).digest("hex");

export async function embedCached(texts, model) {
  let cache = {};
  try {
    cache = JSON.parse(await readFile(CACHE_PATH, "utf8"));
  } catch {}
  const keys = texts.map((t) => `${model}:${sha(t)}`);
  const missing = [...new Set(keys.filter((k) => !cache[k]))];
  if (missing.length) {
    const byKey = new Map(keys.map((k, i) => [k, texts[i]]));
    const vecs = await embedTexts(missing.map((k) => byKey.get(k)), { model });
    missing.forEach((k, i) => (cache[k] = vecs[i]));
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(CACHE_PATH, JSON.stringify(cache), "utf8");
  }
  return keys.map((k) => cache[k]);
}

async function ask(client, model, prompt, format) {
  const res = await client.chat.completions.create({
    model,
    messages: [{ role: "user", content: prompt }],
    response_format: format,
    max_completion_tokens: 6000,
  });
  const content = res.choices[0]?.message?.content;
  if (!content) throw new Error("model returned no content");
  return JSON.parse(content);
}

// Ask, check, and retry once with the failures named.
async function checked(client, model, prompt, format, key, check) {
  const pick = (json) => (key ? json[key] : json);
  let answer = pick(await ask(client, model, prompt, format));
  let problems = check(answer);
  if (problems.length) {
    answer = pick(await ask(client, model, `${prompt}\n\nYour previous answer failed these checks. Fix them:\n- ${problems.join("\n- ")}`, format));
    problems = check(answer);
  }
  return { answer, problems };
}

// anchorLabel: see buildIdeasPrompt. Exported for scripts/request.js.
export async function ideasFor({ client, model, embModel, slug, profile, pool, fulltext, anchorLabel }) {
  // Set aside works far from the SIGDOC paper, then add full-paper limitations
  // and future work where scripts/fulltext.js found them.
  const allVecs = await embedCached(profile.works.map(workText), embModel);
  const own = profile.works.map((w, i) => (w.doi && profile.sigdocDois.includes(w.doi) ? allVecs[i] : null)).filter(Boolean);
  const sims = allVecs.map((v) => (own.length ? Math.max(...own.map((o) => cosine(o, v))) : 1));
  const { kept, dropped } = dropOffTopic(profile.works, sims, profile.sigdocDois);
  if (dropped.length) console.log(`[ideas] ${slug}: set aside ${dropped.length} far-off work(s): ${dropped.map((w) => w.title).join(" | ")}`);
  const works = kept.map((w) => {
    const text = fulltext[w.doi]?.text ?? fulltext[w.id]?.text;
    return text ? { ...w, futureText: text } : w;
  });
  // Notes whose quote fails are dropped rather than failing the author.
  const notesRun = await checked(client, model, buildDonePrompt({ works }), DONE_FORMAT, null, (notes) => checkNotes({ ...notes, works }));
  const keep = (list) => (notesRun.answer?.[list] ?? []).filter((d, i) => !notesRun.problems.some((p) => p.startsWith(`${list} ${i + 1}:`)));
  const done = keep("done");
  const open = keep("open");

  const workVecs = kept.map((w) => allVecs[profile.works.indexOf(w)]);
  const fresh = dropCited(pool, profile.works);
  if (fresh.length < pool.length) console.log(`[ideas] ${slug}: dropped ${pool.length - fresh.length} candidate(s) the author already cites`);
  const poolVecs = await embedCached(fresh.map(workText), embModel);
  const openVecs = open.length ? await embedCached(open.map(openText), embModel) : [];
  const candidates = shortlist({ profileVec: profileVector(works, workVecs), openVecs, pool: fresh, poolVecs });

  // Down to the SIGDOC paper alone once far-off works are set aside.
  const basis = works.every((w) => w.doi && profile.sigdocDois.includes(w.doi)) ? "sigdoc" : profile.basis;
  const prompt = buildIdeasPrompt({ works, done, open, candidates, basis, anchorLabel });
  const run = await checked(client, model, prompt, IDEAS_FORMAT, "ideas", (ideas) => checkIdeas({ ideas, candidates, works, done, open }));
  if (run.problems.length) throw new Error(`${slug} failed checks: ${run.problems.join("; ")}`);
  return {
    basis,
    model,
    worksUsed: works.length,
    flagged: profile.flagged,
    ideas: orderIdeas(run.answer).map((idea) => toIdea(idea, candidates[idea.candidate], works[idea.work], open, works)),
    done: done.map((d) => ({ kind: d.kind, text: d.text, quote: d.quote, from: works[d.work].title })),
    open: open.map((d) => ({ kind: d.kind, text: d.text, quote: d.quote, from: works[d.work].title })),
  };
}

// Merge this run's authors into the file already there and swap it in whole.
async function save(out) {
  let merged = out;
  try {
    merged = { ...JSON.parse(await readFile(IDEAS_PATH, "utf8")), ...out };
  } catch {}
  const tmp = `${IDEAS_PATH}.tmp`;
  await writeFile(tmp, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
  await rename(tmp, IDEAS_PATH);
  return merged;
}

async function main() {
  const onlyAt = process.argv.indexOf("--only");
  const only = onlyAt > -1 ? new Set(process.argv[onlyAt + 1].split(",")) : null;
  const model = process.env.IDEAS_MODEL ?? config.recsModel;
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set (add it to .env.local)");
  if (!model) throw new Error("config.json has no recsModel");
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

  let exclude = {};
  try {
    exclude = JSON.parse(await readFile(path.join(ROOT, "history-exclude.json"), "utf8"));
  } catch {}
  const profiles = buildProfiles(JSON.parse(await readFile(HISTORY_PATH, "utf8")), { exclude });
  const pools = JSON.parse(await readFile(IDEA_POOL_PATH, "utf8"));
  let fulltext = {};
  try {
    fulltext = JSON.parse(await readFile(FULLTEXT_PATH, "utf8"));
  } catch {}
  const slugs = Object.keys(pools).filter((s) => !only || only.has(s));

  const out = {};
  const failed = [];
  let saved = {};
  for (const [i, slug] of slugs.entries()) {
    try {
      out[slug] = await ideasFor({ client, model, embModel: config.embeddingModel, slug, profile: profiles[slug], pool: pools[slug], fulltext });
      saved = await save(out);
      console.log(`[ideas] ${i + 1}/${slugs.length} ${slug} (${out[slug].basis}, ${out[slug].worksUsed} works)`);
    } catch (err) {
      failed.push(slug);
      console.warn(`[ideas] ${i + 1}/${slugs.length} ${slug} skipped: ${err.message}`);
    }
  }

  console.log(`[ideas] wrote ${Object.keys(saved).length} authors → ${IDEAS_PATH}`);
  if (failed.length) console.log(`[ideas] failed checks (page keeps the reading list or the "on its way" note): ${failed.join(", ")}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[ideas] Fatal:", err.message);
    process.exit(1);
  });
}
