import { describe, it, expect } from "vitest";
import { checkItems, cleanUserText, condense, contextText, focusAngles, fromChatGptExport, fromClaudeLines, fromCodexLines, projectName, redact } from "../src/work.js";
import { pickRanked } from "../src/rank.js";
import { addNote, forget, openWorkDb, recentItems, replaceDistilled, sessionsToDistill, setStatus, upsertSession } from "../src/workDb.js";

const line = (o) => JSON.stringify(o);

describe("redact", () => {
  it("removes keys, tokens, connection strings and emails", () => {
    const out = redact("OPENAI_API_KEY=sk-abcdefghijklmnopqrstuv mail me at a.b@example.com postgres://u:p@host/db");
    expect(out).not.toMatch(/sk-abc|example\.com|u:p@host/);
    expect(out).toMatch(/\[secret\].*\[email\].*\[secret\]/);
  });

  it("removes lowercase credential settings and bearer tokens too", () => {
    const out = redact("password=hunter2, api_key: abc123def456, Bearer eyJhbGciOiJIUzI1NiJ9abcdefghijklmnop");
    expect(out).not.toMatch(/hunter2|abc123def456|eyJhbGci/);
    expect(redact("the key: intercoder reliability")).toBe("the key: intercoder reliability");
  });
});

describe("cleanUserText", () => {
  it("drops app wrappers and keeps what the person typed", () => {
    expect(cleanUserText("<system-reminder>rules</system-reminder>why does the build fail?")).toBe("why does the build fail?");
    expect(cleanUserText("<command-name>/review</command-name>\n<command-args>the auth flow</command-args>")).toBe("/review the auth flow");
    expect(cleanUserText("<task-notification>done</task-notification>")).toBe("");
    expect(cleanUserText("Caveat: the messages below")).toBe("");
  });
});

describe("fromClaudeLines", () => {
  it("keeps user and assistant text, skips tool results, sidechains and meta", () => {
    const s = fromClaudeLines([
      line({ type: "custom-title", customTitle: "Teacher dashboard", sessionId: "s1" }),
      line({ type: "user", sessionId: "s1", cwd: "/Users/x/Desktop/EduQuest", timestamp: "2026-10-01T10:00:00Z", message: { content: "teachers keep overriding the AI plan" } }),
      line({ type: "user", sessionId: "s1", timestamp: "2026-10-01T10:01:00Z", message: { content: [{ type: "tool_result", content: "ls output" }] } }),
      line({ type: "assistant", sessionId: "s1", timestamp: "2026-10-01T10:02:00Z", message: { content: [{ type: "text", text: "Let's look." }, { type: "tool_use" }] } }),
      line({ type: "user", isSidechain: true, sessionId: "s1", message: { content: "subagent prompt" } }),
      line({ type: "user", isMeta: true, sessionId: "s1", message: { content: "meta" } }),
      "not json",
    ]);
    expect(s).toMatchObject({ id: "s1", title: "Teacher dashboard", cwd: "/Users/x/Desktop/EduQuest", startedAt: "2026-10-01T10:00:00.000Z", updatedAt: "2026-10-01T10:02:00.000Z" });
    expect(s.messages.map((m) => m.text)).toEqual(["teachers keep overriding the AI plan", "Let's look."]);
  });
});

describe("fromCodexLines", () => {
  it("reads the session meta and user messages, skipping injected instructions", () => {
    const s = fromCodexLines([
      line({ type: "session_meta", timestamp: "2026-10-02T00:00:00Z", payload: { id: "c1", cwd: "/Users/x/Desktop/Game", timestamp: "2026-10-02T00:00:00Z" } }),
      line({ type: "response_item", timestamp: "2026-10-02T00:00:01Z", payload: { type: "message", role: "developer", content: [{ type: "input_text", text: "You are Codex" }] } }),
      line({ type: "response_item", timestamp: "2026-10-02T00:00:02Z", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "# AGENTS.md instructions for /x" }] } }),
      line({ type: "response_item", timestamp: "2026-10-02T00:00:03Z", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "the story generator loses the plot after chapter 3" }] } }),
    ]);
    expect(s).toMatchObject({ id: "c1", cwd: "/Users/x/Desktop/Game", updatedAt: "2026-10-02T00:00:03.000Z" });
    expect(s.messages).toEqual([{ role: "user", text: "the story generator loses the plot after chapter 3", at: "2026-10-02T00:00:03.000Z" }]);
  });
});

