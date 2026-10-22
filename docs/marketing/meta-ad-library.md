# Meta Ad Library research playbook

How to find out what research-tool competitors are saying in paid social, and
turn it into positioning and ad tests for Afterword.

## Access: what works

| Route | Covers | Verdict |
|---|---|---|
| Web UI, facebook.com/ads/library | Every active ad worldwide, plus inactive ads in some cases. No login needed. | **Use this.** |
| Ad Library API (`ads_archive`) | Political/issue ads everywhere; commercial ads only if they were shown in the EU/UK (DSA). Needs Meta identity verification and an app token. | Use only to pull EU-delivered competitor ads in bulk. |
| Headless scraping | Not allowed by Meta's terms. | Don't. |

The extractor in `scripts/ad-library-extract.js` only reads the page you have
open in your own browser and copies it to your clipboard. It does not crawl.

## The URL to use

```
https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=ALL&search_type=keyword_exact_phrase&media_type=all&q=%22<PHRASE>%22
```

- `search_type=keyword_exact_phrase` + quoted `q` is the important part. An
  unordered keyword search for `research papers` returned about 22k results, mostly supplement ads.
- `active_status=all` includes ads that have stopped. Ads that ran for months
  are the ones that worked, so you want those too.
- Switch `country=ALL` → `US` or `GB` when you care about one market.

## Workflow (about 45 minutes a month)

1. **Discover advertisers.** Run the phrase searches below. Scroll, then paste
   the extractor into the console. The console table ranks advertisers by
   ad variants.
2. **Drill into each real competitor.** Search the brand name as an exact phrase
   (`"scite"`, `"jenni ai"`, `"thesisai"`), with `active_status=all`. Scroll
   3–4 times, then run the extractor. Ignore other advertisers with the same name.
   Don't rely on the advertiser page view (`view_all_page_id`). For AlphaSignal it
   showed nothing because they had no live ads. If a brand name is a common word,
   add a qualifier: `"jenni"` returned 50,000 results, `"jenni ai"` returned 770.
3. **Log it.** Paste the TSV into the research log sheet with these columns:
   captured, query, id, advertiser, dates, variants, domain, body, url.
4. **Read for signals, not copy.**
   - *Longevity:* an ad that has run 60+ days is probably working.
   - *Variants:* "N ads use this creative" is a rough measure of how much they back it.
   - *Hook / promise / proof / CTA:* tag each ad.
   - *Landing page:* open it and note the offer and the signup friction.
5. **Write down the gap.** List the promise nobody makes and the audience nobody
   targets. Draft 2–3 Afterword angles to test from that list.

Keep observations apart from inference. The library shows no spend, reach
(except EU ads) or performance. Longevity and variant count are proxies.

## Discovery phrases

`"arxiv"` · `"scientific papers"` · `"research papers"` · `"new papers"` ·
`"literature review"` · `"keep up with research"` · `"for researchers"` ·
`"your field"` · `"paper digest"` · `"daily briefing"` · `"PhD"`

## First pass (captured 2026-10-21, country=ALL)

| Advertiser | Found via | Variants seen | Angle observed |
|---|---|---|---|
| AlphaSignal | "arxiv" | 37 | Daily briefing that scans arXiv/HF/GitHub/X, "top 1%" for AI engineers. **Closest competitor.** |
| Thesis AI | "scientific papers" | 12+ | Generates thesis drafts with citations; runs in EN/AR/ZH. |
| Jenni AI | "arxiv" | 7 | AI writing aid for academics; "assist, not replace"; 5M users. |
| scite.ai | "scientific papers" | 6 | "Can you trust your AI answers?" Trust and citations angle. |
| Zendy | "scientific papers" | 1 | AI research library, 40M papers. |
| Chatly / Omni Agent | "arxiv" | 4 | Creator-style "how I keep up with AI" UGC. |

## Competitor drill-down (captured 2026-10-21, country=ALL)

Method: exact-phrase search for the brand name with `active_status=all`. I
scrolled until about 50–130 cards had loaded, kept only cards from the real
advertiser, and ranked them by days run. Ads that are still live are counted up
to today. These are samples of the most relevant cards, not each advertiser's
full history. Days run and version counts stand in for performance; they are
not performance data.

| Advertiser | Ads sampled | Live now | Longest run |
|---|---|---|---|
| Jenni AI | 110 | 43 | 425 days |
| scite.ai | 76 | 17 | 203 days, still live |
| AlphaSignal | 134 | 0 | 82 days |
| Thesis AI | 82 | 3 | 124 days |
| Zendy (research library) | 1 | 0 | 357 days |

AlphaSignal's page view (`view_all_page_id=61563559793555`) shows no live ads
today. The ads above are their stopped ones.

### Longest-running ads

Paraphrased. Open the link to see the original.

