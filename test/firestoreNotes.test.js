import { describe, it, expect, vi } from "vitest";
import { Timestamp } from "firebase-admin/firestore";
import { UNVERIFIED, createFirestoreNoteStore, createUidFor, toDoc } from "../src/firestoreNotes.js";
import { NOTES_PER_DAY, OPEN_NOTES, checkNote, defaultNoteStore } from "../src/notes.js";
import { hash } from "../src/accounts.js";
import { readServiceAccount } from "../src/firebase.js";

const USER = "8f4e2c1a-0000-4000-8000-000000000001";
const OTHER = "8f4e2c1a-0000-4000-8000-000000000002";
const UIDS = { [USER]: "uid-ann", [OTHER]: "uid-bo" };

// The slice of Firestore the store uses: collection().doc().get/update/delete,
// add, where(==) chains, orderBy, count().get(), get() and batch().
function fakeFirestore() {
  const docs = new Map(); // id -> data
  let next = 0;
  const snap = (id) => ({ id, exists: docs.has(id), data: () => docs.get(id), ref: ref(id) });
  const ref = (id) => ({
    id,
    get: async () => snap(id),
    update: async (fields) => docs.set(id, { ...docs.get(id), ...fields }),
    delete: async () => docs.delete(id),
  });
  const query = (filters = [], order = null) => {
    const run = () => {
      let ids = [...docs.keys()].filter((id) => filters.every(([f, v]) => docs.get(id)[f] === v));
      if (order) {
        const [field, dir] = order;
        ids = ids.sort((a, b) => (dir === "desc" ? -1 : 1) * (docs.get(a)[field].toMillis() - docs.get(b)[field].toMillis()));
      }
      return ids;
    };
    return {
      where: (field, op, value) => {
        if (op !== "==") throw new Error(`fake supports == only, got ${op}`);
        return query([...filters, [field, value]], order);
      },
      orderBy: (field, dir = "asc") => query(filters, [field, dir]),
      count: () => ({ get: async () => ({ data: () => ({ count: run().length }) }) }),
      get: async () => {
        const list = run().map(snap);
        return { docs: list, size: list.length };
      },
    };
  };
  const firestore = {
    docs,
    collection: vi.fn((name) => {
      if (name !== "notes") throw new Error(`unexpected collection ${name}`);
      return {
        ...query(),
        doc: (id) => ref(id),
        add: async (data) => {
          if (Object.values(data).some((v) => v === undefined || v === null)) throw new Error("Firestore refuses undefined, and the app never writes null");
          const id = `note${++next}`;
          docs.set(id, data);
          return ref(id);
        },
      };
    }),
    batch: () => {
      const ops = [];
      return { delete: (r) => ops.push(r), commit: async () => Promise.all(ops.map((r) => r.delete())) };
    },
  };
  return firestore;
}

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

function setup({ docs = [], today = 0 } = {}) {
  const firestore = fakeFirestore();
  for (const [id, data] of docs) firestore.docs.set(id, data);
  const { sql, queries } = fakeSql({
    "select work_paused": () => [{ work_paused: true }],
    "select count(*)::int as today from mcp_calls": () => [{ today }],
  });
  const uidFor = vi.fn(async (userId) => UIDS[userId]);
  const store = createFirestoreNoteStore({ firestore, auth: null, sql, uidFor });
  return { firestore, store, sql, queries, uidFor };
}

const at = (iso) => Timestamp.fromDate(new Date(iso));
const appNote = (userId, over = {}) => ({ userId, kind: "stuck", summary: "Kappa drops", keywords: ["kappa"], status: "open", source: "app", createdAt: at("2026-10-20T10:00:00Z"), ...over });
const note = (args) => checkNote(args).note;

