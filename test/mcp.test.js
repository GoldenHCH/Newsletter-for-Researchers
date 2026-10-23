import http from "node:http";
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { FIND_PAPERS, callerOf, createHandler } from "../api/mcp.js";
import {
  ABOUT_MAX,
  CALLS_PER_HOUR,
  checkAbout,
  createCallLog,
  findPapers,
  firstWords,
  searchUrl,
  searchWords,
  sinceDate,
  toPaper,
} from "../src/connector.js";
import { hash, nextBriefing } from "../src/accounts.js";
import { renderAccountPage, renderPrivacyPage } from "../src/accountPages.js";
import { CONNECTOR_NOTE, DATA, buildAuthorPages } from "../src/site.js";

const IP = "198.51.100.7";
const ABOUT = "intercoder reliability in qualitative thematic analysis of interviews";
const TODAY = new Date("2026-10-22T12:00:00Z");
const LONG_ABSTRACT = Array.from({ length: 80 }, (_, i) => `w${i + 1}`).join(" ");

const index = (text) => {
  const out = {};
  text.split(" ").forEach((word, i) => (out[word] ??= []).push(i));
  return out;
};

// One OpenAlex work as the search returns it.
function work(n, overrides = {}) {
  return {
    id: `https://openalex.org/W${n}`,
    doi: `https://doi.org/10.1234/paper.${n}`,
    title: `Paper ${n}`,
    publication_year: 2025,
    authorships: [{ author: { display_name: `Author ${n}` } }],
    abstract_inverted_index: index(`Abstract of paper ${n} on coding agreement.`),
    ...overrides,
  };
}

const works = (count, from = 1) => Array.from({ length: count }, (_, i) => work(from + i));
const openalex = (...pages) => {
  const fetchJson = vi.fn();
  for (const results of pages) fetchJson.mockResolvedValueOnce({ results });
  return fetchJson;
};

// Paper n sits closer to the reader's words the higher n is, so a re-rank
// reverses OpenAlex's order.
const embed = vi.fn(async (texts) =>
  texts.map((text, i) => {
    if (i === 0) return [1, 0];
    const n = Number(/^Paper (\d+)\./.exec(text)?.[1] ?? 0);
    return [n, 30 - n];
  }),
);

const titles = (papers) => papers.map((p) => p.title);

let quiet;
beforeEach(() => {
  quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  embed.mockClear();
});
afterEach(() => quiet.mockRestore());

