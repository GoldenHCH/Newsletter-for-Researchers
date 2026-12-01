# Analytics events

What Afterword counts and where. The server sends `signed_up` when the code sign-in makes a new account (`api/verify.js`, `src/analytics.js`). The browser sends `connect_clicked` from /connect, which shows which setup button people use; whether the connection then worked shows in the connector's OAuth clients and `mcp_calls`. The launch gate's repeat callers are counted from Neon `mcp_calls` (`find_papers` calls per caller) and from Firestore `notes/`.

| Event | Where it fires | Distinct id | Properties |
|---|---|---|---|
| `signed_up` | `api/verify.js`, the first time a code sign-in makes an `accounts` row | the Neon Auth user id | `flow`, `paper_count`, `invited`, `page_request` |
| `connect_clicked` | `public/copy.js`, when someone presses an app's button on /connect (production build only, through the cookieless web-analytics snippet in `src/webAnalytics.js`) | none: anonymous, `person_profiles: "never"` | `app`: `claude`, `grok`, `cursor` or `claude_code` |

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
