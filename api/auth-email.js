import { codeEmail, sendWithResend, verifyNeonWebhook } from "../src/authEmail.js";

// Neon Auth webhook (send.otp). Configure it in Neon: Auth → Webhooks, URL
// https://afterword.fyi/api/auth-email, event send.otp. Neon then skips its
// shared-sender email and we send the code through Resend. A non-2xx answer
// makes Neon retry (up to 3 tries in 15s) and then fail the sign-in, so the
// reader sees "Couldn't send" instead of waiting for an email that never comes.

async function readRaw(req) {
  if (typeof req.rawBody === "string") return req.rawBody;
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

export function createHandler({ verify = verifyNeonWebhook, deliver = sendWithResend } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") return reply(res, 405, { error: "method_not_allowed" });
    let payload;
    try {
      payload = await verify(await readRaw(req), req.headers);
    } catch (err) {
      console.error(`[auth-email] rejected: ${err.message}`);
      return reply(res, 401, { error: "invalid_signature" });
    }
    if (payload.event_type !== "send.otp") return reply(res, 200, { ignored: payload.event_type });

    const to = payload.user?.email ?? payload.event_data?.email;
    const code = payload.event_data?.otp_code;
    if (!to || !/^\d{6}$/.test(String(code))) {
      console.error(`[auth-email] ${payload.event_id}: missing recipient or code`);
      return reply(res, 400, { error: "bad_payload" });
    }
    try {
      const email = codeEmail({ code: String(code), expiresAt: payload.event_data.expires_at });
      await deliver({ to, ...email, idempotencyKey: payload.event_id });
    } catch (err) {
      console.error(`[auth-email] ${payload.event_id}: ${err.message}`);
      return reply(res, 502, { error: "send_failed" });
    }
    return reply(res, 200, { sent: true });
  };
}

export default createHandler();
