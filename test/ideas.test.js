import { describe, it, expect } from "vitest";
import { buildIdeasPrompt, checkIdeas, checkNotes, dropCited, orderIdeas, repeats, shortlist, toIdea } from "../src/ideas.js";
import { doiFromFile, futureSections } from "../scripts/fulltext.js";
import { fixCandidateLeak, fixIdeasFile, surnameOf } from "../scripts/fix-candidate-leak.js";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const works = [
  { title: "Teacher agency in AI-generated instruction", abstract: "We ran focus groups with secondary school teachers and found that teachers pushed back on full automation of their work.", date: "2026-10-16" },
  { title: "A title-only paper about wildfire risk maps", abstract: null, date: "2025-01-01" },
];
const candidates = [
  { title: "Teachers and automation", abstract: "Teachers handed some tasks to the AI but kept the final call on whether materials were ready for class.", authors: ["A B"], date: "2026-05-01", url: "https://example.org/1" },
  { title: "Dark mode interfaces", abstract: "Designers compare light and dark mode interfaces across several reading tasks and screen conditions.", authors: ["C D"], date: "2026-06-01", url: "https://example.org/2" },
  { title: "Math visuals", abstract: "We compare teacher control before, during and after generation of mathematics visuals in a study.", authors: ["E F"], date: "2026-07-01", url: "https://example.org/3" },
];
const done = [{ kind: "method", text: "focus groups with secondary school teachers", work: 0, quote: "focus groups with secondary school teachers" }];
const idea = (candidate, candidate_quote, extra = {}) => ({
  idea: "Log the revisions teachers make to AI drafts over a term",
  why: "Your teachers pushed back on automation, and B’s paper shows they keep the final call.",
  new_element: "revision logs over a term",
  candidate,
  candidate_quote,
  work: 0,
  paper_quote: "teachers pushed back on full automation",
  ...extra,
});
const ideas = () => [
  idea(0, "kept the final call on whether materials were ready"),
  idea(1, "compare light and dark mode interfaces across several reading tasks"),
  idea(2, "teacher control before, during and after generation", { work: 1, paper_quote: "paper about wildfire risk maps" }),
];

describe("checkIdeas", () => {
  it("accepts ideas whose quotes appear in the abstracts (or the title when there is none)", () => {
    expect(checkIdeas({ ideas: ideas(), candidates, works, done })).toEqual([]);
  });

  for (const field of ["idea", "why"]) {
    it.each(["Candidate 0 makes", "candidate 3 makes", "candidate [3] makes", "Candidate [13] makes", "The candidate maps", "the candidate paper maps"])(`rejects internal labels in ${field}: %s`, (label) => {
      const a = ideas();
      a[0][field] = `${label} a method you could test.`;
      expect(checkIdeas({ ideas: a, candidates, works, done })).toEqual([
        `idea 1: ${field} refers to the recommended paper by an internal candidate label`,
      ]);
    });
  }

  it("accepts subject-matter uses of candidates", () => {
    const a = ideas();
    a[0].idea = "Interview PhD candidates about supervision.";
    a[1].idea = "Ask a job candidate about the hiring process.";
    expect(checkIdeas({ ideas: a, candidates, works, done })).toEqual([]);
  });

  it("rejects quotes not in the candidate or the author's own paper", () => {
    const a = ideas();
    a[0].candidate_quote = "teachers loved the tool and wanted more of it";
    a[1].paper_quote = "students preferred the dark theme overall";
    const problems = checkIdeas({ ideas: a, candidates, works, done }).join();
    expect(problems).toMatch(/candidate_quote/);
    expect(problems).toMatch(/paper_quote is not in W0/);
  });

  it("rejects an idea that repeats the already-done list", () => {
    const a = ideas();
    a[0].new_element = "focus groups with secondary school teachers";
    expect(checkIdeas({ ideas: a, candidates, works, done }).join()).toMatch(/repeats what the researcher already did/);
    expect(repeats({ new_element: "secondary school teacher focus groups" }, done[0])).toBe(true);
    expect(repeats({ new_element: "diary study with preservice teachers" }, done[0])).toBe(false);
  });

  it("rejects overclaims and the word free, but not a plain verb-first idea", () => {
    const a = ideas();
    a[0].idea = "Log revisions teachers make to AI drafts.";
    expect(checkIdeas({ ideas: a, candidates, works, done })).toEqual([]);
    a[1].why = "This will prove that teachers keep control.";
    a[2].idea = "Build a free tool for teachers";
    expect(checkIdeas({ ideas: a, candidates, works, done })).toEqual([
      "idea 2: promises more than the abstracts support",
      'idea 3: uses the word "free"',
    ]);
  });

  it("rejects an empty idea or why, and one more than four words over its cap", () => {
    const n = (count) => Array.from({ length: count }, (_, i) => `word${i}`).join(" ");
    const a = ideas();
    a[0].idea = n(24);
    a[1].why = n(26);
    expect(checkIdeas({ ideas: a, candidates, works, done })).toEqual([]);
    a[0].idea = n(25);
    a[1].why = n(27);
    a[2].idea = " ";
    expect(checkIdeas({ ideas: a, candidates, works, done })).toEqual([
      "idea 1: idea is too long",
      "idea 2: why is too long",
      "idea 3: idea is empty",
    ]);
  });

  it("rejects duplicates, unknown papers and the wrong count", () => {
    const a = ideas();
    a[1] = { ...a[0] };
    a[2].work = 7;
    const problems = checkIdeas({ ideas: a, candidates, works, done }).join();
    expect(problems).toMatch(/duplicate/);
    expect(problems).toMatch(/W7 does not exist/);
    expect(checkIdeas({ ideas: ideas().slice(0, 2), candidates, works })).toEqual(["expected 3 ideas"]);
  });
});

