#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { KINDS, contextText, focusAngles } from "../src/work.js";
import { addNote, forget, openWorkDb, recentItems, setStatus } from "../src/workDb.js";

// The work log as an MCP server (stdio), for Claude Code, Claude Desktop and
// Codex. Assistants save what the researcher is working on and stuck on while
// they help; the digest ranks papers against it. Reads and writes the same
// work.db as scripts/sessions.js. Add it with:
//   claude mcp add research-work -- node /path/to/mcp/server.js
// stdout is the protocol channel: log to stderr only.

const db = openWorkDb();
const server = new McpServer({ name: "research-work", version: "0.1.0" });
const text = (s) => ({ content: [{ type: "text", text: s }] });

server.registerTool(
  "record_work",
  {
    title: "Record what the researcher is working on",
    description:
      "Save one thing the user is working on, is stuck on, or has an open question about, so their research digest can find papers that help. " +
      "Call it when the user states a goal, when the same problem has come back more than once, or when they ask a question the session cannot settle. " +
      "Write in plain words, one item per call. Tell the user in one line what you saved. Never save secrets, credentials or other people's personal details.",
    inputSchema: {
      kind: z.enum(KINDS).describe("working_on: a project or task in progress; stuck: a problem they cannot solve; question: an open question"),
      summary: z.string().min(3).max(300).describe("Under 25 words"),
      detail: z.string().max(800).optional().describe("Context, under 60 words"),
      angle: z.string().max(300).optional().describe("The research question a published paper could help with. Leave out for pure code or tooling problems."),
      keywords: z.array(z.string()).max(8).optional().describe("Terms a paper on that angle would use"),
      project: z.string().max(100).optional().describe("Project or folder name"),
    },
  },
  async (args) => {
    const id = addNote(db, args);
    return text(`Saved as item ${id} (${args.kind}): ${args.summary}`);
  },
);

server.registerTool(
  "get_work_context",
  {
    title: "What the researcher is working on",
    description:
      "The user's recent work, open questions and where they are stuck, from their past Claude, Codex and ChatGPT sessions and from earlier record_work calls, " +
      "plus the research angles their paper recommendations rank against. Use it before recommending papers or picking up their work.",
    inputSchema: {
      days: z.number().int().min(1).max(365).optional().describe("How far back to look (default 30)"),
      project: z.string().optional().describe("Only this project"),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ days = 30, project }) => {
    const items = recentItems(db, { days, project: project ?? null });
    if (!items.length) return text(`Nothing recorded in the last ${days} days. Run \`npm run sessions -- --distill\` to read past sessions.`);
    const angles = focusAngles(items);
    const ids = items.map((it) => `#${it.id} ${it.kind} ${it.project ?? "-"}: ${it.summary}`).join("\n");
    return text(
      [contextText(items), angles.length ? `\nResearch angles for paper ranking:\n${angles.map((a) => `- ${a.angle}`).join("\n")}` : "", `\nItem ids (for resolve_work and forget_work):\n${ids}`].join("\n"),
    );
  },
);

server.registerTool(
  "resolve_work",
  {
    title: "Mark an item resolved",
    description: "Mark a stuck point or question as resolved once the user has solved it, so papers stop being ranked against it.",
    inputSchema: { id: z.number().int().describe("Item id from get_work_context") },
  },
  async ({ id }) => text(setStatus(db, id, "resolved") ? `Item ${id} resolved.` : `No item ${id}.`),
);

server.registerTool(
  "forget_work",
  {
    title: "Delete from the work log",
    description:
      "Permanently delete one item, one session and its items, or everything for a project. Only call it when the user asks. " +
      "A deleted session comes back on the next import unless its project is listed in config.sessions.excludeProjects.",
    inputSchema: {
      id: z.number().int().optional().describe("One item id"),
      session_id: z.string().optional().describe("A session id such as claude-code:<uuid>"),
      project: z.string().optional().describe("Every item and session for this project"),
    },
    annotations: { destructiveHint: true },
  },
  async ({ id, session_id, project }) => {
    if (id == null && !session_id && !project) return text("Name an id, a session_id or a project.");
    return text(`Deleted ${forget(db, { itemId: id ?? null, sessionId: session_id ?? null, project: project ?? null })} row(s).`);
  },
);

await server.connect(new StdioServerTransport());
console.error(`[research-work] ready`);
