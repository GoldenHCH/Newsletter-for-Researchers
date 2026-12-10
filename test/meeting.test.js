import { describe, it, expect, vi } from "vitest";
import { MAX_MULTIPLIER, createReferralStore, createUidByEmail, meetLink, meetPath, meetingUrl, multiplier } from "../src/referrals.js";
import { meetingBlock, renderAccountPage } from "../src/accountPages.js";
import { VETS_AFTER_CALL, accountLimited, dayLimit, openLimit, vetLimited } from "../api/mcp.js";
import { createHandler as accountHandler } from "../api/account.js";
import { recordMeeting } from "../scripts/meeting.js";

// A call with us raises a reader's limits to the most (src/referrals.js,
// db/migrations/013_meetings_table.sql).

const USER = "uidAnn000000000000000000001";
const NEON_ID = "8f4e2c1a-0000-4000-8000-000000000001";
const BOOKING = "https://cal.example/afterword/20min";
const MEET = "https://afterword.fyi/meet?from=limit";
const INVITE = "https://afterword.fyi/invite/AbCd1234";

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
  };
}
const get = (query, cookie = "") => ({ method: "GET", body: {}, query, headers: { accept: "text/html", cookie } });

describe("the multiplier after a call", () => {
  it("is the most, whatever the invites", () => {
    expect(multiplier({ met: true })).toBe(MAX_MULTIPLIER);
    expect(multiplier({ counted: 1, invited: true, met: true })).toBe(MAX_MULTIPLIER);
    expect(multiplier({ counted: 1, met: false })).toBe(1.5);
  });

  it("the booking address is MEETING_URL, https only, and the link shown is /meet", () => {
    expect(meetingUrl({ MEETING_URL: ` ${BOOKING} ` })).toBe(BOOKING);
    for (const bad of [undefined, "", "cal.example/x", "http://cal.example/x", "javascript:alert(1)"]) expect(meetingUrl({ MEETING_URL: bad })).toBeNull();
    expect(meetPath("account")).toBe("/meet?from=account");
    expect(meetPath("<script>")).toBe("/meet");
    expect(meetLink("https://afterword.fyi", "limit", { MEETING_URL: BOOKING })).toBe(MEET);
    expect(meetLink("https://afterword.fyi", "limit", {})).toBeNull();
  });
});

describe("the store", () => {
  it("use and summary count the call, and met reads it", async () => {
    const used = fakeSql({ with: () => [{ counted: 0, invited: false, met: true }] });
    expect(await createReferralStore(used.sql).use(USER)).toBe(MAX_MULTIPLIER);
    expect(used.queries[0].text).toContain("exists (select 1 from meetings where user_id = ?) as met");
    expect(used.queries[0].text).not.toContain("met_at");

    const summed = fakeSql({
      "update accounts set referral_code": () => [{ referral_code: "AbCd1234" }],
      "select (select count(*)": () => [{ counted: 1, waiting: 0, invited: false, met: true }],
    });
    expect(await createReferralStore(summed.sql).summary(USER)).toEqual({ code: "AbCd1234", counted: 1, waiting: 0, invited: false, met: true, multiplier: MAX_MULTIPLIER });

    expect(await createReferralStore(fakeSql({ "select exists": () => [{ met: true }] }).sql).met(USER)).toBe(true);
    expect(await createReferralStore(fakeSql({ "select exists": () => [{ met: false }] }).sql).met(USER)).toBe(false);
    expect(await createReferralStore(fakeSql().sql).met(USER)).toBe(false);
  });

  it("meet records the call once, by the account's address, under the reader's uid", async () => {
    const resolveUid = vi.fn(async () => USER);
    const uidByEmail = vi.fn(async () => null);
    const first = fakeSql({ "select a.user_id": () => [{ user_id: NEON_ID }], "insert into meetings": () => [{ user_id: USER }] });
    expect(await createReferralStore(first.sql, { resolveUid, uidByEmail }).meet(" Ann@UMN.edu ")).toEqual({ userId: USER, already: false });
    expect(first.queries[0].values).toEqual(["ann@umn.edu"]);
    expect(resolveUid).toHaveBeenCalledWith(NEON_ID);
    expect(uidByEmail).not.toHaveBeenCalled();
    expect(first.queries[1].text).toContain("insert into meetings (user_id) values (?) on conflict (user_id) do nothing returning user_id");
    expect(first.queries[1].values).toEqual([USER]);
    expect(first.queries.some((q) => /(insert into|update) accounts/.test(q.text))).toBe(false);

    const again = fakeSql({ "select a.user_id": () => [{ user_id: USER }] });
    expect(await createReferralStore(again.sql).meet("ann@umn.edu")).toEqual({ userId: USER, already: true });

    const nobody = fakeSql();
    expect(await createReferralStore(nobody.sql).meet("nobody@umn.edu")).toBeNull();
    expect(nobody.queries).toHaveLength(1);
  });

  it("meet finds a reader with no accounts row by their Firebase user, and makes them no accounts row", async () => {
    const uidByEmail = vi.fn(async () => USER);
    const app = fakeSql({ "insert into meetings": () => [{ user_id: USER }] });
    expect(await createReferralStore(app.sql, { uidByEmail }).meet(" Ann@UMN.edu ")).toEqual({ userId: USER, already: false });
    expect(uidByEmail).toHaveBeenCalledWith("ann@umn.edu");
    expect(app.queries[1].values).toEqual([USER]);
    expect(app.queries.some((q) => /(insert into|update) accounts/.test(q.text))).toBe(false);
  });

  it("the Firebase lookup takes only a verified address", async () => {
    const users = { "ann@umn.edu": { uid: USER, emailVerified: true }, "cy@umn.edu": { uid: "uidCy", emailVerified: false } };
    const auth = {
      getUserByEmail: vi.fn(async (email) => {
        if (!users[email]) throw Object.assign(new Error("no user"), { code: "auth/user-not-found" });
        return users[email];
      }),
    };
    const uidByEmail = createUidByEmail(auth);
    expect(await uidByEmail("ann@umn.edu")).toBe(USER);
    expect(await uidByEmail("cy@umn.edu")).toBeNull();
    expect(await uidByEmail("nobody@umn.edu")).toBeNull();
    await expect(createUidByEmail({ getUserByEmail: async () => Promise.reject(new Error("firebase down")) })("ann@umn.edu")).rejects.toThrow("firebase down");
  });
});

