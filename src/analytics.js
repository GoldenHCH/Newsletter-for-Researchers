import { PostHog } from "posthog-node";

// Product analytics: PostHog, project "Afterword". Every event the product
// sends is listed in docs/analytics/events.md, and every product change adds
// or updates its events there and here (see CLAUDE.md, "Product analytics").
// Events are keyed by the Neon Auth user ID. No email, IP, note text or paper
// DOIs go to PostHog. Without POSTHOG_PROJECT_TOKEN (tests, local runs)
// nothing is sent.
//
// Vercel Functions can freeze once the response is sent, so the client is
// shared across invocations and each capture is flushed before returning,
// within FLUSH_TIMEOUT_MS. Analytics never fails or blocks a sign-up.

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

// Send one event and flush it. Use this for any new server-side event:
// track({ distinctId: userId, event: "thing_done", properties: { ... } }).
export async function track(event, { client = posthogClient(), timeoutMs = FLUSH_TIMEOUT_MS } = {}) {
  if (!client || !event?.distinctId || !event?.event) return;
  let timer;
  try {
    client.capture(event);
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
