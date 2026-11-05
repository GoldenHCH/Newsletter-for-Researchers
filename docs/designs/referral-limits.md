# Invites that raise the connector's limits

2026-11-05. Follows the halved limits (PR #27). Golden's aim: give readers a reason to bring in a labmate. At SIGDOC, readers said the papers that matter come from labmates and advisors.

## The rule

Each colleague who joins through a reader's invite link and then uses Afterword in their assistant raises that reader's limits by half. Being invited raises the new reader's limits by half. The total stops at 3x.

| Counted invites | Paper searches an hour | Notes a day | Open notes |
|---|---|---|---|
| 0 | 10 | 15 | 100 |
| 1 (or invited) | 15 | 22 | 150 |
| 2 | 20 | 30 | 200 (the limits before PR #27) |
| 4+ | 30 | 45 | 300 |

Only per-account limits scale. The limits on anonymous callers, sign-in codes and app registrations stop abuse, and invites don't change them.

## How it works

- **Link.** Each account has an 8-character `referral_code` (`accounts`, migration 009). It is made the first time the account page or a limit message needs it. The link is `/invite/<code>`. (`/r/` is taken by pages made on request.)
- **Opening the link** (`api/account.js`, `?invite=`): sets the `aw_ref` cookie (30 days, HttpOnly, SameSite=Lax) and redirects to `/connect`. A code of the wrong shape gets no cookie.
- **Signing up** (`api/verify.js`): when the code check creates the account row (`follow` returns `created`), the cookie's code is recorded as a `referrals` row. The cookie is cleared on any good code. A failed referral never blocks sign-in.
- **Counting** (`api/mcp.js` → `referrals.use`): the new reader's first signed-in `find_papers` or `record_work` sets `counted_at`. The same query returns the caller's multiplier, so a call adds one round trip.
- **Limits.** `find_papers` with a token runs at `user:<id>` with the scaled limit and is no longer held to the address cap. `record_work` passes the scaled caps to the note store. Both stores now enforce the daily cap. The Firestore store counts the day's saves in Neon's `mcp_calls` (`tool = 'record_work'`, with the account's hash in both hash columns), because counting them in Firestore would need a new composite index in the app's project.
- **Messages.** A signed-in reader's limit messages give the number that applies to them and their invite link, until they reach 3x.
- **Account page.** The "Invite a colleague" section shows the link, how many joined and used it, how many joined but haven't used it yet, and the limits now. It never shows who joined.

## Against gaming it

- No credit for your own account, or for an address that is your own inbox with dots or a `+tag` added.
- `referrals.email_key` (a hash of the address with dots and the `+tag` removed) is unique, so one inbox can count only once, for anyone.
- A referral counts only after the new reader connects an assistant and uses it. That takes an email code (capped per address and per IP) plus an OAuth connect.
- No same-IP rule: labmates on one university network are exactly who this is for.
- The reward is small (at most 3x of small limits), so nobody gains much by faking it.

## Not covered

- Sign-ups in the Afterword app (Firebase, `/sign-in`) don't create a Neon account, so they can't be credited. Only connector and `/account` sign-ups can.
- Deleting either account deletes the row, and with it the credit.
- Before migration 009 runs, everything falls back to the usual limits, and the account page leaves the invite section out.

## Rollout

1. Run `scripts/migrate.js` against production (009 can be run again safely).
2. Deploy. No new environment variables.
