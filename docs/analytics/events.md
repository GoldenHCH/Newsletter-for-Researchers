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
- **Test accounts:** events keyed by user must skip, or count apart, the
  directory reviewer (`directory-reviewer`) and the demo account
  (`demo-researcher`). See the reviewer section below.

## Events

| Event | Sent from | When | Properties |
|-------|-----------|------|------------|
| `signed_up` | `api/verify.js` via `trackSignup` | A good code creates a new account (the directory reviewer never sends it) | `flow` (`follow` \| `signin`), `paper_count`, `invited`, `page_request` |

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

## The directory reviewer account is not a user

The Claude Connectors Directory reviewer signs in with a fixed code (`src/reviewer.js`, runbook in `docs/build/go-live.md` step 12). Its Firebase uid is always `directory-reviewer`. Keep it out of every count of real users:

- **PostHog:** its sign-in sends nothing. The reviewer branch of `api/verify.js` returns before the account row, the referral and `signed_up`. Any event added later that is keyed by uid must skip `directory-reviewer`, or count it apart, as it already must for `demo-researcher`.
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