describe("find_papers search", () => {
  it("sends OpenAlex up to ten content words, never the whole text, and keeps acronyms", () => {
    expect(searchWords("How do teachers judge whether AI-written lesson plans are trustworthy for UX classes?")).toEqual([
      "ai",
      "ux",
      "teachers",
      "judge",
      "whether",
      "written",
      "lesson",
      "plans",
      "trustworthy",
      "classes",
    ]);
    const many = Array.from({ length: 30 }, (_, i) => `term${i}`).join(" ");
    expect(searchWords(many)).toHaveLength(10);
  });

  it("searches the last three years of research outputs that have a DOI and an abstract", () => {
    const url = new URL(searchUrl("intercoder reliability", TODAY));
    expect(url.origin + url.pathname).toBe("https://api.openalex.org/works");
    expect(url.searchParams.get("search")).toBe("intercoder reliability");
    expect(sinceDate(TODAY)).toBe("2023-10-22");
    expect(url.searchParams.get("filter")).toBe(
      "from_publication_date:2023-10-22,has_doi:true,has_abstract:true,type:article|conference-paper|preprint|book-chapter|book|review|dissertation|report",
    );
    expect(url.searchParams.get("per-page")).toBe("30");
    expect(url.searchParams.get("select")).toBe("id,doi,title,publication_year,authorships,abstract_inverted_index");
  });

  it("gives title, first three authors and et al., year, a doi.org link and the abstract", () => {
    const authors = ["Ann Lee", "Bo Chen", "Cy Diaz", "Di Evans"].map((display_name) => ({ author: { display_name } }));
    const paper = toPaper(work(1, { title: "Coding <i>agreement</i>  in   teams", authorships: authors, publication_year: 2024 }));
    expect(paper).toEqual({
      title: "Coding agreement in teams",
      authors: "Ann Lee, Bo Chen, Cy Diaz et al.",
      year: 2024,
      url: "https://doi.org/10.1234/paper.1",
      abstract: "Abstract of paper 1 on coding agreement.",
    });
    expect(toPaper(work(2, { authorships: authors.slice(0, 3) })).authors).toBe("Ann Lee, Bo Chen, Cy Diaz");
  });

  it("skips a paper with no DOI link, and figures or tables listed as works", () => {
    expect(toPaper(work(1, { doi: null }))).toBeNull();
    expect(toPaper(work(2, { doi: "" }))).toBeNull();
    expect(toPaper(work(3, { doi: "https://example.org/not-a-doi" }))).toBeNull();
    expect(toPaper(work(4, { title: "Figure 2 from Coding agreement in teams" }))).toBeNull();
    expect(toPaper(work(5, { title: "" }))).toBeNull();
  });

  it("trims an abstract to its first 60 words", () => {
    const trimmed = firstWords(LONG_ABSTRACT);
    expect(trimmed.endsWith("w60…")).toBe(true);
    expect(trimmed.split(" ")).toHaveLength(60);
    expect(firstWords("Short  abstract.")).toBe("Short abstract.");
  });

  it("re-ranks the top 25 by embedding similarity and returns five", async () => {
    const fetchJson = openalex(works(30));
    const papers = await findPapers(ABOUT, { fetchJson, embed, today: TODAY });
    expect(fetchJson).toHaveBeenCalledTimes(1);
    expect(embed).toHaveBeenCalledTimes(1);
    const [texts] = embed.mock.calls[0];
    expect(texts).toHaveLength(26);
    expect(texts[0]).toBe(ABOUT);
    expect(texts[1]).toBe("Paper 1. Abstract of paper 1 on coding agreement.");
    expect(titles(papers)).toEqual(["Paper 25", "Paper 24", "Paper 23", "Paper 22", "Paper 21"]);
  });

  it("keeps OpenAlex's order without an OpenAI key, or when the re-rank fails", async () => {
    expect(titles(await findPapers(ABOUT, { fetchJson: openalex(works(30)), embed: null, today: TODAY }))).toEqual([
      "Paper 1",
      "Paper 2",
      "Paper 3",
      "Paper 4",
      "Paper 5",
    ]);
    const broken = vi.fn().mockRejectedValue(Object.assign(new Error("boom"), { status: 500 }));
    expect(titles(await findPapers(ABOUT, { fetchJson: openalex(works(30)), embed: broken, today: TODAY }))).toEqual([
      "Paper 1",
      "Paper 2",
      "Paper 3",
      "Paper 4",
      "Paper 5",
    ]);
  });

  it("drops papers without a DOI and repeated titles before ranking", async () => {
    const results = [work(1, { doi: null }), work(2), work(3, { title: "Paper 2" }), ...works(4, 4)];
    const papers = await findPapers(ABOUT, { fetchJson: openalex(results), embed: null, today: TODAY });
    expect(titles(papers)).toEqual(["Paper 2", "Paper 4", "Paper 5", "Paper 6", "Paper 7"]);
    expect(papers.every((p) => p.url.startsWith("https://doi.org/10."))).toBe(true);
  });

  it("widens to any of the words when all of them find fewer than five papers", async () => {
    const fetchJson = openalex(works(2), [work(1), ...works(5, 10)]);
    const papers = await findPapers(ABOUT, { fetchJson, embed: null, today: TODAY });
    expect(fetchJson).toHaveBeenCalledTimes(2);
    expect(new URL(fetchJson.mock.calls[0][0]).searchParams.get("search")).toBe("intercoder reliability qualitative thematic analysis interviews");
    expect(new URL(fetchJson.mock.calls[1][0]).searchParams.get("search")).toBe("intercoder OR reliability OR qualitative OR thematic OR analysis OR interviews");
    expect(titles(papers)).toEqual(["Paper 1", "Paper 2", "Paper 10", "Paper 11", "Paper 12"]);
  });
});

describe("input", () => {
  it("takes 3 to 500 characters with something to search for", () => {
    expect(checkAbout("  intercoder\n reliability ")).toEqual({ about: "intercoder reliability" });
    expect(checkAbout("x".repeat(ABOUT_MAX)).about).toHaveLength(ABOUT_MAX);
    expect(checkAbout(undefined).error).toBe("Say what the user is stuck on or asking about, in at least 3 characters.");
    expect(checkAbout(42).error).toBe("Say what the user is stuck on or asking about, in at least 3 characters.");
    expect(checkAbout("ab").error).toBe("Say what the user is stuck on or asking about, in at least 3 characters.");
    expect(checkAbout("x".repeat(ABOUT_MAX + 1)).error).toBe("That is 501 characters. Keep it to 500: the problem in a sentence or two.");
    expect(checkAbout("how is the work").error).toBe("Name the topic, the method or the question in a few more words.");
  });
});

