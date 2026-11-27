# PostHog events

Every event Afterword sends to PostHog (project "Afterword"). A product change
that adds, changes or removes something a user can do updates this file in the
same commit (see `CLAUDE.md`, "Product analytics").

## Conventions

- **Names:** `object_verb`, past tense, snake_case: `signed_up`, `paper_saved`,
  `briefing_sent`. Properties are snake_case too.
- **Who:** `distinctId` is the account's Neon Auth user ID. Never an email.
- **Never sent:** email addresses, IPs, note text, search queries, paper DOIs
  or titles. Send counts, flags and enum values instead (`paper_count: 3`,
  `source: "mcp"`).
- **Where:** send from the server when the server knows the action happened
  (it can't be blocked and isn't double-counted). Root code uses `track()` in
  `src/analytics.js`. No PostHog client exists yet in `app/` or `functions/`;
  the first change there that needs one adds it and notes it below.
- **Failure:** analytics never fails or slows the user's action. `track()`
  swallows errors and gives up after 2 s.

## Events

| Event | Sent from | When | Properties |
|-------|-----------|------|------------|
| `signed_up` | `api/verify.js` via `trackSignup` | A good code creates a new account | `flow` (`follow` \| `signin`), `paper_count`, `invited`, `page_request` |

## Web analytics (anonymous)

Public pages send anonymous browser events through the posthog-js snippet in
`src/webAnalytics.js` (landing with the SEO work on
`claude-intern/seo-baseline`). It runs in production builds only, with
`cookieless_mode: "always"` and `person_profiles: "never"`. Autocapture,
replay, surveys, flags, rage clicks, dead clicks, heatmaps and exception
capture are off, and `capture_performance` is `{ web_vitals: true,
network_timing: false }`. These events have no user ID, IP or
cookie, so the "Who" rule above doesn't apply to them. Adding a page here
means adding it to this table.

| Event | Pages | Properties |
|-------|-------|------------|
| `$pageview`, `$pageleave` | `/about`, `/connect` | PostHog defaults (URL, referrer) |
| `$web_vitals` | `/about`, `/connect` | PostHog defaults |

PostHog drops these events until "Enable cookieless tracking" is on in the
project (Settings > Project > Web analytics). It was off on 2026-11-26.

## Not tracked yet

What users can already do that sends no event. Close these as you touch them.

- Connector: `record_work`, `find_papers`, `search_library` and the other tools in `api/mcp.js`; OAuth connect.
- Weekly email: sent, opened (`api/email-open.js`), link clicked, unsubscribed (`api/unsubscribe.js`).
- App (`app/`): sign-in, notes added or edited, library saves, briefing viewed, welcome steps.
- Functions (`functions/`): `searchPapers`, `searchLibrary`, briefing generation.
- Pages: `/start`, `/account`, `/profile`, referrals.