describe("fromChatGptExport", () => {
  it("orders text messages by time and ignores system and tool nodes", () => {
    const [c] = fromChatGptExport([
      {
        conversation_id: "g1",
        title: "IRB survey",
        create_time: 1790000000,
        update_time: 1790000100,
        mapping: {
          b: { message: { author: { role: "assistant" }, create_time: 1790000050, content: { content_type: "text", parts: ["Here is a draft."] } } },
          a: { message: { author: { role: "user" }, create_time: 1790000010, content: { content_type: "text", parts: ["how do I justify a 5-point scale"] } } },
          s: { message: { author: { role: "system" }, content: { content_type: "text", parts: ["sys"] } } },
          t: { message: { author: { role: "tool" }, content: { content_type: "code", text: "x" } } },
          root: { message: null },
        },
      },
    ]);
    expect(c).toMatchObject({ id: "g1", title: "IRB survey", fingerprint: "1790000100" });
    expect(c.messages.map((m) => m.role)).toEqual(["user", "assistant"]);
  });
});

describe("condense", () => {
  it("keeps the opening and the end of a long session within budget", () => {
    const messages = Array.from({ length: 50 }, (_, i) => ({ role: "user", text: `message ${i} ${"x".repeat(80)}` }));
    const out = condense(messages, 1200);
    expect(out.length).toBeLessThanOrEqual(1200);
    expect(out).toMatch(/message 0 /);
    expect(out).toMatch(/message 49 /);
    expect(out).toMatch(/messages skipped/);
  });

  it("caps assistant replies harder than user messages", () => {
    const out = condense([{ role: "assistant", text: "y".repeat(1000) }]);
    expect(out.length).toBeLessThan(320);
  });
});

describe("checkItems", () => {
  const transcript = "[user] teachers keep overriding the AI plan and I do not know why\n[assistant] maybe trust is low in the generated plan";
  const item = (extra = {}) => ({ kind: "stuck", summary: "Teachers override AI plans", detail: null, angle: "Why do teachers override AI-generated lesson plans?", keywords: ["teacher trust"], evidence: "teachers keep overriding the AI plan", ...extra });

  it("accepts evidence quoted from a user line", () => {
    expect(checkItems({ items: [item()], transcript })).toEqual([]);
  });

  it("rejects evidence that only the assistant said", () => {
    expect(checkItems({ items: [item({ evidence: "maybe trust is low in the generated plan" })], transcript }).join()).toMatch(/evidence/);
  });

  it("rejects an unknown kind and an angle without keywords", () => {
    const problems = checkItems({ items: [item({ kind: "blocked", keywords: [] })], transcript }).join();
    expect(problems).toMatch(/kind/);
    expect(problems).toMatch(/keywords/);
  });
});

describe("focusAngles", () => {
  const today = new Date("2026-10-21T00:00:00Z");
  it("ranks recent stuck points above older work and skips resolved items and items without an angle", () => {
    const out = focusAngles(
      [
        { kind: "working_on", angle: "Quest decomposition", observedAt: "2026-10-20T00:00:00Z", status: "open" },
        { kind: "stuck", angle: "Teacher trust in AI plans", observedAt: "2026-10-19T00:00:00Z", status: "open" },
        { kind: "stuck", angle: "Old problem", observedAt: "2026-07-01T00:00:00Z", status: "open" },
        { kind: "stuck", angle: "Solved one", observedAt: "2026-10-20T00:00:00Z", status: "resolved" },
        { kind: "stuck", angle: null, observedAt: "2026-10-20T00:00:00Z", status: "open" },
      ],
      { today, n: 2 },
    );
    expect(out.map((f) => f.angle)).toEqual(["Teacher trust in AI plans", "Quest decomposition"]);
  });
});