describe("npm run meeting", () => {
  it("records the call and sends meeting_boost_granted under the uid, with no address", async () => {
    const send = vi.fn();
    const log = vi.fn();
    const store = { meet: vi.fn().mockResolvedValue({ userId: USER, already: false }) };
    expect(await recordMeeting("ann@umn.edu", { store, send, log })).toEqual({ granted: true });
    expect(send).toHaveBeenCalledWith({ distinctId: USER, event: "meeting_boost_granted", properties: { multiplier: MAX_MULTIPLIER } });
    expect(JSON.stringify(send.mock.calls)).not.toContain("@");
    expect(log.mock.calls[0][0]).toContain("a•••@umn.edu");
  });

  it("a second run sends nothing, and an unknown address fails", async () => {
    const send = vi.fn();
    const log = vi.fn();
    expect(await recordMeeting("ann@umn.edu", { store: { meet: async () => ({ userId: USER, already: true }) }, send, log })).toEqual({ granted: false });
    await expect(recordMeeting("nobody@umn.edu", { store: { meet: async () => null }, send, log })).rejects.toThrow("no Afterword account for n•••@umn.edu");
    expect(send).not.toHaveBeenCalled();
  });
});

describe("limit messages", () => {
  it("offer the call, then the invite, and neither once nothing can raise the limit", () => {
    const both = accountLimited(10, INVITE, MEET);
    expect(both).toContain(`The user can raise it: a short call with the people who make Afterword, booked at ${MEET}, takes it to 3 times the usual once the call has happened; or each colleague who joins`);
    expect(dayLimit(15, null, MEET)).toMatch(/Try again tomorrow\. The user can raise it: a short call .* once the call has happened\.$/);
    expect(openLimit("https://afterword.fyi/account", 100, null, MEET)).toContain(MEET);
    expect(accountLimited(30)).toBe("Afterword answers 30 paper searches an hour on this account, and this hour's are used. Try again in an hour.");
    for (const text of [both, dayLimit(15, null, MEET), vetLimited(10, MEET)]) expect(text).not.toMatch(/\bfree\b/i);
  });

  it("the vet cap names what a call raises it to", () => {
    expect(VETS_AFTER_CALL).toBe(30);
    expect(vetLimited(10, MEET)).toContain(`The user can raise it to 30 a day: a short call with the people who make Afterword, booked at ${MEET}, does it once the call has happened.`);
    expect(vetLimited(30)).toBe("Afterword vets up to 30 new papers a day on this account, and today's are used. Cards already made can still be fetched. Try again tomorrow.");
  });
});

