-- The connector with sign-in, Phase 1 of docs/designs/reader-work-connector.md:
-- our own small OAuth server (src/oauth.js, src/oauthServer.js) on top of Neon
-- Auth sessions, and the notes a reader's AI assistant saves through /mcp
-- (api/mcp.js, src/notes.js). Users live in Neon Auth's neon_auth schema;
-- deleting one there removes their codes, tokens and notes too, as with
-- accounts and follows (002).
--
-- Codes and tokens are random 32 bytes, stored only as SHA-256 hashes, so a
-- copy of these tables can't be replayed. Codes and tokens past expiry by 7
-- days are deleted by the token endpoint; notes past expires_at are deleted
-- by one note call in twenty and never shown after it.

-- Apps that can ask for a connection. A 'cimd' row is a Client ID Metadata
-- Document fetched from an allowlisted host (claude.ai, chatgpt.com) and
-- cached for 24 hours; its client_id is that document's URL. A 'dcr' row was
-- registered at POST /oauth/register and is shown as "Unverified app";
-- ip_hash (SHA-256 of the registering IP) is for the hourly registration cap
-- and is cleared an hour after registration.
create table if not exists oauth_clients (
  client_id text primary key check (char_length(client_id) between 1 and 512),
  kind text not null check (kind in ('cimd', 'dcr')),
  client_name text check (char_length(client_name) <= 100),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 10),
  metadata jsonb,
  ip_hash text check (ip_hash ~ '^[0-9a-f]{64}$'),
  fetched_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists oauth_clients_dcr_ip_idx on oauth_clients (ip_hash, created_at) where kind = 'dcr';

-- Token families: one per consent, holding its code and every token pair
-- refreshed from it. revoked_at is set by Disconnect and by a spent code or
-- refresh token used again, before the family's tokens are revoked; tokens
-- are inserted only while it is null, in the same statement that locks this
-- row (src/oauth.js issueTokens), so an exchange already under way when a
-- family is revoked gets nothing. A family with no code or token left is
-- deleted by the token endpoint's purge.
create table if not exists oauth_families (
  family_id uuid primary key,
  client_id text not null references oauth_clients (client_id) on delete cascade,
  user_id uuid not null references neon_auth."user" (id) on delete cascade,
  revoked_at timestamptz,
  issued_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists oauth_families_user_idx on oauth_families (user_id, client_id);
create index if not exists oauth_families_client_idx on oauth_families (client_id);

-- One-time authorization codes: valid 60 seconds, spent on first use.
-- family_id is the token family the code starts, so a code used twice can
-- revoke the tokens it already gave out.
create table if not exists oauth_codes (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  client_id text not null references oauth_clients (client_id) on delete cascade,
  user_id uuid not null references neon_auth."user" (id) on delete cascade,
  family_id uuid not null references oauth_families (family_id) on delete cascade,
  redirect_uri text not null check (char_length(redirect_uri) <= 512),
  code_challenge text not null check (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
  scope text not null check (char_length(scope) <= 100),
  resource text not null check (char_length(resource) <= 200),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists oauth_codes_expires_idx on oauth_codes (expires_at);
create index if not exists oauth_codes_client_idx on oauth_codes (client_id);
create index if not exists oauth_codes_user_idx on oauth_codes (user_id, client_id);
create index if not exists oauth_codes_family_idx on oauth_codes (family_id);

-- Access tokens (1 hour) and refresh tokens (30 days). A refresh token is
-- revoked when it is used and a new one issued in the same family; using a
-- revoked one again revokes the whole family. Disconnect on /account revokes
-- every family, and so every token, one app holds for the reader. resource is the audience
-- (https://afterword.fyi/mcp); /mcp accepts only its own.
create table if not exists oauth_tokens (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  kind text not null check (kind in ('access', 'refresh')),
  family_id uuid not null references oauth_families (family_id) on delete cascade,
  client_id text not null references oauth_clients (client_id) on delete cascade,
  user_id uuid not null references neon_auth."user" (id) on delete cascade,
  scope text not null check (char_length(scope) <= 100),
  resource text not null check (char_length(resource) <= 200),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists oauth_tokens_family_idx on oauth_tokens (family_id);
create index if not exists oauth_tokens_user_idx on oauth_tokens (user_id, client_id);
create index if not exists oauth_tokens_expires_idx on oauth_tokens (expires_at);
create index if not exists oauth_tokens_client_idx on oauth_tokens (client_id);

-- Notes the reader's assistant saves: what they're working on, where they're
-- stuck, open questions (the item model of src/work.js). Text is redacted
-- (src/work.js redact) before it is stored. Kept 90 days, renewed when a note
-- is read or resolved. A note outlives a disconnect: the reader deletes notes
-- on /account. Limits (30 a day, 200 open) are checked in src/notes.js.
create table if not exists work_items (
  id bigint generated always as identity primary key,
  user_id uuid not null references neon_auth."user" (id) on delete cascade,
  client_id text references oauth_clients (client_id) on delete set null,
  kind text not null check (kind in ('working_on', 'stuck', 'question')),
  summary text not null check (char_length(summary) between 1 and 300),
  detail text check (char_length(detail) <= 800),
  angle text check (char_length(angle) <= 300),
  keywords text[] not null default '{}' check (cardinality(keywords) <= 8),
  project text check (char_length(project) <= 100),
  status text not null default 'open' check (status in ('open', 'resolved')),
  observed_at timestamptz not null default now(),
  resolved_at timestamptz,
  expires_at timestamptz not null default now() + interval '90 days'
);

create index if not exists work_items_user_idx on work_items (user_id, status, observed_at);
create index if not exists work_items_expires_idx on work_items (expires_at);
create index if not exists work_items_client_idx on work_items (client_id) where client_id is not null;

-- The "Pause saving" switch on /account: record_work is refused while it is on.
alter table accounts add column if not exists work_paused boolean not null default false;
