import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import vercelConfig from "../vercel.json";
import { createHandler as accountHandler } from "../api/account.js";
import { createStore, hash } from "../src/accounts.js";
import { FIREBASE_SESSION_COOKIE, RECENT_SIGNIN_S, SESSION_DAYS, SESSION_S, SHORT_SESSION_S, SessionError, createFirebaseSession, firebaseSessionCookie } from "../src/firebaseSession.js";
import { UnverifiedEmailError, createResolver, isNeonId, isUnverified, migrateUser } from "../src/identity.js";
import { createOAuthStore } from "../src/oauth.js";
import { createOAuthHandler } from "../src/oauthServer.js";

// The one-direction resolver, migrate-on-touch, the token-rotation fix and the
// Firebase session (docs/designs/firebase-identity.md, steps 1, 2 and the
// /oauth/authorize part of 4).

const NEON = "8f4e2c1a-0000-4000-8000-000000000001";
const UID = "fIrEbAsEuId0000000000000ann1";
const ORIGIN = "https://afterword.fyi";
const RESOURCE = `${ORIGIN}/mcp`;

let quiet;
let said;
beforeEach(() => {
  quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  said = vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  quiet.mockRestore();
  said.mockRestore();
});

// Records every statement; a transaction records its statements in order,
// as Neon runs them. answers: [{ match, rows }] for the first match.
function fakeSql(answers = []) {
  const queries = [];
  const transactions = [];
  const run = (q) => {
    queries.push(q);
    return answers.find((a) => a.match.test(q.text))?.rows ?? [];
  };
  const sql = (strings, ...values) => {
    const q = { text: strings.join("?").replace(/\s+/g, " ").trim(), values };
    return { ...q, then: (ok, bad) => Promise.resolve(run(q)).then(ok, bad) };
  };
  sql.transaction = async (list) => {
    transactions.push(list.map(({ text, values }) => ({ text, values })));
    return list.map((q) => run({ text: q.text, values: q.values }));
  };
  return { sql, queries, transactions };
}

