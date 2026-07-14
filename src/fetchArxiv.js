import { XMLParser } from "fast-xml-parser";

const ARXIV_ENDPOINT = "http://export.arxiv.org/api/query";
const PAGE_SIZE = 100;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  trimValues: true,
});

function asArray(value) {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function normalizeEntry(entry) {
  const rawId = entry.id ?? "";
  const arxivId = rawId.replace(/^https?:\/\/arxiv\.org\/abs\//, "").trim();

  const authors = asArray(entry.author)
    .map((a) => a?.name)
    .filter(Boolean);

  const categories = asArray(entry.category)
    .map((c) => c?.["@_term"])
    .filter(Boolean);

  const links = asArray(entry.link);
  const absLink =
    links.find((l) => l?.["@_rel"] === "alternate")?.["@_href"] ??
    `https://arxiv.org/abs/${arxivId}`;
  const pdfLink =
    links.find((l) => l?.["@_title"] === "pdf")?.["@_href"] ??
    `https://arxiv.org/pdf/${arxivId}`;

  return {
    id: arxivId,
    title: String(entry.title ?? "").replace(/\s+/g, " ").trim(),
    abstract: String(entry.summary ?? "").replace(/\s+/g, " ").trim(),
    authors,
    categories,
    published: entry.published,
    updated: entry.updated,
    link: absLink,
    pdf: pdfLink,
  };
}

async function fetchPage({ category, start, pageSize }) {
  const params = new URLSearchParams({
    search_query: `cat:${category}`,
    start: String(start),
    max_results: String(pageSize),
    sortBy: "submittedDate",
    sortOrder: "descending",
  });
  const url = `${ARXIV_ENDPOINT}?${params.toString()}`;

  const res = await fetch(url, {
    headers: { "User-Agent": "research-digest/0.1 (personal use)" },
  });
  if (!res.ok) {
    throw new Error(`arXiv responded ${res.status} ${res.statusText}`);
  }
  const xml = await res.text();
  const parsed = parser.parse(xml);
  const feed = parsed?.feed;
  const entries = asArray(feed?.entry);
  return entries.map(normalizeEntry);
}

export async function fetchRecentPapers({
  categories,
  lookbackDays,
  maxFetchPerCategory,
  requestDelayMs,
  log = () => {},
}) {
  const cutoff = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);
  const seenIds = new Set();
  const collected = [];

  for (const category of categories) {
    log(`  fetching ${category} (since ${cutoff.toISOString().slice(0, 10)})`);
    let start = 0;
    let kept = 0;
    let stop = false;

    while (!stop && start < maxFetchPerCategory) {
      const pageSize = Math.min(PAGE_SIZE, maxFetchPerCategory - start);
      let entries;
      try {
        entries = await fetchPage({ category, start, pageSize });
      } catch (err) {
        log(`    ! arXiv fetch failed: ${err.message}`);
        break;
      }
      if (entries.length === 0) break;

      for (const entry of entries) {
        const publishedAt = entry.published ? new Date(entry.published) : null;
        if (!publishedAt || Number.isNaN(publishedAt.getTime())) continue;
        if (publishedAt < cutoff) {
          stop = true;
          break;
        }
        if (seenIds.has(entry.id)) continue;
        seenIds.add(entry.id);
        collected.push(entry);
        kept += 1;
      }

      start += entries.length;
      if (entries.length < pageSize) break;
      if (!stop) await sleep(requestDelayMs);
    }

    log(`    kept ${kept} within lookback window`);
    await sleep(requestDelayMs);
  }

  return collected;
}
