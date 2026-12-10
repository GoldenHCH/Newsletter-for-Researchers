import { describe, it, expect } from "vitest";
import { Timestamp } from "firebase-admin/firestore";
import { LIMITS, hash } from "../src/accounts.js";
import { CALLS_PER_HOUR } from "../src/connector.js";
import { createFirestoreAccountStore } from "../src/firestoreAccounts.js";
import { createFirestoreCallLog, createFirestoreClickLog } from "../src/firestoreLogs.js";
import { USE_WRITE_EVERY_MS, createFirestoreOAuthStore, shouldRecordUse } from "../src/firestoreOAuth.js";
import { createFirestoreReferralStore } from "../src/firestoreReferrals.js";
import { COLLECTIONS, DAY_MS, HOUR_MS, keyOf } from "../src/firestoreSchema.js";
import { ACCESS_TTL_S, CODE_TTL_S, REFRESH_TTL_S } from "../src/oauth.js";
import { multiplier } from "../src/referrals.js";
import { fakeAuth, fakeFirestore } from "./support/fakeFirestore.js";

// The Firestore stores (docs/designs/firestore-only.md, step 1) against an
// in-memory Firestore. They are not wired in yet; these pin that each keeps
// its Neon store's behaviour.

const ANN = "uidAnn000000000000000000001";
const BO = "uidBo0000000000000000000002";
const DOI_A = "10.1145/3711670.3764612";
const DOI_B = "10.1145/3711670.3764620";

function clock(iso = "2026-11-21T12:00:00Z") {
  let t = new Date(iso).getTime();
  const now = () => new Date(t);
  now.advance = (ms) => {
    t += ms;
  };
  return now;
}

function setup(users = [{ uid: ANN, email: "ann@uni.edu" }, { uid: BO, email: "bo@uni.edu" }]) {
  const firestore = fakeFirestore();
  const auth = fakeAuth(users);
  const now = clock();
  return { firestore, auth, now };
}

describe("Firestore accounts: code-send log", () => {
  it("limits by IP within an hour and by sent emails within a day", async () => {
    const { firestore, auth, now } = setup();
    const store = createFirestoreAccountStore({ firestore, auth, now });
    for (let i = 0; i < LIMITS.perIp; i++) {
      const { limited } = await store.logCodeRequest({ email: `r${i}@uni.edu`, ip: "1.2.3.4" });
      expect(limited).toBe(false);
    }
    expect((await store.logCodeRequest({ email: "x@uni.edu", ip: "1.2.3.4" })).limited).toBe(true);
    now.advance(HOUR_MS + 1);
    expect((await store.logCodeRequest({ email: "x@uni.edu", ip: "1.2.3.4" })).limited).toBe(false);

    for (let i = 0; i < LIMITS.perAddress; i++) {
      const { id } = await store.logCodeRequest({ email: "same@uni.edu", ip: `9.9.9.${i}` });
      await store.markSent(id);
    }
    expect((await store.logCodeRequest({ email: "same@uni.edu", ip: "8.8.8.8" })).limited).toBe(true);
    now.advance(DAY_MS + 1);
    expect((await store.logCodeRequest({ email: "same@uni.edu", ip: "8.8.8.8" })).limited).toBe(false);
  });

  it("stores only hashes, with a day's TTL", async () => {
    const { firestore, auth, now } = setup();
    const store = createFirestoreAccountStore({ firestore, auth, now });
    const { id } = await store.logCodeRequest({ email: "ann@uni.edu", ip: "1.2.3.4" });
    const row = firestore.rows(COLLECTIONS.sendLog).get(id);
    expect(row).toMatchObject({ emailHash: hash("ann@uni.edu"), ipHash: hash("1.2.3.4"), sent: false });
    expect(row.expireAt.toMillis() - row.ts.toMillis()).toBe(DAY_MS);
    expect(JSON.stringify(row)).not.toContain("ann@uni.edu");
  });

  it("ignores an id that isn't one of ours", async () => {
    const { firestore, auth, now } = setup();
    const store = createFirestoreAccountStore({ firestore, auth, now });
    await expect(store.markSent("../accounts/x")).resolves.toBeUndefined();
    await expect(store.markSent("nope")).resolves.toBeUndefined();
  });
});

