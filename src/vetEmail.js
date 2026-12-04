import { sendWithResend } from "./authEmail.js";
import { escapeHtml } from "./site.js";
import { isVettable, parseArxivId } from "./vet.js";

// The card email (docs/designs/vet-card.md, "Current plan after CEO review",
// wave 1 item 5): one checked paper card, sent by hand by Golden with
// scripts/vet-send.js, linking to the card page at <site>/card/<token>. This
// file holds the email itself, its send, and the pure planning steps the
// script takes (which paper, which day, which result line), so each can be
// tested without Firestore, Resend or a model.
//
// The email is short on purpose: the paper, its claim, one checked quote, the
// line on the reader's work when there is one, and a link to the whole card.
// It says a model wrote the card and that each quote was checked against the
// paper, and it carries its own opt-out (the card page's /stop), since the
// weekly briefing's unsubscribe doesn't reach these (Eng Review, 1).

export const SITE_URL = "https://afterword.fyi";
// Its own sender, never the sign-in codes@ address (Eng Review, 2).
export const CARD_SENDER = "Afterword cards <cards@afterword.fyi>";
// A weekly run reads briefings built in this window.
export const BRIEFING_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
// vetPaper reasons after which the next arXiv paper in the briefing is tried.
export const FALLTHROUGH = new Set(["no_html", "withdrawn", "too_few_quotes", "no_version"]);

const SUBJECT_TITLE_MAX = 110;

const clip = (s, max) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

export function cardLinks(token, siteUrl = SITE_URL) {
  const base = `${String(siteUrl).replace(/\/+$/, "")}/card/${encodeURIComponent(token)}`;
  return { cardUrl: base, stopUrl: `${base}/stop` };
}