describe("Firestore notes: record", () => {
  it("writes the app's INote fields for the reader's uid, with source mcp, and leaves empty optionals out", async () => {
    const { firestore, store } = setup();
    const saved = await store.record(USER, "dcr_x", note({ kind: "question", summary: "Which agreement statistic fits?", keywords: [] }));
    expect(saved).toEqual({ id: "note1" });
    const doc = firestore.docs.get("note1");
    expect(Object.keys(doc).sort()).toEqual(["createdAt", "keywords", "kind", "source", "status", "summary", "userId"]);
    expect(doc).toMatchObject({ userId: "uid-ann", kind: "question", summary: "Which agreement statistic fits?", keywords: [], status: "open", source: "mcp" });
    expect(doc.createdAt).toBeInstanceOf(Timestamp);
  });

  it("keeps detail, angle, keywords and project when they are given", async () => {
    const { firestore, store } = setup();
    await store.record(USER, "dcr_x", note({ kind: "stuck", summary: "Kappa drops", detail: "After round two", angle: "intercoder reliability", keywords: ["kappa"], project: "Thesis" }));
    expect(firestore.docs.get("note1")).toMatchObject({ detail: "After round two", angle: "intercoder reliability", keywords: ["kappa"], project: "Thesis" });
    expect(toDoc("u", { kind: "stuck", summary: "s", detail: "", angle: null, keywords: undefined, project: null }, at("2026-10-01T00:00:00Z"))).toEqual({
      userId: "u",
      kind: "stuck",
      summary: "s",
      keywords: [],
      status: "open",
      source: "mcp",
      createdAt: at("2026-10-01T00:00:00Z"),
    });
  });

  it(`refuses at ${OPEN_NOTES} open notes, counting only the reader's open ones`, async () => {
    const full = Array.from({ length: OPEN_NOTES }, (_, i) => [`n${i}`, appNote("uid-ann")]);
    const { store, firestore } = setup({ docs: [...full, ["other", appNote("uid-bo")]] });
    expect(await store.record(USER, "dcr_x", note({ kind: "stuck", summary: "x y z" }))).toEqual({ limited: "open" });
    expect(firestore.docs.size).toBe(OPEN_NOTES + 1);
    firestore.docs.set("n0", { ...firestore.docs.get("n0"), status: "resolved" });
    expect(await store.record(USER, "dcr_x", note({ kind: "stuck", summary: "x y z" }))).toEqual({ id: "note1" });
  });

  it(`refuses at ${NOTES_PER_DAY} saves a day, counted in Neon's mcp_calls under the account's hash`, async () => {
    const caller = hash(`user:${USER}`);
    const full = setup({ today: NOTES_PER_DAY });
    expect(await full.store.record(USER, "dcr_x", note({ kind: "stuck", summary: "x y z" }))).toEqual({ limited: "day" });
    expect(full.firestore.docs.size).toBe(0);
    expect(full.queries[0].values).toEqual([caller]);

    const room = setup({ today: NOTES_PER_DAY - 1 });
    expect(await room.store.record(USER, "dcr_x", note({ kind: "stuck", summary: "x y z" }))).toEqual({ id: "note1" });
    const logged = room.queries.find((q) => q.text.startsWith("insert into mcp_calls"));
    expect(logged.text).toContain("values ('record_work', ?, ?)");
    expect(logged.values).toEqual([caller, caller]);
  });

  it("takes the account's raised limits when given", async () => {
    const day = setup({ today: NOTES_PER_DAY });
    expect(await day.store.record(USER, "dcr_x", note({ kind: "stuck", summary: "x y z" }), { perDay: NOTES_PER_DAY + 1, open: OPEN_NOTES })).toEqual({ id: "note1" });
    const full = Array.from({ length: OPEN_NOTES }, (_, i) => [`n${i}`, appNote("uid-ann")]);
    const open = setup({ docs: full });
    expect(await open.store.record(USER, "dcr_x", note({ kind: "stuck", summary: "x y z" }), { perDay: NOTES_PER_DAY, open: OPEN_NOTES + 1 })).toEqual({ id: "note1" });
  });

  it("keeps the note when the day's log can't be written", async () => {
    const { store, sql, firestore } = setup();
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const original = sql.getMockImplementation();
    sql.mockImplementation(async (strings, ...values) => {
      if (strings.join("?").includes("insert into mcp_calls")) throw new Error("down");
      return original(strings, ...values);
    });
    expect(await store.record(USER, "dcr_x", note({ kind: "stuck", summary: "x y z" }))).toEqual({ id: "note1" });
    expect(firestore.docs.size).toBe(1);
    expect(quiet).toHaveBeenCalledWith("[notes] day count: down");
    quiet.mockRestore();
  });
});

