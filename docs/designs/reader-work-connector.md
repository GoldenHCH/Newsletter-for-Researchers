# Design: the Afterword connector for Claude and ChatGPT

Status: draft, 2026-10-21. Phase 0 shipped 2026-10-23 (PR #9). Phase 1 built 2026-10-23 on `claude-intern/mcp-phase1-849d38`; "What Phase 1 shipped" at the end says where it differs from this text.

## Problem

Afterword picks papers by what a reader *follows* and what they once *published*. It doesn't know what they are working on this week or where they are stuck, which is what decides whether a paper helps them move forward. We already ask "What are you working on now?" once at sign-up (`api/profile.js`). It is one sentence, written once and never updated, and no prompt uses it (plan doc, "Claims that must stay true").

Researchers already describe their current problem, in detail and often, to Claude and ChatGPT. This design adds a remote MCP connector that a reader adds to their own assistant. While it helps them, the assistant saves short notes to their Afterword account about what they are working on and stuck on. Afterword then uses those notes to:

1. find papers for a stuck point right inside the chat (`find_papers`), and
2. rank their weekly briefing toward the problems they have open.

## What exists today

The local prototype from 2026-10-21 does this for one person on one machine:

- `src/work.js`: item kinds (`working_on`, `stuck`, `question`), word caps, `focusAngles` (open stuck points, newest first) and `contextText`.
- `src/rank.js` `pickRanked`: saves `focusSlots` of the picks for the papers closest to each open stuck point.
- `mcp/server.js`: a stdio MCP server with `record_work`, `get_work_context`, `resolve_work` and `forget_work`, over a local SQLite file.
- `scripts/sessions.js`: reads Claude Code, Cowork and Codex transcripts from disk and distills them.

The hosted version keeps the item model, the tools and `pickRanked`. It changes three things: storage moves to Neon, the transport goes from stdio to HTTP with per-reader OAuth, and the server no longer reads transcripts. **The reader's assistant writes the notes itself**, so no conversation text ever reaches Afterword. ChatGPT gives a connector only the current chat, and no service can read a reader's Claude or ChatGPT history from outside, so this is also the only design that works across both.

## Timing

The plan doc holds new reader features until after the **Mon Nov 9 retention read**, and `open-signup.md` follows that. This design does too:

- **Phase 0** (an authless `find_papers` connector with no accounts and no stored data) is small and safe to ship before Nov 9 if Golden wants an early signal.
- **Phases 1 and 2** wait for the retention number. They also depend on the weekly send being automated (see `open-signup.md`, "Weekly briefings depend on work that isn't built").

## How a reader connects

1. On `/account`, a new "Connect your AI assistant" card shows the server URL **`https://afterword.fyi/mcp`** and three short guides:
   - **Claude** (web, Desktop, mobile, Cowork): Settings → Connectors → Add custom connector → paste the URL.
   - **Claude Code:** `claude mcp add --transport http afterword https://afterword.fyi/mcp`
   - **Since 2026-12-01 every page gives `/account/mcp`**, so people sign in to Afterword when they add the connector, in every app. `/mcp` keeps working signed out for earlier connections.
   - **ChatGPT:** in a Business, Enterprise or Edu workspace, an admin adds it under Plugins → Add custom MCP server. Pro can connect it read-only; other plans can't add custom connectors (see Risks).
2. The assistant gets a `401` from `/mcp`, discovers our OAuth server, and opens `https://afterword.fyi/oauth/authorize` in a browser.
3. If the reader isn't signed in, they get the email-code sign-in we already have (`api/auth-email.js`, `api/verify.js`, `mode=signin`), which then returns them to the consent page.
4. **Consent page:** "Claude (claude.ai) wants to connect to your Afterword account." The page shows the redirect hostname, as the MCP spec requires, and lists in plain words what the connection can do:
   - save short notes about what you're working on and stuck on
   - read and delete those notes
   - search papers

   It also says what it cannot do: read your chats, your email or your followed papers. Then the reader picks **Allow** or **Cancel**.
5. Notes appear on `/account` under "What your assistant has saved", each with a delete button. Above the list there is one "Pause saving" switch and one "Disconnect" button per connection.

## Auth: run our own small OAuth server on top of Neon Auth

Both clients need OAuth 2.1 with PKCE (S256), RFC 9728 protected-resource metadata and RFC 8414 authorization-server metadata. Neither accepts a plain API key: ChatGPT doesn't support custom keys, and Claude's request-header option is an org-owner beta.

**Neon Auth can't be the authorization server.** It exposes a fixed set of managed plugins (Email OTP, JWT, Admin and a few more) and doesn't let us add Better Auth's OAuth Provider or MCP plugin. So:

**Recommended: a minimal authorization server in our own `api/` routes, using Neon Auth only to know who the reader is.**

| Option | For | Against |
|---|---|---|
| **Own minimal AS on Neon Auth sessions** (recommended) | One identity store and one sign-in flow (the email code readers already use). No new processor on the privacy page. Tokens live in our Neon tables, so revoking and deleting an account is one `ON DELETE CASCADE`. | We own security-sensitive code: PKCE, redirect matching, refresh rotation, CIMD fetching. About 1.5 days with Claude Code, plus a careful review. |
| Hosted OAuth provider (an auth vendor's MCP/OAuth product) | Their CIMD/DCR and consent screens are already tested against both clients. | A second identity system to sync with Neon Auth, a new processor on the privacy page, and per-user pricing. |
| Self-hosted Better Auth with the MCP plugin | Same library as Neon Auth underneath. | We'd run two Better Auth instances against one user table, and accounts would split. |

**What the minimal server does:**

- **Discovery:**
  - `GET /.well-known/oauth-protected-resource` returns `resource: "https://afterword.fyi/mcp"`, `authorization_servers: ["https://afterword.fyi"]` and `scopes_supported: ["work", "offline_access"]`.
  - `GET /.well-known/oauth-authorization-server` returns:
    - `issuer`, `authorization_endpoint`, `token_endpoint`, `registration_endpoint`
    - `code_challenge_methods_supported: ["S256"]`
    - `token_endpoint_auth_methods_supported: ["none"]`
    - `client_id_metadata_document_supported: true`
    - `authorization_response_iss_parameter_supported: true`
  - The build writes both documents, and `/.well-known/oauth-protected-resource/mcp`, as static files, since Vercel won't rewrite `/.well-known` (see "What Phase 1 shipped").
- **Client identity (CIMD first, DCR as fallback):**
  - **CIMD:** the `client_id` is an HTTPS URL, such as ChatGPT's `https://chatgpt.com/oauth/client.json` or Claude Code's `https://claude.ai/oauth/claude-code-client-metadata`. We fetch it with a 3-second timeout and a 64 KB cap, only from an **allowlist of hosts** (`claude.ai`, `chatgpt.com` at launch), then cache it for 24 hours. The allowlist blocks SSRF and stops an arbitrary site from posing as a client on our consent page.
  - **DCR:** `POST /oauth/register` accepts any client, rate-limited by IP. On the consent page, these clients are labelled "Unverified app" next to their redirect host. Claude falls back to DCR when CIMD isn't advertised. Codex and other MCP clients use it too.
- **Redirect URIs:** the client's registered `redirect_uris` are matched exactly. The exception is loopback (`http://localhost` and `http://127.0.0.1`), where the port is ignored, as Claude Code needs. Known values today:
  - Claude: `https://claude.ai/api/mcp/auth_callback`
  - ChatGPT: `https://chatgpt.com/connector_platform_oauth_redirect`, or `https://chatgpt.com/connector/oauth/{callback_id}`
- **Authorize:**
  - **Request checks:** PKCE S256 is required. `resource` must equal `https://afterword.fyi/mcp`, and `scope` must be within `work offline_access`.
  - **Code:** a one-time code that is valid for 60 seconds and stored hashed.
  - **Redirect:** every response carries `iss`, error responses included, because ChatGPT rejects responses that leave it out.
- **Token** (`application/x-www-form-urlencoded`, under 1 second, well inside Claude's 10-second limit):
  - **Access tokens:** opaque, random 32 bytes, stored as SHA-256 hashes, valid for 1 hour.
  - **Refresh tokens:** rotate on every use and last 30 days. Reusing an old refresh token revokes the whole token family. An invalid token returns `invalid_grant`.
  - **Why opaque:** we are both the authorization server and the only resource server, so a database lookup is enough. JWTs and a JWKS endpoint would only add key management.
- **Resource server** (`/mcp`): a missing, expired or wrong-audience token gets `401` with `WWW-Authenticate: Bearer resource_metadata="https://afterword.fyi/.well-known/oauth-protected-resource/mcp", scope="work"`.

### New tables (`db/migrations/008_connector.sql`)

All of these reference `neon_auth."user"` with `on delete cascade`, like `accounts` and `follows`.

```sql
oauth_clients (client_id text pk, kind text check (kind in ('cimd','dcr')), client_name text,
               redirect_uris text[] not null, metadata jsonb, fetched_at timestamptz, created_at timestamptz)
oauth_codes   (code_hash text pk, client_id text, user_id uuid, redirect_uri text, code_challenge text,
               scope text, expires_at timestamptz, used_at timestamptz)
oauth_tokens  (token_hash text pk, kind text check (kind in ('access','refresh')), family_id uuid,
               client_id text, user_id uuid, scope text, expires_at timestamptz, revoked_at timestamptz,
               last_used_at timestamptz, created_at timestamptz)
work_items    (id bigint identity pk, user_id uuid, client_id text, kind text check (kind in ('working_on','stuck','question')),
               summary text check (char_length(summary) <= 300), detail text check (char_length(detail) <= 800),
               angle text check (char_length(angle) <= 300), keywords text[] check (cardinality(keywords) <= 8),
               project text check (char_length(project) <= 100), status text check (status in ('open','resolved')),
               observed_at timestamptz, expires_at timestamptz not null default now() + interval '90 days')
accounts.work_paused boolean not null default false   -- the "Pause saving" switch
```

Rows past `expires_at` (notes) or past expiry by 7 days (codes and tokens) are deleted on the next request that touches each table, the same way `send_log` is cleaned today.

## The MCP server (`api/mcp.js`)

The server uses the SDK's `StreamableHTTPServerTransport` in **stateless mode** (`sessionIdGenerator: undefined`), with a new server per request and JSON responses. That fits Vercel functions and the existing `(req, res)` handlers. `mcp-handler` is an alternative, but it expects Web `Request` objects, and our routes use Node's.

The tools keep the prototype's names and inputs:

| Tool | Auth | What it does |
|---|---|---|
| `find_papers` | **none** (lazy auth) | Takes `about`, a stuck point in plain words (from Phase 1, also an `item_id`). Runs an OpenAlex search over the last 3 years and ranks the top 25 by embedding similarity to the stuck point. Returns 5 papers with title, authors, year, DOI link and the first 60 words of the abstract. **No model writes anything on our side**; the assistant explains the fit. Read-only. |
| `record_work` | `work` | Saves one note. Its description tells the assistant to call it only when the user asks to save a problem or agrees after the assistant offers to (changed 2026-11-05 from saving on first mention, to meet the Connectors Directory's conversation-data rules), and the server's `initialize` instructions repeat this. The assistant must tell the user in one line ("Saved to Afterword: <summary>") what it saved and never save secrets or other people's details. Refused while `work_paused` is on. Limits: 15 notes a day, 100 open notes per account, raised by invites (`referral-limits.md`). |
| `get_work_context` | `work` | The reader's open notes, as `contextText` returns them, plus the angles their briefing ranks against. |
| `resolve_work` | `work` | Marks a note solved, so papers stop being picked for it. |
| `forget_work` | `work` | Deletes one note, or all of them. Marked `destructiveHint`. |

For ChatGPT, each tool declares `securitySchemes`: `noauth` for `find_papers` and `oauth2` with `["work"]` for the rest. If a `work` tool is called without a token, the server returns a tool error with `_meta["mcp/www_authenticate"]`, which makes ChatGPT show its sign-in button. Claude handles the same case through the `401`.

**Why `find_papers` needs no sign-in:** a reader can try it in one paste before creating an account, and it stores no reader data. Rate limit: 10 calls an hour per caller. The caller is the IP, or for ChatGPT the anonymous user id it sends, counted only when the request comes from OpenAI's published addresses (anywhere else the id is just a string the client typed). Every IP is also capped, at 100 an hour for the known assistant ranges (OpenAI's list, Anthropic's `160.79.104.0/21`), because one assistant address serves many readers. Only hashes of the caller and the IP are stored, as in `send_log`, for 15 days.

## Using the notes

- **In the chat:** `find_papers` with an `item_id` searches on that note's angle and keywords.
- **Weekly briefing:** when the per-reader weekly send exists, it calls `pickRanked` with `focus = focusAngles(open notes)` and `focusSlots = 1`. One of the three picks is chosen for the reader's top open stuck point, and the email says so in plain words: "Picked for what you told your assistant you're stuck on: *teacher trust in AI lesson plans*." The source is always named, so a pick never feels like it came from nowhere.
- **Not used for:** anything shown to other readers, any public page, or any analytics beyond counts. Counts are notes saved per day, readers with at least one note, and `find_papers` calls.

## Privacy and the "claims that must stay true"

The privacy page currently says the model never sees a reader's "What are you working on now?" answer. These notes are a different thing that the reader chooses to send, but they will reach a model: the reader's own assistant writes them, and the weekly ranking embeds them. Changes:

1. **Privacy page, "What an account stores":** add "Notes your AI assistant saves when you connect it: what you're working on, where you're stuck, open questions. Kept 90 days, deleted with your account, deletable one by one on `/account`."
2. **Privacy page, "How these lists are made":** add "If you connect an assistant, one weekly pick is ranked against your open notes. The note text is embedded with OpenAI. No chat text is sent to us."
3. **The existing claim stays true** for the sign-up answer: `accounts.working_on` still feeds no prompt. If we later want it in the ranking, that is a separate decision.
4. **Prompt injection:** notes are written by a model and are untrusted. They are capped in length, stored as data, and only embedded. They are never pasted into a generation prompt as instructions. If a later briefing step quotes them in a prompt, it fences them as data, the way `src/recs.js` quotes abstracts.
5. **Redaction on write:** `record_work` runs `redact()` from `src/work.js` before saving, which removes keys, tokens, connection strings and email addresses.
6. **Pause saving and Disconnect** on `/account`. Disconnect revokes every token for that client at once.

## Phases

### Phase 0: authless `find_papers` (about half a day, can run before Nov 9)

`api/mcp.js` with `find_papers` only, the rate limit above, a "Use Afterword in Claude or ChatGPT" line on `/account` and on author pages, and logging of call counts (`mcp_calls`: tool name, caller hash, IP hash, time; 15 days). It answers one question: **will researchers use a paper finder from inside their assistant at all?** It needs no accounts and stores no reader data beyond those hashes; the privacy page gains one paragraph saying so.

**Continue to Phase 1 if:** at least 10 distinct callers (hashed IP, or hashed ChatGPT user id) make 3 or more `find_papers` calls in the two weeks after launch. Claude.ai and Claude Desktop users all call from Anthropic's addresses and send no per-user id, so they count as a few callers at most until Phase 1's sign-in tells them apart; the count undercounts them.

### Phase 1: accounts and notes (about 2.5 days with Claude Code)

1. The `008_connector.sql` migration.
2. `api/oauth.js`: discovery, register, authorize and consent, token. It reuses the `followForm.js` sign-in steps (`mode=signin`). Today `api/verify.js` always sends a signed-in reader to `/account`. It needs a new `return_to` field that accepts only same-origin `/oauth/authorize?…` paths, so it can't become an open redirect.
3. The `work` tools in `api/mcp.js` and the `work_paused` check.
4. The `/account` card: the connect guides, saved notes with delete, Pause saving, and a Disconnect button per client.
5. The privacy-page changes above.
6. Tests:
   - **OAuth:** PKCE mismatch, wrong `resource`, a reused code, refresh rotation and family revoke on reuse, loopback port matching, a CIMD host off the allowlist, and `iss` on error redirects.
   - **Tools:** auth, limits and paused state, following the handler-injection pattern in `test/accounts.test.js`.
7. **Manual check against real clients:** claude.ai, Claude Desktop, Claude Code and ChatGPT developer mode, each doing connect, save, read, refresh after an hour and disconnect. Run it against a Vercel preview deployment with a preview Neon branch before production.

### Phase 2: in the weekly briefing (about half a day, after the weekly send is automated)

The per-reader `pickRanked` call with `focusSlots = 1`, the "Picked for…" line, and counting clicks on focus picks separately from other picks. That separate count shows whether picks made for a stuck point get opened more often than the rest, which is the real test of this whole design.

### Later, only if Phase 2 shows focus picks win

- **A Claude Code and Codex plugin** whose skill reminds the assistant to call `record_work` at the end of a long session. This makes saving reliable without anyone reading transcripts.
- **`afterword sync`:** today's `scripts/sessions.js`, run on the reader's own machine with their own model key. It shows the distilled notes for approval and uploads only the approved ones.

## Cost

| Item | Per use | Notes |
|---|---|---|
| `record_work`, `get_work_context`, `resolve_work`, `forget_work` | about $0 | Database only. No model calls on our side. |
| `find_papers` | about $0.001 to $0.002 | One OpenAlex search, plus about 8k embedding tokens (`text-embedding-3-small`, $0.02/M) for the stuck point and 25 abstracts. |
| Weekly ranking against notes | about $0.0002 per reader-week | Embedding up to 5 angles. The candidates are already embedded for the normal pick. |
| Vercel functions | negligible at hundreds of readers | Short calls of a few hundred ms. |

**Cap:** 10 `find_papers` calls an hour per caller while there is no account (100 per known assistant address), and 100 a day per account. At the cap, a heavy reader costs about $0.20 a day. Most readers will cost cents a month.

## Risks

1. **ChatGPT plan limits.** Checked 2026-10-23 against OpenAI's help center ("Connecting custom MCP servers in ChatGPT", updated 2026-10-21): custom MCP servers with write actions are available only to **Business, Enterprise and Edu** workspaces on ChatGPT web, and only admins and owners (or, on Enterprise/Edu, members an admin grants it) can add one. **Pro** users "can connect custom MCP servers with read/fetch permissions", so they get `find_papers` and `get_work_context` but not `record_work`. Plus and Free aren't listed. The connect guide on `/account` says so. Claude's plan limits for custom connectors are still unverified.
2. **Assistants may not call `record_work` unprompted.** Tool descriptions nudge but don't guarantee it. Phase 1 measures notes per connected reader per week. If it is near zero, add a one-line "Tell your assistant: *save what I'm stuck on to Afterword*" prompt to the connect guide, then the plugin from "Later".
3. **It can feel like surveillance.** Mitigations: the reader starts the connection, every save is announced in the chat, everything is listed and deletable on `/account`, Pause saving, 90-day expiry, and the briefing names its source.
4. **Our own auth code.** A bug here exposes notes or accounts. Run `/cso` and `/plan-eng-review` on Phase 1 before merging, and keep the CIMD host allowlist strict.
5. **Spec movement.** CIMD is newer than DCR, and clients changed their preferences during 2026. Supporting both keeps us working if either client switches.

## Open decisions

1. **Ship Phase 0 before Nov 9?** [Yes. It is authless, stores nothing and gives a demand signal in two weeks.]
2. **Our own OAuth server or a hosted provider?** [Our own, on Neon Auth sessions. Revisit if Phase 1 review finds more than a day of security fixes.]
3. **CIMD host allowlist at launch?** [`claude.ai` and `chatgpt.com`. Everyone else goes through DCR as "Unverified app".]
4. **Note retention?** [90 days, renewed each time a note is read or resolved.]
5. **How many briefing picks go to stuck points?** [1 of 3, labelled.]
6. **Use the sign-up "working on" answer as a starting note?** [No. It was collected under the promise that no model sees it. Ask again on the connect card instead.]

## Not in scope

- Reading a reader's Claude or ChatGPT history from our servers. Neither product allows it, and we don't want it.
- Server-side distillation of transcripts.
- Sharing notes between readers, or using them to match readers.
- A ChatGPT plugin directory or Claude directory listing. Both need review, so wait until Phase 1 has run with real readers.
- Payments.

## Sources

- Claude connector authentication requirements: https://claude.com/docs/connectors/building/authentication
- ChatGPT (OpenAI) MCP authentication: https://developers.openai.com/plugins/build/auth
- Neon Auth supported plugins: https://neon.com/docs/auth/guides/plugins
- Better Auth MCP plugin (built on the OAuth Provider plugin): https://better-auth.com/docs/plugins/mcp
- ChatGPT plan limits, conflicting third-party reports: https://peliqan.io/blog/chatgpt-mcp/, https://coworker.ai/blog/chatgpt-mcp

## What Phase 1 shipped (2026-10-23)

Where the build differs from the text above:

- **No `api/oauth.js`.** The Vercel project is on Hobby, which allows 12 functions per deployment, and `api/` already had 12. The OAuth handler lives in `src/oauthServer.js` (rules and storage in `src/oauth.js`, pages in `src/oauthPages.js`), and `vercel.json` rewrites `/oauth/{register,authorize,token}` to `/api/mcp?oauth=<route>`, which `api/mcp.js` hands to it.
- **Discovery is static.** Vercel reserves `/.well-known` and won't rewrite it, so `npm run build` (`scripts/build-site.js` `writeDiscovery`) writes the two metadata documents to `public/.well-known/` from the same functions the handler uses, and a `vercel.json` headers rule gives them `Content-Type: application/json` and `Access-Control-Allow-Origin: *`. A path can't be both a file and a folder, so `oauth-protected-resource/mcp` is a file and the bare `oauth-protected-resource` is that folder's `index.html`. The 401 challenge's `resource_metadata` names the `/mcp` file, RFC 9728's address for the `/mcp` resource and the one that doesn't depend on the `index.html` trick. The rewrites for the three paths and `/mcp?oauth=resource|server` stay, for local runs and tests. A preview build writes its branch URL (`VERCEL_BRANCH_URL`, else `VERCEL_URL`), so connect a preview through its branch URL: its other hostname gets metadata naming the branch URL's resource. Not yet checked on a real deployment: that Vercel serves the folder's `index.html` at the bare path and applies the `Content-Type` header to it.
- **Migration 008, not 004.** Beyond the block above: `oauth_families` (one row per consent: `family_id`, `client_id`, `user_id`, `revoked_at`, `issued_at`) holds every code and token by foreign key; `oauth_codes` and `oauth_tokens` store `resource` (the audience `/mcp` checks), `oauth_codes` carries the `family_id` its tokens get (so a code used twice revokes them), `oauth_clients` has `ip_hash` for the DCR cap, `work_items` has `resolved_at`, and client ids are foreign keys (`on delete cascade` for codes and tokens, `on delete set null` for notes).
- **Lazy sign-in, two signals.** `initialize`, `tools/list` and `find_papers` need no token. A work tool called without one gets HTTP `401` with `WWW-Authenticate: Bearer resource_metadata=…, scope="work"` before the SDK runs (Claude needs the `401`; a `200` tool error never shows its Connect card), unless the call carries ChatGPT's `openai/*` `_meta`, which gets the tool error with `_meta["mcp/www_authenticate"]` instead. Any request with a bad, expired, revoked or wrong-audience token gets `401 invalid_token`.
- **Scopes.** `work` is always granted; `offline_access` is granted when asked. A refresh token is issued either way, and keeps its family's scope.
- **`find_papers`.** `about` is no longer required when `item_id` is given; `item_id` needs a token and searches the note's angle (or summary) plus its keywords. With a token the rate-limit caller is `user:<id>` at 10 an hour, not the IP, and since the invite work (`referral-limits.md`) the per-IP cap no longer applies to it: every claude.ai reader calls from Anthropic's few addresses. The "100 a day per account" cap in Cost is not built.
- **Redirect and CIMD details.** Loopback matching ignores the port for `localhost` and `127.0.0.1` with the same path and query. CIMD documents are fetched with `redirect: "error"`, must name themselves, and must allow `none` at the token endpoint (ChatGPT's prefers `private_key_jwt` but lists `none`). DCR accepts https redirects, or http on loopback, and public clients only; abandoned DCR clients are deleted after 30 days.
- **Preview deployments.** The issuer and resource follow the deployment: `https://afterword.fyi` in production, the preview's own `*.vercel.app` host when `VERCEL_ENV=preview`, or `CONNECTOR_ORIGIN` when set.
- **Notes.** Retention renews on read (`get_work_context`, `find_papers` with `item_id`) and resolve. Expired notes are hidden at once and purged by one note call in twenty. `/account` keeps working if the notes can't load (before the migration runs).
- **Known gap.** Two refresh requests racing with the same refresh token make the second look like reuse, which revokes the family and asks the reader to connect again. No grace window yet.
- **Review fixes (2026-10-23).** A missing `resource` at authorize means this server's `/mcp`, and an uppercase scheme or host still matches; `redirect_uri` is optional at the token endpoint (OAuth 2.1) and enforced when sent; `find_papers` declares both `noauth` and `oauth2`, and an `item_id` call from ChatGPT without a token gets the `_meta` sign-in error; a failed CIMD refetch falls back to the cached document; the consent post and every `/account` post must carry a same-origin `Sec-Fetch-Site` or `Origin`; note text and redirect URIs drop control characters before they reach Postgres; notes renew only when under 60 days remain, and `/account` deletes the reader's expired notes before listing; the token endpoint purges on one call in twenty; DCR `ip_hash` is cleared after an hour; `connected` on `/account` is the first token an app ever got.
- **Revoked families get no new tokens (2026-10-24).** Spending a code or refresh token and issuing the new pair are separate statements, so a Disconnect or a reuse landing between them used to revoke only the rows that existed, and the pair that followed was live. Now Disconnect and a reuse mark the family's `oauth_families` row revoked first, then revoke its tokens in a second statement, and `issueTokens` inserts the pair in the same statement that locks that row (`with family as (update oauth_families … where revoked_at is null returning …) insert into oauth_tokens select … from family`). A revocation running at the same moment either waits for the insert and then revokes the pair, or goes first and nothing is written; the token endpoint answers `invalid_grant`. Disconnect revokes only the families it marked, so a consent given meanwhile, or afterwards, starts a new family and connects again. Families with no code or token left are purged with them. Tested in memory and against real Postgres (PGlite, in sequence: PGlite has one connection, so the lock itself is argued from Postgres's row locking rather than exercised).

## Cursor and Grok compatibility (2026-11-12)

The connector now has two addresses for the same six tools, account data and `work` scope. `/mcp` keeps Claude and ChatGPT's lazy sign-in: anonymous `initialize`, `tools/list` and `find_papers` still work. `/account/mcp` requires a live token from the first request, so clients that decide whether to start OAuth at connection time see a `401` and offer sign-in. Tokens for either resource work at both addresses; a missing OAuth `resource` still means `/mcp`, and no migration is needed. The second address reuses `/api/mcp?account=1`, keeping the Hobby plan's 12 functions. Its static discovery file is `/.well-known/oauth-protected-resource/account/mcp`, with `resource` exactly `${origin}/account/mcp`; Cursor compares this string to the connected URL exactly.

Client facts observed live on this date, supplied with this implementation task:

- **Connection-time OAuth.** Grok Build 1.0.77 and Cursor's CLI connected to `/mcp`, listed six tools and ran `find_papers`, but anonymous initialization stopped either from starting OAuth. A work tool gave Grok Build “Auth required” without sign-in; Cursor's `agent mcp login` reported success without a request to `/oauth/*`. Grok Build uses Rust `rmcp` with a redirect of `http://127.0.0.1:<port>/callback`, which the existing loopback rules accept.
- **Cursor registration.** Its DCR payload always has `client_name: "Cursor"`, `token_endpoint_auth_method: "none"`, no `application_type` or `scope`, and all three redirects: `cursor://anysphere.cursor-mcp/oauth/callback`, `https://www.cursor.com/agents/mcp/oauth/callback`, `http://localhost:8787/callback`. Desktop chooses localhost and falls back to the `cursor://` address when port 8787 is busy. That exact private-use URI is allowlisted and matches only by exact string; other custom schemes remain refused. All submitted URIs are stored. The consent page calls this destination the Cursor app on this computer, and DCR remains “Unverified app.”
- **Cursor metadata.** `https://cursor.com/oauth/mcp-client.json` has name `Cursor`, token authentication `none`, and redirects `https://www.cursor.com/agents/mcp/oauth/callback`, `https://www.cursor.com/bot/mcp/oauth/callback`, `https://grok.com/connectors-oauth-exchange-code/`, `http://localhost:8787/callback`, `http://127.0.0.1:8787/callback`. Cursor cloud agents and Grok Bot use this document; Grok Bot signs in through Cursor's backend. Redirects can therefore have a different host from the client ID.
- **Grok metadata.** `https://grok.com/oauth/mcp-client.json` has name `Grok`, token authentication `none`, and redirects `https://grok.com/connectors-oauth-exchange-code/` and `https://console.x.ai/connectors-oauth-exchange-code/`. Both `cursor.com` and `grok.com` join the CIMD host allowlist. Grok has sent identity scopes to other servers, so unknown scopes are ignored; the grant remains `work` plus `offline_access` when requested.
- **Shared addresses.** `https://cursor.com/oauth/mcp-client-ip-ranges.json` publishes `{"client_ip_ranges":["3.209.66.12/32","52.44.113.131/32","184.73.225.134/32"]}`. Fetch it daily with a last-good cache, like OpenAI's list, and give recognised `cursor` addresses the shared-assistant registration and call caps. xAI publishes no corresponding ranges.
