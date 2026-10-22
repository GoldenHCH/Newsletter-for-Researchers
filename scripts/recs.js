import dotenv from "dotenv";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import OpenAI from "openai";
import papers from "../papers.json" with { type: "json" };
import abstracts from "../abstracts.json" with { type: "json" };
import config from "../config.json" with { type: "json" };
import { embedTexts } from "../src/embed.js";
import { RESPONSE_FORMAT, buildPrompt, checkPicks, paperText, shortlist, toRec } from "../src/recs.js";

// Writes recs.json: three picks per SIGDOC paper, keyed by DOI.
//   npm run recs                 every paper; saves only if all 48 pass the checks
//   npm run recs -- --only <doi> one paper, merged into the existing recs.json
// Needs OPENAI_API_KEY in .env, pool.json (npm run pool), abstracts.json
// (npm run abstracts) and config.recsModel (an OpenAI chat model id).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// .env first, then .env.local (both gitignored); the first one to set a name wins.
dotenv.config({ path: path.join(ROOT, ".env") });
dotenv.config({ path: path.join(ROOT, ".env.local") });
const RECS_PATH = path.join(ROOT, "recs.json");
const POOL_PATH = path.join(ROOT, "pool.json");
const CACHE_DIR = path.join(ROOT, ".cache");
const CACHE_PATH = path.join(CACHE_DIR, "embeddings.json");

const sha = (s) => createHash("sha256").update(s).digest("hex");

async function embedCached(texts, model) {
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

async function ask(client, model, prompt) {
  const res = await client.chat.completions.create({
    model,
    messages: [{ role: "user", content: prompt }],
    response_format: RESPONSE_FORMAT,
    max_completion_tokens: 4000,
  });
  const content = res.choices[0]?.message?.content;
  if (!content) throw new Error("model returned no content");
  return JSON.parse(content).picks;
}

async function recsFor({ client, model, paper, abstract, candidates }) {
  const prompt = buildPrompt({ paper, abstract, candidates });
  let picks = await ask(client, model, prompt);
  let problems = checkPicks({ picks, candidates, abstract });
  if (problems.length) {
    // One retry that names exactly what failed.
    picks = await ask(client, model, `${prompt}\n\nYour previous answer failed these checks. Fix them:\n- ${problems.join("\n- ")}`);
    problems = checkPicks({ picks, candidates, abstract });
  }
  if (problems.length) throw new Error(`${paper.doi} failed checks: ${problems.join("; ")}`);
  return picks.map((p) => toRec(p, candidates[p.candidate]));
}

async function main() {
  const onlyAt = process.argv.indexOf("--only");
  const only = onlyAt > -1 ? process.argv[onlyAt + 1] : null;
  const model = config.recsModel;
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set (add it to .env)");
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  if (!model) {
    const ids = (await client.models.list()).data.map((m) => m.id).sort();
    throw new Error(`config.json has no recsModel. Models on this account:\n${ids.join("\n")}`);
  }

  const pool = JSON.parse(await readFile(POOL_PATH, "utf8"));
  const todo = only ? papers.filter((p) => p.doi === only) : papers;
  if (!todo.length) throw new Error(`no paper with DOI ${only}`);

  const embModel = config.embeddingModel;
  const poolVecs = await embedCached(pool.map(paperText), embModel);
  const paperVecs = await embedCached(todo.map((p) => paperText({ title: p.title, abstract: abstracts[p.doi]?.abstract })), embModel);

  const out = {};
  for (const [i, paper] of todo.entries()) {
    const abstract = abstracts[paper.doi]?.abstract ?? null;
    const candidates = shortlist({ paper, paperVec: paperVecs[i], pool, poolVecs });
    out[paper.doi] = await recsFor({ client, model, paper, abstract, candidates });
    console.log(`[recs] ${i + 1}/${todo.length} ${paper.doi}${abstract ? "" : " (title-only)"}`);
  }

  let merged = out;
  if (only) merged = { ...JSON.parse(await readFile(RECS_PATH, "utf8")), ...out };
  const tmp = `${RECS_PATH}.tmp`;
  await writeFile(tmp, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
  await rename(tmp, RECS_PATH);
  console.log(`[recs] wrote ${Object.keys(merged).length} papers → ${RECS_PATH}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[recs] Fatal:", err.message);
    process.exit(1);
  });
}
