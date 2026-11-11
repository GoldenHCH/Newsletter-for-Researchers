# Afterword

Afterword turns what a researcher is stuck on into a weekly briefing of the
papers and posts that move it forward, in reading order, and a saved library
their AI can reach over MCP. Live at https://afterword.fyi.

This repo holds all of it:

- **`api/`, `src/`, `scripts/`, `db/`** — the MCP connector (`api/mcp.js`) and
  its OAuth, the server-rendered pages and the weekly email, deployed on
  Vercel. `npm install && npm test`.
- **`app/`** — the Angular web app, built into `public/` by `npm run build`
  (`scripts/build-app.js`). `npx -y yarn@1.22.22 --cwd app start`.
- **`functions/`** — Firebase Cloud Functions (briefing builder,
  `searchPapers`, `searchLibrary`) and, at the root, the Firestore rules and
  indexes. `npx -y yarn@1.22.22 --cwd functions build`, deployed with
  `firebase deploy`.

The app and functions were built in `afterword_build_doc`, merged here with
their history; that repo's README, with the demo flow and the Firebase setup,
is [`docs/build/README.md`](docs/build/README.md). How the parts fit together,
and how to run each one, is in [`AGENTS.md`](AGENTS.md).

The rest of this file describes the original local digest script
(`npm start`), which still works on its own.

## Research Digest (local script)

A personal arXiv newsletter. Once a day or week it:

1. Pulls newly published arXiv papers in the categories you care about.
2. Ranks them against your own research description + (optional) reference
   abstract using OpenAI embeddings.
3. Asks Claude to write a short digest of the top matches — including why each
   one matters to your work and a spark for new ideas.
4. Writes a Markdown + styled HTML file to `digests/` and opens it.

No accounts, no DB, no email — it's a tiny Node script you run locally.

## Setup

```bash
npm install
cp .env.example .env
# Edit .env and add OPENAI_API_KEY and ANTHROPIC_API_KEY
```

Then write your profile:

- `profile/interests.md` — free-text description of what you're working on,
  what methods/datasets you care about, what you'd like to be inspired by.
- `profile/reference.txt` — optional. Paste the abstract (or a long
  description) of the paper you're currently writing.

The ranker uses both signals to compute semantic similarity. The more specific
your text, the better the results.

## Configuration

Edit `config.json`:

| Field                    | What it does                                                |
|--------------------------|-------------------------------------------------------------|
| `categories`             | arXiv category codes to scan (e.g. `cs.LG`, `cs.CL`, `stat.ML`, `q-bio.NC`). See https://arxiv.org/category_taxonomy |
| `lookbackDays`           | How far back to look. Match this to how often you run.      |
| `topN`                   | How many papers to include in the digest.                   |
| `maxFetchPerCategory`    | Safety cap — paging stops once this many are pulled.        |
| `embeddingModel`         | OpenAI embedding model id.                                  |
| `digestModel`            | Claude model id used for the digest.                        |
| `arxivRequestDelayMs`    | Delay between arXiv requests (arXiv asks for ≥3s).          |
| `openOnFinish`           | Open the generated HTML in your browser when done.          |

## Run it

```bash
npm start
```

You'll see logs for each stage (fetch / dedup / rank / summarize / render). The
digest lands in `digests/digest-YYYY-MM-DD.html` (and `.md`).

Running again immediately should produce an empty/near-empty digest — papers
already shown are remembered in `state.json` so you don't see them twice.

## Scheduling on macOS (launchd)

A template is included: `com.user.researchdigest.plist`.

1. Find your absolute paths:
   ```bash
   pwd            # your project directory
   which node     # path to node
   ```
2. Edit the plist:
   - Replace every `/ABSOLUTE/PATH/TO/Newsletter for Researchers` with your
     project directory.
   - Replace `/usr/local/bin/node` with your `which node` result.
   - (Optional) change `StartCalendarInterval` to your preferred cadence. The
     default is Monday 08:00.
3. Install:
   ```bash
   cp com.user.researchdigest.plist ~/Library/LaunchAgents/
   launchctl load ~/Library/LaunchAgents/com.user.researchdigest.plist
   ```
4. Trigger a manual run to confirm it works:
   ```bash
   launchctl start com.user.researchdigest
   tail -f digest.log
   ```

