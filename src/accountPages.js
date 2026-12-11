import { CONTACT, escapeHtml, layout } from "./site.js";
import { isProceedingsDoi, paperLabel, paperTitle } from "./accounts.js";
import { FOLLOW_SCRIPT, emailStep, hidden } from "./followForm.js";
import { CALLS_PER_HOUR } from "./connector.js";
import { KIND_LABELS, NOTES_PER_DAY, OPEN_NOTES } from "./notes.js";
import { PRODUCTION_ORIGIN, hostOf, resourceUrl } from "./oauth.js";
import { MAX_MULTIPLIER, inviteUrl, multiplier, scaled } from "./referrals.js";
import { CALL_DAYS, PLUS, SUBSCRIPTION_PLANS, TIER_NAMES, TRIAL_DAYS, starterLimits } from "./plan.js";
import { HELD_STATUSES, PERK_MONTHS, priceText } from "./billing.js";
import { VETS_PER_DAY } from "./vet.js";
import { socialTags } from "./indexPage.js";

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

// For a reader whose email matches an Afterword app account that was never
// verified (src/identity.js UnverifiedEmailError). We don't join the two: the
// app account may be someone else's. Shown by /account and the connector's
// sign-in; the email-code steps say the same in short (src/followForm.js).
export const UNVERIFIED_SUBJECT = "My Afterword account won’t open";
export function renderUnverifiedPage() {
  const mail = `<a href="mailto:${CONTACT}?subject=${encodeURIComponent(UNVERIFIED_SUBJECT)}">${CONTACT}</a>`;
  const body = `<h1 class="notice">We can’t open your account yet.</h1>
<p>Someone made an Afterword app account with your email address and never confirmed the address. It may not have been you, so we won’t join it to your account.</p>
<p class="next">Write to ${mail} from this address and we’ll sort it out, usually within a day.</p>`;
  return layout({ title: "Can’t open your account · Afterword", body, footer });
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

const SHORT_DATE = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" });
const shortDate = (value) => SHORT_DATE.format(new Date(value));
const LONG_DATE = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });
const longDate = (value) => LONG_DATE.format(new Date(value));
// A moment as a date, a time and its zone: "Jan 2, 2027 at 6:00 PM CST".
// For when Plus ends (a trial, a call's days, a cancelled subscription),
// which happens at a time of day, not at the end of a date.
const END_TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
export const endTime = (value) => `${longDate(value)} at ${END_TIME.format(new Date(value))}`;
const action = (name, fields, label, aria = label) =>
  `<form class="inline" method="post" action="/api/account">${hidden("action", name)}${Object.entries(fields).map(([k, v]) => hidden(k, v)).join("")}<button class="linkbutton" type="submit" aria-label="${escapeHtml(aria)}">${escapeHtml(label)}</button></form>`;

// The app that saved a note, or holds a connection, as /account names it
// (and GET /api/connection, for the app's /welcome pill).
export function appLabel({ kind, client_id, client_name, redirect_uris }) {
  if (!client_id) return "an app that is no longer registered";
  if (kind === "cimd") return `${client_name} (${new URL(client_id).hostname})`;
  const redirect = redirect_uris?.[0] ?? "";
  const host = /^https?:\/\//i.test(redirect) ? hostOf(redirect) : "";
  return `${client_name || "Unverified app"}${host ? ` (${host})` : ""}, unverified`;
}

// "Connect your AI assistant": the server URL and the connect guides
// (docs/designs/reader-work-connector.md, "How a reader connects").
// The connect guides, shared with the /connect page (src/connectPage.js).
// claude.ai's documented install link: it opens Add custom connector with the
// name and address filled in, and the reader confirms before anything is
// added (https://claude.com/docs/connectors/building/directory-vs-custom).
export const claudeInstallUrl = (serverUrl) =>
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Afterword&connectorUrl=${encodeURIComponent(serverUrl)}`;

// Every page tells people to add the connector at /account/mcp, which asks
// them to sign in to Afterword when they add it (Golden, 2026-12-01:
// "Everyone signs in"), so each connection is tied to an account from the
// start. /mcp still works, signed out, for anyone who added it before and for
// the Claude directory listing; no page shows it any more. This is the one
// place the sign-in address is built: from the same origin as serverUrl
// (this deployment's /mcp), or PRODUCTION_ORIGIN when none is given.
export const accountMcpUrl = (serverUrl = resourceUrl(PRODUCTION_ORIGIN)) => `${new URL(serverUrl).origin}/account/mcp`;

// Cursor's documented install link (https://cursor.com/docs/mcp/install-links):
// config is the base64 of the server's JSON, URL-encoded.
export const cursorInstallUrl = (accountUrl) =>
  `cursor://anysphere.cursor-deeplink/mcp/install?name=afterword&config=${encodeURIComponent(Buffer.from(JSON.stringify({ url: accountUrl })).toString("base64"))}`;
// What goes in ~/.cursor/mcp.json to add it by hand.
export const cursorConfig = (accountUrl) => JSON.stringify({ mcpServers: { afterword: { url: accountUrl } } });
// What adds it to Grok Build (the grok command).
export const grokBuildCommand = (accountUrl) => `grok mcp add afterword ${accountUrl}`;

