import { CONNECTOR_NOTE, CONTACT, escapeHtml, layout } from "./site.js";
import { isProceedingsDoi, paperLabel, paperTitle } from "./accounts.js";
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

// Where a page made on request stands, for the account page (OPEN_SIGNUP on).
function requestNote(request, email) {
  if (!request) return "";
  if (!request.doi) return `You’re on the list: we’ll write to ${escapeHtml(email)} when we can start from your topics.`;
  if (request.status === "ready") {
    return `Your page is ready: <a href="/r/${escapeHtml(request.page_id)}">open it</a>. Anyone with the link can read it, so keep it to yourself.`;
  }
  if (request.status === "failed") {
    return `We couldn’t make your page. Write to <a href="mailto:${CONTACT}">${CONTACT}</a> and we’ll sort it out.`;
  }
  return `Your page is being made. We’ll email ${escapeHtml(email)} when it’s ready, usually within a day.`;
}

// The page request status line and, until a paper is on file, the way in.
function openSignupBlock(request, email) {
  const note = requestNote(request, email);
  const start = request?.doi ? "" : `<p class="next"><a href="/start">Not at SIGDOC? Find your own paper</a></p>\n`;
  return `${note ? `<p class="next">${note}</p>\n` : ""}${start}`;
}

// openSignup / request: OPEN_SIGNUP is on, and the reader's page_requests row (or null).
export function renderAccountPage({ email, account, follows, next, openSignup = false, request = null }) {
  const list = follows.length
    ? `<ul class="papers">
${follows
  .map((f) =>
    isProceedingsDoi(f.doi)
      ? `<li><h2>${escapeHtml(paperTitle(f.doi))}</h2><p class="meta">${f.is_author ? "You’re an author · " : ""}${escapeHtml(paperLabel(f.doi))}</p></li>`
      : `<li><h2>${escapeHtml(f.doi)}</h2><p class="meta">${f.is_author ? "You’re an author · " : ""}Your paper</p></li>`
  )
  .join("\n")}
</ul>`
    : `<p class="pending">You don’t follow any papers yet. Scan a card or open an author page and tap “Get next week’s”.</p>`;
  // A paper outside the proceedings (a page made on request) gets no weekly
  // briefing yet, so only SIGDOC follows promise one.
  const schedule = account?.unsubscribed_at
    ? `Weekly emails are off. Tap “Get next week’s” on any paper to turn them back on.`
    : follows.some((f) => isProceedingsDoi(f.doi))
      ? `Next briefing: ${escapeHtml(next.label)}, 8am Central, to ${escapeHtml(email)}.`
      : "";
  const body = `<h1 class="greeting">Signed in as ${escapeHtml(email)}</h1>
<h2 class="title">Papers you follow</h2>
${list}
${schedule ? `<p class="next">${schedule}</p>` : ""}
${openSignup ? openSignupBlock(request, email) : ""}<p class="next">${CONNECTOR_NOTE}</p>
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

// openSignup: OPEN_SIGNUP is on at build time, so the page also covers pages
// made on request for readers outside SIGDOC. connectorRerank: OPENAI_API_KEY
// is set at build time, so find_papers (api/mcp.js) sends requests to OpenAI.
export function renderPrivacyPage({ openSignup = false, connectorRerank = false } = {}) {
  const body = `<h1 class="title">Privacy</h1>
<section class="prose">
<h2>Who runs Afterword</h2>
<p>Golden Huang builds and runs Afterword. Write to <a href="mailto:${CONTACT}">${CONTACT}</a> about anything on this page.</p>

<h2 id="how">How these lists are made</h2>
<p>Every page starts from public records: a published paper (for almost every page, one in the SIGDOC 2026 proceedings, with its title, authors and abstract) and the author’s recent papers on OpenAlex. We find those papers through the author ID OpenAlex lists on that paper, not by searching for a name. Papers to read next come from OpenAlex and arXiv.</p>
<p>A language model writes the text. OpenAI’s models shortlist the closest papers, then choose three and write the reason, the summary and the next step, or write three study ideas. They read public titles and abstracts and, for some authors, the limitations and future-work sections of their papers. When they pick your weekly ideas, they also read the papers you follow and your answer to “What are you working on now?”. They never see your email address.</p>
<p>To find recent papers for those ideas, up to ten words taken from your answer (never the whole answer) are sent to OpenAlex as a search. OpenAlex is a public index of research papers.</p>
<p>If you use Afterword in Claude or ChatGPT, up to ten words of each request your assistant sends go to OpenAlex as a search${connectorRerank ? ", and the whole request goes to OpenAI to sort the results" : ""}. We don’t keep the request. To limit use and count returning users, we keep only the time and a one-way hash of where it came from, for 15 days: the IP address and, from ChatGPT, also the anonymous user ID ChatGPT sends.</p>
<p>Before a page is published, a program checks it:</p>
<ul>
<li>every quote must appear word for word in the abstract or section it is credited to;</li>
<li>a page never recommends your own paper;</li>
<li>an idea can’t repeat something you have already done;</li>
<li>no field is left empty.</li>
</ul>
<p>Each author page carries a gray label. “Checked by Golden Huang” means Golden read that exact text by hand. If the text is rewritten, the label goes back to “Not yet checked” until it is read again. “Title only” means the paper had no abstract, so the ideas start from its title alone.</p>
<p>The model works from abstracts, so a suggestion can miss what a paper really does, or repeat something you did elsewhere. Read the paper before you plan around it. If a pick or an idea is wrong, write to <a href="mailto:${CONTACT}">${CONTACT}</a> with the page address and we will correct it or take it down.</p>
${
  openSignup
    ? `<p>If you ask for a page about your own paper at afterword.fyi/start, the words you type to find it are sent to OpenAlex, which lists the paper and its authors. We build your page the same way, from the author you pick on that paper. It is private: it lives at a link only you get by email, it is not listed or indexed, and opens from it are not counted.</p>
`
    : ""
}
<h2>What an account stores</h2>
<p>When you tap “Get next week’s” and type the code we email you, Afterword creates an account. It stores:</p>
<ul>
<li>your email address, and that you proved it by typing the code;</li>
<li>sign-in sessions: a cookie on your device and a matching session record on our side, so you stay signed in;</li>
<li>the papers you follow, with an “I’m an author” flag on each;</li>
${openSignup ? `<li>if you ask for a page about your own paper: that paper’s DOI, the OpenAlex author ID you picked and the address of your page;</li>\n` : ""}<li>your answer to “What are you working on now?”, if you give one, with the time you saved it;</li>
<li>a random unsubscribe token, so the link in each weekly email works without signing in.</li>
</ul>
<p>To limit how often a code can be sent, we keep a short log of code requests: a one-way hash of the email address and of the IP address, and the time. Rows are deleted after a day.</p>

<h2>Click tracking</h2>
<p>Each link in a weekly email goes through afterword.fyi first. We count the open with a random code made for that email, the link’s place in it, the paper it led to and the time, with no IP address, user agent or cookie. We can match the code to your account, so we know which ideas you open. Email opens are not tracked.</p>
<p>Opening a recommended paper from an author page is counted by page and position only, with no IP address, user agent or account. We keep the page, which link on it (a study idea or a reading-list pick, and its place in the list), the paper it led to and the time.</p>

<h2>Processors</h2>
<ul>
<li><strong>Neon</strong> hosts the database, runs sign-in (accounts, sessions and codes) and sends the sign-in codes.</li>
<li><strong>OpenAI</strong> writes the reading lists and ideas from public paper text. For your weekly ideas it also receives the papers you follow and your answer to “What are you working on now?”, never your email address.</li>
<li><strong>OpenAlex</strong> receives the search words described above, never your email address.</li>
<li><strong>Resend</strong> sends the weekly emails.</li>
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
