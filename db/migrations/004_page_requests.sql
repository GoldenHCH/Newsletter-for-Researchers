-- Pages made on request for researchers outside SIGDOC (docs/designs/open-signup.md,
-- Phase 0). One row per account: a reader asks for a page by naming a paper of
-- theirs (doi) and which of its authors they are (openalex_author_id, taken from
-- that paper's own authorships, never from a name search). Golden builds the
-- page by hand (npm run request -- <id>) and marks the row ready (npm run
-- request:ready -- <id>), which emails the reader their link.
-- doi and openalex_author_id are both null for a reader with no paper yet, who
-- only left an email for later. topic_ids is for the topics-only path (Phase 1)
-- and unused for now.
-- page_id is the unguessable address of the finished page, /r/<page_id>. It is
-- random and separate from the row id, so knowing one never gives the other.
-- Deleting the account (neon_auth.user) removes the request too.
create table if not exists page_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null unique references neon_auth."user" (id) on delete cascade,
  doi text check (doi ~ '^10\.[0-9]{4,9}/[^[:space:]]{1,200}$'),
  openalex_author_id text check (openalex_author_id ~ '^A[0-9]{4,12}$'),
  topic_ids text[] not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'ready', 'failed')),
  page_id text not null unique check (page_id ~ '^[A-Za-z0-9_-]{32}$'),
  created_at timestamptz not null default now(),
  check ((doi is null) = (openalex_author_id is null))
);

create index if not exists page_requests_status_idx on page_requests (status);
