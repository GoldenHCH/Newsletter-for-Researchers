// An in-memory stand-in for the slice of the Firestore Admin SDK the
// Firestore stores use (src/firestore*.js): collection().doc() get / set /
// create / update / delete, add, where (==, !=, <, <=, >, >=, in), orderBy,
// limit, count().get(), get(), batch() and runTransaction().
//
// It keeps Firestore's rules where a store could get them wrong:
// - `== null` matches only a field written as null, never a missing one;
//   `!=` and the range operators skip missing and null fields.
// - create() fails when the document exists, update() when it doesn't (the
//   SDK's ALREADY_EXISTS = 6 and NOT_FOUND = 5).
// - undefined is refused anywhere in a write.
// - In a transaction every read must come before the first write.
// A transaction runs its function once and applies its writes at the end; it
// does not model two transactions racing (that needs the emulator).

const ALREADY_EXISTS = 6;
const NOT_FOUND = 5;

const fail = (code, message) => Object.assign(new Error(message), { code });

const millis = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : v instanceof Date ? v.getTime() : v);

function compare(a, b) {
  const x = millis(a);
  const y = millis(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

function matches(data, [field, op, value]) {
  const has = Object.hasOwn(data, field);
  const v = data[field];
  switch (op) {
    case "==":
      return has && (value === null ? v === null : v !== null && compare(v, value) === 0);
    case "!=":
      return has && v !== null && (value === null || compare(v, value) !== 0);
    case "in":
      return has && value.some((w) => v !== null && compare(v, w) === 0);
    case "<":
      return has && v !== null && compare(v, value) < 0;
    case "<=":
      return has && v !== null && compare(v, value) <= 0;
    case ">":
      return has && v !== null && compare(v, value) > 0;
    case ">=":
      return has && v !== null && compare(v, value) >= 0;
    default:
      throw new Error(`fake does not support the ${op} operator`);
  }
}

function checkDefined(data, path = "") {
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) throw new Error(`Cannot use "undefined" as a Firestore value (found in field "${path}${key}")`);
    if (value && typeof value === "object" && !Array.isArray(value) && typeof value.toMillis !== "function") checkDefined(value, `${path}${key}.`);
  }
}

