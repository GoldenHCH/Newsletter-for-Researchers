import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";

export async function loadSeen(statePath) {
  if (!existsSync(statePath)) return new Set();
  try {
    const raw = await readFile(statePath, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.seen)) return new Set(parsed.seen);
    return new Set();
  } catch {
    return new Set();
  }
}

export async function saveSeen(statePath, seenSet) {
  const payload = {
    updatedAt: new Date().toISOString(),
    seen: [...seenSet],
  };
  await writeFile(statePath, JSON.stringify(payload, null, 2), "utf8");
}
