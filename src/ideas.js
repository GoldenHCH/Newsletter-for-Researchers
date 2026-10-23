import { cosine } from "./embed.js";

// "Ideas for your next study" for one author: what their recent papers have
// already done and what they say is still open (limitations, open questions,
// next steps; each item backed by a quote), a shortlist of candidate papers
// close to those open items (among the ones close to their weighted profile,
// minus any they already cite), then three study ideas, each built on one
// candidate and one of the author's own papers, answering one of their open
// items where it can. Every quote is checked against the abstracts (and the
// future-work sections of full papers we have), and no idea may repeat what
// the author already did.
// Pure functions here; scripts/ideas.js does the I/O.

export const SHORTLIST = 15;
// The shortlist is drawn from this many candidates closest to the whole profile.
export const RELEVANT = 30;
export const IDEAS = 3;
export const CAPS = { idea: 20, why: 22 }; // words
export const DONE_MAX = 8;
export const OPEN_MAX = 6;
export const REPEAT_OVERLAP = 0.6;
// When the author names open items, this many ideas (at most one per item) must take one up.
export const MIN_OPEN_IDEAS = 2;

const words = (s) => String(s ?? "").trim().split(/\s+/).filter(Boolean).length;
// Quote checks ignore case, punctuation and spacing differences only.
export const squash = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export const quoted = (haystack, quote) => words(quote) >= 4 && squash(haystack).includes(squash(quote));

export function workText(w) {
  return `Title: ${w.title}\n\nAbstract: ${w.abstract ?? ""}`.trim();
}

// What a quote from the author's own work may come from: the abstract (or the
// title when OpenAlex has no abstract), plus the limitations and future-work
// sections of the full paper when scripts/fulltext.js found them.
export const ownSource = (w) => [w.abstract ?? w.title, w.futureText].filter(Boolean).join(" ");

// Average of the author's work vectors, each scaled by its profile weight.
export function profileVector(works, vecs) {
  const dim = vecs[0]?.length ?? 0;
  const out = new Array(dim).fill(0);
  works.forEach((w, i) => vecs[i].forEach((v, d) => (out[d] += v * (w.weight || 0.01))));
  return out;
}

// A paper the author's own works already cite is one they know: no news to them.
export function dropCited(pool, works) {
  const cited = new Set(works.flatMap((w) => w.references ?? []));
  return pool.filter((c) => !cited.has(c.id));
}

// What an open item is about, for embedding: the gist and the author's own words.
export const openText = (o) => `${o.text}. ${o.quote}`;

