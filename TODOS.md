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

**What:** Switch the Afterword Vercel project from Hobby to Pro before launching any paid tier, tip or donation link, or ads.

**Why:** Vercel's fair use guidelines (vercel.com/docs/limits/fair-use-guidelines) restrict Hobby to non-commercial personal use. Any deployment used for financial gain, including taking payment from visitors, requires Pro or Enterprise.

**Context:** Appendix finding in `/plan-eng-review` (re-review) on 2026-10-19. Free SIGDOC pages on Hobby are fine. The trigger is the first revenue feature, which the plan holds until after the Mon Nov 9 retention read. The switch takes about 5 minutes and costs about $20/month.

**Effort:** S
**Priority:** P2
**Depends on:** A decision to charge (after the Nov 9 retention read)

### Reader payments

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
