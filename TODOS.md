# TODOS

## Aha-Surfacing Research Copilot

### Follow-up check on success bar

**What:** Add a delayed follow-up touchpoint (e.g., check back with the recruited user ~1 week after the `/lit-scan` session) asking whether a surfaced idea survived contact with their advisor or materially changed the project — not just whether it produced an in-session "I didn't know that" reaction.

**Why:** The current Success Criteria measures an in-session reaction, which people produce often and cheaply. A delayed, asynchronous signal (did it survive scrutiny / change behavior) is harder to game and better predicts real value.

**Context:** Raised by the outside-voice (Codex) pass during `/plan-eng-review` on 2026-07-08. Doesn't block v0's immediate in-session measurement (design doc Success Criteria, "at least one card that changes what they do next" already partially covers this) — this tightens it with a real follow-up rather than relying on the user's in-the-room self-report.

**Effort:** S
**Priority:** P2
**Depends on:** v0 shipping and the first `/lit-scan` session happening

---

### Multi-source discovery beyond arXiv + Semantic Scholar

**What:** Extend the discovery lane to other sources (PubMed, OpenAlex, SSRN, patents, etc.) depending on the recruited user's field.

**Why:** The product promises a "canonical paper" for a known problem, but arXiv + Semantic Scholar skew CS/physics/bio-adjacent. If the recruited undergrad's field isn't well covered by those two sources, v0 can't deliver its own core promise for them.

**Context:** Raised by the outside-voice (Codex) pass during `/plan-eng-review` on 2026-07-08. Only matters once you know the recruited user's field — if they're CS/ML-adjacent, arXiv+S2 is probably fine as v0 ships. Each new source is a new client + auth + rate-limit story (see how `semanticScholar.js` gets built, as the template for the next one).

**Effort:** M per new source
**Priority:** P3
**Depends on:** Knowing the recruited user's field (step 1 of Next Steps)

---

### Identity resolution across sources

**What:** Handle author-name collisions, duplicate preprints (same paper on arXiv + a journal + Semantic Scholar), and DOI/arXiv-id/S2-id matching across sources.

**Why:** Once arXiv and Semantic Scholar are both live (Issue 5/8 of the eng review), overlapping papers under different ids will undercount as duplicates under naive id-based matching, and "3-5 key authors" extraction can silently merge two different people who share a name.

**Context:** Raised by the outside-voice (Codex) pass during `/plan-eng-review` on 2026-07-08. This is a known-hard problem in bibliographic data generally — don't over-invest before it's shown to actually matter. Most visible once both sources are live post-spike; watch for it when dogfooding the discovery lane on your own vault.

**Effort:** M
**Priority:** P3
**Depends on:** Both fetchByQuery (arXiv) and semanticScholar.js being built (Issue 5/8)

---

### Large-vault indexing / selection strategy

**What:** A selection or indexing strategy for vaults too large to fit in Claude's context window during the extraction step (step 2 of the pipeline).

**Why:** The design assumes Claude can just read "the target vault's project notes," but a multi-year research vault could exceed context limits on a naive full read. (The opposite problem — a too-thin vault — is already tracked as an Open Question in the design doc.)

**Context:** Raised by the outside-voice (Codex) pass during `/plan-eng-review` on 2026-07-08. The keystone spike (against your own vault, Next Steps step 2) is the natural moment to learn whether this is a real constraint or a non-issue for the reachable-first-user profile (early-project undergrad, likely a smaller vault).

**Effort:** M
**Priority:** P3
**Depends on:** Keystone spike (Next Steps step 2)

---

### Query quality follow-up (batched/OR-combined queries)

**What:** Revisit query construction quality once real usage exists — check whether the OR-combined batched queries (added in Issue 8 of the eng review to cut `/lit-scan` latency) pull in loosely-related garbage results.

**Why:** Batching keywords into fewer, broader API calls trades latency for a real quality risk: over-broadening can degrade discovery-lane precision, which undermines trust in the cards exactly when trust is most fragile (the first user session).

**Context:** Raised by the outside-voice (Codex) pass during `/plan-eng-review` on 2026-07-08, directly following from Issue 8's batching decision. Nothing to build yet — needs real query examples from the recruited user's actual extracted keywords to tune against.

**Effort:** S (investigation) / M (fix, if needed)
**Priority:** P3
**Depends on:** First `/lit-scan` session producing real query/result examples

---

## Infrastructure

### render.js unescaped href in renderInline()

**What:** `renderInline()` in `src/render.js` (lines 14-25) escapes text first, then re-inserts markdown links with an unescaped `href` — a paper title/link containing an adversarial string could break out of the HTML attribute.

