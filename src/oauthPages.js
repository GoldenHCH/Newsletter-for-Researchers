import { CONTACT, escapeHtml, layout } from "./site.js";
import { maskEmail } from "./accounts.js";
import { FOLLOW_SCRIPT, emailStep, hidden } from "./followForm.js";
import { hostOf, onlyLocalRedirects, privateRedirectName } from "./oauth.js";

// The pages a reader sees while connecting an AI assistant
// (src/oauthServer.js): sign in, the consent page, and a plain error page for
// a connection link that can't be used. All follow DESIGN.md (The Index Card).

const footer = `<footer class="wrap"><div class="col"><p><a href="/privacy">Privacy</a> · Questions? <a href="mailto:${CONTACT}">${CONTACT}</a></p></div></footer>`;

// What the consent page names the app. A CIMD app has an allowlisted metadata
// address, so its name is shown with that host; a DCR app's name is only what it
// calls itself, so it is marked unverified.
export function appName(client) {
  if (client.kind === "cimd") return `${client.client_name} (${new URL(client.client_id).hostname})`;
  return client.client_name || "An app";
}

export function renderConnectSignInPage({ client, returnTo }) {
  const body = `<p class="greeting">Connect an AI assistant</p>
<h1 class="title">Sign in to connect ${escapeHtml(appName(client))}</h1>
<p class="meta">We’ll email you a 6-digit code. No password. New to Afterword? The same code makes your account.</p>
<section class="subscribe" aria-label="Sign in">
${emailStep({ mode: "signin", returnTo })}
</section>`;
  return layout({ title: "Sign in to connect · Afterword", body, footer, script: FOLLOW_SCRIPT });
}

// params: the checked authorize request, posted back with the reader's choice.
// continueAs: the reader came signed in from the app (a Firebase session), so
// the Allow button names the account it connects: "Continue as a•••@umn.edu".
// emailCodeUrl: where "Use an email code instead" goes, for a reader who
// wants to connect another account.
export function renderConsentPage({ client, email, redirectUri, params, continueAs = false, emailCodeUrl = null }) {
  const destination = privateRedirectName(redirectUri) || hostOf(redirectUri);
  const unverified =
    client.kind === "dcr"
      ? `<p class="next"><span class="pill">Unverified app</span> Afterword hasn’t checked who runs this app; the name above is what it calls itself. Allow it only if you just added Afterword to it yourself.</p>\n`
      : "";
  const local = onlyLocalRedirects(client.redirect_uris)
    ? `<p class="next">This app runs on your own computer: it returns to <strong>${escapeHtml(destination)}</strong>. Allow it only if you just started connecting from an app on this computer.</p>\n`
    : "";
  const fields = Object.entries(params)
    .filter(([, v]) => v != null && v !== "")
    .map(([k, v]) => hidden(k, v))
    .join("");
  const body = `<p class="greeting">Connect an AI assistant</p>
<h1 class="title">${escapeHtml(appName(client))} wants to connect to your Afterword account</h1>
<p class="meta">Signed in as ${escapeHtml(maskEmail(email))}. After you choose, you go back to <strong>${escapeHtml(destination)}</strong>.</p>
${unverified}${local}<section class="prose">
<h2>It will be able to</h2>
<ul>
<li>save short notes about what you’re working on and stuck on</li>
<li>read and delete the notes on your account, including ones another assistant saved</li>
<li>search papers</li>
<li>read what you saved to your Afterword Library</li>
</ul>
<h2>It won’t be able to</h2>
<ul>
<li>read your chats</li>
<li>see your email address</li>
<li>see the papers you follow</li>
</ul>
<p>Every note is listed on <a href="/account">your account page</a>, where you can delete it, pause saving or disconnect.</p>
</section>
<form class="consent" method="post" action="/oauth/authorize">
${fields}
<button class="button" type="submit" name="decision" value="allow">${continueAs ? `Continue as ${escapeHtml(maskEmail(email))}` : "Allow"}</button>
<div class="actions"><button class="linkbutton" type="submit" name="decision" value="cancel">Cancel</button></div>
</form>${emailCodeUrl ? `\n<p class="next">Not you? <a href="${escapeHtml(emailCodeUrl)}">Use an email code instead</a>.</p>` : ""}`;
  return layout({ title: "Connect an AI assistant · Afterword", body, footer });
}

export function renderConnectErrorPage(reason) {
  const body = `<h1 class="notice">This connection link doesn’t work.</h1>
<p>${escapeHtml(reason)}</p>
<p class="next">Go back to your AI assistant and add Afterword again. Still stuck? Write to <a href="mailto:${CONTACT}">${CONTACT}</a>.</p>`;
  return layout({ title: "Can’t connect · Afterword", body, footer });
}
