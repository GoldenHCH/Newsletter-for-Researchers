import { neon } from "@neondatabase/serverless";

// One reader, one id: the Firebase uid (docs/designs/firebase-identity.md,
// "Data"). The Afterword app signs in with Firebase Auth; the server pages
// and the connector's email-code sign-in still use Neon Auth, whose user ids
// are uuids. Every path that carries a user id (a Neon session, an access or
// refresh token issued before the switch, a code sign-in) passes it through
// resolveUid first, and from then on reads and writes only by uid, so nothing
// new is written under a Neon id once this code ships.
//
// - A value that parses as a uuid is a Neon id: it is mapped to the Firebase
//   user with the same verified email (createUidFor's rules, below), and any
//   rows still keyed by it are moved to the uid first (migrateUser).
// - Anything else is already a Firebase uid (28 characters, never a uuid) and
//   comes back as it is, with no lookup.
//
// The resolver can go once no table holds a uuid-shaped user id any more and
// Neon sign-in is gone (the doc's "When the resolver can go").

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isNeonId = (id) => typeof id === "string" && UUID.test(id);

// Neon user id → { uid, email } of the reader's Firebase user, by email. The
// email comes from Neon Auth; a reader with no Firebase user yet gets one,
// verified, since Neon Auth already checked the address with a code. An
// existing Firebase user is adopted only if its email is verified: an
// unverified one may have been registered by someone else with that address.
// Looked up on every call, not cached, so a changed email or a re-linked
// Firebase user takes effect at once.
//
// That refusal is final until someone looks: the unverified user is never
// linked or marked verified, since whoever made it knows its password. The
// pages that resolve an id catch UnverifiedEmailError (isUnverified) and tell
// the reader to write to us (src/accountPages.js renderUnverifiedPage),
// instead of failing as if Afterword were down.
export const UNVERIFIED = "this email has an unverified Afterword app account";
export class UnverifiedEmailError extends Error {
  constructor() {
    super(UNVERIFIED);
    this.code = "unverified_email";
  }
}
export const isUnverified = (err) => err?.code === "unverified_email";

export function createFirebaseUserFor({ auth, sql }) {
  return async function firebaseUserFor(userId) {
    const [row] = await sql`select email from neon_auth."user" where id = ${userId}`;
    if (!row?.email) throw new Error("no Neon Auth user for this account");
    let user;
    try {
      user = await auth.getUserByEmail(row.email);
      if (user.emailVerified !== true) throw new UnverifiedEmailError();
    } catch (err) {
      if (err?.code !== "auth/user-not-found") throw err;
      try {
        user = await auth.createUser({ email: row.email, emailVerified: true });
      } catch (again) {
        // Another call made it first.
        if (again?.code !== "auth/email-already-exists") throw again;
        user = await auth.getUserByEmail(row.email);
        if (user.emailVerified !== true) throw new UnverifiedEmailError();
      }
    }
    return { uid: user.uid, email: row.email };
  };
}

// The uid alone, as the note store and search_library have always used it.
export function createUidFor({ auth, sql }) {
  const firebaseUserFor = createFirebaseUserFor({ auth, sql });
  return async (userId) => (await firebaseUserFor(userId)).uid;
}

