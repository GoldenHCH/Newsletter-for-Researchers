import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

// The limitations and future-work sections of the authors' papers, from PDFs
// in papers/pdf/ named <doi with / as _>.pdf (e.g. 10.1145_3772063.3841647.pdf)
// or <OpenAlex ID>.pdf. --fetch first downloads the open-access PDFs OpenAlex
// lists for every work in history.json; ACM refuses scripted downloads, so its
// PDFs (the SIGDOC papers, online from Oct 23) are saved by hand. Needs
// poppler's pdftotext (brew install poppler). Written to fulltext.json, keyed
// by DOI or OpenAlex ID; scripts/ideas.js adds each section to that paper's
// text so ideas can quote it.
//   npm run fulltext               read the PDFs already in papers/pdf/
//   npm run fulltext -- --fetch    download open PDFs first

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PDF_DIR = path.join(ROOT, "papers", "pdf");
export const FULLTEXT_PATH = path.join(ROOT, "fulltext.json");
export const MAX_WORDS = 700;

const WANTED = /^(limitations?|future (work|research|directions?)|limitations?,? and future (work|research|directions?)|future (work|research|directions?) and limitations?|conclusions?( and future (work|research|directions?))?|implications and future (work|research|directions?))$/i;
// "6 LIMITATIONS AND FUTURE WORK", "5.2 Future Work", "Conclusion"
const HEADING = /^\s*(?:\d+(?:\.\d+)*\.?\s+)?([A-Z][A-Za-z ,&:'’-]{2,60})\s*$/;
const STOP = /^(references|acknowledge?ments?|appendix|bibliography)$/i;
const FUTURE_SENTENCE = /\b(future (work|research|studies)|further (research|study|work)|limitation|should (explore|examine|investigate)|remains? (unclear|unknown|open)|next steps?|we (plan|intend|hope) to|open questions?)\b/i;

const words = (s) => s.split(/\s+/).filter(Boolean);
const isHeading = (line) => {
  const m = HEADING.exec(line);
  if (!m) return null;
  const name = m[1].trim();
  // Headings are short and either numbered or in title/upper case.
  if (words(name).length > 7) return null;
  return name;
};

// Pure: pdftotext output → the paper's limitations and future-work text,
// falling back to its conclusion, then to future-work sentences anywhere.
export function futureSections(raw) {
  const text = raw.replace(/(\p{L})-\n(\p{L})/gu, "$1$2").replace(/\f/g, "\n");
  const lines = text.split("\n");
  const sections = [];
  let current = null;
  for (const line of lines) {
    const name = isHeading(line);
    if (name && (WANTED.test(name) || STOP.test(name) || /^\d/.test(line.trim()) || name === name.toUpperCase())) {
      if (current) sections.push(current);
      current = STOP.test(name) ? null : { name, lines: [] };
      if (STOP.test(name)) break;
      continue;
    }
    if (current) current.lines.push(line);
  }
  if (current) sections.push(current);
  const body = (s) => s.lines.join(" ").replace(/\s+/g, " ").trim();
  const wanted = sections.filter((s) => WANTED.test(s.name));
  const specific = wanted.filter((s) => !/^conclusions?$/i.test(s.name));
  let out = (specific.length ? specific : wanted).map((s) => `${s.name}: ${body(s)}`).join(" ");
  if (!out) {
    const sentences = text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=[A-Z])/);
    out = sentences.filter((s) => FUTURE_SENTENCE.test(s)).join(" ");
  }
  return words(out).slice(0, MAX_WORDS).join(" ");
}

// File name ↔ key: DOIs lowercased with / as _, OpenAlex IDs as they are.
export const doiFromFile = (file) => {
  const base = path.basename(file, ".pdf");
  return /^W\d+$/.test(base) ? base : base.replace(/_/g, "/").toLowerCase();
};
export const fileFor = (work) => `${work.doi ? work.doi.replace(/\//g, "_") : work.id}.pdf`;
const BLOCKED = /(^|\.)dl\.acm\.org$/;

// Open PDFs OpenAlex lists for each work, best location first, skipping hosts
// that refuse scripts. Keeps a file only if it really is a PDF.
async function fetchOpenPdfs() {
  const { HISTORY_PATH, getJson } = await import("./history.js");
  const history = JSON.parse(await readFile(HISTORY_PATH, "utf8"));
  const works = [...new Map(Object.values(history.authors).flatMap((a) => a.works).map((w) => [w.id, w])).values()];
  const have = new Set(await readdir(PDF_DIR));
  const todo = works.filter((w) => !have.has(fileFor(w)));
  let saved = 0;
  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    const params = new URLSearchParams({ filter: `ids.openalex:${batch.map((w) => w.id).join("|")}`, "per-page": "50", select: "id,best_oa_location,locations" });
    for (const r of (await getJson(`https://api.openalex.org/works?${params}`)).results) {
      const work = batch.find((w) => r.id.endsWith(w.id));
      const urls = [...new Set([r.best_oa_location?.pdf_url, ...(r.locations ?? []).map((l) => l.pdf_url)].filter(Boolean))].filter((u) => !BLOCKED.test(new URL(u).hostname));
      for (const url of urls) {
        try {
          const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(30000) });
          const buf = Buffer.from(await res.arrayBuffer());
          if (!res.ok || buf.subarray(0, 5).toString("latin1") !== "%PDF-") continue;
          await writeFile(path.join(PDF_DIR, fileFor(work)), buf);
          saved += 1;
          console.log(`[fulltext] saved ${fileFor(work)} from ${new URL(url).hostname}`);
          break;
        } catch {}
      }
    }
  }
  console.log(`[fulltext] downloaded ${saved} open PDFs (${todo.length} works had none on disk)`);
}

async function main() {
  await mkdir(PDF_DIR, { recursive: true });
  if (process.argv.includes("--fetch")) await fetchOpenPdfs();
  const files = (await readdir(PDF_DIR)).filter((f) => f.toLowerCase().endsWith(".pdf"));
  if (!files.length) {
    console.log(`[fulltext] no PDFs in ${PDF_DIR}. Save them as <doi with / as _>.pdf, e.g. 10.1145_3772063.3841647.pdf`);
    return;
  }
  const run = promisify(execFile);
  const out = {};
  for (const file of files) {
    const { stdout } = await run("pdftotext", ["-enc", "UTF-8", path.join(PDF_DIR, file), "-"], { maxBuffer: 64 * 1024 * 1024 });
    const text = futureSections(stdout);
    out[doiFromFile(file)] = { text: text || null };
    console.log(`[fulltext] ${file}: ${text ? `${words(text).length} words` : "no limitations or future work found"}`);
  }
  await writeFile(FULLTEXT_PATH, `${JSON.stringify(out, null, 2)}\n`, "utf8");
  console.log(`[fulltext] wrote ${Object.keys(out).length} papers → ${FULLTEXT_PATH}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[fulltext] Fatal:", err);
    process.exit(1);
  });
}
