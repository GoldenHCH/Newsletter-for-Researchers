import Anthropic from "@anthropic-ai/sdk";

let client;
function getClient() {
  if (!client) {
    if (!process.env.ANTHROPIC_API_KEY) {
      throw new Error("ANTHROPIC_API_KEY is not set");
    }
    client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  }
  return client;
}

function formatPaperForPrompt(paper, idx) {
  const authors = paper.authors?.slice(0, 6).join(", ") || "Unknown";
  const more =
    paper.authors && paper.authors.length > 6
      ? ` et al. (${paper.authors.length} authors)`
      : "";
  const sim = paper.similarity?.toFixed(3) ?? "n/a";
  return [
    `## Paper ${idx + 1}`,
    `arXiv ID: ${paper.id}`,
    `Title: ${paper.title}`,
    `Authors: ${authors}${more}`,
    `Categories: ${(paper.categories ?? []).join(", ")}`,
    `Published: ${paper.published ?? "unknown"}`,
    `arXiv link: ${paper.link}`,
    `Similarity to profile: ${sim}`,
    ...(paper.focus ? [`Picked for what they are stuck on now: ${paper.focus}`] : []),
    "",
    "Abstract:",
    paper.abstract,
  ].join("\n");
}

function buildPrompt({ profile, papers }) {
  const interests = profile.interests?.trim() || "(none provided)";
  const reference = profile.reference?.trim() || "(none provided)";

  const paperBlocks = papers.map(formatPaperForPrompt).join("\n\n---\n\n");

  return [
    "You are writing a personal weekly research digest for a single researcher.",
    "Your job is to summarize the most relevant newly-published arXiv papers and",
    "explain why each one matters to their current work.",
    "",
    "RESEARCHER'S INTERESTS (free text they wrote about their work):",
    interests,
    "",
    "REFERENCE PAPER / ABSTRACT they are currently writing (optional):",
    reference,
    "",
    "WHAT THEY ARE WORKING ON AND STUCK ON THIS MONTH (from their AI sessions; optional):",
    profile.work?.trim() || "(none recorded)",
    "",
    "RANKED CANDIDATE PAPERS (already filtered to the top matches by embedding similarity):",
    "",
    paperBlocks,
    "",
    "Write a Markdown digest with this structure:",
    "",
    "1. A short opening section titled `## Themes this week` (2-4 sentences).",
    "   Identify any common threads across the papers and connect them back to",
    "   the researcher's stated interests. Be specific, not generic.",
    "",
    "2. A section titled `## Papers` containing one entry per paper, in the same",
    "   order given above. For each paper, use this format:",
    "",
    "   ### {N}. {Title}",
    "   *{Author list, truncated to ~3 with et al. if more}* — [arXiv:{id}]({link})",
    "",
    "   **Why it matters:** 2-3 sentences tying the paper concretely to the",
    "   researcher's interests or current paper. Avoid hedging language. When a",
    "   paper was picked for what they are stuck on, say how it could help with that.",
    "",
    "   **Spark:** one concrete question, experiment, or connection it suggests",
    "   for the researcher's own work.",
    "",
    "Rules:",
    "- Do NOT invent facts not present in the abstract.",
    "- Do NOT include a meta preamble (\"Here is your digest...\"). Start at `## Themes this week`.",
    "- Keep the whole digest under ~700 words.",
    "- Plain Markdown only. No HTML.",
  ].join("\n");
}

export async function summarizePapers({ papers, profile, model }) {
  if (papers.length === 0) {
    return "## Themes this week\n\nNo new papers matched your interests in this run.\n";
  }

  const anthropic = getClient();
  const prompt = buildPrompt({ profile, papers });

  const response = await anthropic.messages.create({
    model,
    max_tokens: 2000,
    messages: [{ role: "user", content: prompt }],
  });

  const text = response.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("\n")
    .trim();

  if (!text) {
    throw new Error("Claude returned an empty digest");
  }
  return text;
}
