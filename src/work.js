// What the researcher is working on and where they are stuck, read from their
// own AI sessions (Claude Code, Claude Cowork, Codex, a ChatGPT export) and
// from notes Claude or ChatGPT saves through the MCP server (mcp/server.js).
// The personal digest uses it to rank papers against the problems in front of
// them right now, not only the interests they once wrote down. Pure functions;
// scripts/sessions.js and mcp/server.js do the I/O, src/workDb.js the storage.

import { NOTE_KINDS } from "./contract.js";

export const MESSAGE_CHARS = { user: 1500, assistant: 300 };
export const TRANSCRIPT_CHARS = 12000; // what one session sends to the model
export const MAX_ITEMS = 6; // per session
export const CAPS = { summary: 25, detail: 60, angle: 30 }; // words
export const KINDS = NOTE_KINDS; // the connector contract (src/contract.js)
export const HALF_LIFE_DAYS = 7; // a week-old item counts half as much
export const FOCUS = 5; // research angles the digest ranks against

const DAY_MS = 24 * 3600 * 1000;
const words = (s) => String(s ?? "").trim().split(/\s+/).filter(Boolean).length;
// Quote checks ignore case, punctuation and spacing differences only.
const squash = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);
const iso = (t) => (t == null || t === "" ? null : new Date(typeof t === "number" && t < 1e12 ? t * 1000 : Number(t) || t).toISOString());

// Secrets and contact details never reach the database or the model.
const SECRETS = [
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{20,}/g,
  /\bxox[abpr]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, // JWTs
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s'"]+/g,
  /\b[A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)\s*[=:]\s*\S+/g,
  // The same in any case, for names that are only ever credentials.
  /\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?token|access[_-]?token|refresh[_-]?token)\s*[=:]\s*\S+/gi,
  /\bbearer\s+[A-Za-z0-9\-._~+/]{20,}=*/gi,
];
export function redact(text) {
  let out = String(text ?? "");
  for (const re of SECRETS) out = out.replace(re, "[secret]");
  return out.replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, "[email]");
}