describe("/meet", () => {
  const handler = (over = {}) => {
    const analytics = vi.fn();
    const store = { sessionUser: vi.fn(async (t) => (t === "s" ? { user_id: USER, email: "ann@umn.edu" } : null)) };
    return { analytics, store, run: accountHandler({ store: () => store, analytics, env: { MEETING_URL: BOOKING }, ...over }) };
  };

  it("goes to the booking page and counts the click under a signed-in reader", async () => {
    const h = handler();
    const res = fakeRes();
    await h.run(get({ meet: "1", from: "account" }, "aw_session=s"), res);
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe(BOOKING);
    expect(h.analytics).toHaveBeenCalledWith({ distinctId: USER, event: "meeting_link_opened", properties: { from: "account", offered: true } });
  });

  it("counts a signed-out click with no reader, and keeps only a known `from`", async () => {
    const h = handler();
    const res = fakeRes();
    await h.run(get({ meet: "1", from: "<script>" }), res);
    expect(res.headers.location).toBe(BOOKING);
    const [event] = h.analytics.mock.calls[0];
    expect(event.event).toBe("meeting_link_opened");
    expect(event.properties).toEqual({ from: null, offered: true, $process_person_profile: false });
    expect(h.store.sessionUser).not.toHaveBeenCalled();
  });

  it("still redirects when the session can't be read, and goes to /account when no call is on offer", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = handler({ store: () => ({ sessionUser: vi.fn().mockRejectedValue(new Error("db down")) }) });
    const res = fakeRes();
    await broken.run(get({ meet: "1", from: "limit" }, "aw_session=s"), res);
    expect(res.headers.location).toBe(BOOKING);
    expect(broken.analytics.mock.calls[0][0].properties).toMatchObject({ from: "limit", offered: true });
    quiet.mockRestore();

    const off = handler({ env: {} });
    const none = fakeRes();
    await off.run(get({ meet: "1" }), none);
    expect(none.headers.location).toBe("/account");
    expect(off.analytics.mock.calls[0][0].properties).toMatchObject({ offered: false });
  });
});

describe("the account page", () => {
  const invite = (over = {}) => ({ code: "AbCd1234", counted: 0, waiting: 0, invited: false, met: false, multiplier: 1, ...over });

  it("offers the call with what it raises, thanks a reader who has had it, and says nothing otherwise", () => {
    const offer = meetingBlock(invite(), "/meet?from=account");
    expect(offer).toContain('<h2 class="title" id="meet">Talk to us</h2>');
    expect(offer).toContain("your assistant’s limits go to 3 times the usual: 30 paper searches an hour, 45 notes a day and 300 open notes, and 30 papers vetted a day.");
    expect(offer).toContain('<a class="button" href="/meet?from=account">Book a call</a>');
    expect(offer).not.toMatch(/\bfree\b/i);

    const thanks = meetingBlock(invite({ met: true, multiplier: 3 }), "/meet?from=account");
    expect(thanks).toContain("Thanks for the call.");
    expect(thanks).not.toContain("Book a call");

    expect(meetingBlock(invite(), null)).toBe("");
    expect(meetingBlock(null, "/meet?from=account")).toBe("");
  });

  it("the signed-in page carries it only when MEETING_URL is set, and account_viewed says whether they met", async () => {
    const page = (meet) => renderAccountPage({ email: "ann@umn.edu", account: null, follows: [], next: { label: "Monday, Nov 9" }, invite: invite(), meet });
    expect(page("/meet?from=account")).toContain("Talk to us");
    expect(page(null)).not.toContain("Talk to us");

    const run = async (env) => {
      const analytics = vi.fn();
      const res = fakeRes();
      await accountHandler({
        store: () => ({ sessionUser: vi.fn().mockResolvedValue({ user_id: USER, email: "ann@umn.edu" }), account: vi.fn().mockResolvedValue({ account: null, follows: [] }) }),
        referrals: () => ({ summary: vi.fn().mockResolvedValue(invite()) }),
        notes: () => ({ notes: vi.fn().mockResolvedValue([]), paused: vi.fn().mockResolvedValue(false) }),
        oauth: () => ({ connections: vi.fn().mockResolvedValue([]) }),
        analytics,
        env,
      })(get({}, "aw_session=s"), res);
      return { res, analytics };
    };
    const on = await run({ MEETING_URL: BOOKING });
    expect(on.res.body).toContain('href="/meet?from=account"');
    expect(on.res.body).not.toContain(BOOKING);
    expect(on.analytics.mock.calls[0][0].properties).toMatchObject({ met: false });
    expect((await run({})).res.body).not.toContain("Talk to us");
  });
});
