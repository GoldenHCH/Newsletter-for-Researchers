import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { SLUGS_PATH } from "../src/authors.js";

// Personal QR cards for SIGDOC 2026 authors (Design Spec Issue 15, DESIGN.md
// print card, eng re-review N1/D5 + Q2/D8). Everything is laid out in points.
//   shop.pdf  8-up US Letter, 0.125in bleed, crop marks, rule edge to edge
//   home.pdf  Avery 8371 10-up perforated, no bleed, rule inset 0.125in

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SERIF_PATH = path.join(ROOT, "fonts", "SourceSerif4-Semibold.otf");
const DEFAULT_OUT = path.join(ROOT, "scripts", "out");

export const IN = 72;
export const LETTER = { w: 8.5 * IN, h: 11 * IN };
export const CARD = { w: 3.5 * IN, h: 2 * IN };
export const BLEED = 0.125 * IN;
// Keep crop marks and art clear of the printer's unprintable edge.
export const PAGE_SAFE = 0.25 * IN;
// Text and QR modules stay this far inside the trim.
export const TRIM_SAFE = 0.125 * IN;
export const QR_MIN_SYMBOL = 1.1 * IN;

const COLORS = { ink: "#000000", muted: "#556070", rule: "#C4343F", ruling: "#C7D5EA" };
const RULE_HEIGHT = 2.25; // 3px at 96dpi
// Shop cards are guillotine-cut, often about 1/32in off; keep 1/16in of rule inside the trim.
export const SHOP_RULE_IN_TRIM = 4.5;
const CROP = { length: 12, offset: 4.5, width: 0.25 };

export const COPY = {
  headline: "What to read after your paper.",
  multiPaper: "for your SIGDOC 2026 papers",
  wordmark: "Afterword",
  qrUrl: (s) => `https://afterword.fyi/c/${s}`,
  printedUrl: (s) => `afterword.fyi/a/${s}`,
};

// ---- Sheet imposition ----------------------------------------------------

export function sheetLayout(kind) {
  if (kind === "shop") {
    const cols = 2;
    const rows = 4;
    const cellW = CARD.w + 2 * BLEED;
    const cellH = CARD.h + 2 * BLEED;
    const left = (LETTER.w - cols * cellW) / 2;
    const top = (LETTER.h - rows * cellH) / 2;
    const cells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        cells.push({ x: left + c * cellW + BLEED, y: top + r * cellH + BLEED });
      }
    }
    const grid = { x: left, y: top, w: cols * cellW, h: rows * cellH };
    return { kind, page: LETTER, cols, rows, cells, bleed: BLEED, ruleInset: 0, grid, cropMarks: cropMarks(cells, grid) };
  }
  if (kind === "home") {
    // Avery 8371: 2 × 5, 3.5 × 2in, 0.75in side and 0.5in top margins, no gutters.
    const cols = 2;
    const rows = 5;
    const left = 0.75 * IN;
    const top = 0.5 * IN;
    const cells = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        cells.push({ x: left + c * CARD.w, y: top + r * CARD.h });
      }
    }
    const grid = { x: left, y: top, w: cols * CARD.w, h: rows * CARD.h };
    return { kind, page: LETTER, cols, rows, cells, bleed: 0, ruleInset: 0.125 * IN, grid, cropMarks: [] };
  }
  throw new Error(`Unknown sheet kind: ${kind}`);
}

function cropMarks(cells, grid) {
  const xs = [...new Set(cells.flatMap((c) => [c.x, c.x + CARD.w]))];
  const ys = [...new Set(cells.flatMap((c) => [c.y, c.y + CARD.h]))];
  const marks = [];
  const { length, offset } = CROP;
  for (const x of xs) {
    marks.push({ x1: x, y1: grid.y - offset - length, x2: x, y2: grid.y - offset });
    marks.push({ x1: x, y1: grid.y + grid.h + offset, x2: x, y2: grid.y + grid.h + offset + length });
  }
  for (const y of ys) {
    marks.push({ x1: grid.x - offset - length, y1: y, x2: grid.x - offset, y2: y });
    marks.push({ x1: grid.x + grid.w + offset, y1: y, x2: grid.x + grid.w + offset + length, y2: y });
  }
  return marks;
}

