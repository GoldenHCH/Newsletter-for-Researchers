# Design: Connect-first onboarding

Status: proposal, not built. Written 2026-11-21 from a walkthrough of the
live site on 2026-11-20 and Golden's notes on the flow he wants. Visual
versions (private, owner only):
[the walkthrough of today's flow](https://claude.ai/artifact/FWE9xT2RigHKw4TYs3ef7Q)
and [the proposed flow as screens](https://claude.ai/artifact/LyXd5UtAH97UUX5RGtXFoF).

## Problem

Nobody outside the team has finished setting up Afterword. Counts from
Firebase Auth, Firestore and Neon on 2026-11-20, team accounts left out:

| Path | Count |
|------|-------|
| Signed into the app with Google | 11 (all on 2026-11-05) |
| ... came back on a later day | 2 |
| ... typed a note by hand | 2 |
| ... connected an assistant | 0 |
| Finished the connector's email-code sign-in from Claude | 1 (2026-11-16) |
| ... had the assistant save a note | 0 |
| ... ever opened the app | 0 |

Walking the site signed out shows why:

1. **Two accounts.** The app signs in with Google (Firebase). The
   connector, `/account` and `/start` sign in with an email code (Neon Auth).
   They only meet when the verified emails match (`createUidFor` in
   `src/firestoreNotes.js`). Every outside user ended up with one of the two.
2. **Connecting happens off-site, with no feedback.** After Google sign-in
   the empty Notes page links to `/connect` in a new tab: about 4,000 px,
   still headed "For SIGDOC 2026", seven client guides with equal weight.
   Neither page learns that the user connected.
3. **Nothing needs the account.** `find_papers` works signed out, and
   `SERVER_INSTRUCTIONS` in `api/mcp.js` tells the assistant to "offer once"
   to save. So the connector path rarely creates an account or a note.
4. **Five doors, three promises.** `/` (weekly briefings), `/about`
   ("someone already figured it out"), `/start` ("three study ideas built on
   your own papers"). The landing page's "Sign in" goes to `/account`, the
   email-code account, not the app. The app's demo button needs a password
   that is "in the submission notes".

What already works and is kept: the `/about` headline, the consent page's
wording (`src/oauthPages.js`), and on-demand briefings (`buildBriefingNow`).

## The flow

After Google sign-in, a new user lands on one screen, `/welcome`: connect
your AI. From there, two tracks lead to the same end, a briefing built for
them right away.

```
Google sign-in ─▶ /welcome: Connect your AI
                    ├─ Track A: connect ─▶ Claude drafts notes, user confirms in chat
                    │                      ─▶ Claude creates a daily sync task, user confirms
                    └─ Track B: skip ────▶ describe your work (required, one box)
                                      both ─▶ first briefing, built automatically
```

### Screen 1: sign-in (`/sign-in`)

Unchanged except: remove "Use the demo account". After sign-in, a user with
no notes goes to `/welcome`; anyone with a note goes to `/notes` as today.

### Screen 2: connect your AI (`/welcome`)

- One tab per assistant: Claude (selected first), ChatGPT, Codex, Grok, Cursor
  and Copilot (headed "Copilot in VS Code" inside the tab). They replaced the
  single Claude card and the "Using something else?" disclosure. Each tab has
  the same three parts:
  1. **Add Afterword.** On the Claude tab, **Add to Claude** opens Claude's
     connector form with Afterword filled in (`claudeInstallUrl`). The other
     tabs have their own install link, command or steps.
  2. **Open with the prompt.** On the Claude tab, **Open Claude** opens a new
     chat with the onboarding prompt typed in (below). The user only presses
     send.
  3. **The prompt**, always shown with a Copy button, as the fallback.
- Add and open are separate steps because a chat message can't add a
  connector.
- A status pill turns from "Waiting for Claude to connect…" (naming the
  assistant on the selected tab) to "Connected as g•••@gmail.com" when any
  assistant finishes the connector's sign-in (`/api/connection` reports any
  grant).
- See "Per-assistant setup" below for each tab. Tabs are a new UI pattern
  here, not yet in `DESIGN.md` (built with Material tabs, scrolling inside
  their own strip on phones). Add them to `DESIGN.md` if they stay.
- "Don't use an AI assistant? Describe your work here instead" leads to
  Track B.

**Opening Claude.** `claude://claude.ai/new?q=<prompt>` opens Claude Desktop
with the prompt prefilled, after Chrome's "Open Claude?" card. Anthropic
documents it, with prompts cut off at about 14,000 characters
([help article](https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link)).
Without Desktop installed nothing opens, so the button shows "Open in the
browser instead" (`https://claude.ai/new?q=…`) under it. There are reports
that the browser version stopped prefilling, so test it before relying on it.

### Screen 3: the connector's sign-in, recognized

When Claude opens `/oauth/authorize`, a user already signed into the app on
this browser sees "Continue as g•••@gmail.com" instead of the email-code form.
One click, same account. The email code stays for people who arrive from
Claude with no app account.

This is the piece that joins the two accounts, and the flow does not work
without it. See "Build" below for how it depends on
`docs/designs/firebase-identity.md`.

### Screens 4 to 5c: inside Claude (Track A)

The user sends the prefilled prompt. Claude:

1. Drafts one to three notes from what it knows about their research, shows
   them, and asks what to change. If it knows too little, it asks a few
   questions first.
2. Saves them with `record_work` only after the user confirms.
3. Creates a scheduled task, "Sync my research to Afterword", daily at 6 pm.
   Claude creates it from the chat; the user confirms it with one click. That
   click is also their consent to daily saving.

Each daily run, in Claude's cloud with the user's connectors:

- searches the user's chats from the last 24 hours (confirmed: scheduled
  runs can search past chats),
- reads open notes with `get_work_context` so it updates instead of
  duplicating,
- saves new problems with `record_work`, marks solved ones with
  `resolve_work`, skips anything that isn't research, and saves nothing if
  nothing changed.

Limits: scheduled tasks are on paid Claude plans only (Pro, Max, Team,
Enterprise), per
[Anthropic's help](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork).
On Free, Claude says it can't, and the rest of the flow still works. If the
user set Afterword's tools to "Always ask" in Claude, a run stalls or skips
saving, so `/welcome` tells them to allow Afterword.

### Screen 6: the app picks it up

`/welcome` listens for the user's first note in Firestore, shows it, and
shows the build stages that already exist on the briefings page ("Reading
your notes", "Finding papers and posts", "Putting them in reading order").
The build runs on the server, so it finishes, and the briefing is emailed,
even if the tab is closed. When it is done, the user lands on the briefing.

### Screen 7: describe your work (Track B)

One required box: "What are you working on, and where are you stuck?" and a
"Build my briefing" button. No "Check and save" step: the text becomes a note
in one call, then Screen 6. The Describe panel in Notes keeps its review step
for later notes.

## The onboarding prompt

What the Open Claude button types and the Copy button copies (about 1,100
characters):

> I just connected Afterword, which finds research papers for what I'm stuck
> on. Please do two things.
>
> 1. From what you know about my research, draft 1 to 3 short notes on what
> I'm working on and where I'm stuck. Show them to me and ask what to change.
> Save them to Afterword only after I say they're right. If you don't know
> enough about my research, ask me a few questions first.
>
> 2. Then set up a scheduled task that runs every day at 6 pm, called "Sync my
> research to Afterword", with these instructions:
> "Look through my chats from the last 24 hours for research I worked on.
> First read my open Afterword notes. Save anything new I'm working on or
> stuck on, update notes that have changed, and mark notes I've solved as
> solved. Only save research problems. Skip personal matters and anything I
> didn't work on. If nothing changed, save nothing. When you call
> get_work_context, record_work or resolve_work, set source to 'daily_sync'."
> Show me the task so I can schedule it.

## Per-assistant setup

`/welcome` shows one tab per assistant. The URLs, commands and prompts are
built in `app/src/app/welcome/welcome.helper.ts` from the constants in
`welcome.constants.ts`; `onboardingPrompt(assistant)` returns each prompt.

Every prompt opens the same way as Claude's: draft 1 to 3 notes, show them,
save only after the user says they're right. What follows differs:

- **Claude:** unchanged (the daily scheduled task above).
- **ChatGPT:** the same, but as a ChatGPT scheduled task, and "if you can't
  create scheduled tasks here, tell me and stop after step 1."
- **Grok:** a daily Automation whose instructions start with `@Afterword`, so
  the run uses the connector.
- **Codex:** drafts the first notes from the current repo and recent work, not
  from chats. Then, only in the Codex desktop app, a daily scheduled task that
  reads the last day's commits and Codex threads. The CLI has no scheduler, so
  the prompt tells Codex to skip that step there.
- **Cursor and Copilot:** draft the first notes from the open project and
  recent work in it (and anything they know about the user's research), and
  ask a few questions if that isn't enough. No daily task.

Every daily task's instructions end with "When you call get_work_context,
record_work or resolve_work, set source to 'daily_sync'." Each prompt is
under 1,700 characters once URL-encoded, well under Cursor's 10,000.

| Assistant | Add Afterword | Prompt link | Daily task | Plan limits |
|-----------|---------------|-------------|------------|-------------|
| Claude | `claudeInstallUrl`: the connector form with `/mcp` filled in | `claude://claude.ai/new?q=…`, with `https://claude.ai/new?q=…` as "Open in the browser instead" | Yes: a scheduled task that searches the day's chats | Scheduled tasks need a paid plan (Pro, Max, Team, Enterprise) |
| ChatGPT | By hand: chatgpt.com/plugins → + → Add custom MCP server → name it Afterword, `/mcp`, OAuth → Create; then @Afterword in a new chat | `https://chatgpt.com/?q=…`. It may send on load instead of only filling the box (**Golden to test**), so the tab says to type @Afterword and send again if it sent before Afterword was attached | Yes, asked for: a ChatGPT scheduled task. **Golden to test** | Saving notes works only on Business, Enterprise and Edu. Other plans can search papers but not save, so the tab offers Track B. Scheduled tasks may not be on every plan |
| Codex | `codex mcp add afterword --url …/mcp`, then `codex mcp login afterword`; or in the app, Settings → MCP servers → Add server → Streamable HTTP → Authenticate | `codex://new?prompt=…` (fills, doesn't send) | Yes, in the Codex desktop app only: reads the day's commits and threads. Skipped in the CLI | None known |
| Grok | By hand: grok.com/connectors → New Connector → Custom → name it Afterword (the daily Automation's `@Afterword` depends on that name), `/account/mcp` → sign in. Grok Bot and Grok Build steps stay as secondary options | `https://grok.com/?q=…`, undocumented by xAI and may send on load, so the tab shows a "Copy the message" button beside it and says to send again with Afterword on | Yes, asked for: an Automation that @mentions Afterword. **Golden to test** | Automations may not be on every plan |
| Cursor | `cursor://anysphere.cursor-deeplink/mcp/install?name=afterword&config=…` (base64 of `/account/mcp`, as `cursorInstallUrl` in `src/accountPages.js`) | `cursor://anysphere.cursor-deeplink/prompt?text=…`, with `https://cursor.com/link/prompt?text=…` as "Open through cursor.com" (a web page that launches the Cursor app). Never sends; the encoded prompt must be at most 10,000 characters, or the links are hidden and the tab says to copy | No | None known |
| Copilot in VS Code | `https://vscode.dev/redirect?url=` + the encoded `vscode:mcp/install?{"name":"afterword","type":"http","url":".../account/mcp"}`. Opens a review page; OAuth starts on the first connection | `vscode://GitHub.Copilot-Chat/chat?prompt=…&mode=agent`, wrapped in the same vscode.dev redirect | No | On Copilot Business and Enterprise, an org admin must turn on the "MCP servers in Copilot" policy, off by default |

Claude, ChatGPT and Codex use `https://afterword.fyi/mcp`; Grok, Cursor and
Copilot use `https://afterword.fyi/account/mcp`, which asks for sign-in when
it is added.

**Golden to test:**

1. Can a ChatGPT scheduled task call a custom MCP connector, and can it search
   past chats? If either fails, the ChatGPT daily sync saves nothing, and the
   prompt's step 2 should be dropped.
2. Can a Grok Automation use a custom connector (the `@Afterword` mention)?
3. Do `chatgpt.com/?q=` and `grok.com/?q=` send the message on load, or only
   fill the box? The tabs' wording covers both, but the order of steps would
   be simpler if we knew.
4. Do `codex://new?prompt=` and the vscode.dev-wrapped Copilot links (install
   and chat) open the app and prefill as expected?
5. Can Codex create its daily task from a chat, and what does Codex call that
   feature? The prompt says "scheduled task"; if Codex names it differently,
   the prompt and the Codex tip should use that name.

**No daily task for Cursor and Copilot, for now.** Cursor's Automations run
in the cloud and are billed. Copilot's Automations can't use OAuth MCP
servers, and Afterword's connector needs OAuth. Both still save the first
notes; the tab says to ask them to save to Afterword when the user gets
stuck.

## Build

Seven pieces. The Vercel Hobby plan's 12-function cap is already reached
(`api/` has 12 files), so any new server route goes inside an existing
handler, as `firebase-identity.md` already plans for `/api/session`.

| Piece | Where | What changes |
|-------|-------|--------------|
| One-click connector sign-in | `src/oauthServer.js`, `src/oauthPages.js`, `app/src/app/sign-in/` | `/oauth/authorize`, signed out of Neon, sends the user to `/sign-in?returnUrl=…`. An already signed-in app user is sent straight back with their ID token, and the server issues the OAuth code for that Firebase uid. |
| Welcome route | `app/` (new `welcome/`), `app.routes.ts`, `vercel.json` rewrite | Screens 2, 6 and 7. A guard sends users with no notes here after sign-in. |
| Connection status | inside an existing `api/` handler, or a callable in `functions/` | Tells `/welcome` whether this user has a live connector grant (`oauth_families`), to turn step 1 green. |
| Onboarding prompt and save rules | `api/mcp.js` | Build the prompt and the `claude://` and `claude.ai/new` links. Change `SERVER_INSTRUCTIONS`: show a draft and save after a yes in conversation, and treat the user's own scheduled task as standing permission to save. |
| Auto-build on first note | `functions/` | A Firestore trigger on `notes/` create: if it is the user's first note and they have no briefing, run the same build as `buildBriefingNow`, which already sends the email. |
| Describe without review | `functions/src/notes/`, `app/` | A `save: true` option on `describeWork` that writes the note it drafts, for Track B. |
| Daily sync label and pause | `app/`, `functions/` | Mark notes the daily task saved ("Added by your daily sync") and let the user pause saving from the app. How to tell a scheduled run from a chat is open; see decisions. |

### Order

1. **One-click connector sign-in (blocking).** Without it, Track A still
   makes two accounts. It needs the user columns to take a Firebase uid,
   which is steps 1 and 2 of `firebase-identity.md` (migration 011 and the
   resolver), plus the sign-in redirect from its step 4 for
   `/oauth/authorize` only. `/account` and `/start` can stay on the email
   code for now.
2. **Welcome route, Claude card and prompt.** Can start alongside step 1;
   ships after it.
3. **Auto-build on first note, and describe without review.** Independent
   of steps 1 and 2.
4. **Connection status pill, daily sync label and pause.**

Also, separately: retitle `/connect` (drop "For SIGDOC 2026"), point
`/about`'s "Sign in" at `/sign-in`, and remove the demo button.

## How we'll know it works

A user is **set up** when they have a Google account, a connector grant on
that same account, at least one note, and a first briefing. Count each step
per signup, by track, from the data we already keep (Firebase Auth, `notes/`
with `source`, `oauth_families`, briefings). For Track A also count users
whose notes keep arriving after day one, which is the daily sync working.

## Decisions needed

1. **Claude Desktop first, or claude.ai in the browser?** Proposed: the
   button opens Desktop, with "Open in the browser instead" under it.
2. **Can Claude draft the first notes from what it remembers?** It's what
   makes Track A effortless, but people may be surprised to see past chats
   summarized. The prompt shows the draft before saving.
3. **ChatGPT users.** Most plans can't add a custom connector. Proposed: say
   so under the ChatGPT option and send them to Track B.
4. **Connected but never sends the message.** Proposed: after a few minutes,
   `/welcome` offers "Describe it here instead".
5. **Daily sync saves without asking.** Proposed: yes, with the label and a
   pause switch in the app. Telling those notes apart needs either a hint in
   the prompt (for example the task passes a `source` value to `record_work`)
   or a separate tool. Pick one before building the label.

## Not in scope

- Daily sync for Cursor, Copilot and Claude Code (see "Per-assistant setup"
  for why Cursor and Copilot have none). Claude Code could use a `/schedule`
  routine that reads recent commits instead of chats.
- Moving `/account`, `/start` and the follow forms off Neon Auth. That is the
  rest of `firebase-identity.md`.
- Redesigning `/about` or the briefing itself.
