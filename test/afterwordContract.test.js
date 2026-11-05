import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { CONTRACT_PATH, contractProblems, readContract } from "../src/afterwordContract.js";
import { checkContract } from "../scripts/build-app.js";

// The app's checkout next to this one (or AFTERWORD_REPO); the live check
// skips without it, and the Vercel build runs it against the cloned app.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP_REPO = process.env.AFTERWORD_REPO || path.resolve(ROOT, "../afterword_build_doc");
const LIVE = path.join(APP_REPO, CONTRACT_PATH);

const CONTRACT = {
  keyHeader: "x-afterword-key",
  searchPapers: { path: "searchPapers", angle: { minLength: 3, maxLength: 500 }, keywords: { maxCount: 8, maxLength: 60 }, limit: { default: 5, max: 10 } },
  searchLibrary: { path: "searchLibrary", query: { maxLength: 300 }, limit: { default: 10, max: 50 } },
  notes: {
    collection: "notes",
    kinds: ["working_on", "stuck", "question"],
    statuses: ["open", "resolved"],
    sources: ["mcp", "app"],
    requiredFields: ["userId", "kind", "summary", "keywords", "status", "source", "createdAt"],
    optionalFields: ["detail", "angle", "project", "resolvedAt", "lastFetchedAt", "lastFetchedItemIds"],
  },
};

const changed = (edit) => {
  const copy = structuredClone(CONTRACT);
  edit(copy);
  return copy;
};

describe("the Afterword connector contract", () => {
  it.skipIf(!existsSync(LIVE))(`matches the app checkout's ${CONTRACT_PATH}`, async () => {
    expect(contractProblems(await readContract(LIVE))).toEqual([]);
  });

  it("matches the contract as of this project's copies", () => {
    expect(contractProblems(CONTRACT)).toEqual([]);
  });

  it("names each value that drifted", () => {
    const problems = contractProblems(changed((c) => {
      c.searchPapers.keywords.maxCount = 6;
      c.searchLibrary.limit.max = 20;
      c.notes.kinds.push("idea");
      c.notes.optionalFields = c.notes.optionalFields.filter((f) => f !== "project");
      c.searchPapers.limit.max = 3;
    }));
    expect(problems).toHaveLength(5);
    expect(problems.join("\n")).toMatch(/searchPapers keywords/);
    expect(problems.join("\n")).toMatch(/searchLibrary limit/);
    expect(problems.join("\n")).toMatch(/note kinds/);
    expect(problems.join("\n")).toMatch(/fields the app doesn't know: project/);
    expect(problems.join("\n")).toMatch(/find_papers asks for 5 papers/);
  });

  it("fails the build on drift and only warns on a ref without a contract", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "contract-"));
    try {
      await expect(checkContract(dir)).resolves.toBeUndefined();
      await mkdir(path.dirname(path.join(dir, CONTRACT_PATH)), { recursive: true });
      await writeFile(path.join(dir, CONTRACT_PATH), JSON.stringify(changed((c) => { c.keyHeader = "x-other"; })));
      await expect(checkContract(dir)).rejects.toThrow(/key header/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
