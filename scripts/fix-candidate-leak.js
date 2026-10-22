import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const IDEAS_PATH = fileURLToPath(new URL("../ideas.json", import.meta.url));

// Only internal paper labels: leave subject-matter uses like "PhD candidates"
// and "job candidate" alone. Bare "Candidate" is a known sentence-start label.
export function fixCandidateLeak(text) {
  return text
    .replace(/\bthe candidate(?: paper)?\b/gi, (match) =>
      /^[A-Z]/.test(match) ? "The paper" : "the paper",
    )
    .replace(/\bcandidate\s*(?:\[\d+\]|\d+\b)/gi, (match, offset, source) =>
      /(?:^|[.!?]\s+)[\s"“‘(]*$/.test(source.slice(0, offset)) ? "This paper" : "this paper",
    )
    .replace(/(^|[.!?]\s+)Candidate\b/g, "$1This paper");
}

export async function fixIdeasFile(file = IDEAS_PATH) {
  const data = JSON.parse(await readFile(file, "utf8"));
  let changed = 0;
  for (const [slug, entry] of Object.entries(data)) {
    for (const [index, idea] of entry.ideas.entries()) {
      for (const field of ["headline", "study", "because"]) {
        const before = idea[field];
        const after = fixCandidateLeak(before);
        if (after === before) continue;
        idea[field] = after;
        changed++;
        console.log(`${slug} idea ${index} (zero-based), ${field}\nBefore: ${before}\nAfter:  ${after}\n`);
      }
    }
  }
  if (changed) await writeFile(file, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`Changed ${changed} prose fields.`);
  return changed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await fixIdeasFile();
}
