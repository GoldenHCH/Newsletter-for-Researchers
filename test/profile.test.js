import { describe, it, expect } from "vitest";
import { buildProfile, dropOffTopic, guardMerged, nicheTags, positionWeight, recencyWeight, topicRarity, workWeight } from "../src/profile.js";

const today = new Date("2026-10-21");
const topic = (id, field, name = id) => ({ id, name, field, score: 1 });
const work = (over = {}) => ({
  id: "W1",
  doi: null,
  title: "A paper",
  date: "2026-10-16",
  abstract: "An abstract.",
  topics: [topic("T1", "Social Sciences")],
  keywords: [],
  position: "first",
  authorCount: 2,
  coauthors: [],
  related: [],
  ...over,
});

describe("profile weighting", () => {
  it("halves a paper's weight each year and favors the newest", () => {
    expect(recencyWeight("2026-10-21", today)).toBeCloseTo(1);
    expect(recencyWeight("2025-10-21", today)).toBeCloseTo(0.5, 2);
    expect(recencyWeight("2024-10-21", today)).toBeCloseTo(0.25, 2);
  });

  it("weights first and last authors fully, middle authors half, big teams very low", () => {
    expect(positionWeight("first", 4)).toBe(1);
    expect(positionWeight("last", 4)).toBe(1);
    expect(positionWeight("middle", 4)).toBe(0.5);
    expect(positionWeight("middle", 2)).toBe(1);
    expect(positionWeight("first", 12)).toBe(0.1);
    expect(workWeight(work({ position: "middle", authorCount: 5, date: "2025-10-21" }), today)).toBeCloseTo(0.25, 2);
  });

  it("ranks rare topics above broad ones and recent work above old", () => {
    expect(topicRarity(500)).toBeGreaterThan(topicRarity(500000));
    const tags = nicheTags(
      [work({ topics: [topic("BROAD", "Social Sciences"), topic("NICHE", "Social Sciences")] }), work({ date: "2023-11-01", topics: [topic("OLD", "Social Sciences")] })],
      { today, topicSizes: { BROAD: 900000, NICHE: 800, OLD: 800 } },
    );
    expect(tags.map((t) => t.id)).toEqual(["NICHE", "BROAD", "OLD"]);
  });

  it("weights rarer keywords above ones many SIGDOC authors share", () => {
    const tags = nicheTags([work({ topics: [], keywords: [{ name: "Usability", score: 1 }, { name: "Wildfire risk", score: 1 }] })], {
      today,
      keywordDf: { usability: 40, "wildfire risk": 1 },
      authorCount: 98,
    });
    expect(tags[0].name).toBe("Wildfire risk");
  });
});

describe("merged-profile guard", () => {
  const sigdoc = work({ id: "S", doi: "10.1145/3772063.1", coauthors: ["A9"] });
  const author = (works, totalWorks = 20) => ({ name: "Jordan Smith", authorId: "A1", sigdocDois: ["10.1145/3772063.1"], totalWorks, works: [sigdoc, ...works] });

  it("drops works in another domain that share no co-authors, and flags the profile", () => {
    const med = work({ id: "M", title: "Infection outcomes", topics: [topic("T9", "Medicine")], coauthors: ["X1"] });
    const g = guardMerged(author([med, work({ id: "E", topics: [topic("T2", "Computer Science")] })]));
    expect(g.works.map((w) => w.id)).toEqual(["S", "E"]);
    expect(g.dropped.map((w) => w.id)).toEqual(["M"]);
    expect(g.flagged).toBe(true);
    expect(g.reasons.join()).toMatch(/Infection outcomes/);
  });

  it("keeps an other-domain work linked by a co-author chain, and works with no topics", () => {
    const linked = work({ id: "L", topics: [topic("T9", "Nursing")], coauthors: ["A9"] });
    const chained = work({ id: "C", topics: [topic("T8", "Medicine")], coauthors: ["X1"], date: "2025-01-01" });
    const viaLinked = { ...linked, coauthors: ["A9", "X1"] };
    const g = guardMerged(author([viaLinked, chained, work({ id: "N", topics: [] })]));
    expect(g.dropped).toEqual([]);
    expect(g.flagged).toBe(false);
  });

  it("flags very large profiles for a hand check without dropping anything", () => {
    const g = guardMerged(author([], 200));
    expect(g.flagged).toBe(true);
    expect(g.reasons[0]).toMatch(/200 lifetime works/);
  });

  it("marks a profile built on the SIGDOC paper alone", () => {
    expect(buildProfile(author([]), { today }).basis).toBe("sigdoc");
    expect(buildProfile(author([work({ id: "E" })]), { today }).basis).toBe("history");
  });

  it("leaves out works a person excluded by hand", () => {
    const other = work({ id: "P", title: "Pharmacy roles" });
    expect(buildProfile(author([other]), { today, exclude: ["P"] }).works.map((w) => w.id)).toEqual(["S"]);
  });
});

describe("off-topic guard", () => {
  const sigdoc = work({ id: "S", doi: "10.1145/3772063.1", coauthors: ["A9"] });
  it("sets aside works far from the SIGDOC paper unless a co-author links them", () => {
    const far = work({ id: "F", coauthors: ["X1"] });
    const farButLinked = work({ id: "L", coauthors: ["A9"] });
    const near = work({ id: "N" });
    const { kept, dropped } = dropOffTopic([sigdoc, far, farButLinked, near], [1, 0.14, 0.1, 0.45], ["10.1145/3772063.1"]);
    expect(kept.map((w) => w.id)).toEqual(["S", "L", "N"]);
    expect(dropped.map((w) => w.id)).toEqual(["F"]);
  });
});
