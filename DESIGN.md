---
# gstack: design-md-format=spec
name: Afterword
description: A ruled index card from a colleague's file box. White card stock, blue-black ink, one red rule, quiet and exact, pointing to what to read next.
colors:
  background: "#FAFBFC"
  surface: "#F1F3F6"
  text: "#1A1F27"
  text-muted: "#556070"
  primary: "#1C3A8E"
  primary-hover: "#142C6E"
  on-primary: "#FFFFFF"
  visited: "#5A3A86"
  border: "#6A7C96"
  ruling: "#C7D5EA"
  rule-red: "#C4343F"
  pill: "#E8EBEF"
  on-pill: "#3B4451"
  error: "#A12A33"
  background-dark: "#11161D"
  surface-dark: "#18202A"
  text-dark: "#E7EAEF"
  text-muted-dark: "#9BA6B5"
  primary-dark: "#93B2FF"
  primary-hover-dark: "#B0C6FF"
  on-primary-dark: "#0B1020"
  visited-dark: "#C3A6F0"
  border-dark: "#5E6E84"
  ruling-dark: "#26324A"
  rule-red-dark: "#E06670"
  pill-dark: "#1E2632"
  on-pill-dark: "#C6CDD7"
  error-dark: "#F2A0A6"
typography:
  display:
    fontFamily: Source Serif 4
    fontWeight: 600
    fontSize: 30px
    lineHeight: 36px
    letterSpacing: -0.005em
  display-desktop:
    fontFamily: Source Serif 4
    fontWeight: 600
    fontSize: 40px
    lineHeight: 46px
    letterSpacing: -0.005em
  title:
    fontFamily: Source Serif 4
    fontWeight: 600
    fontSize: 19px
    lineHeight: 25px
  heading:
    fontFamily: Source Serif 4
    fontWeight: 600
    fontSize: 21px
    lineHeight: 27px
  body:
    fontFamily: system-ui
    fontWeight: 400
    fontSize: 17px
    lineHeight: 26px
  body-strong:
    fontFamily: system-ui
    fontWeight: 600
    fontSize: 17px
    lineHeight: 26px
  meta:
    fontFamily: system-ui
    fontWeight: 400
    fontSize: 15px
    lineHeight: 22px
  label:
    fontFamily: system-ui
    fontWeight: 400
    fontSize: 14px
    lineHeight: 20px
    letterSpacing: 0em
rounded:
  sm: 3px
  frame: 12px
spacing:
  xs: 4px
  sm: 8px
  sm-plus: 12px
  md: 16px
  lg: 24px
  xl: 32px
  2xl: 48px
  baseline: 26px
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.sm}"
    height: 44px
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-primary-disabled:
    backgroundColor: "{colors.pill}"
    textColor: "{colors.text-muted}"
  input:
    backgroundColor: "{colors.background}"
    borderColor: "{colors.border}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    height: 48px
  input-error:
    borderColor: "{colors.error}"
  provenance-pill:
    backgroundColor: "{colors.pill}"
    textColor: "{colors.on-pill}"
    rounded: "{rounded.sm}"
  subscribe-block:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.sm}"
  link:
    textColor: "{colors.primary}"
  link-visited:
    textColor: "{colors.visited}"
  pick-separator:
    borderColor: "{colors.ruling}"
  idea-card:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.ruling}"
    rounded: "{rounded.sm}"
  page-top-rule:
    borderColor: "{colors.rule-red}"
---

# Afterword

## Overview

**Creative North Star:** The Index Card. Every Afterword surface reads as one well-kept, ruled card from a colleague's file box: white stock, blue-black ink, a single red rule across the top, pale blue lines between entries. Researchers already keep their reading notes on cards like this. The 3.5×2in handout is a literal one, so the card in their hand and the page on their phone are the same object.