// Migrate on touch: moves every row still keyed by a reader's Neon id to their
// uid, in one transaction, under the doc's merge rules, so a uid that already
// has rows never hits a key conflict:
//
// - accounts: with no uid row, the legacy row is renamed. With both, the uid
//   row stays and only its empty fields are filled from the legacy one: the
//   uid row's unsubscribe token and invite code are kept, and the legacy
//   ones used only where the uid row has none. A legacy token or code that
//   loses out is kept in legacy_unsubscribe_token / legacy_referral_code
//   (migration 011), which the unsubscribe and invite lookups also accept, so
//   links in emails already sent and invites already shared keep working.
//   Saving stays paused if either row paused it. The legacy
//   row is deleted in the same statement that reads it, so its unique token,
//   code and Stripe customer are free by the time the uid row takes them.
//   Billing (migrations 013 and 014) moves as one set, so a paying reader
//   never loses Plus in a merge: the legacy row's subscription (its id,
//   status, plan, period end and cancel flag) and Stripe customer replace
//   the uid row's when the uid row's subscription isn't live (active,
//   trialing, past_due) and the legacy one is live or the uid row has none;
//   otherwise the uid row keeps its own, and only fills a missing customer.
// - perks (one per reader and kind): an existing uid perk wins and the
//   legacy one is deleted; otherwise the legacy perk is re-pointed.
// - follows: the legacy pairs are added (on a paper both follow, is_author is
//   OR-ed), then the legacy rows deleted.
// - page_requests and referrals (one row per reader): an existing uid row
//   wins and the legacy one is deleted; otherwise the legacy row is renamed.
//   A referral between the reader's own two ids is no referral, and goes.
// - oauth_families, oauth_codes and oauth_tokens have no per-reader unique
//   key and are simply renamed.
//
// accounts.email is filled from Neon Auth's address, for the weekly send.
// Statements run in order, each seeing the one before. A reader with nothing
// left under the Neon id costs one query and no transaction. Requires
// migration 011 (the user columns are text), and 013 and 014 (the billing
// columns and perks): run those before deploying this.
// The subscription statuses that put a reader on Afterword Plus. src/plan.js
// PLUS_STATUSES holds the same list (not imported: plan.js reaches this file
// through src/referrals.js); test/identity.test.js checks they match.
export const LIVE_STATUSES = Object.freeze(["active", "trialing", "past_due"]);

