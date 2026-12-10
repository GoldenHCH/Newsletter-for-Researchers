import { SESSION_COOKIE, defaultStore, nextBriefing, readBody, readCookie, redirect, sameOriginPost, send, sessionCookie } from "../src/accounts.js";
import { BILLING_NOTICES, appLabel, renderAccountPage, renderSignInPage, renderUnverifiedPage } from "../src/accountPages.js";
import { anonymousEvent, trackLater, vetCardEmailStoppedEvent, vetCardOpenedEvent, vetCardWrongReportedEvent } from "../src/analytics.js";
import { sendWithResend } from "../src/authEmail.js";
import { FIREBASE_SESSION_COOKIE, SessionError, defaultFirebaseSession, firebaseSessionCookie } from "../src/firebaseSession.js";
import { isUnverified } from "../src/identity.js";
import { defaultNoteStore } from "../src/notes.js";
import { bearerToken, clientLabel, connectorOrigin, defaultOAuthStore, resourceUrl } from "../src/oauth.js";
import { openSignupEnabled } from "../src/openSignup.js";
import { billingConfigured, defaultBillingStore } from "../src/billing.js";
import { fallbackPlan, paywallOn, planFor, planProps } from "../src/plan.js";
import { escapeHtml } from "../src/site.js";
import { MEET_FROM, defaultReferralStore, isCode, meetPath, meetingUrl, refCookie } from "../src/referrals.js";
import { defaultVetStore, isToken } from "../src/vetStore.js";
import {
  MAX_REPORT,
  renderCardPage,
  renderRefusedPage,
  renderRemovedCardPage,
  renderReportLimitPage,
  renderReportThanksPage,
  renderStopConfirmPage,
  renderStoppedPage,
  renderUnavailablePage,
} from "../src/vetPage.js";

