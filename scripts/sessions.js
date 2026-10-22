import dotenv from "dotenv";
import { createReadStream } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import OpenAI from "openai";
import config from "../config.json" with { type: "json" };
import { DISTILL_FORMAT, buildDistillPrompt, checkItems, condense, fromChatGptExport, fromClaudeLines, fromCodexLines, projectName } from "../src/work.js";
import { WORK_DB_PATH, fingerprintOf, openWorkDb, replaceDistilled, sessionsToDistill, stats, upsertSession } from "../src/workDb.js";

// Reads the researcher's AI sessions into work.db, then (with --distill) asks
// the model what each one says they are working on and stuck on.
//   npm run sessions                                  read new and changed sessions (nothing leaves this machine)
//   npm run sessions -- --distill [--limit 20]        also distill changed sessions (sends redacted transcripts to OpenAI)
//   npm run sessions -- --chatgpt-export <file|dir>   read conversations.json from a ChatGPT data export
//   npm run sessions -- --stats                       counts only
// Sources: Claude Code (~/.claude/projects), Claude Cowork and the desktop Code
// tab (~/Library/Application Support/Claude), Codex (~/.codex). The ChatGPT
// desktop app encrypts its conversations, so ChatGPT comes from an export or
// from the MCP server's record_work tool. config.sessions sets the window
// (sinceDays) and the projects to skip (excludeProjects, matched against the
// folder path). Needs OPENAI_API_KEY and config.workModel (or recsModel) to distill.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: path.join(ROOT, ".env") });
dotenv.config({ path: path.join(ROOT, ".env.local") });
const HOME = homedir();
const CLAUDE_PROJECTS = path.join(HOME, ".claude", "projects");
const CLAUDE_APP = path.join(HOME, "Library", "Application Support", "Claude");
const CODEX = path.join(HOME, ".codex");
const SETTINGS = { sinceDays: 60, excludeProjects: [], minUserTurns: 1, ...config.sessions };
const CONCURRENCY = 4;

const arg = (name) => {
  const at = process.argv.indexOf(name);
  return at > -1 ? process.argv[at + 1] : null;
};

async function list(dir) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function* walk(dir, match, depth = 6) {
  for (const e of await list(dir)) {
    const full = path.join(dir, e.name);
    if (e.isDirectory() && depth > 0) yield* walk(full, match, depth - 1);
    else if (e.isFile() && match(full)) yield full;
  }
}

async function readLines(file) {
  const lines = [];
  for await (const line of createInterface({ input: createReadStream(file, "utf8"), crlfDelay: Infinity })) lines.push(line);
  return lines;
}

const readJson = async (file) => {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
};

// Titles and folders the desktop app keeps beside its transcripts, by CLI session id.
async function desktopMeta() {
  const meta = new Map();
  for (const root of ["claude-code-sessions", "local-agent-mode-sessions"]) {
    for await (const file of walk(path.join(CLAUDE_APP, root), (f) => /\/local_[^/]+\.json$/.test(f), 3)) {
      const m = await readJson(file);
      if (m?.cliSessionId) meta.set(m.cliSessionId, { title: m.title ?? null, folder: m.userSelectedFolders?.[0] ?? m.originCwd ?? m.cwd ?? null });
    }
  }
  return meta;
}

async function codexTitles() {
  const titles = new Map();
  try {
    for (const line of await readLines(path.join(CODEX, "session_index.jsonl"))) {
      try {
        const e = JSON.parse(line);
        titles.set(e.id, e.thread_name);
      } catch {}
    }
  } catch {}
  return titles;
}

async function* transcriptFiles() {
  for (const e of await list(CLAUDE_PROJECTS)) {
    if (!e.isDirectory()) continue;
    for (const f of await list(path.join(CLAUDE_PROJECTS, e.name))) if (f.isFile() && f.name.endsWith(".jsonl")) yield { source: "claude-code", file: path.join(CLAUDE_PROJECTS, e.name, f.name) };
  }
  for await (const file of walk(path.join(CLAUDE_APP, "local-agent-mode-sessions"), (f) => /\/\.claude\/projects\/[^/]+\/[^/]+\.jsonl$/.test(f), 7)) yield { source: "cowork", file };
  for (const dir of ["sessions", "archived_sessions"]) {
    for await (const file of walk(path.join(CODEX, dir), (f) => f.endsWith(".jsonl"), 4)) yield { source: "codex", file };
  }
}

const excluded = (folder) => SETTINGS.excludeProjects.some((p) => folder && folder.includes(p));

