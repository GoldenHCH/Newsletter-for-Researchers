import { cosine } from "./embed.js";

// "Three papers to read next" for one SIGDOC paper: shortlist by embedding
// similarity, let the model choose 3 and write the lines, then check every
// claim against the abstracts before anything is saved. Pure functions here;
// scripts/recs.js does the I/O.

export const SHORTLIST = 15;
export const PICKS = 3;
export const CAPS = { why: 35, summary: 55, future: 45 }; // words

const words = (s) => String(s ?? "").trim().split(/\s+/).filter(Boolean).length;
// Quote checks ignore case, punctuation and spacing differences only.
const squash = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function paperText(p) {
  return `Title: ${p.title}\n\nAbstract: ${p.abstract ?? ""}`.trim();
}

// Candidates most similar to the paper, never the paper itself.
export function shortlist({ paper, paperVec, pool, poolVecs, n = SHORTLIST }) {
  const own = squash(paper.title);
  return pool
    .map((c, i) => ({ c, score: cosine(paperVec, poolVecs[i]) }))
    .filter(({ c }) => squash(c.title) !== own)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map(({ c }) => c);
}

export function buildPrompt({ paper, abstract, candidates }) {
  const titleOnly = !abstract;
  return [
    "You help a researcher decide what to read next. Below is one researcher's SIGDOC 2026 paper and numbered candidate papers that are recent and topically close.",
    "",
    "Choose the 3 candidates most worth this researcher's time: relevant, different from each other, and each one giving a reason to read it today.",
    "",
    "For each chosen candidate write, in plain, specific language:",
    `- reason: why the researcher should read it, in under ${CAPS.why} words. Lead with the reader's benefit.`,
    `- summary: what the candidate did and found, in under ${CAPS.summary} words, using only its abstract.`,
    titleOnly
      ? "- next: set to null. The researcher's abstract is not available, so do not suggest follow-ups."
      : `- next: one concrete follow-up the researcher could try in their own work because of this candidate, under ${CAPS.future} words, phrased as a suggestion.`,
    "",
    "Rules:",
    "- Use only what the abstracts say. If an abstract does not support a claim, leave it out or say it is unclear. Do not exaggerate results and do not invent details.",
    "- Never claim to know the researcher's argument beyond what their abstract says.",
    titleOnly
      ? "- The researcher's abstract is missing. Pick on title and topic only, and say in `reason` that the match is on topic."
      : "",
    "- Evidence: for each pick give `candidate_quote`, an exact phrase (6 to 25 words) copied from the candidate's abstract, and" +
      (titleOnly ? " `paper_quote` as null." : " `paper_quote`, an exact phrase copied from the researcher's abstract that the reason or next step builds on."),
    "- Plain text only. No markdown, no quotation marks around the whole field, no word 'free'.",
    "",
    "RESEARCHER'S PAPER",
    paperText({ title: paper.title, abstract }),
    "",
    "CANDIDATES",
    ...candidates.map((c, i) => `[${i}] ${paperText(c)}`),
  ]
    .filter((line) => line !== "")
    .join("\n");
}

export const RESPONSE_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "picks",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["picks"],
      properties: {
        picks: {
          type: "array",
          minItems: PICKS,
          maxItems: PICKS,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["candidate", "reason", "summary", "next", "candidate_quote", "paper_quote"],
            properties: {
              candidate: { type: "integer" },
              reason: { type: "string" },
              summary: { type: "string" },
              next: { type: ["string", "null"] },
              candidate_quote: { type: "string" },
              paper_quote: { type: ["string", "null"] },
            },
          },
        },
      },
    },
  },
};

// Returns a list of problems; empty means the picks may be saved.
export function checkPicks({ picks, candidates, abstract }) {
  const problems = [];
  if (!Array.isArray(picks) || picks.length !== PICKS) return [`expected ${PICKS} picks`];
  const seen = new Set();
  const paperSquashed = squash(abstract);
  picks.forEach((p, i) => {
    const tag = `pick ${i + 1}`;
    const cand = candidates[p.candidate];
    if (!cand) return problems.push(`${tag}: candidate ${p.candidate} is not in the shortlist`);
    if (seen.has(p.candidate)) problems.push(`${tag}: duplicate candidate`);
    seen.add(p.candidate);
    for (const field of ["reason", "summary"]) {
      if (!p[field]?.trim()) problems.push(`${tag}: ${field} is empty`);
      else if (words(p[field]) > CAPS[field === "reason" ? "why" : "summary"] + 10) problems.push(`${tag}: ${field} is too long`);
    }
    if (abstract && !p.next?.trim()) problems.push(`${tag}: next is empty`);
    if (!abstract && p.next) problems.push(`${tag}: next must be null without an abstract`);
    if (p.next && words(p.next) > CAPS.future + 10) problems.push(`${tag}: next is too long`);
    if (!squash(cand.abstract).includes(squash(p.candidate_quote)) || words(p.candidate_quote) < 4) {
      problems.push(`${tag}: candidate_quote is not in the candidate's abstract`);
    }
    if (abstract && (!p.paper_quote || !paperSquashed.includes(squash(p.paper_quote)) || words(p.paper_quote) < 4)) {
      problems.push(`${tag}: paper_quote is not in the paper's abstract`);
    }
    if (/\bfree\b/i.test(`${p.reason} ${p.summary} ${p.next ?? ""}`)) problems.push(`${tag}: uses the word "free"`);
  });
  return problems;
}

// The saved shape the page renders (recs.json, keyed by paper DOI).
export function toRec(pick, candidate) {
  return {
    title: candidate.title,
    authors: candidate.authors,
    date: candidate.date,
    url: candidate.url,
    why: pick.reason.trim(),
    summary: pick.summary.trim(),
    ...(pick.next ? { future: pick.next.trim() } : {}),
  };
}