// What the person typed, without the wrappers the apps add around it.
export function cleanUserText(text) {
  let s = String(text ?? "");
  const command = s.match(/<command-name>([^<]*)<\/command-name>/);
  if (command) return `${command[1].trim()} ${s.match(/<command-args>([^]*?)<\/command-args>/)?.[1]?.trim() ?? ""}`.trim();
  s = s.replace(/<(system-reminder|environment_context|user_instructions|INSTRUCTIONS|local-command-stdout|local-command-stderr|task-notification)>[^]*?<\/\1>/g, "");
  s = s.replace(/<pasted_content[^>]*>([^]*?)<\/pasted_content[^>]*>/g, (_, body) => `[pasted] ${clip(body.trim(), 400)}`);
  s = s.trim();
  if (!s || /^(Caveat:|\[Request interrupted|# AGENTS\.md instructions|<)/.test(s)) return "";
  return s;
}

const blockText = (content, types) =>
  typeof content === "string"
    ? content
    : (content ?? [])
        .filter((b) => types.includes(b?.type))
        .map((b) => b.text ?? "")
        .join("\n");

// One Claude Code transcript (also what Cowork and the desktop Code tab write).
export function fromClaudeLines(lines) {
  const session = { id: null, title: null, cwd: null, startedAt: null, updatedAt: null, messages: [] };
  for (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    session.id ??= e.sessionId ?? null;
    if (e.type === "custom-title") session.title = e.customTitle;
    if (e.type === "ai-title" && !session.title) session.title = e.aiTitle;
    if (e.isSidechain || e.isMeta || !["user", "assistant"].includes(e.type)) continue;
    session.cwd ??= e.cwd ?? null;
    const at = iso(e.timestamp);
    if (at) {
      session.startedAt ??= at;
      session.updatedAt = at;
    }
    const text = e.type === "user" ? cleanUserText(blockText(e.message?.content, ["text"])) : blockText(e.message?.content, ["text"]).trim();
    if (text) session.messages.push({ role: e.type, text, at });
  }
  return session;
}

// One Codex rollout (CLI or desktop app).
export function fromCodexLines(lines) {
  const session = { id: null, title: null, cwd: null, startedAt: null, updatedAt: null, messages: [] };
  for (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    const p = e.payload ?? {};
    if (e.type === "session_meta") {
      session.id ??= p.id ?? p.session_id ?? null;
      session.cwd ??= p.cwd ?? null;
      session.startedAt ??= iso(p.timestamp ?? e.timestamp);
    }
    if (e.type !== "response_item" || p.type !== "message" || !["user", "assistant"].includes(p.role)) continue;
    const at = iso(e.timestamp);
    if (at) session.updatedAt = at;
    const raw = blockText(p.content, ["input_text", "output_text", "text"]);
    const text = p.role === "user" ? cleanUserText(raw) : raw.trim();
    if (text) session.messages.push({ role: p.role, text, at });
  }
  return session;
}

// conversations.json from ChatGPT's "Export data" (Settings → Data controls).
// The desktop app encrypts its local copy, so the export is the way in.
export function fromChatGptExport(conversations) {
  return (conversations ?? []).map((c) => {
    const nodes = Object.values(c.mapping ?? {})
      .map((n) => n.message)
      .filter((m) => m && ["user", "assistant"].includes(m.author?.role) && m.content?.content_type === "text")
      .sort((a, b) => (a.create_time ?? 0) - (b.create_time ?? 0));
    return {
      id: c.conversation_id ?? c.id,
      title: c.title ?? null,
      cwd: null,
      startedAt: iso(c.create_time),
      updatedAt: iso(c.update_time),
      fingerprint: String(c.update_time ?? ""),
      messages: nodes
        .map((m) => ({ role: m.author.role, text: (m.author.role === "user" ? cleanUserText : (s) => s.trim())((m.content.parts ?? []).filter((x) => typeof x === "string").join("\n")), at: iso(m.create_time) }))
        .filter((m) => m.text),
    };
  });
}

// The session as plain text the model can read: every user message (they say
// what they want and what broke), short assistant replies for context. Long
// sessions keep their opening and as much of the end as fits.
export function condense(messages, budget = TRANSCRIPT_CHARS) {
  const lines = messages.map((m) => `[${m.role}] ${redact(clip(m.text.replace(/\s+/g, " ").trim(), MESSAGE_CHARS[m.role] ?? 300))}`);
  const total = lines.reduce((n, l) => n + l.length + 1, 0);
  if (total <= budget) return lines.join("\n");
  const head = lines.slice(0, 3);
  const tail = [];
  let used = head.reduce((n, l) => n + l.length + 1, 0) + 40;
  for (let i = lines.length - 1; i >= head.length && used + lines[i].length + 1 <= budget; i -= 1) {
    tail.unshift(lines[i]);
    used += lines[i].length + 1;
  }
  return [...head, `… (${lines.length - head.length - tail.length} messages skipped) …`, ...tail].join("\n");
}

export function buildDistillPrompt({ title, project, transcript }) {
  return [
    "Below is one of a researcher's sessions with an AI assistant. Only the [user] lines are the researcher's own words.",
    "",
    `List up to ${MAX_ITEMS} items that say what they are working on and where they are stuck. Kinds:`,
    `- working_on: a project or task they are actively pushing forward.`,
    `- stuck: a problem they could not solve, kept returning to, or had to correct the assistant on more than once.`,
    `- question: an open question they asked that the session did not settle.`,
    "",
    "For each item write, in plain, specific language:",
    `- summary: under ${CAPS.summary} words.`,
    `- detail: under ${CAPS.detail} words of context, or null.`,
    `- angle: the research question a published paper could help with, under ${CAPS.angle} words, or null when only code, tooling or admin would help (a failing build, a config error).`,
    "- keywords: 2 to 6 terms a paper on that angle would use, or an empty list when angle is null.",
    "- evidence: an exact phrase (4 to 30 words) copied from a [user] line that shows the item.",
    "",
    "Rules:",
    "- Use only what the session shows. Do not guess at goals the researcher did not state.",
    "- Leave out routine chores (renaming, formatting, small copy edits) unless they were stuck on them.",
    "- Return an empty list when nothing in the session says what they work on.",
    "- Plain text only.",
    "",
    `SESSION: ${title ?? "(untitled)"}${project ? ` — ${project}` : ""}`,
    transcript,
  ].join("\n");
}

export const DISTILL_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "work",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["items"],
      properties: {
        items: {
          type: "array",
          maxItems: MAX_ITEMS,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["kind", "summary", "detail", "angle", "keywords", "evidence"],
            properties: {
              kind: { type: "string", enum: KINDS },
              summary: { type: "string" },
              detail: { type: ["string", "null"] },
              angle: { type: ["string", "null"] },
              keywords: { type: "array", items: { type: "string" } },
              evidence: { type: "string" },
            },
          },
        },
      },
    },
  },
};

