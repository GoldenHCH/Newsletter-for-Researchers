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

- A Claude card with two buttons:
  1. **Add to Claude** opens Claude's connector form with Afterword filled in
     (`claudeInstallUrl` in `src/accountPages.js`, already built).
  2. **Open Claude** opens a new chat with the onboarding prompt typed in
     (below). The user only presses send.
- Two buttons, because a chat message cannot add a connector in Claude.
- The prompt is always shown with a Copy button, as the fallback.
- A status pill turns from "Waiting for Claude to connect…" to "Connected as
  g•••@gmail.com" when Claude finishes the connector's sign-in.
- "Using something else?" reveals ChatGPT, Claude Code, Cursor and Grok, each
  with its own steps (reuse `connectGuides`).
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
> didn't work on. If nothing changed, save nothing."
> Show me the task so I can schedule it.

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

- Daily sync for ChatGPT, Claude Code or Grok. Claude Code could use a
  `/schedule` routine that reads recent commits instead of chats, and ChatGPT
  has scheduled tasks, but whether custom connectors work inside them isn't
  documented. Claude first.
- Moving `/account`, `/start` and the follow forms off Neon Auth. That is the
  rest of `firebase-identity.md`.
- Redesigning `/about` or the briefing itself.
