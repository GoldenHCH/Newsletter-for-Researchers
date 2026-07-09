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