// Each guide with an id carries it, so a link like /account#cursor lands on it.
// skipIds: guides to leave out, because the page shows those apps itself
// (/connect has a tab for each, with the same ids).
export function connectGuides(serverUrl, accountUrl = accountMcpUrl(serverUrl), { skipIds = [] } = {}) {
  const own = escapeHtml(accountUrl);
  const items = [
    ["claude", `<strong>Claude</strong> (web, Desktop, mobile): Customize → Connectors → Add custom connector, paste <code>${own}</code>, then sign in. Or <a href="${escapeHtml(claudeInstallUrl(accountUrl))}">open that form with it filled in</a>.`],
    ["claude-code", `<strong>Claude Code:</strong> run this, then <code>/mcp</code> to sign in: <code class="cmd">claude mcp add --transport http afterword ${own}</code>`],
    ["chatgpt", `<strong>ChatGPT</strong>: <a href="https://chatgpt.com/plugins">chatgpt.com/plugins</a> → Add → Add custom MCP server, name it Afterword, paste <code>${own}</code> as the Server URL, tick I understand, choose Create as a plugin, then sign in. Saving notes works only on Business, Enterprise and Edu; other plans can find papers.`],
    ["cursor", `<strong>Cursor:</strong> <a href="${escapeHtml(cursorInstallUrl(accountUrl))}">Add Afterword to Cursor</a>, or add this to <code>~/.cursor/mcp.json</code>: <code class="cmd">${escapeHtml(cursorConfig(accountUrl))}</code> Cursor then opens your browser to sign in to Afterword.`],
    ["grok", `<strong>Grok</strong> (grok.com and the Grok apps): Connect apps (bottom left) → Add a custom connector, name it Afterword, paste <code>${own}</code> as the Server URL, choose Add MCP, then sign in.`],
    [null, `<strong>Grok Bot</strong> (desktop app): Connect apps → Add a custom connector → Remote HTTPS, paste <code>${own}</code>, then sign in.`],
    [null, `<strong>Grok Build</strong> (the <code>grok</code> command): run this, then open <code>/mcps</code> in Grok Build and press <code>i</code> on afterword to sign in: <code class="cmd">${escapeHtml(grokBuildCommand(accountUrl))}</code>`],
  ];
  const li = ([id, body]) => (id ? `<li id="${id}">${body}</li>` : `<li>${body}</li>`);
  return `<ul class="guides">\n${items.filter(([id]) => !skipIds.includes(id)).map(li).join("\n")}\n</ul>`;
}

function connectCard(serverUrl) {
  const url = escapeHtml(accountMcpUrl(serverUrl));
  return `<section class="subscribe connect" id="assistant" aria-labelledby="assistant-heading">
<h2 id="assistant-heading">Connect your AI assistant</h2>
<p>Your assistant can find papers for what you’re stuck on and save short notes about your work, so your weekly briefing can look for papers that help. Paste this address where your assistant adds connectors, then sign in to Afterword.</p>
<p class="server"><code>${url}</code></p>
${connectGuides(serverUrl)}
<p>Then tell your assistant what you’re working on, or say: “Save what I’m stuck on to Afterword.”</p>
</section>`;
}

