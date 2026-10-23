import { describe, it, expect, vi, afterEach } from "vitest";

// embedTexts passes a per-request timeout and retry count to the OpenAI
// client only when asked to, so the batch scripts keep the client's defaults
// and the connector (src/connector.js defaultEmbed) gives up when it says.
const create = vi.fn(async ({ input }) => ({ data: input.map((_, i) => ({ embedding: [i] })) }));
vi.mock("openai", () => ({
  default: class OpenAI {
    embeddings = { create };
  },
}));

const { embedTexts } = await import("../src/embed.js");

afterEach(() => {
  create.mockClear();
  vi.unstubAllEnvs();
});

describe("embedTexts", () => {
  it("sends the timeout and retry count it is given, and nothing when it isn't", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    expect(await embedTexts(["a", "b"], { model: "m", timeoutMs: 8000, maxRetries: 0 })).toEqual([[0], [1]]);
    expect(create).toHaveBeenCalledWith({ model: "m", input: ["a", "b"] }, { timeout: 8000, maxRetries: 0 });
    await embedTexts(["c"], { model: "m" });
    expect(create).toHaveBeenLastCalledWith({ model: "m", input: ["c"] }, {});
  });

  it("makes no call for no texts", async () => {
    expect(await embedTexts([], { model: "m" })).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });
});
