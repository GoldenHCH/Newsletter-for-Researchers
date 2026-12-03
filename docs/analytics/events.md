# PostHog events

Every event Afterword sends to PostHog (project "Afterword"). A product change
that adds, changes or removes something a user can do updates this file in the
same commit (see `CLAUDE.md`, "Product analytics").

Some counts don't come from PostHog: the launch gate's repeat callers are
counted from Neon `mcp_calls` (`find_papers` calls per caller) and from
Firestore `notes/`.

## Conventions

- **Names:** `object_verb`, past tense, snake_case: `signed_up`, `paper_saved`,
  `briefing_sent`. Properties are snake_case too.
- **Who:** `distinctId` is the reader's user id as the server holds it: their
  Firebase uid. Every Neon Auth id is resolved to it before use
  (`src/identity.js`: sessions, OAuth tokens and account rows all carry the
  uid), so the app (`identify(uid)`) and the server land on one PostHog
  person. Never an email.
- **No reader:** an action with nobody signed in (a signed-out connector call,
  a `/start` step, an invite link) uses `anonymousEvent()`: a random id each
  time and `$process_person_profile: false`, so it counts without making a
  person. It is not a funnel across steps.
- **Weekly email links:** the click route knows only the email's link token.
  `scripts/send.js` aliases `email:<token>` to the reader's uid when it writes
  the email, and the click is sent under `email:<token>`, so PostHog puts it
  on the reader. No reader data goes into `email-links.json`.
- **Never sent:** email addresses, IPs, note text, search queries, paper DOIs
  or titles, tokens other than the email link token above. Send counts, flags
  and enum values instead (`paper_count: 3`, `source: "mcp"`). posthog-node
  leaves GeoIP off by default.
- **Where:** send from the server when the server knows the action happened
  (it can't be blocked and isn't double-counted). Root code uses `track()` or
  `trackLater()` in `src/analytics.js`; `functions/` uses
  `AnalyticsService` in `functions/src/shared/analytics.service.ts`
  (`POSTHOG_PROJECT_TOKEN` Firebase secret); `app/` uses `AnalyticsService` in
  `app/src/app/core/services/analytics.service.ts` (posthog-js) only for what
  only the browser sees. Design: `docs/designs/posthog-app-and-functions.md`.
- **Failure:** analytics never fails or slows the user's action. `track()`
  swallows errors and gives up after 2 s. Request handlers use `trackLater()`,
  which hands the flush to Vercel's `waitUntil` and returns at once, and wrap
  the call so even a throw can't reach the response.
- **Privacy page:** `/privacy` tells readers what is sent, in its “Product analytics”, “Page visits” and “Session recordings” sections (`renderPrivacyPage` in `src/accountPages.js`). A new kind of event, or a new property that says more about a reader, updates that page in the same commit.
- **Consent:** anything in the browser that sets PostHog's `ph_` cookie waits
  for **Allow** on the consent banner (`public/replay.js`, answer kept in
  `localStorage` as `aw_consent`). That covers session replay on every page
  and all of the app's posthog-js. Server-side events and the cookieless
  page-visit snippet set nothing in the browser and don't wait. See "Session
  replay and the consent banner" below.
- **Test accounts:** events keyed by user must skip, or count apart, the
  directory reviewer (`directory-reviewer`) and the demo account
  (`demo-researcher`). See the reviewer section below.

## Events