describe("Firestore accounts: follows and the send", () => {
  it("creates the account once and says so", async () => {
    const { firestore, auth, now } = setup();
    const store = createFirestoreAccountStore({ firestore, auth, now });
    expect(await store.follow(ANN, [DOI_A], false)).toEqual({ created: true });
    expect(await store.follow(ANN, [DOI_B], false)).toEqual({ created: false });
    expect(await store.follow(ANN, [], false)).toEqual({ created: false });
    const account = firestore.rows(COLLECTIONS.accounts).get(ANN);
    expect(account.unsubscribeToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(account.unsubscribedAt).toBeNull();
  });

  it("keeps 'I'm an author' once given and the first follow time", async () => {
    const { firestore, auth, now } = setup();
    const store = createFirestoreAccountStore({ firestore, auth, now });
    await store.follow(ANN, [DOI_A], true);
    const first = now();
    now.advance(HOUR_MS);
    await store.follow(ANN, [DOI_A], false);
    const { follows } = await store.account(ANN);
    expect(follows).toEqual([{ doi: DOI_A, is_author: true, created_at: first }]);
  });

  it("turns emails back on when a reader follows again", async () => {
    const { firestore, auth, now } = setup();
    const store = createFirestoreAccountStore({ firestore, auth, now });
    await store.follow(ANN, [DOI_A], false);
    const { unsubscribeToken } = firestore.rows(COLLECTIONS.accounts).get(ANN);
    expect(await store.unsubscribe(unsubscribeToken)).toBe(true);
    expect((await store.account(ANN)).account.unsubscribed_at).toBeInstanceOf(Date);
    await store.follow(ANN, [DOI_B], false);
    expect((await store.account(ANN)).account.unsubscribed_at).toBeNull();
  });

  it("keeps the first unsubscribe time and knows its tokens", async () => {
    const { firestore, auth, now } = setup();
    const store = createFirestoreAccountStore({ firestore, auth, now });
    await store.follow(ANN, [DOI_A], false);
    const { unsubscribeToken } = firestore.rows(COLLECTIONS.accounts).get(ANN);
    await store.unsubscribe(unsubscribeToken);
    const first = (await store.account(ANN)).account.unsubscribed_at;
    now.advance(DAY_MS);
    await store.unsubscribe(unsubscribeToken);
    expect((await store.account(ANN)).account.unsubscribed_at).toEqual(first);
    expect(await store.tokenExists(unsubscribeToken)).toBe(true);
    expect(await store.tokenExists("x".repeat(32))).toBe(false);
    expect(await store.unsubscribe("x".repeat(32))).toBe(false);
  });

  it("saves the working-on answer only for an existing account", async () => {
    const { firestore, auth, now } = setup();
    const store = createFirestoreAccountStore({ firestore, auth, now });
    await store.saveWorkingOn(ANN, "kappa");
    expect(firestore.rows(COLLECTIONS.accounts).has(ANN)).toBe(false);
    await store.follow(ANN, [], false);
    await store.saveWorkingOn(ANN, "kappa");
    expect(firestore.rows(COLLECTIONS.accounts).get(ANN)).toMatchObject({ workingOn: "kappa" });
    expect((await store.account(ANN)).account.working_on).toBe("kappa");
  });

  it("sends to verified, subscribed readers who follow something, first follower first", async () => {
    const { firestore, now } = setup();
    const CY = "uidCy0000000000000000000003";
    const DEE = "uidDee000000000000000000004";
    const auth = fakeAuth([
      { uid: ANN, email: "ann@uni.edu" },
      { uid: BO, email: "bo@uni.edu" },
      { uid: CY, email: "cy@uni.edu", emailVerified: false },
      { uid: DEE, email: "dee@uni.edu" },
    ]);
    const store = createFirestoreAccountStore({ firestore, auth, now });
    await store.follow(BO, [DOI_A], false);
    now.advance(HOUR_MS);
    await store.follow(ANN, [DOI_A], true);
    now.advance(HOUR_MS);
    await store.follow(ANN, [DOI_B], false);
    await store.follow(CY, [DOI_A], false);
    await store.follow(DEE, [], false);
    const readers = await store.sendReaders();
    expect(readers.map((r) => r.email)).toEqual(["bo@uni.edu", "ann@uni.edu"]);
    const ann = readers[1];
    expect(ann).toMatchObject({ id: ANN, working_on: null, working_on_saved_at: null, working_on_cleared_at: null });
    expect(ann.unsubscribe_token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(ann.follows.map((f) => f.doi)).toEqual([DOI_B, DOI_A]);
    expect(ann.follows[1]).toEqual({ doi: DOI_A, is_author: true, created_at: "2026-11-21T13:00:00.000Z" });
  });

  it("leaves out an unsubscribed reader and one with no Auth user", async () => {
    const { firestore, now } = setup();
    const auth = fakeAuth([{ uid: ANN, email: "ann@uni.edu" }]);
    const store = createFirestoreAccountStore({ firestore, auth, now });
    await store.follow(ANN, [DOI_A], false);
    await store.follow(BO, [DOI_A], false);
    expect((await store.sendReaders()).map((r) => r.id)).toEqual([ANN]);
    await store.unsubscribe(firestore.rows(COLLECTIONS.accounts).get(ANN).unsubscribeToken);
    expect(await store.sendReaders()).toEqual([]);
  });
});

describe("Firestore accounts: page requests", () => {
  it("allows one request, upgraded once from email-only to a paper", async () => {
    const { firestore, auth, now } = setup();
    const store = createFirestoreAccountStore({ firestore, auth, now });
    expect(await store.createPageRequest(ANN, { pageId: "p".repeat(32) })).toEqual({ id: ANN, status: "queued" });
    expect(await store.createPageRequest(ANN, { doi: DOI_A, authorId: "A123456" })).toEqual({ id: ANN, status: "queued" });
    expect(await store.createPageRequest(ANN, { doi: DOI_B, authorId: "A999999" })).toBeNull();
    expect(await store.pageRequest(ANN)).toEqual({ id: ANN, doi: DOI_A, status: "queued", page_id: "p".repeat(32) });
    expect(await store.pageRequest(BO)).toBeNull();
  });

  it("finds a request with the reader's address and sets its status", async () => {
    const { firestore, auth, now } = setup();
    const store = createFirestoreAccountStore({ firestore, auth, now });
    await store.createPageRequest(ANN, { doi: DOI_A, authorId: "A123456", pageId: "q".repeat(32) });
    expect(await store.requestById(ANN)).toMatchObject({ id: ANN, doi: DOI_A, openalex_author_id: "A123456", status: "queued", page_id: "q".repeat(32), email: "ann@uni.edu" });
    expect(await store.setRequestStatus(ANN, "ready")).toBe(true);
    expect((await store.pageRequest(ANN)).status).toBe("ready");
    expect(await store.setRequestStatus(BO, "ready")).toBe(false);
    expect(await store.requestById("../x")).toBeNull();
  });
});

describe("Firestore referrals", () => {
  async function withAccounts() {
    const ctx = setup([
      { uid: ANN, email: "ann@gmail.com" },
      { uid: BO, email: "bo@gmail.com" },
    ]);
    const accounts = createFirestoreAccountStore(ctx);
    await accounts.follow(ANN, [], false);
    await accounts.follow(BO, [], false);
    return { ...ctx, store: createFirestoreReferralStore(ctx) };
  }

  it("makes a code once, and none without an account", async () => {
    const { store } = await withAccounts();
    const code = await store.code(ANN);
    expect(code).toMatch(/^[A-Za-z0-9_-]{8}$/);
    expect(await store.code(ANN)).toBe(code);
    expect(await store.code("uidNobody0000000000000000009")).toBeNull();
  });

  it("records a referral once per inbox, never to oneself", async () => {
    const { store } = await withAccounts();
    const code = await store.code(ANN);
    expect(await store.attribute(ANN, code, "ann@gmail.com")).toBe(false);
    expect(await store.attribute(BO, code, "a.n.n+x@gmail.com")).toBe(false);
    expect(await store.attribute(BO, "nope", "bo@gmail.com")).toBe(false);
    expect(await store.attribute(BO, code, "bo@gmail.com")).toBe(true);
    expect(await store.attribute(BO, code, "bo@gmail.com")).toBe(false);
    expect(await store.attribute("uidOther00000000000000000005", code, "b.o+2@gmail.com")).toBe(false);
  });

  it("counts a referral on first use and raises both multipliers", async () => {
    const { store } = await withAccounts();
    const code = await store.code(ANN);
    await store.attribute(BO, code, "bo@gmail.com");
    expect(await store.summary(ANN)).toMatchObject({ code, counted: 0, waiting: 1, invited: false, multiplier: 1 });
    expect(await store.use(BO)).toBe(multiplier({ counted: 0, invited: true }));
    expect(await store.use(BO)).toBe(multiplier({ counted: 0, invited: true }));
    expect(await store.use(ANN)).toBe(multiplier({ counted: 1, invited: false }));
    expect(await store.summary(ANN)).toMatchObject({ counted: 1, waiting: 0, invited: false });
  });
});

describe("Firestore referrals: a call with us", () => {
  it("records the call once by address, and puts the reader at the most", async () => {
    const ctx = setup([{ uid: ANN, email: "ann@gmail.com" }]);
    await createFirestoreAccountStore(ctx).follow(ANN, [], false);
    const store = createFirestoreReferralStore(ctx);
    expect(await store.met(ANN)).toBe(false);
    expect(await store.use(ANN)).toBe(1);
    expect(await store.meet("nobody@gmail.com")).toBeNull();
    expect(await store.meet(" Ann@Gmail.com ")).toEqual({ userId: ANN, already: false });
    expect(await store.meet("ann@gmail.com")).toEqual({ userId: ANN, already: true });
    expect(await store.met(ANN)).toBe(true);
    expect(await store.use(ANN)).toBe(multiplier({ met: true }));
    expect(await store.summary(ANN)).toMatchObject({ met: true, multiplier: 3 });
  });

  it("records it for a reader with no account document, and not for an unverified address", async () => {
    const ctx = setup([
      { uid: ANN, email: "ann@gmail.com" },
      { uid: BO, email: "bo@gmail.com", emailVerified: false },
    ]);
    const store = createFirestoreReferralStore(ctx);
    expect(await store.meet("ann@gmail.com")).toEqual({ userId: ANN, already: false });
    expect(await store.met(ANN)).toBe(true);
    expect(await store.use(ANN)).toBe(3);
    expect(ctx.firestore.rows(COLLECTIONS.accounts).has(ANN)).toBe(false);
    expect(await store.meet("bo@gmail.com")).toBeNull();
    expect(await store.met(BO)).toBe(false);
  });
});

describe("Firestore call log", () => {
  it("caps a caller and an address per tool per hour, on a sliding window", async () => {
    const { firestore, now } = setup();
    const log = createFirestoreCallLog({ firestore, now });
    for (let i = 0; i < CALLS_PER_HOUR; i++) expect(await log.logCall({ tool: "find_papers", caller: "c1", ip: `1.1.1.${i}` }), `call ${i}`).toEqual({ limited: false });
    expect((await log.logCall({ tool: "find_papers", caller: "c1", ip: "2.2.2.2" })).limited).toBe(true);
    expect((await log.logCall({ tool: "record_work", caller: "c1", ip: "2.2.2.2" })).limited).toBe(false);
    now.advance(HOUR_MS);
    expect((await log.logCall({ tool: "find_papers", caller: "c1", ip: "3.3.3.3" })).limited).toBe(false);
  });

  it("counts limited calls too, and keeps only hashes for 15 days", async () => {
    const { firestore, now } = setup();
    const log = createFirestoreCallLog({ firestore, now });
    for (let i = 0; i < CALLS_PER_HOUR + 2; i++) await log.logCall({ tool: "find_papers", caller: "c1", ip: "1.1.1.1", ipLimit: 100 });
    const rows = [...firestore.rows(COLLECTIONS.mcpCalls).values()];
    expect(rows).toHaveLength(CALLS_PER_HOUR + 2);
    expect(rows[0]).toMatchObject({ tool: "find_papers", callerHash: hash("c1"), ipHash: hash("1.1.1.1") });
    expect(rows[0].expireAt.toMillis() - rows[0].ts.toMillis()).toBe(15 * DAY_MS);
  });
});

describe("Firestore click logs", () => {
  it("writes each kind of click with its time", async () => {
    const { firestore, now } = setup();
    const log = createFirestoreClickLog({ firestore, now });
    await log.scan("ann-smith");
    await log.open({ slug: "ann-smith", kind: "pick", position: 2, paper: "10.1145/x" });
    await log.emailOpen({ token: "t".repeat(16), kind: "now", fallback: undefined, position: 1, paper: "10.1145/y" });
    expect([...firestore.rows(COLLECTIONS.scans).values()][0]).toEqual({ slug: "ann-smith", ts: Timestamp.fromDate(now()) });
    expect([...firestore.rows(COLLECTIONS.clicks).values()][0]).toMatchObject({ kind: "pick", position: 2, paper: "10.1145/x" });
    expect([...firestore.rows(COLLECTIONS.emailClicks).values()][0]).toMatchObject({ kind: "now", fallback: false });
  });
});

describe("Firestore OAuth store", () => {
  const CLIENT = "https://claude.ai/oauth/claude-code-client-metadata";
  const DCR = "dcr_abcdefghijklmnopqrstuvwx";
  const RESOURCE = "https://afterword.fyi/mcp";
  const grant = { familyId: "fam1", clientId: CLIENT, userId: ANN, scope: "work", resource: RESOURCE, accessHash: "a1", refreshHash: "r1" };

  async function consented(over = {}) {
    const { firestore, now } = setup();
    const store = createFirestoreOAuthStore({ firestore, now });
    await store.saveCimdClient({ client_id: CLIENT, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"] });
    await store.createCode({ codeHash: "c1", clientId: CLIENT, userId: ANN, familyId: "fam1", redirectUri: "https://claude.ai/api/mcp/auth_callback", codeChallenge: "x".repeat(43), scope: "work", resource: RESOURCE, ...over });
    return { firestore, now, store };
  }

  it("keeps a client under a hash of its id, metadata as JSON text", async () => {
    const { firestore, store } = await consented();
    expect(await store.client(CLIENT)).toMatchObject({ client_id: CLIENT, kind: "cimd", client_name: "Claude" });
    expect(await store.client("https://unknown.example/x")).toBeNull();
    const row = firestore.rows(COLLECTIONS.oauthClients).get(keyOf(CLIENT));
    expect(JSON.parse(row.metadata).client_name).toBe("Claude");
  });

  it("spends a code once; the second use revokes the family", async () => {
    const { firestore, store } = await consented();
    const first = await store.spendCode("c1");
    expect(first.code).toMatchObject({ client_id: CLIENT, user_id: ANN, family_id: "fam1", live: true });
    expect(await store.issueTokens(grant)).toEqual({ issued: true });
    expect(await store.spendCode("c1")).toEqual({ reused: true });
    expect(firestore.rows(COLLECTIONS.oauthFamilies).get("fam1").revokedAt).not.toBeNull();
    expect(firestore.rows(COLLECTIONS.oauthTokens).get("a1").revokedAt).not.toBeNull();
    expect(await store.spendCode("never")).toEqual({});
  });

  it("marks a code past its 60 seconds as not live", async () => {
    const { now, store } = await consented();
    now.advance(CODE_TTL_S * 1000 + 1);
    expect((await store.spendCode("c1")).code.live).toBe(false);
  });

  it("issues nothing to a revoked family", async () => {
    const { store } = await consented();
    await store.revokeFamily("fam1");
    expect(await store.issueTokens(grant)).toEqual({ issued: false });
    expect(await store.issueTokens({ ...grant, familyId: "missing" })).toEqual({ issued: false });
  });

  it("gives tokens their lifetimes and the family a TTL past the refresh token", async () => {
    const { firestore, now, store } = await consented();
    await store.issueTokens(grant);
    const t0 = now().getTime();
    const tokens = firestore.rows(COLLECTIONS.oauthTokens);
    expect(tokens.get("a1").expiresAt.toMillis() - t0).toBe(ACCESS_TTL_S * 1000);
    expect(tokens.get("r1").expiresAt.toMillis() - t0).toBe(REFRESH_TTL_S * 1000);
    expect(tokens.get("r1").expireAt.toMillis() - t0).toBe(REFRESH_TTL_S * 1000 + 7 * DAY_MS);
    expect(firestore.rows(COLLECTIONS.oauthFamilies).get("fam1").expireAt.toMillis()).toBe(tokens.get("r1").expireAt.toMillis());
  });

  it("checks an access token: live, right kind, not revoked", async () => {
    const { now, store } = await consented();
    await store.issueTokens(grant);
    expect(await store.accessToken("a1")).toEqual({ user_id: ANN, client_id: CLIENT, scope: "work", resource: RESOURCE });
    expect(await store.accessToken("r1")).toBeNull();
    expect(await store.accessToken("none")).toBeNull();
    now.advance(ACCESS_TTL_S * 1000);
    expect(await store.accessToken("a1")).toBeNull();
  });

  it("records an access token's first use, then at most every 5 minutes", async () => {
    const { firestore, now, store } = await consented();
    await store.issueTokens(grant);
    const lastUsed = () => firestore.rows(COLLECTIONS.oauthTokens).get("a1").lastUsedAt.toMillis();
    await store.accessToken("a1");
    const first = now().getTime();
    expect(lastUsed()).toBe(first);
    now.advance(USE_WRITE_EVERY_MS - 1);
    await store.accessToken("a1");
    expect(lastUsed()).toBe(first);
    now.advance(1);
    await store.accessToken("a1");
    expect(lastUsed()).toBe(now().getTime());
  });

  it("writes a use when the stored time is ahead of this call", () => {
    const at = new Date("2026-11-21T12:00:00Z");
    expect(shouldRecordUse(null, at)).toBe(true);
    expect(shouldRecordUse(new Date(at.getTime() - 1000), at)).toBe(false);
    expect(shouldRecordUse(new Date(at.getTime() + 1000), at)).toBe(true);
  });

  it("rotates a refresh token once; reuse revokes the family", async () => {
    const { firestore, now, store } = await consented();
    await store.issueTokens(grant);
    expect(await store.rotateRefresh("r1")).toEqual({ token: { family_id: "fam1", client_id: CLIENT, user_id: ANN, scope: "work", resource: RESOURCE } });
    expect(await store.issueTokens({ ...grant, accessHash: "a2", refreshHash: "r2" })).toEqual({ issued: true });
    expect(await store.rotateRefresh("r1")).toEqual({ reused: true });
    expect(firestore.rows(COLLECTIONS.oauthTokens).get("r2").revokedAt).not.toBeNull();
    expect(await store.rotateRefresh("a2")).toEqual({});
    now.advance(REFRESH_TTL_S * 1000);
    expect(await store.rotateRefresh("unknown")).toEqual({});
  });

  it("refuses an expired refresh token without revoking anything", async () => {
    const { firestore, now, store } = await consented();
    await store.issueTokens(grant);
    now.advance(REFRESH_TTL_S * 1000);
    expect(await store.rotateRefresh("r1")).toEqual({});
    expect(firestore.rows(COLLECTIONS.oauthFamilies).get("fam1").revokedAt).toBeNull();
  });

  it("lists connected apps by first connection, and disconnects them", async () => {
    const { now, store } = await consented();
    await store.issueTokens(grant);
    const connectedAt = now();
    now.advance(HOUR_MS);
    await store.rotateRefresh("r1");
    await store.issueTokens({ ...grant, accessHash: "a2", refreshHash: "r2" });
    await store.accessToken("a2");
    const [app] = await store.connections(ANN);
    expect(app).toMatchObject({ client_id: CLIENT, kind: "cimd", client_name: "Claude", connected_at: connectedAt, last_used_at: now() });
    expect(await store.connections(BO)).toEqual([]);

    await store.createCode({ codeHash: "c2", clientId: CLIENT, userId: ANN, familyId: "fam2", redirectUri: "https://claude.ai/api/mcp/auth_callback", codeChallenge: "x".repeat(43), scope: "work", resource: RESOURCE });
    // a1 (expired, never revoked), a2 and r2: like the SQL, every token not
    // yet revoked counts, live or not.
    expect(await store.disconnect(ANN, CLIENT)).toBe(3);
    expect(await store.connections(ANN)).toEqual([]);
    expect(await store.spendCode("c2")).toEqual({ reused: true });
    expect(await store.issueTokens({ ...grant, familyId: "fam2", accessHash: "a3", refreshHash: "r3" })).toEqual({ issued: false });
  });

  it("caps DCR registrations per IP per hour and forgets the IP after it", async () => {
    const { firestore, now } = setup();
    const store = createFirestoreOAuthStore({ firestore, now });
    const reg = (id) => store.registerClient({ client_id: id, client_name: null, redirect_uris: ["http://127.0.0.1:3000/cb"], metadata: { x: [[1]] }, ip: "5.5.5.5", limit: 2 });
    expect(await reg(`${DCR}1`)).toEqual({ limited: false });
    expect(await reg(`${DCR}2`)).toEqual({ limited: false });
    expect(await reg(`${DCR}3`)).toEqual({ limited: true });
    now.advance(HOUR_MS + 1);
    expect(await reg(`${DCR}4`)).toEqual({ limited: false });
    expect(firestore.rows(COLLECTIONS.oauthClients).get(keyOf(`${DCR}1`)).ipHash).toBeNull();
    expect(firestore.rows(COLLECTIONS.oauthClients).get(keyOf(`${DCR}4`)).ipHash).toBe(hash("5.5.5.5"));
  });

  it("deletes a DCR client unused for 30 days, but not one holding a live token", async () => {
    const { firestore, now } = setup();
    const store = createFirestoreOAuthStore({ firestore, now });
    const reg = (id, ip) => store.registerClient({ client_id: id, client_name: null, redirect_uris: ["http://127.0.0.1:3000/cb"], metadata: {}, ip, limit: 5 });
    await reg(`${DCR}old`, "1.1.1.1");
    await reg(`${DCR}kept`, "1.1.1.1");
    await store.createCode({ codeHash: "k", clientId: `${DCR}kept`, userId: ANN, familyId: "famK", redirectUri: "http://127.0.0.1:3000/cb", codeChallenge: "x".repeat(43), scope: "work", resource: RESOURCE });
    now.advance(5 * DAY_MS);
    await store.issueTokens({ ...grant, familyId: "famK", clientId: `${DCR}kept`, accessHash: "ka", refreshHash: "kr" });
    now.advance(26 * DAY_MS);
    await reg(`${DCR}new`, "2.2.2.2");
    expect(await store.client(`${DCR}old`)).toBeNull();
    expect(await store.client(`${DCR}kept`)).not.toBeNull();
  });

  it("leaves a DCR client alone when a CIMD document claims its id", async () => {
    const { firestore, now } = setup();
    const store = createFirestoreOAuthStore({ firestore, now });
    await store.registerClient({ client_id: DCR, client_name: "Mine", redirect_uris: ["http://127.0.0.1:3000/cb"], metadata: {}, ip: "1.1.1.1", limit: 5 });
    await store.saveCimdClient({ client_id: DCR, client_name: "Other", redirect_uris: ["https://evil.example/cb"] });
    expect(await store.client(DCR)).toMatchObject({ kind: "dcr", client_name: "Mine" });
  });
});