export function sheetsNeeded(count, layout) {
  return Math.ceil(count / layout.cells.length);
}

// Problems with a sheet layout; empty means it fits the page.
export function checkSheetFit(layout) {
  const problems = [];
  const { page, bleed } = layout;
  const inside = (x, y, w, h, margin) =>
    x >= margin - 1e-6 && y >= margin - 1e-6 && x + w <= page.w - margin + 1e-6 && y + h <= page.h - margin + 1e-6;
  layout.cells.forEach((c, i) => {
    if (!inside(c.x - bleed, c.y - bleed, CARD.w + 2 * bleed, CARD.h + 2 * bleed, 0)) {
      problems.push(`cell ${i} runs off the page`);
    }
    layout.cells.slice(i + 1).forEach((d, k) => {
      const overlapX = Math.min(c.x + CARD.w + bleed, d.x + CARD.w + bleed) - Math.max(c.x - bleed, d.x - bleed);
      const overlapY = Math.min(c.y + CARD.h + bleed, d.y + CARD.h + bleed) - Math.max(c.y - bleed, d.y - bleed);
      if (overlapX > 1e-6 && overlapY > 1e-6) problems.push(`cells ${i} and ${i + k + 1} overlap`);
    });
  });
  for (const m of layout.cropMarks) {
    const x = Math.min(m.x1, m.x2);
    const y = Math.min(m.y1, m.y2);
    if (!inside(x, y, Math.abs(m.x2 - m.x1), Math.abs(m.y2 - m.y1), PAGE_SAFE)) {
      problems.push(`crop mark at (${m.x1}, ${m.y1}) is within ${PAGE_SAFE}pt of the page edge`);
    }
  }
  if (layout.kind === "shop" && !inside(layout.grid.x, layout.grid.y, layout.grid.w, layout.grid.h, PAGE_SAFE)) {
    problems.push("bleed area is within the printer's unprintable edge");
  }
  return problems;
}

// ---- Card content --------------------------------------------------------

const WIN_ANSI_EXTRA = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
export function isWinAnsi(text) {
  return [...text].every((ch) => {
    const cp = ch.codePointAt(0);
    return (cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff) || WIN_ANSI_EXTRA.includes(ch);
  });
}

export function createMeasurer() {
  const doc = new PDFDocument({ autoFirstPage: false });
  doc.registerFont("serif", SERIF_PATH);
  return (text, font, size) => doc.font(font).fontSize(size).widthOfString(text);
}

// Largest size (step 0.5pt) at which text fits `width` in at most `maxLines`
// lines; two-line breaks (after a space or a hyphen) are balanced. One line is
// preferred down to `oneLineMin`.
export function fitText(text, { measure, font, width, max, min, maxLines = 1, oneLineMin = min }) {
  for (let size = max; size >= oneLineMin; size -= 0.5) {
    if (measure(text, font, size) <= width) return { size, lines: [text] };
  }
  if (maxLines < 2) return null;
  const breaksAfter = (re) => [...text.matchAll(re)].map((m) => m.index + 1).filter((i) => i < text.length);
  // Spaces first; break after a hyphen only when no space break fits.
  for (const breaks of [breaksAfter(/\s/g), breaksAfter(/[-–]/g)]) {
    for (let size = max; size >= min; size -= 0.5) {
      let best = null;
      for (const i of breaks) {
        const lines = [text.slice(0, i).trimEnd(), text.slice(i).trimStart()];
        const widest = Math.max(...lines.map((l) => measure(l, font, size)));
        if (widest <= width && (!best || widest < best.widest)) best = { lines, widest };
      }
      if (best) return { size, lines: best.lines };
    }
  }
  return null;
}