**What people should remember (the user's words):** "It gives me directions that I have missed based on the work I've done in the past. It will actually guide my research going on." Every choice below serves that. Their own paper title is the largest type on the page (it's based on their work), and every pick ends in a marked "→ Try:" line (the direction).

**Product context:** Personal reading lists built from a researcher's own paper abstract: 5 recent papers, each with "Why" (at most 2 sentences) and "Try" (1 sentence). It launches at SIGDOC 2026 (Oct 23-24) to about 120 proceedings authors in technical communication, UX writing, document design and HCI. These readers notice typography and clumsy prose, and many distrust AI-generated text. It continues as a weekly email (Mondays 8am Central).

**Mode per surface:**
- Landing (/): Persuade. Find the paper that already figured out your current bottleneck: the connector (/connect) first, then study ideas from your own paper (/start). It lists no authors.
- Paper page, author page (/a/), weekly page: Read.
- /confirm, /feedback: Operate. One action each.
- Weekly email: Read.
- Print card: Persuade, in two seconds, by recognition rather than salesmanship.

**Reference sites:** none. Research was declined, and this system comes from design knowledge plus two independent outside proposals (Codex "research desk", Claude subagent "index card"), both on 2026-10-19.

**Key characteristics:**
- The first screen is the list. No explainer, no hero, no landing page: name, red rule, their title, pick 1.
- The machine is never the headline. No sparkles, gradients, "AI-powered" language or robot iconography. The human check ("Checked by Golden Huang") sits in a quiet gray pill.
- Hairline ruling between picks. Study ideas are the one exception: each sits on a flat card.
- One accent (ink) for everything you can act on. Red appears only as the top rule and in form errors.

## Colors

**Strategy:** Restrained. One ink accent plus cool neutrals. Color is reserved for meaning: ink means you can act on it, red at the top means this is the card, and red in a form means fix this.

**Light or dark:** Light is primary, because the main scene is a phone in a conference hallway under mixed indoor light, and a Monday-morning inbox at a desk. Dark ("card under a desk lamp") follows `prefers-color-scheme` and is a full equal theme, not an inversion: surfaces step lighter as they come forward (background → surface), the ink lightens to a periwinkle so links stay distinct from text, and the red rule warms so it doesn't vibrate on dark.

**Roles:**
- `primary` (ink) is the only interactive color: links, the primary button, the focus ring, the "→" before Try, and checkbox accent. Links are always underlined as well, so color is never the only signal.
- `visited` marks read picks, which matters for a weekly list people come back to.
- `text-muted` is for meta lines, eyebrows, helper text and footer copy. It meets 4.5:1 or better everywhere it's used, including on `surface`.
- `ruling` is decorative only (1.4:1). Never use it for text or as the only boundary of a control.
- `border` is for control boundaries (inputs, the secondary toggle) at 3:1 or better.
- `rule-red` is the 3px top rule, once per page and on the card and email. Never on text, never on labels.
- `error` is for form errors only (message text plus a 2px input border). Never on the provenance pill.
- `pill` / `on-pill` is the provenance label in every state ("Checked by Golden Huang", "Not yet checked", "Title only"). It's the same gray for all of them: no green, no amber.

**Measured contrast** (WCAG 2.x, against `background` unless noted; light / dark): text 16.0 / 15.1; muted 6.2 / 7.4; muted on surface 5.7 / 6.7; ink 9.9 / 8.7; visited 8.5 / 8.7; on-primary on primary 10.3 / 9.1; border 4.1 / 3.5 (on surface 3.8 / 3.2); pill text 8.2 / 9.5; error 7.0 / 9.0.

**Email and print** use the light tokens as fixed values. Email clients rewrite colors unpredictably, so don't ship a dark email theme. Print is black and the two rule colors on white stock.

## Typography

**Faces and sources:**
- **Source Serif 4, 600 (Semibold):** wordmark, paper title, pick titles, section headings, card name and headline. It comes from the world these readers read in, scholarly book and journal typography, set upright, never italic. It's the only web font. Self-host Google Fonts' **latin** woff2 for weight 600 unmodified (verified 2026-10-19: family "Source Serif 4", served from fonts.gstatic.com/s/sourceserif4/v15). Use `font-display: swap` and `<link rel="preload">`. Fallback: `Georgia, 'Times New Roman', serif`. License: SIL OFL 1.1, © 2014-2023 Adobe, with Reserved Font Name "Source". Don't re-subset or rename the file yourself (that's a modification under the RFN clause). Ship `OFL.txt` next to it.
- **System sans (`system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`):** body, Why/Try, meta, buttons, inputs, labels. The user chose this on 2026-10-19 so the page paints instantly on conference Wi-Fi. Tradeoff accepted: system sans is the generic-tool signal, so the serif titles and the card motif carry the identity.

**Scale** (375px; desktop changes noted):
- Paper title: 30/36 (26/32 at 320px; 40/46 at 900px and up). The largest type on every page, because recognition comes first.
- Author greeting "Hi, <first name>": 17/26 sans, muted, above the title. Not a heading style.
- Pick title: serif 19/25.
- Section heading (subscribe block, /confirm): serif 21/27.
- Body, Why, Try: 17/26. Labels "Why:" and "Try:" in sans 600.
- Meta (authors · venue · year), eyebrow, helper text: 15/22.
- Small labels (pill, "Not relevant"): 14/20. Nothing interactive goes below 14px, and inputs are 16px.

