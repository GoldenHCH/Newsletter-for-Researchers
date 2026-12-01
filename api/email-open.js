import { neon } from "@neondatabase/serverless";
import links from "../email-links.json" with { type: "json" };
import { emailTokenId, trackLater } from "../src/analytics.js";
import { emailTarget } from "../src/emailLinks.js";
import { paperId } from "./open.js";

// The link around each idea's paper in a weekly email is /e/<token>/<n>;
// vercel.json rewrites that here. <token> is random per reader per send and n
// counts the ideas down the email from 1. Log the open, then send the reader
// to the paper. The destination comes from the deployed email-links.json
// (written by scripts/send.js: tokens, positions, kinds and paper URLs, no
// reader data), never from the request, so this can't be used as an open
// redirect. Stored: the token, the idea's kind (now, history or followed,
// and whether it was a fallback), its position and the paper (the table
// stamps the time); no IP, no user agent, no cookie. Golden joins tokens to
// readers with the local sends/<date>/readers.json.
// Only GET counts: HEAD from link checkers and previewers redirects the same way
// but isn't logged. A failed or slow insert never blocks the redirect.
//
// Each counted open also sends briefing_link_clicked to PostHog
// (docs/analytics/events.md) under the token's own id, email:<token>, with
// the kind, fallback and position: no paper, no reader. scripts/send.js
// aliased that id to the reader when it wrote the email, so PostHog puts the
// click on their person. It is sent without waiting.

const POSITION = /^[1-9]$/;
const INSERT_TIMEOUT_MS = 1500;

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`email_clicks insert timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function logEmailOpen({ token, kind, fallback, position, url }, { env = process.env, connect = neon } = {}) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const sql = connect(env.DATABASE_URL);
  await withTimeout(
    sql`insert into email_clicks (token, kind, fallback, position, paper) values (${token}, ${kind}, ${fallback}, ${position}, ${paperId(url)})`,
    INSERT_TIMEOUT_MS,
  );
}

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader("Location", location);
  // Every open must reach the function, so the redirect is never cached.
  res.setHeader("Cache-Control", "no-store");
  res.end();
}

export function createHandler({ map = links, log = logEmailOpen, analytics = trackLater } = {}) {
  return async function handler(req, res) {
    const token = String(req.query?.t ?? "");
    const n = String(req.query?.n ?? "");
    const link = POSITION.test(n) ? emailTarget(token, Number(n), map) : null;
    if (!link) return redirect(res, "/about");
    if ((req.method ?? "GET") === "GET") {
      try {
        await log({ token, kind: link.kind, fallback: link.fallback, position: link.position, url: link.url });
      } catch (err) {
        console.error(`[email-open] ${token}/${n}: ${err.message}`);
      }
      try {
        analytics({ distinctId: emailTokenId(token), event: "briefing_link_clicked", properties: { kind: link.kind, fallback: Boolean(link.fallback), position: link.position } });
      } catch (err) {
        console.error(`[email-open] analytics: ${err.message}`);
      }
    }
    return redirect(res, link.url);
  };
}

export default createHandler();