| Event | Sent from | When | Properties |
|-------|-----------|------|------------|
| `signed_up` | `api/verify.js` via `trackSignup` | A good code creates a new account | `flow` (`follow` \| `signin`), `paper_count`, `invited`, `page_request` |
| `referral_recorded` | `api/verify.js` | A new account made with an invite cookie is recorded as the inviter's referral | `flow` |
| `referral_counted` | `api/mcp.js` (`referrals.use` callback) | The invited reader's first signed-in `find_papers` or `record_work` counts the referral | none |
| `connector_tool_called` | `api/mcp.js` | Every tool call. Signed out: anonymous | `tool` (`find_papers` \| `record_work` \| `get_work_context` \| `resolve_work` \| `forget_work` \| `search_library`), `outcome` (`ok` \| `tool_error` \| `limited` \| `paused` \| `signin_required` \| `unavailable`), `signed_in`, `client` (`clientLabel`: `dcr`, `cimd:claude.ai`, …; null signed out), `assistant` (`anthropic` \| `openai` \| `cursor` \| null, signed-out `find_papers` only), plus per tool: `find_papers` `from_note`, `paper_count`; `record_work` `daily_sync`, `kind`, `has_angle`, `keyword_count`, `has_project`, `limit` (`day` \| `open`, when limited); `get_work_context` `daily_sync`, `open_note_count`; `resolve_work` `daily_sync`; `forget_work` `all`, `deleted_count`; `search_library` `has_query`, `has_note_id`, `result_count` |
| `connector_connected` | `src/oauthServer.js` token | A code is exchanged for the first tokens (refreshes don't count) | `client` |
| `connector_consent_denied` | `src/oauthServer.js` authorize | The reader presses Cancel on the consent page | `client` |
| `connector_disconnected` | `api/account.js` | Disconnect on `/account` | `client`, `from` (`account`) |
| `note_deleted` | `api/account.js` | A note deleted on `/account` (the assistant's deletes are `forget_work`) | `from` (`account`) |
| `note_saving_changed` | `api/account.js` | Pause or Resume saving on `/account` | `paused`, `from` (`account`) |
| `account_viewed` | `api/account.js` | A signed-in `/account` view | `follow_count`, `subscribed`, `note_count`, `connected_app_count`, `saving_paused`, `invites_counted` (each null when its block couldn't load) |
| `invite_link_opened` | `api/account.js` (`/invite/<code>`) | Anyone opens an invite link. Anonymous | `valid` |
| `working_on_answered` | `api/profile.js` | The "What are you working on now?" step is saved or skipped | `saved` |
| `start_step_viewed` | `api/start.js` | Each GET of `/start` (not HEAD). Anonymous | `step` (`search` \| `results` \| `author_pick` \| `email` \| `later` \| `error`), `result_count` (results), `author_count` (author_pick), `input` (`doi` \| `id`, a pasted link), `error` (`not_found` \| `no_doi` \| `empty` \| `no_author` \| `unavailable`) |
| `briefing_email_written` | `scripts/send.js` | The weekly study-ideas email is written for a reader (not `--redo`, not a trial). Golden sends these by hand, so this is the nearest the code gets to "sent" | `idea_count`, `kinds` (`now` \| `history` \| `followed`, one per idea), `fallback_count`, `author` |
| `briefing_link_clicked` | `api/email-open.js` (`/e/<token>/<n>`) | A paper link in the weekly email is opened (GET only). Sent under `email:<token>` | `kind`, `fallback`, `position` |
| `briefing_unsubscribed` | `api/unsubscribe.js` | A POST that turns weekly emails off | `via` (`one_click` \| `page`) |

### Functions (`functions/`)

Keyed by `request.auth.uid` or the note's `userId`, sent with the
`POSTHOG_PROJECT_TOKEN` secret, each capture flushed (2 s cap) before the
function returns.

| Event | Sent from | When | Properties |
|-------|-----------|------|------------|
| `library_item_saved` | `saveItem` | An item from a briefing is saved to the Library | none |
| `library_item_unsaved` | `unsaveItem` | A Library item is removed | none |
| `work_described` | `describeWork` | The app turns the reader's words into a note draft (welcome or Notes) | `saved` (the welcome flow saves it at once), `kind` |
| `briefing_built` | `buildFirstBriefing`, `buildBriefingNow`, `weeklyBriefing` | A briefing build finishes for a reader | `trigger` (`first` \| `now` \| `weekly`), `status` (`ready` \| `failed` \| …), `emailed` (Resend accepted the briefing email), `note_source` (`first` only: `app` \| `mcp`) |

### App (`app/`, posthog-js)

Production builds only, only when the Vercel build had
`POSTHOG_PROJECT_TOKEN` (`scripts/build-app.js` passes it to `ng build
--define`; it is PostHog's public write-only key), and only for a reader who
chose **Allow** on the consent banner. Without a yes posthog-js is never
imported, so none of the events below are sent and no `ph_` cookie is set;
`AnalyticsService` starts it the moment the banner's `aw-consent` event says
yes. posthog-js loads in its own lazy chunk with `person_profiles:
"identified_only"` and session replay on; autocapture, surveys, feature
flags, heatmaps, web vitals, dead and rage clicks and exception capture are
off. It uses `advanced_disable_feature_flags`, not `advanced_disable_flags`:
replay needs PostHog's remote config, which the second one blocks.
`identify(uid)` runs when Firebase reports a signed-in reader and `reset()` on
sign-out, so app events land on the same person as the server's. No email or
name is sent as a person property.

| Event | Sent from | When | Properties |
|-------|-----------|------|------------|
| `$pageview`, `$pageleave` | posthog-js (`capture_pageview: "history_change"`) | Each route the app shows (`/notes`, `/briefings/<id>`, `/library`, `/welcome`, …) | PostHog defaults (URL, referrer) |
| `consent_allowed` | `AnalyticsService.start` | The reader presses Allow on the banner while in the app (not on later visits) | `surface` (`app`) |
| `signed_in` | `AuthService.signInWithGoogle` | Google sign-in completes | `method` (`google`) |
| `note_added` | `NotesService.create` | A note saved from the Notes page | `kind`, `from` (`notes`) |
| `note_resolved` | `NotesService.resolve` | A note marked resolved in the app | `from` (`app`) |
| `welcome_assistant_selected` | `WelcomePageComponent.onTabChange` | The reader picks an assistant tab on `/welcome` | `assistant` |
| `welcome_text_copied` | `WelcomePageComponent.onCopied` | A welcome step's text (server URL, prompt, …) is copied | `key`, `assistant` |

`scripts/send.js` also sends a PostHog alias per new email: `email:<token>` →
the reader's uid (see "Weekly email links" above). It is not an event.

`signed_up` events sent before the switch to the uid are keyed by the Neon
Auth id. `scripts/posthog-alias-neon-ids.js` (one-off, dry run by default)
aliases each Neon id to its uid so those readers are one person. Until it is
run with `--apply`, older `signed_up` history doesn't join up.

## Web analytics (anonymous)

Public pages send anonymous browser events through the posthog-js snippet in
`src/webAnalytics.js`. It runs in production builds only, with
`cookieless_mode: "always"` and `person_profiles: "never"`. Autocapture,
replay, surveys, flags, rage clicks, dead clicks, heatmaps and exception
capture are off, and `capture_performance` is `{ web_vitals: true,
network_timing: false }`. These events have no user ID, IP or
cookie, so the "Who" rule above doesn't apply to them. Adding a page here
means adding it to this table. A visitor who chose Allow on the consent
banner gets the full PostHog on these pages instead (next section).

| Event | Pages | Properties |
|-------|-------|------------|
| `$pageview`, `$pageleave` | `/about`, `/connect` | PostHog defaults (URL, referrer) |
| `$web_vitals` | `/about`, `/connect` | PostHog defaults |
| `connect_clicked` | `/connect` (`public/copy.js`, when someone presses an app's button). It shows which setup button people use; whether the connection then worked shows in `connector_connected` | `app` (`claude` \| `grok` \| `cursor` \| `claude_code` for the add buttons; `claude_sync` \| `grok_sync` for Turn on the daily sync) |

PostHog drops these events until "Enable cookieless tracking" is on in the
project (Settings > Project > Web analytics). It was off on 2026-11-26.

## Session replay and the consent banner

`public/replay.js` is on every server page (`layout()` in `src/site.js`) and
in the app shell (`app/src/index.html`, with `data-posthog="app"`). It shows
the banner until the visitor answers, keeps the answer in `localStorage` as
`aw_consent`, and clears any `ph_` cookie or storage on every page load
without a yes. It is off on `localhost`.

| Where | Without a yes | After Allow |
|-------|---------------|-------------|
| Server pages | Nothing from PostHog | `replay.js` loads PostHog with its `2025-05-24` defaults: replay, `$pageview`/`$pageleave`, autocapture, under an anonymous `ph_` id |
| `/about`, `/connect` | The cookieless snippet above | The same as other server pages; the cookieless snippet reads `aw_consent` and steps aside, so one page never runs two copies. A yes given on one of these pages takes effect from the next page load |
| App | Nothing from the browser | The app's own posthog-js (table above), with replay |

| Event | Sent from | When | Properties |
|-------|-----------|------|------------|
| `consent_allowed` | `public/replay.js` | Allow is pressed on a server page (not on later visits). On `/about` and `/connect` it goes through the cookieless snippet when that is running, so it is anonymous there | `surface` (`page`) |

## Not tracked yet

What users can already do that sends no event. Close these as you touch them.

- The consent banner's **No thanks**: nothing is sent, on purpose. A no to tracking is not tracked, so the answer rate is not known; only `consent_allowed` is counted.
- App events for readers who have not allowed the banner: `signed_in`, `note_added`, `note_resolved` and the welcome events are sent only after Allow, so their counts are a floor. The server-side and functions events above are not affected.
- App: the demo account's email/password sign-in (only Google sends `signed_in`), and the app as served from Firebase Hosting (`afterword-fyi.web.app`), which is built without the token. Briefing views are `$pageview`s, not their own event.
- Functions: `seedDemo` (demo data only). `searchPapers` and `searchLibrary` send nothing on purpose: only the connector calls them, and `connector_tool_called` already counts each call.
- Weekly email opened: the study-ideas email has no open pixel and Golden sends it by hand, so only link clicks are seen. Real sent, delivered and opened counts would come from Resend's webhooks if the send moves to Resend.
- Pages: `/account` sign-out (`action=signout` doesn't look the reader up, and a lookup only for analytics isn't worth a query), and the app's `/api/session` and `/api/connection` (polled every few seconds; the app's own events should cover sign-in).

## The directory reviewer account is not a user

The Claude Connectors Directory reviewer signs in with a fixed code (`src/reviewer.js`, runbook in `docs/build/go-live.md` step 12). Its Firebase uid is always `directory-reviewer`. Keep it out of every count of real users:

- **PostHog:** its sign-in sends nothing: the reviewer branch of `api/verify.js` returns before the account row, the referral, `signed_up` and `referral_recorded`. Its connector use does send events, under distinct id `directory-reviewer`: `connector_connected`, `connector_consent_denied` and one `connector_tool_called` per tool call. Nothing in the code skips them, so filter out distinct id `directory-reviewer` in every PostHog insight and funnel, as you already must for `demo-researcher`.
- **Firebase Auth sign-ups:** leave out uid `directory-reviewer`, as you already leave out `demo-researcher`.
- **Repeat callers (`mcp_calls`):** its `find_papers` calls still go into the log, so the rate limit applies, under caller `user:directory-reviewer`. Its `record_work` day-cap rows use the same caller. Leave out that caller's hash:

  ```sql
  -- sha256('user:directory-reviewer')
  select caller_hash, count(*) from mcp_calls
  where tool = 'find_papers' and ts > now() - interval '14 days'
    and caller_hash <> 'd53b533d3aa48c4f1fa4e3971640ac519c59d4a748089d99354e4cec3e45dedb'
  group by caller_hash having count(*) >= 3;
  ```

- **Firestore:** leave out `notes`, `library` and `briefings` documents where `userId == 'directory-reviewer'`.
- **Vercel logs:** its sign-ins log `[signup] reviewer code request: no email sent` and `[verify] reviewer: signed in | wrong code | limited | error`. They never log the address or the code.