// The handler behind a real Node server, with the JSON body parsed into
// req.body first, as Vercel does.
async function serve(handler) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (raw) req.body = JSON.parse(raw);
      handler(req, res);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}/mcp`, close: () => new Promise((resolve) => server.close(resolve)) };
}

async function rpc(deps, method, params) {
  const { url, close } = await serve(createHandler(deps));
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "x-real-ip": IP },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return { status: res.status, type: res.headers.get("content-type"), body: await res.json() };
  } finally {
    await close();
  }
}

const callFind = (deps, args, meta) => rpc(deps, "tools/call", { name: "find_papers", arguments: args, ...(meta ? { _meta: meta } : {}) });
const SUBJECT = "v1/8gLzXq0rTdbA3nKp2";
const okLog = () => {
  const logCall = vi.fn().mockResolvedValue({ limited: false });
  return { logCall, log: () => ({ logCall }) };
};

describe("/mcp", () => {
  it("lists find_papers: read-only, no sign-in, and `about` of 3 to 500 characters", async () => {
    const { status, body } = await rpc({ log: okLog().log, find: vi.fn() }, "tools/list", {});
    expect(status).toBe(200);
    expect(body.result.tools).toHaveLength(1);
    const [tool] = body.result.tools;
    expect(tool.name).toBe("find_papers");
    expect(tool.annotations).toEqual({ readOnlyHint: true });
    expect(tool.securitySchemes).toEqual([{ type: "noauth" }]);
    expect(tool._meta).toEqual({ securitySchemes: [{ type: "noauth" }] });
    expect(tool.inputSchema).toMatchObject({ type: "object", required: ["about"], properties: { about: { type: "string", minLength: 3, maxLength: 500 } } });
    expect(tool).toEqual(FIND_PAPERS);
  });

  it("answers initialize without a session", async () => {
    const { status, body } = await rpc({ log: okLog().log, find: vi.fn() }, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "test", version: "1" },
    });
    expect(status).toBe(200);
    expect(body.result.serverInfo).toMatchObject({ name: "afterword" });
    expect(body.result.capabilities).toEqual({ tools: {} });
  });

  it("finds five papers through the handler, with OpenAlex and embeddings stubbed", async () => {
    const { logCall, log } = okLog();
    const results = [work(1, { doi: null }), ...works(29, 2)];
    results[24] = work(25, { abstract_inverted_index: index(LONG_ABSTRACT) });
    const fetchJson = openalex(results);
    const find = (about) => findPapers(about, { fetchJson, embed, today: TODAY });
    const { status, type, body } = await callFind({ log, find }, { about: ` ${ABOUT} ` });

    expect(status).toBe(200);
    expect(type).toContain("application/json");
    expect(body.result.isError).toBeUndefined();
    const text = body.result.content[0].text;
    expect(text.startsWith("5 papers from OpenAlex, published in the last three years:")).toBe(true);
    // The first 25 papers with a DOI are paper 2 to 26; the closest five come first.
    expect([...text.matchAll(/^\d\. (.+)$/gm)].map((m) => m[1])).toEqual(["Paper 26", "Paper 25", "Paper 24", "Paper 23", "Paper 22"]);
    expect(text).toContain("1. Paper 26\n   Author 26 · 2025\n   https://doi.org/10.1234/paper.26\n   Abstract of paper 26 on coding agreement.");
    expect(text).toContain(`2. Paper 25\n   Author 25 · 2025\n   https://doi.org/10.1234/paper.25\n   ${LONG_ABSTRACT.split(" ").slice(0, 60).join(" ")}…`);
    expect(text).not.toContain("Paper 1\n");
    expect(logCall).toHaveBeenCalledWith({ tool: "find_papers", caller: IP });
    expect(Object.keys(logCall.mock.calls[0][0]).sort()).toEqual(["caller", "tool"]);
  });

  it("counts a ChatGPT call by its anonymized user id, not OpenAI's IP", async () => {
    const { logCall, log } = okLog();
    const meta = { "openai/subject": SUBJECT, "openai/locale": "en-US", "openai/userAgent": "ChatGPT" };
    await callFind({ log, find: vi.fn().mockResolvedValue([]) }, { about: ABOUT }, meta);
    expect(logCall).toHaveBeenCalledWith({ tool: "find_papers", caller: `openai:${SUBJECT}` });
  });

  it("falls back to the IP when there is no usable user id", () => {
    expect(callerOf(undefined, IP)).toBe(IP);
    expect(callerOf({}, IP)).toBe(IP);
    expect(callerOf({ "openai/session": "s-1" }, IP)).toBe(IP);
    for (const bad of ["", "has space", "x".repeat(201), 42, ["a"], { id: "a" }]) {
      expect(callerOf({ "openai/subject": bad }, IP)).toBe(IP);
    }
    expect(callerOf({ "openai/subject": SUBJECT }, IP)).toBe(`openai:${SUBJECT}`);
  });

  it("says so in plain words when nothing matches", async () => {
    const find = (about) => findPapers(about, { fetchJson: vi.fn().mockResolvedValue({ results: [] }), embed: null, today: TODAY });
    const { body } = await callFind({ log: okLog().log, find }, { about: ABOUT });
    expect(body.result.isError).toBeUndefined();
    expect(body.result.content[0].text).toBe(
      "No papers from the last three years matched these words. Try naming the method, the setting or the outcome instead.",
    );
  });

  it(`stops at ${CALLS_PER_HOUR} calls an hour from one caller with a tool error in plain words`, async () => {
    const logCall = vi.fn().mockResolvedValue({ limited: true });
    const find = vi.fn();
    const { status, body } = await callFind({ log: () => ({ logCall }), find }, { about: ABOUT });
    expect(status).toBe(200);
    expect(body.result.isError).toBe(true);
    expect(body.result.content[0].text).toBe(
      "Afterword answers 20 paper searches an hour from one user or network address, and this one has used them. Try again in an hour.",
    );
    expect(find).not.toHaveBeenCalled();
  });

  it("still searches when the call log fails", async () => {
    const logCall = vi.fn().mockRejectedValue(new Error("neon down"));
    const find = vi.fn().mockResolvedValue([]);
    const { body } = await callFind({ log: () => ({ logCall }), find }, { about: ABOUT });
    expect(find).toHaveBeenCalledWith(ABOUT);
    expect(body.result.isError).toBeUndefined();
  });

  it("refuses bad input as a tool error, before logging or searching", async () => {
    const cases = [
      [{}, "Say what the user is stuck on or asking about, in at least 3 characters."],
      [{ about: "ab" }, "Say what the user is stuck on or asking about, in at least 3 characters."],
      [{ about: ["intercoder reliability"] }, "Say what the user is stuck on or asking about, in at least 3 characters."],
      [{ about: "x".repeat(501) }, "That is 501 characters. Keep it to 500: the problem in a sentence or two."],
      [{ about: "what is this about" }, "Name the topic, the method or the question in a few more words."],
    ];
    for (const [args, message] of cases) {
      const { logCall, log } = okLog();
      const find = vi.fn();
      const { status, body } = await callFind({ log, find }, args);
      expect(status).toBe(200);
      expect(body.result).toEqual({ content: [{ type: "text", text: message }], isError: true });
      expect(logCall).not.toHaveBeenCalled();
      expect(find).not.toHaveBeenCalled();
    }
  });

  it("reports a failed search without logging the words", async () => {
    const error = Object.assign(new Error(`OpenAlex 503 Service Unavailable for ${searchUrl(ABOUT)}`), { status: 503 });
    const { body } = await callFind({ log: okLog().log, find: vi.fn().mockRejectedValue(error) }, { about: ABOUT });
    expect(body.result).toEqual({ content: [{ type: "text", text: "The paper search didn't answer just now. Try again in a minute." }], isError: true });
    const logged = quiet.mock.calls.flat().join(" ");
    expect(logged).toContain("503");
    expect(logged).not.toMatch(/intercoder|reliability/);
  });

  it("answers an unknown tool with a JSON-RPC error", async () => {
    const { body } = await rpc({ log: okLog().log, find: vi.fn() }, "tools/call", { name: "record_work", arguments: {} });
    expect(body.error.code).toBe(-32602);
    expect(body.error.message).toContain("Unknown tool: record_work");
  });

  it("refuses GET and every other method with 405, and logs nothing", async () => {
    const { logCall, log } = okLog();
    const { url, close } = await serve(createHandler({ log, find: vi.fn() }));
    try {
      for (const method of ["GET", "DELETE", "PUT"]) {
        const res = await fetch(url, { method, headers: { accept: "text/event-stream" } });
        expect(res.status).toBe(405);
        expect(res.headers.get("allow")).toBe("POST");
        const body = await res.json();
        expect(body.error.message).toContain("Add https://afterword.fyi/mcp to Claude or ChatGPT as a custom connector.");
      }
    } finally {
      await close();
    }
    expect(logCall).not.toHaveBeenCalled();
  });
});

