import { spawnSync } from "node:child_process";
import { cp, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

// Vercel build step, run before build-site.js: builds the Afterword web app
// (the Angular SPA in app/) and copies its output into public/, so the app's
// index.html is what / serves. The landing page that used to live there is
// public/about.html (/about), written afterwards by build-site.js.
// Everything copied here is gitignored (see .gitignore).
//
// The app's install scripts and ng build run during the build, so every child
// process gets a scrubbed environment: none of this project's secrets
// (DATABASE_URL, FIREBASE_SERVICE_ACCOUNT, RESEND_API_KEY, ...) reach it, and a
// project-level NODE_ENV=production can't make yarn skip devDependencies.
//
// The one value that does reach the app is PostHog's project token, and only
// as a build-time constant (ng build --define POSTHOG_PROJECT_TOKEN), never
// as an environment variable: the app's AnalyticsService starts posthog-js
// with it in production builds (docs/analytics/events.md). It is PostHog's
// public, write-only key, and it is passed only when it has the phc_ shape,
// so nothing else can be smuggled into the bundle through it. Without it (a
// local or preview build) the app sends nothing.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const APP_DIR = path.join(ROOT, "app");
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

export function childEnv(env = process.env) {
  const out = { NG_CLI_ANALYTICS: "false" };
  for (const k of ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "CI"]) if (env[k] !== undefined) out[k] = env[k];
  return out;
}

export function unexpectedOutput(files) {
  return files.filter((f) => !ALLOWED_OUTPUT.some((re) => re.test(f)));
}

const POSTHOG_TOKEN = /^phc_[A-Za-z0-9_-]+$/;

// ng build's --define for PostHog's token, or none.
export function analyticsDefine(env = process.env) {
  const token = env.POSTHOG_PROJECT_TOKEN?.trim();
  return token && POSTHOG_TOKEN.test(token) ? ["--define", `POSTHOG_PROJECT_TOKEN=${JSON.stringify(token)}`] : [];
}

// The yarn commands, run from the repo root with --cwd app.
export function yarnSteps(appDir = APP_DIR, env = process.env) {
  return [
    ["-y", YARN, "--cwd", appDir, "install", "--frozen-lockfile", "--ignore-scripts"],
    ["-y", YARN, "--cwd", appDir, "build", ...analyticsDefine(env)],
  ];
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", env: childEnv(), timeout: TIMEOUT_MS, ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} exited with ${r.status}`);
}

export async function buildApp({ appDir = APP_DIR, outDir = path.join(ROOT, "public"), exec = run } = {}) {
  for (const f of ["package.json", "yarn.lock"]) {
    if (!existsSync(path.join(appDir, f))) throw new Error(`no ${f} in ${appDir}`);
  }
  for (const args of yarnSteps(appDir)) exec("npx", args, { cwd: ROOT });
  const dist = path.join(appDir, "dist", "afterword", "browser");
  if (!existsSync(path.join(dist, "index.html"))) throw new Error(`build produced no index.html in ${dist}`);
  const files = await readdir(dist);
  const extra = unexpectedOutput(files);
  if (extra.length) throw new Error(`the app build emitted files outside the allowlist (${extra.join(", ")}); add them to ALLOWED_OUTPUT in scripts/build-app.js if they belong in public/`);
  await cp(dist, outDir, { recursive: true, force: true });
  console.log(`[app] ${files.length} files from the app build → public/`);
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildApp().catch((err) => {
    console.error("[app] Fatal:", err);
    process.exit(1);
  });
}