**Never:** all caps, letter-spaced labels, monospace, italic display, gradient or colored headline text, or a kicker or pill floating above the title. The required eyebrows ("Reading list for", "Week of Nov 2") are plain 15px muted text that names the context. They aren't decoration.

**Email:** titles in `Georgia, serif` bold, body in `Arial, Helvetica, sans-serif`. No web fonts in email.
**Print card:** Source Serif 4 600 for name and headline, Helvetica for supporting text.

## Layout

- **Phone (designed at 375px, checked at 320px):** one column with 16px side gutters. The first viewport holds the wordmark, the author greeting or eyebrow, the paper title, the meta line, the provenance line, "Get these weekly ↓", and the title of pick 1.
- **Desktop:** a 640px reading column, left-aligned inside a 1040px container, with 24px gutters. The open space on the right is intentional.
- **Margin hang (600px and up):** in each pick, "Why:" and "→ Try:" move into a 72px left margin, right-aligned, with the text in the main column. Below 600px they sit inline at the start of their line.
- **Rhythm:** picks sit on a 26px baseline (`spacing.baseline`) so the ruling lines read as a ruled card. Spacing steps: 4 / 8 / 12 / 16 / 24 / 32 / 48. Inside a pick: title to meta 4px, meta to Why 10px, Why to Try 10px, pick padding 20px top and 18px bottom. Sections are 32px apart.
- **Grid breaks:** the only one is the margin hang. Everything else is one column.

## Elevation & Depth

