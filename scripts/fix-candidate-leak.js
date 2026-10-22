import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const IDEAS_PATH = fileURLToPath(new URL("../ideas.json", import.meta.url));

// Surnames that "last word of the name" gets wrong, found by reading every
// multi-part first author in ideas.json.
const SURNAME_OVERRIDES = {
  "Ladislava Zbiejczuk Suchá": "Zbiejczuk Suchá",
  "Wilson Alexander Zambrano Vélez": "Zambrano Vélez",
  "Krista Speicher Sarraf": "Speicher Sarraf",
  "Michelle Bennett Simmons": "Bennett Simmons",
  "Matheus de Morais Leça": "Leça",
  "Daliyeva Madina Khabibullayevna": "Daliyeva",
  "Obidi ojochide": "Obidi",
  "Yusufu simra": "Simra",
  "Susmita Nag Disha": "Nag Disha",
  "Sai-Ranjika Sri Ranjan": "Sri Ranjan",
  "Елена Викторовна Тихонова": "Tikhonova",
};

const PARTICLES = new Set(["van", "von", "der", "den", "de", "del", "della", "di", "da", "dos", "du", "la", "le", "al", "el", "bin", "ibn"]);

const titleCase = (word) => (word.length > 3 && word === word.toUpperCase() ? word[0] + word.slice(1).toLowerCase() : word);

// Family name of an author as listed ("Given Middle Family"): trailing initials
// are dropped, and particles ("van", "de", "Al") stay with the surname.
export function surnameOf(author) {
  const name = author.trim();
  if (SURNAME_OVERRIDES[name]) return SURNAME_OVERRIDES[name];
  const words = name.split(/\s+/).filter((word) => !/^\p{L}?\.?$/u.test(word));
  if (!words.length) throw new Error(`No surname in author "${author}"`);
  let start = words.length - 1;
  while (start > 1 && PARTICLES.has(words[start - 1].toLowerCase())) start--;
  return words.slice(start).map((word) => titleCase(word.replace(/\.$/, ""))).join(" ");
}

// Verb after the label picks the noun: "Sun’s abstract says", "Sun’s study finds".
const ABSTRACT_VERBS = /^(?:says|states)\b/;
const STUDY_VERBS = /^(?:finds|found|evaluates|assesses)\b/;
const nounFor = (after) => (ABSTRACT_VERBS.test(after) ? "abstract" : STUDY_VERBS.test(after) ? "study" : "paper");

// "the candidate (paper)", "Candidate 3", "candidate [13]", and the bare
// sentence-start "Candidate". Subject-matter uses like "PhD candidates" and
// "job candidate" are left alone.
const LABEL =
  /(?:\bthe candidate\b|\bcandidate\s*(?:\[\d+\]|\d+\b)|(?<=^|[.!?]\s+)Candidate\b)(?:\s+(paper|abstract|study)\b)?(?:(’|')s\b)?/gi;

const hasLabel = (text) => {
  LABEL.lastIndex = 0;
  return LABEL.test(text);
};

// Rewrites the labels to the recommended paper's first-author surname, which
// stays clear when the sentence is shown beside the researcher's own paper.
export function fixCandidateLeak(text, surname) {
  if (!hasLabel(text)) return text;
  if (!surname) throw new Error("fixCandidateLeak needs the first author's surname");
  return text.replace(LABEL, (match, noun, apostrophe, offset) => {
    const after = text.slice(offset + match.length).trimStart();
    if (apostrophe) return noun ? `${surname}’s ${noun}’s` : `${surname}’s`;
    return `${surname}’s ${noun?.toLowerCase() ?? nounFor(after)}`;
  });
}

// Fields whose wording was set by hand before the surname form: written for
// the original text, applied only while the label is still there.
const HAND_EDITS = {
  "adam-strantz/2/because":
    "Pittarello’s paper adds a modular physicalization toolkit for non-sighted persons, addressing its abstract’s concern that visual data representations limit equal access and autonomous understanding.",
  "emma-rose/1/because":
    "Zbiejczuk Suchá’s study reports that annotated portfolios helped students move from description toward reflection, which may address future implementation of your portfolio model.",
  "april-l-obrien/1/study":
    "You could study the Phil Collins Alamo museum after it opens by mapping its exhibit path and visitor-facing choices against Coble’s contested-heritage model, then interviewing interpreters about how they handle polarized questions around Indigenous, Black, Tejano, Mexican, and Anglo narratives.",
  "caitlin-baulch/0/study":
    "You could adapt Aguilar’s AI-literacy heuristic into a community-classroom module for Latine students on spotting AI-enabled immigration scams and deciding when not to share enforcement alerts. Have participants annotate sample messages, revise guidance, and reflect on what rapid-response documentation needs.",
  "kathryn-lambrecht/2/study":
    "You could study Mission Ready Venue emergency plans, signage drafts, and public messaging with emergency managers, stadium staff, and disability advocates, using Gray’s infrastructure-document lens to identify institutional tradeoffs that could impede access or efficiency and turn findings into a communication-planning checklist.",
};

export async function fixIdeasFile(file = IDEAS_PATH) {
  const data = JSON.parse(await readFile(file, "utf8"));
  let changed = 0;
  for (const [slug, entry] of Object.entries(data)) {
    for (const [index, idea] of entry.ideas.entries()) {
      for (const field of ["headline", "study", "because"]) {
        const before = idea[field];
        if (!hasLabel(before)) continue;
        const after = HAND_EDITS[`${slug}/${index}/${field}`] ?? fixCandidateLeak(before, surnameOf(idea.paper.authors[0]));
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
