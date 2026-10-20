import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildAuthors, assignSlugs, SLUGS_PATH, EXPECTED } from "../src/authors.js";
import {
  IN,
  CARD,
  BLEED,
  LETTER,
  QR_MIN_SYMBOL,
  SHOP_RULE_IN_TRIM,
  COPY,
  sheetLayout,
  checkSheetFit,
  sheetsNeeded,
  createMeasurer,
  checkCardFit,
  prepareCards,
  renderSheetPdf,
  qrMatrix,
} from "../scripts/cards.js";

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/openalex-sample.json", import.meta.url), "utf8")
).results;
const fixtureEntries = assignSlugs(buildAuthors(fixture).authors).entries;

const pdfPageCount = (file) => (readFileSync(file, "latin1").match(/\/Type \/Page\b/g) ?? []).length;

describe("sheet layouts", () => {
  it("shop: 8-up with 0.125in bleed fits US Letter with crop marks", () => {
    const shop = sheetLayout("shop");
    expect(shop.cells).toHaveLength(8);
    expect(shop.bleed).toBe(BLEED);
    expect(shop.cropMarks.length).toBeGreaterThan(0);
    expect(checkSheetFit(shop)).toEqual([]);
    // Neighbours are two bleeds apart, so each card keeps its own bleed.
    expect(shop.cells[1].x - shop.cells[0].x).toBeCloseTo(CARD.w + 2 * BLEED);
    expect(shop.cells[2].y - shop.cells[0].y).toBeCloseTo(CARD.h + 2 * BLEED);
  });

  it("home: Avery 8371 10-up (0.75in sides, 0.5in top, no gutters), rule inset 0.125in", () => {
    const home = sheetLayout("home");
    expect(home.cells).toHaveLength(10);
    expect(home.cells[0]).toEqual({ x: 0.75 * IN, y: 0.5 * IN });
    expect(home.cells[9]).toEqual({ x: 0.75 * IN + CARD.w, y: 0.5 * IN + 4 * CARD.h });
    expect(home.bleed).toBe(0);
    expect(home.ruleInset).toBe(0.125 * IN);
    expect(checkSheetFit(home)).toEqual([]);
  });

  it("rejects 10-up with bleed (11.25in tall), so the fit check has teeth", () => {
    const shop = sheetLayout("shop");
    const cells = [];
    for (let r = 0; r < 5; r++)
      for (let c = 0; c < 2; c++)
        cells.push({ x: 0.5 * IN + c * (CARD.w + 2 * BLEED) + BLEED, y: -0.125 * IN + r * (CARD.h + 2 * BLEED) + BLEED });
    expect(checkSheetFit({ ...shop, cells, cropMarks: [] }).length).toBeGreaterThan(0);
    expect(5 * (CARD.h + 2 * BLEED)).toBeGreaterThan(LETTER.h);
  });

  it(`${EXPECTED.authors} cards need 13 shop sheets and 10 home sheets`, () => {
    expect(sheetsNeeded(EXPECTED.authors, sheetLayout("shop"))).toBe(13);
    expect(sheetsNeeded(EXPECTED.authors, sheetLayout("home"))).toBe(10);
  });
});

describe("card layout", () => {
  const measure = createMeasurer();
  const cards = prepareCards(fixtureEntries);

  it("every card fits its safe area, with a QR of at least 1.1in", () => {
    for (const { layout } of cards) {
      expect(checkCardFit(layout, measure)).toEqual([]);
      expect(layout.qr.symbol).toBeGreaterThanOrEqual(QR_MIN_SYMBOL);
      expect(layout.title.text.length).toBeGreaterThan(0);
    }
  });

  it("QR encodes /c/<slug> at error correction M with one version for all cards", () => {
    expect(COPY.qrUrl("ana-lu")).toBe("https://afterword.fyi/c/ana-lu");
    const versions = new Set(cards.map((c) => c.matrix.version));
    expect(versions.size).toBe(1);
    expect(qrMatrix("ana-lu").ecLevel).toBe(0); // qrcode's bit for M
  });

  it("cuts long titles at a word with an ellipsis and labels multi-paper cards", () => {
    const long = cards.find((c) => c.entry.slug === "bartholomew-featherstone-kowalczyk");
    expect(long.layout.title.text).toMatch(/^for “.+…”$/);
    expect(long.layout.title.text).not.toMatch(/\s…/);
    const multi = cards.find((c) => c.entry.slug === "sam-oneill");
    expect(multi.layout.title.text).toBe("for your SIGDOC 2026 papers");
    expect(multi.layout.url.text).toBe("afterword.fyi/a/sam-oneill");
  });

  it("a name that needs 10pt keeps the headline no larger than the name", () => {
    const [card] = prepareCards([
      {
        name: "Reliance Chekwubechukwu Enwerem",
        slug: "reliance-chekwubechukwu-enwerem",
        dois: ["10.1145/3772063.3841700"],
        shortTitles: ["Humoring Health Risks"],
      },
    ]);
    expect(card.layout.name.lines).toHaveLength(2);
    expect(card.layout.name.size).toBeGreaterThanOrEqual(10);
    expect(card.layout.headline.size).toBeLessThanOrEqual(card.layout.name.size);
    expect(checkCardFit(card.layout, measure)).toEqual([]);
  });

  it("shop rule keeps 1/16in inside the trim so a guillotine cut can't remove it", () => {
    expect(SHOP_RULE_IN_TRIM).toBeGreaterThanOrEqual(IN / 16);
  });

  it("card copy never says free", () => {
    const strings = [
      COPY.headline,
      COPY.multiPaper,
      COPY.wordmark,
      ...cards.flatMap(({ layout }) => [...layout.name.lines, ...layout.headline.lines, layout.title.text, layout.wordmark.text, layout.url.text]),
    ];
    for (const s of strings) expect(s).not.toMatch(/free/i);
  });
});

describe("PDF output", () => {
  it("renders one card per entry on both sheets", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "cards-"));
    const cards = prepareCards(fixtureEntries);
    for (const [kind, perSheet] of [["shop", 8], ["home", 10]]) {
      const out = await renderSheetPdf(cards, kind, path.join(dir, `${kind}.pdf`));
      expect(out.cards).toBe(fixtureEntries.length);
      expect(pdfPageCount(out.path)).toBe(Math.ceil(fixtureEntries.length / perSheet));
    }
  });
});

const hasSlugs = existsSync(SLUGS_PATH);

describe.skipIf(!hasSlugs)("slugs.json cards", () => {
  it("card count = slugs.json count, and every card lays out", async () => {
    const entries = JSON.parse(readFileSync(SLUGS_PATH, "utf8"));
    const cards = prepareCards(entries); // throws if any card doesn't fit
    expect(cards).toHaveLength(entries.length);
    const dir = mkdtempSync(path.join(tmpdir(), "cards-"));
    const shop = await renderSheetPdf(cards, "shop", path.join(dir, "shop.pdf"));
    const home = await renderSheetPdf(cards, "home", path.join(dir, "home.pdf"));
    expect(shop.cards).toBe(entries.length);
    expect(home.cards).toBe(entries.length);
    expect(pdfPageCount(shop.path)).toBe(Math.ceil(entries.length / 8));
    expect(pdfPageCount(home.path)).toBe(Math.ceil(entries.length / 10));
  }, 60_000);
});
