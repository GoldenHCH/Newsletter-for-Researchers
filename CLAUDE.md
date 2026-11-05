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

## Design System
Read DESIGN.md before visual or UI work: it defines the fonts, colors, spacing, and
aesthetic direction. Ask the user before departing from it. When reviewing or QA-ing
UI, flag code that doesn't match DESIGN.md.

## Sibling repo: the Afterword app

Afterword ships from two repos. This one holds the MCP connector (`api/mcp.js`), its
OAuth, and the Vercel project that serves https://afterword.fyi.
[GoldenHCH/afterword_build_doc](https://github.com/GoldenHCH/afterword_build_doc),
checked out at `/Users/goldenhuang/Desktop/afterword_build_doc`, holds the plan
(`brief/`, `plans/`), the Angular app (`app/`), the Firebase Cloud Functions and
Firestore. Sessions here can read and edit it (`additionalDirectories` in
`.claude/settings.json`). Its rules are in its `AGENTS.md` and `rules/`: yarn, TypeScript,
no code comments.

| To change… | Edit |
|------------|------|
| What the assistant's tools do or say | `api/mcp.js` here |
| The papers `find_papers` returns, or what `search_library` finds | `functions/src/mcp/` in the app repo (`searchPapers`, `searchLibrary`) |
| The header, the request caps, or the note document's fields and values | the app repo's `functions/src/mcp/connector.contract.json` first, then the copies here (`src/afterwordApi.js`, `src/firestoreNotes.js`, `src/work.js`). `npm test` and the Vercel build fail until they match |
| The pages under /notes, /briefings, /library | `app/` in the app repo; a new route also needs a rewrite in `vercel.json` here |

- An app change goes live only when this project redeploys: the build clones the app's `main` (`scripts/build-app.js`).
- The app's functions and Firestore deploy from the app repo with `firebase deploy`, not from here.
