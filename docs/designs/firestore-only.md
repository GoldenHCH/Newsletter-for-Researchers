# Proposal: Firestore as the only database

Status: proposal, not built. Written 2026-11-20. It builds on
`docs/designs/firebase-identity.md`: it keeps that doc's **Sign-in** section
and replaces its **Data** section (see "How this changes the identity plan").

## Where things stand

Two databases:

- **Firestore** (project `afterword-fyi`) holds the product: `users/`,
  `notes/`, `library/`, `briefings/`, `items/`, `sources/`. The app, the
  Cloud Functions and the connector's notes (`src/firestoreNotes.js`) use it.
- **Neon Postgres** holds 13 tables that only the connector, the server pages
  and the weekly email use (`db/migrations/001`–`010`), plus Neon Auth's
  `neon_auth.user` and `neon_auth.session`.

The connector already needs both on most requests: an access token is checked
in Neon, then notes are read in Firestore, with `createUidFor` mapping the Neon
user id to a Firebase uid in between.

## Why Firestore and not Postgres

- The app reads Firestore directly through its client SDK and security rules,
  and every Cloud Function is written against it. Moving those to Postgres
  would mean an API layer in front of the app and rewriting the functions.
  Moving the Neon side means rewriting five store modules that already sit
  behind small interfaces.
- Identity is going to Firebase Auth anyway (`firebase-identity.md`). Once it
  does, every Neon row is keyed by a Firebase uid, and Neon holds no product
  data, only connector bookkeeping.
- None of the Neon tables needs SQL. They are lookups by key, append-only
  logs, counts over a time window, and a few read-check-write steps that
  Firestore transactions cover.

What we give up: ad-hoc SQL over the analytics (see "Reading the analytics"),
and foreign keys with `on delete cascade` (account deletion becomes an explicit
function, see "Deleting an account").

## How this changes the identity plan

`firebase-identity.md` proposes migration 011 (re-type every `user_id` column
to `text`), a resolver that rewrites Neon-keyed rows on touch, and a backfill
script. All of that rewrites rows in Neon, which this plan then deletes.

Instead, the user id is mapped once, while rows are copied: the copy script
(below) reads each Neon row, maps its `user_id` to a Firebase uid with the
existing `createUidFor` logic, and writes the Firestore document under the uid.
Nothing in Firestore is ever keyed by a Neon id. So:

- **Dropped from the identity plan:** migration 011, migrate-on-touch, the
  merge rules (they move into the copy script), the "token rotation maps the
  id" fix, and `scripts/backfill-firebase-uids.js`.
