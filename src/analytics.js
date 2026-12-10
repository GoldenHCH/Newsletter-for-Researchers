import crypto from "node:crypto";
import { PostHog } from "posthog-node";

// Product analytics: PostHog, project "Afterword". Every event the product
// sends is listed in docs/analytics/events.md, and every product change adds
// or updates its events there and here (see CLAUDE.md, "Product analytics").
// Events are keyed by the reader's user id as the server holds it: the
// Firebase uid, which every Neon id is resolved to (src/identity.js), so the
// app's events and the server's land on one PostHog person. No email, IP,
// note text, search words or paper DOIs go to PostHog. Without
// POSTHOG_PROJECT_TOKEN (tests, local runs) nothing is sent.
//
// Vercel Functions can freeze once the response is sent, so the client is
// shared across invocations and each capture is flushed, within
// FLUSH_TIMEOUT_MS. trackLater hands that flush to Vercel's waitUntil and
// returns at once, so a tool call or a redirect never waits on PostHog.
// Analytics never fails or blocks what the reader did.

const FLUSH_TIMEOUT_MS = 2000;
let shared = null;

export function posthogClient(env = process.env) {
  const token = env.POSTHOG_PROJECT_TOKEN?.trim();
  if (!token) return null;
  shared ??= new PostHog(token, { host: env.POSTHOG_HOST?.trim() || undefined, flushAt: 1, flushInterval: 0 });
  return shared;
}

// One event per new account row. flow: "follow" (following papers, /start)
// or "signin" (the sign-in form or the connector's consent page).
export function signupEvent({ userId, flow, paperCount, invited, pageRequest }) {
  return {
    distinctId: userId,
    event: "signed_up",
    properties: {
      flow,
      paper_count: paperCount,
      invited: Boolean(invited),
      page_request: Boolean(pageRequest),
    },
  };
}

// One connector tool call (api/mcp.js). outcome: ok, tool_error (bad
// input, no such note), limited, paused, signin_required or unavailable.
// client: the app as src/oauth.js clientLabel names it (null signed out);
// assistant: whose network a signed-out call came from (src/callers.js).
// props: the tool's counts and flags, never its arguments. A signed-out call
// has no reader, so it is anonymous.
export function connectorToolEvent({ userId, tool, outcome, client = null, assistant = null, props = {} }) {
  const properties = { tool, outcome, signed_in: Boolean(userId), client, assistant, ...props };
  return userId ? { distinctId: userId, event: "connector_tool_called", properties } : anonymousEvent("connector_tool_called", properties);
}

// The vet card's events (docs/designs/vet-card.md, "Events"). Each builder
// takes only the fields its event carries, checks every value against its
// list, and gives null for a missing reader or a value off the list, so an
// event is never sent with anything else in it: no paper text, quotes, note
// text, report text, arXiv ids or addresses. track() sends nothing for null.
//   origin  how a vet_paper call found its paper: "direct", "search" (in the
//           reader's find_papers results in the last day) or "card" (a paper
//           the reader was emailed a card for).
//   source  how the card came about: "connector" (vet_paper), "seeded" and
//           "weekly_email" (scripts/vet-send.js emails), "whatsapp" (built by
//           the script for Golden to paste).
//   reason  why a vet ended without a card: src/vet.js's reasons, plus
//           "no_version" when arXiv didn't say which version it served.
export const VET_ORIGINS = Object.freeze(["direct", "search", "card"]);
export const VET_SOURCES = Object.freeze(["connector", "seeded", "weekly_email", "whatsapp"]);
export const VET_EMAILED_SOURCES = Object.freeze(["seeded", "weekly_email"]);
export const VET_REASONS = Object.freeze([
  "bad_id",
  "no_html",
  "withdrawn",
  "no_version",
  "fetch_failed",
  "no_key",
  "model_timeout",
  "model_overloaded",
  "model_refused",
  "model_error",
  "bad_output",
  "too_few_quotes",
]);

const oneOf = (list, value) => typeof value === "string" && list.includes(value);
const readerId = (userId) => (typeof userId === "string" && userId ? userId : null);
const vetEvent = (userId, event, properties) => (readerId(userId) ? { distinctId: userId, event, properties } : null);

