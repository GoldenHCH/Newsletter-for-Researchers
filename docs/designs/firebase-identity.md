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
- Legacy rows keep working through a resolver used wherever a stored user id
  is read: an id that parses as a uuid is a Neon id, mapped to a Firebase uid
  with the existing `createUidFor` logic; anything else is already a uid.
  Access tokens issued before the switch carry Neon ids, so `api/mcp.js`
  resolves `auth.userId` the same way until those tokens expire (the longest
  is the refresh-token family lifetime in `src/oauth.js`).
- `scripts/backfill-firebase-uids.js`: dry run by default. For each Neon user
  id found in the tables above, look up the email in `neon_auth.user`, find
  or create the verified Firebase user, and print the planned `update … set
  user_id = <uid> where user_id = <neon id>` per table. With `--apply` it runs
  them in one transaction per user and fills `accounts.email`. Refuses to run
  without `--apply` writing anything, and never touches Firestore except to
  create missing Auth users when applying.
- After the backfill, the resolver and `createUidFor` go, and `neon_auth`
  stops being read anywhere.

### Order for a deploy

1. Run migration 011 (type change only; no data moves).
2. Deploy the code that accepts both id shapes and the new sign-in.
3. Run the backfill dry run, review, then `--apply`.
4. Turn off Neon Auth's webhook, remove `NEON_AUTH_URL`.

## Decisions needed

- Keep the 6-digit email code for sign-up (in house, as above), or move the
  follow forms to Google / email-link sign-in?
- Is migrating the user columns of `accounts`, `follows`, `page_requests`,
  the `oauth_*` tables and `referrals` in scope for the next pass?