// Closeness to the whole profile only keeps the shortlist on topic: of the
// `relevant` closest candidates, take in turn the closest one to each open
// item until n are chosen, so every open item gets papers that bear on it.
// Without open items, the n closest to the profile.
export function shortlist({ profileVec, openVecs = [], pool, poolVecs, n = SHORTLIST, relevant = RELEVANT }) {
  const near = pool
    .map((c, i) => ({ c, v: poolVecs[i], score: cosine(profileVec, poolVecs[i]) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, openVecs.length ? relevant : n);
  if (!openVecs.length) return near.map(({ c }) => c);
  const queues = openVecs.map((o) => [...near].sort((a, b) => cosine(o, b.v) - cosine(o, a.v)));
  const picked = new Set();
  while (picked.size < Math.min(n, near.length)) {
    for (const q of queues) {
      const next = q.find(({ c }) => !picked.has(c));
      if (next && picked.size < n) picked.add(next.c);
    }
  }
  return [...picked];
}

const listWorks = (works) =>
  works.map(
    (w, i) =>
      `[W${i}] (${String(w.date).slice(0, 4)}) ${workText(w)}${w.abstract ? "" : " (no abstract: title only)"}${w.futureText ? `\n\nLimitations and future work (from the full paper): ${w.futureText}` : ""}`,
  );

export function buildDonePrompt({ works }) {
  return [
    "Below are a researcher's recent papers. Make two lists.",
    `1. done: what they have already done, so that new study ideas don't repeat it. Up to ${DONE_MAX} items. Each item is one method (e.g. interviews, corpus analysis), study population (e.g. secondary school teachers), or artifact (e.g. a toolkit they built). Be specific and short (under 12 words).`,
    `2. open: what the researcher themself says is still open: a limitation of their study, a question they leave unanswered, or a next step or future work they name. Up to ${OPEN_MAX} items, under 20 words each, in their terms. Where a paper has a "Limitations and future work" text, take the items from it first, and list each distinct limitation or next step it states before anything from an abstract. Only include what the text states or clearly implies; an empty list is fine.`,
    "For every item give `work`, the number of the paper it comes from, and `quote`, an exact phrase (4 to 25 words) copied from that paper's text (abstract, limitations and future work, or its title if it has no abstract) that shows it.",
    "Use only what the text says. Plain text, no markdown.",
    "",
    "PAPERS",
    ...listWorks(works),
  ].join("\n");
}

export const DONE_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "done",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["done", "open"],
      properties: {
        open: {
          type: "array",
          maxItems: OPEN_MAX,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["kind", "text", "work", "quote"],
            properties: {
              kind: { type: "string", enum: ["limitation", "open_question", "next_step"] },
              text: { type: "string" },
              work: { type: "integer" },
              quote: { type: "string" },
            },
          },
        },
        done: {
          type: "array",
          maxItems: DONE_MAX,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["kind", "text", "work", "quote"],
            properties: {
              kind: { type: "string", enum: ["method", "population", "artifact"] },
              text: { type: "string" },
              work: { type: "integer" },
              quote: { type: "string" },
            },
          },
        },
      },
    },
  },
};

// Checks both lists; each problem starts with "done N:" or "open N:" so a
// caller can drop just the failing items.
export function checkNotes({ done, open, works }) {
  const problems = [];
  for (const [list, items] of [["done", done], ["open", open]]) {
    (items ?? []).forEach((d, i) => {
      const w = works[d.work];
      if (!w) problems.push(`${list} ${i + 1}: work W${d.work} does not exist`);
      else if (!quoted(ownSource(w), d.quote)) problems.push(`${list} ${i + 1}: quote is not in W${d.work}`);
    });
  }
  return problems;
}

// What the model writes for each idea on the author page: a one-line idea and
// one Why sentence (DESIGN.md "Idea card"). src/send.js passes its own for the
// weekly email, which keeps headline / study / because.
export const IDEA_FIELDS = {
  lines: [
    `- idea: the study as one sentence of at most ${CAPS.idea} words, starting with a verb ("Interview ...", "Compare ..."): who or what they would study and how.`,
    `- why: one sentence of at most ${CAPS.why} words: how this takes up the researcher's OPEN item, or else their own words in paper_quote, and what the recommended paper adds, naming it and using only its abstract.`,
  ],
  names: "idea and why",
  why: "why",
};

