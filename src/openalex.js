// OpenAlex over HTTP, shared by the batch scripts (scripts/history.js and the
// scripts built on it) and the /start search (src/openSignup.js).
// OPENALEX_API_KEY (optional) lifts the shared daily budget: without a key,
// one IP gets about 1,000 credits a day and a search costs 10.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// OpenAlex answers 429 when called quickly or when the daily budget is spent:
// back off and retry, then give up loudly. The error carries `status`.
// maxWaitMs caps one wait: a reader in a chat can't sit through the minute
// OpenAlex sometimes asks for, while a batch script can.
export async function getJson(url, { tries = 5, fetchImpl = fetch, maxWaitMs = Infinity } = {}) {
  const key = process.env.OPENALEX_API_KEY;
  const full = key ? `${url}${url.includes("?") ? "&" : "?"}api_key=${encodeURIComponent(key)}` : url;
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetchImpl(full);
    if (res.ok) return res.json();
    if (res.status !== 429 || attempt === tries) {
      throw Object.assign(new Error(`OpenAlex ${res.status} ${res.statusText} for ${url}`), { status: res.status });
    }
    await sleep(Math.min(Number(res.headers?.get?.("retry-after")) * 1000 || 2000 * attempt, maxWaitMs));
  }
}