**Why:** Pre-existing gap in code the aha-surfacing design doc explicitly plans to reuse rendering patterns from. Severity is low (single-player local HTML file opened in your own browser via `open`, not a hosted multi-user app — no session/cookie to steal), but it's a real, permanent, cheap fix.

**Context:** Spotted while reading the existing pipeline during `/plan-eng-review` on 2026-07-08 — unrelated to the aha-surfacing plan itself, flagged in passing rather than fixed inline to avoid scope creep on that review.

**Effort:** S
**Priority:** P4
**Depends on:** None

---

## SIGDOC Claimable Briefings (Afterword)

### /confirm recovery for expired or reused links

> **Superseded 2026-10-19:** email-code sign-up replaced the /confirm link (see "Reader accounts at launch" in the plan doc), and a code field has its own Resend. Keep this item only if cut 4 (hosted form) ships.

**What:** Add expired/invalid-token recovery to `/confirm`: an in-place "send a new link" email field, plus a distinct "already confirmed" state. This replaces the single generic error.

**Why:** People often open conference email days later. With the 3-state page, an old or reused link dead-ends at "Something went wrong", and a subscriber who wanted in may never get counted.

**Context:** A deliberate shortcut from `/plan-design-review` on 2026-10-19 (D9 = 6B, decision `dec-2b362647`). The code is marked `gstack-shortcut(dec-2b362647)`. Upgrade trigger: any confirm error in the Supabase log during SIGDOC week (Oct 23-24), or before the first weekly send on Mon Nov 2. Full state spec: Issue 6 in `docs/designs/sigdoc-claimable-briefings.md`.

**Effort:** S (human ~1h / CC ~15min)
**Priority:** P2
**Depends on:** `/api/confirm` and the subscribers table

### Redirect domains for afterword.fyi

**What:** Register afterword.pub (and check whether afterword.com is available), then 301-redirect both to afterword.fyi on Vercel.

**Why:** .fyi is unusual. People who remember "Afterword" after SIGDOC may type a more familiar ending and land on someone else's site.

**Context:** From `/plan-design-review` on 2026-10-19 (D17 = 14A). Registry check that day: afterword.fyi and afterword.pub available, afterword.so taken, afterword.com not checked. The cards and emails print the full .fyi URL, so this only matters for word of mouth. Buying a domain is the user's step.

**Effort:** S (human ~15min / CC ~5min)
**Priority:** P3
**Depends on:** Owning afterword.fyi

### Move Afterword to Vercel Pro before any revenue

**Status (2026-12-09):** Done. The project is on Vercel Pro, which also lifts the 12-function cap: `api/billing.js` is the 13th function. Comments elsewhere that say all 12 Hobby functions are taken are out of date. Left: nothing.

**What:** Switch the Afterword Vercel project from Hobby to Pro before launching any paid tier, tip or donation link, or ads.

**Why:** Vercel's fair use guidelines (vercel.com/docs/limits/fair-use-guidelines) restrict Hobby to non-commercial personal use. Any deployment used for financial gain, including taking payment from visitors, requires Pro or Enterprise.

**Context:** Appendix finding in `/plan-eng-review` (re-review) on 2026-10-19. Free SIGDOC pages on Hobby are fine. The trigger is the first revenue feature, which the plan holds until after the Mon Nov 9 retention read. The switch takes about 5 minutes and costs about $20/month.

**Effort:** S
**Priority:** P2
**Depends on:** A decision to charge (after the Nov 9 retention read)

### Reader payments

**Status (2026-12-09):** Built, not live. Stripe Checkout subscriptions for Afterword Plus ($12 a month, $36 every 3 months, $100 a year) from the `/account` plan card, Manage billing through Stripe's portal, a webhook that writes the subscription for `src/plan.js`, the Claude Pro perk (recorded, emailed to `BILLING_NOTIFY_EMAIL`, `npm run perk`), Stripe on `/privacy`, and PostHog events. Left: the owner steps in `docs/build/billing.md` (sandbox key, `npm run stripe:setup`, webhook endpoint, customer portal, Vercel env vars, migrations 013 and 014, `PAYWALL_START`, a sandbox test, then live). There is no terms page; the renewal and cancel facts are on the plan card and `/privacy`.

**What:** Take payment through Stripe on top of the reader accounts that launch at SIGDOC.

**Why:** Golden wants a way to collect money from readers. An account gives a paying reader one place to manage billing and preferences, which email links alone can't do.