export async function migrateUser(sql, legacyId, uid, email = null) {
  const live = [...LIVE_STATUSES];
  const [found] = await sql`
    select exists (select 1 from accounts where user_id = ${legacyId})
        or exists (select 1 from follows where user_id = ${legacyId})
        or exists (select 1 from page_requests where user_id = ${legacyId})
        or exists (select 1 from referrals where referee_id = ${legacyId} or referrer_id = ${legacyId})
        or exists (select 1 from oauth_families where user_id = ${legacyId})
        or exists (select 1 from oauth_codes where user_id = ${legacyId})
        or exists (select 1 from oauth_tokens where user_id = ${legacyId})
        or exists (select 1 from perks where user_id = ${legacyId}) as found`;
  if (!found?.found) return false;
  await sql.transaction([
    sql`
      update accounts set user_id = ${uid}, email = coalesce(email, ${email})
      where user_id = ${legacyId} and not exists (select 1 from accounts where user_id = ${uid})`,
    sql`
      with legacy as (delete from accounts where user_id = ${legacyId} returning *)
      update accounts a set
        unsubscribe_token = coalesce(a.unsubscribe_token, legacy.unsubscribe_token),
        unsubscribed_at = coalesce(a.unsubscribed_at, legacy.unsubscribed_at),
        working_on = coalesce(a.working_on, legacy.working_on),
        working_on_saved_at = coalesce(a.working_on_saved_at, legacy.working_on_saved_at),
        working_on_cleared_at = coalesce(a.working_on_cleared_at, legacy.working_on_cleared_at),
        work_paused = a.work_paused or legacy.work_paused,
        referral_code = coalesce(a.referral_code, legacy.referral_code),
        legacy_unsubscribe_token = coalesce(a.legacy_unsubscribe_token, nullif(legacy.unsubscribe_token, a.unsubscribe_token)),
        legacy_referral_code = coalesce(a.legacy_referral_code, case when a.referral_code is not null then nullif(legacy.referral_code, a.referral_code) end),
        email = coalesce(a.email, legacy.email, ${email}),
        created_at = least(a.created_at, legacy.created_at),
        (subscription_id, subscription_status, subscription_plan, subscription_period_end,
         subscription_cancel_at_period_end, stripe_customer_id) = (
          select s.subscription_id, s.subscription_status, s.subscription_plan, s.subscription_period_end,
                 s.subscription_cancel_at_period_end, s.stripe_customer_id
          from (
            select legacy.subscription_id, legacy.subscription_status, legacy.subscription_plan, legacy.subscription_period_end,
                   legacy.subscription_cancel_at_period_end, coalesce(legacy.stripe_customer_id, a.stripe_customer_id) as stripe_customer_id,
                   legacy.subscription_id is not null
                     and not coalesce(a.subscription_status = any(${live}::text[]), false)
                     and (coalesce(legacy.subscription_status = any(${live}::text[]), false) or a.subscription_id is null) as wins
            union all
            select a.subscription_id, a.subscription_status, a.subscription_plan, a.subscription_period_end,
                   a.subscription_cancel_at_period_end, coalesce(a.stripe_customer_id, legacy.stripe_customer_id),
                   not (legacy.subscription_id is not null
                     and not coalesce(a.subscription_status = any(${live}::text[]), false)
                     and (coalesce(legacy.subscription_status = any(${live}::text[]), false) or a.subscription_id is null))
          ) s where s.wins
        )
      from legacy where a.user_id = ${uid}`,
    sql`
      insert into follows (user_id, doi, is_author, created_at)
      select ${uid}, doi, is_author, created_at from follows where user_id = ${legacyId}
      on conflict (user_id, doi) do update set is_author = follows.is_author or excluded.is_author`,
    sql`delete from follows where user_id = ${legacyId}`,
    sql`
      delete from page_requests where user_id = ${legacyId}
        and exists (select 1 from page_requests where user_id = ${uid})`,
    sql`update page_requests set user_id = ${uid} where user_id = ${legacyId}`,
    sql`
      delete from referrals
      where (referee_id = ${legacyId} and referrer_id = ${uid}) or (referee_id = ${uid} and referrer_id = ${legacyId})
         or (referee_id = ${legacyId} and exists (select 1 from referrals where referee_id = ${uid}))`,
    sql`update referrals set referee_id = ${uid} where referee_id = ${legacyId}`,
    sql`update referrals set referrer_id = ${uid} where referrer_id = ${legacyId}`,
    sql`update oauth_families set user_id = ${uid} where user_id = ${legacyId}`,
    sql`update oauth_codes set user_id = ${uid} where user_id = ${legacyId}`,
    sql`update oauth_tokens set user_id = ${uid} where user_id = ${legacyId}`,
    sql`
      delete from perks p where p.user_id = ${legacyId}
        and exists (select 1 from perks q where q.user_id = ${uid} and q.kind = p.kind)`,
    sql`update perks set user_id = ${uid} where user_id = ${legacyId}`,
  ]);
  return true;
}

// The resolver itself. firebaseUserFor: Neon id → { uid, email }
// (createFirebaseUserFor). migrate: the move above, swappable in tests.
export function createResolver({ sql, firebaseUserFor, migrate = (legacyId, uid, email) => migrateUser(sql, legacyId, uid, email) }) {
  return async function resolveUid(userId) {
    if (typeof userId !== "string" || !userId) throw new Error("no user id to resolve");
    if (!isNeonId(userId)) return userId;
    const { uid, email } = await firebaseUserFor(userId);
    await migrate(userId, uid, email);
    return uid;
  };
}

// The resolver for this deployment: Firebase Admin (FIREBASE_SERVICE_ACCOUNT)
// and Neon (DATABASE_URL), set up on first use, once per instance. A failed
// setup is not cached, so the next call tries again. A uid passes through
// without loading either.
let resolver = null;
export function defaultResolver(env = process.env) {
  return async (userId) => {
    if (typeof userId === "string" && userId && !isNeonId(userId)) return userId;
    resolver ??= (async () => {
      if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
      const { getFirebase } = await import("./firebase.js");
      const { auth } = await getFirebase(env);
      const sql = neon(env.DATABASE_URL);
      return createResolver({ sql, firebaseUserFor: createFirebaseUserFor({ auth, sql }) });
    })().catch((err) => {
      resolver = null;
      throw err;
    });
    return (await resolver)(userId);
  };
}
