import { escapeHtml, firstName } from "./site.js";

// The "Your page is ready" email for a page made on request, sent by
// scripts/request-ready.js through the same Resend path as the sign-in codes
// (sendWithResend in src/authEmail.js). DESIGN.md email rules: light tokens
// only, Georgia titles, Arial body, 3px red top rule, no images.

export const SITE_URL = "https://afterword.fyi";

export function pageUrl(pageId, siteUrl = SITE_URL) {
  return `${siteUrl}/r/${pageId}`;
}

export function readyEmail({ name, url }) {
  const hi = `Hi ${firstName(name)},`;
  const subject = "Your Afterword page is ready";
  const text = `${hi}

Your page is ready: three study ideas built on your own papers.

${url}

The link is private. Anyone who has it can read the page, so keep it to yourself.

Didn't ask for this? Ignore it.

Afterword · afterword.fyi
`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#FAFBFC">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAFBFC"><tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#FFFFFF;border-top:3px solid #C4343F">
<tr><td style="padding:24px;font:400 17px/26px Arial,Helvetica,sans-serif;color:#1A1F27">
<p style="margin:0;font:bold 19px/25px Georgia,serif">Afterword</p>
<p style="margin:16px 0 0">${escapeHtml(hi)}</p>
<p style="margin:12px 0 0">Your page is ready: three study ideas built on your own papers.</p>
<p style="margin:16px 0 0"><a href="${escapeHtml(url)}" style="color:#1C3A8E;text-decoration:underline">Open your page</a></p>
<p style="margin:16px 0 0;font-size:15px;line-height:22px;color:#556070">The link is private. Anyone who has it can read the page, so keep it to yourself.</p>
<p style="margin:12px 0 0;font-size:15px;line-height:22px;color:#556070">Didn’t ask for this? Ignore it.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