describe("fixCandidateLeak", () => {
  it.each([
    ["Candidate 0 makes a case.", "Sun’s paper makes a case."],
    ["candidate [13] makes a case.", "Sun’s paper makes a case."],
    ["You could adapt Candidate 10’s framework.", "You could adapt Sun’s framework."],
    ["Candidate 0's method helps. Candidate [2] adds context.", "Sun’s method helps. Sun’s paper adds context."],
    ["The candidate paper maps a problem; the candidate adds context.", "Sun’s paper maps a problem; Sun’s paper adds context."],
    ["Candidate offers a method.", "Sun’s paper offers a method."],
    ["The candidate abstract studies how teams learn.", "Sun’s abstract studies how teams learn."],
    ["Candidate 4 says teams learn.", "Sun’s abstract says teams learn."],
    ["Candidate 4 found that teams learn.", "Sun’s study found that teams learn."],
    ["The candidate paper’s model fits.", "Sun’s paper’s model fits."],
    ["PhD candidates could interview a job candidate.", "PhD candidates could interview a job candidate."],
  ])("names the recommended paper by its first author: %s", (before, after) => {
    expect(fixCandidateLeak(before, "Sun")).toBe(after);
    expect(fixCandidateLeak(after, "Sun")).toBe(after);
  });

  it("needs a surname when a label is there", () => {
    expect(() => fixCandidateLeak("Candidate 0 adds context.")).toThrow(/surname/);
    expect(fixCandidateLeak("PhD candidates adapt.")).toBe("PhD candidates adapt.");
  });
});

describe("surnameOf", () => {
  it.each([
    ["Xinzhu Sun", "Sun"],
    ["Kellie M. Gray", "Gray"],
    ["Ladislava Zbiejczuk Suchá", "Zbiejczuk Suchá"],
    ["Maimoona Al Abri", "Al Abri"],
    ["Pieter van der Berg", "van der Berg"],
    ["Daniel Gaspar-Figueiredo", "Gaspar-Figueiredo"],
    ["Elif Büşra KOCALAN", "Kocalan"],
    ["JOSEFA P. DAMPILAG", "Dampilag"],
    ["Rathiulung Elias KC", "KC"],
    ["Kiruthik Kumar J", "Kumar"],
    ["Snehal .", "Snehal"],
    ["Vyshak. R", "Vyshak"],
    ["Елена Викторовна Тихонова", "Tikhonova"],
  ])("%s", (author, surname) => {
    expect(surnameOf(author)).toBe(surname);
  });
});