// Cut at a word boundary (characters only if one word is too long) with an ellipsis.
export function ellipsize(text, { measure, font, size, width, wrap = (t) => t }) {
  if (measure(wrap(text), font, size) <= width) return wrap(text);
  const words = text.split(/\s+/);
  for (let n = words.length - 1; n >= 1; n--) {
    const candidate = wrap(`${words.slice(0, n).join(" ").replace(/[\s.,;:–—-]+$/, "")}…`);
    if (measure(candidate, font, size) <= width) return candidate;
  }
  for (let n = text.length - 1; n >= 1; n--) {
    const candidate = wrap(`${text.slice(0, n).trimEnd()}…`);
    if (measure(candidate, font, size) <= width) return candidate;
  }
  return wrap("…");
}

export function qrMatrix(slug, version) {
  const qr = QRCode.create(COPY.qrUrl(slug), { errorCorrectionLevel: "M", ...(version ? { version } : {}) });
  return { size: qr.modules.size, version: qr.version, ecLevel: qr.errorCorrectionLevel.bit, dark: (r, c) => qr.modules.get(r, c) === 1 };
}

// One version for every card so all codes print at the same module size.
export function uniformQrVersion(slugs) {
  return Math.max(...slugs.map((s) => qrMatrix(s).version));
}

const M = {
  left: 14,
  top: 21,
  qrRight: 4, // quiet zone's outer edge from the right trim
  qrTop: 12, // clears the home file's inset rule
  gap: 4, // text column to quiet zone
  bottomBaseline: CARD.h - 13,
  qrSymbol: 80, // 1.11in, finder edge to finder edge
};

// Positions (points, relative to the card's trim origin) for one card.
export function layoutCard(entry, { measure, qrModules }) {
  const module = M.qrSymbol / qrModules;
  const quiet = 4 * module;
  const qrBox = M.qrSymbol + 2 * quiet;
  const qr = { x: CARD.w - M.qrRight - qrBox, y: M.qrTop, box: qrBox, module, quiet, symbol: M.qrSymbol };
  const colRight = qr.x - M.gap;
  const colWidth = colRight - M.left;

  const name = fitText(entry.name, { measure, font: "serif", width: colWidth, max: 18, min: 10, maxLines: 2, oneLineMin: 14 });
  if (!name) throw new Error(`Name does not fit the card: ${entry.name}`);
  // The name stays the largest line: a long name that drops below 15pt pulls the headline down with it.
  const head = fitText(COPY.headline, {
    measure,
    font: "serif",
    width: colWidth,
    max: Math.min(15, name.size),
    min: Math.min(11, name.size),
    maxLines: 2,
  });
  if (!head) throw new Error("Headline does not fit the card");

  const nameBaselines = name.lines.map((_, i) => M.top + 0.66 * name.size + i * 1.12 * name.size);
  const lastName = nameBaselines.at(-1);
  const headBaselines = head.lines.map((_, i) => lastName + 1.25 * head.size + 4 + i * 1.15 * head.size);
  const rulingY = headBaselines.at(-1) + 5;
  const titleBaseline = rulingY + 10;

  const multi = (entry.dois?.length ?? 1) > 1;
  const rawTitle = multi ? COPY.multiPaper : (entry.shortTitles?.[0] ?? entry.shortTitle ?? "");
  const titleFont = isWinAnsi(rawTitle) ? "Helvetica" : "serif";
  const titleText = multi
    ? ellipsize(rawTitle, { measure, font: titleFont, size: 8, width: colWidth })
    : ellipsize(rawTitle, { measure, font: titleFont, size: 8, width: colWidth, wrap: (t) => `for “${t}”` });

  const urlText = COPY.printedUrl(entry.slug);
  const urlRight = qr.x + qr.box - qr.quiet; // aligns with the QR's right finder edge
  const wordmarkWidth = measure(COPY.wordmark, "serif", 9);
  const urlMaxWidth = urlRight - (M.left + wordmarkWidth + 8);
  let urlSize = 8;
  while (urlSize > 6 && measure(urlText, "Helvetica", urlSize) > urlMaxWidth) urlSize -= 0.25;
  const urlWidth = measure(urlText, "Helvetica", urlSize);

  const layout = {
    colWidth,
    name: { ...name, x: M.left, baselines: nameBaselines },
    headline: { ...head, x: M.left, baselines: headBaselines },
    ruling: { x1: M.left, x2: colRight, y: rulingY },
    title: { text: titleText, font: titleFont, size: 8, x: M.left, baseline: titleBaseline, width: measure(titleText, titleFont, 8) },
    wordmark: { text: COPY.wordmark, size: 9, x: M.left, baseline: M.bottomBaseline },
    url: { text: urlText, size: urlSize, x: urlRight - urlWidth, baseline: M.bottomBaseline, width: urlWidth },
    qr,
  };
  const problems = checkCardFit(layout, measure);
  if (problems.length) throw new Error(`Card for ${entry.name} does not fit: ${problems.join("; ")}`);
  return layout;
}

