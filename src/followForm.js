import { CONTACT, escapeHtml, layout } from "./site.js";
import { maskEmail } from "./accounts.js";

// The email-code sign-up form (Design Spec Issue 5, revised 2026-10-19).
// Every state is rendered here on the server. Without JS, each form posts and
// gets a full page back. With /follow.js, each form posts as JSON and the
// returned fragment replaces the [data-follow-region] in place.
//
// Pages embed it as:
//   <section class="subscribe" id="weekly" ...>
//     <h2>Get next week’s</h2><p>…</p>
//     ${renderFollowForm({ dois })}
//   </section>
// and pass script: FOLLOW_SCRIPT to layout().

export const FOLLOW_SCRIPT = "/follow.js";
export const RESEND_SECONDS = 60;

const MESSAGES = {
  invalid_email: "That doesn’t look like an email address.",
  rate_limited: "Too many requests. Try again in an hour.",
  send_failed: "Couldn’t send. Check your connection and try again.",
  invalid_code: "That code didn’t work. Check it, or tap Resend for a new one.",
  signed_out: "Your sign-in has expired. Your papers are saved; sign in again from your account page to add this.",
  // src/identity.js UnverifiedEmailError; the long form is src/accountPages.js
  // renderUnverifiedPage. A getter: site.js and this file import each other,
  // so CONTACT isn't set yet while this object is built.
  get unverified_email() {
    return `Someone made an Afterword app account with this email address and never confirmed it, so we can’t open your account yet. Write to <a href="mailto:${CONTACT}">${CONTACT}</a> from this address and we’ll sort it out.`;
  },
};