// anchorLabel: where the researcher's one known paper appeared, "SIGDOC 2026"
// unless a page made on request says otherwise (scripts/request.js).
export function buildIdeasPrompt({ works, done, open = [], candidates, basis, anchorLabel = "SIGDOC 2026", fields = IDEA_FIELDS }) {
  return [
    "You help a researcher decide what study to run next. Below are their recent papers (newest first, the first ones matter most), what they have already done, and numbered candidate papers that are recent and close to their work.",
    basis === "sigdoc" ? `We only have this researcher's ${anchorLabel} paper, so build every idea on it.` : "",
    "",
    `Suggest ${IDEAS} distinct studies this researcher could run next. Each one must build on one candidate paper and one of the researcher's own papers, and must do something the researcher has not already done: a new method, population, setting or artifact.`,
    "",
    "For each idea write, in plain, specific language:",
    ...fields.lines,
    "- new_element: in a few words, what this study does that the researcher has not done.",
    "- answers: the number of the OPEN item this study takes up, or -1 if none.",
    open.length
      ? `Start from what the researcher says is still open (the limitations and future work they name). At least ${Math.min(open.length, MIN_OPEN_IDEAS)} of the ideas must take up an OPEN item: write the study as the next step on it, and say in \`${fields.why}\` what the recommended paper adds to it. Aim for all ${IDEAS} where candidates fit; use -1 only when none does.`
      : "",
    "",
    "Rules:",
    `- In ${fields.names}, name the recommended paper by its first author’s surname, for example "Sun’s study", so it cannot be read as the researcher's own paper. Never call it "this paper", "the paper", by its number or "the candidate".`,
    "- Use only what the abstracts say. Do not exaggerate results, do not promise outcomes, and do not invent details. Where a link between the papers is a guess, say so plainly (\"may\", \"could\").",
    "- Never claim to know the researcher's argument beyond what their abstracts say.",
    "- Do not suggest anything on the ALREADY DONE list again.",
    "- Evidence: give `candidate`, the candidate's number, and `candidate_quote`, an exact phrase (6 to 25 words) copied from its abstract; give `work`, the number of the researcher's paper the idea builds on, and `paper_quote`, an exact phrase (4 to 25 words) copied from that paper's abstract, or from its title if it has no abstract.",
    "- Plain text only. No markdown, no word 'free'.",
    "",
    "RESEARCHER'S PAPERS",
    ...listWorks(works),
    "",
    "ALREADY DONE",
    ...(done.length ? done.map((d) => `- ${d.kind}: ${d.text}`) : ["- (nothing listed)"]),
    "",
    "OPEN (what the researcher says is still open)",
    ...(open.length ? open.map((o, i) => `[O${i}] ${o.kind}: ${o.text} (W${o.work})`) : ["- (nothing listed)"]),
    "",
    "CANDIDATES",
    ...candidates.map((c, i) => `[${i}] ${c.authors?.[0] ? `First author: ${c.authors[0]}\n` : ""}${workText(c)}`),
  ]
    .filter((line, i, all) => line !== "" || all[i - 1] !== "")
    .join("\n");
}

export const IDEAS_FORMAT = {
  type: "json_schema",
  json_schema: {
    name: "ideas",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["ideas"],
      properties: {
        ideas: {
          type: "array",
          minItems: IDEAS,
          maxItems: IDEAS,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["idea", "why", "new_element", "answers", "candidate", "candidate_quote", "work", "paper_quote"],
            properties: {
              idea: { type: "string" },
              why: { type: "string" },
              new_element: { type: "string" },
              answers: { type: "integer" },
              candidate: { type: "integer" },
              candidate_quote: { type: "string" },
              work: { type: "integer" },
              paper_quote: { type: "string" },
            },
          },
        },
      },
    },
  },
};

const STOP = new Set("a an the and or of in on for to with by from at as is are be their they this that these those into about using use study studies how what who".split(" "));
const contentWords = (s) => squash(s).split(" ").filter((w) => w.length > 2 && !STOP.has(w));

// An idea repeats a done item when most of that item's content words
// reappear in what the idea says is new.
export function repeats(idea, item, threshold = REPEAT_OVERLAP) {
  const want = [...new Set(contentWords(item.text))];
  if (!want.length) return false;
  const have = new Set(contentWords(idea.new_element));
  return want.filter((w) => have.has(w)).length / want.length >= threshold;
}