| Advertiser | Library ID | Ran | Hook → promise → proof | CTA |
|---|---|---|---|---|
| Jenni AI | [1212279970461233](https://www.facebook.com/ads/library/?id=1212279970461233) | Mar 2025, 425 d | Discount code → autocomplete, chat with papers, auto-cite → "4M+ members" | Discount |
| Jenni AI | [1852756705476028](https://www.facebook.com/ads/library/?id=1852756705476028) | Apr 2025, 342 d | "Writing without AI wastes time" → saves hours → "5M users" | Sign up |
| Jenni AI | [2434641813613225](https://www.facebook.com/ads/library/?id=2434641813613225) | Jul 31 2026, live, 12 versions | Aimed at researchers publishing → 250M papers, cited answers, reviewer-style feedback → "5M researchers" | Try it |
| scite.ai | [2361268757704725](https://www.facebook.com/ads/library/?id=2361268757704725) | Apr 2026, live, 203 d | "ChatGPT is better grounded in research" → plugs into your AI tools → citations that show if the science holds up | 7-day trial |
| scite.ai | [1104224538330570](https://www.facebook.com/ads/library/?id=1104224538330570) | Aug 2025, 173 d | "Tired of endless reference searches?" → summaries with references → "1M+ students" | Trial |
| scite.ai | [1432426094513184](https://www.facebook.com/ads/library/?id=1432426094513184) | Feb 2026, 158 d | "Most AI asks you to trust it" → every claim traced to papers, supported vs contradicted | — |
| Zendy | [587100537064325](https://www.facebook.com/ads/library/?id=587100537064325) | Dec 2024, 357 d | "Research made simple" → 40M papers, related-topic suggestions | — |
| Thesis AI | [1114401403960604](https://www.facebook.com/ads/library/?id=1114401403960604) | Aug 2025, 124 d, 10 versions | "Struggling with your thesis?" → 50-page draft from one prompt with real citations | — |
| AlphaSignal | [2364656154059967](https://www.facebook.com/ads/library/?id=2364656154059967) | Jun 2026, 82 d | Scans arXiv/HF/GitHub/X → "top 1%" in one daily briefing, 500+ sources filtered | Learn more |
| AlphaSignal | [2037787146995093](https://www.facebook.com/ads/library/?id=2037787146995093) | Nov 2025, 62 d | "Cut through AI noise" → top 1% of updates for your work → "250K+ engineers" | Learn more |
| AlphaSignal | [956436086825868](https://www.facebook.com/ads/library/?id=956436086825868) | Apr 2026, 16 d, 10 versions | Listicle: "5 reasons 280K+ engineers read it" → 500 papers down to 5 → engineers at Google/Meta/DeepMind | — |

### Patterns

- **Social proof by headcount carries almost every ad.** Examples: "5M users", "1M+ students", "250K → 290K devs". AlphaSignal updates the number in every new version. Afterword can't compete on headcount yet.
- **Writing tools win on longevity.** Jenni's evergreen "save hours writing" ads ran for 11–14 months. Its July 2026 push targets *researchers who publish*, not just students, which moves it toward our audience.
- **Trust is a proven angle.** scite's "answers you can check" ads keep running (203 days and still live). Readers who distrust AI respond to sources they can verify.
- **Curation is framed as volume reduction.** AlphaSignal says "top 1%", "500 down to 5" and "no noise". The filter is the whole AI field, the same for everyone. Even its "for your work" line means "for AI engineers".
- **Nearly every CTA leads with "Free" or a trial.** Our copy rule bars that, so our CTA has to sell the outcome instead.
- **Nobody tailors ads to a specific paper or person.** No competitor ad says the picks are chosen for *your* manuscript, or that your page already exists.

## Afterword angles to test

Each angle tests one variable. Keep the creative fixed: a screenshot of one real
briefing entry (paper title, "why it matters to yours", "one thing to try").
The CTA matches the site's first screen, **Find your paper**. Measure briefing
subscribes and clicks into the second briefing, as in the design doc. Clicks
alone don't count.

1. **"Read against your paper" (personal fit, vs AlphaSignal's top-1%).**
   - Hook: *Not the top 1% of your field. The ten papers that bear on the one you're writing.*
   - Body: each pick comes with a line on why it matters to *your* paper and one thing to try in it.
   - Gap it fills: every curator filters by topic, the same for everyone. None reads your manuscript.

2. **"Your page is already made" (zero effort, the claimable briefing).**
   - Hook: *We read your last paper and built your reading list. Find your name.*
   - Body: no topic picker and no setup. Search your name, open your page, and get next week's list.
   - Gap it fills: every competitor asks for signup, a trial or a prompt first. Afterword shows the value first. Best for conference audiences (SIGDOC) and anyone with a publication record.

3. **"Reading, not writing" (trust, vs Jenni and Thesis AI).**
   - Hook: *The AI tools want to write your paper. This one tells you what to read.*
   - Body: every pick links to the paper itself and says why it was chosen, so you can check it and decide.
   - Gap it fills: borrows scite's proven trust angle and sets it against the most-funded category, AI writing. It speaks to researchers in fields that are wary of generated text.

Not recommended yet: headcount proof ("join N researchers") until the number is
real and worth showing; AI-news positioning, which AlphaSignal owns; and any
"Free" or trial framing (copy rule).
