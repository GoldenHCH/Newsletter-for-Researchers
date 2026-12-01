import crypto from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { neon } from "@neondatabase/serverless";
import {
  MAX_MULTIPLIER,
  canonicalEmail,
  clearRefCookie,
  createReferralStore,
  emailKey,
  inviteUrl,
  isCode,
  multiplier,
  newCode,
  refCookie,
  scaled,
} from "../src/referrals.js";
import { createStore, hash } from "../src/accounts.js";
import { inviteBlock, limitsText, renderAccountPage } from "../src/accountPages.js";
import { createHandler as verifyHandler } from "../api/verify.js";
import { createHandler as accountHandler } from "../api/account.js";

const USER = "8f4e2c1a-0000-4000-8000-000000000001";
const FRIEND = "8f4e2c1a-0000-4000-8000-000000000002";
const CODE = "AbCd12_-";

function fakeRes() {
  const headers = {};
  return {
    headers,
    statusCode: 200,
    body: "",
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    end(body = "") {
      this.body = body;
    },
    get json() {
      return JSON.parse(this.body);
    },
  };
}

const req = ({ method = "POST", body = {}, cookie = "", query = {}, json = true } = {}) => ({
  method,
  body,
  query,
  headers: { accept: json ? "application/json" : "text/html", cookie, "x-real-ip": "198.51.100.7" },
});

// A tagged-template sql that answers by the start of the query.
const fakeSql = (rows = {}) => {
  const queries = [];
  const sql = vi.fn(async (strings, ...values) => {
    const text = strings.join("?").replace(/\s+/g, " ").trim();
    queries.push({ text, values });
    for (const [match, answer] of Object.entries(rows)) if (text.startsWith(match)) return answer(values);
    return [];
  });
  return { sql, queries };
};

describe("the multiplier", () => {
  it("adds half per counted referral and half for being invited, up to 3x", () => {
    expect(multiplier()).toBe(1);
    expect(multiplier({ counted: 1 })).toBe(1.5);
    expect(multiplier({ counted: 2 })).toBe(2);
    expect(multiplier({ invited: true })).toBe(1.5);
    expect(multiplier({ counted: 3, invited: true })).toBe(3);
    expect(multiplier({ counted: 40 })).toBe(MAX_MULTIPLIER);
    expect(multiplier({ counted: "2", invited: false })).toBe(2);
  });

  it("scales a limit down to a whole number", () => {
    expect(scaled(10, 1.5)).toBe(15);
    expect(scaled(15, 1.5)).toBe(22);
    expect(scaled(15, 2)).toBe(30);
    expect(scaled(100)).toBe(100);
    expect(limitsText(2)).toBe("20 paper searches an hour, 30 notes a day and 200 open notes");
  });
});

