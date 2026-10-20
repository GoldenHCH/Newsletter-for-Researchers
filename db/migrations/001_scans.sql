-- Card scans (eng re-review SC2): one row per /c/<slug> request.
-- Only the slug and time are stored: no IP, no user agent.
create table if not exists scans (
  id bigint generated always as identity primary key,
  slug text not null check (slug ~ '^[a-z0-9-]{1,80}$'),
  ts timestamptz not null default now()
);

create index if not exists scans_slug_idx on scans (slug);
