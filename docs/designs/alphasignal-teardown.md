# Teardown: AlphaSignal, and how it differs from OpenAlex

Date: 2026-10-21
Status: Reference. Findings only; the one change that came out of it is recorded in the plan doc ([sigdoc-claimable-briefings.md](sigdoc-claimable-briefings.md), "Privacy page: how the lists are made").
Why it exists: Afterword is a personal reading-list product built on OpenAlex. AlphaSignal is the closest well-known product in the "what should I read" layer. This records what it does, what it is built on, and what transfers to Afterword and what does not.

## Method and limits

- **Seen, logged out:** home feed, newsletter signup page, pricing, About, Editorial, Editorial Team, Topics, Leaderboard, Archive. Desktop at 1440 wide; mobile for the home feed, pricing and the newsletter page (layout metrics only for the last).
- **Seen, subscriber:** a trial account in a real Chrome session (home feed, a PRO article, Settings, Notifications, the trial chip's destination). Account details are left out of this doc on purpose.
- **Not seen:** the newsletter email itself, the signup flow past the form (nothing was submitted), the subscriber view on mobile, the Add-feed dialog, the Typeform advertise page, terms and privacy pages, company and topic detail pages.
- **Animation timing is not evidence.** The built-in browser pane was hidden, which stalls animation frames, so dim or black first paints there are not counted as bugs.
- **Traction and revenue are unverified.** Subscriber counts are the site's own claims. The newsletter page shows a live counter near 346,400; the About page says "over 300,000".
- Screenshots were not stored in the repo.

## What AlphaSignal is now

Two surfaces on two hosts:

- **alphasignal.ai** is a "front page of AI" feed product: a ranked list of news, papers, repos and models with upvotes, filters and a PRO tier. Logged out it shows "Today in AI" (22 items); a subscriber sees "Last week in AI" (155 items) with a For You tab. There is no hero or pitch above the fold; the newsletter signup sits in the footer.
- **newsletter.alphasignal.ai** is a single-screen signup page: a cycling headline word (News, Papers, Repos, Models), a terminal-style email field, Google and GitHub options, a logo strip and a "This week" stats strip with a sample ranked list. The sample items name older models than the live feed shows, so they look like static demo data.

## Visual system (from computed styles)

- **Color:** background `#030303`, surfaces `#0e0e0e` / `#161616` / `#1d1d1d`, hairlines `#222` and `#383838`. Text in four tiers: `#ededed`, `#c5c5c5`, `#969696`, `#6a6a6a`. One accent, `#f74904`, used for the "Recommended" label, the perks box, charts and underlines. Dark only.
- **Type:** a Playfair-style serif for display (40px page titles, 60px article titles, tracking about -2px), Graphik / Funnel Sans for body at 15px on 21.75px lines, and CP Mono for 11-12px uppercase labels.
- **Shape and space:** 0px radius, 1px lines, a 4 / 8 / 12 / 16 / 24 / 32 / 48 / 72 scale, a 680px reading measure.
- **Color outside the UI:** the Editorial section's collage illustrations are the only real color on the site.
- **Contrast:** the dimmest text tier, `#6a6a6a`, is about 3.8:1 on the background (our calculation), below the 4.5:1 minimum for small text.

## Page findings

- **Newsletter page.** One screen, one action, proof under the button. Weaknesses: JOIN is the weakest element (8% white fill, 50% white text, no accent) and is 70 by 33px; the Google and GitHub buttons are 104 by 35px at 11px type; the email field has no label.
- **Home feed (logged out).** PRO cards show a thumbnail and a badge. Even upvote and bookmark read "Upgrade to Pro to...". The footer carries a dot-matrix wordmark.
- **Pricing.** Free $0, Pro $25/mo (yearly toggle shows "Save $120/yr"), Team per seat. The Pro card is raised and marked "Recommended", with an orange perks box ($500+ in partner credits) and a comparison table whose "Coverage" row uses a filled triangle (15%, 50%, 100%). Content windows: 6 months for Free and Pro, 24 months for Team. Inconsistency: the Pro card lists "Exclusive industry analysis" while the table says Editorial is full access on all three plans.
- **About.** An essay in a narrow column with a scroll-driven arXiv counter (279,571 papers), a bar chart and a four-step diagram (Information, Filter, Rank, Connect). It claims "no human in the editorial loop". The Editorial Team page lists a human editorial lead and says a proofreader reviews each story before it is published.
- **Trust pages.** Editorial Team has portraits, six numbered standards and a corrections policy. Topics is browsed as an ASCII-style tree. Leaderboard is a ranked table. Archive lists 924 dated issues with subject and a one-line preview.
- **Article page.** A 60px serif title, a deck, a hero image, a mono key-value meta table (Author, Read, Type, Topic, Subtopic), a collapsible Takeaways box, 15px body at a 680px measure, a left-rail contents ticker and a floating action rail.

## Subscriber side

- **Trial chip.** The header shows "TRIAL, 12 days left" with a ring. It opens the generic pricing page, where Free is marked "Current plan" and nothing mentions the trial or what ends with it.
- **Plan labels disagree.** Settings shows Plan: Pro, while the Subscription tab says "Current plan: Free, limited feed".
- **Retention mechanics.** A day streak and articles-read count; an invitation referral (three active invitees earns a year of Pro); a "Get Pro for $0 out of pocket" pitch with an expense email written for you; a Perks tab with partner logos.
- **Personalization.** Import from connected accounts, a "describe your stack" box (50-character minimum), followed topics, subtopics and companies, and content types.
- **Notifications.** All ten visible were the same template ("X is going viral"), so the page works as a second trending feed, not a personal one. The header badge shows 9+ and the page says 18 unread.
- **Flash of paywall.** While an article loads, a signed-in trial user briefly sees the paywall copy and a blurred headline before the full article resolves. The duration was not timed.

## Patterns mapped against DESIGN.md

DESIGN.md says: first screen is the list, no hero; one primary button per surface; no cards, badges or shadows; no monospace, all caps or second web font; red only for the top rule and form errors; no "free" in copy; minimal motion.

| Pattern | Verdict | Why | When |
|---|---|---|---|
| One-screen signup with a strong primary action and proof under it | Principle already met; the page form departs | No landing hero. The subscribe block is already the strongest element. | Nothing |
| Live counter and "This week" strip | Departs | Motion and an explainer above the list. Translation: a plain muted date in the basis line. | Optional |
| Locked preview (thumbnail plus PRO badge) | No home yet | No paid tier; "no badges"; "no visuals this sprint". Guardrail for later: gate depth, never follow or feedback actions. | After Nov 9 |
| Raised three-column pricing | Departs | Cards, and a red "Recommended" label. A ruled list with ink emphasis would fit. | After Nov 9, Vercel Pro first |
| Numbered trust page with a corrections policy | Fits, translated | Serif headings and plain numerals, not mono caps. Best fit for readers who distrust AI-written text. | Done 2026-10-21 (privacy page) |
| "Expense it" pitch and referral | Departs | "$0 out of pocket" and "free for a year" are free-framing under the copy rule, and there is no tier. | Park |
| Mono key-value meta table | Departs, translated | Monospace and all caps are banned. The `.meta` line is the translation. | Optional |

One more fit, not acted on: the Archive list (date, subject, one-line preview) suits hairline ruling for a past-weeks page, after Nov 2.

## AlphaSignal versus OpenAlex

They are different layers. OpenAlex answers "what exists"; AlphaSignal answers "what matters to me today". They overlap only on papers.

| | OpenAlex | AlphaSignal |
|---|---|---|
| What it is | An open index of scholarly works, authors, venues, institutions and topics. Run by the nonprofit OurResearch; successor to Microsoft Academic Graph; 200M+ works. | A ranked feed, newsletter, editorial section and paid tiers for AI engineers. |
| Unit | A record (work, author, institution) | A story with a rank and upvotes. Papers, repos, models and news share one feed. |
| Customer | Developers, libraries, bibliometricians and tools built on it. Afterword is one. | Individual AI practitioners, then advertisers and teams. |
| Judgment | Neutral. Indexes everything, takes no editorial position. | Ranking and editorial are the product. |
| Money | Open data, metered API: $1/day free usage per account, then prepaid usage or an annual subscription. | An ad-supported newsletter, Pro at $25/mo, Team per seat, partner credits. |

**AlphaSignal's wedge** is distribution plus a narrow, well-funded audience:

1. An owned audience. Every new surface launches into a list it already holds.
2. A buyer who ships. Engineers making decisions now, with budgets; the product pitches Pro as an expense and partners are AI-tool vendors.
3. Selection as the product. A 5-minute digest, and coverage across news, papers, repos and models, which OpenAlex cannot offer.
4. A claimed autonomous editorial system, which would mean near-zero marginal cost per story.
5. A clean ladder: ads, then Pro, then Team, with "coverage" as the upsell.

**Where it looks thin:** the "intelligence layer" and knowledge graph on the About page are a promise (the product shows a feed, a topic tree and a leaderboard); it has no proprietary data, so ranking and audience are the only moat; the human-involvement claims contradict each other; and the first touch is friction (gated upvote and bookmark, generic notifications).

## What it means for Afterword

- Afterword sits in AlphaSignal's layer (curation and judgment) and builds on OpenAlex's layer. The plan already says so: a list of related papers is a commodity.
- Do not compete on breadth, speed or volume. AlphaSignal had a list first and chose a large, funded category. Afterword's wedge is the opposite end: precision for one small community, picks built from the reader's own work, and quote-checked provenance.
- The owned channel is the SIGDOC QR card plus public proceedings pages that exist before anyone asks. The Nov 9 retention read tests whether that channel becomes a habit.
- OpenAlex is also the main supplier risk. The API is now metered and the scripts already hit 429s in bursts. `scripts/history.js` reads `OPENALEX_API_KEY`; set one before the Oct 23 batch.

## What changed because of this

Privacy page: the one-sentence "Where the reading lists come from" became "How these lists are made", and Processors gained an OpenAI line. Recorded with the choices made in the plan doc. Source: `renderPrivacyPage()` in `src/accountPages.js`.

## Open items

- Follow-ups are in [TODOS.md](../../TODOS.md) under "Author pages and idea-first (2026-10-21)": keep the privacy claims true, show a provenance label, and reconcile DESIGN.md with the shipped author page.
- The plan doc named the writing model as `gpt-5.5` while `config.json` said `recsModel: "gpt-6.1"`. Settled 2026-10-21: `config.json` and the plan doc name `gpt-6.1-sol` (the only 6.1 model on the account) for authors added from now on; the first 98 pages were written by `gpt-5.5`. The privacy copy names only "OpenAI", so it is correct either way.
- OpenAlex API-key and pricing details come from its pricing page and secondary sources. Check openalex.org/pricing before relying on the numbers.