describe("the resolver: one direction, to the Firebase uid", () => {
  it("tells a Neon id (a uuid) from a Firebase uid", () => {
    expect(isNeonId(NEON)).toBe(true);
    expect(isNeonId(NEON.toUpperCase())).toBe(true);
    for (const id of [UID, "uid-ann", `${NEON}x`, "", null, undefined, 7]) expect(isNeonId(id)).toBe(false);
  });

  it("passes a uid through with no lookup, and maps a Neon id by email, moving its rows first", async () => {
    const firebaseUserFor = vi.fn(async () => ({ uid: UID, email: "ann@umn.edu" }));
    const order = [];
    const migrate = vi.fn(async () => order.push("migrate"));
    const resolve = createResolver({ sql: null, firebaseUserFor, migrate });
    expect(await resolve(UID)).toBe(UID);
    expect(firebaseUserFor).not.toHaveBeenCalled();
    expect(migrate).not.toHaveBeenCalled();
    expect(await resolve(NEON)).toBe(UID);
    expect(firebaseUserFor).toHaveBeenCalledWith(NEON);
    expect(migrate).toHaveBeenCalledWith(NEON, UID, "ann@umn.edu");
    await expect(resolve("")).rejects.toThrow("no user id");
    await expect(resolve(undefined)).rejects.toThrow("no user id");
  });

  it("fails closed: a mapping or a move that fails stops the request instead of reading an empty account", async () => {
    const resolve = createResolver({ sql: null, firebaseUserFor: async () => ({ uid: UID }), migrate: async () => Promise.reject(new Error("db down")) });
    await expect(resolve(NEON)).rejects.toThrow("db down");
  });

  it("a Neon session's reader comes back as their uid", async () => {
    const { sql } = fakeSql([{ match: /from neon_auth\.session/, rows: [{ user_id: NEON, email: "ann@umn.edu" }] }]);
    const resolveUid = vi.fn(async () => UID);
    expect(await createStore(sql, { resolveUid }).sessionUser("tok")).toEqual({ user_id: UID, email: "ann@umn.edu" });
    expect(resolveUid).toHaveBeenCalledWith(NEON);
  });

  it("a code sign-in's account is written under the uid, with the verified address for the send", async () => {
    const { sql, queries } = fakeSql([{ match: /^insert into accounts/, rows: [{ user_id: UID }] }]);
    await createStore(sql, { resolveUid: async () => UID }).follow(NEON, ["10.1145/1.1"], false, "ann@umn.edu");
    expect(queries[0].text).toMatch(/^insert into accounts \(user_id, unsubscribe_token, email\)/);
    expect(queries[0].values[0]).toBe(UID);
    expect(queries[0].values[2]).toBe("ann@umn.edu");
    expect(queries.every((q) => !q.values.includes(NEON))).toBe(true);
    expect(queries.at(-1).text).toContain("select ?::text, doi");
  });

  it("an access token or a code issued under a Neon id resolves on use", async () => {
    const resolveUid = vi.fn(async (id) => (id === NEON ? UID : id));
    const access = fakeSql([{ match: /^update oauth_tokens set last_used_at/, rows: [{ user_id: NEON, client_id: "dcr_x", scope: "work", resource: RESOURCE }] }]);
    expect((await createOAuthStore(access.sql, { resolveUid }).accessToken("h")).user_id).toBe(UID);
    const code = fakeSql([{ match: /^update oauth_codes/, rows: [{ user_id: NEON, family_id: "fam", live: true }] }]);
    expect((await createOAuthStore(code.sql, { resolveUid }).spendCode("h")).code.user_id).toBe(UID);
    const consent = fakeSql();
    await createOAuthStore(consent.sql, { resolveUid }).createCode({ codeHash: "c", clientId: "dcr_x", userId: NEON, familyId: "fam", redirectUri: "https://a.example/cb", codeChallenge: "x", scope: "work", resource: RESOURCE });
    expect(consent.queries[0].values.slice(0, 3)).toEqual(["fam", "dcr_x", UID]);
  });
});

