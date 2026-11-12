import net from "node:net";
import { CALLS_PER_HOUR } from "./connector.js";

// Who is calling the connector (api/mcp.js), for the hourly limit and the
// Phase 1 count. Claude.ai, Claude Desktop, ChatGPT and Cursor call from their
// own servers, so many readers share a few addresses. ChatGPT also sends an
// anonymized user id in _meta["openai/subject"]; it counts as the caller only
// when the request really comes from OpenAI's published addresses, because
// anywhere else it is just a string the client typed, and a client that made
// up a new one for every call would never be limited. Every call also counts
// against its IP, with a higher cap for the known assistant ranges, so the id
// can only narrow a bucket, never escape one.

export const OPENAI_RANGES_URL = "https://openai.com/chatgpt-connectors.json";
export const CURSOR_RANGES_URL = "https://cursor.com/oauth/mcp-client-ip-ranges.json";
// Claude's hosted apps call connectors from this range (Claude connector docs,
// "Network reference").
export const ANTHROPIC_RANGES = ["160.79.104.0/21"];
export const ASSISTANT_CALLS_PER_HOUR = 100; // one assistant address serves many readers
export const RANGES_TTL_MS = 24 * 3600 * 1000;
export const RANGES_RETRY_MS = 5 * 60 * 1000;
const RANGES_TIMEOUT_MS = 3000;
const SUBJECT = /^[\x21-\x7e]{1,200}$/;

const ipType = (ip) => (net.isIPv4(ip) ? "ipv4" : net.isIPv6(ip) ? "ipv6" : null);

// A BlockList (Node's CIDR matcher) from "a.b.c.d/n" strings; bad ones are skipped.
export function blockList(cidrs) {
  const list = new net.BlockList();
  for (const cidr of cidrs ?? []) {
    const [addr, bits] = String(cidr).split("/");
    const type = ipType(addr);
    const prefix = bits === undefined ? (type === "ipv4" ? 32 : 128) : Number(bits);
    if (type && Number.isInteger(prefix) && prefix >= 0) list.addSubnet(addr, prefix, type);
  }
  return list;
}

export function inRanges(list, ip) {
  const type = ipType(ip);
  return Boolean(type && list?.check(ip, type));
}

// OpenAI's file: { creationTime, prefixes: [{ ipv4Prefix: "…/n" } | { ipv6Prefix: "…/n" }] }.
export function parseRanges(json) {
  return (json?.prefixes ?? []).map((p) => p?.ipv4Prefix ?? p?.ipv6Prefix).filter((s) => typeof s === "string");
}

// Cursor's file: { client_ip_ranges: ["a.b.c.d/n", …] }.
export function parseCursorRanges(json) {
  return (json?.client_ip_ranges ?? []).filter((s) => typeof s === "string");
}

// Published addresses, fetched once a day and kept in memory. While the list
// can't be fetched, the last good one stays in use; with none yet, no address
// is trusted. OpenAI subjects therefore cannot escape an IP bucket on failure.
export function createRangeSource({ fetchImpl = fetch, now = Date.now, url = OPENAI_RANGES_URL, parse = parseRanges, name = "OpenAI" } = {}) {
  let cached = null;
  return async function publishedRanges() {
    if (cached && now() < cached.until) return cached.list;
    try {
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(RANGES_TIMEOUT_MS) });
      if (!res.ok) throw Object.assign(new Error(`${name} IP list ${res.status}`), { status: res.status });
      const cidrs = parse(await res.json());
      if (!cidrs.length) throw new Error(`${name} IP list is empty`);
      cached = { list: blockList(cidrs), until: now() + RANGES_TTL_MS };
    } catch (err) {
      console.error(`[mcp] ${name} IP list unavailable (${err.status ?? err.name}); ${cached ? "using the last list" : "addresses are not trusted"} until it loads`);
      cached = { list: cached?.list ?? blockList([]), until: now() + RANGES_RETRY_MS };
    }
    return cached.list;
  };
}

export function createCursorRangeSource(options = {}) {
  return createRangeSource({ ...options, url: CURSOR_RANGES_URL, parse: parseCursorRanges, name: "Cursor" });
}

const anthropic = blockList(ANTHROPIC_RANGES);
const openai = createRangeSource();
const cursor = createCursorRangeSource();
export function defaultRanges(source = openai, cursorSource = cursor) {
  return async () => {
    const [openaiList, cursorList] = await Promise.all([source(), cursorSource()]);
    return { openai: openaiList, anthropic, cursor: cursorList };
  };
}

// The caller and its two caps. caller is the ChatGPT id (from OpenAI's
// addresses only) or the IP. A shared assistant address gets the higher cap;
// when the caller is that address, so does the caller.
export function identify(meta, ip, ranges) {
  const fromOpenAi = inRanges(ranges.openai, ip);
  const assistant = fromOpenAi ? "openai" : inRanges(ranges.anthropic, ip) ? "anthropic" : inRanges(ranges.cursor, ip) ? "cursor" : null;
  const subject = meta?.["openai/subject"];
  const caller = fromOpenAi && typeof subject === "string" && SUBJECT.test(subject) ? `openai:${subject}` : ip;
  const ipLimit = assistant ? ASSISTANT_CALLS_PER_HOUR : CALLS_PER_HOUR;
  return { caller, ip, assistant, callerLimit: caller === ip ? ipLimit : CALLS_PER_HOUR, ipLimit };
}