describe("Firestore notes: read, resolve, forget", () => {
  const docs = [
    ["old", appNote("uid-ann", { summary: "Older", createdAt: at("2026-10-01T00:00:00Z") })],
    ["new", appNote("uid-ann", { summary: "Newer", angle: "coding rounds", createdAt: at("2026-10-22T12:00:00Z") })],
    ["done", appNote("uid-ann", { summary: "Solved", status: "resolved", createdAt: at("2026-10-23T00:00:00Z") })],
    ["bos", appNote("uid-bo", { summary: "Bo's note" })],
  ];

  it("openItems lists the reader's open notes newest first, as src/work.js reads items", async () => {
    const { store } = setup({ docs });
    const items = await store.openItems(USER);
    expect(items.map((it) => it.id)).toEqual(["new", "old"]);
    expect(items[0]).toEqual({ id: "new", kind: "stuck", summary: "Newer", detail: null, angle: "coding rounds", keywords: ["kappa"], project: null, status: "open", observedAt: "2026-10-22T12:00:00.000Z" });
  });

  it("item returns only the reader's own note, and nothing for another's or a path", async () => {
    const { store, firestore } = setup({ docs });
    expect((await store.item(USER, "new")).summary).toBe("Newer");
    expect(await store.item(USER, "bos")).toBeNull();
    expect(await store.item(USER, "missing")).toBeNull();
    const before = firestore.collection.mock.calls.length;
    expect(await store.item(USER, "notes/bos")).toBeNull();
    expect(firestore.collection.mock.calls.length).toBe(before);
  });

  it("resolve sets status and resolvedAt on the reader's own note only, and keeps the first resolvedAt", async () => {
    const { store, firestore } = setup({ docs });
    expect(await store.resolve(USER, "new")).toBe(true);
    const first = firestore.docs.get("new").resolvedAt;
    expect(firestore.docs.get("new").status).toBe("resolved");
    expect(first).toBeInstanceOf(Timestamp);
    expect(await store.resolve(USER, "new")).toBe(true);
    expect(firestore.docs.get("new").resolvedAt).toBe(first);
    expect(await store.resolve(USER, "bos")).toBe(false);
    expect(firestore.docs.get("bos").status).toBe("open");
  });

  it("forget deletes one of the reader's notes, or all of them, never another reader's", async () => {
    const { store, firestore } = setup({ docs });
    expect(await store.forget(USER, { id: "bos" })).toBe(0);
    expect(firestore.docs.has("bos")).toBe(true);
    expect(await store.forget(USER, { id: "old" })).toBe(1);
    expect(firestore.docs.has("old")).toBe(false);
    expect(await store.forget(USER, { all: true })).toBe(2);
    expect([...firestore.docs.keys()]).toEqual(["bos"]);
  });

  it("notes lists every note for /account, open first then newest, with no app to name", async () => {
    const { store } = setup({ docs });
    const rows = await store.notes(USER);
    expect(rows.map((r) => r.id)).toEqual(["new", "old", "done"]);
    expect(rows[0]).toEqual({ id: "new", kind: "stuck", summary: "Newer", angle: "coding rounds", status: "open", observed_at: "2026-10-22T12:00:00.000Z", client_id: null, client_kind: null, client_name: null });
  });

  it("pausing stays in Neon's accounts table", async () => {
    const { store, queries, uidFor } = setup();
    expect(await store.paused(USER)).toBe(true);
    await store.setPaused(USER, false);
    expect(queries.map((q) => q.text)).toEqual(["select work_paused from accounts where user_id = ?", "update accounts set work_paused = ? where user_id = ?"]);
    expect(uidFor).not.toHaveBeenCalled();
  });
});

