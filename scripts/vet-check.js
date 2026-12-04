import dotenv from "dotenv";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { VET_MODEL, cardText, parseArxivId, vetPaper } from "../src/vet.js";

// T1, the 10-paper run: vets papers one after another and reports how many
// got a card, how many quotes survived the check, seconds and cost per vet.
// Fewer than 7 of 10 with a card means stop (docs/designs/vet-card.md).
//   node scripts/vet-check.js               the ten papers below
//   node scripts/vet-check.js <id> [<id>…]  these papers (ids or arXiv links)
//   node scripts/vet-check.js --one <id>    print one paper's card
// Needs ANTHROPIC_API_KEY in .env or .env.local. Full results are saved to
// test/fixtures/vet/check-<date>.json, so a prompt change can be compared
// against an earlier run.

// Claude Sonnet 5.5, USD per million tokens. Update both when VET_MODEL changes.
const INPUT_USD_PER_M = 2;
const OUTPUT_USD_PER_M = 10;

const DEFAULT_IDS = [
  "1706.03762",
  "2410.05229",
  "2501.00001",
  "2606.16093",
  "2410.18572",
  "2609.36588",
  "2605.25477",
  "2606.31846",
  "2512.20352",
  "2611.27691",
];
// The stop line: 7 of 10, as a share for other list lengths.
const PASS_SHARE = 0.7;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// .env first, then .env.local (both gitignored); the first one to set a name wins.
dotenv.config({ path: path.join(ROOT, ".env"), quiet: true });
dotenv.config({ path: path.join(ROOT, ".env.local"), quiet: true });
const OUT_DIR = path.join(ROOT, "test", "fixtures", "vet");

const cost = (usage) =>
  usage ? (usage.inputTokens * INPUT_USD_PER_M + usage.outputTokens * OUTPUT_USD_PER_M) / 1_000_000 : null;

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function table(rows) {
  const widths = rows[0].map((_, col) => Math.max(...rows.map((r) => String(r[col]).length)));
  return rows.map((r) => r.map((cell, col) => String(cell).padEnd(widths[col])).join("  ").trimEnd()).join("\n");
}

async function one(input) {
  const parsed = parseArxivId(input);
  if (!parsed) {
    console.error(`Not an arXiv id or link: ${input}`);
    return 1;
  }
  const result = await vetPaper(parsed);
  if (!result.ok) {
    console.error(`${input}: no card (${result.reason})`);
    return 1;
  }
  const { paper } = result;
  const version = paper.version ? `v${paper.version}` : "";
  console.log(cardText(paper, { url: `https://arxiv.org/abs/${paper.arxivId}${version}` }));
  console.log(`\n${paper.seconds}s, ${paper.usage.inputTokens} in / ${paper.usage.outputTokens} out, $${cost(paper.usage).toFixed(4)}`);
  return 0;
}

async function check(inputs) {
  const results = [];
  for (const input of inputs) {
    const parsed = parseArxivId(input);
    const started = Date.now();
    const result = parsed ? await vetPaper(parsed) : { ok: false, reason: "bad_id" };
    const seconds = result.paper?.seconds ?? result.seconds ?? Math.round((Date.now() - started) / 100) / 10;
    results.push({ input, ...result, seconds });
    const status = result.ok ? "card" : result.reason;
    console.error(`  ${input}: ${status} (${seconds}s)`);
  }

  const rows = [["paper", "result", "quotes", "path", "seconds", "in", "out", "usd"]];
  for (const r of results) {
    const checks = r.paper?.checks ?? r.checks;
    const usage = r.paper?.usage ?? r.usage;
    rows.push([
      r.input,
      r.ok ? "ok" : r.reason,
      checks ? `${checks.quotesKept}/${checks.quotesProposed}` : "-",
      r.ok ? (checks.readingPathKept ? "kept" : "dropped") : "-",
      r.seconds,
      usage?.inputTokens ?? "-",
      usage?.outputTokens ?? "-",
      usage ? cost(usage).toFixed(4) : "-",
    ]);
  }
  console.log(table(rows));

  const cards = results.filter((r) => r.ok).length;
  const proposed = results.reduce((n, r) => n + ((r.paper?.checks ?? r.checks)?.quotesProposed ?? 0), 0);
  const kept = results.reduce((n, r) => n + ((r.paper?.checks ?? r.checks)?.quotesKept ?? 0), 0);
  // Seconds and cost only for vets that reached the model; a no_key row took no time worth counting.
  const called = results.filter((r) => r.paper?.usage ?? r.usage);
  const secs = called.map((r) => r.seconds);
  const costs = called.map((r) => cost(r.paper?.usage ?? r.usage));
  const needed = Math.ceil(inputs.length * PASS_SHARE);
  const totals = {
    papers: inputs.length,
    cards,
    needed,
    quoteSurvival: proposed ? kept / proposed : null,
    medianSeconds: median(secs),
    maxSeconds: secs.length ? Math.max(...secs) : null,
    meanCostUsd: costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : null,
  };
  console.log("");
  console.log(`Papers with a card: ${cards} of ${inputs.length} (stop below ${needed})`);
  console.log(`Quote survival: ${totals.quoteSurvival === null ? "-" : `${kept}/${proposed} (${Math.round(totals.quoteSurvival * 100)}%)`}`);
  console.log(`Seconds per vet: median ${totals.medianSeconds ?? "-"}, max ${totals.maxSeconds ?? "-"}`);
  console.log(`Mean cost per vet: ${totals.meanCostUsd === null ? "-" : `$${totals.meanCostUsd.toFixed(4)}`}`);

  // A run with no model call (no key) has nothing to compare later, and would
  // overwrite a real run from the same day.
  if (called.length) {
    const day = new Date().toISOString().slice(0, 10);
    const file = path.join(OUT_DIR, `check-${day}.json`);
    await mkdir(OUT_DIR, { recursive: true });
    const saved = {
      ranAt: new Date().toISOString(),
      model: VET_MODEL,
      prices: { inputUsdPerM: INPUT_USD_PER_M, outputUsdPerM: OUTPUT_USD_PER_M },
      totals,
      results,
    };
    await writeFile(file, `${JSON.stringify(saved, null, 2)}\n`);
    console.log(`Saved ${path.relative(ROOT, file)}`);
  } else {
    console.log("No model call was made, so nothing was saved.");
  }
  return cards >= needed ? 0 : 1;
}

async function main(argv) {
  const at = argv.indexOf("--one");
  if (at !== -1) {
    if (!argv[at + 1]) {
      console.error("Usage: node scripts/vet-check.js --one <arXiv id or link>");
      return 1;
    }
    return one(argv[at + 1]);
  }
  const ids = argv.filter((a) => !a.startsWith("--"));
  return check(ids.length ? ids : DEFAULT_IDS);
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(err);
    process.exitCode = 1;
  },
);
