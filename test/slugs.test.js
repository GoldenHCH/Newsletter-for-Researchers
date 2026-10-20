import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import {
  slug,
  shortTitle,
  paperNumber,
  buildAuthors,
  assignSlugs,
  fetchProceedingsWorks,
  EXPECTED,
  EXCLUDED_DOIS,
  PROCEEDINGS_DOI_PREFIX,
  SLUGS_PATH,
} from "../src/authors.js";

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/openalex-sample.json", import.meta.url), "utf8")
).results;

describe("slug(name)", () => {
  it.each([
    ["April L. O’Brien", "april-l-obrien"],
    ["April L. O'Brien", "april-l-obrien"],
    ["Lisa Melonçon", "lisa-meloncon"],
    ["Michaela Moura–Koçoğlu", "michaela-moura-kocoglu"],
    ["Fátima Gutiérrez Jhong", "fatima-gutierrez-jhong"],
    ["  Kristen   Moore ", "kristen-moore"],
    ["Søren Łukasz", "soren-lukasz"],
  ])("%s → %s", (name, expected) => {
    expect(slug(name)).toBe(expected);
  });
});

describe("shortTitle", () => {
  it("drops the subtitle after a colon and strips markup", () => {
    expect(shortTitle("Main Title: A Subtitle")).toBe("Main Title");
    expect(shortTitle("Short <i>Placeholder</i>")).toBe("Short Placeholder");
    expect(shortTitle("No subtitle here.")).toBe("No subtitle here");
  });
});

describe("buildAuthors", () => {
  const { works, authors } = buildAuthors(fixture);

  it("keeps proceedings papers only (no paratext, no Editors' Introduction, no other DOIs)", () => {
    expect(works.map((w) => w.doi)).toEqual([
      "10.1145/3772063.3841650",
      "10.1145/3772063.3841651",
      "10.1145/3772063.3841652",
      "10.1145/3772063.3841653",
    ]);
  });

  it("merges a multi-paper author into one entry", () => {
    const sam = authors.find((a) => a.name === "Sam O’Neill");
    expect(sam.papers.map((p) => p.doi)).toEqual(["10.1145/3772063.3841650", "10.1145/3772063.3841651"]);
    expect(authors).toHaveLength(6);
  });
});

describe("assignSlugs", () => {
  const { authors } = buildAuthors(fixture);

  it("appends the paper number on a collision", () => {
    const { entries } = assignSlugs(authors);
    const bySlug = Object.fromEntries(entries.map((e) => [e.slug, e.name]));
    expect(bySlug["jose-garcia"]).toBe("Jose Garcia");
    expect(bySlug["jose-garcia-3841653"]).toBe("José García");
    expect(paperNumber("https://doi.org/10.1145/3772063.3841653")).toBe("3841653");
  });

  it("records name, slug, DOIs and short titles", () => {
    const { entries } = assignSlugs(authors);
    expect(entries.find((e) => e.slug === "sam-oneill")).toEqual({
      name: "Sam O’Neill",
      slug: "sam-oneill",
      dois: ["10.1145/3772063.3841650", "10.1145/3772063.3841651"],
      shortTitles: [
        "Placeholder Title About Documentation Practice",
        "An Extremely Long Placeholder Title That Will Never Fit on One Line of an Index Card Without an Ellipsis",
      ],
    });
  });

  it("keeps frozen entries verbatim and mints only new names", () => {
    const frozen = [{ name: "Ana Lu", slug: "ana-lu-frozen", dois: ["x"], shortTitles: ["y"] }];
    const { entries, minted } = assignSlugs(authors, frozen);
    expect(entries.find((e) => e.name === "Ana Lu")).toEqual(frozen[0]);
    expect(minted.map((e) => e.name)).not.toContain("Ana Lu");
    expect(entries).toHaveLength(6);
  });

  it("keeps a frozen slug alive when OpenAlex edits the name", () => {
    const frozen = assignSlugs(authors).entries;
    const edited = authors.map((a) => (a.name === "Ana Lu" ? { ...a, name: "Ana M. Lu" } : a));
    const { entries, minted, missing } = assignSlugs(edited, frozen);
    expect(entries.find((e) => e.slug === "ana-lu").name).toBe("Ana Lu");
    expect(minted.map((e) => e.slug)).toEqual(["ana-m-lu"]);
    expect(missing).toEqual(["Ana Lu"]);
  });

  it("is a no-op on a second run over the same works", () => {
    const first = assignSlugs(authors).entries;
    const second = assignSlugs(authors, first);
    expect(second.minted).toEqual([]);
    expect(second.entries).toEqual(first);
  });
});

const hasSlugs = existsSync(SLUGS_PATH);
const frozen = hasSlugs ? JSON.parse(readFileSync(SLUGS_PATH, "utf8")) : [];

describe.skipIf(!hasSlugs)("slugs.json (frozen)", () => {
  it(`has ${EXPECTED.authors} authors, ${EXPECTED.multiPaper} with more than one paper`, () => {
    expect(frozen).toHaveLength(EXPECTED.authors);
    expect(frozen.filter((e) => e.dois.length > 1)).toHaveLength(EXPECTED.multiPaper);
  });

  it("every entry is complete, unique and resolves under the slug rule", () => {
    const slugs = new Set();
    for (const e of frozen) {
      expect(e.name, JSON.stringify(e)).toBeTruthy();
      expect(e.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(slugs.has(e.slug), `duplicate slug ${e.slug}`).toBe(false);
      slugs.add(e.slug);
      expect(e.dois.length).toBeGreaterThan(0);
      expect(e.shortTitles).toHaveLength(e.dois.length);
      for (const doi of e.dois) {
        expect(doi.startsWith(`${PROCEEDINGS_DOI_PREFIX}.`)).toBe(true);
        expect(EXCLUDED_DOIS.has(doi)).toBe(false);
      }
      const base = slug(e.name);
      expect([base, ...e.dois.map((d) => `${base}-${paperNumber(d)}`)]).toContain(e.slug);
    }
  });

  it(`covers ${EXPECTED.works} papers`, () => {
    expect(new Set(frozen.flatMap((e) => e.dois)).size).toBe(EXPECTED.works);
  });
});

// Network check, opt in with OPENALEX_LIVE=1: every current proceedings
// author already has a frozen slug.
describe.runIf(hasSlugs && process.env.OPENALEX_LIVE === "1")("slugs.json vs live OpenAlex", () => {
  it("every proceedings author is present in slugs.json", async () => {
    const { authors } = buildAuthors(await fetchProceedingsWorks());
    const { minted } = assignSlugs(authors, frozen);
    expect(minted.map((e) => e.name)).toEqual([]);
  }, 30_000);
});