describe("Neon user → Firebase uid", () => {
  const neonEmail = () => fakeSql({ 'select email from neon_auth."user"': (values) => (values[0] === USER ? [{ email: "ann@umn.edu" }] : []) });
  const notFound = () => Object.assign(new Error("no user"), { code: "auth/user-not-found" });

  it("finds the verified Firebase user by the reader's Neon Auth email, afresh on every call", async () => {
    const { sql, queries } = neonEmail();
    const auth = { getUserByEmail: vi.fn().mockResolvedValueOnce({ uid: "demo-researcher", emailVerified: true }).mockResolvedValueOnce({ uid: "relinked", emailVerified: true }), createUser: vi.fn() };
    const uidFor = createUidFor({ auth, sql });
    expect(await uidFor(USER)).toBe("demo-researcher");
    // No cache: a re-linked Firebase user is used on the next call.
    expect(await uidFor(USER)).toBe("relinked");
    expect(auth.getUserByEmail).toHaveBeenCalledTimes(2);
    expect(auth.getUserByEmail).toHaveBeenCalledWith("ann@umn.edu");
    expect(queries).toEqual([
      { text: 'select email from neon_auth."user" where id = ?', values: [USER] },
      { text: 'select email from neon_auth."user" where id = ?', values: [USER] },
    ]);
    expect(auth.createUser).not.toHaveBeenCalled();
  });

  it("refuses a Firebase user whose email isn't verified, and creates none in its place", async () => {
    const { sql } = neonEmail();
    const auth = { getUserByEmail: vi.fn().mockResolvedValue({ uid: "someone-else", emailVerified: false }), createUser: vi.fn() };
    await expect(createUidFor({ auth, sql })(USER)).rejects.toThrow(UNVERIFIED);
    expect(UNVERIFIED).toBe("this email has an unverified Afterword app account");
    expect(auth.createUser).not.toHaveBeenCalled();
    const raced = {
      getUserByEmail: vi.fn().mockRejectedValueOnce(notFound()).mockResolvedValueOnce({ uid: "raced", emailVerified: false }),
      createUser: vi.fn().mockRejectedValue(Object.assign(new Error("exists"), { code: "auth/email-already-exists" })),
    };
    await expect(createUidFor({ auth: raced, sql })(USER)).rejects.toThrow(UNVERIFIED);
  });

  it("creates a verified Firebase user when there is none, and uses its uid", async () => {
    const { sql } = neonEmail();
    const auth = { getUserByEmail: vi.fn().mockRejectedValue(notFound()), createUser: vi.fn().mockResolvedValue({ uid: "new-uid" }) };
    expect(await createUidFor({ auth, sql })(USER)).toBe("new-uid");
    expect(auth.createUser).toHaveBeenCalledWith({ email: "ann@umn.edu", emailVerified: true });
  });

  it("reads the user again when another call created it first, and passes other errors on", async () => {
    const { sql } = neonEmail();
    const raced = {
      getUserByEmail: vi.fn().mockRejectedValueOnce(notFound()).mockResolvedValueOnce({ uid: "raced-uid", emailVerified: true }),
      createUser: vi.fn().mockRejectedValue(Object.assign(new Error("exists"), { code: "auth/email-already-exists" })),
    };
    expect(await createUidFor({ auth: raced, sql })(USER)).toBe("raced-uid");
    const broken = { getUserByEmail: vi.fn().mockRejectedValue(Object.assign(new Error("quota"), { code: "auth/internal-error" })), createUser: vi.fn() };
    await expect(createUidFor({ auth: broken, sql })(USER)).rejects.toThrow("quota");
    expect(broken.createUser).not.toHaveBeenCalled();
    await expect(createUidFor({ auth: broken, sql })(OTHER)).rejects.toThrow("no Neon Auth user for this account");
  });
});

describe("which store", () => {
  it("is always the Firestore store, needs both settings, and loads only on first use", async () => {
    expect(() => defaultNoteStore({})).toThrow("FIREBASE_SERVICE_ACCOUNT is not set");
    expect(() => defaultNoteStore({ FIREBASE_SERVICE_ACCOUNT: "x" })).toThrow("DATABASE_URL is not set");
    const lazy = defaultNoteStore({ FIREBASE_SERVICE_ACCOUNT: "not json", DATABASE_URL: "postgres://u:p@localhost/db" });
    expect(Object.keys(lazy).sort()).toEqual(["forget", "item", "notes", "openItems", "paused", "record", "resolve", "setPaused"]);
    await expect(lazy.openItems(USER)).rejects.toThrow("FIREBASE_SERVICE_ACCOUNT is neither service-account JSON nor base64 of it");
  });

  it("reads the service account as JSON or base64 of it, and never echoes it in an error", () => {
    const account = { project_id: "afterword-hackathon", client_email: "sa@afterword-hackathon.iam.gserviceaccount.com", private_key: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n" };
    expect(readServiceAccount(JSON.stringify(account))).toEqual(account);
    expect(readServiceAccount(Buffer.from(JSON.stringify(account)).toString("base64"))).toEqual(account);
    expect(() => readServiceAccount("")).toThrow("FIREBASE_SERVICE_ACCOUNT is not set");
    expect(() => readServiceAccount(JSON.stringify({ project_id: "p", private_key: "secret-key-material" }))).toThrow(/^FIREBASE_SERVICE_ACCOUNT lacks/);
    try {
      readServiceAccount('{"private_key": "secret-key-material", oops');
    } catch (err) {
      expect(err.message).not.toContain("secret-key-material");
    }
  });
});
