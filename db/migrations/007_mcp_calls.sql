-- Calls to the connector's tools (api/mcp.js, Phase 0 of
-- docs/designs/reader-work-connector.md): the hourly limit on find_papers,
-- and the count that decides on Phase 1 (at least 10 callers with 3 or more
-- calls in the two weeks after launch). Stored: the tool's name, a SHA-256
-- hash of the caller, a SHA-256 hash of the IP and the time. The caller is the
-- IP, or for ChatGPT its anonymized user id ("openai:" + _meta["openai/subject"])
-- when the request comes from OpenAI's published addresses (src/callers.js).
-- The IP is hashed too so every address has a cap of its own, higher for the
-- known assistant ranges, whatever caller a request names. Nothing else: no
-- request text, no raw IP or id, no user agent. Rows older than 15 days are
-- deleted by one call in twenty, as send_log (002) is purged after a day.
create table if not exists mcp_calls (
  id bigint generated always as identity primary key,
  tool text not null check (tool ~ '^[a-z_]{1,64}$'),
  caller_hash text not null check (caller_hash ~ '^[0-9a-f]{64}$'),
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  ts timestamptz not null default now()
);

create index if not exists mcp_calls_caller_idx on mcp_calls (caller_hash, ts);
create index if not exists mcp_calls_ip_idx on mcp_calls (ip_hash, ts);
-- For the purge of rows past 15 days.
create index if not exists mcp_calls_ts_idx on mcp_calls (ts);
