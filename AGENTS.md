# AGENTS.md - Claude Code Configuration

## Project Overview

**Afterword** is a research coworker that reads the literature, so you don't miss the paper your work needs. It turns what a researcher is working on and stuck on (captured by their AI assistant over the Afterword MCP connector) into a weekly briefing of papers (Paperclip) and X posts, in reading order, sent by email; the researcher saves what they like, and their AI searches that library back over MCP. Live at https://afterword.fyi.

Everything ships from this one repo. The Angular app and Cloud Functions came from `afterword_build_doc`, merged in with its history on 2026-11-10.

**Key files:**
- `docs/build/brief/brief.md` — challenge, judging rubric, required features, demo script.
- `docs/build/plans/00-general.md` — phases and which one is blocking.
- `docs/build/go-live.md` — from an empty Google account to the live demo.
- `docs/designs/firebase-identity.md` — the open proposal to make Firebase Auth the only identity.

---

## Layout

| Part | Where | Tooling | Deploys with |
|------|-------|---------|--------------|
| MCP connector (`api/mcp.js`: `record_work`, `find_papers`, `search_library`, …), its OAuth (`src/oauth.js`, `src/oauthServer.js`), the server-rendered pages and the weekly email | `api/`, `src/`, `scripts/`, `db/migrations/` | npm + vitest at the root | Vercel (afterword.fyi), `vercel.json` |
| Web app (Angular 21, Material) | `app/` | yarn 1.22.22 | Built into `public/` by the Vercel build (`scripts/build-app.js`) |
| Cloud Functions (TypeScript) | `functions/` | yarn 1.22.22, `node --test` | `firebase deploy --only functions,hosting` (see Hosting rewrites below) |
| Firestore rules and indexes | `firestore.rules`, `firestore.indexes.json`, `firebase.json`, `.firebaserc` | — | `firebase deploy --only firestore` |
| Firebase Hosting (the app again, plus the rewrites to the HTTP functions) | `firebase.json` `hosting` | — | `firebase deploy --only hosting` |

### Running each part

No global yarn, ng or firebase is needed.

```bash
npm install && npm test                                   # connector, pages, email (vitest, test/ only)
npx -y yarn@1.22.22 --cwd functions install
npx -y yarn@1.22.22 --cwd functions build                 # tsc → functions/dist
npx -y yarn@1.22.22 --cwd functions test                  # node --test on dist
npx -y yarn@1.22.22 --cwd app install
npx -y yarn@1.22.22 --cwd app start                       # http://localhost:4200, emulators
npx -y yarn@1.22.22 --cwd app build                       # app/dist/afterword/browser
npm run build                                             # what Vercel runs: app → public/, then the site pages
npx -y firebase-tools deploy --only firestore,functions,hosting --project afterword-fyi   # rules, functions and hosting rewrites
```

Root rules (npm, vitest, plain JS with comments, `DESIGN.md` for pages) are in `CLAUDE.md`. Inside `app/` and `functions/` the build doc's rules below apply.

### Data and identity

- **Notes** live only in Firestore `notes/`. The connector writes them with `source: "mcp"` (`src/firestoreNotes.js`); the app writes them with `source: "app"`. Neon's `work_items` table is retired (migration 010).
- **Neon Postgres** keeps what only the connector and the email use: OAuth clients/codes/tokens, `mcp_calls` rate limits, scans/clicks/email_clicks analytics, referrals, `meetings` (calls that raise a reader's limits), `send_log`, `page_requests`, and the newsletter fields on `accounts`.
- **Identity is still two systems**: Neon Auth signs in the server pages and the connector's OAuth; Firebase Auth signs in the app. `createUidFor` maps a Neon user to their Firebase uid by verified email. The plan to finish the move is `docs/designs/firebase-identity.md`.
- The connector calls the functions `searchPapers` / `searchLibrary` over HTTP with the `MCP_SHARED_KEY` secret. Both Vercel and Firebase must hold the same key.
- **Hosting rewrites:** the connector doesn't call the functions' own URLs. `AFTERWORD_API_ORIGIN` on Vercel is the Firebase Hosting origin (`https://afterword-fyi.web.app`), and the `hosting.rewrites` in `firebase.json` route `/searchPapers` and `/searchLibrary` (and the app's own calls) to the functions in `us-central1`. So deploy `hosting` together with `functions` whenever a function is added, renamed or moved region, or the rewrites change; a function deploy alone leaves the old rewrites live.

| To change… | Edit |
|------------|------|
| What the assistant's tools do or say | `api/mcp.js` |
| The papers `find_papers` returns, or what `search_library` finds | `functions/src/mcp/` (`searchPapers`, `searchLibrary`) |
| The key header, the request caps, or the note document's fields and values | `functions/src/mcp/connector.contract.json` — the one copy. The connector reads it through `src/contract.js`; the functions' TS constants must match it (`yarn --cwd functions test`, and `npm test` for the connector side) |
| A new app route | `app/src/app/app.routes.ts` and the `rewrites` in `vercel.json` |

- An app change goes live on afterword.fyi when Vercel redeploys (and on the web.app origin with `firebase deploy --only hosting`). Functions, rules and rewrites go live only with `firebase deploy`.

---

## Hackathon Mode

This started as a hackathon build. Read `docs/build/rules/hackathon.md` before working in `app/` or `functions/`.

---

## Rule Files

Rules use the format `[CATEGORY-##]` and live in `docs/build/rules/`. **Read only the files relevant to your task** — do not load all of them.

| File | Categories | Load when… |
|------|-----------|------------|
| `docs/build/rules/hackathon.md` | HACK | Any work in `app/` or `functions/` — scope, speed, testing stance, last mile |
| `docs/build/rules/ai.md` | AI | Any feature that calls a model, or deciding where AI belongs |
| `docs/build/rules/typescript.md` | CMT, TS, PKG, ERR, file organization, shared types | Any TypeScript work |
| `docs/build/rules/angular.md` | ANG, MAT | Frontend components or templates |
| `docs/build/rules/scss.md` | SCSS, theme variables | Styling work in `app/` |
| `docs/build/rules/ui.md` | UI, cards, page headers, forms, side panels | UI components or patterns in `app/` |
| `docs/build/rules/firebase.md` | FB | Cloud Functions or Firestore |
| `docs/build/rules/git.md` | GIT | Commits or PRs |

**Example**: a Cloud Function task → read `hackathon.md` + `typescript.md` + `firebase.md`. Skip the rest.

---

## Agent Workflow

- `[AGT-01]` Do NOT use the `superpowers:subagent-driven-development` skill. Implement plans directly.
- `[AGT-02]` DO use subagents to parallelize independent work (e.g., backend function + frontend screen, or research while building).
- `[AGT-03]` Use `superpowers:brainstorming` for scoping a new feature, and `superpowers:systematic-debugging` for bugs.

### Planning in Layers

- `[AGT-04]` The general plan lives in `docs/build/plans/00-general.md`: high-level phases only, designed to run in parallel, with the blocking phase marked and built first.
- `[AGT-05]` Deep-plan one phase at a time in `docs/build/plans/phase-##-[name].md` before building it. Keep it a checklist, not an essay.
- `[AGT-06]` One phase per session: plan, build, skim, commit, PR — then start a new session for the next phase.
- `[AGT-07]` At the start of a phase session, read the brief, the general plan, and that phase's plan — not the whole repo.

---

## Universal Rules

- Always include a newline at the end of files
- Do NOT add comments to TypeScript code in `app/` or `functions/` (`[CMT-01]`) — code should be self-documenting. The root JS keeps its explanatory comments.
- Only commit or push when explicitly asked (`[GIT-04]`)