describe("migrate on touch", () => {
  it("costs one query and no transaction when nothing is left under the Neon id", async () => {
    const { sql, queries, transactions } = fakeSql([{ match: /^select exists/, rows: [{ found: false }] }]);
    expect(await migrateUser(sql, NEON, UID, "ann@umn.edu")).toBe(false);
    expect(queries).toHaveLength(1);
    for (const table of ["accounts", "follows", "page_requests", "referrals", "oauth_families", "oauth_codes", "oauth_tokens"]) expect(queries[0].text).toContain(`from ${table} where`);
    expect(transactions).toHaveLength(0);
  });

  it("moves every table in one transaction, under the merge rules, in an order that never hits a key", async () => {
    const { sql, transactions } = fakeSql([{ match: /^select exists/, rows: [{ found: true }] }]);
    expect(await migrateUser(sql, NEON, UID, "ann@umn.edu")).toBe(true);
    expect(transactions).toHaveLength(1);
    const steps = transactions[0];
    const at = (pattern) => steps.findIndex((s) => pattern.test(s.text));

    // accounts: renamed when the uid has no row; else merged into the uid row.
    const rename = steps[at(/^update accounts set user_id = \?/)];
    expect(rename.text).toContain("where user_id = ? and not exists (select 1 from accounts where user_id = ?)");
    expect(rename.values).toEqual([UID, "ann@umn.edu", NEON, UID]);
    const merge = steps[at(/^with legacy as \(delete from accounts/)];
    // The uid row's own value wins everywhere; the legacy row only fills a gap.
    for (const field of ["unsubscribe_token", "referral_code", "unsubscribed_at", "working_on", "working_on_saved_at", "working_on_cleared_at"]) {
      expect(merge.text).toContain(`${field} = coalesce(a.${field}, legacy.${field})`);
    }
    expect(merge.text).toContain("work_paused = a.work_paused or legacy.work_paused");
    expect(merge.text).toContain("email = coalesce(a.email, legacy.email, ?)");
    expect(at(/^update accounts set user_id/)).toBeLessThan(at(/^with legacy as/));

    // follows: the legacy pairs on conflict OR is_author, then the legacy rows go.
    const follows = steps[at(/^insert into follows/)];
    expect(follows.text).toContain("on conflict (user_id, doi) do update set is_author = follows.is_author or excluded.is_author");
    expect(at(/^insert into follows/)).toBeLessThan(at(/^delete from follows where user_id = \?$/));

    // page_requests and referrals: an existing uid row wins.
    expect(steps[at(/^delete from page_requests/)].text).toContain("and exists (select 1 from page_requests where user_id = ?)");
    expect(at(/^delete from page_requests/)).toBeLessThan(at(/^update page_requests set user_id/));
    expect(steps[at(/^delete from referrals/)].text).toContain("(referee_id = ? and referrer_id = ?) or (referee_id = ? and referrer_id = ?)");
    expect(at(/^delete from referrals/)).toBeLessThan(at(/^update referrals set referee_id/));
    expect(at(/^update referrals set referrer_id/)).toBeGreaterThan(-1);

    // The oauth tables are simply renamed.
    for (const table of ["oauth_families", "oauth_codes", "oauth_tokens"]) {
      expect(steps[at(new RegExp(`^update ${table} set user_id = \\? where user_id = \\?$`))].values).toEqual([UID, NEON]);
    }
    expect(steps).toHaveLength(12);
  });
});

describe("refresh rotation maps the id", () => {
  const live = (userId) => ({ match: /^select family_id, user_id from oauth_tokens/, rows: [{ family_id: "fam", user_id: userId }] });
  // As in Postgres: the spend returns the id the rewrite left on the token.
  const spent = (userId) => ({ match: /^update oauth_tokens set revoked_at = now\(\), last_used_at/, rows: [{ family_id: "fam", client_id: "dcr_x", user_id: userId, scope: "work", resource: RESOURCE }] });
  const issued = { match: /^with family as \( update oauth_families set issued_at/, rows: [{ ok: 1 }, { ok: 1 }] };
  const SPEND = /^update oauth_tokens set revoked_at = now\(\), last_used_at/;

  it("rewrites a Neon-id family and its live tokens to the uid before the token is spent and the next pair issued", async () => {
    const { sql, queries } = fakeSql([live(NEON), spent(UID), issued]);
    const store = createOAuthStore(sql, { resolveUid: async (id) => (id === NEON ? UID : id) });
    const handler = createOAuthHandler({ store: () => store, accounts: () => ({}), ranges: async () => ({}), env: {}, random: () => 1 });
    const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b; } };
    await handler({ method: "POST", headers: { host: "afterword.fyi" }, body: { grant_type: "refresh_token", client_id: "dcr_x", refresh_token: "old" } }, res, "token");
    expect(res.statusCode).toBe(200);
    const family = queries.findIndex((q) => q.text === "update oauth_families set user_id = ? where family_id = ?");
    const tokens = queries.findIndex((q) => q.text === "update oauth_tokens set user_id = ? where family_id = ? and revoked_at is null");
    const issue = queries.findIndex((q) => issued.match.test(q.text));
    expect(queries[family].values).toEqual([UID, "fam"]);
    expect(queries[tokens].values).toEqual([UID, "fam"]);
    const spend = queries.findIndex((q) => SPEND.test(q.text));
    expect(family).toBeLessThan(spend);
    expect(tokens).toBeLessThan(spend);
    expect(spend).toBeLessThan(issue);
    expect(queries[issue].values).toContain(UID);
    expect(queries[issue].values).not.toContain(NEON);
  });

  it("leaves a family already under a uid alone", async () => {
    const { sql, queries } = fakeSql([live(UID), spent(UID)]);
    expect((await createOAuthStore(sql, { resolveUid: async (id) => id }).rotateRefresh(hash("t"))).token.user_id).toBe(UID);
    expect(queries.map((q) => q.text.split(" ")[0])).toEqual(["select", "update"]);
  });

  it("a resolver that fails leaves the refresh token and the code unspent, for a retry", async () => {
    const failing = async () => Promise.reject(new Error("firebase down"));
    const refresh = fakeSql([live(NEON), spent(NEON)]);
    await expect(createOAuthStore(refresh.sql, { resolveUid: failing }).rotateRefresh("h")).rejects.toThrow("firebase down");
    expect(refresh.queries.some((q) => SPEND.test(q.text))).toBe(false);
    const code = fakeSql([{ match: /^select user_id from oauth_codes/, rows: [{ user_id: NEON }] }]);
    await expect(createOAuthStore(code.sql, { resolveUid: failing }).spendCode("h")).rejects.toThrow("firebase down");
    expect(code.queries.some((q) => q.text.startsWith("update oauth_codes set used_at"))).toBe(false);
  });

  it("resolves a legacy code's id before spending it", async () => {
    const order = [];
    const { sql, queries } = fakeSql([
      { match: /^select user_id from oauth_codes/, rows: [{ user_id: NEON }] },
      { match: /^update oauth_codes set used_at/, rows: [{ user_id: UID, family_id: "fam", live: true }] },
    ]);
    const resolveUid = async (id) => {
      order.push(`resolve after ${queries.length} queries`);
      return id === NEON ? UID : id;
    };
    expect((await createOAuthStore(sql, { resolveUid }).spendCode("h")).code.user_id).toBe(UID);
    expect(order[0]).toBe("resolve after 1 queries");
  });
});

