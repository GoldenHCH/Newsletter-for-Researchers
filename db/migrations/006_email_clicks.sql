-- Paper opens from the weekly emails (scripts/send.js, api/email-open.js):
-- one row per GET of /e/<token>/<n>, the link around each idea's paper.
-- A separate table because clicks (003) only allows author-page slugs and the
-- kinds 'idea' and 'pick'. Stored: the email's token (random per reader per
-- send; only Golden's local sends/<date>/readers.json joins it to a reader),
-- the idea's kind (built on the reader's current work, their publication
-- history, or a paper they follow), whether it filled a failed slot
-- (fallback), its position in the email, the paper it led to, and the time.
-- No IP, no user agent, no cookie, no account. `paper` is the DOI
-- (lowercase) when the link goes to doi.org, else the URL.
create table if not exists email_clicks (
  id bigint generated always as identity primary key,
  token text not null check (token ~ '^[A-Za-z0-9_-]{16}$'),
  kind text not null check (kind in ('now', 'history', 'followed')),
  fallback boolean not null default false,
  position integer not null check (position between 1 and 3),
  paper text not null check (char_length(paper) between 1 and 500),
  ts timestamptz not null default now()
);

create index if not exists email_clicks_token_idx on email_clicks (token);
