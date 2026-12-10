-- Plans: Starter and Afterword Plus (src/plan.js), behind PAYWALL_START.
-- A reader is on Afterword Plus while their subscription's status is active,
-- trialing or past_due, during their trial (14 days from the later of
-- accounts.created_at and PAYWALL_START, plus 30 days after a recorded call,
-- migration 012), or when they are the directory reviewer's account. These
-- columns hold the subscription. Stripe's webhook writes them (src/billing.js,
-- migration 014 adds the subscription id and the cancel flag). All three stay
-- null for a reader who has never subscribed.
--
--   subscription_status      the billing provider's status, as it sends it
--                            (active, trialing, past_due, canceled, …)
--   subscription_plan        monthly | quarterly | annual
--   subscription_period_end  when the current paid period ends (renewal date)
--
-- Run this before deploying the code that reads it: referrals.usePlan
-- selects these columns. If the code goes out first, that read fails with
-- undefined_column and usePlan reads again without them, so every reader
-- gets their trial and invites as usual and nobody is on Plus by
-- subscription (Starter-with-trial). Any other failure to read the plan puts
-- the reader on Starter's limits (api/mcp.js, src/plan.js fallbackPlan). The
-- connector never crashes on it.

-- The check rides on the column, so a re-run (the column already there)
-- skips both. A null plan passes it.
alter table accounts add column if not exists subscription_status text;
alter table accounts add column if not exists subscription_plan text check (subscription_plan in ('monthly', 'quarterly', 'annual'));
alter table accounts add column if not exists subscription_period_end timestamptz;