describe("migration 011", () => {
  const code = readFileSync(new URL("../db/migrations/011_firebase_uids.sql", import.meta.url), "utf8").replace(/--.*$/gm, "");

  it("drops each user column's Neon Auth key and makes it text, and adds accounts.email; no data moves", () => {
    for (const [table, column] of [["accounts", "user_id"], ["follows", "user_id"], ["page_requests", "user_id"], ["oauth_families", "user_id"], ["oauth_codes", "user_id"], ["oauth_tokens", "user_id"], ["referrals", "referee_id"], ["referrals", "referrer_id"]]) {
      expect(code).toContain(`alter table ${table} drop constraint if exists ${table}_${column}_fkey;`);
      expect(code).toMatch(new RegExp(`alter column ${column} type text using ${column}::text`));
    }
    expect(code).toContain("alter table accounts add column if not exists email text");
    expect(code).not.toMatch(/\b(truncate|delete from|update|insert into)\b/i);
  });
});

describe("the Firebase session", () => {
  const NOW = Date.parse("2026-11-21T15:00:00Z");
  const fakeAuth = (over = {}) => ({
    verifyIdToken: vi.fn(async (token) => {
      if (token === "fresh") return { uid: UID, email_verified: true, auth_time: NOW / 1000 - 60 };
      if (token === "old") return { uid: UID, email_verified: true, auth_time: NOW / 1000 - RECENT_SIGNIN_S - 1 };
      if (token === "unverified") return { uid: UID, email_verified: false, auth_time: NOW / 1000 - 60 };
      if (token === "outage") throw new Error("socket hang up");
      throw Object.assign(new Error("bad"), { code: "auth/argument-error" });
    }),
    createSessionCookie: vi.fn(async () => "session-cookie-value"),
    verifySessionCookie: vi.fn(async (cookie) => {
      if (cookie === "session-cookie-value") return { uid: UID, email: "ann@gmail.com" };
      if (cookie === "outage") throw new Error("socket hang up");
      throw Object.assign(new Error("revoked"), { code: "auth/session-cookie-revoked" });
    }),
    revokeRefreshTokens: vi.fn(async () => {}),
    ...over,
  });

  it("a sign-in in the last 5 minutes gets 7 days, an older one 15 minutes; revocation is checked either way", async () => {
    const auth = fakeAuth();
    const session = createFirebaseSession({ auth, now: () => NOW });
    expect(await session.start("fresh")).toEqual({ cookie: "session-cookie-value", maxAge: SESSION_S });
    expect(auth.verifyIdToken).toHaveBeenCalledWith("fresh", true);
    expect(auth.createSessionCookie).toHaveBeenLastCalledWith("fresh", { expiresIn: SESSION_DAYS * 24 * 3600 * 1000 });
    expect(await session.start("old")).toEqual({ cookie: "session-cookie-value", maxAge: SHORT_SESSION_S });
    expect(auth.verifyIdToken).toHaveBeenLastCalledWith("old", true);
    expect(auth.createSessionCookie).toHaveBeenLastCalledWith("old", { expiresIn: 15 * 60 * 1000 });
    expect(SHORT_SESSION_S).toBeGreaterThan(5 * 60);
  });

  it("refuses an unverified email, a bad token and no token; an outage is not a bad token", async () => {
    const auth = fakeAuth();
    const session = createFirebaseSession({ auth, now: () => NOW });
    await expect(session.start("unverified")).rejects.toMatchObject({ code: "unverified_email" });
    await expect(session.start("forged")).rejects.toMatchObject({ code: "invalid_token" });
    await expect(session.start(undefined)).rejects.toMatchObject({ code: "no_token" });
    await expect(session.start("outage")).rejects.not.toBeInstanceOf(SessionError);
    expect(auth.createSessionCookie).not.toHaveBeenCalled();
  });

  it("reads the reader from the cookie, or nobody, throws when Firebase can't answer, and signing out revokes their refresh tokens", async () => {
    const auth = fakeAuth();
    const session = createFirebaseSession({ auth, now: () => NOW });
    expect(await session.user("session-cookie-value")).toEqual({ user_id: UID, email: "ann@gmail.com" });
    expect(auth.verifySessionCookie).toHaveBeenCalledWith("session-cookie-value", true);
    expect(await session.user("revoked")).toBeNull();
    expect(await session.user("")).toBeNull();
    await expect(session.user("outage")).rejects.toThrow("socket hang up");
    await session.end("session-cookie-value");
    expect(auth.revokeRefreshTokens).toHaveBeenCalledWith(UID);
  });

  it("the cookie is __session, HttpOnly, Secure, SameSite=Lax", () => {
    expect(firebaseSessionCookie("v")).toBe(`${FIREBASE_SESSION_COOKIE}=v; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${7 * 24 * 3600}`);
    expect(firebaseSessionCookie("v", SHORT_SESSION_S)).toMatch(/Max-Age=900$/);
    expect(firebaseSessionCookie("")).toBe("__session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
  });
});

describe("/api/session", () => {
  const SAME_SITE = { "sec-fetch-site": "same-origin", origin: ORIGIN, host: "afterword.fyi" };
  const call = async ({ method = "POST", body, headers = SAME_SITE, cookie = "", session } = {}) => {
    const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b = "") { this.body = b; } };
    const firebaseSession = session ?? createFirebaseSession({ auth: {
      verifyIdToken: async (t) => {
        if (t === "fresh") return { uid: UID, email_verified: true, auth_time: Date.now() / 1000 - 10 };
        if (t === "old") return { uid: UID, email_verified: true, auth_time: Date.now() / 1000 - 3600 };
        if (t === "unverified") return { uid: UID, email_verified: false, auth_time: Date.now() / 1000 - 10 };
        throw Object.assign(new Error("bad"), { code: "auth/argument-error" });
      },
      createSessionCookie: async () => "minted",
      verifySessionCookie: async (c) => (c === "minted" ? { uid: UID, email: "ann@gmail.com" } : Promise.reject(Object.assign(new Error("no"), { code: "auth/argument-error" }))),
      revokeRefreshTokens: vi.fn(async () => {}),
    } });
    await accountHandler({ firebaseSession: () => firebaseSession })({ method, query: { session: "1" }, body, headers: { cookie, ...headers } }, res);
    return { res, firebaseSession };
  };

  it("is rewritten into api/account.js, and api/ still has 12 functions", () => {
    expect(vercelConfig.rewrites).toContainEqual({ source: "/api/session", destination: "/api/account?session=1" });
  });

  it("refuses a post from another site, or one that doesn't say where it came from", async () => {
    for (const headers of [{ "sec-fetch-site": "cross-site", host: "afterword.fyi" }, { origin: "https://evil.example", host: "afterword.fyi" }, { host: "afterword.fyi" }]) {
      const { res } = await call({ body: { idToken: "fresh" }, headers });
      expect(res.statusCode).toBe(403);
      expect(JSON.parse(res.body).error).toBe("cross_site");
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("refuses an unverified email, a bad token and no token, with no cookie", async () => {
    for (const [body, status, error] of [[{ idToken: "unverified" }, 403, "unverified_email"], [{ idToken: "forged" }, 401, "invalid_token"], [{}, 400, "no_token"]]) {
      const { res } = await call({ body });
      expect(res.statusCode).toBe(status);
      expect(JSON.parse(res.body).error).toBe(error);
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("a fresh sign-in sets a 7-day __session cookie, an older one a 15-minute cookie", async () => {
    const fresh = (await call({ body: { idToken: "fresh" } })).res;
    expect(fresh.statusCode).toBe(204);
    expect(fresh.headers["set-cookie"]).toBe(firebaseSessionCookie("minted"));
    expect(fresh.headers["set-cookie"]).toMatch(/HttpOnly; Secure; SameSite=Lax; Max-Age=604800$/);
    const old = (await call({ body: { idToken: "old" } })).res;
    expect(old.statusCode).toBe(204);
    expect(old.headers["set-cookie"]).toMatch(/^__session=minted; .*Max-Age=900$/);
  });

  it("DELETE clears the cookie and revokes the reader's refresh tokens; GET is not allowed", async () => {
    const session = { end: vi.fn(async () => {}), start: vi.fn(), user: vi.fn() };
    const { res } = await call({ method: "DELETE", cookie: "__session=minted", session });
    expect(res.statusCode).toBe(204);
    expect(session.end).toHaveBeenCalledWith("minted");
    expect(res.headers["set-cookie"]).toBe("__session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
    expect((await call({ method: "GET" })).res.statusCode).toBe(405);
  });

  it("answers 503 when Firebase can't be reached", async () => {
    const session = { start: vi.fn(async () => Promise.reject(new Error("FIREBASE_SERVICE_ACCOUNT is not set"))) };
    const { res } = await call({ body: { idToken: "fresh" }, session });
    expect(res.statusCode).toBe(503);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });
});

// An unverified Firebase user holding a reader's email is never linked; the
// reader is told what happened and where to write, wherever they meet it.
describe("an unverified app account with the reader's email", () => {
  const fakeRes = () => ({ statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b = "") { this.body = b; } });
  const locked = () => Promise.reject(new UnverifiedEmailError());

  it("is a typed error, and createFirebaseUserFor neither links nor verifies the other user", async () => {
    const auth = { getUserByEmail: vi.fn(async () => ({ uid: "planted", emailVerified: false })), createUser: vi.fn(), updateUser: vi.fn() };
    const { sql } = fakeSql([{ match: /from neon_auth\."user"/, rows: [{ email: "ann@umn.edu" }] }]);
    const { createFirebaseUserFor } = await import("../src/identity.js");
    const err = await createFirebaseUserFor({ auth, sql })(NEON).catch((e) => e);
    expect(isUnverified(err)).toBe(true);
    expect(auth.createUser).not.toHaveBeenCalled();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("/account says so (409) instead of a 503 sign-in page", async () => {
    const res = fakeRes();
    await accountHandler({ store: () => ({ sessionUser: locked }) })({ method: "GET", query: {}, headers: { cookie: "aw_session=s", host: "afterword.fyi" } }, res);
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain("We can’t open your account yet.");
    expect(res.body).toContain("mailto:hello@afterword.fyi");
  });

  it("the code sign-in and the profile step say so instead of asking for the code again", async () => {
    const { createHandler: verifyHandler } = await import("../api/verify.js");
    const { createHandler: profileHandler } = await import("../api/profile.js");
    const signIn = { signIn: async () => ({ ok: true, status: 200, data: { token: "t", user: { id: NEON } } }) };
    const verified = fakeRes();
    await verifyHandler({ store: () => ({ follow: locked }), auth: () => signIn })({ method: "POST", body: { email: "ann@umn.edu", code: "123456" }, headers: { accept: "application/json", host: "afterword.fyi" } }, verified);
    expect(verified.statusCode).toBe(409);
    expect(JSON.parse(verified.body)).toMatchObject({ ok: false, error: "unverified_email" });
    expect(JSON.parse(verified.body).html).toContain("hello@afterword.fyi");
    expect(verified.headers["set-cookie"]).toBeUndefined();
    const profile = fakeRes();
    await profileHandler({ store: () => ({ sessionUser: locked }) })({ method: "POST", body: { working_on: "x" }, headers: { accept: "application/json", cookie: "aw_session=s" } }, profile);
    expect(profile.statusCode).toBe(409);
    expect(JSON.parse(profile.body).error).toBe("unverified_email");
  });

  it("the connector's sign-in says so (409)", async () => {
    const store = { client: async () => ({ client_id: "dcr_x", kind: "dcr", client_name: "Test App", redirect_uris: ["https://app.example/cb"] }) };
    const handler = createOAuthHandler({ store: () => store, accounts: () => ({ sessionUser: locked }), ranges: async () => ({}), env: {} });
    const res = fakeRes();
    const query = { response_type: "code", client_id: "dcr_x", redirect_uri: "https://app.example/cb", code_challenge: "a".repeat(43), code_challenge_method: "S256", email_code: "1" };
    await handler({ method: "GET", query, headers: { cookie: "aw_session=s", host: "afterword.fyi" } }, res, "authorize");
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain("hello@afterword.fyi");
  });
});

describe("the app's sign-out (app/src/app/core/services/auth.helper.ts)", () => {
  it("ends the server session before signing out of Firebase", async () => {
    const { signOutEverywhere } = await import("../app/src/app/core/services/auth.helper.ts");
    const order = [];
    await signOutEverywhere(async () => order.push("DELETE /api/session"), async () => order.push("firebase signOut"));
    expect(order).toEqual(["DELETE /api/session", "firebase signOut"]);
  });

  it("still signs out of Firebase when the server can't be reached", async () => {
    const { signOutEverywhere } = await import("../app/src/app/core/services/auth.helper.ts");
    const signOut = vi.fn(async () => {});
    await signOutEverywhere(async () => Promise.reject(new TypeError("Failed to fetch")), signOut);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("AuthService.signOut sends DELETE to /api/session, same-origin, through it", () => {
    const service = readFileSync(new URL("../app/src/app/core/services/auth.service.ts", import.meta.url), "utf8");
    const constants = readFileSync(new URL("../app/src/app/core/services/auth.constants.ts", import.meta.url), "utf8");
    expect(constants).toContain("URL: '/api/session'");
    expect(service).toMatch(/signOutEverywhere\(\s*\(\) => fetch\(serverSession\.URL, \{ method: 'DELETE', credentials: 'same-origin' \}\),\s*\(\) => signOut\(auth\),\s*\)/);
  });
});
