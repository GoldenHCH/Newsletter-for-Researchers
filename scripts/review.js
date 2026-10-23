import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { DATA, authorEntries, authorStatus, contentHash, pageContent, provenanceOf } from "../src/site.js";

// Records that you read an author page by hand, so it shows "Checked by
// Golden Huang" (DESIGN.md "Provenance line"; plan decision D22).
//   npm run review -- <slug> [<slug> ...]   mark these pages checked
//   npm run review -- --unmark <slug>       take the mark off
//   npm run review                          list each page's label
// The mark is a hash of the page's text as it is now. Any rewrite of the ideas
// or picks stops it matching, and the page says "Not yet checked" again until
// it is read and marked again. Rebuild and deploy to put the label live.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = path.join(ROOT, "reviewed.json");

// Each live page's label: [{ slug, state }], state as in provenanceOf
// ("checked", "unchecked", "title"), or "none" while the page has no ideas.
export function labels(data = DATA) {
  return authorEntries(data).flatMap((entry) => {
    const status = authorStatus(entry.slug, data);
    if (status.status !== "live") return [];
    const prov = provenanceOf(entry, status.papers, data.recs ?? {}, data.ideas?.[entry.slug] ?? null, data);
    return [{ slug: entry.slug, state: prov?.state ?? "none" }];
  });
}

// reviewed.json with these slugs marked (or unmarked). Throws on a slug that
// has no live page, or no text yet to read.
export function mark(reviewed, slugs, { unmark = false, data = DATA } = {}) {
  const next = { ...reviewed };
  for (const slug of slugs) {
    const status = authorStatus(slug, data);
    if (status.status !== "live") throw new Error(`no live author page for "${slug}"`);
    if (unmark) {
      delete next[slug];
      continue;
    }
    const content = pageContent(status.papers, data.recs ?? {}, data.ideas?.[slug] ?? null);
    if (!content) throw new Error(`${slug} has no ideas or picks to read yet`);
    next[slug] = contentHash(content);
  }
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => a.localeCompare(b)));
}

async function main() {
  const argv = process.argv.slice(2);
  const unmark = argv.includes("--unmark");
  const slugs = argv.filter((a) => !a.startsWith("--"));
  if (!slugs.length) {
    const all = labels();
    const count = (s) => all.filter((l) => l.state === s).length;
    for (const l of all.filter((x) => x.state !== "unchecked")) console.log(`${l.state.padEnd(9)} ${l.slug}`);
    console.log(`[review] ${all.length} pages: ${count("checked")} checked, ${count("unchecked")} not yet checked, ${count("title")} title only, ${count("none")} without ideas`);
    return;
  }
  const reviewed = JSON.parse(await readFile(FILE, "utf8"));
  const next = mark(reviewed, slugs, { unmark });
  await writeFile(FILE, `${JSON.stringify(next, null, 2)}\n`);
  for (const slug of slugs) console.log(`[review] ${slug}: ${unmark ? "unmarked" : "marked checked"}`);
  if (!unmark) {
    const titleOnly = labels({ ...DATA, reviewed: next }).filter((l) => slugs.includes(l.slug) && l.state === "title");
    for (const l of titleOnly) console.log(`[review] ${l.slug} still says "Title only": its ideas come from a title alone`);
  }
  console.log("[review] Rebuild (npm run build) and deploy to put the label live.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[review] Fatal:", err.message);
    process.exit(1);
  });
}