function save(db, { source, file, parsed, folder, title, fingerprint }) {
  const userTurns = parsed.messages.filter((m) => m.role === "user").length;
  if (!parsed.id || userTurns < SETTINGS.minUserTurns || excluded(folder)) return false;
  upsertSession(db, {
    id: `${source}:${parsed.id}`,
    source,
    path: file,
    project: projectName(folder),
    title: title ?? parsed.title ?? null,
    startedAt: parsed.startedAt,
    updatedAt: parsed.updatedAt,
    userTurns,
    transcript: condense(parsed.messages),
    fingerprint,
  });
  return true;
}

async function ingestLocal(db) {
  const since = Date.now() - SETTINGS.sinceDays * 24 * 3600 * 1000;
  const [meta, titles] = await Promise.all([desktopMeta(), codexTitles()]);
  const counts = { seen: 0, read: 0, saved: 0 };
  for await (const { source, file } of transcriptFiles()) {
    const st = await stat(file);
    if (st.mtimeMs < since) continue;
    counts.seen += 1;
    const fingerprint = `${st.size}:${Math.round(st.mtimeMs)}`;
    if (fingerprintOf(db, file) === fingerprint) continue;
    counts.read += 1;
    const lines = await readLines(file);
    const parsed = source === "codex" ? fromCodexLines(lines) : fromClaudeLines(lines);
    const m = meta.get(parsed.id) ?? {};
    // Cowork runs in a sandbox folder; the folder the person picked is the project.
    const folder = source === "cowork" ? m.folder : (parsed.cwd ?? m.folder);
    const title = source === "codex" ? titles.get(parsed.id) : m.title;
    if (save(db, { source, file, parsed, folder, title, fingerprint })) counts.saved += 1;
  }
  console.log(`[sessions] ${counts.seen} transcripts in the last ${SETTINGS.sinceDays} days, ${counts.read} new or changed, ${counts.saved} saved`);
}

async function ingestChatGpt(db, where) {
  const file = (await stat(where)).isDirectory() ? path.join(where, "conversations.json") : where;
  const since = new Date(Date.now() - SETTINGS.sinceDays * 24 * 3600 * 1000).toISOString();
  let saved = 0;
  for (const parsed of fromChatGptExport(JSON.parse(await readFile(file, "utf8")))) {
    if ((parsed.updatedAt ?? "") < since) continue;
    if (save(db, { source: "chatgpt", file: null, parsed, folder: null, title: parsed.title, fingerprint: parsed.fingerprint })) saved += 1;
  }
  console.log(`[sessions] ${saved} ChatGPT conversations from ${file}`);
}

async function ask(client, model, prompt) {
  const res = await client.chat.completions.create({
    model,
    messages: [{ role: "user", content: prompt }],
    response_format: DISTILL_FORMAT,
    max_completion_tokens: 4000,
  });
  const content = res.choices[0]?.message?.content;
  if (!content) throw new Error("model returned no content");
  return JSON.parse(content).items;
}

async function distillOne(client, model, session) {
  const prompt = buildDistillPrompt({ title: session.title, project: session.project, transcript: session.transcript });
  let items = await ask(client, model, prompt);
  let problems = checkItems({ items, transcript: session.transcript });
  if (problems.length) {
    // One retry that names exactly what failed.
    items = await ask(client, model, `${prompt}\n\nYour previous answer failed these checks. Fix them:\n- ${problems.join("\n- ")}`);
    problems = checkItems({ items, transcript: session.transcript });
  }
  if (problems.length) throw new Error(problems.join("; "));
  return items;
}

async function distill(db) {
  const model = config.workModel ?? config.recsModel;
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set (add it to .env)");
  if (!model) throw new Error("config.json has no workModel or recsModel");
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const limit = Number(arg("--limit") ?? -1);
  const since = new Date(Date.now() - SETTINGS.sinceDays * 24 * 3600 * 1000).toISOString();
  const todo = sessionsToDistill(db, { since, limit });
  let done = 0;
  let failed = 0;
  const queue = [...todo];
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        try {
          const items = await distillOne(client, model, s);
          replaceDistilled(db, s, items);
          done += 1;
          console.log(`[sessions] ${done + failed}/${todo.length} ${s.source} ${s.title ?? s.id}: ${items.length} items`);
        } catch (err) {
          failed += 1;
          console.warn(`[sessions] ${done + failed}/${todo.length} ${s.id} skipped: ${err.message}`);
        }
      }
    }),
  );
  console.log(`[sessions] distilled ${done} sessions with ${model}${failed ? `, ${failed} failed (they retry next run)` : ""}`);
}

async function main() {
  const db = openWorkDb();
  if (!process.argv.includes("--stats")) {
    const exportPath = arg("--chatgpt-export");
    if (exportPath) await ingestChatGpt(db, exportPath);
    else await ingestLocal(db);
    if (process.argv.includes("--distill")) await distill(db);
  }
  console.log(`[sessions] ${WORK_DB_PATH}`, JSON.stringify(stats(db)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[sessions] Fatal:", err.message);
    process.exit(1);
  });
}
