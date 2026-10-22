# Design: Sign-up for researchers outside SIGDOC

Status: draft, 2026-10-21. Not approved. Nothing here is built.

## Problem

Today only the 98 SIGDOC 2026 authors have a page. Anyone can sign up from one of those pages, but they can only follow a SIGDOC paper:

- The only sign-up form is on `/a/<slug>` (`src/site.js:276`).
- `pickDois` drops every DOI outside the proceedings (`src/accounts.js:46-50`).
- Every page is built by hand from the proceedings, using batch scripts that read and write JSON files (`history.json`, `idea-pool.json`, `ideas.json`). `npm run build` then turns those files into static pages.

A researcher who hears about Afterword from a SIGDOC attendee has no way to get a page about their own work.

## Timing

The plan doc holds new reader features until after the **Mon Nov 9 retention read**. This design follows that. Phase 0 below is small enough to run before then if Golden wants a demand signal sooner. Phase 1 should wait for the retention number: if SIGDOC authors don't come back for the second email, opening sign-up to strangers only brings in more people who won't come back.

## What they enter

**Recommended: they find one of their papers, then pick their name from its author list.** A name is only a way to search for the paper. It never decides who they are.

This is the same rule the SIGDOC pages already follow: "Author IDs come from the paper's own authorships, never from a name search" (`scripts/history.js:11-12`). The DOI they enter plays the part the SIGDOC paper plays now:

- It is the anchor for `dropOffTopic`, which sets aside works far from that paper (`src/profile.js:116`).
- It counts as their "own" paper for `basis` (`"sigdoc"` becomes `"anchor"`).
- It is the DOI they follow for weekly briefings.

Flow:
1. **"Find your paper":** one field that takes their name or a paper title. We search OpenAlex *works*, not authors, and list matching papers with title, authors and year. One search costs $0.001. Pasting a DOI, a `doi.org` link or an OpenAlex work URL skips the search: it's one lookup by DOI, which costs nothing.
2. They pick their paper.
3. "Which one are you?" radio list of that paper's authors. We store the OpenAlex author ID of the one they pick.
4. Email, 6-digit code, the same as now (`api/signup.js`, `api/verify.js`).
5. "Your page is being made. We'll email you when it's ready (usually within an hour)."

Searching by name gets people to their paper without knowing a DOI by heart. Taking the ID from the paper's author list still avoids building a page about the wrong person. Searching works by author name can return papers by namesakes, and that's fine: the reader picks the paper that's theirs.

**Alternatives considered:**

| Input | For | Against |
|---|---|---|
| **Find your paper + pick your name** (recommended) | Same identity rule as SIGDOC pages. Works for anyone with one paper in OpenAlex. No DOI needed. | Three steps before the email field. |
| Pick topics only | Fewest steps. Works for students with no papers. | Gets a reading list, not study ideas (see "No published paper yet"). The secondary path, not the default. |
| ORCID iD | One field, and the reader picks the ID themselves. | Many tech-comm and HCI researchers have no ORCID iD, or have one that OpenAlex hasn't linked. Keep it as a second way in, not the main one. |
| Name search | Easiest to type. | The plan doc rules it out: common names merge profiles, and we could build a page about the wrong person. |
| Paste an abstract or "what I'm working on" | Works for students with no papers yet. | Breaks the privacy-page promise that the model never sees a reader's "What are you working on now?" answer (plan doc, "Claims that must stay true"). It also opens a free-text box straight into a paid model call. Defer it. |

**No published paper yet: pick your topics.** Below the search field: "No paper yet? Pick your topics instead."

- **What they pick:** 1 to 5 topics from OpenAlex's own topic list, found with a type-ahead over OpenAlex topic names. These are fixed IDs, not typed text. The privacy page promises the model never sees what a reader types (plan doc, "Claims that must stay true"). A typed interest sent to the model would break that, and picked IDs don't.
- **What they get:** weekly picks only, three new papers in their topics every Monday. There are no study ideas, because the ideas step needs the reader's own papers: every idea must quote one of the author's abstracts and is checked against what they've "already done" (`src/ideas.js`). The page and the email say so plainly: "Weekly picks for your topics. Connect a paper of yours to get study ideas built on your own work."
- **Building the pool:** the topic search in `poolFor` (`scripts/candidates.js`) already filters by `primary_topic.id`. Interest-only readers get only that search, with no related-works or citing-papers searches, since those need their papers.
- **Writing the picks:** the reading-list prompt (`src/recs.js` `buildPrompt`) is written for "one researcher's SIGDOC 2026 paper". It needs a version that takes topic names instead of a paper, and the "why read it" reason must not pretend to know their work.
- **Connect a paper later:** a "Connect a paper" link on `/me` and in every weekly email runs the Find-your-paper steps above. That builds their ideas page, and the paper becomes the anchor for later picks. Their topics stay as a filter on the weekly pool.
- **Count them separately.** Interest-only accounts are a different signal, the way non-author accounts are counted apart from authors now (plan doc, Success Criteria). Picking topics takes no effort, so these sign-ups say less about demand for Afterword itself. The number to watch is how many connect a paper within their first three weekly emails.