// The reader called vet_paper with an arXiv paper (before the daily cap
// check for a new card, so a capped call still counts).
export function vetPaperCalledEvent({ userId, origin } = {}) {
  if (!oneOf(VET_ORIGINS, origin)) return null;
  return vetEvent(userId, "vet_paper_called", { origin });
}

// A vet ended: shown true with a card, false with the reason there is none.
export function vetCardBuiltEvent({ userId, source, shown, reason } = {}) {
  if (!oneOf(VET_SOURCES, source) || typeof shown !== "boolean") return null;
  if (shown) return vetEvent(userId, "vet_card_built", { source, shown });
  if (!oneOf(VET_REASONS, reason)) return null;
  return vetEvent(userId, "vet_card_built", { source, shown, reason });
}

// Resend accepted a card email. Only the two emailed sources.
export function vetCardEmailedEvent({ userId, source } = {}) {
  if (!oneOf(VET_EMAILED_SOURCES, source)) return null;
  return vetEvent(userId, "vet_card_emailed", { source });
}

// The card page loaded in a browser (its own script's same-site post).
export function vetCardOpenedEvent({ userId, source } = {}) {
  if (!oneOf(VET_SOURCES, source)) return null;
  return vetEvent(userId, "vet_card_opened", { source });
}

// A "Something on this card is wrong" report was stored.
export function vetCardWrongReportedEvent({ userId, source } = {}) {
  if (!oneOf(VET_SOURCES, source)) return null;
  return vetEvent(userId, "vet_card_wrong_reported", { source });
}

// The reader turned off card emails from a card's stop link.
export function vetCardEmailStoppedEvent({ userId, source } = {}) {
  if (!oneOf(VET_SOURCES, source)) return null;
  return vetEvent(userId, "vet_card_email_stopped", { source });
}

// PostHog's MCP Analytics view (posthog.com/docs/mcp-analytics) reads
// $mcp_* events whose $mcp_source is "posthog_mcp_analytics". api/mcp.js
// sends them by hand, in the shape PostHog's SDKs use, beside
// connector_tool_called: $mcp_initialize per handshake, $mcp_tools_list per
// listing, $mcp_tool_call per call. They carry the tool, timing, outcome and
// the calling app, never $mcp_parameters, $mcp_response or $mcp_intent: those
// hold the reader's words. The connector is stateless, so every request is
// its own MCP session (ses_<uuid>); a signed-out request is keyed by that
// session id and makes no person.
export const MCP_SERVER = { name: "afterword", version: "0.2.0" };
const MCP_SOURCE = "posthog_mcp_analytics";
// A failed call's error type and message: one fixed line per outcome, never
// the tool's own text (it can carry an invite link or the reader's words).
const MCP_ERRORS = {
  tool_error: ["validation", "The tool refused its input or found no such note."],
  limited: ["rate_limited", "A call or note limit was reached."],
  paused: ["permission", "The reader has paused saving notes from the daily sync."],
  signin_required: ["permission", "This tool needs the reader's Afterword account."],
  plan_required: ["permission", "This tool is part of Afterword Plus."],
  unavailable: ["internal", "A store or search behind the tool was unavailable."],
};

// The calling app as MCP Analytics groups it. client: { name, version,
// protocolVersion }, each already cleaned by mcpClientInfo.
function mcpClientProps(client = {}) {
  const props = {};
  if (client.name) props.$mcp_client_name = client.name;
  if (client.version) props.$mcp_client_version = client.version;
  if (client.protocolVersion) props.$mcp_protocol_version = client.protocolVersion;
  return props;
}

function mcpEvent(event, { userId, sessionId, client, properties }) {
  const props = { $mcp_source: MCP_SOURCE, $mcp_server_name: MCP_SERVER.name, $mcp_server_version: MCP_SERVER.version, $session_id: sessionId, ...mcpClientProps(client), ...properties };
  return userId ? { distinctId: userId, event, properties: props } : { distinctId: sessionId, event, properties: { ...props, $process_person_profile: false } };
}

export const mcpSessionId = () => `ses_${crypto.randomUUID()}`;

// A string from a client, cut to n characters with control characters out,
// or null.
const clientText = (value, n) => {
  const s = typeof value === "string" ? value.replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, n) : "";
  return s || null;
};