describe("contextText", () => {
  it("groups open items with stuck points first", () => {
    const text = contextText([
      { kind: "working_on", project: "EduQuest", summary: "Quest planner", observedAt: "2026-10-20", status: "open" },
      { kind: "stuck", project: "EduQuest", summary: "Teacher overrides", angle: "Teacher trust", observedAt: "2026-10-19", status: "open" },
    ]);
    expect(text.indexOf("Stuck on:")).toBeLessThan(text.indexOf("Working on:"));
    expect(text).toMatch(/\[EduQuest\] Teacher overrides \(research angle: Teacher trust\)/);
  });
});

describe("projectName", () => {
  it("names the folder, and the repo for a worktree", () => {
    expect(projectName("/Users/x/Desktop/EduQuest")).toBe("EduQuest");
    expect(projectName("/Users/x/Desktop/EduQuest/.claude/worktrees/foo")).toBe("EduQuest");
    expect(projectName(null)).toBe(null);
  });
});

describe("pickRanked", () => {
  const papers = ["a", "b", "c", "d"].map((title) => ({ title }));
  it("gives focus slots to the papers closest to each angle, then fills by profile", () => {
    const out = pickRanked({
      papers,
      profileSims: [0.9, 0.8, 0.1, 0.2],
      focusSims: [[0.1, 0.2, 0.9, 0.3]],
      focus: [{ angle: "teacher trust" }],
      topN: 3,
      focusSlots: 1,
    });
    expect(out.map((p) => p.title)).toEqual(["c", "a", "b"]);
    expect(out[0].focus).toBe("teacher trust");
    expect(out[1].focus).toBeUndefined();
  });

  it("ranks by profile alone without focus", () => {
    const out = pickRanked({ papers, profileSims: [0.1, 0.9, 0.5, 0.2], topN: 2, focusSlots: 3 });
    expect(out.map((p) => p.title)).toEqual(["b", "c"]);
  });
});

describe("workDb", () => {
  const session = { id: "claude-code:s1", source: "claude-code", path: "/tmp/s1.jsonl", project: "EduQuest", title: "T", startedAt: "2026-10-20T00:00:00Z", updatedAt: "2026-10-20T01:00:00Z", userTurns: 2, transcript: "[user] hi", fingerprint: "10:1" };

  it("distills a session once, again after it changes, and keeps MCP notes", () => {
    const db = openWorkDb(":memory:");
    upsertSession(db, session);
    const [todo] = sessionsToDistill(db);
    replaceDistilled(db, todo, [{ kind: "stuck", summary: "Teacher overrides", detail: null, angle: "Teacher trust", keywords: ["trust"], evidence: "hi there friend ok" }]);
    expect(sessionsToDistill(db)).toEqual([]);
    const noteId = addNote(db, { kind: "question", summary: "Which survey scale?", project: "Pilot IRB", observedAt: "2026-10-20T02:00:00Z" });

    upsertSession(db, { ...session, fingerprint: "20:2" });
    replaceDistilled(db, sessionsToDistill(db)[0], []);
    const items = recentItems(db, { today: new Date("2026-10-21T00:00:00Z") });
    expect(items.map((it) => it.id)).toEqual([noteId]);

    expect(setStatus(db, noteId, "resolved")).toBe(1);
    expect(recentItems(db, { today: new Date("2026-10-21T00:00:00Z") })).toEqual([]);
    expect(recentItems(db, { today: new Date("2026-10-21T00:00:00Z"), includeResolved: true })).toHaveLength(1);
  });

  it("forgets a session together with its items", () => {
    const db = openWorkDb(":memory:");
    upsertSession(db, session);
    replaceDistilled(db, sessionsToDistill(db)[0], [{ kind: "working_on", summary: "Quest planner", detail: null, angle: null, keywords: [], evidence: "x" }]);
    expect(forget(db, { sessionId: session.id })).toBe(1);
    expect(recentItems(db, { today: new Date("2026-10-21T00:00:00Z") })).toEqual([]);
  });
});
