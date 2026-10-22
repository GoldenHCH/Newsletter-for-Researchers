import { describe, it, expect } from "vitest";
import { buildPrompt, checkPicks, shortlist, toRec } from "../src/recs.js";

const abstract = "We interviewed ten teachers about automation and found that teachers pushed back on full automation of their work.";
const candidates = [
  { title: "Teachers and automation", abstract: "Teachers handed some tasks to the AI but kept the final call on whether materials were ready for class.", authors: ["A B"], date: "2026-05-01", url: "https://example.org/1" },
  { title: "Dark mode interfaces", abstract: "Designers compare light and dark mode interfaces across several reading tasks and screen conditions.", authors: ["C D"], date: "2026-06-01", url: "https://example.org/2" },
  { title: "Math visuals", abstract: "We compare teacher control before, during and after generation of mathematics visuals in a study.", authors: ["E F"], date: "2026-07-01", url: "https://example.org/3" },
];
const good = (i, quote, extra = {}) => ({
  candidate: i,
  reason: "Shows how teachers keep the final call.",
  summary: "Teachers delegated some tasks to the AI.",
  next: "Try a think-aloud follow-up.",
  candidate_quote: quote,
  paper_quote: "teachers pushed back on full automation",
  ...extra,
});
const picks = () => [
  good(0, "kept the final call on whether materials were ready"),
  good(1, "compare light and dark mode interfaces across several reading tasks"),
  good(2, "teacher control before, during and after generation"),
];

describe("shortlist", () => {
  it("never returns the paper itself and keeps the closest first", () => {
    const pool = [{ title: "My Paper!" }, { title: "Near" }, { title: "Far" }];
    const out = shortlist({
      paper: { title: "my paper" },
      paperVec: [1, 0],
      pool,
      poolVecs: [[1, 0], [0.9, 0.1], [0, 1]],
      n: 2,
    });
    expect(out.map((c) => c.title)).toEqual(["Near", "Far"]);
  });
});

describe("checkPicks", () => {
  it("accepts picks whose quotes appear in the abstracts", () => {
    expect(checkPicks({ picks: picks(), candidates, abstract })).toEqual([]);
  });

  it("rejects a quote that is not in the candidate's abstract", () => {
    const p = picks();
    p[0].candidate_quote = "teachers loved the tool and wanted more of it";
    expect(checkPicks({ picks: p, candidates, abstract }).join()).toMatch(/candidate_quote/);
  });

  it("rejects a quote that is not in the researcher's abstract", () => {
    const p = picks();
    p[1].paper_quote = "students preferred the dark theme overall";
    expect(checkPicks({ picks: p, candidates, abstract }).join()).toMatch(/paper_quote/);
  });

  it("rejects duplicates, unknown candidates and the wrong count", () => {
    const dup = picks();
    dup[1] = { ...dup[0] };
    expect(checkPicks({ picks: dup, candidates, abstract }).join()).toMatch(/duplicate/);
    const bad = picks();
    bad[2].candidate = 9;
    expect(checkPicks({ picks: bad, candidates, abstract }).join()).toMatch(/not in the shortlist/);
    expect(checkPicks({ picks: picks().slice(0, 2), candidates, abstract })).toEqual(["expected 3 picks"]);
  });

  it("requires next steps with an abstract, and forbids them without one", () => {
    const missing = picks();
    missing[0].next = null;
    expect(checkPicks({ picks: missing, candidates, abstract }).join()).toMatch(/next is empty/);
    const titleOnly = picks().map((p) => ({ ...p, paper_quote: null }));
    expect(checkPicks({ picks: titleOnly, candidates, abstract: null }).join()).toMatch(/next must be null/);
    const ok = titleOnly.map((p) => ({ ...p, next: null }));
    expect(checkPicks({ picks: ok, candidates, abstract: null })).toEqual([]);
  });

  it("rejects the word free and over-long lines", () => {
    const p = picks();
    p[0].reason = "Free to read and useful.";
    expect(checkPicks({ picks: p, candidates, abstract }).join()).toMatch(/free/);
    const long = picks();
    long[0].summary = Array(80).fill("word").join(" ");
    expect(checkPicks({ picks: long, candidates, abstract }).join()).toMatch(/too long/);
  });
});

describe("buildPrompt and toRec", () => {
  it("tells the model not to suggest follow-ups without an abstract", () => {
    expect(buildPrompt({ paper: { title: "T" }, abstract: null, candidates })).toMatch(/next: set to null/);
    expect(buildPrompt({ paper: { title: "T" }, abstract, candidates })).toMatch(/concrete follow-up/);
  });

  it("saves the shape the page renders and omits next when null", () => {
    const rec = toRec({ ...picks()[0], next: null }, candidates[0]);
    expect(rec).toMatchObject({ title: "Teachers and automation", url: "https://example.org/1", why: expect.any(String) });
    expect(rec).not.toHaveProperty("future");
  });
});
