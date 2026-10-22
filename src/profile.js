// One author's research profile from history.json (scripts/history.js): the
// works that are plausibly theirs, weighted toward the newest, and the niche
// tags those works share. Pure functions; scripts/candidates.js and
// scripts/ideas.js do the I/O.

export const HALF_LIFE_YEARS = 1; // a paper from a year ago counts half as much
export const BIG_TEAM = 10; // authors at which one name says little about the work
export const FLAG_TOTAL_WORKS = 100; // lifetime works at which we ask for a hand check
export const TAGS = 8;
export const MIN_SIMILARITY = 0.25; // embedding cosine to the SIGDOC paper

const YEAR_MS = 365.25 * 24 * 3600 * 1000;

export function recencyWeight(date, today = new Date()) {
  const age = Math.max(0, (new Date(today) - new Date(date)) / YEAR_MS);
  return 0.5 ** (age / HALF_LIFE_YEARS);
}

// First and last authors own the work; middle authors share it; on a big team
// one name tells us little about what the author themself studies.
export function positionWeight(position, authorCount) {
  if (authorCount >= BIG_TEAM) return 0.1;
  if (position === "first" || position === "last" || authorCount <= 2) return 1;
  return 0.5;
}

export function workWeight(work, today = new Date()) {
  return recencyWeight(work.date, today) * positionWeight(work.position, work.authorCount);
}

// OpenAlex's four domains, by field. Technical communication papers land in
// Social and Physical Sciences fields (Computer Science, Engineering) alike,
// so only a change of domain suggests a different person.
const LIFE = ["Agricultural and Biological Sciences", "Biochemistry, Genetics and Molecular Biology", "Immunology and Microbiology", "Neuroscience", "Pharmacology, Toxicology and Pharmaceutics"];
const HEALTH = ["Medicine", "Nursing", "Veterinary", "Dentistry", "Health Professions"];
export function domainOf(field) {
  if (!field) return null;
  if (LIFE.includes(field)) return "life";
  if (HEALTH.includes(field)) return "health";
  return "social-physical";
}
const fieldsOf = (work) => new Set(work.topics.map((t) => domainOf(t.field)).filter(Boolean));

// OpenAlex sometimes merges two people with the same name into one profile.
// Keep a work if it shares a domain with the SIGDOC paper or a co-author with
// another kept work; drop the rest. Big or partly dropped profiles are
// flagged so a person can check them by hand.
export function guardMerged(author) {
  const sigdoc = new Set(author.sigdocDois);
  const isOwn = (w) => w.doi && sigdoc.has(w.doi);
  const own = author.works.filter(isOwn);
  const fields = new Set(own.flatMap((w) => [...fieldsOf(w)]));
  // Start from the SIGDOC paper and works in its fields, then pull in any
  // work linked to those by a co-author, until nothing changes.
  const kept = [...own];
  let rest = author.works.filter((w) => !isOwn(w));
  // A work OpenAlex gave no topics to is unknown, not foreign: keep it.
  const inField = (w) => !fieldsOf(w).size || [...fieldsOf(w)].some((f) => fields.has(f));
  kept.push(...rest.filter(inField));
  rest = rest.filter((w) => !inField(w));
  for (let grew = true; grew; ) {
    const people = new Set(kept.flatMap((w) => w.coauthors));
    const linked = rest.filter((w) => w.coauthors.some((c) => people.has(c)));
    grew = linked.length > 0;
    kept.push(...linked);
    rest = rest.filter((w) => !linked.includes(w));
  }
  const dropped = rest;
  kept.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const reasons = [];
  if ((author.totalWorks ?? 0) >= FLAG_TOTAL_WORKS) reasons.push(`${author.totalWorks} lifetime works on OpenAlex`);
  if (dropped.length) reasons.push(`dropped ${dropped.length} work(s) outside the SIGDOC paper's domain: ${dropped.map((w) => w.title).join(" | ")}`);
  return { works: kept, dropped, flagged: reasons.length > 0, reasons };
}

// Rarer topics say more about a niche: "Technical communication pedagogy"
// beats "Education". Topic size is how many works OpenAlex files under it.
export function topicRarity(size) {
  if (!size) return 1;
  return 1 / Math.log10(10 + size / 1000);
}

