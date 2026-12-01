import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { analyticsDefine, buildApp, childEnv, unexpectedOutput, yarnSteps, YARN } from "../scripts/build-app.js";

describe("build-app", () => {
  it("passes no project secrets to the app build", () => {
    const env = childEnv({ PATH: "/bin", HOME: "/h", DATABASE_URL: "x", FIREBASE_SERVICE_ACCOUNT: "y", NODE_ENV: "production" });
    expect(env).toEqual({ NG_CLI_ANALYTICS: "false", PATH: "/bin", HOME: "/h" });
  });

  it("flags files outside the allow-list", () => {
    expect(unexpectedOutput(["index.html", "main-AB12.js", "styles-x.css", "robots.txt", "about.html"])).toEqual(["robots.txt", "about.html"]);
  });

  it("runs yarn on the in-repo app with a pinned version", () => {
    const steps = yarnSteps("/repo/app", {});
    expect(steps[0]).toEqual(["-y", YARN, "--cwd", "/repo/app", "install", "--frozen-lockfile", "--ignore-scripts"]);
    expect(steps[1]).toEqual(["-y", YARN, "--cwd", "/repo/app", "build"]);
  });

  it("passes PostHog's project token to ng build as a constant, and only a phc_ token", () => {
    expect(yarnSteps("/repo/app", { POSTHOG_PROJECT_TOKEN: " phc_Ab12_-x " })[1]).toEqual(["-y", YARN, "--cwd", "/repo/app", "build", "--define", 'POSTHOG_PROJECT_TOKEN="phc_Ab12_-x"']);
    for (const token of [undefined, "", "sk_live_x", 'phc_x";alert(1);"', "phc_"]) expect(analyticsDefine({ POSTHOG_PROJECT_TOKEN: token })).toEqual([]);
    expect(childEnv({ POSTHOG_PROJECT_TOKEN: "phc_x" })).not.toHaveProperty("POSTHOG_PROJECT_TOKEN");
  });

  it("copies the local build into public/ without cloning anything", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "build-app-test-"));
    const appDir = path.join(root, "app");
    const dist = path.join(appDir, "dist", "afterword", "browser");
    const outDir = path.join(root, "public");
    await mkdir(dist, { recursive: true });
    await mkdir(outDir);
    await writeFile(path.join(appDir, "package.json"), "{}");
    await writeFile(path.join(appDir, "yarn.lock"), "");
    const calls = [];
    const exec = (cmd, args) => {
      calls.push([cmd, ...args]);
      return null;
    };
    await writeFile(path.join(dist, "index.html"), "<html></html>");
    await writeFile(path.join(dist, "main-ABC.js"), "");
    const files = await buildApp({ appDir, outDir, exec });
    expect(calls.every((c) => c[0] === "npx" && !c.includes("git"))).toBe(true);
    expect(files.sort()).toEqual(["index.html", "main-ABC.js"]);
    expect((await readdir(outDir)).sort()).toEqual(["index.html", "main-ABC.js"]);
  });

  it("refuses a build that emits files outside the allow-list", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "build-app-test-"));
    const appDir = path.join(root, "app");
    const dist = path.join(appDir, "dist", "afterword", "browser");
    await mkdir(dist, { recursive: true });
    await writeFile(path.join(appDir, "package.json"), "{}");
    await writeFile(path.join(appDir, "yarn.lock"), "");
    await writeFile(path.join(dist, "index.html"), "");
    await writeFile(path.join(dist, "robots.txt"), "");
    await expect(buildApp({ appDir, outDir: path.join(root, "public"), exec: () => {} })).rejects.toThrow(/robots\.txt/);
  });
});
