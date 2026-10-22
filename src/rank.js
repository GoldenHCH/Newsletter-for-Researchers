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

// Up to focusSlots of the topN go to papers closest to what the researcher is
// stuck on right now (profile.focus, from src/work.js focusAngles), taking the
// angles in turn; the rest go by similarity to the written profile. A focus
// pick carries `focus`, the angle it was picked for.
export function pickRanked({ papers, profileSims, focusSims = [], focus = [], topN, focusSlots = 0 }) {
  const picked = new Map();
  const slots = Math.min(focusSlots, focus.length ? topN : 0);
  const order = focus.map((_, f) => papers.map((_, i) => i).sort((a, b) => focusSims[f][b] - focusSims[f][a]));
  for (let round = 0; picked.size < slots && round < papers.length; round += 1) {
    for (let f = 0; f < focus.length && picked.size < slots; f += 1) {
      const i = order[f].find((j) => !picked.has(j));
      if (i !== undefined) picked.set(i, { ...papers[i], similarity: profileSims[i], focus: focus[f].angle, focusSimilarity: focusSims[f][i] });
    }
  }
  const rest = papers
    .map((_, i) => i)
    .filter((i) => !picked.has(i))
    .sort((a, b) => profileSims[b] - profileSims[a])
    .slice(0, topN - picked.size)
    .map((i) => ({ ...papers[i], similarity: profileSims[i] }));
  return [...picked.values(), ...rest].slice(0, topN);
}

export async function rankPapers({ papers, profile, model, topN, focusSlots = 0, log = () => {} }) {
  if (papers.length === 0) return [];

  const profileText = buildProfileText(profile);
  const focus = profile.focus ?? [];
  log(`  embedding profile${focus.length ? ` + ${focus.length} focus angles` : ""} + ${papers.length} papers (${model})`);

  const [profileVec, ...focusVecs] = await embedTexts([profileText, ...focus.map((f) => f.text)], { model });
  const paperVecs = await embedTexts(papers.map(paperToText), { model });

  return pickRanked({
    papers,
    profileSims: paperVecs.map((v) => cosine(profileVec, v)),
    focusSims: focusVecs.map((fv) => paperVecs.map((v) => cosine(fv, v))),
    focus,
    topN,
    focusSlots,
  });
}