// Problems with one card's layout; empty means everything sits in the safe area.
export function checkCardFit(layout, measure) {
  const problems = [];
  const { name, headline, title, wordmark, url, qr, colWidth } = layout;
  for (const line of name.lines) if (measure(line, "serif", name.size) > colWidth + 1e-6) problems.push("name too wide");
  for (const line of headline.lines) if (measure(line, "serif", headline.size) > colWidth + 1e-6) problems.push("headline too wide");
  if (title.width > colWidth + 1e-6) problems.push("title too wide");
  const wordmarkRight = wordmark.x + measure(wordmark.text, "serif", wordmark.size);
  if (url.x < wordmarkRight + 8 - 1e-6) problems.push("url collides with wordmark");
  if (url.size < 6) problems.push("url below 6pt");
  if (qr.symbol < QR_MIN_SYMBOL) problems.push("QR symbol under 1.1in");
  if (qr.x < 0 || qr.x + qr.box > CARD.w || qr.y + qr.box > CARD.h) problems.push("QR quiet zone off the card");
  const symbolRight = qr.x + qr.box - qr.quiet;
  const symbolBottom = qr.y + qr.box - qr.quiet;
  if (CARD.w - symbolRight < TRIM_SAFE || qr.y + qr.quiet < TRIM_SAFE) problems.push("QR modules inside trim margin");
  const textBottom = title.baseline + 2;
  if (textBottom > wordmark.baseline - 9 - 3) problems.push("left column runs into the bottom row");
  if (symbolBottom + qr.quiet > url.baseline - 6 - 2) problems.push("QR runs into the bottom row");
  if (wordmark.baseline + 2.5 > CARD.h - TRIM_SAFE) problems.push("bottom row inside trim margin");
  if (wordmark.x < TRIM_SAFE) problems.push("text inside left trim margin");
  return problems;
}

// ---- Drawing -------------------------------------------------------------

function drawCard(doc, layout, matrix, origin, sheet) {
  const { x: ox, y: oy } = origin;
  const b = sheet.bleed;
  doc.save();
  if (sheet.ruleInset) {
    const inset = sheet.ruleInset;
    doc.rect(ox + inset, oy + inset, CARD.w - 2 * inset, RULE_HEIGHT).fill(COLORS.rule);
  } else {
    doc.rect(ox - b, oy - b, CARD.w + 2 * b, b + SHOP_RULE_IN_TRIM).fill(COLORS.rule);
  }

  const text = (str, font, size, x, baseline, color) =>
    doc.font(font).fontSize(size).fillColor(color).text(str, ox + x, oy + baseline, { baseline: "alphabetic", lineBreak: false });

  layout.name.lines.forEach((line, i) => text(line, "serif", layout.name.size, layout.name.x, layout.name.baselines[i], COLORS.ink));
  layout.headline.lines.forEach((line, i) =>
    text(line, "serif", layout.headline.size, layout.headline.x, layout.headline.baselines[i], COLORS.ink)
  );
  doc
    .moveTo(ox + layout.ruling.x1, oy + layout.ruling.y)
    .lineTo(ox + layout.ruling.x2, oy + layout.ruling.y)
    .lineWidth(0.75)
    .strokeColor(COLORS.ruling)
    .stroke();
  text(layout.title.text, layout.title.font, layout.title.size, layout.title.x, layout.title.baseline, COLORS.muted);
  text(layout.wordmark.text, "serif", layout.wordmark.size, layout.wordmark.x, layout.wordmark.baseline, COLORS.ink);
  text(layout.url.text, "Helvetica", layout.url.size, layout.url.x, layout.url.baseline, COLORS.ink);

  // QR: horizontal runs of dark modules as vector rects, one fill.
  const { qr } = layout;
  const x0 = ox + qr.x + qr.quiet;
  const y0 = oy + qr.y + qr.quiet;
  for (let r = 0; r < matrix.size; r++) {
    let c = 0;
    while (c < matrix.size) {
      if (!matrix.dark(r, c)) {
        c++;
        continue;
      }
      const start = c;
      while (c < matrix.size && matrix.dark(r, c)) c++;
      doc.rect(x0 + start * qr.module, y0 + r * qr.module, (c - start) * qr.module, qr.module);
    }
  }
  doc.fill(COLORS.ink);
  doc.restore();
}

