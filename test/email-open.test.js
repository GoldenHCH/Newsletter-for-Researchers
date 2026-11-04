import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createHandler, logEmailOpen } from "../api/email-open.js";
import { emailTarget } from "../src/emailLinks.js";
import deployed from "../email-links.json" with { type: "json" };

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

const TOKEN = "abcdefghijklmnop";
const PAPER = "https://doi.org/10.1145/ABC.1";
const map = {
  [TOKEN]: [
    { position: 1, kind: "now", fallback: false, url: PAPER },
    { position: 2, kind: "history", fallback: true, url: "https://hdl.handle.net/2142/1" },
    { position: 3, kind: "followed", fallback: false, url: "javascript:alert(1)" },
  ],
};
const get = (query, method) => ({ method, query: { t: TOKEN, ...query } });

describe("/e/<token>/<n> email open route", () => {
  it("logs the open and redirects to the paper from the deployed map", async () => {
    const log = vi.fn().mockResolvedValue();
    const res = fakeRes();
    await createHandler({ map, log })(get({ n: "1" }), res);
    expect(log).toHaveBeenCalledWith({ token: TOKEN, kind: "now", fallback: false, position: 1, url: PAPER });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(PAPER);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.ended).toBe(true);
  });

  it("takes the destination from the map, never from the request", async () => {
    const log = vi.fn().mockResolvedValue();
    const res = fakeRes();
    await createHandler({ map, log })(get({ n: "2", url: "https://evil.example/", to: "//evil.example" }), res);
    expect(res.headers.location).toBe("https://hdl.handle.net/2142/1");
    expect(log.mock.calls[0][0]).toEqual({ token: TOKEN, kind: "history", fallback: true, position: 2, url: "https://hdl.handle.net/2142/1" });
  });

  it("logs nothing but the token, kind, fallback flag, position and paper", async () => {
    const log = vi.fn().mockResolvedValue();
    const req = { ...get({ n: "1" }), headers: { "user-agent": "Mozilla/5.0", "x-forwarded-for": "203.0.113.9", cookie: "aw_session=x" } };
    await createHandler({ map, log })(req, fakeRes());
    expect(Object.keys(log.mock.calls[0][0]).sort()).toEqual(["fallback", "kind", "position", "token", "url"]);
  });

  it("sends an unknown token, a bad position or a non-https link home without logging", async () => {
    const log = vi.fn();
    const bad = [
      { t: "zzzzzzzzzzzzzzzz", n: "1" },
      { t: "short", n: "1" },
      { t: "__proto__", n: "1" },
      { t: "constructor", n: "1" },
      { t: undefined, n: "1" },
      { n: "0" },
      { n: "4" },
      { n: "01" },
      { n: "1.5" },
      { n: "" },
      { n: undefined },
      { n: "3" },
    ];
    for (const query of bad) {
      const res = fakeRes();
      await createHandler({ map, log })(get(query), res);
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe("/about");
      expect(res.headers["cache-control"]).toBe("no-store");
    }
    expect(log).not.toHaveBeenCalled();
  });

  it("redirects a HEAD request without logging it", async () => {
    const log = vi.fn().mockResolvedValue();
    const res = fakeRes();
    await createHandler({ map, log })(get({ n: "1" }, "HEAD"), res);
    expect(log).not.toHaveBeenCalled();
    expect(res.headers.location).toBe(PAPER);
  });

  it("still redirects when the insert fails", async () => {
    const log = vi.fn().mockRejectedValue(new Error("neon down"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = fakeRes();
    await createHandler({ map, log })(get({ n: "1" }), res);
    err.mockRestore();
    expect(res.headers.location).toBe(PAPER);
  });

  it("reads the committed email-links.json by default", async () => {
    expect(typeof deployed).toBe("object");
    const res = fakeRes();
    await createHandler({ log: vi.fn() })(get({ n: "1", t: "nosuchtokenhere0" }), res);
    expect(res.headers.location).toBe("/about");
  });

  it("emailTarget accepts only own keys of the map", () => {
    expect(emailTarget(TOKEN, 1, map).url).toBe(PAPER);
    expect(emailTarget("hasOwnProperty00", 1, map)).toBeNull();
    expect(emailTarget(TOKEN, 3, map)).toBeNull();
  });
});

describe("logEmailOpen", () => {
  const env = { DATABASE_URL: "postgres://test" };
  const open = { token: TOKEN, kind: "now", fallback: false, position: 1, url: PAPER };

  it("inserts the token, kind, fallback, position and paper as bound parameters", async () => {
    const sql = vi.fn().mockResolvedValue([]);
    await logEmailOpen(open, { env, connect: () => sql });
    const [strings, ...values] = sql.mock.calls[0];
    expect(strings.join("$")).toBe("insert into email_clicks (token, kind, fallback, position, paper) values ($, $, $, $, $)");
    expect(values).toEqual([TOKEN, "now", false, 1, "10.1145/abc.1"]);
  });

  it("throws when DATABASE_URL is missing or the insert hangs", async () => {
    await expect(logEmailOpen(open, { env: {}, connect: () => vi.fn() })).rejects.toThrow("not set");
    vi.useFakeTimers();
    const pending = expect(logEmailOpen(open, { env, connect: () => vi.fn(() => new Promise(() => {})) })).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(1500);
    await pending;
    vi.useRealTimers();
  });
});

describe("routing and storage", () => {
  it("vercel.json rewrites /e/:token/:n to the email open function", () => {
    const { rewrites } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
    expect(rewrites).toContainEqual({ source: "/e/:token/:n", destination: "/api/email-open?t=:token&n=:n" });
  });

  it("the email_clicks migration is additive and stores no reader data", () => {
    const sql = readFileSync(new URL("../db/migrations/006_email_clicks.sql", import.meta.url), "utf8");
    const code = sql.replace(/--.*$/gm, "");
    expect(code).toMatch(/create table if not exists email_clicks \(/);
    expect(code).not.toMatch(/\b(drop|alter|truncate|delete|update)\b/i);
    expect(code).not.toMatch(/\b(ip|user_agent|ua|cookie|session|email|user_id|working_on)\b/i);
    expect([...code.matchAll(/^ {2}(\w+) /gm)].map((m) => m[1])).toEqual(["id", "token", "kind", "fallback", "position", "paper", "ts"]);
  });
});
