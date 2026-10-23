import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from "@modelcontextprotocol/sdk/types.js";
import { clientIp, send } from "../src/accounts.js";
import { defaultRanges, identify } from "../src/callers.js";
import { ABOUT_MAX, ABOUT_MIN, CALLS_PER_HOUR, RESULTS, checkAbout, defaultCallLog, findPapers, formatPapers, withTimeout } from "../src/connector.js";

// /mcp (vercel.json rewrites it here): Afterword as a remote MCP connector for
// Claude and ChatGPT, Phase 0 of docs/designs/reader-work-connector.md. One
// tool, find_papers, with no sign-in (src/connector.js does the search).
// Stateless Streamable HTTP: a new server and transport for every POST, JSON
// responses, no session id. GET (the optional event stream) and every other
// method get 405, which the MCP spec allows. A body holding several messages
// (a JSON-RPC batch) gets 400: this connector has one tool and no use for
// batches, and a batch would run every message before any was counted.
//
// This uses the low-level Server, not McpServer: McpServer drops
// securitySchemes from the tool, and ChatGPT reads it there (with
// _meta.securitySchemes as the older mirror). It also lets a bad `about` come
// back as a tool error in plain words instead of a schema dump.
//
// Each find_papers call is logged before the search, for the hourly limit
// (src/callers.js says who the caller is and what the caps are). A slow log
// lets the search through; a broken one (no DATABASE_URL, no mcp_calls table,
// bad credentials) does not, so a deploy without migration 007 is noticed at
// first use instead of counting nothing for two weeks.

const NOAUTH = [{ type: "noauth" }];
export const LOG_TIMEOUT_MS = 1500;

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
export const LIMITED = `Afterword answers ${CALLS_PER_HOUR} paper searches an hour from one user or network address, and this one has used them. Try again in an hour.`;
export const UNAVAILABLE = "The paper search isn't available just now. Try again in a few minutes.";

async function findPapersTool(args, { identity, log, find, logTimeoutMs }) {
  const { about, error } = checkAbout(args?.about);
  if (error) return toolError(error);
  try {
    const { limited } = await withTimeout(log().logCall({ tool: FIND_PAPERS.name, ...identity }), logTimeoutMs, "call log");
    if (limited) return toolError(LIMITED);
  } catch (err) {
    console.error(`[mcp] call log: ${err.message}`);
    if (err.code !== "TIMEOUT") return toolError(UNAVAILABLE);
  }
  try {
    return { content: [{ type: "text", text: formatPapers(await find(about)) }] };
  } catch (err) {
    // Never err.message: getJson's carries the search URL, and so the words.
    console.error(`[mcp] find_papers: search failed (${err.status ?? err.name})`);
    return toolError("The paper search didn't answer just now. Try again in a minute.");
  }
}

// Protocol-level problems (a client that accepts only JSON, an unsupported
// version) would otherwise pass in silence. Their messages name no request text.
const logProtocolError = (err) => console.error(`[mcp] protocol: ${String(err?.message ?? err).slice(0, 200)}`);

export function createServer({ ip, ranges, log, find, logTimeoutMs = LOG_TIMEOUT_MS }) {
  const server = new Server({ name: "afterword", title: "Afterword", version: "0.1.0" }, { capabilities: { tools: {} } });
  server.onerror = logProtocolError;
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [FIND_PAPERS] }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    if (params.name !== FIND_PAPERS.name) throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${params.name}`);
    const identity = identify(params._meta, ip, await ranges());
    return findPapersTool(params.arguments, { identity, log, find, logTimeoutMs });
  });
  return server;
}

const rpcError = (code, message) => ({ json: { jsonrpc: "2.0", error: { code, message }, id: null } });

export function createHandler({ log = () => defaultCallLog(), find = (about) => findPapers(about), ranges = defaultRanges(), logTimeoutMs = LOG_TIMEOUT_MS } = {}) {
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
    if (Array.isArray(body)) return send(res, 400, rpcError(-32600, "Invalid Request: send one JSON-RPC message per request, not a batch."));
    const server = createServer({ ip: clientIp(req), ranges, log, find, logTimeoutMs });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    transport.onerror = logProtocolError;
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