// /account (vercel.json rewrite). GET: the signed-in view (followed papers,
// the next briefing date, the connector card and what the reader's assistant
// has saved) or, signed out, the email-code sign-in form.
// POST action=signout: end the session and clear the cookie.
// POST action=delete_note (note_id), pause (paused=1|0) or disconnect
// (client_id, which revokes every token that app holds for the reader): the
// connector controls (src/notes.js, src/oauth.js), then back to the card.
// With OPEN_SIGNUP on it also shows the reader's page request and the
// "Not at SIGDOC?" link.
// GET ?invite=<code> (vercel.json rewrites /invite/<code> here): sets the
// aw_ref cookie for 30 days and goes to /connect, so an account the visitor
// makes is credited to the inviter (api/verify.js, src/referrals.js). A code
// of the wrong shape goes to /connect with no cookie.
//
// /api/session (vercel.json rewrites it to ?session=1; it lives here because
// the Hobby plan's 12 functions are all taken): the Firebase session for the
// server pages (src/firebaseSession.js). The app's sign-in posts here before
// sending the reader back to /oauth/authorize.
//   POST   { idToken }  an ID token with a verified email → 204 and the
//                       __session cookie (7 days for a sign-in in the last 5
//                       minutes, else 15 minutes); 400 no_token, 401
//                       invalid_token, 403 unverified_email or cross_site, 503.
//   DELETE              ends both sessions and clears both cookies: revokes
//                       the reader's Firebase refresh tokens and clears
//                       __session, and ends and clears a Neon aw_session
//                       → 204 (503 if one couldn't be ended on the server,
//                       with both cookies cleared anyway). The app's
//                       sign-out (AuthService.signOut) calls it.
// Both must come from this site (src/accounts.js sameOriginPost).
//
// /api/connection (vercel.json rewrites it to ?connection=1): whether the
// reader's AI assistant has connected, for the app's /welcome pill. The app
// polls it every few seconds.
//   GET  Authorization: Bearer <Firebase ID token> (no recent sign-in
//        needed), or else the __session cookie
//        → 200 { connected, email?, client?, connectedAt? }; 401 no or bad
//        token; 403 from another site; 503 when Neon or Firebase can't be
//        reached. The ID token is not checked for revocation (no user lookup
//        on every poll; it lasts an hour at most). connected: a consent (oauth_families) not revoked that holds
//        a live access or refresh token; client: the app as /account names
//        it; connectedAt: when that consent was given; email: the verified
//        address on the token or cookie. No CORS: same-origin only.
//
// Signing out here (action=signout) ends the Neon session, clears both
// aw_session and __session, and goes to the app's /sign-in?signout=1, which
// signs out of the app too (AuthService.signOut, which calls DELETE
// /api/session). Otherwise the app's Firebase sign-in would stay in the
// browser and the next /oauth/authorize would mint a session for the last
// reader on a shared computer.
// A reader whose email matches an unverified app account (src/identity.js
// UnverifiedEmailError) gets a page saying so (409), not a 503.
//
// /card/<token> and /card/<token>/(wrong|open|stop) (vercel.json rewrites
// them to ?card=<token>&act=…; here for the same 12-function reason): the vet
// card (docs/designs/vet-card.md, src/vetPage.js, src/vetStore.js). The token
// is the recipient's link; an unknown token and a removed card get the same
// 404 page.
//   GET  /card/<t>         the card. The relevance line shows: the token is
//                          the recipient's, so no session is checked (that
//                          would cost a network call per view).
//   POST /card/<t>/wrong   text, 1 to 2000 characters after CRLF → LF (400 with the form open
//                          otherwise). Stored first (at most 5 per link, then
//                          429), then card emails pause ("wrong_report") and a
//                          notice goes to VET_REPORT_TO (hello@ by default)
//                          from cards@ with the paper, the token and the text.
//                          A notice or pause that fails is logged; the report
//                          stays stored. Then a thank-you page.
//   POST /card/<t>/open    the page's own script, once per load → 204 always.
//                          Counted (vet_card_opened) only for a same-site post
//                          and a live card, so a link scanner's GET counts nothing.
//   GET  /card/<t>/stop    asks; POST opts the card's reader out of card emails.
//                          Works for a removed card too (the tombstone keeps
//                          whose it was), though its page is the 404 page.
// Every POST must come from this site (src/accounts.js sameOriginPost):
// wrong and stop answer 403 otherwise.
//
// The plan card (PAYWALL_START set) also carries the billing actions
// (src/accountPages.js planActions, api/billing.js): subscribe or Manage
// billing when STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are set, and the
// reader's Claude Pro perk while it is owed (src/billing.js). Stripe's return
// URLs can't carry a #fragment, so GET /account?billing=done|cancel|portal|
// error answers 303 to /account?plan=<same>#plan, which lands the reader on
// the plan card with that notice's line (src/accountPages.js BILLING_NOTICES).
// The new query name keeps the redirect from repeating: a browser never
// sends the #plan back.
//
// PostHog (docs/analytics/events.md), keyed by the reader's uid and sent
// without waiting: account_viewed (counts, and with PAYWALL_START set the
// reader's tier and reason), note_deleted,
// note_saving_changed and connector_disconnected for the connector controls.
// An invite link opened sends invite_link_opened with no reader. The card
// routes send vet_card_opened, vet_card_wrong_reported and
// vet_card_email_stopped, keyed by the card's reader, with the card's source
// only: no paper, quote, note or report text. The
// session and connection routes send nothing: the app polls /api/connection.

const CONNECTOR_ACTIONS = new Set(["delete_note", "pause", "disconnect"]);
const CARD_ACTS = new Set(["wrong", "open", "stop"]);
export const CARD_SENDER = "Afterword cards <cards@afterword.fyi>";

// The signed-in page carries delete and disconnect buttons, so no other site may frame it.
const NO_FRAME = { "X-Frame-Options": "DENY", "Content-Security-Policy": "frame-ancestors 'none'" };
// The card pages carry the reader's token: no framing, and no Referer to arxiv.org.
const CARD_HEADERS = { ...NO_FRAME, "Referrer-Policy": "no-referrer" };

