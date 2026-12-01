# Proposal: PostHog in the app and the functions

Status: built 2026-11-27 on Golden's go-ahead, with `posthog-js` 1.455.4 in
`app/` and `posthog-node` 5.21.2 in `functions/` (6.x needs Node 22.22). What
shipped is listed in `docs/analytics/events.md`; this page keeps the
reasoning. Differences from the plan below: no `/ingest` reverse proxy yet,
library events carry no `kind`, and the briefing email is the `emailed` flag on
`briefing_built` rather than its own event. Before the next functions deploy:
`firebase functions:secrets:set POSTHOG_PROJECT_TOKEN` (the same value as on
Vercel), or the deploy stops to ask for it.

## The short answer

Use both, split by what each side knows:

- **`posthog-js` in `app/`** for what only the browser sees: sign-in, which
  page or briefing is opened, the welcome steps.
- **`posthog-node` in `functions/`** for what the server decides: a briefing
  built or emailed, an item saved, a note described. Same rule as the root:
  the server sends when it knows the action happened, so ad blockers can't
  hide it and a retried click isn't counted twice.

No alias work is needed to make them one person: see "Identity".

## Identity: already one id

The design in `docs/designs/firebase-identity.md` has shipped its "Data" half.
`src/identity.js` resolves every Neon Auth id to the reader's Firebase uid
before anything uses it: `accounts().sessionUser`, the OAuth store's codes and
tokens, `follow` and `referrals.attribute` all hand back the uid, and new rows
are keyed by it. So every root event in `docs/analytics/events.md` is already
keyed by the Firebase uid, and the one that wasn't (`signed_up`, which sent the
raw Neon id from `api/verify.js`) now uses the uid `follow` returns.

The app then needs only `posthog.identify(user.uid)` when Firebase reports a
signed-in user, and the functions use `request.auth.uid` (callables) or the
reader's `userId` field (the scheduled briefing). All three land on one
PostHog person with no alias.

**Left over:** `signed_up` events sent before this change carry Neon ids, so
those readers have a second, older PostHog person. `scripts/posthog-alias-neon-ids.js`
joins them: for each Neon Auth user with a verified Firebase user of the same
email it sends `alias({ userId: uid, alias: neonId })`. It is a dry run unless
`--apply`, never creates a Firebase user, and has `--only <neon id>` to try one
reader first. PostHog merges only when the aliased person isn't already
identified; server-captured persons aren't, so it should, but check that one
reader before running it for everyone. It hasn't been run.

## App (`app/`)

- Dependency: `posthog-js` (yarn, pinned like the rest of `app/package.json`).
- Config: the project API key (`phc_…`) and host in
  `app/src/environments/environment*.ts`. That key is public by design (it can
  only write events), so it is not a secret, but it lives only in the
  production environment so local runs and the emulators send nothing.
- Init once in `app.config.ts`, as a provider: `person_profiles:
  "identified_only"`, `autocapture: false`, `disable_session_recording: true`,
  `capture_pageview: "history_change"` (the router's navigations), and
  `api_host` pointed at a `/ingest` rewrite in `vercel.json` so blockers don't
  drop it (optional; PostHog's documented reverse proxy).
  Since the consent banner (`public/replay.js`), init waits for the reader's
  Allow and session replay is on; `docs/analytics/events.md` has the current
  options.
- `AuthService`: `identify(uid)` in the `onAuthStateChanged` handler,
  `reset()` in `signOut()`. No email, no name as person properties.
- Events (names follow the root's rules):

| Event | Where | Properties |
|-------|-------|------------|
| `signed_in` | `AuthService` after Google or the demo login | `method` (`google` \| `password`), `from` (`returnUrl` kind: `oauth` \| `app`) |
| `welcome_step_viewed` | `welcome/` | `step`, `assistant` (the picker's choice) |
| `briefing_viewed` | `briefings/` | `briefing_age_days`, `item_count` |
| `note_added`, `note_edited` | `notes/` (client writes with `source: "app"`) | `kind`, `has_angle` |

  Library saves are a callable (`saveItem`), so they belong to the functions
  side, not here.

## Functions (`functions/`)

- Dependency: `posthog-node`.
- Secret: `POSTHOG_PROJECT_TOKEN` with `defineSecret` in
  `functions/src/secrets.constants.ts`, beside `RESEND_API_KEY`, bound only to
  the functions that send events. It isn't sensitive, but a secret keeps it
  out of the repo and matches how the other keys are held. Host as a
  `defineString` param (default `https://us.i.posthog.com`).
- A `functions/src/shared/analytics.service.ts` with the root's behaviour:
  one client per instance, `flushAt: 1`, each capture flushed with a 2 s cap,
  errors logged and swallowed. A Cloud Function can be frozen after it
  returns, so it awaits the flush (no `waitUntil` there).
- Events:

| Event | Function | Properties |
|-------|----------|------------|
| `library_item_saved`, `library_item_unsaved` | `saveItem`, `unsaveItem` | `kind` (`paper` \| `post`), `from` (`briefing`) |
| `work_described` | `describeWork` | `from` (`welcome` \| `notes`), `keyword_count` |
| `briefing_built` | `buildFirstBriefing`, `buildBriefingNow` | `trigger` (`first` \| `now`), `item_count`, `paper_count`, `post_count` |
| `briefing_email_sent` | `weeklyBriefing`, per reader | `item_count`, `ok` (Resend's answer), no address |

  `searchPapers` and `searchLibrary` send nothing: only the connector calls
  them, and `connector_tool_called` already counts each call on the Vercel
  side.
- Deploys with `firebase deploy --only functions`, after
  `firebase functions:secrets:set POSTHOG_PROJECT_TOKEN`.

## Decisions needed

- Add `posthog-js` to `app/` and `posthog-node` to `functions/`?
- Create the `POSTHOG_PROJECT_TOKEN` Firebase secret (same value as Vercel's)?
- The `/ingest` reverse proxy in `vercel.json`: yes or no?
- The old Neon-id `signed_up` persons: leave or merge?
