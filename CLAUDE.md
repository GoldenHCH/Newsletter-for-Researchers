## Skill routing

When the user's request matches an available skill, invoke it via the Skill tool. When in doubt, invoke the skill.

Key routing rules:
- Product ideas/brainstorming → invoke /office-hours
- Strategy/scope → invoke /plan-ceo-review
- Architecture → invoke /plan-eng-review
- Design system/plan review → invoke /design-consultation or /plan-design-review
- Full review pipeline → invoke /autoplan
- Bugs/errors → invoke /investigate
- QA/testing site behavior → invoke /qa or /qa-only
- Code review/diff check → invoke /review
- Visual polish → invoke /design-review
- Ship/deploy/PR → invoke /ship or /land-and-deploy
- Save progress → invoke /context-save
- Resume context → invoke /context-restore
- Author a backlog-ready spec/issue → invoke /spec

## Product analytics
Every product change must be trackable in PostHog. When a change adds or
changes something a user can do (a page, a connector tool, an app action, an
email, a function the product calls), in the same change:
- send an event for it (root: `trackLater()` or `track()` in
  `src/analytics.js`), keyed by the reader's user id as the server holds it
  (the Firebase uid every Neon id resolves to, `src/identity.js`), with no
  email, IP, note text, queries or DOIs;
- add or update its row in `docs/analytics/events.md`, and remove it from
  "Not tracked yet" there;
- test that the event fires with the expected name and properties.
If a change can't be tracked yet (say, no PostHog client in that part), say so
in the PR and list it under "Not tracked yet".

## Design System
Read DESIGN.md before visual or UI work: it defines the fonts, colors, spacing, and
aesthetic direction. Ask the user before departing from it. When reviewing or QA-ing
UI, flag code that doesn't match DESIGN.md.

## One repo, three parts
This repo holds the MCP connector and afterword.fyi (root: `api/`, `src/`,
`scripts/`, npm + vitest), the Angular app (`app/`, yarn) and the Cloud
Functions (`functions/`, yarn). There is no sibling repo any more. See
@AGENTS.md for the layout, how to run and deploy each part, where notes and
identity live, and the rule files that apply inside `app/` and `functions/`.
- Root: `npm test` (vitest, `test/` only). Never yarn at the root.
- `app/` and `functions/`: `npx -y yarn@1.22.22 --cwd <dir> …`, never npm.
- Functions and Firestore rules deploy with `firebase deploy`; the site and
  the app deploy with Vercel. Neither is deployed from an agent session
  without the user's say-so.
