-- Firebase uids as user ids (docs/designs/firebase-identity.md, step 1 of
-- "Order for a deploy"). Run this before deploying the code that resolves
-- every user id to the reader's Firebase uid (src/identity.js): that code
-- writes uids, which a uuid column refuses.
--
-- Type changes only; no data moves. Rows written so far keep their Neon Auth
-- uuid, now as text, and src/identity.js migrateUser moves each reader's rows
-- to their uid the next time they are seen (or the backfill does).
--
-- A Firebase uid is a 28-character string with no neon_auth."user" row, so
-- every user column drops its foreign key to neon_auth."user" and becomes
-- text. That also ends the cascade: deleting a Neon Auth user no longer
-- deletes these rows; an account is deleted by deleting its rows by uid.
--
-- The constraint names are Postgres' defaults for the inline references in
-- 002, 004, 008 and 009. If one was named otherwise, its drop does nothing
-- and the type change after it fails with "foreign key constraint ... cannot
-- be implemented", so nothing half-applies silently. Re-running is safe.
--
-- work_items (008) keeps its uuid column and its key: it was retired in 010
-- and nothing reads or writes it.

alter table accounts drop constraint if exists accounts_user_id_fkey;
alter table accounts alter column user_id type text using user_id::text;

alter table follows drop constraint if exists follows_user_id_fkey;
alter table follows alter column user_id type text using user_id::text;

alter table page_requests drop constraint if exists page_requests_user_id_fkey;
alter table page_requests alter column user_id type text using user_id::text;

alter table oauth_families drop constraint if exists oauth_families_user_id_fkey;
alter table oauth_families alter column user_id type text using user_id::text;

alter table oauth_codes drop constraint if exists oauth_codes_user_id_fkey;
alter table oauth_codes alter column user_id type text using user_id::text;

alter table oauth_tokens drop constraint if exists oauth_tokens_user_id_fkey;
alter table oauth_tokens alter column user_id type text using user_id::text;

alter table referrals drop constraint if exists referrals_referee_id_fkey;
alter table referrals drop constraint if exists referrals_referrer_id_fkey;
alter table referrals
  alter column referee_id type text using referee_id::text,
  alter column referrer_id type text using referrer_id::text;

-- The reader's address for the weekly send and the page-request tools, which
-- read it from neon_auth."user" until now: a uid has no row there. Filled by
-- a code sign-in (src/accounts.js follow) and by migrate-on-touch.
alter table accounts add column if not exists email text check (char_length(email) <= 254);

-- When migrate-on-touch merges a reader's legacy row into a uid row that has
-- its own unsubscribe token and invite code, the uid row's are kept and the
-- legacy row's are kept here, so unsubscribe links in emails already sent and
-- invite links already shared keep working (src/accounts.js unsubscribe,
-- src/referrals.js attribute look up both columns).
alter table accounts add column if not exists legacy_unsubscribe_token text unique check (legacy_unsubscribe_token ~ '^[A-Za-z0-9_-]{32}$');
alter table accounts add column if not exists legacy_referral_code text unique check (legacy_referral_code ~ '^[A-Za-z0-9_-]{8}$');
