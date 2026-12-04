# Afterword launch plan

Drafted 2026-11-30. This builds on `bullseye-2026-11-15.md`, which picked the channel. This doc covers when to launch, in what order, and what to say. Nothing here has been posted, sent or submitted.

## The short version

The launch runs in three phases. It is not one big day.

1. **Earn it (now to Dec 15).** Get the directory listings live, and get 25 people using Afterword more than once.
2. **Launch week (Show HN on Tue Jan 12 or Tue Jan 19, 2027).** Show HN, socials, Reddit and newsletters all land in one week. Product Hunt follows a week later.
3. **Readout (14 days after).** Count repeat callers by source, then decide what to do next.

Show HN and Product Hunt each work once. Spending them before people come back would just tell a few thousand people about a product they'd try once.

## Where things stand (2026-11-28)

- Firebase Auth: 12 real sign-ups besides you, the demo account and Vadens. Two came back: Lacy Miller and Naataanii Tsosie.
- Neon `mcp_calls`: one outside connector caller (Claude, Nov 16 to 17).
- Already done for the directory: the ask-first `record_work` wording (`api/mcp.js:154`), `favicon.svg`, and the privacy page with the cookies section.
- Not done yet:
  - The reviewer test account.
  - Per-channel source tracking. There is no `?ref=` handling anywhere in `api/`, `src/` or `app/`.
  - The directory submission itself. I couldn't confirm it was sent.

## Phase 1: earn the launch (now to Tue Dec 15)

**Gate:** 25 people who connect Afterword and make 3 or more `find_papers` calls in their first two weeks, by Dec 15.

- **If met:** launch on Jan 12.
- **If 10 to 24:** launch on Jan 19 and keep going.
- **If under 10:** don't launch. Fix onboarding first.

The gate read is the vet card's full read (`docs/designs/vet-card.md`, "Dates (CEO-3)"), so it moves with that plan: if a weekly card email doesn't go out, the read moves a week for each one missed, and the story date and Show HN date below move with it. Card opens that arrive by Fri Dec 18 are added before any launch decision.