To stop:

```bash
launchctl unload ~/Library/LaunchAgents/com.user.researchdigest.plist
```

If you change `lookbackDays`, adjust the cadence to match.

## Files

```
config.json                   # categories, models, schedule-related knobs
profile/interests.md          # your research description
profile/reference.txt         # optional: your current paper's abstract
src/index.js                  # orchestrator
src/fetchArxiv.js             # arXiv Atom fetch + parse
src/embed.js                  # OpenAI embeddings + cosine helper
src/rank.js                   # build profile vector, score, sort, topN
src/summarize.js              # Claude writes the digest
src/render.js                 # write dated .md + styled .html, open it
src/state.js                  # dedup store of seen arXiv ids
digests/                      # generated output (gitignored)
state.json                    # arXiv ids already included (gitignored)
com.user.researchdigest.plist # launchd template
```

## The web app at /

`https://afterword.fyi/` serves the Afterword web app, an Angular static site that lives in its own repo, [GoldenHCH/afterword_build_doc](https://github.com/GoldenHCH/afterword_build_doc) (`app/`). `npm run build` runs `scripts/build-app.js` first: it shallow-clones the app repo, runs `yarn install --frozen-lockfile --ignore-scripts` and `yarn build` in `app/` (with a scrubbed environment, so none of this project's secrets reach the app's code), and copies `app/dist/afterword/browser/*` into `public/`. Only an allowlist of files is copied (`index.html`, favicons, the manifest and the hashed `chunk`/`main`/`polyfills`/`styles` assets); any other file fails the build. `scripts/build-site.js` runs second, so its generated pages win any collision. The app's `index.html` is what `/` serves; `vercel.json` rewrites its client routes (`/sign-in`, `/notes`, `/briefings`, `/briefings/:id`, `/library`) to it. All of that output is gitignored. For local site work without the app, run `npm run build:site`.

The old landing page is now at `/about` (`public/about.html`).

**Which version.** The default ref is `main`, and the build log prints the commit it resolved. To pin, set `AFTERWORD_APP_REF` in the Vercel project's environment variables to a branch, a tag or a 40-character commit SHA.

**Going live.** A change to the app repo reaches the site only when this project redeploys. Push to this repo's `main`, or run `vercel redeploy <current production deployment url>` (that rebuilds with the app's latest `main`).

## Connector env vars

The `/mcp` connector (`api/mcp.js`) can join the Afterword app (the Firebase
build) through three Vercel env vars. Never put them in the repo. With none of
them set it keeps its notes in Neon and searches OpenAlex, as before.

| Variable                   | What it switches on                                                       |
|----------------------------|---------------------------------------------------------------------------|
| `FIREBASE_SERVICE_ACCOUNT` | Notes go to the app's Firestore `notes/`. The service-account JSON as a string, or base64 of it. |
| `AFTERWORD_API_ORIGIN`     | `find_papers` calls the app's `searchPapers`, and `search_library` its `searchLibrary`, at this origin (e.g. `https://afterword-hackathon.web.app`). `search_library` also needs `FIREBASE_SERVICE_ACCOUNT`. |
| `MCP_SHARED_KEY`           | Sent as `x-afterword-key` to both functions. The same value as the functions' `MCP_SHARED_KEY` secret. |

`package.json` pins `jose` to `^5` for `jwks-rsa` (an `overrides` entry): `firebase-admin` pulls in `jwks-rsa`, which `require()`s `jose`, and `jose` 6 is ESM-only, which Vercel's Node 24 runtime refuses to `require()` (it works locally on newer Node, so tests never catch it). Drop the override once `jwks-rsa` ships a build that imports it dynamically.

A connected reader is matched to the app by email: the access token names a
Neon Auth user, the connector reads that user's email from `neon_auth."user"`,
and uses the Firebase Auth user with that email, creating a verified one if
there is none (`src/firestoreNotes.js`). On the Firestore path there is no
daily note cap and no 90-day expiry; the 200 open notes cap still holds.

## Out of scope for v1

- Email delivery (the render step already produces clean HTML — easy follow-on).
- Parsing a PDF for the reference paper (v1 takes pasted text).
- Multi-user / web signup, additional sources (OpenAlex, Semantic Scholar, PubMed).