describe("fixIdeasFile", () => {
  const entry = (because, study = "You could run a study.") => ({
    ideas: [{ headline: "An idea", study, because, paper: { authors: ["Xinzhu Sun", "Lee Wu"] } }],
  });

  it("rewrites labels with the first author once, and a second run changes nothing", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "ideas-")), "ideas.json");
    await writeFile(file, JSON.stringify({ a: entry("Candidate 3 shows teachers keep the final call.") }, null, 2) + "\n");
    const log = console.log;
    console.log = () => {};
    try {
      expect(await fixIdeasFile(file)).toBe(1);
      const once = await readFile(file, "utf8");
      expect(JSON.parse(once).a.ideas[0].because).toBe("Sun’s paper shows teachers keep the final call.");
      expect(await fixIdeasFile(file)).toBe(0);
      expect(await readFile(file, "utf8")).toBe(once);
    } finally {
      console.log = log;
    }
  });

  it("leaves no label or bare 'the paper' in the saved ideas", async () => {
    // Saved ideas have either shape: idea / why, or the older headline / study / because.
    const saved = JSON.parse(await readFile(new URL("../ideas.json", import.meta.url), "utf8"));
    for (const [slug, { ideas: list }] of Object.entries(saved)) {
      list.forEach((i, n) => {
        for (const field of ["idea", "why", "headline", "study", "because"].filter((f) => f in i)) {
          expect(i[field], `${slug} idea ${n} ${field}`).not.toMatch(/\bcandidate\s*\[?\d|\bthe candidate\b/i);
        }
        expect(i.why ?? i.because, `${slug} idea ${n} why`).not.toMatch(/^(?:the|this) paper\b/i);
      });
    }
  });
});

describe("shortlist", () => {
  // Two-dimensional vectors: x is "on the author's topic", y splits the open items.
  const pool = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  const poolVecs = [[1, 0], [0.9, 0.4], [0.9, -0.4], [0.7, 0.7], [0, 1]];
  const profileVec = [1, 0];

  it("without open items, takes the candidates closest to the profile", () => {
    expect(shortlist({ profileVec, pool, poolVecs, n: 2 }).map((c) => c.id)).toEqual(["a", "b"]);
  });

  it("takes the closest candidate to each open item in turn, from the relevant ones only", () => {
    const openVecs = [[0, 1], [0, -1]];
    // e is the closest to the first open item but too far from the profile.
    expect(shortlist({ profileVec, openVecs, pool, poolVecs, n: 3, relevant: 4 }).map((c) => c.id)).toEqual(["d", "c", "b"]);
    expect(shortlist({ profileVec, openVecs, pool, poolVecs, n: 9, relevant: 4 })).toHaveLength(4);
  });

  it("drops candidates the author's works already cite", () => {
    const own = [{ references: ["b"] }, { references: ["d"] }, {}];
    expect(dropCited(pool, own).map((c) => c.id)).toEqual(["a", "c", "e"]);
  });
});