| By | Binary goal |
|---|---|
| Thu Dec 3 | Vet card wave 1 live; WhatsApp asks sent to Lacy, Sean and Naataanii |
| **Fri Dec 4** (A+ this week) | Claude Connectors Directory submission sent, with `vet_paper` listed |
| Fri Dec 4 | MCP Registry `server.json` published with `mcp-publisher` (DNS-verified on afterword.fyi) |
| Mon Dec 7 | First weekly card email |
| Tue Dec 8 | Preliminary read: how many of the three answered, and whether any sent a second link |
| Fri Dec 11 | ChatGPT app submitted |
| Fri Dec 11 | 10 in-person installs with AI researchers about to build something |
| Fri Dec 11 | Interviews done with Lacy, Naataanii and 2 people who never came back (`docs/discovery/interview-leads-2026-11-28.md`) |
| Mon Dec 14 | Second weekly card email |
| Tue Dec 15 | Gate read (the vet card's full read): repeat callers, counted by source |
| Fri Dec 18 | Card opens that arrived by today added to the read, before any launch decision |
| Fri Dec 18 | 2 or 3 written "it found the paper" stories, each with the researcher's OK to use their name or not |

**Fixes before submitting to the Claude directory** (`claude-directory-submission.md`):

1. A reviewer account that signs in without reading an inbox, seeded with 3 or 4 notes and some saved Library items.
2. Remove "free" from the drafted description (line 55). It's public startup copy. Use: "Connect an Afterword account to go further."

**The stories are the launch.** Every asset below opens with one. A story needs four things:

- who the researcher is (named or described);
- what they were about to build or were stuck on;
- the paper Afterword found, especially one from another field;
- what they did with it.

If no story exists by Dec 18, push launch week back.

## Phase 2: launch week

Mid-January suits academics: the semester is starting and new projects are being planned. Avoid late December and NeurIPS week.

| Day | Channel | What | Owner action |
|---|---|---|---|
| Week before | Newsletters | Send pitches (below) so mentions land Wed to Thu | Find each one's submission form or editor; don't pay yet |
| Week before | Past users | Tell the 25 repeat users the date and ask them to share honest comments if they want | Never ask for upvotes. HN detects vote rings and buries the post |
| **Tue 8am PT** | Show HN | Post (below) | Answer every comment until evening |
| Tue | X, Bluesky, LinkedIn | Demo video plus a thread | DMs open, and the one-liner and link in your bio |
| Wed | Reddit | Posts written as a researcher, in r/ResearchML and r/MachineLearning (check self-promo days), plus r/PhD only if a mod allows it | A disclosure line in every post; check each sub's rules |
| Wed to Thu | BYU | News office pitch; DRAGN and AI in Research lists | Local angle: a BYU student built it |
| **Following Tue** | Product Hunt | Listing with the same video | Separate from HN so each spike reads on its own |

### Ops checklist (finish before Show HN)

- [ ] Source tracking: `?ref=hn|x|bsky|li|reddit|ph|tldr|…` on every link. Record it in PostHog on `/about` and `/connect`, and carry it through sign-in so a repeat caller can be traced to a channel. A directory install won't carry a ref, so treat "no ref, arrived via a directory" as its own bucket.
- [ ] PostHog: a launch dashboard (visits, connects, first `find_papers`, third `find_papers`, by ref). Add the events to `docs/analytics/events.md`.
- [ ] Load: check the caps and quotas for Paperclip and OpenAlex search, OpenAI spend, Resend daily sends, and `mcp_calls` rate limits. Sizing guide: 2,000 visitors and 300 connects in a day.
- [ ] `/welcome` onboarding and `/connect` checked end to end in Claude, ChatGPT and Claude Code on launch-day traffic.
- [ ] Spend alerts set on OpenAI and Vercel.
- [ ] `hello@` inbox checked twice a day all week.

## The story

**Framework: the Oppressive one.** The bad guy is the status quo. The paper your work needs came out last year, maybe in another field, and nobody told you.

**Hook: proof first.** Open with a real story, not "Introducing."

**One-liner:** A research coworker that reads the literature, so you don't miss the paper your work needs.

**Three beats:**

1. **Tell your AI once.** Afterword keeps a note of what you're working on and stuck on, so you don't explain it again.
2. **Real papers only.** Every result comes from a real index, with a DOI you can open. No made-up citations.
3. **A weekly briefing in reading order.** The papers worth reading, with why each one matters to your work. Save the good ones, and your AI can search them later.

**CTA:** Add Afterword to Claude, linking to the directory listing (or `/connect` until it's live).

**Don't claim:** "literature review" (still roadmap), any number of papers per week, or fields the stories don't cover. Don't use "free" in posts or on pages. If someone on HN asks about price, answer the question plainly in the comments.

## Drafts

### Show HN

**Title** (under 80 characters):

> Show HN: Afterword – your AI finds the papers your research needs, every week

**Text:**

> Hi HN, I'm Golden, a student at BYU.
>
> [STORY: one or two sentences. Example shape: "A labmate was about to spend a month building adaptive rank allocation for LoRA. Afterword surfaced a 2023 paper that had already done it, and she started from there instead."]
>
> That's the problem I keep seeing: the paper you need already exists, often in a field you don't read, and nothing tells you.
>
> Afterword is a connector for Claude, ChatGPT and other MCP clients. You tell your assistant what you're working on and where you're stuck. Afterword keeps a short note of it (only when you say yes), searches real indexes (OpenAlex and Paperclip) for papers that bear on it, and each week emails you the ones worth reading, in the order to read them. Papers you save go into a library your assistant can search later.
>
> Some details:
> - Every citation is a real paper with a link. The assistant explains why each one matters, but it doesn't make up papers.
> - Notes are yours: you can see, resolve or delete them on your account page.
> - Paper search works without an account.
>
> What I'd love to hear: does it find the paper you would have wanted for your own problem? If it misses, tell me what it should have found.
>
> https://afterword.fyi/about?ref=hn

### 60-second demo video

One take, screen plus a voice-over. Use a real researcher's real problem, with their OK.

| Time | Screen | Voice-over |
|---|---|---|
| 0:00–0:05 | Black, with a line of text: "The paper she needed came out in 2023." | (none) |
| 0:05–0:15 | Claude chat. The researcher types what they're building and where they're stuck. | "Lacy's building X. She's stuck on Y." |
| 0:15–0:30 | Claude calls `find_papers`. Results show with a title, authors, year, a DOI and a sentence on why each matters. | "Afterword searches real indexes and comes back with papers that bear on exactly that." |
| 0:30–0:40 | Click the top paper. It opens. | "Every one is real. This one already solved the hard part." |
| 0:40–0:52 | Monday email: papers in reading order, a Save button, then the Library. | "Every week it sends the ones worth reading, in order. Save the good ones and your AI can search them later." |
| 0:52–1:00 | `afterword.fyi` and the one-liner | "Afterword. A research coworker that reads the literature, so you don't miss the paper your work needs." |

The video has to fulfill its promise: by 0:40 the viewer has seen the unblocking paper.

### X / Bluesky thread

> 1/ [STORY in one line, e.g. "My labmate almost spent a month building something a 2023 paper had already done."]
>
> 2/ The paper you need often already exists. It's just in a field you don't read, or it came out after you last searched.
>
> 3/ So I built Afterword. Tell Claude or ChatGPT what you're working on, and each week it sends you the papers worth reading, in the order to read them. [video]
>
> 4/ Every citation is a real paper you can open. Notes about your work are saved only when you say yes, and you can delete them anytime.
>
> 5/ Add it to your assistant: https://afterword.fyi/about?ref=x
> Then tell me if it found the paper you'd have wanted.

LinkedIn: tweets 1 to 4 run together as one post, with the video and `?ref=li`.

### Reddit (r/ResearchML, r/MachineLearning on a self-promo day)

**Title:**

> I kept rebuilding things that were already published, so I built a tool that checks the literature for me every week

**Body:**

> Disclosure: I built this. [STORY, 2 sentences.]
>
> How it works: it plugs into Claude/ChatGPT as a connector. You describe what you're working on, it searches OpenAlex and Paperclip for papers that bear on it, and you get a weekly email in reading order.
>
> I'm mostly curious whether it holds up on other people's problems. If you try it, did it find the paper you'd have wanted?
>
> afterword.fyi/about?ref=reddit

### Newsletter pitch (TLDR AI, AlphaSignal, The Batch, MCP roundups)

> Subject: An MCP connector that finds the paper your research already needs
>
> Hi [name],
>
> [STORY, 1 sentence.]
>
> Afterword is an MCP connector for Claude and ChatGPT. A researcher tells their assistant what they're working on, and each week Afterword sends the papers worth reading for it, in reading order, all drawn from real indexes with links. It launches on Hacker News on [date].
>
> One-liner if useful: "A research coworker that reads the literature, so you don't miss the paper your work needs."
> Link: https://afterword.fyi/about?ref=[newsletter]
>
> Happy to send a 60-second demo or answer anything.
> Golden

### BYU news office

> Subject: BYU student builds an AI tool that tells researchers when someone already solved their problem
>
> [STORY, ideally a BYU researcher.] Afterword plugs into the AI assistants researchers already use and sends them, each week, the papers they'd otherwise miss. [2 lines on you, and the AI in Research events.] Happy to connect you with researchers who use it.

## Phase 3: readout (14 days after Show HN)

| Measure | Pass | Source |
|---|---|---|
| New repeat callers (3+ `find_papers` in 14 days) from launch channels | **10 or more** | `mcp_calls` and Firestore, joined to the first-touch ref |
| Repeat rate (repeat callers ÷ connects) | Read it; no bar yet | PostHog launch dashboard |
| Which audience repeats | Researchers vs engineers | Notes, plus a follow-up email to repeat callers |

**What happens next:**

- **10 or more:** set a reach goal, e.g. 1,000 weekly repeat callers. Test $200 of Reddit ads and measure cost per repeat caller.
- **Under 10:** the problem is onboarding or retention, not reach. Don't buy ads. Interview the people who connected and didn't come back, fix the drop-off, and let the directory listings work slowly.
- **Engineers repeat more than researchers:** the second audience is confirmed. Write the next launch post for Claude Code and Cursor users.

## Risks

- **A directory rejects the listing, or the queue is slow.** Launch with `/connect` and accept the bigger drop at setup. Delay only if it would turn a 1-click install into a copy-paste URL for most visitors.
- **No real story by Dec 18.** Delay. A launch without proof reads as one more AI research tool next to Elicit, SciSpace, Consensus and Undermind.
- **A traffic spike breaks the search.** Run the load checks above. Have a clear "busy, try again in a minute" message, not a silent failure.
- **Privacy questions on HN about stored notes.** Answer from `/privacy`: notes are saved only on a yes, they're deletable, and no chat text is sent.
