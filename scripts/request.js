import dotenv from "dotenv";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import config from "../config.json" with { type: "json" };
import { buildProfiles } from "../src/profile.js";
import { lookupWork, paperOf, venueLabel } from "../src/openSignup.js";
import { renderRequestPage } from "../src/requestPages.js";
import { PUBLIC_AUTHORS } from "../src/publicAuthors.js";

// Builds one page made on request (docs/designs/open-signup.md, Phase 0).
//   npm run request -- <request id>
// It reads the request (the DOI the reader asked about and the OpenAlex author
// ID they picked from its authorships) from page_requests, then runs the three
// SIGDOC batch steps for one synthetic slug, r-<request id>:
//   history     the reader's recent papers, with the requested paper in the
//               SIGDOC paper's role (sigdocDois), into history.json
//   candidates  the pool of recent papers to build ideas on, into idea-pool.json
//   ideas       three study ideas, into ideas.json (OpenAI: costs money)
// then records the page in requests.json (where it lives and the paper it came
// from) and writes a preview to scripts/out/request-<id>.html. Each step merges
// into its file the way --only does. Review the preview, commit ideas.json and
// requests.json, deploy, then run npm run request:ready -- <id>.
//   --through history|candidates|ideas   stop after that step (default ideas)
//   --from file.json     read the request from a file instead of the database
//   --out-dir dir        write every file there instead of the repo (a trial run)
//   --force              rebuild a request that is already ready
// Needs OPENAI_API_KEY (ideas) and OPENALEX_API_KEY in .env or .env.local, and
// DATABASE_URL unless --from is given.
//
// A public author (public-authors.json, src/publicAuthors.js) goes through the
// same steps under their own slug, with no database row and no requests.json:
//   npm run request -- --public <slug>
// Then npm run build and read public/a/<slug>.html before committing ideas.json.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STEPS = ["history", "candidates", "ideas"];