// → { subject, text, html }. relevance: the one line on the reader's work, or null.
export function cardEmail({ paper, relevance = null, cardUrl, stopUrl }) {
  const id = paper.version ? `${paper.arxivId}v${paper.version}` : paper.arxivId;
  const title = String(paper.title || id).replace(/\s+/g, " ").trim();
  const quote = (paper.quotes ?? [])[0] ?? null;
  const quoteLine = quote ? `“${quote.text}”${quote.section ? ` (${quote.section})` : ""}` : null;
  const modelLine = "A model wrote this card from the paper’s text, and each quote on it was checked word for word against the paper.";
  const stopLine = "Don’t want card emails?";

  const subject = `Your paper card: ${clip(title, SUBJECT_TITLE_MAX)}`;

  const text = [
    title,
    `arXiv:${id}`,
    "",
    `Claim: ${paper.claim}`,
    ...(quoteLine ? ["", quoteLine] : []),
    ...(relevance ? ["", `For your work: ${relevance}`] : []),
    "",
    `Read the card: ${cardUrl}`,
    "",
    modelLine,
    "",
    `${stopLine} Stop them here: ${stopUrl}`,
    "",
    "Afterword · afterword.fyi",
    "",
  ].join("\n");

  // DESIGN.md email rules: table-based, 600px, light tokens only, Georgia
  // titles, Arial body, 3px red top rule once, underlined ink links, no images.
  const muted = "font-size:15px;line-height:22px;color:#556070";
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#FAFBFC">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAFBFC"><tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-top:3px solid #C4343F">
<tr><td style="padding:24px;font:400 17px/26px Arial,Helvetica,sans-serif;color:#1A1F27">
<p style="margin:0;font:bold 19px/25px Georgia,serif">Afterword</p>
<p style="margin:16px 0 0;font:bold 21px/28px Georgia,serif">${escapeHtml(title)}</p>
<p style="margin:4px 0 0;${muted}">arXiv:${escapeHtml(id)}</p>
<p style="margin:16px 0 0"><strong>Claim:</strong> ${escapeHtml(paper.claim)}</p>
${quoteLine ? `<p style="margin:12px 0 0;padding-left:12px;border-left:1px solid #C7D5EA">${escapeHtml(quoteLine)}</p>\n` : ""}${relevance ? `<p style="margin:12px 0 0"><strong>For your work:</strong> ${escapeHtml(relevance)}</p>\n` : ""}<p style="margin:16px 0 0"><a href="${escapeHtml(cardUrl)}" style="color:#1C3A8E;text-decoration:underline">Read the card</a></p>
<p style="margin:16px 0 0;${muted}">${escapeHtml(modelLine)}</p>
<p style="margin:12px 0 0;${muted}">${escapeHtml(stopLine)} <a href="${escapeHtml(stopUrl)}" style="color:#1C3A8E;text-decoration:underline">Stop card emails</a></p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

// Sends one card email through Resend (src/authEmail.js) from the card
// sender; VET_EMAIL_FROM overrides it. List-Unsubscribe carries the stop page:
// a mail client that offers it opens the page, where the reader confirms. No
// List-Unsubscribe-Post (one-click): the /stop POST only accepts a form from
// the site itself, so a mail provider's one-click POST would be refused.
export async function sendCardEmail({ to, subject, text, html, idempotencyKey, stopUrl }, { env = process.env, fetchImpl = fetch } = {}) {
  const headers = stopUrl ? { "List-Unsubscribe": `<${stopUrl}>` } : undefined;
  return sendWithResend(
    { to, subject, text, html, idempotencyKey, headers },
    { env: { ...env, EMAIL_FROM: env.VET_EMAIL_FROM || CARD_SENDER }, fetchImpl },
  );
}

// ---------------------------------------------------------------------------
// Planning: pure steps of scripts/vet-send.js

// The send day, "YYYY-MM-DD" in UTC.
export const dayOf = (date) => new Date(date).toISOString().slice(0, 10);

// Resend's Idempotency-Key for a reader's card email that day: the same key
// on a rerun, so Resend sends at most one (it keeps a key for 24 hours).
export const emailKey = (uid, day) => `vet-card/${uid}/${day}`;

// What vetEmail/<uid>.sent[day] holds between "about to send" and "sent".
// A rerun that finds it sends the same card again under the same key.
const PENDING = /^pending:(.+)v(\d+)$/;
export const pendingMarker = (paper) => `pending:${paper.arxivId}v${paper.version}`;
export function parsePending(value) {
  const m = typeof value === "string" ? value.match(PENDING) : null;
  return m ? { arxivId: m[1], version: Number(m[2]) } : null;
}

const millis = (v) => (typeof v?.toMillis === "function" ? v.toMillis() : v instanceof Date ? v.getTime() : Number(v ?? 0));

// The newest ready briefing per reader built in the week before now, in uid order.
export function latestBriefings(briefings, now) {
  const since = new Date(now).getTime() - BRIEFING_WINDOW_MS;
  const byReader = new Map();
  for (const b of briefings ?? []) {
    if (!b?.userId || b.status !== "ready" || millis(b.builtAt) < since) continue;
    const held = byReader.get(b.userId);
    if (!held || millis(b.builtAt) > millis(held.builtAt)) byReader.set(b.userId, b);
  }
  return [...byReader.values()].sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
}

// Every paper entry that resolves to arXiv, in section order, then rank
// within the section: [{ id, version, title, url }], each paper once.
export function vettablePapers(briefing) {
  const out = [];
  const seen = new Set();
  for (const section of briefing?.sections ?? []) {
    const entries = [...(section?.entries ?? [])]
      .map((e, i) => ({ e, i }))
      .sort((a, b) => (a.e?.rank ?? Infinity) - (b.e?.rank ?? Infinity) || a.i - b.i);
    for (const { e } of entries) {
      if (e?.kind !== "paper" || !isVettable(e.url)) continue;
      const { id, version } = parseArxivId(e.url);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, version, title: e.title ?? null, url: e.url });
    }
  }
  return out;
}

// The first vettable paper, or null. hasHtml (optional): a check on
// { id, version } that is false for a paper known to have no HTML text, so
// it is passed over.
export function pickPaper(briefing, { hasHtml = () => true } = {}) {
  return vettablePapers(briefing).find((p) => hasHtml(p) !== false) ?? null;
}

const paperLabel = (p) => (p ? (p.version ? `${p.arxivId ?? p.id}v${p.version}` : (p.arxivId ?? p.id)) : "-");

// One printed line per recipient: uid, paper, result. Never the email address.
export function resultLine({ uid, paper, result }) {
  return `${uid}  ${paperLabel(paper)}  ${result}`;
}

// The result's first word: sent, built, skipped, failed or "dry run".
export const outcomeOf = (result) => (result.startsWith("dry run") ? "dry run" : result.split(":")[0]);

export function totalsLine(results) {
  const counts = new Map();
  for (const r of results) counts.set(outcomeOf(r.result), (counts.get(outcomeOf(r.result)) ?? 0) + 1);
  const parts = ["sent", "built", "skipped", "failed", "dry run"].filter((k) => counts.has(k)).map((k) => `${counts.get(k)} ${k}`);
  return `${results.length} ${results.length === 1 ? "recipient" : "recipients"}: ${parts.join(", ") || "nothing to do"}`;
}
