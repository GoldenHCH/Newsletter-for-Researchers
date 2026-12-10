-- The call that raises a reader's limits (src/referrals.js) gets its own
-- table, keyed by the reader's Firebase uid. 012 put it on accounts.met_at,
-- but a reader who signed in through the app has no accounts row, so their
-- call could not be recorded; and making them a row would change what their
-- first code sign-in does (src/accounts.js follow: `created`, the sign-up
-- event, the invite credit).
--
-- One row per reader who has had their call; the first date is kept. Calls
-- already recorded on accounts.met_at are copied over.
--
-- Run this before deploying the code that reads it: referrals.use and
-- usePlan select from meetings, and until the table exists those queries
-- fail and every reader is at the base limits (api/mcp.js falls back).
--
-- accounts.met_at is not read once that code is live. The code from 012 reads
-- it until then, so it is left here; drop it afterwards with
-- `alter table accounts drop column if exists met_at`.

create table if not exists meetings (
  user_id text primary key check (char_length(user_id) between 1 and 128),
  met_at timestamptz not null default now()
);

insert into meetings (user_id, met_at)
select user_id, met_at from accounts where met_at is not null
on conflict (user_id) do nothing;