Flat. The page is the card, so nothing on it floats. No shadows on any product surface, no glows, no frosted glass. Depth is expressed only by tint (`surface` behind the subscribe block and inputs' context) and by the hairline ruling. (The 12px `frame` radius and soft shadow exist only to frame phone mockups in previews and documentation. Never use them in the product.)

## Shapes

- `rounded.sm` = 3px on everything that has a corner: buttons, inputs, the subscribe block, the provenance pill, the title-only banner. Cards on a file box have barely softened corners.
- No pill-shaped buttons, no fully rounded chips, no nested rounded containers.
- The print card is cut square. The 3px top rule runs edge to edge.

## Components

**Primary button** (ink): 44px minimum height (48px full-width on phone forms), 0 20px padding, sans 600 16px.
- Hover: `primary-hover`.
- Active: moves down 1px.
- Focus-visible: 2px `primary` outline, 2px offset.
- Disabled: `pill` fill with `text-muted` text, no opacity tricks.
- Busy: label changes to "Sending…" and the button is disabled.
- There is one primary button per surface.

**Links:** `primary`, underlined (1px, 3px offset); a 2px underline on hover; `visited` color after visiting. Pick-title links are `text` color with a `ruling`-colored underline that turns ink on hover, so five titles don't shout.

**Text input:** visible `<label>` above it (sans 600 15px), 48px tall, 16px text, 1px `border`, `background` fill on `surface`.
- Error: 2px `error` border, `aria-invalid="true"`, and the message below in `error` linked by `aria-describedby`.
- Focus: the ink outline.

**Checkbox ("I'm an author of this paper"):** a 20px box with `accent-color: primary`, the label at 15px, and helper text at 14px muted. The whole row is a 44px target.

**Provenance line:** "Picks from your abstract" (or "Picks from your title") in muted 15px, then the gray pill, then a native `<details>` "Details" link-styled summary with a 44px target. It has three plain lines inside.

**Pick (from the plan's Issue 10):**
- Serif title link, then the meta line, then **Why:** text, then **→ Try:** text, then "Not relevant".
- The "→" is ink, and "Try:" carries the same weight as "Why:".
- Separated by 1px `ruling` lines. There's a ruling line after the last pick.
- "Not relevant" → "Thanks, noted · Undo": the pick dims to 55% opacity over 150ms. Undo restores it.

**Idea card** (the three study ideas on an author page):
- One flat card per idea: `surface` fill, 1px `ruling` border, `rounded.sm`, no shadow, 16px padding, 12px between cards. One column at every width. Nothing is folded.
- In order: the title, the idea as one verb-first sentence of at most 20 words, in the pick-title serif (19/25); then **You wrote:** "the author's exact quote" in muted 15/22 with a 2px `ruling` bar on its left, adding `, in “<title>”` when the quote comes from a different paper than the one the idea builds on; then **Why:** one sentence of at most 22 words in body text, naming the recommended paper by its first author's surname; then the source line in muted 15/22: "With <paper title link> · Lestari et al., 2026".
- Above the cards, one muted basis clause: “From your N most recent papers.”, “From your SIGDOC paper.”, “From your paper, ‘<title>’.” or “From your paper’s title.”
- Reading-list picks keep the ruled list.

**Title-only banner:** `surface` tint, 3px radius, 15px text, and a "Reply with it" mailto link. Neutral color, never error red.

**Subscribe block:** `surface` tint, 3px radius, 20px/16px padding, serif heading "Get next week's", one line of muted copy that sells the outcome ("Five new papers matched to your work, every Monday at 8am Central"; never "free"), then the email field, checkbox and button. Success replaces it in place, inside an `aria-live` region.

**Top rule:** a 3px `rule-red` border on the page's top edge. It appears exactly once per page, and once on the email and the card.

**Weekly email:**
- Table-based, 600px max, no images.
- 3px red top border on the first cell; picks separated by 1px `#C7D5EA`.
- Georgia titles, Arial body, underlined ink links.
- The footer holds the reason ("You asked for…"), Unsubscribe, Read on the web, and the postal address.

**Print card (3.5×2in, 0.125in bleed):**
- 3px red top rule.
- Name in serif 600 about 18pt, then "What to read after your paper." in serif 600 about 15pt over one pale-blue ruling line.
- The short title in Helvetica 8pt muted on one line, with an ellipsis.
- At the bottom: "Afterword" and the URL.
- On the right, a black-on-white QR of at least 1.1in with a 4-module quiet zone.

## Do's and Don'ts

- Do keep the researcher's own paper title as the largest type on any page where it appears.
- Do put the full list in the first screen: pick 1's title must be above the fold at 375px for a paper title of three lines or fewer.
- Do mark every pick's Try line with the ink "→", and give Try the same weight as Why.
- Do underline every link, and keep ink as the only interactive color.
- Do check every new color pair against 4.5:1 (text) and 3:1 (UI) in both themes before shipping.
- Don't add cards (except the idea card), shadows, badges, similarity scores, icons-in-circles, or a landing hero above the list.
- Don't use red anywhere except the top rule and form errors, and never on the provenance pill.
- Don't introduce a second web font, a mono face, all-caps labels, or italic display type.
- Don't use AI signifiers (sparkles, gradients, "AI-powered", robot or magic-wand icons). The human check is the trust signal.
- Don't write "free", "effortless" or "supercharge" in any product or card copy. Name the outcome.

## Motion

- **Approach:** minimal-functional.
- **Easing:** enter (ease-out), exit (ease-in), move (ease-in-out).
- **Duration:** micro (50-100ms), short (150-250ms), medium (250-400ms), long (400-700ms).
- **The one authored moment:** the "Not relevant" dim (150ms opacity to 55%), and its Undo. That's the system's only motion. It's removed under `prefers-reduced-motion`. No entrance animations, no scroll effects, no skeleton shimmer.

## Decisions Log
| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-10-19 | Initial design system created: The Index Card | Created by /design-consultation from the SIGDOC plan (docs/designs/sigdoc-claimable-briefings.md) and design knowledge; research declined. Base direction from the independent Claude subagent proposal; Codex's research-desk proposal contributed "paper title is the largest type" and "Try gets equal weight to Why"; its cream ground was declined as the stock cream-and-serif look. |
| 2026-10-19 | Source Serif 4 600 titles + system sans body | User decision in plan-design-review (Issue 11, D14 = 11A) for first-paint speed on conference Wi-Fi; font verified on Google Fonts (OFL 1.1, RFN "Source"). |
| 2026-10-19 | Memorable thing: "directions I missed, based on my past work" | User's own words in /design-consultation; drives the "→ Try:" direction mark and paper-title-first hierarchy. |
| 2026-10-19 | Three risks kept: index-card rules, "→ Try" margin hang at 600px+, no explainer above the list | Approved after the HTML preview (D4 = A, D5 = A). |
| 2026-11-04 | The web app moves to /; the landing page moves to /about | Golden: the Afterword app lives at the apex, so the landing page (src/indexPage.js, public/about.html) is /about and is the only indexable page. Unknown /a, /o, /e and /c links redirect there. |
| 2026-10-29 | Landing positioning: the paper that already got past your bottleneck | Golden asked for it. The connector leads; /start becomes a secondary section. The example cards show a bottleneck and what a recent paper did about it, with no "Checked by" pill, because connector results aren't read by hand. |
| 2026-10-28 | Landing page at / replaces the author index | Golden: make the landing page look sick, with no SIGDOC people on it. A hero with a display headline (76px desktop), an example index card with ruled lines, three numbered steps, the connector, and three trust points. Same tokens and faces; its CSS lives in src/indexPage.js. The "no hero" rule still holds for author, paper and weekly pages. |
| 2026-10-22 | Study ideas as one-line cards | Golden: the five-label ideas read as a wall of text. One-line idea as the title, the author's own quote, one Why line, and a source line, on a flat tinted card. |
