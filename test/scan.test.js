import { describe, it, expect, vi } from "vitest";
import { createHandler, logScan } from "../api/scan.js";

function fakeRes() {
  const headers = {};
  return {
    headers,
    statusCode: 200,
    ended: false,
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end() {
      this.ended = true;
    },
  };
}

const known = new Set(["april-l-obrien"]);

describe("/c/<slug> scan route", () => {
  it("logs the scan and redirects to the author page", async () => {
    const log = vi.fn().mockResolvedValue();
    const res = fakeRes();
    await createHandler({ known, log })({ query: { slug: "april-l-obrien" } }, res);
    expect(log).toHaveBeenCalledWith("april-l-obrien");
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/a/april-l-obrien");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.ended).toBe(true);
  });

  it("still redirects when the insert fails", async () => {
    const log = vi.fn().mockRejectedValue(new Error("supabase down"));
    const res = fakeRes();
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    await createHandler({ known, log })({ query: { slug: "april-l-obrien" } }, res);
    err.mockRestore();
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/a/april-l-obrien");
  });

  it("sends unknown slugs to the index without logging", async () => {
    const log = vi.fn();
    for (const slug of ["nobody-here", "", "../etc", undefined]) {
      const res = fakeRes();
      await createHandler({ known, log })({ query: { slug } }, res);
      expect(res.headers.location).toBe("/about");
    }
    expect(log).not.toHaveBeenCalled();
  });

  it("logs a GET scan", async () => {
    const log = vi.fn().mockResolvedValue();
    const res = fakeRes();
    await createHandler({ known, log })({ method: "GET", query: { slug: "april-l-obrien" } }, res);
    expect(log).toHaveBeenCalledWith("april-l-obrien");
    expect(res.headers.location).toBe("/a/april-l-obrien");
  });

  it("redirects a HEAD request without logging it", async () => {
    const log = vi.fn().mockResolvedValue();
    const res = fakeRes();
    await createHandler({ known, log })({ method: "HEAD", query: { slug: "april-l-obrien" } }, res);
    expect(log).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe("/a/april-l-obrien");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.ended).toBe(true);
  });

  it("redirects an unknown slug on HEAD without logging", async () => {
    const log = vi.fn();
    const res = fakeRes();
    await createHandler({ known, log })({ method: "HEAD", query: { slug: "nobody-here" } }, res);
    expect(log).not.toHaveBeenCalled();
    expect(res.headers.location).toBe("/about");
  });

  it("knows every frozen slug by default", async () => {
    const { default: slugs } = await import("../slugs.json", { with: { type: "json" } });
    const log = vi.fn().mockResolvedValue();
    const res = fakeRes();
    await createHandler({ log })({ query: { slug: slugs[0].slug } }, res);
    expect(res.headers.location).toBe(`/a/${slugs[0].slug}`);
  });
});

describe("logScan", () => {
  const env = { DATABASE_URL: "postgres://test" };

  it("inserts only the slug, as a bound parameter", async () => {
    const sql = vi.fn().mockResolvedValue([]);
    const connect = vi.fn(() => sql);
    await logScan("april-l-obrien", { env, connect });
    expect(connect).toHaveBeenCalledWith("postgres://test");
    const [strings, ...values] = sql.mock.calls[0];
    expect(strings.join("$")).toBe("insert into scans (slug) values ($)");
    expect(values).toEqual(["april-l-obrien"]);
  });

  it("throws when the insert fails or DATABASE_URL is missing", async () => {
    const connect = () => vi.fn().mockRejectedValue(new Error("connection refused"));
    await expect(logScan("a", { env, connect })).rejects.toThrow("connection refused");
    await expect(logScan("a", { env: {}, connect })).rejects.toThrow("not set");
  });

  it("gives up on a hung insert so the redirect isn't held", async () => {
    vi.useFakeTimers();
    const connect = () => vi.fn(() => new Promise(() => {}));
    const pending = expect(logScan("a", { env, connect })).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(1500);
    await pending;
    vi.useRealTimers();
  });
});
