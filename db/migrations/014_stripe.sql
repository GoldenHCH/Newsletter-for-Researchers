-- Stripe subscriptions for Afterword Plus (src/billing.js, api/billing.js).
-- A reader on /account picks a price and pays in Stripe Checkout; Stripe's
-- webhook (POST /billing/webhook) then writes their subscription into
-- migration 013's columns, and src/plan.js puts them on Afterword Plus while
-- its status is active, trialing or past_due.
--
--   accounts.stripe_customer_id  the reader's Stripe customer (cus_…), made
--                                the first time they open Checkout. Unique:
--                                one customer is one reader. Kept after a
--                                subscription ends, so a second subscription
--                                and Manage billing reuse it.
--   accounts.subscription_id     the subscription (sub_…) whose state 013's
--                                columns hold. A webhook for another of the
--                                reader's subscriptions doesn't overwrite a
--                                live one with an ended one.
--   accounts.subscription_cancel_at_period_end
--                                the reader cancelled in Manage billing and
--                                the subscription ends at
--                                subscription_period_end instead of renewing
--                                (Stripe's cancel_at_period_end, or a cancel_at
--                                no later than the period end). The plan card
--                                then says the plan ends on that date.
--
--   stripe_events  one row per webhook event handled: Stripe's event id, its
--                  type and when it arrived. The webhook inserts the id first
--                  (on conflict do nothing) and skips an id it already has,
--                  since Stripe can send one event more than once. When the
--                  event can't be handled (a Stripe or database error) the
--                  row is deleted again and the webhook answers 500, so
--                  Stripe's retry is handled in full. Nothing else is kept:
--                  no payload, no amounts, no card details.
--
--   perks          what a first purchase earns beyond Afterword Plus, given
--                  by hand. kind 'claude_pro': months of Claude Pro, 3 for
--                  the first annual subscription and 1 for the first
--                  quarterly one (monthly earns none). Written on the first
--                  invoice.paid of that subscription; unique (user_id, kind)
--                  makes it once per reader ever, and invoice_id once per
--                  invoice, whatever order or how often Stripe sends it.
--                  owed_at: when it was earned; sent_at: when Golden marked
--                  it sent (`npm run perk -- <email>`). No foreign key on
--                  user_id, like the uid columns since migration 011.
--
-- Run 013 and then this before deploying the code that uses them: the
-- webhook writes these columns, /account and Checkout read them, and
-- src/identity.js migrateUser carries them (and perks) when a legacy account
-- row is merged into the reader's uid row. Before this runs, Checkout and
-- the webhook fail with undefined_column: the webhook answers 500 and Stripe
-- retries it for up to three days, so run it promptly. referrals.usePlan
-- reads without the cancel column until it exists; a merge of a legacy row
-- fails (and the sign-in with it) until both migrations have run. With
-- STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET unset nothing writes any of
-- this.

alter table accounts add column if not exists stripe_customer_id text unique;
alter table accounts add column if not exists subscription_id text;
alter table accounts add column if not exists subscription_cancel_at_period_end boolean not null default false;

create table if not exists stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

create table if not exists perks (
  id bigint generated always as identity primary key,
  user_id text not null,
  kind text not null check (kind in ('claude_pro')),
  months integer not null check (months > 0),
  plan text not null check (plan in ('monthly', 'quarterly', 'annual')),
  invoice_id text not null unique,
  owed_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (user_id, kind)
);

create index if not exists perks_owed_idx on perks (owed_at) where sent_at is null;
