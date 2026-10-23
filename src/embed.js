import OpenAI from "openai";

let client;
function getClient() {
  if (!client) {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error("OPENAI_API_KEY is not set");
    }
    client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  return client;
}

// timeoutMs and maxRetries are per request; left out, the OpenAI client's
// defaults apply (10 minutes, 2 retries), which suit the batch scripts. The
// connector sets both so a slow call stops costing tokens once it's given up on.
export async function embedTexts(texts, { model, timeoutMs, maxRetries }) {
  if (texts.length === 0) return [];
  const openai = getClient();
  const vectors = new Array(texts.length);
  const batchSize = 64;
  const options = {
    ...(timeoutMs !== undefined ? { timeout: timeoutMs } : {}),
    ...(maxRetries !== undefined ? { maxRetries } : {}),
  };

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const response = await openai.embeddings.create(
      {
        model,
        input: batch,
      },
      options,
    );
    response.data.forEach((row, idx) => {
      vectors[i + idx] = row.embedding;
    });
  }
  return vectors;
}

export function cosine(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
