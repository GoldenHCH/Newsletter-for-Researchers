import crypto from "node:crypto";
import { escapeHtml } from "./site.js";

// Neon Auth calls our webhook for send.otp and skips its own email, so the
// code goes out from afterword.fyi through Resend with our copy (Design Spec
// Issue 6, revised 2026-10-19). Neon signs each delivery with Ed25519 as a
// detached JWS; the public key is in <NEON_AUTH_URL>/.well-known/jwks.json.

const MAX_AGE_MS = 5 * 60 * 1000;
const keys = new Map();

async function publicKey(kid, baseUrl, fetchImpl) {
  if (!keys.has(kid)) {
    const res = await fetchImpl(`${baseUrl}/.well-known/jwks.json`);
    if (!res.ok) throw new Error(`JWKS fetch failed: ${res.status}`);
    for (const jwk of (await res.json()).keys ?? []) {
      keys.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: "jwk" }));
    }
  }
  const key = keys.get(kid);
  if (!key) throw new Error(`Unknown signing key ${kid}`);
  return key;
}

export async function verifyNeonWebhook(rawBody, headers, { baseUrl = process.env.NEON_AUTH_URL, fetchImpl = fetch, now = Date.now() } = {}) {
  const signature = headers["x-neon-signature"];
  const kid = headers["x-neon-signature-kid"];
  const timestamp = headers["x-neon-timestamp"];
  if (!signature || !kid || !timestamp) throw new Error("Missing Neon signature headers");
  if (Math.abs(now - Number(timestamp)) > MAX_AGE_MS) throw new Error("Stale webhook timestamp");

  const [headerB64, detached, signatureB64] = String(signature).split(".");
  if (detached !== "" || !headerB64 || !signatureB64) throw new Error("Expected a detached JWS");
  const payloadB64 = Buffer.from(`${timestamp}.${Buffer.from(rawBody, "utf8").toString("base64url")}`, "utf8").toString("base64url");
  const valid = crypto.verify(
    null,
    Buffer.from(`${headerB64}.${payloadB64}`),
    await publicKey(kid, baseUrl, fetchImpl),
    Buffer.from(signatureB64, "base64url")
  );
  if (!valid) throw new Error("Invalid webhook signature");
  return JSON.parse(rawBody);
}

export function codeEmail({ code, expiresAt, now = Date.now() }) {
  const minutes = Math.max(1, Math.round((Date.parse(expiresAt) - now) / 60000)) || 5;
  const sentence = `Your Afterword code is ${code}. It works for ${minutes} minutes.`;
  const subject = `Your Afterword code: ${code}`;
  const text = `${sentence}\n\nDidn't ask for this? Ignore it.\n\nAfterword · afterword.fyi\n`;
  // DESIGN.md email rules: light tokens only, Georgia titles, Arial body,
  // 3px red top rule, no images.
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#FAFBFC">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAFBFC"><tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-top:3px solid #C4343F">
<tr><td style="padding:24px;font:400 17px/26px Arial,Helvetica,sans-serif;color:#1A1F27">
<p style="margin:0;font:bold 19px/25px Georgia,serif">Afterword</p>
<p style="margin:16px 0 0">Your Afterword code is below. It works for ${minutes} minutes.</p>
<p style="margin:12px 0 0;font:bold 32px/40px Georgia,serif;letter-spacing:4px;color:#1A1F27">${escapeHtml(code)}</p>
<p style="margin:16px 0 0;font-size:15px;line-height:22px;color:#556070">Didn’t ask for this? Ignore it.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

// headers (optional): extra email headers, such as List-Unsubscribe for the
// card email (src/vetEmail.js). Left out of the request when not given, so
// the sign-in code and the other callers send exactly what they did before.
export async function sendWithResend({ to, subject, text, html, idempotencyKey, headers }, { env = process.env, fetchImpl = fetch } = {}) {
  if (!env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not set");
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify({
      from: env.EMAIL_FROM || "Afterword <codes@afterword.fyi>",
      to: [to],
      subject,
      text,
      html,
      ...(headers && Object.keys(headers).length ? { headers } : {}),
    }),
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