// Promises the abstracts can't back.
const OVERCLAIM = /\b(will (prove|show|demonstrate|reveal)|guarantee[sd]?|definitely|certainly|proves?)\b/i;
const SUGGESTION = /\b(could|might|may|consider|try)\b/i;
const CANDIDATE_LEAK = /\bcandidate\s*\[?\d|\bthe candidate\b/i;

// Each field is present, at most `slack` words over its cap, and never names
// the recommended paper by an internal label; together they never overclaim
// or say "free".
function wordingProblems(idea, tag, caps, slack) {
  const problems = [];
  const fields = Object.keys(caps);
  for (const field of fields) {
    if (!idea[field]?.trim()) problems.push(`${tag}: ${field} is empty`);
    else if (words(idea[field]) > caps[field] + slack) problems.push(`${tag}: ${field} is too long`);
    if (CANDIDATE_LEAK.test(idea[field] ?? "")) problems.push(`${tag}: ${field} refers to the recommended paper by an internal candidate label`);
  }
  return problems;
}

function textProblems(text, tag) {
  const problems = [];
  if (OVERCLAIM.test(text)) problems.push(`${tag}: promises more than the abstracts support`);
  if (/\bfree\b/i.test(text)) problems.push(`${tag}: uses the word "free"`);
  return problems;
}

// The weekly email's ideas (src/send.js) keep the headline / study / because
// shape, and their study must read as a suggestion.
const WEEKLY_CAPS = { headline: 14, study: 60, because: 40 };

export function checkWording(idea, tag) {
  return [
    ...wordingProblems(idea, tag, WEEKLY_CAPS, 10),
    ...(SUGGESTION.test(idea.study ?? "") ? [] : [`${tag}: study is not phrased as a suggestion`]),
    ...textProblems(`${idea.headline} ${idea.study} ${idea.because}`, tag),
  ];
}

// The page's idea and why (see IDEA_FIELDS).
const checkIdeaWording = (idea, tag) => [...wordingProblems(idea, tag, CAPS, 4), ...textProblems(`${idea.idea} ${idea.why}`, tag)];

// Returns a list of problems; empty means the ideas may be saved. wording
// checks the text fields: src/send.js passes checkWording for its own shape.
export function checkIdeas({ ideas, candidates, works, done = [], open = [], wording = checkIdeaWording }) {
  if (!Array.isArray(ideas) || ideas.length !== IDEAS) return [`expected ${IDEAS} ideas`];
  const problems = [];
  const seen = new Set();
  ideas.forEach((idea, i) => {
    const tag = `idea ${i + 1}`;
    const cand = candidates[idea.candidate];
    const work = works[idea.work];
    if (!cand) problems.push(`${tag}: candidate ${idea.candidate} is not in the shortlist`);
    else {
      if (seen.has(idea.candidate)) problems.push(`${tag}: duplicate candidate`);
      seen.add(idea.candidate);
      if (!quoted(cand.abstract, idea.candidate_quote)) problems.push(`${tag}: candidate_quote is not in the candidate's abstract`);
    }
    if (idea.answers != null && idea.answers !== -1 && !open[idea.answers]) problems.push(`${tag}: open item O${idea.answers} does not exist`);
    if (!work) problems.push(`${tag}: work W${idea.work} does not exist`);
    else if (!quoted(ownSource(work), idea.paper_quote)) problems.push(`${tag}: paper_quote is not in W${idea.work}`);
    problems.push(...wording(idea, tag));
    const repeated = done.find((d) => repeats(idea, d));
    if (repeated) problems.push(`${tag}: repeats what the researcher already did (${repeated.text})`);
  });
  const need = Math.min(open.length, MIN_OPEN_IDEAS);
  const taken = new Set(ideas.map((i) => i.answers).filter((a) => a >= 0 && open[a]));
  if (taken.size < need) problems.push(`only ${taken.size} different open item(s) taken up by the ideas; at least ${need} must be (set \`answers\` to the item's number)`);
  return problems;
}

// The saved shape the page renders (ideas.json, keyed by slug). Every idea
// carries the author's own words: the open item it takes up, or else the
// checked quote from the paper it builds on.
export function toIdea(idea, candidate, work, open = [], works = []) {
  const item = idea.answers >= 0 ? open[idea.answers] : null;
  return {
    idea: idea.idea.trim(),
    why: idea.why.trim(),
    paper: { title: candidate.title, authors: candidate.authors, date: candidate.date, url: candidate.url },
    builtOn: work.title,
    youWrote: item
      ? { kind: item.kind, quote: item.quote.trim(), from: works[item.work]?.title ?? work.title }
      : { kind: "abstract", quote: idea.paper_quote.trim(), from: work.title },
  };
}

// Ideas that answer the author's own open items first, otherwise in the model's order.
export function orderIdeas(ideas) {
  return ideas.map((idea, i) => ({ idea, i })).sort((a, b) => (b.idea.answers >= 0) - (a.idea.answers >= 0) || a.i - b.i).map(({ idea }) => idea);
}
