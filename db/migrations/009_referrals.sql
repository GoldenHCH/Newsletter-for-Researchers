-- Invites that raise the connector's per-account limits (src/referrals.js).
-- Each account gets a random 8-character invite code on first need; its link
-- is afterword.fyi/invite/<code>. A new account made within 30 days of opening
-- that link is recorded here as the inviter's referral, and counts once the
-- new reader first uses Afterword through their assistant (a signed-in
-- find_papers or a record_work). Each counted referral raises the inviter's
-- limits by half, up to 3x; being invited raises the new reader's by half.
--
-- email_key is a SHA-256 hash of the new reader's address with dots and a
-- +tag removed (src/referrals.js emailKey), unique across every referral, so
-- one inbox can't count twice under different spellings. Deleting either
-- account (neon_auth) deletes the row, and with it the credit.

alter table accounts add column if not exists referral_code text unique check (referral_code ~ '^[A-Za-z0-9_-]{8}$');

create table if not exists referrals (
  referee_id uuid primary key references neon_auth."user" (id) on delete cascade,
  referrer_id uuid not null references neon_auth."user" (id) on delete cascade,
  email_key text not null unique check (email_key ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  counted_at timestamptz,
  check (referee_id <> referrer_id)
);

create index if not exists referrals_referrer_idx on referrals (referrer_id) where counted_at is not null;