**Why topics aren't the default:** a reading list by topic is what the plan doc calls "a commodity" (The wedge) and what AlphaSignal's static topic picker already does. Leading with it would make the commodity part the first impression and push the differentiator, study ideas built on your own work, to a step most people never take.

**Copy rule:** no "free" anywhere in this flow (CLAUDE.md, startup marketing). Sell what they get: "Three study ideas built on your own papers, then three new papers every Monday."

## Who can see the page

SIGDOC pages are public because the proceedings are public and every author gets one. A page made on request is different: anyone could enter someone else's DOI.

**Recommended:** pages made on request are **private to the account that asked**. They are served at `/me` (signed in) or at an unguessable noindex URL in the ready email, never at `/a/<slug>`, and never listed. If the reader wants a public `/a/<slug>` page, that is a later "Make my page public" button.

This means "I'm an author" can't be checked and doesn't need to be. The worst a stranger can do is spend one build to read ideas made from someone else's public papers.

## How we build their page

### Phase 0: concierge (about half a day)

Golden runs the existing scripts by hand for each request. This tests whether strangers want a page before any pipeline work.

1. **Entry point:** a "Not at SIGDOC?" link on `/account` and in the footer of author pages. It leads to `/start`, which has the find-your-paper → pick-your-name → email-code flow above, with the "pick your topics" link below it.
2. **New table `page_requests`:** `user_id`, `doi` (null for topics only), `openalex_author_id` (null for topics only), `topic_ids` (array), `status` (`queued`, `ready`, `failed`), `created_at`. In Phase 0 a topics-only request needs no build: it only joins the weekly send. Followed DOIs for these readers bypass `KNOWN_DOIS`. To make that safe, `pickDois` accepts a DOI if it is a proceedings DOI or the reader's own requested DOI.
3. **Builder script `npm run request -- <request id>`:** a thin wrapper that runs `history`, `candidates` and `ideas` with `--only` on one synthetic slug (`r-<request id>`). It takes the author ID from the request, not from `slugs.json`. The scripts already support `--only` and merging.
4. **Golden reviews the page** (the same 3-page eyeball check as SIGDOC), then marks the request `ready`. That sends the "Your page is ready" email.
5. **Pages:** rendered from the merged `ideas.json` at build time into `public/r/<unguessable id>.html`, with noindex. That's no new serving code.

Limits: one request per account. Golden can hand-build about 10 to 20 a day. If more than that come in, that is the answer to the demand question.

### Phase 1: automatic (about 2 to 3 days with Claude Code)

The pipeline has to run per reader, on demand, instead of as a batch over the proceedings. What changes:

1. **Pull the per-author functions out of the CLI scripts.** `poolFor` (`scripts/candidates.js`) and `ideasFor` (`scripts/ideas.js`) are already per-author functions. The history fetch inside `scripts/history.js` `main()` needs to become `historyFor(authorId, anchorDoi)`. All three keep their file-based CLIs for the SIGDOC batch.
2. **Profile weights for one author.** `nicheTags` scales keywords by how many *other* authors in the cohort use them (`keywordDf`, `authorCount`). For one new reader, use the SIGDOC cohort's frequencies as the reference set and save them as a small JSON file at build time. Topic sizes come from OpenAlex as now, cached in a Postgres table so repeat topics cost nothing.
3. **Store results in Postgres, not files.** New table `reader_pages` (`user_id`, `history`, `pool`, `ideas`, `model`, `usage`, `built_at`) as JSONB. Embeddings are cached in Postgres next to it, replacing `.cache/embeddings.json` for this path.
4. **Run it as a job.** Verifying the code inserts a `page_requests` row. A Vercel Cron every 5 minutes picks up to N queued rows and builds them one at a time, because OpenAlex must not be called in parallel (plan doc, "What the prototype taught us"). One author took about 44s with `gpt-6.1-sol`, well inside the 300s function limit. A failed build retries once on the next tick, then is marked `failed` and Golden is emailed.
5. **Serve the page from a function.** `/me` and `/r/<id>` render `renderAuthorPage` from the `reader_pages` row. The renderer already takes data as arguments (`src/site.js:250`), so this is a new route, not a new template.
6. **Generalize the "SIGDOC 2026" strings.** They are hard-coded in `src/site.js:158`, `src/site.js:231`, `src/accountPages.js:29`, the privacy page and the ideas prompt (`src/ideas.js:158`). Use the anchor paper's venue and year from OpenAlex.
7. **Log usage.** `ask()` in `scripts/ideas.js` throws away `res.usage`. Save it on every call so cost per reader is measured, not estimated (see below).
8. **Spending guard.** Builds start only after a verified email code. Allow one build per account, plus a global daily cap (start at 50 builds a day, about $5 to $12 at the estimates below). Past the cap, requests queue for the next day.

