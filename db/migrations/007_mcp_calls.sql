-- Calls to the connector's tools (api/mcp.js, Phase 0 of
-- docs/designs/reader-work-connector.md): the limit of 20 find_papers calls an
-- hour per caller, and the count that decides on Phase 1 (at least 10 callers
-- with 3 or more calls in the two weeks after launch). Stored: the tool's
-- name, a SHA-256 hash of the caller and the time. The caller is the IP, or
-- for ChatGPT its anonymized user id ("openai:" + _meta["openai/subject"]),
-- because ChatGPT calls from OpenAI's servers. Nothing else: no request text,
-- no raw IP or id, no user agent. Rows older than 15 days are deleted on the
-- next call, as send_log (002) does after a day.
create table if not exists mcp_calls (
  id bigint generated always as identity primary key,
  tool text not null check (tool ~ '^[a-z_]{1,64}$'),
  caller_hash text not null check (caller_hash ~ '^[0-9a-f]{64}$'),
  ts timestamptz not null default now()
);

create index if not exists mcp_calls_caller_idx on mcp_calls (caller_hash, ts);