export function pathsIn(dir = ROOT) {
  return {
    history: path.join(dir, "history.json"),
    pool: path.join(dir, "idea-pool.json"),
    ideas: path.join(dir, "ideas.json"),
    requests: path.join(dir, "requests.json"),
    preview: dir === ROOT ? path.join(ROOT, "scripts", "out") : path.join(dir, "out"),
  };
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

async function writeJson(file, value, indent) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, indent)}\n`, "utf8");
  await rename(tmp, file);
}

// The real steps, loaded only when the command runs so importing this file
// (the tests do) never reads .env or builds an OpenAI client.
export async function realDeps(env = process.env) {
  const history = await import("./history.js");
  const { poolFor } = await import("./candidates.js");
  const { ideasFor } = await import("./ideas.js");
  return {
    fields: `${history.WORK_FIELDS},publication_year,primary_location`,
    lookupWork,
    historyFor: history.historyFor,
    topicSizesFor: history.topicSizesFor,
    poolFor,
    ideasFor,
    async openai() {
      const { default: OpenAI } = await import("openai");
      if (!env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is not set (add it to .env.local)");
      return { client: new OpenAI({ apiKey: env.OPENAI_API_KEY }), model: env.IDEAS_MODEL ?? config.recsModel };
    },
  };
}

// Runs the steps for one request. `request` is a page_requests row with the
// reader's email left out of it: { id, doi, openalex_author_id, page_id, status }.
// publicAuthor (a public-authors.json entry) builds under its slug and label
// instead, and stops after the ideas: its page is /a/<slug>, made by the build.
export async function buildRequest(request, { paths = pathsIn(), deps, today = new Date(), through = "ideas", force = false, log = console.log, publicAuthor = null } = {}) {
  const id = request.id;
  const slug = publicAuthor?.slug ?? `r-${id}`;
  if (!request.doi || !request.openalex_author_id) throw new Error(`request ${id} has no paper (the reader only left an email for later): nothing to build`);
  if (request.status === "ready" && !force) throw new Error(`request ${id} is already ready (use --force to rebuild)`);
  if (!STEPS.includes(through)) throw new Error(`--through must be one of ${STEPS.join(", ")}`);

  // The authoritative identity check: the author ID must be on the requested
  // paper's own authorship list, whatever /start let through.
  const work = await deps.lookupWork({ doi: request.doi }, { select: deps.fields });
  if (!work) throw new Error(`OpenAlex has no work with DOI ${request.doi}`);
  const paper = paperOf(work);
  const me = paper.authors.find((a) => a.id === request.openalex_author_id);
  if (!me) throw new Error(`${request.openalex_author_id} is not on the author list of ${request.doi}: check the request by hand`);
  const label = publicAuthor?.label ?? venueLabel(paper);
  log(`[request] ${slug}: ${me.name}, from “${paper.title}” (${label || "venue not listed"})`);

  // 1. history
  const author = await deps.historyFor({ name: me.name, authorId: me.id, anchor: work, today });
  const previous = await readJson(paths.history, { authors: {}, topics: {} });
  const topics = { ...previous.topics, ...(await deps.topicSizesFor(author.works, previous.topics ?? {})) };
  const history = { authors: { ...previous.authors, [slug]: author }, topics };
  await writeJson(paths.history, history, 1);
  log(`[request] history: ${author.works.length} works (${author.totalWorks ?? "?"} lifetime) → ${paths.history}`);
  if (through === "history") return { slug, author };

  // 2. candidates
  const profile = buildProfiles(history, { today })[slug];
  const pool = await deps.poolFor(profile, today);
  await writeJson(paths.pool, { ...(await readJson(paths.pool, {})), [slug]: pool }, 1);
  log(`[request] candidates: ${pool.length} → ${paths.pool}`);
  if (through === "candidates") return { slug, author, pool };

  // 3. ideas. The page says "anchor", not "sigdoc", when the requested paper is all we have.
  const { client, model } = await deps.openai();
  const result = await deps.ideasFor({
    client,
    model,
    embModel: config.embeddingModel,
    slug,
    profile: buildProfiles(history, { today })[slug],
    pool,
    fulltext: {},
    anchorLabel: label || "published",
  });
  const ideas = { ...result, basis: result.basis === "sigdoc" ? "anchor" : result.basis };
  await writeJson(paths.ideas, { ...(await readJson(paths.ideas, {})), [slug]: ideas }, 2);
  log(`[request] ideas: ${ideas.ideas.length} (${ideas.basis}, ${ideas.worksUsed} works) → ${paths.ideas}`);
  if (publicAuthor) {
    log(`[request] next: npm run build, read public/a/${slug}.html, then commit ideas.json`);
    return { slug, author, pool, ideas };
  }

  // 4. where the page lives, and a preview to read before it goes out
  const entry = {
    slug,
    pageId: request.page_id,
    name: me.name,
    anchor: { doi: paper.doi, title: paper.title, authors: paper.authors.map((a) => a.name), venue: paper.venue, year: paper.year },
  };
  await writeJson(paths.requests, { ...(await readJson(paths.requests, {})), [String(id)]: entry }, 2);
  const preview = path.join(paths.preview, `request-${id}.html`);
  const html = renderRequestPage(entry, ideas);
  await mkdir(paths.preview, { recursive: true });
  await writeFile(preview, html, "utf8");
  log(`[request] page → ${preview}`);
  log(`[request] next: read the preview, commit ideas.json and requests.json, deploy, then npm run request:ready -- ${id}`);
  return { slug, author, pool, ideas, entry, preview };
}

function parseArgs(argv) {
  const flag = (name) => {
    const at = argv.indexOf(name);
    return at > -1 ? argv[at + 1] : undefined;
  };
  const id = argv.find((a, i) => !a.startsWith("--") && !["--through", "--from", "--out-dir", "--public"].includes(argv[i - 1]));
  return { id, through: flag("--through") ?? "ideas", from: flag("--from"), outDir: flag("--out-dir"), force: argv.includes("--force"), publicSlug: flag("--public") };
}

// A public author as a request: their paper and author ID, never ready.
export function publicRequest(slug, list = PUBLIC_AUTHORS) {
  const author = list.find((a) => a.slug === slug);
  if (!author) throw new Error(`public-authors.json has no slug "${slug}"`);
  return { request: { id: slug, doi: author.paper.doi, openalex_author_id: author.openalexAuthorId, page_id: null, status: "queued" }, author };
}

async function main() {
  dotenv.config({ path: path.join(ROOT, ".env") });
  dotenv.config({ path: path.join(ROOT, ".env.local") });
  const args = parseArgs(process.argv.slice(2));
  const paths = pathsIn(args.outDir ? path.resolve(args.outDir) : ROOT);
  if (args.publicSlug) {
    const { request, author } = publicRequest(args.publicSlug);
    await buildRequest(request, { paths, deps: await realDeps(), through: args.through, publicAuthor: author });
    return;
  }
  if (!args.id) throw new Error("usage: npm run request -- <request id> [--through history|candidates|ideas] [--from file.json] [--out-dir dir] [--force]");
  let request;
  if (args.from) {
    request = JSON.parse(await readFile(path.resolve(args.from), "utf8"));
  } else {
    const { defaultStore } = await import("../src/accounts.js");
    request = await defaultStore().requestById(args.id);
  }
  if (!request) throw new Error(`no request ${args.id}`);
  await buildRequest(
    { id: request.id, doi: request.doi, openalex_author_id: request.openalex_author_id, page_id: request.page_id, status: request.status },
    {
      paths: pathsIn(args.outDir ? path.resolve(args.outDir) : ROOT),
      deps: await realDeps(),
      through: args.through,
      force: args.force,
    },
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[request] Fatal:", err.message);
    process.exit(1);
  });
}
