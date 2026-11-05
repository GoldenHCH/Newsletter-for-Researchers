import { readFile } from "node:fs/promises";
import { Timestamp } from "firebase-admin/firestore";
import { KEY_HEADER, LIBRARY_LIMIT_MAX, LIBRARY_QUERY_MAX, PAPER_QUERY } from "./afterwordApi.js";
import { RESULTS } from "./connector.js";
import { NOTES, toDoc } from "./firestoreNotes.js";
import { KINDS } from "./work.js";

// The Afterword app (GoldenHCH/afterword_build_doc) owns the contract between
// its functions and this connector: functions/src/mcp/connector.contract.json.
// This project keeps its own copies of those values (src/afterwordApi.js,
// src/firestoreNotes.js, src/work.js); contractProblems lists every copy that
// no longer matches. scripts/build-app.js runs it against the app ref it
// builds, so a contract change on the app's main fails this project's next
// Vercel build instead of the live connector.

export const CONTRACT_PATH = "functions/src/mcp/connector.contract.json";

export async function readContract(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (list) => [...list].sort();

export function contractProblems(contract) {
  const problems = [];
  const expect = (what, ours, theirs) => {
    if (!same(ours, theirs)) problems.push(`${what}: this project has ${JSON.stringify(ours)}, the app has ${JSON.stringify(theirs)}`);
  };
  const { searchPapers: papers, searchLibrary: library, notes } = contract;

  expect("key header", KEY_HEADER, contract.keyHeader);
  expect("searchPapers angle length", [PAPER_QUERY.angleMin, PAPER_QUERY.angleMax], [papers.angle.minLength, papers.angle.maxLength]);
  expect("searchPapers keywords", [PAPER_QUERY.keywords, PAPER_QUERY.keyword], [papers.keywords.maxCount, papers.keywords.maxLength]);
  if (RESULTS > papers.limit.max) problems.push(`find_papers asks for ${RESULTS} papers, searchPapers allows ${papers.limit.max}`);
  expect("searchLibrary query length", LIBRARY_QUERY_MAX, library.query.maxLength);
  expect("searchLibrary limit", LIBRARY_LIMIT_MAX, library.limit.max);

  expect("notes collection", NOTES, notes.collection);
  expect("note kinds", sorted(KINDS), sorted(notes.kinds));
  const doc = toDoc("uid", { kind: KINDS[0], summary: "s", detail: "d", angle: "a", keywords: ["k"], project: "p" }, Timestamp.now());
  const fields = new Set([...notes.requiredFields, ...notes.optionalFields]);
  const unknown = Object.keys(doc).filter((f) => !fields.has(f));
  if (unknown.length) problems.push(`a note this project writes has fields the app doesn't know: ${unknown.join(", ")}`);
  const missing = notes.requiredFields.filter((f) => !(f in doc));
  if (missing.length) problems.push(`a note this project writes lacks the app's required fields: ${missing.join(", ")}`);
  if (!notes.statuses.includes(doc.status)) problems.push(`a note this project writes has status "${doc.status}", the app has ${notes.statuses.join(", ")}`);
  if (!notes.sources.includes(doc.source)) problems.push(`a note this project writes has source "${doc.source}", the app has ${notes.sources.join(", ")}`);
  return problems;
}
