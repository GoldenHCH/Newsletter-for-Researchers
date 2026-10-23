import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from "@modelcontextprotocol/sdk/types.js";
import { clientIp, send } from "../src/accounts.js";
import { ABOUT_MAX, ABOUT_MIN, CALLS_PER_HOUR, RESULTS, checkAbout, defaultCallLog, findPapers, formatPapers, withTimeout } from "../src/connector.js";

// /mcp (vercel.json rewrites it here): Afterword as a remote MCP connector for
// Claude and ChatGPT, Phase 0 of docs/designs/reader-work-connector.md. One
// tool, find_papers, with no sign-in (src/connector.js does the search).
// Stateless Streamable HTTP: a new server and transport for every POST, JSON
// responses, no session id. GET (the optional event stream) and every other
// method get 405, which the MCP spec allows.
//
// This uses the low-level Server, not McpServer: McpServer drops
// securitySchemes from the tool, and ChatGPT reads it there (with
// _meta.securitySchemes as the older mirror). It also lets a bad `about` come
// back as a tool error in plain words instead of a schema dump.
// Each find_papers call is logged before the search, for the limit of 20 an
// hour per caller. A failed or slow log never blocks the search.
//
// The caller is the IP, except from ChatGPT: it calls from OpenAI's servers,
// so every ChatGPT user shares a few IPs, and it sends an anonymized user id
// (_meta["openai/subject"]) for rate limiting instead. Claude.ai and Claude
// Desktop also call from Anthropic's servers but send no such id, so their
// users still share Anthropic's IPs until Phase 1 adds sign-in.

const NOAUTH = [{ type: "noauth" }];
const LOG_TIMEOUT_MS = 1500;
const SUBJECT = /^[\x21-\x7e]{1,200}$/;

export function callerOf(meta, ip) {
  const subject = meta?.["openai/subject"];
  return typeof subject === "string" && SUBJECT.test(subject) ? `openai:${subject}` : ip;
}

export const FIND_PAPERS = {
  name: "find_papers",
  title: "Find papers",
  description:
    `Find recent research papers for a problem the user is stuck on or a question they're asking. Use it when the user describes a research problem, a method question or a topic where published work would help. ` +
    `Write \`about\` as the problem's key concepts and methods in a short phrase, not the user's whole message: for example “intercoder reliability in qualitative thematic analysis of interviews”. ` +
    `Returns ${RESULTS} papers from OpenAlex published in the last three years, each with title, authors, year, DOI link and the start of its abstract. ` +
    `Then explain in your own words how each paper bears on the user's problem, and say that you've seen only the start of each abstract. ` +
    `Leave names, private details and secrets out of \`about\`: it is sent to outside services to find and sort papers.`,
  inputSchema: {
    type: "object",
    properties: {
      about: {
        type: "string",
        minLength: ABOUT_MIN,
        maxLength: ABOUT_MAX,
        description: "The research problem or question in plain words, built from its key concepts and methods",
      },
    },
    required: ["about"],
  },
  annotations: { readOnlyHint: true },
  securitySchemes: NOAUTH,
  _meta: { securitySchemes: NOAUTH },
};

const toolError = (text) => ({ content: [{ type: "text", text }], isError: true });

async function findPapersTool(args, { caller, log, find }) {
  const { about, error } = checkAbout(args?.about);
  if (error) return toolError(error);
  try {
    const { limited } = await withTimeout(log().logCall({ tool: FIND_PAPERS.name, caller }), LOG_TIMEOUT_MS, "call log");
    if (limited) {
      return toolError(`Afterword answers ${CALLS_PER_HOUR} paper searches an hour from one user or network address, and this one has used them. Try again in an hour.`);
    }
  } catch (err) {
    console.error(`[mcp] call log: ${err.message}`);
  }
  try {
    return { content: [{ type: "text", text: formatPapers(await find(about)) }] };
  } catch (err) {
    // Never err.message: getJson's carries the search URL, and so the words.
    console.error(`[mcp] find_papers: search failed (${err.status ?? err.name})`);
    return toolError("The paper search didn't answer just now. Try again in a minute.");
  }
}

export function createServer({ ip, log, find }) {
  const server = new Server({ name: "afterword", title: "Afterword", version: "0.1.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [FIND_PAPERS] }));
  server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
    if (params.name !== FIND_PAPERS.name) throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${params.name}`);
    return findPapersTool(params.arguments, { caller: callerOf(params._meta, ip), log, find });
  });
  return server;
}

const rpcError = (code, message) => ({ json: { jsonrpc: "2.0", error: { code, message }, id: null } });

export function createHandler({ log = () => defaultCallLog(), find = (about) => findPapers(about) } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      const message = "Method not allowed. Add https://afterword.fyi/mcp to Claude or ChatGPT as a custom connector.";
      return send(res, 405, { ...rpcError(-32000, message), headers: { Allow: "POST" } });
    }
    // Vercel has already parsed the JSON body, and throws here if it isn't JSON.
    let body;
    try {
      body = req.body;
    } catch {
      return send(res, 400, rpcError(-32700, "Parse error"));
    }
    const server = createServer({ ip: clientIp(req), log, find });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      console.error(`[mcp] ${err.message}`);
      if (!res.headersSent) send(res, 500, rpcError(-32603, "Internal server error"));
    }
  };
}

export default createHandler();