describe("already-done list, prompt and saved shape", () => {
  it("checks each done and open item's quote against its own paper, including full-text future work", () => {
    expect(checkNotes({ done, open: [], works })).toEqual([]);
    expect(checkNotes({ done: [{ ...done[0], work: 1 }], open: [], works }).join()).toMatch(/^done 1: quote is not in W1/);
    const withText = [works[0], { ...works[1], futureText: "Future work should test the maps with rural fire chiefs." }];
    const open = [{ kind: "next_step", text: "test maps with fire chiefs", work: 1, quote: "test the maps with rural fire chiefs" }];
    expect(checkNotes({ done: [], open, works: withText })).toEqual([]);
    expect(checkNotes({ done: [], open, works }).join()).toMatch(/^open 1:/);
  });

  it("puts ideas that answer the author's open items first and keeps their words", () => {
    const open = [{ kind: "limitation", text: "only one school", work: 0, quote: "teachers pushed back on full automation" }];
    const a = ideas().map((x, i) => ({ ...x, answers: i === 2 ? 0 : -1 }));
    expect(checkIdeas({ ideas: a, candidates, works, done, open })).toEqual([]);
    expect(checkIdeas({ ideas: a.map((x) => ({ ...x, answers: 4 })), candidates, works, done, open }).join()).toMatch(/O4 does not exist/);
    const ordered = orderIdeas(a);
    expect(ordered[0].answers).toBe(0);
    expect(toIdea(ordered[0], candidates[2], works[1], open, works).youWrote).toEqual({ kind: "limitation", quote: "teachers pushed back on full automation", from: works[0].title });
    expect(toIdea(ordered[1], candidates[0], works[0], open, works).youWrote).toEqual({ kind: "abstract", quote: "teachers pushed back on full automation", from: works[0].title });
  });

  it("requires ideas to take up the author's own open items, up to two different ones", () => {
    const open = [
      { kind: "limitation", text: "only one school", work: 0, quote: "teachers pushed back on full automation" },
      { kind: "next_step", text: "try rural schools", work: 0, quote: "teachers pushed back on full automation" },
      { kind: "open_question", text: "long-term use", work: 0, quote: "teachers pushed back on full automation" },
    ];
    const answering = (...answers) => ideas().map((x, i) => ({ ...x, answers: answers[i] ?? -1 }));
    expect(checkIdeas({ ideas: answering(0, 1), candidates, works, done, open })).toEqual([]);
    expect(checkIdeas({ ideas: answering(0), candidates, works, done, open }).join()).toMatch(/only 1 different open item\(s\) taken up by the ideas; at least 2 must be/);
    expect(checkIdeas({ ideas: answering(0, 0), candidates, works, done, open }).join()).toMatch(/only 1 different open item/);
    expect(checkIdeas({ ideas: answering(0), candidates, works, done, open: open.slice(0, 1) })).toEqual([]);
    expect(checkIdeas({ ideas: answering(), candidates, works, done, open: [] })).toEqual([]);
    expect(buildIdeasPrompt({ works, done, open, candidates, basis: "history" })).toMatch(/At least 2 of the ideas must take up an OPEN item/);
  });

  it("pulls limitations and future work out of a paper's text", () => {
    const raw = [
      "5 FINDINGS", "Teachers liked it.",
      "6 LIMITATIONS AND FUTURE WORK", "Our sample was one dis-", "trict. Future work should include rural schools.",
      "7 CONCLUSION", "We conclude things.",
      "REFERENCES", "[1] Someone. Limitations of everything.",
    ].join("\n");
    const text = futureSections(raw);
    expect(text).toMatch(/^LIMITATIONS AND FUTURE WORK: Our sample was one district\. Future work/);
    expect(text).not.toMatch(/conclude|Someone/);
    expect(futureSections("1 INTRO\nStuff.\n4 CONCLUSION\nWe found X.")).toMatch(/We found X/);
    expect(futureSections("Plain text. Further research is needed on Y. The end.")).toBe("Further research is needed on Y.");
    expect(doiFromFile("10.1145_3772063.3841647.pdf")).toBe("10.1145/3772063.3841647");
  });

  it("tells the model when only the SIGDOC paper is known and lists what is done", () => {
    const prompt = buildIdeasPrompt({ works, done, candidates, basis: "sigdoc" });
    expect(prompt).toMatch(/only have this researcher's SIGDOC 2026 paper/);
    expect(prompt).toMatch(/method: focus groups/);
    expect(prompt).toContain("[0] First author: A B\nTitle: Teachers and automation");
    expect(prompt).toContain("[2] First author: E F\nTitle: Math visuals");
    expect(prompt).not.toMatch(/\[W\d+\][^\n]*\nFirst author/);
    expect(prompt).toContain('name the recommended paper by its first author’s surname, for example "Sun’s study"');
    expect(prompt).toContain('Never call it "this paper", "the paper", by its number or "the candidate"');
    expect(prompt).toMatch(/- idea: the study as one sentence of at most 20 words, starting with a verb/);
    expect(prompt).toMatch(/- why: one sentence of at most 22 words: how this takes up the researcher's OPEN item, or else their own words in paper_quote, and what the recommended paper adds/);
    expect(prompt).not.toMatch(/headline|You could|because/);
    expect(buildIdeasPrompt({ works, done: [], candidates, basis: "history" })).not.toMatch(/only have/);
  });

  it("saves the shape the page renders, with the author's own words from the paper it builds on", () => {
    expect(toIdea(ideas()[0], candidates[0], works[0])).toEqual({
      idea: "Log the revisions teachers make to AI drafts over a term",
      why: "Your teachers pushed back on automation, and B’s paper shows they keep the final call.",
      paper: { title: "Teachers and automation", authors: ["A B"], date: "2026-05-01", url: "https://example.org/1" },
      builtOn: "Teacher agency in AI-generated instruction",
      youWrote: { kind: "abstract", quote: "teachers pushed back on full automation", from: "Teacher agency in AI-generated instruction" },
    });
  });
});
