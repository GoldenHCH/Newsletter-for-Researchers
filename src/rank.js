import { cosine, embedTexts } from "./embed.js";

function paperToText(paper) {
  return `Title: ${paper.title}\n\nAbstract: ${paper.abstract}`;
}

function buildProfileText({ interests, reference }) {
  const parts = [];
  if (interests?.trim()) parts.push(`Research interests:\n${interests.trim()}`);
  if (reference?.trim())
    parts.push(`Reference paper / abstract:\n${reference.trim()}`);
  if (parts.length === 0) {
    throw new Error(
      "Profile is empty — add text to profile/interests.md (and optionally reference.txt).",
    );
  }
  return parts.join("\n\n");
}

export async function rankPapers({ papers, profile, model, topN, log = () => {} }) {
  if (papers.length === 0) return [];

  const profileText = buildProfileText(profile);
  log(`  embedding profile + ${papers.length} papers (${model})`);

  const [profileVec] = await embedTexts([profileText], { model });
  const paperVecs = await embedTexts(papers.map(paperToText), { model });

  const scored = papers.map((paper, idx) => ({
    ...paper,
    similarity: cosine(profileVec, paperVecs[idx]),
  }));

  scored.sort((a, b) => b.similarity - a.similarity);
  return scored.slice(0, topN);
}