// Which app is calling, from what the request itself says: the 2025
// handshake's params.clientInfo, the 2026-07-28 request's _meta, or else the
// product token of the User-Agent ("claude-code/2.1" → "claude-code"), never
// the rest of it. fallback names the app when nothing else does (a CIMD
// client's host, like "claude.ai").
export function mcpClientInfo({ body, userAgent, fallback = null } = {}) {
  const meta = body?.params?._meta ?? {};
  const info = body?.method === "initialize" ? body.params?.clientInfo : meta["io.modelcontextprotocol/clientInfo"];
  const protocolVersion = body?.method === "initialize" ? body.params?.protocolVersion : meta["io.modelcontextprotocol/protocolVersion"];
  const agent = clientText(userAgent, 200)?.match(/^[A-Za-z][\w.-]{0,63}/)?.[0];
  return {
    name: clientText(info?.name, 100) ?? fallback ?? agent ?? null,
    version: clientText(info?.version, 40),
    protocolVersion: clientText(protocolVersion, 20),
  };
}

export function mcpInitializeEvent({ userId, sessionId, client }) {
  return mcpEvent("$mcp_initialize", { userId, sessionId, client, properties: {} });
}

export function mcpToolsListEvent({ userId, sessionId, client, tools }) {
  return mcpEvent("$mcp_tools_list", { userId, sessionId, client, properties: { $mcp_listed_tool_names: tools } });
}

// outcome as connectorToolEvent names it; label: src/oauth.js clientLabel.
export function mcpToolCallEvent({ userId, sessionId, client, tool, outcome, durationMs, label = null }) {
  const [type, message] = MCP_ERRORS[outcome] ?? (outcome === "ok" ? [] : ["internal", "The call failed."]);
  const properties = {
    $mcp_tool_name: tool,
    $mcp_resource_name: tool,
    $mcp_is_error: outcome !== "ok",
    $mcp_duration_ms: Math.max(0, Math.round(durationMs)),
    ...(type ? { $mcp_error_type: type, $mcp_error_message: message } : {}),
    outcome,
    signed_in: Boolean(userId),
    client: label,
  };
  return mcpEvent("$mcp_tool_call", { userId, sessionId, client, properties });
}

// Send one event and flush it. Use this for any new server-side event:
// track({ distinctId: userId, event: "thing_done", properties: { ... } }).
export async function track(event, { client = posthogClient(), timeoutMs = FLUSH_TIMEOUT_MS } = {}) {
  if (!client || !event?.distinctId || !event?.event) return;
  return flushed(client, () => client.capture(event), timeoutMs);
}

// Runs one client call and flushes it, giving up after timeoutMs. Errors are
// logged, never thrown.
async function flushed(client, call, timeoutMs) {
  let timer;
  try {
    call();
    await Promise.race([
      client.flush(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("flush timed out")), timeoutMs);
      }),
    ]);
  } catch (err) {
    console.error(`[analytics] ${err.message}`);
  } finally {
    clearTimeout(timer);
  }
}

export async function trackSignup(details, options) {
  if (!details?.userId) return;
  return track(signupEvent(details), options);
}

// Vercel's per-request context, as @vercel/functions getContext reads it.
// Outside Vercel (tests, scripts) there is none, and the promise just runs.
const REQUEST_CONTEXT = Symbol.for("@vercel/request-context");
export function background(promise) {
  try {
    globalThis[REQUEST_CONTEXT]?.get?.()?.waitUntil?.(promise);
  } catch {
    // No waitUntil: the promise still runs, it may just be cut short.
  }
  return promise;
}

// track() without waiting: for events sent from a request whose answer
// shouldn't wait on PostHog. Returns the promise, for tests.
export function trackLater(event, options) {
  return background(track(event, options));
}

// An event with no reader behind it (a signed-out connector call, a /start
// search): a random id each time, and no PostHog person made for it.
export function anonymousEvent(event, properties = {}) {
  return { distinctId: crypto.randomUUID(), event, properties: { ...properties, $process_person_profile: false } };
}

// Joins another id to the reader's person, so events sent under it count as
// theirs. The weekly email's link token is one: api/email-open.js knows only
// the token, never the reader.
export async function alias({ userId, alias: other }, { client = posthogClient(), timeoutMs = FLUSH_TIMEOUT_MS } = {}) {
  if (!client || !userId || !other) return;
  return flushed(client, () => client.alias({ distinctId: userId, alias: other }), timeoutMs);
}

// The distinct id a weekly email's link clicks are sent under.
export const emailTokenId = (token) => `email:${token}`;
