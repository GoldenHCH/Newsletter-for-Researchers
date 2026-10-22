-- Calls to the connector's tools (api/mcp.js, Phase 0 of
-- docs/designs/reader-work-connector.md): the limit of 20 find_papers calls an
-- hour per IP, and the count that decides on Phase 1. Stored: the tool's name,
-- a SHA-256 hash of the caller's IP and the time. Nothing else: no request
-- text, no raw IP, no user agent. Rows older than a day are deleted on the
-- next call, as in send_log (002).
create table if not exists mcp_calls (
  id bigint generated always as identity primary key,
  tool text not null check (tool ~ '^[a-z_]{1,64}$'),
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  ts timestamptz not null default now()
);

create index if not exists mcp_calls_ip_idx on mcp_calls (ip_hash, ts);