function drawCropMarks(doc, sheet) {
  doc.save().lineWidth(CROP.width).strokeColor("#000000");
  for (const m of sheet.cropMarks) doc.moveTo(m.x1, m.y1).lineTo(m.x2, m.y2);
  doc.stroke().restore();
}

export function prepareCards(entries) {
  const measure = createMeasurer();
  const version = uniformQrVersion(entries.map((e) => e.slug));
  return entries.map((entry) => {
    const matrix = qrMatrix(entry.slug, version);
    return { entry, matrix, layout: layoutCard(entry, { measure, qrModules: matrix.size }) };
  });
}

export async function renderSheetPdf(cards, kind, outPath) {
  const sheet = sheetLayout(kind);
  const problems = checkSheetFit(sheet);
  if (problems.length) throw new Error(`${kind} sheet does not fit: ${problems.join("; ")}`);

  const doc = new PDFDocument({
    size: [LETTER.w, LETTER.h],
    margin: 0,
    autoFirstPage: false,
    info: { Title: `Afterword cards (${kind})`, Creator: "scripts/cards.js" },
  });
  doc.registerFont("serif", SERIF_PATH);
  const done = new Promise((resolve, reject) => {
    const stream = createWriteStream(outPath);
    stream.on("finish", resolve);
    stream.on("error", reject);
    doc.pipe(stream);
  });

  const perSheet = sheet.cells.length;
  const pages = sheetsNeeded(cards.length, sheet);
  for (let p = 0; p < pages; p++) {
    doc.addPage({ size: [LETTER.w, LETTER.h], margin: 0 });
    cards.slice(p * perSheet, (p + 1) * perSheet).forEach((card, i) => {
      drawCard(doc, card.layout, card.matrix, sheet.cells[i], sheet);
    });
    drawCropMarks(doc, sheet);
  }
  doc.end();
  await done;
  return { path: outPath, pages, cards: cards.length };
}

async function main(argv) {
  const arg = (flag, fallback) => {
    const i = argv.indexOf(flag);
    return i === -1 ? fallback : argv[i + 1];
  };
  const slugsPath = path.resolve(arg("--slugs", SLUGS_PATH));
  const outDir = path.resolve(arg("--out", DEFAULT_OUT));
  if (!existsSync(slugsPath)) {
    throw new Error(`${slugsPath} not found. Run \`node src/authors.js\` first.`);
  }
  const entries = JSON.parse(await readFile(slugsPath, "utf8"));
  const cards = prepareCards(entries);
  for (const { entry, layout } of cards) {
    if (layout.title.font !== "Helvetica") {
      console.warn(`[cards] ${entry.slug}: title has characters Helvetica can't encode; set in Source Serif`);
    }
  }
  await mkdir(outDir, { recursive: true });
  for (const kind of ["shop", "home"]) {
    const result = await renderSheetPdf(cards, kind, path.join(outDir, `${kind}.pdf`));
    console.log(`[cards] ${kind}: ${result.cards} cards on ${result.pages} sheet(s) → ${result.path}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    console.error("[cards] Fatal:", err.message);
    process.exit(1);
  });
}
