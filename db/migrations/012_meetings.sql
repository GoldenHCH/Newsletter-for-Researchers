-- Superseded by 013_meetings_table.sql, which moves this to its own table.
--
-- A call with Afterword raises a reader's limits (src/referrals.js). After
-- the call, `npm run meeting -- <email>` sets met_at on their account, and
-- from then on their per-account limits are at the most invites can give
-- (3x paper searches an hour, notes a day and open notes) and their vet_paper
-- cap is 3x too. Set once and kept: a second run leaves the first date.
--
-- Run this before deploying the code that reads it: referrals.use selects
-- met_at, and until the column exists that query fails and every reader is
-- at the base limits (api/mcp.js tierOf falls back to 1).

alter table accounts add column if not exists met_at timestamptz;