export function fakeFirestore() {
  const store = new Map(); // collection name -> Map(id -> data)
  let nextId = 0;
  const stats = { reads: 0, writes: 0, transactions: 0 };

  const table = (name) => {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  };

  const snapOf = (ref) => {
    const data = table(ref.collection).get(ref.id);
    return { id: ref.id, ref, exists: data !== undefined, data: () => (data === undefined ? undefined : { ...data }) };
  };

  // The write operations, applied at once (outside a transaction or batch)
  // or at commit.
  const apply = {
    set(ref, data, options = {}) {
      checkDefined(data);
      const rows = table(ref.collection);
      rows.set(ref.id, options.merge ? { ...(rows.get(ref.id) ?? {}), ...data } : { ...data });
      stats.writes++;
    },
    create(ref, data) {
      checkDefined(data);
      const rows = table(ref.collection);
      if (rows.has(ref.id)) throw fail(ALREADY_EXISTS, `Document already exists: ${ref.collection}/${ref.id}`);
      rows.set(ref.id, { ...data });
      stats.writes++;
    },
    update(ref, data) {
      checkDefined(data);
      const rows = table(ref.collection);
      if (!rows.has(ref.id)) throw fail(NOT_FOUND, `No document to update: ${ref.collection}/${ref.id}`);
      rows.set(ref.id, { ...rows.get(ref.id), ...data });
      stats.writes++;
    },
    delete(ref) {
      table(ref.collection).delete(ref.id);
      stats.writes++;
    },
  };

  const docRef = (collection, id) => ({
    id,
    collection,
    path: `${collection}/${id}`,
    async get() {
      stats.reads++;
      return snapOf(this);
    },
    async set(data, options) {
      apply.set(this, data, options);
    },
    async create(data) {
      apply.create(this, data);
    },
    async update(data) {
      apply.update(this, data);
    },
    async delete() {
      apply.delete(this);
    },
  });

  const query = (collection, filters = [], orders = [], cap = null) => {
    const run = () => {
      let ids = [...table(collection).keys()].filter((id) => filters.every((f) => matches(table(collection).get(id), f)));
      for (const [field] of orders) ids = ids.filter((id) => Object.hasOwn(table(collection).get(id), field));
      if (orders.length) {
        ids.sort((a, b) => {
          for (const [field, dir] of orders) {
            const c = compare(table(collection).get(a)[field], table(collection).get(b)[field]);
            if (c) return dir === "desc" ? -c : c;
          }
          return 0;
        });
      }
      return cap === null ? ids : ids.slice(0, cap);
    };
    return {
      isQuery: true,
      where: (field, op, value) => query(collection, [...filters, [field, op, value]], orders, cap),
      orderBy: (field, dir = "asc") => query(collection, filters, [...orders, [field, dir]], cap),
      limit: (n) => query(collection, filters, orders, n),
      count: () => ({
        get: async () => {
          stats.reads++;
          const count = run().length;
          return { data: () => ({ count }) };
        },
      }),
      async get() {
        const docs = run().map((id) => snapOf(docRef(collection, id)));
        stats.reads += Math.max(docs.length, 1);
        return { docs, size: docs.length, empty: docs.length === 0 };
      },
    };
  };

  // A write list shared by batches and transactions.
  const writeList = () => {
    const ops = [];
    const add = (op) => (ref, data, options) => {
      ops.push(() => apply[op](ref, data, options));
    };
    return { ops, set: add("set"), create: add("create"), update: add("update"), delete: add("delete") };
  };

  const firestore = {
    stats,
    // The documents of a collection, for assertions: Map(id -> data).
    rows: (name) => table(name),
    collection: (name) => ({
      ...query(name),
      doc: (id = `auto${++nextId}`) => docRef(name, id),
      async add(data) {
        const ref = docRef(name, `auto${++nextId}`);
        apply.create(ref, data);
        return ref;
      },
    }),
    batch() {
      const list = writeList();
      const batch = {
        set: (ref, data, options) => (list.set(ref, data, options), batch),
        create: (ref, data) => (list.create(ref, data), batch),
        update: (ref, data) => (list.update(ref, data), batch),
        delete: (ref) => (list.delete(ref), batch),
        commit: async () => {
          for (const op of list.ops) op();
        },
      };
      return batch;
    },
    async runTransaction(fn) {
      stats.transactions++;
      const list = writeList();
      const tx = {
        async get(target) {
          if (list.ops.length) throw new Error("Firestore transactions require all reads to be executed before all writes.");
          return target.isQuery ? target.get() : target.get();
        },
        set: (ref, data, options) => (list.set(ref, data, options), tx),
        create: (ref, data) => (list.create(ref, data), tx),
        update: (ref, data) => (list.update(ref, data), tx),
        delete: (ref) => (list.delete(ref), tx),
      };
      const result = await fn(tx);
      for (const op of list.ops) op();
      return result;
    },
  };
  return firestore;
}

// The slice of Firebase Auth the stores use: getUser, getUserByEmail and getUsers.
export function fakeAuth(users = []) {
  const byUid = new Map(users.map((u) => [u.uid, { emailVerified: true, ...u }]));
  return {
    async getUser(uid) {
      if (!byUid.has(uid)) throw Object.assign(new Error("no user"), { code: "auth/user-not-found" });
      return byUid.get(uid);
    },
    async getUserByEmail(email) {
      const user = [...byUid.values()].find((u) => u.email === email);
      if (!user) throw Object.assign(new Error("no user"), { code: "auth/user-not-found" });
      return user;
    },
    async getUsers(identifiers) {
      if (identifiers.length > 100) throw new Error("getUsers takes at most 100 identifiers");
      const users = identifiers.map(({ uid }) => byUid.get(uid)).filter(Boolean);
      return { users, notFound: identifiers.filter(({ uid }) => !byUid.has(uid)) };
    },
  };
}