// Weighted niche tags: topics (by OpenAlex score × rarity) and keywords (by
// score × how few other SIGDOC authors share them), each scaled by the work's
// recency and the author's position on it.
export function nicheTags(works, { today = new Date(), topicSizes = {}, keywordDf = {}, authorCount = 1, n = TAGS } = {}) {
  const tags = new Map();
  const add = (key, tag, w) => {
    if (!tags.has(key)) tags.set(key, { ...tag, weight: 0 });
    tags.get(key).weight += w;
  };
  for (const work of works) {
    const ww = workWeight(work, today);
    for (const t of work.topics) add(`topic:${t.id}`, { kind: "topic", id: t.id, name: t.name }, ww * (t.score ?? 1) * topicRarity(topicSizes[t.id]));
    for (const k of work.keywords) {
      const idf = Math.log((authorCount + 1) / (1 + (keywordDf[k.name.toLowerCase()] ?? 0))) + 1;
      add(`kw:${k.name.toLowerCase()}`, { kind: "keyword", name: k.name }, ww * (k.score ?? 1) * idf * 0.5);
    }
  }
  return [...tags.values()].sort((a, b) => b.weight - a.weight).slice(0, n).map((t) => ({ ...t, weight: Math.round(t.weight * 1000) / 1000 }));
}

// Keyword → how many authors use it, across all of history.json.
export function keywordFrequencies(authors) {
  const df = {};
  for (const a of Object.values(authors)) {
    for (const k of new Set(a.works.flatMap((w) => w.keywords.map((x) => x.name.toLowerCase())))) df[k] = (df[k] ?? 0) + 1;
  }
  return df;
}

// A second guard once embeddings exist: drop works whose text is far from the
// SIGDOC paper (cosine below MIN_SIMILARITY) unless they share a co-author
// with it. Catches same-name papers in fields the domain check lets through
// (post-quantum cryptography, number theory). sims[i] belongs to works[i].
export function dropOffTopic(works, sims, sigdocDois, threshold = MIN_SIMILARITY) {
  const sigdoc = new Set(sigdocDois);
  const isOwn = (w) => w.doi && sigdoc.has(w.doi);
  const people = new Set(works.filter(isOwn).flatMap((w) => w.coauthors));
  const kept = [];
  const dropped = [];
  works.forEach((w, i) => {
    if (isOwn(w) || sims[i] >= threshold || w.coauthors.some((c) => people.has(c))) kept.push(w);
    else dropped.push(w);
  });
  return { kept, dropped };
}

export function buildProfile(author, { today = new Date(), topicSizes = {}, keywordDf = {}, authorCount = 1, exclude = [] } = {}) {
  const excluded = new Set(exclude);
  const guard = guardMerged({ ...author, works: author.works.filter((w) => !excluded.has(w.id)) });
  const sigdoc = new Set(author.sigdocDois);
  const all = nicheTags(guard.works, { today, topicSizes, keywordDf, authorCount, n: Infinity });
  const onlySigdoc = guard.works.every((w) => w.doi && sigdoc.has(w.doi));
  return {
    name: author.name,
    authorId: author.authorId,
    sigdocDois: author.sigdocDois,
    works: guard.works.map((w) => ({ ...w, weight: Math.round(workWeight(w, today) * 1000) / 1000 })),
    tags: all.slice(0, TAGS),
    topics: all.filter((t) => t.kind === "topic").slice(0, 5),
    basis: onlySigdoc ? "sigdoc" : "history",
    flagged: guard.flagged,
    flagReasons: guard.reasons,
  };
}

// Every author's profile from a parsed history.json. exclude: history-exclude.json.
export function buildProfiles(history, { today = new Date(), exclude = {} } = {}) {
  const keywordDf = keywordFrequencies(history.authors);
  const authorCount = Object.keys(history.authors).length;
  return Object.fromEntries(
    Object.entries(history.authors).map(([slug, a]) => [slug, buildProfile(a, { today, topicSizes: history.topics ?? {}, keywordDf, authorCount, exclude: exclude[slug] ?? [] })]),
  );
}
