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
