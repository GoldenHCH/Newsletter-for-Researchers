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
