import { PostHog } from "posthog-node";

// Product analytics: PostHog, project "Afterword". Only sign-ups are tracked,
// from the server (api/verify.js), keyed by the Neon Auth user ID. No email,
// IP or paper DOIs go to PostHog. Without POSTHOG_PROJECT_TOKEN (tests, local
// runs) nothing is sent.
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

export async function trackSignup(details, { client = posthogClient(), timeoutMs = FLUSH_TIMEOUT_MS } = {}) {
  if (!client || !details?.userId) return;
  let timer;
  try {
    client.capture(signupEvent(details));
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