describe("call log in Postgres", () => {
  function fakeSql(calls = 0) {
    const queries = [];
    const sql = async (strings, ...values) => {
      const text = strings.join("?").replace(/\s+/g, " ").trim();
      queries.push({ text, values });
      return text.startsWith("select") ? [{ calls }] : [];
    };
    return { sql, queries };
  }

  it("deletes rows older than 15 days, counts the last hour for this caller's hash, then logs the call", async () => {
    const { sql, queries } = fakeSql(3);
    expect(await createCallLog(sql).logCall({ tool: "find_papers", caller: IP })).toEqual({ limited: false });
    expect(queries.map((q) => q.text)).toEqual([
      "delete from mcp_calls where ts < now() - interval '15 days'",
      "select count(*)::int as calls from mcp_calls where caller_hash = ? and ts > now() - interval '1 hour'",
      "insert into mcp_calls (tool, caller_hash) values (?, ?)",
    ]);
    expect(queries[1].values).toEqual([hash(IP)]);
    expect(queries[2].values).toEqual(["find_papers", hash(IP)]);
    expect(JSON.stringify(queries)).not.toContain(IP);
  });

  it("stores a ChatGPT user id only as a hash", async () => {
    const { sql, queries } = fakeSql(0);
    await createCallLog(sql).logCall({ tool: "find_papers", caller: `openai:${SUBJECT}` });
    expect(queries[2].values).toEqual(["find_papers", hash(`openai:${SUBJECT}`)]);
    expect(JSON.stringify(queries)).not.toContain(SUBJECT);
  });

  it(`limits from the ${CALLS_PER_HOUR + 1}st call in an hour`, async () => {
    expect(await createCallLog(fakeSql(CALLS_PER_HOUR - 1).sql).logCall({ tool: "find_papers", caller: IP })).toEqual({ limited: false });
    expect(await createCallLog(fakeSql(CALLS_PER_HOUR).sql).logCall({ tool: "find_papers", caller: IP })).toEqual({ limited: true });
  });
});