**Context:** This was "Reader accounts and payments." On 2026-10-19 accounts moved into the SIGDOC launch: email-code sign-up on Neon Auth replaces double opt-in (see "Reader accounts at launch" in the plan doc, which supersedes decision 58a8f260). Payments stay after the Mon Nov 9 retention read. If cut 4 (hosted form) shipped instead, first build accounts and link them to the form emails, so SIGDOC sign-ups keep their history. Before charging anyone, move to Vercel Pro (see above), and add Stripe as a processor on /privacy.

**Effort:** M (human ~1 day / CC ~1h)
**Priority:** P2
**Depends on:** The Nov 9 retention read, Vercel Pro, and a Stripe account in Golden's name

### Account self-service

**What:** A "Delete my account" control and a settings page (unfollow papers, edit "What are you working on now?") for signed-in readers.

**Why:** At launch, account deletion goes by email to the builder, and the logged-in view only lists followed papers. That works for about 100 readers during SIGDOC week but doesn't scale, and self-serve deletion is what a privacy page should be able to point to.

**Context:** Deferred from the 2026-10-19 accounts decision to keep SIGDOC week small. Upgrade trigger: the first deletion request, or before the Nov 2 send if time allows.

**Effort:** S (human ~3h / CC ~30min)
**Priority:** P2
**Depends on:** Reader accounts live

## Author pages and idea-first (2026-10-21)

### Log clicks on picks and ideas

**What:** Log each click from an author page to a recommended paper (slug, position, idea or pick id, time) through a redirect route like `/c/`. Store no IP or user agent.

**Why:** Card scans are logged, but nothing shows whether the "Why read it" reasons or the ideas make anyone open a paper. That is the core signal for the idea-first bet.

**Context:** Measurement gap named in the design doc section "Author pages only, then idea-first pages from publication history". Built 2026-10-21: links go through `/o/<slug>/<kind>/<n>` (`api/open.js`, rewrite in `vercel.json`), the `clicks` table is live on the Neon `production` branch (`db/migrations/003_clicks.sql`), and the privacy page has a "Click tracking" line. Not deployed yet, so tick this off once it ships and one real open shows up in `clicks`. Counts are opens, not people; `robots.txt` (written by `npm run build`) has `Disallow: /o/`, so crawlers that honor it don't inflate them.

**Effort:** S
**Priority:** P1 (built, awaiting deploy)
**Depends on:** The idea or pick pages being live

### "Already doing this / Not useful" on each idea

**What:** Two small buttons under each idea that record which ideas missed, for example because the author has already done it or it doesn't fit.

**Why:** Ideas come from abstracts only, so some will be naive or already done. The misses tell us how good the ideas are and what to filter out.

**Context:** Raised in the 2026-10-21 wedge discussion. Reuses the feedback receipt design (eng re-review R8) if built.

**Effort:** S
**Priority:** P2
**Depends on:** Idea-first pages

### "Also at SIGDOC" people matching

**What:** One plain line on each author page naming SIGDOC authors whose papers connect to theirs, with a reason, using only the 48 abstracts already held.

**Why:** It's the version of the wedge that only works at the event: conference apps list attendees but don't match on research content.

**Context:** Option recorded in the 2026-10-21 wedge discussion, not decided. Too late for Oct 23 unless it fits as a single line.

**Effort:** S to M
**Priority:** P3
**Depends on:** A decision to test it

### Use ACM CCS concepts as tags

**What:** Check whether ACM exposes the Computing Classification System concepts of SIGDOC papers in a machine-readable form, within its terms of use. If it does, add them to author profiles next to OpenAlex topics.

**Why:** CCS concepts are chosen by the authors themselves, so they may mark a niche better than OpenAlex's machine-assigned topics.

**Context:** Raised 2026-10-21. Not checked yet. Don't scrape ACM pages without checking the terms.

**Effort:** S (check) / M (use)
**Priority:** P3
**Depends on:** None

### Full text for better ideas

**What:** Use open-access full text (OpenAlex lists OA locations) in place of abstracts when generating ideas and building "already done" lists.

**Why:** Abstracts leave out methods and limitations, which is where most next-study ideas come from.

**Context:** Deferred 2026-10-21 for cost and licensing care. Keep the quote checks: each quote must appear in the text it cites. Raised to P2 the same day: Golden asked for more emphasis on limitations and future work, and the pipeline already reads them (`scripts/fulltext.js`, `fulltext.json`, the `open` items in `src/ideas.js`). What is missing is the text: none of the 48 SIGDOC papers has a PDF saved (ACM blocks scripts; save them by hand from `papers/pdf-list.md`), and only 35 earlier open-access PDFs are on disk. Then re-run `npm run fulltext` and `npm run ideas`, and make `renderIdeas` lead with the author's own words. See "Model and limitations emphasis" in the plan doc.