**Weekly briefings depend on work that isn't built.** The Nov 2 and Nov 9 sends are by hand. Readers outside SIGDOC only make sense once the weekly send is automated, because Golden can't hand-run a batch per stranger every Monday. Phase 1 should start after, or together with, automating the weekly send.

## Cost per reader

Measured on the 98 existing author profiles, with prompts rebuilt offline from `history.json`, `idea-pool.json` and `ideas.json` (no API calls), at about 4 characters per token. `gpt-6.1-sol` costs $2 per million input tokens and $10 per million output tokens. That is from third-party pricing pages dated Oct 2026; confirm it on OpenAI's own pricing page.

### One-time: building their page

| Step | Size (per author) | Cost |
|---|---|---|
| "Already done / still open" call, input | avg 1.3k tokens (p90 2.6k, max 4.8k) | $0.003 |
| Ideas call, input | avg 7.6k tokens (p90 9.8k, max 13k) | $0.015 |
| Visible output, both calls | about 1.4k tokens | $0.014 |
| Reasoning output, both calls | **not measured.** About 3k to 8k tokens, judging from the 44s per author in the trial | $0.03 to $0.08 |
| Embeddings (`text-embedding-3-small`, $0.02/M) | about 20k tokens (pool of ~47 papers plus their works) | $0.0004 |
| OpenAlex | DOI lookup free; about 5 list calls at $0.0001 | $0.0005 |
| **Total, first try** | | **about $0.06 to $0.11** |
| **Worst case** (both calls fail checks and retry once) | | **about $0.12 to $0.22** |

The daily OpenAlex key budget ($1 a day, 10,000 list calls) covers about 2,000 builds a day, so it isn't a constraint.

If full text is added for outside readers (limitations and future work from their open-access PDFs), the "already done" input grows by about 3k tokens per paper, plus $0.01 per OpenAlex PDF download. That is up to about $0.05 more for an author with several open-access papers.

### Ongoing: weekly briefings

Not built yet, so this is an estimate. If the weekly email works like the reading-list step (`src/recs.js`: 15 candidates in, 3 picks out), each reader-week is about 7k input tokens (measured: the average reading-list prompt), 0.7k visible output and an unmeasured 2k to 5k of reasoning. That comes to **about $0.04 to $0.07 per reader per week, or $0.15 to $0.30 a month.** Refreshing the corpus is shared across readers, so it adds almost nothing per reader.

**Topics-only readers** have no page build and cost the same per week, about $0.04 to $0.07. Their pool comes from one topic search (one OpenAlex list call, $0.0001). Connecting a paper later adds the one-time page build.

Email (Resend) and sign-in (Neon Auth) are already paid for the SIGDOC launch. At tens to hundreds of readers they add no per-reader cost. Check both plans' limits before Phase 1 passes a few hundred readers.

### What this means

- **First month:** about $0.25 to $0.50 per reader (build plus four weekly emails).
- **After that:** about $0.15 to $0.30 per reader per month.
- 100 outside readers cost about $25 to $50 to start and about $15 to $30 a month. The bigger cost is Golden's review time in Phase 0.
- The unknown that matters is the reasoning tokens. Logging `res.usage` (Phase 1, step 7) settles it after the first few builds. Run it on the next `npm run ideas -- --only` before deciding Phase 1.

## Open decisions

1. **Phase 0 before Nov 9, or wait?** [Wait. Phase 0 only if a SIGDOC attendee asks to share it with a colleague.]
2. **Private by default?** [Yes. Make a public page an opt-in later.]
3. **ORCID iD as a second way in?** [Not in Phase 0. Add it if the paper search often fails to find people's papers.]
4. **Topics-only path in Phase 0, or only in Phase 1?** [Phase 1. Phase 0 tests demand for study ideas, and topics-only readers would blur that. In Phase 0, "No paper yet?" collects an email for later.]
5. **How many topics a topics-only reader can pick.** [1 to 5.]
6. **Review gate in Phase 1:** a hand check of every page, or automatic checks only? [Automatic checks, plus a hand check of the first 20.]
7. **Daily build cap:** [50 a day to start.]

## Not in scope

- A "paste your abstract" path, or interests typed as free text. Researchers with no papers get the topics-only path instead.
- Public `/a/<slug>` pages for readers outside SIGDOC.
- Payments. Per-reader cost is now known roughly, which is the input the pricing decision needed, but that decision still waits on retention.