describe("routing, storage and copy", () => {
  it("vercel.json rewrites /mcp to the function", () => {
    const { rewrites } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
    expect(rewrites).toContainEqual({ source: "/mcp", destination: "/api/mcp" });
  });

  it("the migration stores the tool, the caller's hash and the time, and nothing else", () => {
    const sql = readFileSync(new URL("../db/migrations/007_mcp_calls.sql", import.meta.url), "utf8");
    const code = sql.replace(/--.*$/gm, "");
    expect(code).toMatch(/create table if not exists mcp_calls \(/);
    expect(code).not.toMatch(/\b(drop|alter|truncate|delete|update)\b/i);
    const columns = [...code.matchAll(/^ {2}(\w+) /gm)].map((m) => m[1]);
    expect(columns).toEqual(["id", "tool", "caller_hash", "ts"]);
  });

  it("shows the way in on /account and on author pages, without the word free", () => {
    expect(CONNECTOR_NOTE).toBe("Use Afterword in Claude or ChatGPT: add https://afterword.fyi/mcp as a custom connector.");
    const account = renderAccountPage({
      email: "ann@umn.edu",
      account: { unsubscribed_at: null },
      follows: [],
      next: nextBriefing(TODAY),
    });
    expect(account).toContain(`<p class="next">${CONNECTOR_NOTE}</p>`);
    const { pages } = buildAuthorPages({ ...DATA, ideas: {} });
    expect(pages[0].html).toContain(`<a href="/privacy">Privacy</a></p><p>${CONNECTOR_NOTE}</p></div></footer>`);
    for (const html of [account, pages[0].html]) expect(html).not.toMatch(/\bfree\b/i);
  });

  it("the privacy page covers the connector, and names OpenAI only when it re-ranks", () => {
    const off = renderPrivacyPage();
    expect(off).toContain(
      "If you use Afterword in Claude or ChatGPT, up to ten words of each request your assistant sends go to OpenAlex as a search. We don’t keep the request. To limit use and count returning users, we keep only the time and a one-way hash of where it came from, for 15 days: the IP address, or from ChatGPT, the anonymous user ID ChatGPT sends.",
    );
    expect(off).not.toContain("for a day.</p>\n<p>Before a page");
    const on = renderPrivacyPage({ connectorRerank: true });
    expect(on).toContain("go to OpenAlex as a search, and the whole request goes to OpenAI to sort the results. We don’t keep the request.");
    for (const html of [off, on]) {
      expect(html).toContain("<strong>OpenAlex</strong> receives the search words described above, never your email address.");
      expect(html).not.toMatch(/\bfree\b/i);
    }
  });
});