**Effort:** S (save PDFs, re-run) / S (page lead-in)
**Priority:** P2
**Depends on:** The SIGDOC PDFs being saved (online from Oct 23)

### Posts on X and Bluesky as a source

**What:** Surface author "new paper" threads and discussions of a recommended paper.

**Why:** Researchers find papers through people they follow. A post can add context that an abstract lacks.

**Context:** Deferred 2026-10-21: the X API is paid and rate-limited, posts are noisy, and they're a weaker reason to read than the paper itself.

**Effort:** M
**Priority:** P4
**Depends on:** Evidence that readers want it

### Keep the privacy page's claims true

**What:** Re-check three claims in "How these lists are made" whenever the pipeline changes: "Papers to read next come from OpenAlex and arXiv" (drop "and arXiv" if `scripts/pool.js` stops searching it); "They never see... your answer to 'What are you working on now?'" (false once that answer feeds any prompt); and the sentence about limitations and future-work sections (tied to the licensing question on sending ACM-sourced sections to OpenAI).

**Why:** The page now says how the text is made, and skeptical readers will check. A claim that quietly goes false is worse than no claim.

**Context:** Added 2026-10-21 from the AlphaSignal teardown (`docs/designs/alphasignal-teardown.md`). AlphaSignal's About page says "no human in the editorial loop" while its team page lists a human editor; this is the failure to avoid. Decision record: plan doc, "Privacy page: how the lists are made".

**Effort:** S
**Priority:** P2
**Depends on:** Any change to `scripts/pool.js`, `scripts/ideas.js`, or any use of the "working on now" answer

### Show a provenance label on author pages

**What:** Render DESIGN.md's provenance pill ("Checked by Golden Huang", "Not yet checked", "Title only") on author pages, then add one sentence to "How these lists are made" saying what each label means.

**Why:** DESIGN.md names the human check as the trust signal, but the author page renders no pill today. The privacy page says nothing about human review, because there was no label to point to when it was written.

**Context:** The pill has a "Not yet checked" state, so it stays honest on pages not read by hand. The plan has the builder hand-review 3 pages.

**Effort:** S
**Priority:** P2
**Depends on:** A decision on which pages get a hand check

**Status:** Done 2026-10-22. Author pages show the label under the byline; `reviewed.json` holds a hash of each page read by hand, written by `npm run review -- <slug>`, and a rewrite resets the page to "Not yet checked". The privacy page explains the three labels. Still open: which pages to read and mark before the Nov 2 send.

### Reconcile DESIGN.md with the shipped author page

**What:** Decide, then either log in DESIGN.md's Decisions Log or fix the code: (1) `src/site.js:86` colors the non-interactive "Why read it." label in ink, and DESIGN.md allows ink only for things you can act on; (2) the pick anatomy shipped as "Why read it." and "For your next steps." with no margin hang and no "Not relevant", while DESIGN.md says "Why:", "→ Try:", a 72px margin hang and "Not relevant"; (3) the meta line shows authors and year, while DESIGN.md says authors, venue and year, and picks carry no venue field.

**Why:** DESIGN.md says to ask before departing from it, and the Oct 20-21 plan decisions departed without a log entry.

**Context:** Found while mapping AlphaSignal patterns against DESIGN.md on 2026-10-21. Items (1) and (2) match the plan's "this section wins" rule; they only need recording.

**Effort:** S
**Priority:** P3
**Depends on:** None

---

## Vet card

### Hype gap line on the vet card

**What:** Add a card field that sets what people claim a paper shows (posts, coverage) beside what its own results show.

**Why:** Golden's original insight: hype around a bold claim distorts what people and language models say about a paper (the weights-editing paper whose gain "might just be luck"). It is the most distinctive thing Afterword could say about a paper.

**Pros:** A launch-worthy story; shows the problem directly.

**Cons:** Needs web and social search per paper, sourcing rules and its own accuracy check. It is the one field the quote guard cannot verify against the paper.

**Context:** Deferred in /plan-ceo-review on 2026-12-03 (decision X6 in `docs/designs/vet-card.md`). Until built, hand-write the hype gap for one or two launch stories. Start from the card store and the quote guard added by the vet card build.

**Effort:** human L / CC M
**Priority:** P2
**Depends on:** The vet card passing its Dec 22 read
