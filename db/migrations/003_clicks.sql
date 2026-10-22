-- Paper opens from author pages (TODOS.md "Log clicks on picks and ideas"):
-- one row per GET of /o/<slug>/<kind>/<n>, the link around a recommended paper.
-- Stored: the page (slug), which list the link sits in (kind: a study idea or a
-- reading-list pick), its position in that list (1 = first on the page), the
-- paper it led to, and the time. No IP, no user agent, no cookie, no account.
-- `paper` is the DOI (lowercase) when the link goes to doi.org, else the URL,
-- so a regenerated ideas.json or recs.json can't change what an old row means.
create table if not exists clicks (
  id bigint generated always as identity primary key,
  slug text not null check (slug ~ '^[a-z0-9-]{1,80}$'),
  kind text not null check (kind in ('idea', 'pick')),
  position integer not null check (position between 1 and 99),
  paper text not null check (char_length(paper) between 1 and 500),
  ts timestamptz not null default now()
);

create index if not exists clicks_slug_idx on clicks (slug);
