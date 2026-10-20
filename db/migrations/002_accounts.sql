-- Reader accounts (plan doc "Reader accounts at launch", 2026-10-19).
-- Users and sessions live in Neon Auth's neon_auth schema. Deleting a user
-- there (account deletion, by email to the builder) removes these rows too.

-- One row per account: the weekly-send unsubscribe token and the optional
-- "What are you working on now?" answer.
create table if not exists accounts (
  user_id uuid primary key references neon_auth."user" (id) on delete cascade,
  unsubscribe_token text not null unique check (unsubscribe_token ~ '^[A-Za-z0-9_-]{32}$'),
  unsubscribed_at timestamptz,
  working_on text check (char_length(working_on) <= 1000),
  created_at timestamptz not null default now()
);

-- The papers an account follows. "I'm an author" is per paper.
create table if not exists follows (
  user_id uuid not null references neon_auth."user" (id) on delete cascade,
  doi text not null check (doi ~ '^10\.[0-9]{4,9}/[^[:space:]]{1,200}$'),
  is_author boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, doi)
);

create index if not exists follows_doi_idx on follows (doi);

-- Code-send limits (eng A2, D7 = A): 3 code emails per address per 24h and
-- 10 code requests per IP per hour. Email and IP are stored only as SHA-256
-- hashes, and rows older than a day are deleted on the next request.
create table if not exists send_log (
  id bigint generated always as identity primary key,
  email_hash text not null,
  ip_hash text not null,
  sent boolean not null default false,
  ts timestamptz not null default now()
);

create index if not exists send_log_email_idx on send_log (email_hash, ts);
create index if not exists send_log_ip_idx on send_log (ip_hash, ts);