describe("codes, links and cookies", () => {
  it("makes 8-character URL-safe codes and checks their shape", () => {
    for (let i = 0; i < 50; i++) expect(isCode(newCode())).toBe(true);
    for (const bad of ["", "short", "AbCd1234x", "AbCd 123", "AbCd/123", null, 12345678]) expect(isCode(bad)).toBe(false);
    expect(inviteUrl("https://afterword.fyi", CODE)).toBe(`https://afterword.fyi/invite/${CODE}`);
  });

  it("the cookie lasts 30 days, HttpOnly and SameSite=Lax, and can be cleared", () => {
    expect(refCookie(CODE)).toBe(`aw_ref=${CODE}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
    expect(clearRefCookie()).toMatch(/^aw_ref=; .*Max-Age=0$/);
  });

  it("one inbox has one key, however it is spelled", () => {
    expect(canonicalEmail(" Ann.Lee+lab@Gmail.com ")).toBe("annlee@gmail.com");
    expect(canonicalEmail("a.n.n.lee@googlemail.com")).toBe("annlee@gmail.com");
    expect(canonicalEmail("ann.lee+x@umn.edu")).toBe("ann.lee@umn.edu");
    expect(emailKey("annlee+1@gmail.com")).toBe(emailKey("ann.lee@gmail.com"));
    expect(emailKey("ann@umn.edu")).toBe(hash("ann@umn.edu"));
    expect(emailKey("ann@umn.edu")).not.toBe(emailKey("bo@umn.edu"));
  });
});

describe("the referral store", () => {
  const owner = (email = "golden@byu.edu", user_id = USER) => ({ "select a.user_id, coalesce(u.email, a.email) as email from accounts": () => [{ user_id, email }] });

  it("records a new account as the code owner's referral", async () => {
    const { sql, queries } = fakeSql({ ...owner(), "insert into referrals": () => [{ referee_id: FRIEND }] });
    expect(await createReferralStore(sql).attribute(FRIEND, CODE, "Bo@UMN.edu")).toBe(true);
    expect(queries[0].values).toEqual([CODE, CODE]);
    expect(queries[1].text).toContain("on conflict do nothing returning referee_id");
    expect(queries[1].values).toEqual([FRIEND, USER, hash("bo@umn.edu")]);
  });

  it("refuses a bad or unknown code, the owner's own account or inbox, and an inbox already counted", async () => {
    const none = fakeSql();
    expect(await createReferralStore(none.sql).attribute(FRIEND, "nope", "bo@umn.edu")).toBe(false);
    expect(none.sql).not.toHaveBeenCalled();
    expect(await createReferralStore(none.sql).attribute(FRIEND, CODE, "bo@umn.edu")).toBe(false);

    const self = fakeSql(owner());
    expect(await createReferralStore(self.sql).attribute(USER, CODE, "other@umn.edu")).toBe(false);
    const alias = fakeSql(owner("golden.huang@gmail.com"));
    expect(await createReferralStore(alias.sql).attribute(FRIEND, CODE, "goldenhuang+2@gmail.com")).toBe(false);
    for (const s of [self, alias]) expect(s.queries.some((q) => q.text.startsWith("insert"))).toBe(false);

    const taken = fakeSql(owner());
    expect(await createReferralStore(taken.sql).attribute(FRIEND, CODE, "bo@umn.edu")).toBe(false);
  });

  it("use counts the reader's own referral and returns their multiplier in one query", async () => {
    const { sql, queries } = fakeSql({ with: () => [{ counted: 1, invited: true }] });
    expect(await createReferralStore(sql).use(USER)).toBe(2);
    expect(queries).toHaveLength(1);
    expect(queries[0].text).toContain("update referrals set counted_at = now() where referee_id = ? and counted_at is null");
  });

  it("use calls onCounted only when this call counted the referral (api/mcp.js sends referral_counted)", async () => {
    const onCounted = vi.fn();
    const first = fakeSql({ with: () => [{ counted: 0, invited: true, just_counted: true }] });
    expect(await createReferralStore(first.sql).use(USER, onCounted)).toBe(1.5);
    expect(onCounted).toHaveBeenCalledTimes(1);
    const again = fakeSql({ with: () => [{ counted: 0, invited: true, just_counted: false }] });
    await createReferralStore(again.sql).use(USER, onCounted);
    expect(onCounted).toHaveBeenCalledTimes(1);
  });

  it("code makes one on first need and keeps it after", async () => {
    const { sql, queries } = fakeSql({ "update accounts set referral_code": () => [{ referral_code: CODE }] });
    expect(await createReferralStore(sql).code(USER)).toBe(CODE);
    expect(queries[0].text).toContain("set referral_code = coalesce(referral_code, ?)");
    expect(isCode(queries[0].values[0])).toBe(true);
    expect(await createReferralStore(fakeSql().sql).code(USER)).toBeNull();
  });
});

describe("sign-up with an invite (POST /api/verify)", () => {
  const store = (created) => ({ follow: vi.fn().mockResolvedValue({ created }), createPageRequest: vi.fn() });
  const auth = () => ({ signIn: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { token: "sess-token", user: { id: FRIEND } } }) });
  const verify = (deps, cookie) => {
    const res = fakeRes();
    return verifyHandler({ auth, now: () => new Date("2026-11-05T15:00:00Z"), ...deps })(
      req({ body: { email: "bo@umn.edu", code: "123456", mode: "signin" }, cookie }),
      res,
    ).then(() => res);
  };

  it("credits a new account to the inviter and clears the cookie", async () => {
    const referrals = { attribute: vi.fn().mockResolvedValue(true) };
    const res = await verify({ store: () => store(true), referrals: () => referrals }, `aw_ref=${CODE}`);
    expect(referrals.attribute).toHaveBeenCalledWith(FRIEND, CODE, "bo@umn.edu");
    expect(res.headers["set-cookie"]).toEqual([expect.stringMatching(/^aw_session=sess-token;/), clearRefCookie()]);
  });

  it("an existing account, or no cookie, credits nobody", async () => {
    const referrals = { attribute: vi.fn() };
    const old = await verify({ store: () => store(false), referrals: () => referrals }, `aw_ref=${CODE}`);
    expect(old.headers["set-cookie"]).toEqual([expect.stringMatching(/^aw_session=/), clearRefCookie()]);
    const plain = await verify({ store: () => store(true), referrals: () => referrals }, "");
    expect(plain.headers["set-cookie"]).toMatch(/^aw_session=sess-token;/);
    expect(referrals.attribute).not.toHaveBeenCalled();
  });

  it("a referral that can't be saved never blocks the sign-in", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const referrals = { attribute: vi.fn().mockRejectedValue(new Error("no table")) };
    const res = await verify({ store: () => store(true), referrals: () => referrals }, `aw_ref=${CODE}`);
    expect(res.json).toEqual({ ok: true, redirect: "/account" });
    expect(quiet).toHaveBeenCalledWith("[verify] referral: no table");
    quiet.mockRestore();
  });
});

describe("/invite/<code> and the account page", () => {
  it("sets the cookie and goes to /connect; a bad code gets no cookie", async () => {
    const good = fakeRes();
    await accountHandler()(req({ method: "GET", query: { invite: CODE } }), good);
    expect(good.statusCode).toBe(303);
    expect(good.headers.location).toBe("/connect");
    expect(good.headers["set-cookie"]).toBe(refCookie(CODE));
    const bad = fakeRes();
    await accountHandler()(req({ method: "GET", query: { invite: "<script>" } }), bad);
    expect(bad.headers.location).toBe("/connect");
    expect(bad.headers["set-cookie"]).toBeUndefined();
  });

  it("shows the invite link, what it has earned and the limits now", () => {
    const html = inviteBlock({ code: CODE, counted: 1, waiting: 2, invited: true, multiplier: 2 }, "https://afterword.fyi");
    expect(html).toContain('<h2 class="title" id="invite">Invite a colleague</h2>');
    expect(html).toContain(`<code>https://afterword.fyi/invite/${CODE}</code>`);
    expect(html).toContain("1 colleague joined and used Afterword · 2 colleagues joined and haven’t used it yet · you joined through an invite.");
    expect(html).toContain("Your assistant’s limits now: 20 paper searches an hour, 30 notes a day and 200 open notes.");
    expect(html).not.toContain("the most invites can raise them");
    expect(inviteBlock({ code: CODE, counted: 4, waiting: 0, invited: false, multiplier: 3 })).toContain("That’s the most invites can raise them.");
    expect(inviteBlock({ code: CODE, counted: 0, waiting: 0, invited: false, multiplier: 1 })).toContain("<p class=\"meta\">Your assistant’s limits now: 10 paper searches");
    expect(inviteBlock(null)).toBe("");
    expect(html).not.toMatch(/\bfree\b/i);
  });

  it("the signed-in page carries the invite section, and leaves it out when it can't load", async () => {
    const page = (invite) => renderAccountPage({ email: "ann@umn.edu", account: null, follows: [], next: { label: "Monday, Nov 9" }, invite });
    expect(page({ code: CODE, counted: 0, waiting: 0, invited: false, multiplier: 1 })).toContain("Invite a colleague");
    expect(page(null)).not.toContain("Invite a colleague");

    const res = fakeRes();
    const store = {
      sessionUser: vi.fn().mockResolvedValue({ user_id: USER, email: "ann@umn.edu" }),
      account: vi.fn().mockResolvedValue({ account: null, follows: [] }),
    };
    const referrals = { summary: vi.fn().mockResolvedValue({ code: CODE, counted: 2, waiting: 0, invited: false, multiplier: 2 }) };
    const notes = { notes: vi.fn().mockResolvedValue([]), paused: vi.fn().mockResolvedValue(false) };
    const oauth = { connections: vi.fn().mockResolvedValue([]) };
    await accountHandler({ store: () => store, referrals: () => referrals, notes: () => notes, oauth: () => oauth, env: {} })(
      req({ method: "GET", json: false, cookie: "aw_session=s" }),
      res,
    );
    expect(referrals.summary).toHaveBeenCalledWith(USER);
    expect(res.body).toContain("/invite/AbCd12_-");
    expect(res.body).toContain("2 colleagues joined and used Afterword.");
  });
});

// Runs against a real database when DATABASE_URL is set, with migration 009
// applied (a Neon branch, never production).
describe.skipIf(!process.env.DATABASE_URL)("referrals in Postgres", () => {
  const sql = neon(process.env.DATABASE_URL ?? "postgres://x");
  const referrals = createReferralStore(sql);
  const accounts = createStore(sql);
  const tag = crypto.randomUUID().slice(0, 8);
  const user = async (email) => {
    const [row] = await sql`
      insert into neon_auth."user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
      values (gen_random_uuid(), ${email}, ${email}, true, now(), now()) returning id`;
    expect((await accounts.follow(row.id, [], false)).created).toBe(true);
    expect((await accounts.follow(row.id, [], false)).created).toBe(false);
    return row.id;
  };

  it("an invite counts on first use, raises both readers, and one inbox counts once", async () => {
    const inviter = await user(`inviter.${tag}@gmail.com`);
    const friend = await user(`friend-${tag}@example.test`);
    const alias = await user(`friend-${tag}+2@example.test`);
    const self = await user(`inviter${tag}+x@gmail.com`);
    try {
      const code = await referrals.code(inviter);
      expect(await referrals.code(inviter)).toBe(code);

      expect(await referrals.attribute(friend, code, `friend-${tag}@example.test`)).toBe(true);
      expect(await referrals.attribute(friend, code, `friend-${tag}@example.test`)).toBe(false);
      expect(await referrals.attribute(alias, code, `friend-${tag}+2@example.test`)).toBe(false);
      expect(await referrals.attribute(self, code, `inviter${tag}+x@gmail.com`)).toBe(false);

      expect(await referrals.summary(inviter)).toMatchObject({ code, counted: 0, waiting: 1, invited: false, multiplier: 1 });
      const onCounted = vi.fn();
      expect(await referrals.use(inviter, onCounted)).toBe(1);
      expect(await referrals.use(friend, onCounted)).toBe(1.5);
      expect(onCounted).toHaveBeenCalledTimes(1);
      expect(await referrals.summary(inviter)).toMatchObject({ counted: 1, waiting: 0, multiplier: 1.5 });
      expect(await referrals.use(friend, onCounted)).toBe(1.5);
      expect(onCounted).toHaveBeenCalledTimes(1);
      expect(await referrals.use(inviter)).toBe(1.5);
    } finally {
      await sql`delete from neon_auth."user" where id = any(${[inviter, friend, alias, self]}::uuid[])`;
    }
    const [left] = await sql`select count(*)::int as n from referrals where referrer_id = ${inviter}`;
    expect(left.n).toBe(0);
  });
});