// "What your assistant has saved": the Pause saving switch, a Disconnect
// button per connected app and every note with its delete button. connector
// is null when the notes couldn't be loaded.
function notesBlock(connector) {
  if (!connector) return `<h2 class="title">What your assistant has saved</h2>\n<p class="pending">Your saved notes can’t be shown just now. Try again in a few minutes.</p>`;
  const { notes, paused, connections } = connector;
  const pause = paused
    ? `<p class="next">Saving is paused: your assistant can’t save new notes. ${action("pause", { paused: "0" }, "Resume saving")}</p>`
    : `<p class="next">Your assistant can save notes. ${action("pause", { paused: "1" }, "Pause saving")}</p>`;
  const apps = connections.length
    ? `<ul class="apps">
${connections
  .map((c) => `<li>${escapeHtml(appLabel(c))} · connected ${escapeHtml(shortDate(c.connected_at))}${c.last_used_at ? ` · last used ${escapeHtml(shortDate(c.last_used_at))}` : ""} · ${action("disconnect", { client_id: c.client_id }, "Disconnect", `Disconnect ${appLabel(c)}`)}</li>`)
  .join("\n")}
</ul>`
    : `<p class="meta">No assistant is connected.</p>`;
  const list = notes.length
    ? `<ul class="papers notes">
${notes
  .map(
    (n) => `<li><p><strong>${escapeHtml(KIND_LABELS[n.kind] ?? n.kind)}:</strong> ${escapeHtml(n.summary)}</p>
<p class="meta">Saved ${escapeHtml(shortDate(n.observed_at))} by ${escapeHtml(appLabel({ kind: n.client_kind, client_id: n.client_id, client_name: n.client_name }))}${n.status === "resolved" ? " · Resolved" : ""} · ${action("delete_note", { note_id: n.id }, "Delete", `Delete note: ${n.summary}`)}</p></li>`,
  )
  .join("\n")}
</ul>`
    : `<p class="pending">Nothing saved yet. Notes your assistant saves show up here, and each one is kept until you delete it here or in the Afterword app.</p>`;
  return `<h2 class="title">What your assistant has saved</h2>
${pause}
${apps}
${list}`;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The reader's assistant limits at a multiplier (src/referrals.js).
export const limitsText = (m) =>
  `${scaled(CALLS_PER_HOUR, m)} paper searches an hour, ${scaled(NOTES_PER_DAY, m)} notes a day and ${scaled(OPEN_NOTES, m)} open notes`;

// --- Plans (src/plan.js), shown only with the paywall on ---
// Each function below takes the reader's plan from planFor (or fallbackPlan),
// and the page passes plan only when PAYWALL_START is set. Without one the
// invite and call cards read as they did before plans.

// A plan's limits in words: "3 paper searches an hour, 5 notes a day and 20
// open notes", with papers read in full when the plan has any. The team's
// plan has no limits (src/plan.js UNLIMITED) and says so.
export function planLimitsText(limits) {
  if ([limits.callsPerHour, limits.notesPerDay, limits.openNotes, limits.vetsPerDay].every((n) => n === Infinity)) return "none";
  const base = [`${limits.callsPerHour} paper searches an hour`, `${limits.notesPerDay} notes a day`, `${limits.openNotes} open notes`];
  if (limits.vetsPerDay) return `${base.join(", ")} and ${limits.vetsPerDay} papers read in full a day`;
  return `${base.slice(0, -1).join(", ")} and ${base.at(-1)}`;
}

const BILLED = { monthly: "monthly", quarterly: "every three months", annual: "yearly" };

// Statuses after which a subscription is over for good.
const ENDED_STATUSES = ["canceled", "unpaid", "incomplete_expired"];

// Why the reader is on their plan, in one or two sentences. billing: as
// planActions takes it; with billing configured a sentence may point to the
// buttons below it.
export function planReason(plan, billing = null) {
  const ends = plan.endsAt ? endTime(plan.endsAt) : null;
  const sub = plan.subscription;
  const buttons = Boolean(billing?.configured);
  if (plan.reason === "reviewer") return `This is the Claude directory review account, which is always on ${TIER_NAMES.plus}.`;
  if (plan.reason === "team") return `This is an Afterword team account, which is always on ${TIER_NAMES.plus} with no limits.`;
  if (plan.reason === "subscription") {
    const billed = sub.plan ? `, billed ${BILLED[sub.plan]}` : "";
    const renews = sub.cancelAtPeriodEnd
      ? sub.periodEnd
        ? ` You cancelled it, so it ends ${endTime(sub.periodEnd)} instead of renewing.`
        : " You cancelled it, so it won’t renew."
      : sub.periodEnd
        ? sub.status === "trialing"
          ? ` Your first payment is due ${longDate(sub.periodEnd)}.`
          : ` It renews ${longDate(sub.periodEnd)}.`
        : "";
    const late = sub.status === "past_due" ? ` Your last payment didn’t go through. ${TIER_NAMES.plus} stays on while it’s tried again.` : "";
    return `You subscribe to ${TIER_NAMES.plus}${billed}.${renews}${late}`;
  }
  if (plan.reason === "call") return `Your call with us added ${CALL_DAYS} days of ${TIER_NAMES.plus}. It runs until ${ends}.`;
  if (plan.reason === "trial") return `You’re on your trial: ${TRIAL_DAYS} days of ${TIER_NAMES.plus}, until ${ends}.`;
  if (plan.unread) return `Your plan can’t be shown just now, so your assistant has ${TIER_NAMES.starter}’s limits. Try again in a few minutes.`;
  let ended = "";
  if (sub && ENDED_STATUSES.includes(sub.status)) ended = `Your ${TIER_NAMES.plus} subscription has ended.`;
  else if (sub?.status === "incomplete") ended = `Your ${TIER_NAMES.plus} subscription isn’t active yet: its first payment hasn’t gone through.${buttons ? " Choose a plan below to pay again." : ""}`;
  else if (sub?.status === "paused") ended = `Your ${TIER_NAMES.plus} subscription is paused.${buttons ? " Manage billing below shows it." : ""}`;
  else if (sub) ended = `Your ${TIER_NAMES.plus} subscription isn’t active.`;
  else if (plan.trialEndsAt) ended = `Your ${plan.met ? `trial and the ${CALL_DAYS} days from your call` : `${TRIAL_DAYS} days of ${TIER_NAMES.plus}`} ended ${endTime(plan.trialEndsAt)}.`;
  return `You’re on ${TIER_NAMES.starter}.${ended ? ` ${ended}` : ""} ${TIER_NAMES.plus} raises your assistant’s limits to ${planLimitsText(PLUS)}.`;
}

// The three ways to pay for Afterword Plus (src/billing.js), as the plan
// card names them.
const PLAN_CHOICES = {
  monthly: { name: "Monthly", button: "Subscribe monthly", perk: "monthly subscription" },
  quarterly: { name: "Every 3 months", button: "Subscribe every 3 months", perk: "3-month subscription" },
  annual: { name: "Yearly", button: "Subscribe yearly", perk: "yearly subscription" },
};
const months = (n) => `${n} ${n === 1 ? "month" : "months"}`;

// The line for a return from Stripe or a failed billing request
// (api/account.js turns /account?billing=<notice> into ?plan=<notice>#plan).
export const BILLING_NOTICES = Object.freeze({
  done: "Thanks for subscribing. Your plan may take a moment to show here: reload the page in a minute if it hasn’t changed.",
  cancel: "You left the payment page before paying, so nothing changed.",
  portal: "Back from Manage billing. A change you made there may take a moment to show here.",
  error: "We couldn’t open the payment page just now. Try again in a few minutes.",
});

// PLAN ACTIONS: the subscribe and Manage billing buttons (api/billing.js).
// billing: null (nothing shown), or { configured: STRIPE_SECRET_KEY and
// STRIPE_WEBHOOK_SECRET are set, notice: a key of BILLING_NOTICES or null,
// perk: the reader's Claude Pro perk from the billing store, or null }.
// A subscription to manage (live or paused, src/billing.js HELD_STATUSES):
// Manage billing. Otherwise the three choices, each its own form, with the
// perk line where the reader can still earn it. The reviewer's account is
// always on Plus and gets neither, nor do the team's accounts.
export function planActions(plan, billing = null) {
  if (!billing) return "";
  const lines = [];
  if (BILLING_NOTICES[billing.notice]) lines.push(`<p class="next">${escapeHtml(BILLING_NOTICES[billing.notice])}</p>`);
  if (billing.perk && !billing.perk.sentAt) lines.push(`<p class="meta">${escapeHtml(`Your ${months(billing.perk.months)} of Claude Pro will be emailed to you.`)}</p>`);
  if (!billing.configured || plan.reason === "reviewer" || plan.reason === "team") return lines.join("\n");
  const sub = plan.subscription;
  if (sub && HELD_STATUSES.includes(sub.status)) {
    const meta = sub.cancelAtPeriodEnd ? "Manage your subscription in Manage billing." : "It renews until you cancel it. Manage or cancel your subscription in Manage billing.";
    lines.push(`<form method="post" action="/billing/portal"><button class="linkbutton" type="submit">Manage billing</button></form>
<p class="meta">${escapeHtml(meta)}</p>`);
    return lines.join("\n");
  }
  const choices = SUBSCRIPTION_PLANS.map((key) => {
    const choice = PLAN_CHOICES[key];
    const perk = !billing.perk && PERK_MONTHS[key] ? ` Your first ${choice.perk} also brings ${months(PERK_MONTHS[key])} of Claude Pro, which we email to you.` : "";
    return `<li><h2>${escapeHtml(choice.name)}</h2><p class="meta">${escapeHtml(`${priceText(key)}, in US dollars.${perk}`)}</p>
<form method="post" action="/billing/checkout">${hidden("plan", key)}<button class="linkbutton" type="submit">${escapeHtml(choice.button)}</button></form></li>`;
  });
  lines.push(`<p>${escapeHtml(`Subscribe to ${TIER_NAMES.plus} and pay with Stripe. It renews until you cancel it. You can cancel any time in Manage billing.`)}</p>
<ul class="papers">
${choices.join("\n")}
</ul>`);
  return lines.join("\n");
}

// "Your plan" (/account#plan): the tier, why, and the limits now, then the
// billing actions when billing is passed.
export function planBlock(plan, billing = null) {
  if (!plan?.paywall) return "";
  const vets = plan.limits.vetsPerDay ? "" : ` Reading papers in full is part of ${TIER_NAMES.plus}.`;
  const actions = planActions(plan, billing);
  return `<h2 class="title" id="plan">Your plan: ${escapeHtml(TIER_NAMES[plan.tier])}</h2>
<p>${escapeHtml(planReason(plan, billing))}</p>
<p class="meta">${escapeHtml(`Your assistant’s limits now: ${planLimitsText(plan.limits)}.${vets}`)}</p>${actions ? `\n${actions}` : ""}`;
}

// "Invite a colleague": the reader's invite link, what it has earned and
// their limits now. invite is referrals.summary(), or null when it couldn't
// be loaded (the section is left out then). plan: the reader's plan with the
// paywall on, else null: invites then raise Starter's limits only.
export function inviteBlock(invite, origin = PRODUCTION_ORIGIN, plan = null) {
  if (!invite?.code) return "";
  if (plan?.paywall) return planInviteBlock(invite, origin);
  const { code, counted, waiting, invited, multiplier: m } = invite;
  const earned = [
    counted ? `${plural(counted, "colleague")} joined and used Afterword` : "",
    waiting ? `${plural(waiting, "colleague")} joined and ${waiting === 1 ? "hasn’t" : "haven’t"} used it yet` : "",
    invited ? "you joined through an invite" : "",
  ].filter(Boolean);
  const meta = [
    earned.length ? `${earned.join(" · ")}.` : "",
    `Your assistant’s limits now: ${limitsText(m)}.`,
    m >= MAX_MULTIPLIER ? "That’s the most invites can raise them." : "",
  ].filter(Boolean);
  return `<h2 class="title" id="invite">Invite a colleague</h2>
<p>Send a labmate your link. Each colleague who joins through it and uses Afterword in their assistant raises your limits by half, up to ${MAX_MULTIPLIER} times the usual. They start with half again on theirs.</p>
<p class="server"><code>${escapeHtml(inviteUrl(origin, code))}</code></p>
<p class="meta">${escapeHtml(meta.join(" "))}</p>`;
}

function planInviteBlock(invite, origin) {
  const { code, counted, waiting, invited } = invite;
  const m = multiplier({ counted, invited });
  const earned = [
    counted ? `${plural(counted, "colleague")} joined and used Afterword` : "",
    waiting ? `${plural(waiting, "colleague")} joined and ${waiting === 1 ? "hasn’t" : "haven’t"} used it yet` : "",
    invited ? "you joined through an invite" : "",
  ].filter(Boolean);
  const meta = [
    earned.length ? `${earned.join(" · ")}.` : "",
    `${TIER_NAMES.starter} with your invites: ${planLimitsText(starterLimits(m))}.`,
    m >= MAX_MULTIPLIER ? "That’s the most invites can raise them." : "",
  ].filter(Boolean);
  return `<h2 class="title" id="invite">Invite a colleague</h2>
<p>Send a labmate your link. Each colleague who joins through it and uses Afterword in their assistant raises your ${TIER_NAMES.starter} limits by half, up to ${MAX_MULTIPLIER} times ${TIER_NAMES.starter}’s. Joining through it raises their own ${TIER_NAMES.starter} limits by half too. Invites don’t change ${TIER_NAMES.plus}, and they don’t add papers read in full.</p>
<p class="server"><code>${escapeHtml(inviteUrl(origin, code))}</code></p>
<p class="meta">${escapeHtml(meta.join(" "))}</p>`;
}

// "Talk to us": a call raises the reader's limits to the most, vets included
// (src/referrals.js). invite: referrals.summary(), for whether they have had
// theirs, or null. meet: the link that books one (/meet), or null when no
// call is on offer. Left out when there is nothing to say.
export function meetingBlock(invite, meet = null, plan = null) {
  if (!invite) return "";
  if (plan?.paywall) return planMeetingBlock(invite, meet, plan);
  const most = `${limitsText(MAX_MULTIPLIER)}, and ${scaled(VETS_PER_DAY, MAX_MULTIPLIER)} papers vetted a day`;
  if (invite.met) {
    return `<h2 class="title" id="meet">Talk to us</h2>
<p class="meta">Thanks for the call. Your assistant’s limits are at the most: ${most}.</p>`;
  }
  if (!meet) return "";
  return `<h2 class="title" id="meet">Talk to us</h2>
<p>Book a short call and tell us how you use Afterword. After it, your assistant’s limits go to ${MAX_MULTIPLIER} times the usual: ${most}.</p>
<p><a class="button" href="${escapeHtml(meet)}">Book a call</a></p>`;
}

// With the paywall on a call adds CALL_DAYS of Afterword Plus (src/plan.js):
// counted from the end of the trial when the call comes during it, from the
// call when it comes after. What the card says in each state:
//   had the call, its days running   the date they end
//   had the call, its days over      the date they ended
//   had the call, otherwise          thanks (a subscriber, the reviewer, a
//                                    plan that couldn't be read)
//   no call, on the trial            a call adds 30 days after the trial
//   no call, on Starter              a call gives 30 days from the call
//   no call, otherwise               only the ask (a call gives a subscriber
//                                    or the reviewer nothing they lack)
function planMeetingBlock(invite, meet, plan) {
  const head = `<h2 class="title" id="meet">Talk to us</h2>`;
  if (invite.met || plan.met) {
    let line = "Thanks for the call.";
    if (plan.reason === "call" && plan.endsAt) line += ` It added ${CALL_DAYS} days of ${TIER_NAMES.plus}, which run until ${endTime(plan.endsAt)}.`;
    else if (plan.tier === "starter" && !plan.unread && plan.trialEndsAt) line += ` The ${CALL_DAYS} days of ${TIER_NAMES.plus} it added ended ${endTime(plan.trialEndsAt)}.`;
    return `${head}
<p class="meta">${escapeHtml(line)}</p>`;
  }
  if (!meet) return "";
  const adds =
    plan.reason === "trial"
      ? ` A call adds ${CALL_DAYS} days of ${TIER_NAMES.plus} after your trial ends: ${planLimitsText(PLUS)}.`
      : plan.tier === "starter" && !plan.unread
        ? ` After the call, you get ${CALL_DAYS} days of ${TIER_NAMES.plus}: ${planLimitsText(PLUS)}.`
        : "";
  return `${head}
<p>Book a short call and tell us how you use Afterword.${escapeHtml(adds)}</p>
<p><a class="button" href="${escapeHtml(meet)}">Book a call</a></p>`;
}

// openSignup / request: OPEN_SIGNUP is on, and the reader's page_requests row (or null).
// connector: { notes, paused, connections } for the notes block, or null when
// they couldn't be loaded. invite: referrals.summary(), or null. origin: this
// deployment's origin, for the invite link. serverUrl: this deployment's /mcp.
// meet: the link that books a call (/meet), or null. plan: the reader's plan
// (src/plan.js) when PAYWALL_START is set, else null and the page reads as
// before plans. billing: what the plan card's billing actions need (see
// planActions), or null for none.
export function renderAccountPage({
  email,
  account,
  follows,
  next,
  openSignup = false,
  request = null,
  connector = { notes: [], paused: false, connections: [] },
  invite = null,
  origin = PRODUCTION_ORIGIN,
  serverUrl = resourceUrl(PRODUCTION_ORIGIN),
  meet = null,
  plan = null,
  billing = null,
}) {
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
${openSignup ? openSignupBlock(request, email) : ""}${connectCard(serverUrl)}
${notesBlock(connector)}
${plan?.paywall ? `${planBlock(plan, billing)}\n` : ""}${meetingBlock(invite, meet, plan)}
${inviteBlock(invite, origin, plan)}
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

// /privacy is indexable and in the sitemap (scripts/build-site.js): people
// check it before they connect an assistant, and its canonical names the
// production page even when built on a preview.
export const PRIVACY_TITLE = "Privacy and cookies · Afterword";
export const PRIVACY_DESCRIPTION =
  "What Afterword keeps about you, which services see your requests, which cookies it sets, and how to see or delete your notes.";

// openSignup: OPEN_SIGNUP is on at build time, so the page also covers pages
// made on request for readers outside SIGDOC. connectorRerank: OPENAI_API_KEY
// is set at build time, so find_papers (api/mcp.js) sends requests to OpenAI.
export const PRIVACY_UPDATED = "9 December 2026";

// appSearch: AFTERWORD_API_ORIGIN is set, so an assistant's searches go
// through the app's searchPapers function (Paperclip, then OpenAlex if it
// fails) and nothing is re-ranked by OpenAI. signupAnalytics:
// POSTHOG_PROJECT_TOKEN is set, so the server, the app and the functions send
// the product analytics events listed in docs/analytics/events.md. The name
// dates from when the sign-up event was the only one. webAnalytics: this
// production build puts PostHog's cookieless snippet on /about and /connect
// (src/webAnalytics.js). The app, the consent banner and session recordings
// (public/replay.js) are described whatever the settings: every page loads
// that file.
export function renderPrivacyPage({ openSignup = false, connectorRerank = false, appSearch = false, signupAnalytics = false, webAnalytics = false } = {}) {
  // PostHog's row under Processors: recordings always (the banner is on every
  // page), then whichever of the other two this build sends.
  const posthogGets = [
    "session recordings, if you allow them on the banner",
    webAnalytics ? "the anonymous page-visit records described under “Page visits”" : "",
    signupAnalytics
      ? "the records described under “Product analytics”: what happened and a few counts, under a random account ID. Never your email address, the words of your notes or searches, or which papers"
      : "",
  ].filter(Boolean);
  const assistantSearch = appSearch
    ? "your assistant writes a short search phrase for each request. That phrase goes to Afterword’s search service, which runs on Google Cloud, and from there to Paperclip, a search index of research papers. If Paperclip can’t answer, the same phrase goes to OpenAlex instead"
    : `up to ten words of each request your assistant sends go to OpenAlex as a search${connectorRerank ? ", and the whole request goes to OpenAI to sort the results" : ""}`;
  const noteSearch = appSearch
    ? "that note’s search phrase takes the same route"
    : `up to ten of its words go to OpenAlex${connectorRerank ? " and the note’s text goes to OpenAI to sort the results" : ""}`;
  const body = `<h1 class="title">Privacy and cookies</h1>
<p class="meta">Updated ${PRIVACY_UPDATED}</p>
<section class="prose">
<h2>Who runs Afterword</h2>
<p>Golden Huang builds and runs Afterword. Write to <a href="mailto:${CONTACT}">${CONTACT}</a> about anything on this page.</p>

<h2 id="how">How these lists are made</h2>
<p>Every page starts from public records: a published paper (for almost every page, one in the SIGDOC 2026 proceedings, with its title, authors and abstract) and the author’s recent papers on OpenAlex. We find those papers through the author ID OpenAlex lists on that paper, not by searching for a name. Papers to read next come from OpenAlex and arXiv.</p>
<p>A language model writes the text. OpenAI’s models shortlist the closest papers, then choose three and write the reason, the summary and the next step, or write three study ideas. They read public titles and abstracts and, for some authors, the limitations and future-work sections of their papers. When they pick your weekly ideas, they also read the papers you follow and your answer to “What are you working on now?”. They never see your email address.</p>
<p>To find recent papers for those ideas, up to ten words taken from your answer (never the whole answer) are sent to OpenAlex as a search. OpenAlex is a public index of research papers.</p>
<p>If you use Afterword in Claude or ChatGPT, ${assistantSearch}. We don’t keep the request. To limit use and count returning users, we keep only the time and a one-way hash of where it came from, for 15 days: the IP address and, from ChatGPT, also the anonymous user ID ChatGPT sends, or your account if you’ve connected it. Each note your assistant saves is logged the same way, with your account’s hash, to limit saves a day.${signupAnalytics ? " Each request is also counted in our product analytics (see “Product analytics” below): which tool ran and how it ended, never its words." : ""}</p>
<p id="assistant">You can also connect your AI assistant to your Afterword account. Then, while it helps you, it can save short notes about what you’re working on, where you’re stuck and questions you have open. Your assistant writes each note itself: no chat text is sent to us, and your assistant never sees your email address. Notes are used only to find papers for you: in your own searches now, and in your own weekly briefing once it uses them. They are never shown to anyone else or on any public page. When your assistant searches on one of your notes, ${noteSearch}. Before a note is saved, anything that looks like a password, key or email address is removed from it.</p>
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
<h2 id="app">The Afterword app</h2>
<p>At afterword.fyi you can also sign in to the Afterword app with your Google account. Google tells us your name, email address and profile picture. The app keeps:</p>
<ul>
<li>your email address, your name (or, without one, the part of your email before the @) and when you joined;</li>
<li>the notes you write about your work, and the ones your connected assistant saves;</li>
<li>the papers you save to your library;</li>
<li>the briefings it writes for you, with the papers in them.</li>
</ul>
<p>To find papers for a note, a short search phrase made from it goes to Paperclip, a search index of research papers, or to OpenAlex. When you type about your work, Anthropic’s Claude turns what you wrote into a note. When it writes a briefing, Claude reads your notes and the papers it found, and writes why each paper fits. Claude never sees your email address. Briefings are emailed to you.</p>

<h2 id="cards">Paper cards</h2>
<p>You can ask your connected assistant to vet an arXiv paper, and we may email you a card for a paper in your weekly briefing. A card gives the paper’s main claim, the experiment behind it, a few quotes from the paper and a reading path, plus one line on how it bears on your work.</p>
<p>To write a card, the paper’s full text from arXiv and your saved notes are sent to Anthropic’s Claude. Claude never sees your email address. A program then checks every quote word for word against the paper and drops any it can’t find.</p>
<p>Cards are stored in the Afterword app’s database. The part about the paper is stored once for each version of the paper and shared by everyone who gets a card for it. The line on your work is stored only with your own card. Each card has its own page at a long random link that can’t be guessed; anyone you give that link to can open it, and the page is not listed or indexed. When a vet follows one of your searches, we keep the arXiv IDs from that search for a day, to count where vets start.</p>
<p>Every card has a “Something on this card is wrong” link. What you write there is stored with the card’s link and emailed to Afterword, so Golden can read it the same day.</p>
<p>Card emails have their own stop link, separate from the weekly email’s unsubscribe link. Card pages are never recorded by session replay, even if you chose <strong>Allow</strong> on the banner.</p>

<h2>What an account stores</h2>
<p>When you tap “Get next week’s” and type the code we email you, Afterword creates an account. It stores:</p>
<ul>
<li>your email address, and that you proved it by typing the code;</li>
<li>sign-in sessions: a cookie on your device and a matching session record on our side, so you stay signed in;</li>
<li>the papers you follow, with an “I’m an author” flag on each;</li>
${openSignup ? `<li>if you ask for a page about your own paper: that paper’s DOI, the OpenAlex author ID you picked and the address of your page;</li>\n` : ""}<li>your answer to “What are you working on now?”, if you give one, with the time you saved it;</li>
<li>a random unsubscribe token, so the link in each weekly email works without signing in;</li>
<li>if you connect an AI assistant: the notes it saves, stored in the Afterword app’s database (Google Firebase) with the notes you add in the app, kept until you delete them one by one on your account page or in the app, and whether you’ve paused saving. Notes saved by an earlier version of Afterword may still sit in our older database, which your account page and your assistant no longer reach; write to us and we’ll delete them;</li>
<li>your invite code, made when you first see it on your account page. If someone joins through your link, we store that they did, whether they’ve used Afterword in their assistant yet, and a one-way hash of their email address with dots and “+” tags removed, so one inbox counts once. You see only how many joined, never who. If you joined through someone’s link, the same row records that.</li>
<li>if you subscribe to ${TIER_NAMES.plus}: your Stripe customer and subscription IDs, which plan you chose, its status and when it renews, and, when your first purchase brings months of Claude Pro, that they are owed and when we sent them. Never your card or bank details;</li>
<li>if you connect an AI assistant: which app you connected and the tokens it signs in with, stored only as one-way hashes. Each token lasts an hour, and the app can renew it as long as it is used at least once every 30 days. Disconnect on your account page ends them at once.</li>
</ul>
<p>To limit how often a code can be sent, we keep a short log of code requests: a one-way hash of the email address and of the IP address, and the time. Rows are deleted after a day. When an app registers to connect to Afterword, we keep a one-way hash of the IP address it registered from for an hour, to limit registrations.</p>

<h2 id="cookies">Cookies and browser storage</h2>
<p>Afterword sets two cookies of its own, both only on afterword.fyi:</p>
<ul>
<li><strong>aw_session</strong> keeps you signed in to your account and connect pages. It is set when you type your sign-in code and lasts as long as that sign-in, about a week. Signing out deletes it.</li>
<li><strong>aw_ref</strong> is set only when you open someone’s invite link. It remembers that invite for 30 days, so that if you make an account, it counts for them. It is deleted once you sign in.</li>
</ul>
<p>Both are marked HttpOnly, so scripts on the page can’t read them, and Secure, so they only travel over HTTPS. If you sign in to the Afterword app, Google’s Firebase keeps your sign-in in your browser’s storage, and signing in with Google opens a Google window that uses Google’s own cookies.</p>
<p>The first time you open a page, a banner asks whether PostHog, our analytics service, may record your visits (see “Session recordings”). Until you choose <strong>Allow</strong>, PostHog sets no cookie and keeps nothing in your browser, on any page or in the Afterword app. If you allow it, PostHog sets an analytics cookie on afterword.fyi whose name starts with <strong>ph_</strong>, and keeps a copy of it in your browser’s storage. It holds a random ID for your browser and the current visit, so that the pages you see on one visit are recorded together. It lasts a year unless you delete it.</p>
<p>Your answer is kept in your browser’s storage as <strong>aw_consent</strong>, so we ask only once. It never leaves your browser. <button type="button" class="link-button" data-consent-reset hidden>Change your choice</button></p>
<p>We use no advertising cookies, and nothing we set is shared with another site. The PostHog cookie is the only one not needed for something you asked for, which is why we ask before setting it. The app loads its fonts and icons from Google Fonts, so your browser asks Google for them, which shows Google your IP address.</p>
<p>You can delete these cookies in your browser’s settings at any time. If you block them, you can still read every public page, but you can’t stay signed in.</p>

<h2 id="recordings">Session recordings</h2>
<p>If you allow it on the banner, every page of afterword.fyi (except paper card pages) and the Afterword app loads PostHog, an analytics service, in your browser. It records your visits as session replays: what the page showed, where you moved, clicked and scrolled, the pages you went to, and errors and load times, so we can watch where Afterword is confusing or broken. What you type into form fields, such as your email address, sign-in code or a note, is hidden before it leaves your browser, but other text on the page, such as your note and paper titles, is recorded. PostHog also receives your IP address and browser, and works out a rough location from the IP address. Recordings are kept for 30 days. If you choose <strong>No thanks</strong>, no recording is made and PostHog is not loaded for it.</p>

<h2>Click tracking</h2>
<p>Each link in a weekly email goes through afterword.fyi first. We count the open with a random code made for that email, the link’s place in it, the paper it led to and the time, with no IP address, user agent or cookie. We can match the code to your account, so we know which ideas you open.${signupAnalytics ? " The click is also counted in our product analytics under the same code: which kind of pick it was and its place in the email, not which paper." : ""} Email opens are not tracked.</p>
<p>Opening a recommended paper from an author page is counted by page and position only, with no IP address, user agent or account. We keep the page, which link on it (a study idea or a reading-list pick, and its place in the list), the paper it led to and the time.</p>

${
  webAnalytics
    ? `<h2 id="visits">Page visits</h2>
<p>Two pages, afterword.fyi/about and afterword.fyi/connect, send PostHog an anonymous record of each visit: the page address, the page you came from, your browser and device type, how fast the page loaded and when you left. On afterword.fyi/connect it also records which app you chose (ChatGPT, Claude, Claude Code, Cursor or Grok) and which of its buttons you pressed. These records set no cookie and store nothing on your device. PostHog counts visitors with a one-way hash that changes every day and does not store your IP address. Nothing ties a visit to your email address or your account, and no other page sends these records. If you chose <strong>Allow</strong> on the banner, these two pages are recorded like every other page instead, as described under “Session recordings”.</p>

`
    : ""
}${
  signupAnalytics
    ? `<h2 id="analytics">Product analytics</h2>
<p>To see which parts of Afterword people use, we send a record of certain actions to PostHog, an analytics service. Each record says what happened, with a few counts or settings. It never holds your email address, the words of a note, search or answer, or which paper was involved.</p>
<p>Records are tied to a random ID for your account, so one person’s actions can be seen together. They cover:</p>
<ul>
<li>making an account: how you signed up, how many papers you followed, whether you came through an invite, and when that invite is counted for the person who sent it;</li>
<li>each time your assistant uses Afterword: which tool it called, whether it worked, how long it took, which assistant app and version it was, and counts such as how many papers came back. When an assistant first opens a connection or asks which tools Afterword has, that is recorded too, with the app’s name and version;</li>
<li>connecting or disconnecting an assistant, declining to connect one, pausing saving, and deleting a note on your account page;</li>
<li>opening your account page, with counts of what it showed, such as papers followed, notes and connected apps, and which plan you are on and why;</li>
<li>subscribing to ${TIER_NAMES.plus}: opening the payment page (which plan you picked), opening Manage billing, your subscription starting, changing or ending (its plan and status), and months of Claude Pro being owed and sent. Never your email address, card details or Stripe IDs;</li>
<li>answering or skipping “What are you working on now?”;</li>
<li>the weekly email: that one was written for you and how many ideas it held, each paper link you open (its kind and place in the email) and unsubscribing;</li>
<li>paper cards: asking your assistant to vet a paper and how that request started, whether a card was made (or the reason it wasn’t), a card being emailed to you, opening a card’s page, reporting something wrong on a card and stopping card emails. Never the paper, its quotes, your notes or what you wrote in a report;</li>
<li>in the Afterword app: signing in, adding or resolving a note, saving or removing a Library item, a briefing being built for you, and the steps you take on the welcome page.</li>
</ul>
<p>When nobody is signed in (an assistant searching without an account, an invite link being opened${openSignup ? ", a step at afterword.fyi/start" : ""}), the record carries a new random ID each time and is not tied to a person.</p>
<p>Most of these records are sent by our servers, so PostHog sees neither your IP address nor your browser. The Afterword app is the exception, and only if you chose <strong>Allow</strong> on the banner. Then your browser talks to PostHog itself: it sends the app actions only your browser sees (signing in, adding or resolving a note, the welcome-page steps) and the address of each app page you open, PostHog sees your IP address and browser, and PostHog keeps a random ID in a cookie and in your browser’s storage, under a name starting with <strong>ph_</strong>, so your visits stay together. It also records the app as described under “Session recordings”. Without Allow, the app’s browser sends PostHog nothing.</p>

`
    : ""
}<h2>Processors</h2>
<ul>
<li><strong>Neon</strong> hosts the database, runs sign-in (accounts, sessions and codes) and sends the sign-in codes.</li>
<li><strong>OpenAI</strong> writes the reading lists and ideas from public paper text. For your weekly ideas it also receives the papers you follow and your answer to “What are you working on now?”, never your email address.${connectorRerank && !appSearch ? " When your assistant searches on one of your notes, it also receives that note’s text." : ""}</li>
<li><strong>OpenAlex</strong> receives the search words described above, never your email address.</li>
<li><strong>Google</strong> (Firebase and Google Cloud) runs the Afterword app: Google sign-in, the app’s database (your notes, library and briefings) and the code that finds papers and writes briefings${appSearch ? ", and the search service your assistant’s phrases pass through" : ""}. Google Fonts serves the app’s fonts.</li>
<li><strong>Anthropic</strong> turns what you write into notes and writes your app briefings, from your notes and the papers found for them, and writes paper cards from a paper’s text and your saved notes, never your email address.</li>
<li><strong>Paperclip</strong> receives the search phrases made from your notes${appSearch ? " and from your assistant’s searches" : ""}, never your email address.</li>
<li><strong>PostHog</strong> receives ${posthogGets.join("; ")}.</li>
<li><strong>Stripe</strong> takes payment if you subscribe to ${TIER_NAMES.plus}. It receives your email address and the payment details you enter on its checkout page, which Afterword never sees or stores. Stripe renews your subscription until you cancel it. Its billing page, opened from Manage billing on your account page, is where you manage or cancel your subscription.</li>
<li><strong>Resend</strong> sends the weekly emails, app briefings and card emails, and the “Something on this card is wrong” reports to Afterword.</li>
<li><strong>Vercel</strong> hosts the site.</li>
</ul>
<p>We don’t sell your data, share it for advertising, or let anyone else use it for their own purposes.</p>

<h2>Unsubscribe, delete your account, or take a page down</h2>
<ul>
<li><strong>Unsubscribe:</strong> every weekly email has a one-click unsubscribe link. It stops weekly emails without signing in. Card emails have their own stop link, which stops card emails only.</li>
<li><strong>Delete your account:</strong> ${DELETE_NOTE} That removes your email, sessions, followed papers, your answer, and any notes and assistant connections, and, if you use the Afterword app, your app sign-in, library and briefings.</li>
<li><strong>Take a page down:</strong> removal takes down the public page and its listing on the index and author pages. Anyone who already signed up keeps getting their own weekly email (they asked for it). To stop those too, say so in your email.</li>
<li><strong>See, correct or get a copy of your data:</strong> write to <a href="mailto:${CONTACT}">${CONTACT}</a> from the address you signed up with. We answer within 30 days.</li>
</ul>

<h2>Children</h2>
<p>Afterword is for researchers and is not meant for anyone under 16. If you think a child has made an account, write to us and we will delete it.</p>

<h2>Changes to this page</h2>
<p>The date at the top changes whenever this page does. If a change affects how we use data you have already given us, we will email you before it takes effect.</p>
</section>`;
  const url = `${PRODUCTION_ORIGIN}/privacy`;
  const head = `<link rel="canonical" href="${url}">\n<meta name="description" content="${escapeHtml(PRIVACY_DESCRIPTION)}">\n${socialTags(url, PRIVACY_TITLE, PRIVACY_DESCRIPTION)}`;
  return layout({ title: PRIVACY_TITLE, body, footer: "", head, indexable: true });
}
