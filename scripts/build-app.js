import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { CONTRACT_PATH, contractProblems, readContract } from "../src/afterwordContract.js";

// Vercel build step, run before build-site.js: builds the Afterword web app
// (the Angular SPA in https://github.com/GoldenHCH/afterword_build_doc, app/)
// and copies its output into public/, so the app's index.html is what /
// serves. The landing page that used to live there is public/about.html
// (/about), written afterwards by build-site.js.
// AFTERWORD_APP_REF picks the branch, tag or 40-hex commit; default main.
// Everything copied here is gitignored (see .gitignore).
//
// The app repo's code runs during the build (yarn install scripts, ng build),
// so every child process gets a scrubbed environment: none of this project's
// secrets (DATABASE_URL, FIREBASE_SERVICE_ACCOUNT, RESEND_API_KEY, ...) reach
// it, and a project-level NODE_ENV=production can't make yarn skip devDependencies.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const APP_REPO = "GoldenHCH/afterword_build_doc";
export const YARN = "yarn@1.22.22";
const TIMEOUT_MS = 10 * 60 * 1000;

// What the app build may put in public/. Anything else fails the build, so a
// future app file (robots.txt, about.html, .well-known/) can't clobber ours.
export const ALLOWED_OUTPUT = [
  /^index\.html$/,
  /^favicon\.(svg|ico)$/,
  /^manifest\.webmanifest$/,
  /^chunk-[A-Za-z0-9_-]+\.js$/,
  /^main-[A-Za-z0-9_-]+\.js$/,
  /^polyfills-[A-Za-z0-9_-]+\.js$/,
  /^styles-[A-Za-z0-9_-]+\.css$/,
];

export function appRef(env = process.env) {
  const ref = env.AFTERWORD_APP_REF?.trim() || "main";
  if (!/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(ref)) throw new Error(`AFTERWORD_APP_REF is not a branch, tag or commit: ${ref}`);
  return ref;
}

export function childEnv(env = process.env) {
  const out = { NG_CLI_ANALYTICS: "false", GIT_TERMINAL_PROMPT: "0" };
  for (const k of ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "CI"]) if (env[k] !== undefined) out[k] = env[k];
  return out;
}

export function unexpectedOutput(files) {
  return files.filter((f) => !ALLOWED_OUTPUT.some((re) => re.test(f)));
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", env: childEnv(), timeout: TIMEOUT_MS, ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} exited with ${r.status}`);
}

function capture(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", env: childEnv(), timeout: TIMEOUT_MS, ...opts });
  if (r.error || r.status !== 0) throw r.error || new Error(`${cmd} ${args.join(" ")} exited with ${r.status}`);
  return r.stdout.trim();
}

// Shallow clone of the ref (a branch or tag). A commit SHA can't be cloned with
// --branch, so fetch it by hand.
function cloneRef(ref, dir) {
  const url = `https://github.com/${APP_REPO}.git`;
  if (/^[0-9a-f]{40}$/i.test(ref)) {
    run("git", ["init", "-q", dir]);
    run("git", ["-C", dir, "fetch", "--depth", "1", url, ref]);
    run("git", ["-C", dir, "checkout", "-q", "FETCH_HEAD"]);
  } else {
    run("git", ["clone", "--depth", "1", "--branch", ref, url, dir]);
  }
}

// The app's connector contract against this project's copies of it (see
// src/afterwordContract.js). A ref from before the contract existed only warns.
export async function checkContract(src) {
  const file = path.join(src, CONTRACT_PATH);
  if (!existsSync(file)) {
    console.warn(`[app] no ${CONTRACT_PATH} at this ref; skipped the contract check`);
    return;
  }
  const problems = contractProblems(await readContract(file));
  if (problems.length) throw new Error(`the connector no longer matches the app's ${CONTRACT_PATH}:\n- ${problems.join("\n- ")}`);
  console.log("[app] connector matches the app's contract");
}

export async function buildApp({ env = process.env, outDir = path.join(ROOT, "public") } = {}) {
  const ref = appRef(env);
  const work = await mkdtemp(path.join(tmpdir(), "afterword-app-"));
  try {
    const src = path.join(work, "src");
    cloneRef(ref, src);
    console.log(`[app] ${APP_REPO}@${ref} = ${capture("git", ["-C", src, "rev-parse", "HEAD"])}`);
    await checkContract(src);
    const appDir = path.join(src, "app");
    for (const f of ["package.json", "yarn.lock"]) {
      if (!existsSync(path.join(appDir, f))) throw new Error(`no app/${f} in ${APP_REPO}@${ref}`);
    }
    run("npx", ["-y", YARN, "install", "--frozen-lockfile", "--ignore-scripts"], { cwd: appDir });
    run("npx", ["-y", YARN, "build"], { cwd: appDir });
    const dist = path.join(appDir, "dist", "afterword", "browser");
    if (!existsSync(path.join(dist, "index.html"))) throw new Error(`build produced no index.html in ${dist}`);
    const files = await readdir(dist);
    const extra = unexpectedOutput(files);
    if (extra.length) throw new Error(`the app build emitted files outside the allowlist (${extra.join(", ")}); add them to ALLOWED_OUTPUT in scripts/build-app.js if they belong in public/`);
    await cp(dist, outDir, { recursive: true, force: true });
    console.log(`[app] ${files.length} files from the app build → public/`);
    return files;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildApp().catch((err) => {
    console.error("[app] Fatal:", err);
    process.exit(1);
  });
}
