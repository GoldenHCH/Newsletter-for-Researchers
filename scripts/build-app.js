import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

// Vercel build step, after build-site.js: builds the Afterword web app (the
// Angular SPA in https://github.com/GoldenHCH/afterword_build_doc, app/) and
// copies its output into public/, so the app's index.html is what / serves.
// The landing page that used to live there is public/about.html (/about).
// AFTERWORD_APP_REF picks the branch, tag or commit; default main.
// Everything copied here is gitignored (see .gitignore).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const APP_REPO = "GoldenHCH/afterword_build_doc";
export const YARN = "yarn@1.22.22";

export function appRef(env = process.env) {
  return env.AFTERWORD_APP_REF?.trim() || "main";
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} exited with ${r.status}`);
}

function hasGit() {
  return spawnSync("git", ["--version"], { stdio: "ignore" }).status === 0;
}

// Shallow clone of the ref (a branch or tag). A commit SHA can't be cloned with
// --branch, so fetch it by hand.
function cloneWithGit(ref, dir) {
  const url = `https://github.com/${APP_REPO}.git`;
  if (/^[0-9a-f]{40}$/i.test(ref)) {
    run("git", ["init", "-q", dir]);
    run("git", ["-C", dir, "fetch", "--depth", "1", url, ref]);
    run("git", ["-C", dir, "checkout", "-q", "FETCH_HEAD"]);
  } else {
    run("git", ["clone", "--depth", "1", "--branch", ref, url, dir]);
  }
}

// No git on the builder: the GitHub tarball of the ref, unpacked with tar.
async function downloadTarball(ref, dir) {
  const res = await fetch(`https://codeload.github.com/${APP_REPO}/tar.gz/${encodeURIComponent(ref)}`);
  if (!res.ok) throw new Error(`tarball download for ${ref} failed: HTTP ${res.status}`);
  const tgz = path.join(dir, "app.tgz");
  await writeFile(tgz, Buffer.from(await res.arrayBuffer()));
  run("tar", ["-xzf", tgz, "--strip-components=1", "-C", dir]);
}

export async function buildApp({ env = process.env, outDir = path.join(ROOT, "public") } = {}) {
  const ref = appRef(env);
  const work = await mkdtemp(path.join(tmpdir(), "afterword-app-"));
  try {
    const src = path.join(work, "src");
    console.log(`[app] ${APP_REPO}@${ref}`);
    if (hasGit()) {
      cloneWithGit(ref, src);
    } else {
      await mkdir(src, { recursive: true });
      await downloadTarball(ref, src);
    }
    const appDir = path.join(src, "app");
    if (!existsSync(path.join(appDir, "package.json"))) throw new Error(`no app/package.json in ${APP_REPO}@${ref}`);
    run("npx", ["-y", YARN, "install", "--frozen-lockfile"], { cwd: appDir });
    run("npx", ["-y", YARN, "build"], { cwd: appDir });
    const dist = path.join(appDir, "dist", "afterword", "browser");
    if (!existsSync(path.join(dist, "index.html"))) throw new Error(`build produced no index.html in ${dist}`);
    const files = await readdir(dist);
    await cp(dist, outDir, { recursive: true, force: true });
    console.log(`[app] ${files.length} entries from the app build → public/ (${files.join(", ")})`);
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
