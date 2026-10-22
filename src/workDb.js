import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import path from "node:path";

// The local work log: sessions read from disk and the items distilled from
// them or saved through the MCP server. One SQLite file that never leaves this
// machine (work.db, gitignored; WORK_DB overrides the path). node:sqlite needs
// Node 22.13 or later.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const WORK_DB_PATH = process.env.WORK_DB || path.join(ROOT, "work.db");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,               -- "<source>:<session id>"
  source TEXT NOT NULL,              -- claude-code | cowork | codex | chatgpt
  path TEXT,                         -- transcript file, null for exports
  project TEXT,
  title TEXT,
  started_at TEXT,
  updated_at TEXT,
  user_turns INTEGER NOT NULL,
  transcript TEXT NOT NULL,          -- condensed and redacted (src/work.js)
  fingerprint TEXT NOT NULL,         -- file size:mtime, or the export's update time
  distilled_fingerprint TEXT,
  distilled_at TEXT
);
CREATE INDEX IF NOT EXISTS sessions_path ON sessions(path);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  origin TEXT NOT NULL CHECK (origin IN ('distill', 'mcp')),
  kind TEXT NOT NULL CHECK (kind IN ('working_on', 'stuck', 'question')),
  project TEXT,
  summary TEXT NOT NULL,
  detail TEXT,
  angle TEXT,                        -- research question a paper could help with
  keywords TEXT NOT NULL DEFAULT '[]',
  evidence TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  observed_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS items_observed ON items(observed_at);
`;

export function openWorkDb(file = WORK_DB_PATH) {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}

const toItem = (r) => ({
  id: r.id,
  sessionId: r.session_id,
  origin: r.origin,
  kind: r.kind,
  project: r.project,
  summary: r.summary,
  detail: r.detail,
  angle: r.angle,
  keywords: JSON.parse(r.keywords),
  evidence: r.evidence,
  status: r.status,
  observedAt: r.observed_at,
  source: r.source ?? (r.origin === "mcp" ? "mcp" : null),
  title: r.title ?? null,
});

export function fingerprintOf(db, file) {
  return db.prepare("SELECT fingerprint FROM sessions WHERE path = ?").get(file)?.fingerprint ?? null;
}

export function upsertSession(db, s) {
  db.prepare(
    `INSERT INTO sessions (id, source, path, project, title, started_at, updated_at, user_turns, transcript, fingerprint)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET source = excluded.source, path = excluded.path, project = excluded.project,
       title = excluded.title, started_at = excluded.started_at, updated_at = excluded.updated_at,
       user_turns = excluded.user_turns, transcript = excluded.transcript, fingerprint = excluded.fingerprint`,
  ).run(s.id, s.source, s.path ?? null, s.project ?? null, s.title ?? null, s.startedAt ?? null, s.updatedAt ?? null, s.userTurns, s.transcript, s.fingerprint);
}

// Sessions whose transcript changed since they were last distilled, newest first.
export function sessionsToDistill(db, { since, limit = -1 } = {}) {
  return db
    .prepare(
      `SELECT id, source, project, title, updated_at, transcript, fingerprint FROM sessions
       WHERE (distilled_fingerprint IS NULL OR distilled_fingerprint != fingerprint) AND (? IS NULL OR updated_at >= ?)
       ORDER BY updated_at DESC LIMIT ?`,
    )
    .all(since ?? null, since ?? null, limit);
}

// A re-distilled session replaces its old items; MCP notes are never touched.
export function replaceDistilled(db, session, items) {
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM items WHERE session_id = ? AND origin = 'distill'").run(session.id);
    const insert = db.prepare(
      `INSERT INTO items (session_id, origin, kind, project, summary, detail, angle, keywords, evidence, observed_at)
       VALUES (?, 'distill', ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const it of items) {
      insert.run(session.id, it.kind, session.project ?? null, it.summary.trim(), it.detail?.trim() || null, it.angle?.trim() || null, JSON.stringify(it.keywords ?? []), it.evidence, session.updated_at ?? new Date().toISOString());
    }
    db.prepare("UPDATE sessions SET distilled_fingerprint = ?, distilled_at = ? WHERE id = ?").run(session.fingerprint, new Date().toISOString(), session.id);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function addNote(db, { kind, summary, detail = null, angle = null, keywords = [], project = null, observedAt = new Date().toISOString() }) {
  const { lastInsertRowid } = db
    .prepare(`INSERT INTO items (origin, kind, project, summary, detail, angle, keywords, observed_at) VALUES ('mcp', ?, ?, ?, ?, ?, ?, ?)`)
    .run(kind, project, summary, detail, angle, JSON.stringify(keywords), observedAt);
  return Number(lastInsertRowid);
}

export function recentItems(db, { days = 30, project = null, includeResolved = false, today = new Date() } = {}) {
  const since = new Date(new Date(today) - days * 24 * 3600 * 1000).toISOString();
  return db
    .prepare(
      `SELECT items.*, sessions.source, sessions.title FROM items LEFT JOIN sessions ON sessions.id = items.session_id
       WHERE items.observed_at >= ? AND (? IS NULL OR items.project = ?) AND (? OR items.status = 'open')
       ORDER BY items.observed_at DESC`,
    )
    .all(since, project, project, includeResolved ? 1 : 0)
    .map(toItem);
}

export function setStatus(db, id, status) {
  return db.prepare("UPDATE items SET status = ? WHERE id = ?").run(status, id).changes;
}

// Deleting a session deletes its items too; it comes back on the next ingest
// unless its project is in config.sessions.excludeProjects.
export function forget(db, { itemId = null, sessionId = null, project = null }) {
  if (itemId != null) return db.prepare("DELETE FROM items WHERE id = ?").run(itemId).changes;
  if (sessionId) return db.prepare("DELETE FROM sessions WHERE id = ?").run(sessionId).changes;
  if (project) {
    const items = db.prepare("DELETE FROM items WHERE project = ?").run(project).changes;
    return items + db.prepare("DELETE FROM sessions WHERE project = ?").run(project).changes;
  }
  return 0;
}

export function stats(db) {
  return {
    sessions: db.prepare("SELECT source, COUNT(*) AS n, SUM(distilled_fingerprint = fingerprint) AS distilled FROM sessions GROUP BY source").all(),
    items: db.prepare("SELECT kind, origin, COUNT(*) AS n FROM items WHERE status = 'open' GROUP BY kind, origin").all(),
  };
}
