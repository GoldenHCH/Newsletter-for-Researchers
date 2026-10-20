import { CONTACT, escapeHtml, layout } from "./site.js";
import { paperTitle } from "./accounts.js";
import { FOLLOW_SCRIPT, emailStep } from "./followForm.js";

// Server-rendered pages for accounts: /account (signed in or the sign-in
// form), /unsubscribe and /privacy. All follow DESIGN.md (The Index Card).

const footer = `<footer class="wrap"><div class="col"><p><a href="/privacy">Privacy</a> · Questions? <a href="mailto:${CONTACT}">${CONTACT}</a></p></div></footer>`;

const DELETE_NOTE = `To delete your account, email <a href="mailto:${CONTACT}?subject=${encodeURIComponent(
  "Delete my Afterword account"
)}">${CONTACT}</a> from the address you signed up with. We delete it within 24 hours.`;

export function renderSignInPage() {
  const body = `<h1 class="title">Sign in</h1>
<p class="meta">We’ll email you a 6-digit code. No password.</p>
<section class="subscribe" aria-label="Sign in">
${emailStep({ mode: "signin" })}
</section>`;
  return layout({ title: "Sign in · Afterword", body, footer, script: FOLLOW_SCRIPT });
}

export function renderAccountPage({ email, account, follows, next }) {
  const list = follows.length
    ? `<ul class="papers">
${follows
  .map(
    (f) =>
      `<li><h2>${escapeHtml(paperTitle(f.doi))}</h2><p class="meta">${f.is_author ? "You’re an author · " : ""}SIGDOC 2026</p></li>`
  )
  .join("\n")}
</ul>`
    : `<p class="pending">You don’t follow any papers yet. Scan a card or open an author page and tap “Get next week’s”.</p>`;
  const schedule = account?.unsubscribed_at
    ? `Weekly emails are off. Tap “Get next week’s” on any paper to turn them back on.`
    : follows.length
      ? `Next briefing: ${escapeHtml(next.label)}, 8am Central, to ${escapeHtml(email)}.`
      : "";
  const body = `<h1 class="greeting">Signed in as ${escapeHtml(email)}</h1>
<h2 class="title">Papers you follow</h2>
${list}
${schedule ? `<p class="next">${schedule}</p>` : ""}
<form class="signout" method="post" action="/api/account"><input type="hidden" name="action" value="signout"><button class="linkbutton" type="submit">Sign out</button></form>
<p class="meta">${DELETE_NOTE}</p>`;
  return layout({ title: "Your papers · Afterword", body, footer });
}

export function renderUnsubscribePage({ state, token = "" }) {
  const bodies = {
    confirm: `<h1 class="notice">Stop weekly briefings?</h1>
<p>You won’t get any more weekly emails from Afterword. Your account and the papers you follow stay until you ask us to delete them.</p>
<form method="post" action="/api/unsubscribe?t=${encodeURIComponent(token)}"><button class="button" type="submit">Unsubscribe</button></form>`,
    done: `<h1 class="notice">You’re unsubscribed.</h1>
<p>No more weekly emails. Changed your mind? Tap “Get next week’s” on any paper page. ${DELETE_NOTE}</p>`,
    invalid: `<h1 class="notice">This unsubscribe link doesn’t work.</h1>
<p>Write to <a href="mailto:${CONTACT}">${CONTACT}</a> and we’ll stop your emails by hand.</p>`,
  };
  return layout({ title: "Unsubscribe · Afterword", body: bodies[state], footer });
}

export function renderPrivacyPage() {
  const body = `<h1 class="title">Privacy</h1>
<section class="prose">
<h2>Who runs Afterword</h2>
<p>Golden Huang builds and runs Afterword. Write to <a href="mailto:${CONTACT}">${CONTACT}</a> about anything on this page.</p>

<h2>Where the reading lists come from</h2>
<p>Public ACM proceedings metadata for SIGDOC 2026 (titles, authors and abstracts), via OpenAlex.</p>

<h2>What an account stores</h2>
<p>When you tap “Get next week’s” and type the code we email you, Afterword creates an account. It stores:</p>
<ul>
<li>your email address, and that you proved it by typing the code;</li>
<li>sign-in sessions: a cookie on your device and a matching session record on our side, so you stay signed in;</li>
<li>the papers you follow, with an “I’m an author” flag on each;</li>
<li>your answer to “What are you working on now?”, if you give one;</li>
<li>a random unsubscribe token, so the link in each weekly email works without signing in.</li>
</ul>
<p>To limit how often a code can be sent, we keep a short log of code requests: a one-way hash of the email address and of the IP address, and the time. Rows are deleted after a day.</p>

<h2>Click tracking</h2>
<p>Links in the weekly emails are tracked per reader, so we can tell whether a briefing was read. Opens are not tracked.</p>

<h2>Processors</h2>
<ul>
<li><strong>Neon</strong> hosts the database and runs sign-in (accounts, sessions and codes).</li>
<li><strong>Resend</strong> sends sign-in codes and weekly emails, and handles click tracking.</li>
<li><strong>Vercel</strong> hosts the site.</li>
</ul>

<h2>Unsubscribe, delete your account, or take a page down</h2>
<ul>
<li><strong>Unsubscribe:</strong> every weekly email has a one-click unsubscribe link. It stops weekly emails without signing in.</li>
<li><strong>Delete your account:</strong> ${DELETE_NOTE} That removes your email, sessions, followed papers and your answer.</li>
<li><strong>Take a page down:</strong> removal takes down the public page and its listing on the index and author pages. Anyone who already signed up keeps getting their own weekly email (they asked for it). To stop those too, say so in your email.</li>
</ul>
</section>`;
  return layout({ title: "Privacy · Afterword", body, footer: "" });
}
