# Billing runbook (Stripe)

How to turn on Afterword Plus subscriptions. The code is `src/billing.js`,
`api/billing.js` (`/billing/checkout`, `/billing/portal`, `/billing/webhook`)
and the plan card in `src/accountPages.js`. Prices: monthly $12, every 3
months $36, yearly $100 (USD), found by lookup_key. A reader's first
quarterly subscription earns 1 month of Claude Pro and their first annual one
3 months, once per reader, sent by hand.

Billing stays off until both `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`
are set: no subscribe buttons, `/billing/*` answers 404 (the webhook 503). The
plan card itself shows only with `PAYWALL_START` set.

Never paste a key into a file in the repo, a chat or a ticket. Keys go into
Vercel's environment variables and your local `.env` only.

## Sandbox first (EduQuest AI)

- [ ] In the Stripe dashboard, switch to the **EduQuest AI sandbox**.
- [ ] Developers → API keys → **Create restricted key** for the site, with:
  - Customers: Write
  - Checkout Sessions: Write
  - Customer portal: Write
  - Prices: Read
  - Subscriptions: Read
- [ ] For the setup script, use a second restricted key that adds
      Products: Write and Prices: Write (or the sandbox's secret key, locally
      only). Put it in your local `.env` as `STRIPE_SECRET_KEY` and run
      `npm run stripe:setup`. It prints the product and the three prices it
      found or made. Running it again changes nothing.
- [ ] Developers → Webhooks → **Add endpoint**:
      `https://afterword.fyi/billing/webhook` (a preview URL ending in
      `/billing/webhook` works for testing), with exactly these events:
  - `checkout.session.completed`
  - `customer.subscription.created`
  - `customer.subscription.updated`
  - `customer.subscription.deleted`
  - `invoice.paid`
- [ ] Copy the endpoint's signing secret (`whsec_…`).
- [ ] Settings → Billing → **Customer portal**: turn it on. Allow canceling,
      updating the payment method, viewing invoices and switching between the
      three Afterword Plus prices. Set the default return link to
      `https://afterword.fyi/account?billing=portal` (Afterword sends every
      portal session there anyway). Stripe's return URLs never carry a
      `#fragment`; `/account` adds `#plan` itself.
- [ ] In Vercel (Preview first), set `STRIPE_SECRET_KEY` (the site's
      restricted key), `STRIPE_WEBHOOK_SECRET` (the `whsec_…`) and, if not
      hello@, `BILLING_NOTIFY_EMAIL`.
- [ ] Run the migrations against that environment's database, **013 then
      014**, before deploying: `DATABASE_URL=… node scripts/migrate.js`
      (every migration is safe to re-run). The webhook answers 500 until 014
      has run, and Stripe retries for up to three days.
- [ ] Set `PAYWALL_START` (an ISO date) so the plan card shows. A date ahead
      puts everyone on their trial until 14 days after it.
- [ ] Deploy, then test with a sandbox card (`4242 4242 4242 4242`, any
      future date, any CVC):
  - [ ] Subscribe yearly from `/account#plan`. You come back through
        `/account?billing=done` to `/account?plan=done#plan` with "Thanks
        for subscribing"; after a
        reload the card says Afterword Plus, billed yearly, with the renewal
        date and Manage billing.
  - [ ] The perk email arrives at `BILLING_NOTIFY_EMAIL`; `npm run perk` lists
        the perk; `npm run perk -- <email>` marks it sent.
  - [ ] Manage billing opens the portal; cancel there. Back on
        `/account?plan=portal#plan`, the card says the plan ends on its date
        instead of renewing. When the period ends (or cancel immediately in
        the dashboard) the card goes back to Starter.
  - [ ] In a second tab opened before paying, choose a plan again after the
        first tab paid: it opens Manage billing, not a second Checkout.
  - [ ] Stripe's webhook page shows every delivery answered 200. In PostHog:
        `checkout_started`, `subscription_started`, `perk_owed`,
        `billing_portal_opened`, `subscription_ended`, `perk_sent`.
  - [ ] A declined card (`4000 0000 0000 0002`) leaves the reader on their plan.

## Then live

- [ ] Same steps in **live mode**: a live restricted key with the same
      permissions, `npm run stripe:setup -- --live` (the script refuses a live
      key without `--live`), the live webhook endpoint with the same five
      events and its own `whsec_…`, the live customer portal settings.
- [ ] Set the live `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in
      Vercel **Production** only; keep the sandbox ones on Preview.
- [ ] Migrations 013 and 014 on the production database, then deploy.
- [ ] Set `PAYWALL_START` in Production and redeploy (`/connect` is built
      with it).
- [ ] One real subscription with your own card, then cancel and refund it in
      the dashboard.

## When something goes wrong

- A webhook answered 500: the Vercel logs say why (`[billing] … failed,
  Stripe will retry`). Stripe retries on its own; once fixed, use "Resend" on
  the event in the dashboard if you can't wait.
- "is still recorded, so its retries will be skipped": the event failed and
  its id couldn't be removed from `stripe_events`. Delete that row, then
  resend the event from the dashboard.
- A reader paid but is still on Starter: check their `accounts` row
  (`subscription_status`, `subscription_id`) and the webhook deliveries for
  their subscription. "no reader for subscription" means the subscription
  has no `user_id` metadata and its customer isn't on any account.