// Returns a list of problems; empty means the items may be saved.
export function checkItems({ items, transcript }) {
  if (!Array.isArray(items)) return ["items is not a list"];
  if (items.length > MAX_ITEMS) return [`more than ${MAX_ITEMS} items`];
  const userSaid = squash(
    transcript
      .split("\n")
      .filter((l) => l.startsWith("[user] "))
      .join(" "),
  );
  const problems = [];
  items.forEach((it, i) => {
    const tag = `item ${i + 1}`;
    if (!KINDS.includes(it.kind)) problems.push(`${tag}: kind must be one of ${KINDS.join(", ")}`);
    for (const field of ["summary", "detail", "angle"]) {
      if (field === "summary" && !it.summary?.trim()) problems.push(`${tag}: summary is empty`);
      else if (words(it[field]) > CAPS[field] + 10) problems.push(`${tag}: ${field} is too long`);
    }
    if (it.angle && !it.keywords?.length) problems.push(`${tag}: an angle needs keywords`);
    if (words(it.evidence) < 4 || !userSaid.includes(squash(it.evidence))) problems.push(`${tag}: evidence is not in a [user] line`);
  });
  return problems;
}

export function recencyWeight(at, today = new Date()) {
  const age = Math.max(0, (new Date(today) - new Date(at)) / DAY_MS);
  return 0.5 ** (age / HALF_LIFE_DAYS);
}

// Open items with a research angle, newest and most pressing first: stuck
// counts double, a question one and a half times.
export function focusAngles(items, { today = new Date(), n = FOCUS } = {}) {
  const boost = { stuck: 2, question: 1.5, working_on: 1 };
  const byAngle = new Map();
  for (const it of items) {
    if (it.status === "resolved" || !it.angle?.trim()) continue;
    const key = squash(it.angle);
    const weight = recencyWeight(it.observedAt, today) * (boost[it.kind] ?? 1);
    const prev = byAngle.get(key);
    if (!prev || prev.weight < weight) byAngle.set(key, { angle: it.angle.trim(), kind: it.kind, project: it.project ?? null, keywords: it.keywords ?? [], weight });
  }
  return [...byAngle.values()].sort((a, b) => b.weight - a.weight).slice(0, n);
}

export function focusText(focus) {
  return [focus.angle, focus.keywords?.length ? `Keywords: ${focus.keywords.join(", ")}` : ""].filter(Boolean).join("\n");
}

// For the digest prompt and the MCP get_work_context tool.
export function contextText(items, { today = new Date() } = {}) {
  const open = items.filter((it) => it.status !== "resolved").sort((a, b) => recencyWeight(b.observedAt, today) - recencyWeight(a.observedAt, today));
  const section = (kind, heading) => {
    const rows = open.filter((it) => it.kind === kind);
    if (!rows.length) return [];
    return [heading, ...rows.map((it) => `- ${it.project ? `[${it.project}] ` : ""}${it.summary}${it.angle ? ` (research angle: ${it.angle})` : ""} — ${String(it.observedAt).slice(0, 10)}`), ""];
  };
  const out = [...section("stuck", "Stuck on:"), ...section("question", "Open questions:"), ...section("working_on", "Working on:")];
  return out.length ? out.join("\n").trim() : "";
}

// The project a session belongs to: the folder name, not the full path.
export function projectName(cwd) {
  if (!cwd) return null;
  const parts = String(cwd).split("/").filter(Boolean);
  const wt = parts.indexOf(".claude");
  return (wt > 0 ? parts[wt - 1] : parts.at(-1)) ?? null;
}