- **Kept:** the whole **Sign-in** section (`/api/session`, the session
  cookie, the app's return path, the in-house 6-digit code). Its
  `email_codes` table becomes the Firestore collection `emailCodes/`.
- **Still needed for a while:** one resolver at the edge. Until the Firebase
  sign-in ships, `sessionUser` still returns a Neon id; it maps it to the uid
  (`createUidFor`, cached per instance) and every store below sees only uids.

## Collections

Every new collection is server-only: written and read with the Admin SDK from
Vercel, denied to clients in `firestore.rules`. Field names are camelCase as in
the app's collections. Times are Firestore `Timestamp`s. `expireAt` is a
[TTL field](https://firebase.google.com/docs/firestore/ttl): Firestore deletes
the document some time after it (usually within 24 hours), so every query that
cares about expiry still filters on time itself, as the SQL does today.

| Neon table | Firestore | Document id | Notes |
|---|---|---|---|
| `accounts` | `accounts/{uid}` | uid | No `email` field: the send and the page-request tools ask Firebase Auth (`getUsers`, with `emailVerified`), as the SQL joins `neon_auth.user`. `unsubscribeToken` and `referralCode` are found by `where(...)`; uniqueness rests on randomness (32 and 8 random base64url chars), as it effectively does now. Kept apart from the app's `users/{uid}` on purpose: that doc's client rules allow only `email`, `displayName`, `createdAt` on create. |
| `follows` | `follows/{uid}_{sha256(doi)}` | composite | Fields `userId`, `doi`, `isAuthor`, `createdAt`. A DOI contains `/`, which a document id can't. |
| `send_log` | `sendLog/{auto}` | auto | `expireAt` = `ts` + 1 day replaces the purge. Limit checks are two `count()` queries (`emailHash` + `ts`, `ipHash` + `ts`). |
| `page_requests` | `pageRequests/{uid}` | uid (one per reader) | `pageId` unique by randomness. The numeric `id` goes: a request's id is the reader's uid, so `npm run request` / `request:ready` take the uid. |
| `referrals` | `referrals/{refereeUid}` | uid | Unique `emailKey` checked inside the `attribute` transaction (a query in a transaction locks what it reads). Counted referrals: `count()` on `referrerId` with `countedAt != null`. |
| `mcp_calls` | `mcpCalls/{auto}` | auto | `expireAt` = `ts` + 15 days replaces the 1-in-20 purge. Per call: two `count()` queries over the last hour (`tool` + `callerHash` + `ts`, `tool` + `ipHash` + `ts`) run in parallel, then one `add`. Same sliding window as today. |
| `oauth_clients` | `oauthClients/{sha256(clientId)}` | hash | A CIMD client id is a URL. Fields as the table. The DCR hourly cap is a `count()` on `kind` + `ipHash` + `createdAt`; `ipHash` is cleared an hour on by the same query-then-batch-update the registration runs today. |
| `oauth_families` | `oauthFamilies/{familyId}` | familyId | `expireAt` is pushed to the latest refresh token's expiry + 7 days each time tokens are issued, so an empty family is deleted by TTL, not by the purge's `not exists`. |
| `oauth_codes` | `oauthCodes/{codeHash}` | codeHash | `expireAt` = `expiresAt` + 7 days. |
| `oauth_tokens` | `oauthTokens/{tokenHash}` | tokenHash | `expireAt` = `expiresAt` + 7 days. Written with `revokedAt: null`, so `connections` can query `userId` + `revokedAt == null` + `expiresAt > now`. |
| `scans`, `clicks`, `email_clicks` | `scans/`, `clicks/`, `emailClicks/` | auto | Insert only, kept as long as the tables keep them (no TTL). |
| `work_items` | — | — | Retired in 010. Not copied; it goes with the final Neon export. |
| `neon_auth.*` | — | — | Replaced by Firebase Auth (identity plan), which also becomes the one place an email address is kept. |
| (new) `email_codes` | `emailCodes/{emailHash}` | emailHash | From the identity plan's sign-up code. `expireAt` = expiry. |

New composite indexes go in `firestore.indexes.json`, and the TTL fields as
`fieldOverrides` with `"ttl": true` (check that the `firebase-tools` that
`npx -y` fetches deploys it; if not, `gcloud firestore fields ttls update`).

### The OAuth steps that need a transaction

`src/oauth.js` relies on single SQL statements being atomic. Each becomes one
Firestore transaction (the Admin SDK locks what a transaction reads, so a
concurrent writer waits or retries):

- **`spendCode`**: read the code; if `usedAt` is set, return
  `{ reused: true }` with its `familyId`; else set `usedAt` and return it.
- **`issueTokens`**: read the family; if `revokedAt` is set, return
  `{ issued: false }`; else set `issuedAt` and `expireAt` and create both
  token documents. This keeps today's guarantee: a revoke that commits first
  makes the issue see `revokedAt`, and a revoke that commits after it finds
  the new tokens and revokes them.
- **`rotateRefresh`**: read the token; check kind, `revokedAt` and expiry;
  set `revokedAt` and `lastUsedAt`; or report reuse.
- **Revoking a family** (reuse, Disconnect): set the family's `revokedAt`
  first, then query its live tokens and unused codes and revoke them in a
  batch. Same order as the SQL.
- **`accessToken`** (every `/mcp` call): a plain `get`, then an `update` of
  `lastUsedAt` only when it is more than 5 minutes old, so a busy session
  doesn't cost a write per call.

### Deleting an account

Today deleting a `neon_auth.user` row cascades through every table. After the
move, one function `deleteAccount(uid)` (in `src/accounts.js`) deletes
`accounts/{uid}`, the reader's `follows`, `pageRequests`, `referrals` (as
referee; as referrer the credit goes with it), every `oauthFamilies` /
`oauthCodes` / `oauthTokens` document with their `userId`, their `notes/`, and
then the Firebase Auth user. Deletions are by email to the builder today, so
this is called from a script, `scripts/delete-account.js <email>`, dry run by
default.

### Reading the analytics

Today they are read with SQL in the Neon console (for example the Phase 0
"callers with 3 or more calls" count). Options:

1. **The "Stream Firestore to BigQuery" extension** on `scans`, `clicks`,
   `emailClicks` and `mcpCalls`. SQL again, in BigQuery's free tier.
2. **A script** (`scripts/stats.js`) that reads a collection and prints the
   few numbers we actually look at.

Recommendation: 2 now (it's an afternoon and needs no new service), 1 when a
question comes up that the script can't answer.

## Order

Each step ships on its own and leaves the site working.

1. **Firestore stores, not wired in.** Built 2026-11-21:
   `src/firestoreAccounts.js`, `src/firestoreOAuth.js`,
   `src/firestoreReferrals.js`, `src/firestoreLogs.js` (call log and click
   logs) and `src/firestoreSchema.js`, with the same methods and return shapes
   as the Neon stores, taking `firestore` (and `auth`) instead of `sql`.
   `sessionUser` / `endSession` stay on the Neon store until step 5. Tested in
   `test/firestoreStores.test.js` against `test/support/fakeFirestore.js`.
   Rules, indexes and TTL overrides are in the repo, **not yet deployed**
   (`firebase deploy --only firestore`, on Golden's say-so).
2. **Logs first.** Switch `scans`, `clicks`, `emailClicks`, `sendLog` and
   `mcpCalls` to Firestore. They hold no per-reader state, so there's nothing
   to map. Old rows stay in Neon until the final export. The redirect routes
   (`/c`, `/o`, `/e`) write their row with `waitUntil` from
   `@vercel/functions` (a new dependency) after sending the redirect, so
   loading `firebase-admin` never slows a click.
3. **Copy script.** `scripts/copy-neon-to-firestore.js`: dry run by default,
   prints per table what it would write. For each row it maps `user_id` to a
   uid (`createUidFor`: find or create the verified Firebase user by the
   `neon_auth.user` email) and writes the document by its id with
   `create()`, skipping documents that already exist, so re-running it is
   safe and never overwrites newer Firestore data. Merge rules for a uid that
   already has a document are the identity plan's: `accounts` fills only
   missing fields, `follows` OR-s `isAuthor`, one-per-reader documents keep
   the existing one. `--apply` writes.
4. **Cutover for the per-reader tables** (`accounts`, `follows`,
   `pageRequests`, `referrals`, the three `oauth*`): run the copy with
   `--apply`, deploy the code that uses the Firestore stores (with the edge
   resolver for Neon sessions), then run the copy again to pick up anything
   written to Neon in between. Token hashes are copied unchanged, so every
   connected assistant keeps working without signing in again. `firestoreNotes`
   stops taking `sql`: `workPaused` and the daily cap read Firestore. The
   privacy page (`src/accountPages.js`) is updated in the same deploy: it
   names Neon as a place reader data is kept, and that stops being true here.
5. **Firebase sign-in** (identity plan, steps 4 and 6): `/api/session`, the
   in-house email code on `emailCodes/`, Neon Auth removed. The edge
   resolver, `createUidFor` and every `neon_auth` read are deleted in the same
   change, since no Neon id can reach the code after it.
6. **Retire Neon.** `pg_dump` of the whole database kept outside the repo (it
   holds emails), then remove `@neondatabase/serverless`, `scripts/migrate.js`,
   `DATABASE_URL` and `NEON_AUTH_URL` on Vercel, and update `AGENTS.md`'s
   "Data and identity". The privacy page's "older database" line
   (`src/accountPages.js`) goes too, once the export is the only copy left. `db/migrations/` stays in git history. Deleting the
   Neon project is the last step and is Golden's to do.

## Testing

The stores take their client as an argument, and the tests pass a fake
(`fakeSql` in `test/connector.test.js`, `fakeFirestore` in
`test/firestoreNotes.test.js`). The Firestore stores follow the same pattern:
`fakeFirestore` grows range filters, `count()`, `create()` and a
`runTransaction` that runs its function once. That covers the logic.

What a fake can't show is that the transactions above really exclude each
other. For those (`spendCode`, `issueTokens` against a concurrent revoke,
`rotateRefresh` used twice at once), add `test/oauth.emulator.test.js`, run
with `npm run test:emulator` against the Firestore emulator already set up in
`firebase.json`. It stays out of `npm test` because the emulator needs Java.
Not written yet: this machine has no Java runtime, so it couldn't be run.

## Checks before building

- **Regions.** `vercel.json` sets no region (so functions run in `iad1`).
  Check the Firestore location in the console. If it's `nam5` or
  `us-central1`, each call from Vercel adds a cross-region round trip, and
  `/mcp` makes about four. If that's too slow, set the Vercel functions region
  next to Firestore.
- **Cost.** At today's traffic everything fits the free tier (50k reads and
  20k writes a day). The busiest path is `/mcp`: about 1 token read, 2 count
  queries (1 read each per 1,000 entries counted) and 1–2 writes per call.

## Decisions needed

- The identity plan's open question still applies: keep the 6-digit email
  code for sign-up (built in house), or move the follow forms to Google or
  email-link sign-in?
- Analytics: a script now and BigQuery later (recommended), or BigQuery from
  the start?
- Is an emulator-backed test run (needs Java locally) acceptable for the
  OAuth transactions?
- Where the final `pg_dump` is kept, and for how long.