export function createHandler({
  store = () => defaultStore(),
  notes = () => defaultNoteStore(),
  oauth = () => defaultOAuthStore(),
  referrals = () => defaultReferralStore(),
  firebaseSession = () => defaultFirebaseSession(env),
  now = () => new Date(),
  env = process.env,
  analytics = trackLater,
  vet = () => defaultVetStore(env),
  billing = () => defaultBillingStore(env),
  notify = (message) => sendWithResend(message, { env: { ...env, EMAIL_FROM: CARD_SENDER } }),
} = {}) {
  const report = (event) => {
    try {
      analytics(event);
    } catch (err) {
      console.error(`[account] analytics: ${err.message}`);
    }
  };
  const readerEvent = (userId, event, properties = {}) => report({ distinctId: userId, event, properties });

  async function session(req, res) {
    const fail = (status, error) => send(res, status, { json: { error } });
    if (req.method !== "POST" && req.method !== "DELETE") {
      return send(res, 405, { json: { error: "method_not_allowed" }, headers: { Allow: "POST, DELETE" } });
    }
    if (!sameOriginPost(req)) return fail(403, "cross_site");
    if (req.method === "DELETE") {
      // Both sessions end and both cookies go, even when one can't be ended
      // on the server: this browser is signed out either way.
      const cleared = { "Set-Cookie": [firebaseSessionCookie(""), sessionCookie("")] };
      const ended = await Promise.allSettled([
        firebaseSession().end(readCookie(req, FIREBASE_SESSION_COOKIE)),
        (async () => {
          const token = readCookie(req, SESSION_COOKIE);
          if (token) await store().endSession(token);
        })(),
      ]);
      const failed = ended.filter((r) => r.status === "rejected");
      for (const r of failed) console.error(`[session] sign-out: ${r.reason?.message}`);
      return failed.length
        ? send(res, 503, { json: { error: "unavailable" }, headers: cleared })
        : send(res, 204, { html: "", headers: cleared });
    }
    try {
      const { cookie, maxAge } = await firebaseSession().start(readBody(req).idToken);
      return send(res, 204, { html: "", headers: { "Set-Cookie": firebaseSessionCookie(cookie, maxAge) } });
    } catch (err) {
      if (err instanceof SessionError) {
        console.log(`[session] refused: ${err.code}`);
        return fail(err.code === "no_token" ? 400 : err.code === "unverified_email" ? 403 : 401, err.code);
      }
      console.error(`[session] ${err.message}`);
      return send(res, 503, { json: { error: "unavailable" } });
    }
  }

  async function connection(req, res) {
    const fail = (status, error, headers = {}) => send(res, status, { json: { error }, headers });
    if (req.method !== "GET") return fail(405, "method_not_allowed", { Allow: "GET" });
    const site = req.headers?.["sec-fetch-site"];
    if (site && site !== "same-origin" && site !== "none") return fail(403, "cross_site");
    let user;
    try {
      // A header that is there decides, even when it is malformed: no falling back to the cookie.
      user = req.headers?.authorization
        ? await firebaseSession().idTokenUser(bearerToken(req), { checkRevoked: false })
        : await firebaseSession().user(readCookie(req, FIREBASE_SESSION_COOKIE));
    } catch (err) {
      console.error(`[connection] firebase: ${err.message}`);
      return fail(503, "unavailable");
    }
    if (!user) return fail(401, "unauthorized", { "WWW-Authenticate": "Bearer" });
    let row;
    try {
      row = await oauth().connectionStatus(user.user_id);
    } catch (err) {
      console.error(`[connection] ${err.message}`);
      return fail(503, "unavailable");
    }
    const email = user.email ? { email: user.email } : {};
    if (!row) return send(res, 200, { json: { connected: false, ...email } });
    return send(res, 200, { json: { connected: true, ...email, client: appLabel(row), connectedAt: new Date(row.connected_at).toISOString() } });
  }

  // The connector's half of the page. Null when it can't be loaded (say,
  // before migration 008 has run), so the rest of the page still shows.
  async function connector(userId) {
    try {
      const [list, paused, connections] = await Promise.all([notes().notes(userId), notes().paused(userId), oauth().connections(userId)]);
      return { notes: list, paused, connections };
    } catch (err) {
      console.error(`[account] connector: ${err.message}`);
      return null;
    }
  }

  // The invite link and what it has earned, or null when it can't be loaded
  // (before migration 009 has run), so the rest of the page still shows.
  async function invite(userId) {
    try {
      return await referrals().summary(userId);
    } catch (err) {
      console.error(`[account] invite: ${err.message}`);
      return null;
    }
  }

  // The reader's plan for the page's plan card (src/plan.js), only with
  // PAYWALL_START set; null without it, so the page reads as before. Read
  // without counting a referral. Starter's limits when it can't be read.
  async function plan(userId) {
    if (!paywallOn(env)) return null;
    try {
      return planFor(await referrals().usePlan(userId, undefined, { count: false }), { now: now(), env });
    } catch (err) {
      console.error(`[account] plan: ${err.message}`);
      return fallbackPlan(userId, { env });
    }
  }

  // What the plan card's billing actions need (src/accountPages.js
  // planActions), only with the plan card shown. The perk is null when it
  // can't be read (before migration 014), so the rest still shows.
  async function billingCard(userId, plan, query) {
    if (!plan?.paywall) return null;
    const configured = billingConfigured(env);
    let perk = null;
    if (configured) {
      try {
        perk = await billing().perk(userId);
      } catch (err) {
        console.error(`[account] perk: ${err.message}`);
      }
    }
    const notice = typeof query?.plan === "string" && Object.hasOwn(BILLING_NOTICES, query.plan) ? query.plan : null;
    return { configured, notice, perk };
  }

  async function connectorAction(userId, body) {
    if (body.action === "delete_note") {
      // Passed on as a string: a Neon row id or a Firestore document id, and
      // each store checks its own shape. This only drops what neither has.
      const id = typeof body.note_id === "string" ? body.note_id.trim() : "";
      if (/^[A-Za-z0-9_-]{1,128}$/.test(id) && (await notes().forget(userId, { id }))) readerEvent(userId, "note_deleted", { from: "account" });
    } else if (body.action === "pause") {
      const paused = body.paused === "1";
      await notes().setPaused(userId, paused);
      readerEvent(userId, "note_saving_changed", { paused, from: "account" });
    } else if (body.action === "disconnect" && typeof body.client_id === "string") {
      await oauth().disconnect(userId, body.client_id);
      readerEvent(userId, "connector_disconnected", { client: clientLabel(body.client_id), from: "account" });
    }
  }


  // A wrong report's same-day notice to Golden: which paper, which link, what
  // the reader wrote, and whether card emails paused.
  function reportNotice({ card, token, text, reportId, paused }) {
    const paper = `${card.arxivId}v${card.version}`;
    const lines = [
      `A reader says something on a vet card is wrong.`,
      ``,
      `Paper: ${paper} (https://arxiv.org/abs/${paper})`,
      `Card token: ${token}`,
      `Source: ${card.source}`,
      `Card emails: ${paused ? "paused until you clear vetEmail/_paused" : "NOT paused (the pause failed; see the logs)"}`,
      ``,
      `Report:`,
      text,
    ];
    const body = lines.join("\n");
    return {
      to: env.VET_REPORT_TO || "hello@afterword.fyi",
      subject: `Vet card reported wrong: ${paper}`,
      text: body,
      html: `<pre style="white-space:pre-wrap;font:14px/20px ui-monospace,Menlo,monospace">${escapeHtml(body)}</pre>`,
      idempotencyKey: `vet-report-${reportId}`,
    };
  }

  async function cardRoute(req, res) {
    const token = String(req.query.card ?? "");
    const act = req.query.act;
    const page = (status, html) => send(res, status, { html, headers: CARD_HEADERS });
    const gone = () => page(404, renderRemovedCardPage());
    if (act !== undefined && !CARD_ACTS.has(act)) return gone();

    if (act === "open") {
      // 204 whatever happens: the page's script doesn't wait on this.
      if (req.method === "POST" && sameOriginPost(req) && isToken(token)) {
        try {
          const found = await vet().cardByToken(token);
          if (found?.card) report(vetCardOpenedEvent({ userId: found.card.uid, source: found.card.source }));
        } catch (err) {
          console.error(`[card] open: ${err.message}`);
        }
      }
      return send(res, req.method === "POST" ? 204 : 405, { html: "", headers: req.method === "POST" ? {} : { Allow: "POST" } });
    }

    const allowed = act === "wrong" ? ["POST"] : act === "stop" ? ["GET", "POST"] : ["GET"];
    if (!allowed.includes(req.method)) {
      if (act === "wrong" && req.method === "GET" && isToken(token)) return redirect(res, `/card/${token}`);
      return send(res, 405, { html: "", headers: { Allow: allowed.join(", ") } });
    }
    if (req.method === "POST" && !sameOriginPost(req)) return page(403, renderRefusedPage());
    if (!isToken(token)) return gone();

    let found;
    try {
      found = await vet().cardByToken(token);
    } catch (err) {
      console.error(`[card] ${err.message}`);
      return page(503, renderUnavailablePage());
    }
    // A removed card's link can still stop card emails; nothing else.
    if (act === "stop" && found?.removed && found.uid) found = { card: { uid: found.uid, source: found.source } };
    if (!found?.card) return gone();
    const { card, paper } = found;

    if (act === "stop") {
      if (req.method === "GET") return page(200, renderStopConfirmPage(token));
      try {
        await vet().optOut(card.uid);
      } catch (err) {
        console.error(`[card] stop: ${err.message}`);
        return page(503, renderStopConfirmPage(token));
      }
      report(vetCardEmailStoppedEvent({ userId: card.uid, source: card.source }));
      return page(200, renderStoppedPage());
    }

    if (act === "wrong") {
      // Browsers send a textarea's line breaks as CRLF; counted as LF, so
      // the length check matches the form's maxlength.
      const sent = readBody(req).text;
      const raw = typeof sent === "string" ? sent.replace(/\r\n?/g, "\n") : undefined;
      const text = typeof raw === "string" ? raw.trim() : "";
      if (!text || text.length > MAX_REPORT) {
        const error = text ? `Keep it to ${MAX_REPORT} characters (this is ${text.length}).` : "Say what’s wrong before sending.";
        return page(400, renderCardPage({ paper, card, token, report: { error, text: typeof raw === "string" ? raw : "" } }));
      }
      let saved;
      try {
        saved = await vet().saveReport({ token, text });
      } catch (err) {
        console.error(`[card] report not stored: ${err.message}`);
        return page(503, renderCardPage({ paper, card, token, report: { error: "We couldn’t save that. Try again in a minute.", text } }));
      }
      if (saved.limited) return page(429, renderReportLimitPage());
      report(vetCardWrongReportedEvent({ userId: card.uid, source: card.source }));
      // The report is stored; from here a failure is logged, never shown.
      let paused = true;
      try {
        await vet().pauseEmails("wrong_report");
      } catch (err) {
        paused = false;
        console.error(`[card] pause emails: ${err.message}`);
      }
      try {
        await notify(reportNotice({ card, token, text, reportId: saved.id, paused }));
      } catch (err) {
        console.error(`[card] report ${saved.id} stored, notice failed: ${err.message}`);
      }
      return page(200, renderReportThanksPage());
    }

    // The page. The token is the recipient's, so the relevance line shows
    // without a session check.
    return page(200, renderCardPage({ paper, card, token }));
  }

  return async function handler(req, res) {
    if (req.query?.session !== undefined) return session(req, res);
    if (req.query?.connection !== undefined) return connection(req, res);
    if (req.query?.card !== undefined) return cardRoute(req, res);
    const code = req.method === "GET" ? req.query?.invite : undefined;
    if (code !== undefined) {
      report(anonymousEvent("invite_link_opened", { valid: isCode(code) }));
      return redirect(res, "/connect", isCode(code) ? { "Set-Cookie": refCookie(code) } : {});
    }
    if (req.method === "GET" && typeof req.query?.billing === "string" && Object.hasOwn(BILLING_NOTICES, req.query.billing)) return redirect(res, `/account?plan=${req.query.billing}#plan`);
    const token = readCookie(req, SESSION_COOKIE);
    if (req.method === "GET" && req.query?.meet !== undefined) {
      // Counted under the reader when this browser is signed in, so the click
      // joins their limit message and the boost; else with no reader. A
      // session that can't be read never stops the redirect.
      const to = meetingUrl(env);
      const properties = { from: MEET_FROM.has(req.query?.from) ? req.query.from : null, offered: Boolean(to) };
      let reader = null;
      try {
        reader = token ? await store().sessionUser(token) : null;
      } catch (err) {
        console.error(`[account] meet: ${err.message}`);
      }
      if (reader) readerEvent(reader.user_id, "meeting_link_opened", properties);
      else report(anonymousEvent("meeting_link_opened", properties));
      return redirect(res, to ?? "/account");
    }
    try {
      const db = store();
      if (req.method === "POST") {
        // A post from another site, or one that doesn't say where it came from, does nothing.
        if (!sameOriginPost(req)) return redirect(res, "/account");
        const body = readBody(req);
        if (CONNECTOR_ACTIONS.has(body.action)) {
          const user = await db.sessionUser(token);
          if (!user) return redirect(res, "/account");
          await connectorAction(user.user_id, body);
          return redirect(res, "/account#assistant");
        }
        if (body.action === "signout") {
          const cleared = { "Set-Cookie": [sessionCookie(""), firebaseSessionCookie("")] };
          try {
            await db.endSession(token);
          } catch (err) {
            // This browser is signed out either way.
            console.error(`[account] signout: ${err.message}`);
          }
          return redirect(res, "/sign-in?signout=1", cleared);
        }
        return redirect(res, "/account");
      }
      const user = await db.sessionUser(token);
      if (!user) return send(res, 200, { html: renderSignInPage() });
      const { account, follows } = await db.account(user.user_id);
      const openSignup = openSignupEnabled();
      const request = openSignup ? await db.pageRequest(user.user_id) : null;
      const card = await connector(user.user_id);
      const invited = await invite(user.user_id);
      const readerPlan = await plan(user.user_id);
      const billed = await billingCard(user.user_id, readerPlan, req.query);
      readerEvent(user.user_id, "account_viewed", {
        follow_count: follows.length,
        subscribed: Boolean(account) && !account.unsubscribed_at,
        note_count: card ? card.notes.length : null,
        connected_app_count: card ? card.connections.length : null,
        saving_paused: card ? Boolean(card.paused) : null,
        invites_counted: invited ? invited.counted : null,
        met: invited ? Boolean(invited.met) : null,
        ...planProps(readerPlan, env),
      });
      return send(res, 200, {
        html: renderAccountPage({
          email: user.email,
          account,
          follows,
          next: nextBriefing(now()),
          openSignup,
          request,
          connector: card,
          invite: invited,
          origin: connectorOrigin(req, env),
          serverUrl: resourceUrl(connectorOrigin(req, env)),
          meet: meetingUrl(env) ? meetPath("account") : null,
          plan: readerPlan,
          billing: billed,
        }),
        headers: NO_FRAME,
      });
    } catch (err) {
      console.error(`[account] ${err.message}`);
      if (isUnverified(err)) return send(res, 409, { html: renderUnverifiedPage(), headers: NO_FRAME });
      return send(res, 503, { html: renderSignInPage() });
    }
  };
}

export default createHandler();