export function hidden(name, value) {
  return `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
}

// Everything the next step needs to carry forward. `request` is a page
// request from /start (src/openSignup.js): { authorId } rides along with the
// DOI, { later: true } is a reader with no paper yet. `returnTo` is where a
// sign-in goes next: the connector's consent page (src/oauth.js safeReturnTo).
function carry({ email, dois = [], author = false, mode = "follow", request = null, returnTo = null }) {
  return [
    email != null ? hidden("email", email) : "",
    ...dois.map((doi) => hidden("doi", doi)),
    author ? hidden("author", "1") : "",
    mode === "signin" ? hidden("mode", "signin") : "",
    request?.authorId ? hidden("author_id", request.authorId) : "",
    request?.later ? hidden("later", "1") : "",
    returnTo ? hidden("return_to", returnTo) : "",
  ].join("");
}

function region(inner) {
  return `<div class="follow" data-follow-region aria-live="polite">${inner}</div>`;
}

// Step 1: email, "I'm an author" and the button. A page request has no
// checkbox: picking their name on the paper already said who they are.
export function emailStep({ dois = [], author = false, email = "", error = "", mode = "follow", request = null, returnTo = null } = {}) {
  const signin = mode === "signin";
  const fieldError = error === "invalid_email";
  const authorLabel = dois.length > 1 ? "I’m an author of these papers" : "I’m an author of this paper";
  return region(`<form method="post" action="/api/signup" data-follow novalidate>
${carry({ dois, mode, request, returnTo })}
<div class="field">
<label for="follow-email">Email</label>
<input class="input" id="follow-email" name="email" type="email" autocomplete="email" autocapitalize="off" spellcheck="false" required value="${escapeHtml(email)}"${fieldError ? ` aria-invalid="true" aria-describedby="follow-email-error" data-autofocus` : ""}>
${fieldError ? `<p class="error" id="follow-email-error">${MESSAGES.invalid_email}</p>` : ""}
</div>
${signin || request ? "" : `<label class="check"><input type="checkbox" name="author" value="1"${author ? " checked" : ""}> ${authorLabel}</label>`}
<button class="button" type="submit" data-busy="Sending…">${signin || request ? "Email me a code" : "Get next week’s"}</button>
${error && !fieldError ? `<p class="error" role="alert">${MESSAGES[error] ?? MESSAGES.send_failed}</p>` : ""}
</form>`);
}

// Step 2: the code. "Wrong address?" and "Resend" are small forms so they
// work without JS too.
export function codeStep({ email, dois = [], author = false, error = "", mode = "follow", resent = false, request = null, returnTo = null }) {
  const signin = mode === "signin";
  const codeError = error === "invalid_code";
  return region(`<p class="sent">${resent ? "Sent a new code" : "Sent a code"} to ${escapeHtml(maskEmail(email))}.</p>
<form method="post" action="/api/verify" data-follow novalidate>
${carry({ email, dois, author, mode, request, returnTo })}
<div class="field">
<label for="follow-code">6-digit code</label>
<input class="input" id="follow-code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" required data-autofocus${codeError ? ` aria-invalid="true" aria-describedby="follow-code-error"` : ""}>
${codeError ? `<p class="error" id="follow-code-error">${MESSAGES.invalid_code}</p>` : ""}
</div>
<button class="button" type="submit" data-busy="Checking…">${signin ? "Sign in" : request ? (request.later ? "Save my email" : "Make my page") : "Start weekly briefings"}</button>
${error && !codeError ? `<p class="error" role="alert">${MESSAGES[error] ?? MESSAGES.send_failed}</p>` : ""}
</form>
<div class="actions">
<form method="post" action="/api/signup" data-follow>${carry({ email, dois, author, mode, request, returnTo })}${hidden("edit", "1")}<button class="linkbutton" type="submit">Wrong address?</button></form>
<span aria-hidden="true">·</span>
<form method="post" action="/api/signup" data-follow>${carry({ email, dois, author, mode, request, returnTo })}${hidden("resend", "1")}<button class="linkbutton" type="submit"${error ? "" : ` data-countdown="${RESEND_SECONDS}"`}>Resend</button></form>
</div>`);
}

// Step 3: in. The optional profile question; skipping is one tap.
export function doneStep({ next, error = "" }) {
  return region(`<p class="sent"><strong>You’re in.</strong> First briefing ${escapeHtml(next.label)}.</p>
<form method="post" action="/api/profile" data-follow>
<div class="field">
<label for="follow-working-on">What are you working on now? Your weekly ideas will start there.</label>
<textarea class="input" id="follow-working-on" name="working_on" rows="3" maxlength="1000"></textarea>
</div>
<button class="button" type="submit" data-busy="Saving…">Save</button>
${error ? `<p class="error" role="alert">${MESSAGES[error] ?? MESSAGES.send_failed}</p>` : ""}
</form>
<div class="actions">
<form method="post" action="/api/profile" data-follow>${hidden("skip", "1")}<button class="linkbutton" type="submit">Skip for now</button></form>
</div>`);
}

// Step 4: after Save or Skip.
export function savedStep({ next, saved }) {
  return region(`<p class="sent"><strong>You’re in.</strong> First briefing ${escapeHtml(next.label)}.</p>
<p>${saved ? `Thanks. Your briefing on ${escapeHtml(next.label)} will start from this. ` : ""}See the papers you follow on <a href="/account">your account page</a>.</p>`);
}

// Step 3 for a page request (src/openSignup.js): in, and what happens next.
// `created` is false when the account already had a request, which is kept.
export function requestedStep({ later = false, created = true } = {}) {
  if (later) {
    return region(`<p class="sent"><strong>You’re on the list.</strong> We’ll write to you when we can start from your topics.</p>
<p>See your account on <a href="/account">your account page</a>.</p>`);
  }
  if (!created) {
    return region(`<p class="sent"><strong>You’re signed in.</strong> You already asked for a page.</p>
<p>See where it stands on <a href="/account">your account page</a>.</p>`);
  }
  return region(`<p class="sent"><strong>You’re in.</strong> Your page is being made. We’ll email you when it’s ready, usually within a day.</p>
<p>See where it stands on <a href="/account">your account page</a>.</p>`);
}

export function errorStep(error) {
  return region(`<p class="error" role="alert">${MESSAGES[error] ?? MESSAGES.send_failed}</p>
<p><a href="/account">Go to your account page</a></p>`);
}

export function renderFollowForm({ dois }) {
  return emailStep({ dois });
}

// The page title and heading for a step of a page request, for renderStepPage.
export function requestStepPage(request) {
  if (!request) return {};
  return { title: "Find your paper · Afterword", heading: request.later ? "Leave your email" : "Make my page" };
}

// No-JS fallback: the same fragment on a page of its own.
export function renderStepPage({ title = "Get next week’s · Afterword", heading = "Get next week’s", fragment }) {
  const body = `<section class="subscribe" aria-labelledby="weekly-heading">
<h1 id="weekly-heading" class="notice">${escapeHtml(heading)}</h1>
${fragment}
</section>`;
  const footer = `<footer class="wrap"><div class="col"><p><a href="/privacy">Privacy</a> · Questions? <a href="mailto:${CONTACT}">${CONTACT}</a></p></div></footer>`;
  return layout({ title, body, footer });
}
