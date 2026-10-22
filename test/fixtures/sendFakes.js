// Fakes for the weekly send tests: OpenAlex results, embeddings and a model
// that answers each prompt kind with ideas that pass (or, on request, fail)
// the checks. No network.

const FILLER =
  "The authors collected interviews, surveys and documents across several sites and report patterns in how people read, revise and act on written guidance under time pressure, with attention to language, trust, local knowledge and the limits of what written texts can do for readers who face changing conditions every day of the season".split(" ");

export function abstractFor(k, topic) {
  return `${topic} study ${k} finds that readers ${k % 2 ? "trusted" : "questioned"} the guidance. ${FILLER.join(" ")} marker${k}.`;
}

const inverted = (text) => {
  const index = {};
  text.split(" ").forEach((w, i) => (index[w] ??= []).push(i));
  return index;
};

export function work(k, { date, topic = "Evacuation alerts", doi = `10.9999/test.${k}`, authorIds = [`A${k}`], authors = [`Writer${k} Surname${k}`], abstract } = {}) {
  return {
    id: `https://openalex.org/W${k}`,
    doi: doi ? `https://doi.org/${doi}` : null,
    title: `A recent paper number ${k} on ${topic.toLowerCase()}`,
    publication_date: date,
    abstract_inverted_index: inverted(abstract ?? abstractFor(k, topic)),
    authorships: authorIds.map((id, i) => ({ author: { id: `https://openalex.org/${id}`, display_name: authors[i] ?? `Person ${id}` } })),
  };
}

// For a send on 2026-11-02 (window 2026-10-05 to 2026-11-02).
export const RESULTS = [
  work(101, { date: "2026-10-20" }),
  work(102, { date: "2026-10-10", topic: "Consent forms" }),
  work(103, { date: "2026-10-30", topic: "Wildfire risk" }),
  work(104, { date: "2026-11-02", topic: "Plain language" }),
  work(105, { date: "2026-10-05", topic: "Text alerts" }),
  work(106, { date: "2026-10-04" }), // a day before the window
  work(107, { date: "2026-11-03" }), // after the send date
  work(108, { date: "2026-10-21", doi: "10.1145/3772063.3849999" }), // a SIGDOC paper
  work(109, { date: "2026-10-22", authorIds: ["A1001"], authors: ["April L. O'Brien"] }), // April's own
  work(110, { date: "2026-10-22", abstract: "Too short to quote from." }),
];

export function fakeOpenAlex(results = RESULTS) {
  const urls = [];
  let inFlight = 0;
  const openalex = async (url) => {
    urls.push(url);
    inFlight += 1;
    if (inFlight > 1) throw new Error("OpenAlex called in parallel");
    await new Promise((r) => setTimeout(r, 1));
    inFlight -= 1;
    return { results };
  };
  return { openalex, urls };
}

// Bag of words in 64 buckets: similar texts get similar vectors.
export async function fakeEmbed(texts) {
  return texts.map((t) => {
    const v = new Array(64).fill(0);
    for (const w of String(t).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
      let h = 0;
      for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      v[h % 64] += 1;
    }
    return v;
  });
}

const first = (s, k) => String(s).trim().split(/\s+/).slice(0, k).join(" ");

// fail: a set of kinds ("now", "history", "followed") whose answers always fail.
export function fakeAsk({ fail = [], calls = [] } = {}) {
  return async (prompt, format) => {
    const name = format.json_schema.name;
    calls.push({ name, prompt });
    if (name === "done") return { done: [], open: [] };
    const kind = { ideas: "history", followed_ideas: "followed", now_ideas: "now" }[name];
    const n = format.json_schema.schema.properties.ideas.minItems;
    const cands = [...prompt.split("\nCANDIDATES\n")[1].matchAll(/\[(\d+)\] (?:First author: ([^\n]*)\n)?Title: ([^\n]*)\n\nAbstract: ([^\n]*)/g)].map((m) => ({ author: m[2] ?? "Lee", abstract: m[4] }));
    const works = [...prompt.matchAll(/\[W(\d+)\] (?:\(\d{4}\) )?Title: ([^\n]*)\n\nAbstract: ?([^\n]*)/g)].map((m) => ({ title: m[2], abstract: m[3].startsWith("(no abstract") ? null : m[3].replace(/ \(no abstract: title only\)$/, "") }));
    const assign = [...prompt.matchAll(/- Idea (\d+) builds on W(\d+)\./g)].map((m) => Number(m[2]));
    const answer = /"""([\s\S]*?)"""/.exec(prompt)?.[1] ?? "";
    const ideas = Array.from({ length: n }, (_, i) => {
      const w = kind === "followed" ? assign[i] : 0;
      const idea = {
        headline: `Idea ${i + 1} to try with writers`,
        study: "You could run a small diary study with ten writers over one month.",
        because: `${cands[i].author.split(" ").pop()}’s study reports a pattern that may hold for your readers.`,
        new_element: `diary method number ${i} zq${i}`,
        candidate: i,
        candidate_quote: first(cands[i].abstract, 8),
      };
      if (kind === "now") idea.now_quote = fail.includes("now") ? "a paraphrase that is not in the answer" : answer.split(/\s+/).length < 3 ? answer : first(answer, 4);
      else {
        idea.work = w;
        idea.paper_quote = fail.includes(kind) ? "words that appear nowhere at all" : first(works[w].abstract ?? works[w].title, 5);
        if (kind === "history") idea.answers = -1;
      }
      return idea;
    });
    return { ideas };
  };
}
