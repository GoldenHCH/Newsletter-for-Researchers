# Proposal: Firebase Auth as the only identity

Status: proposal, not built. Written 2026-11-10 during the repo merge
(afterword_build_doc into this repo). Notes already moved to Firestore; this
is the remaining duplicate.

## Where things stand

Two identities exist today:

- **Neon Auth** (`neon_auth.user`, `neon_auth.session`, the `aw_session`
  cookie). It signs in every server-rendered page: the paper-follow forms on
  `/a/<slug>` and `/r/<id>`, `/start`, `/account`, `/api/profile`, and the
  connector's OAuth sign-in (`src/oauthServer.js`, `accounts().sessionUser`).
  The access tokens the connector issues carry the Neon user id.
- **Firebase Auth**, used by the Angular app (`app/`, Google and the demo
  email/password account).

The connector bridges the two with `createUidFor` (`src/firestoreNotes.js`):
Neon user id → email in `neon_auth.user` → Firebase user with that verified
email (created if missing).

## Why it was not done in this pass

1. **Every Neon table keys users as `uuid references neon_auth."user"(id)`.**
   `accounts`, `follows`, `page_requests`, `oauth_families`, `oauth_codes`,
   `oauth_tokens` and `referrals` (migrations 002, 004, 008, 009). A Firebase
   uid is a 28-character string, not a uuid, and has no `neon_auth.user` row,
   so no new row can be written with a Firebase uid until those columns
   change type and drop the foreign key. That is a migration of exactly the
   tables this pass was told to leave alone.
2. **The email-code sign-up has no Firebase equivalent.** `/api/signup` and
   `/api/verify` send and check a 6-digit code through Neon Auth
   (`neonAuth().sendCode` / `signIn`, with `/api/auth-email` delivering the
   code through Resend). Firebase Auth has no email one-time code. Keeping
   the code UX means building our own code table and exchanging a custom
   token for an ID token over the Identity Toolkit REST API (needs the web
   API key on the server). Switching to Google sign-in or email links instead
   changes the sign-up the author pages and outreach rely on. That is a
   product decision, not a refactor.
3. **The weekly send and the page-request tools read email from
   `neon_auth.user`** (`sendReaders`, `requestById`, `referrals.attribute`).
   They need another source of the address: Firebase Auth `getUser`, or an
   `email` column on `accounts`.

## Proposed design

### Sign-in

- `/oauth/authorize` and `/account`, when signed out, redirect to the app's
  `/sign-in?returnUrl=<same-origin path>`. The sign-in component already reads
  `returnUrl` (`app/src/app/sign-in/sign-in.component.ts`), but it navigates
  with the Angular router. For a server path (`/oauth/…`, `/account`) it must
  instead POST the ID token to the server, then `window.location.assign` the
  path. About 20 lines in the component plus an allow-list of server paths.
- New endpoint `POST /api/session` (inside `api/account.js` or `api/mcp.js`:
  the Hobby plan's 12-function cap is already reached). Body: the Firebase ID
  token. It checks `sameOriginPost`, calls
  `auth.createSessionCookie(idToken, { expiresIn: 7 days })` after
  `verifyIdToken(idToken, true)` and a recent `auth_time` (Firebase requires a
  sign-in within 5 minutes), and sets `__session` (HttpOnly, Secure,
  SameSite=Lax). `DELETE` clears it and calls `revokeRefreshTokens`.
- `sessionUser(req)` becomes `auth.verifySessionCookie(cookie, true)` →
  `{ user_id: uid, email }`. `neonAuth()`, `endSession` and the
  `neon_auth.session` read go away.
- Email-code sign-up: keep the 6-digit code for follow forms by moving it in
  house (new table `email_codes`: email hash, code hash, expiry, attempts;
  delivered by the existing `codeEmail` / Resend path), then on a good code
  `getUserByEmail` or `createUser({ email, emailVerified: true })`,
  `createCustomToken(uid)`, exchange it at
  `identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken` for an
  ID token, and mint the session cookie as above. `/api/auth-email` and
  `NEON_AUTH_URL` then retire.

### Data

- Migration 011: for each user column above, drop the `neon_auth` foreign
  key and change the type to `text` (`alter column … type text using
  user_id::text`). Add `accounts.email text` for the send.
- **One resolver, one direction.** Every request that carries a Neon user id
  (a Neon session while it still exists, or a pre-switch access token)
  resolves it to the Firebase uid first, with the existing `createUidFor`
  logic, and from then on reads and writes only by uid. Nothing new is ever
  written under a Neon id once this code ships.
- **Migrate on touch.** When the resolver maps a Neon id and finds rows still
  keyed by it, it rewrites them to the uid in one transaction before going
  on, using the merge rules below. A returning reader therefore never sees an
  empty account, whatever sign-in they used.
- **Merge rules** (used by migrate-on-touch and the backfill alike, so a uid
  that already has rows never hits a key conflict): `accounts` keeps the uid
  row and fills only its null newsletter fields from the legacy row, keeping
  the earlier `unsubscribe_token` and `referral_code` if the uid row has none;
  `follows` inserts the legacy pairs `on conflict do nothing` (OR-ing
  `is_author`) and deletes the legacy rows; `page_requests` and `referrals`
  (one row per user) keep the existing uid row and delete the legacy one;
  `oauth_families`, `oauth_codes` and `oauth_tokens` have no per-user unique
  key and are simply updated.
- **Token rotation maps the id.** `issueTokens` copies the family's
  `user_id` into each new pair, so without a change a Neon-id family would
  live forever by rotating. The refresh grant resolves the family's user id
  and, if it was a Neon id, rewrites the family (and its live tokens) to the
  uid before issuing the new pair. Access tokens still in flight resolve on
  use as above.
- `scripts/backfill-firebase-uids.js`: dry run by default. For each Neon user
  id still found in the tables above, look up the email in `neon_auth.user`,
  find or create the verified Firebase user, and print the planned moves per
  table under the merge rules. With `--apply` it runs them in one transaction
  per user and fills `accounts.email`. It never writes without `--apply`, and
  touches Firebase only to create missing Auth users when applying.
  Re-running it is safe: a user with nothing left under a Neon id is skipped.

### Order for a deploy

1. Run migration 011 (type change only; no data moves).
2. Deploy the resolver, migrate-on-touch and the rotation fix, with sign-in
   still on Neon Auth. From here every new row is uid-keyed and every touched
   legacy row is moved.
3. Backfill: dry run, review, then `--apply`. This moves the readers who
   haven't come back since step 2.
4. Deploy the Firebase sign-in (`/api/session`, the app's return path, the
   in-house email code) and remove the Neon Auth sign-in.
5. Run the backfill again (dry run, then `--apply`) to catch any legacy row
   written between steps 3 and 4. Expect it to find nothing; the merge rules
   cover it if it does.
6. Turn off Neon Auth's webhook and remove `NEON_AUTH_URL`.

**When the resolver can go:** after step 5, once a check across `accounts`,
`follows`, `page_requests`, `referrals` and the three `oauth_*` tables finds
no `user_id` that parses as a uuid. Neon sign-in is gone by then, so no new
Neon id can appear; a pre-switch access token that is still live was mapped
when its family was rewritten. Then the resolver, `createUidFor` and every
read of `neon_auth` are deleted in one change.

## Decisions needed

- Keep the 6-digit email code for sign-up (in house, as above), or move the
  follow forms to Google / email-link sign-in?
- Is migrating the user columns of `accounts`, `follows`, `page_requests`,
  the `oauth_*` tables and `referrals` in scope for the next pass?
