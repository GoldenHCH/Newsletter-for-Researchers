import { hash } from "./accounts.js";
import { CALLS_PER_HOUR } from "./connector.js";
import { COLLECTIONS, DAY_MS, HOUR_MS, later, stamp } from "./firestoreSchema.js";

// The Firestore versions of the append-only logs: the connector's call log
// (createCallLog in src/connector.js) and the three click logs that api/scan.js,
// api/open.js and api/email-open.js insert into. Each document stores exactly
// what its table's row does (db/migrations/001, 003, 006, 007): no IP, no user
// agent, no account.

// mcpCalls/{auto}: tool, callerHash, ipHash, ts, expireAt (+15 days, which
// replaces the 1-in-20 purge). The hourly window slides, as in the SQL.
export const CALL_LOG_DAYS = 15;

export function createFirestoreCallLog({ firestore, now = () => new Date() }) {
  const calls = () => firestore.collection(COLLECTIONS.mcpCalls);
  return {
    // Logs this call and says whether its caller, or its address, is over the
    // hourly cap. Every call to this tool counts, limited ones too, and only
    // this tool's calls count (record_work logs its own under "user:<id>").
    async logCall({ tool, caller, ip, callerLimit = CALLS_PER_HOUR, ipLimit = CALLS_PER_HOUR }) {
      const at = now();
      const since = stamp(later(at, -HOUR_MS));
      const callerHash = hash(caller);
      const ipHash = hash(ip);
      const [byCaller, byIp] = await Promise.all([
        calls().where("tool", "==", tool).where("callerHash", "==", callerHash).where("ts", ">", since).count().get(),
        calls().where("tool", "==", tool).where("ipHash", "==", ipHash).where("ts", ">", since).count().get(),
      ]);
      await calls().add({ tool, callerHash, ipHash, ts: stamp(at), expireAt: stamp(later(at, CALL_LOG_DAYS * DAY_MS)) });
      return { limited: byCaller.data().count >= callerLimit || byIp.data().count >= ipLimit };
    },
  };
}

// scans/{auto}: slug, ts. clicks/{auto}: slug, kind, position, paper, ts.
// emailClicks/{auto}: token, kind, fallback, position, paper, ts. `paper` is
// what the api route passes, already reduced by its paperId(url). The routes
// validate every field before logging, so these only write.
export function createFirestoreClickLog({ firestore, now = () => new Date() }) {
  const add = (name, data) => firestore.collection(COLLECTIONS[name]).add({ ...data, ts: stamp(now()) });
  return {
    scan: (slug) => add("scans", { slug }),
    open: ({ slug, kind, position, paper }) => add("clicks", { slug, kind, position, paper }),
    emailOpen: ({ token, kind, fallback, position, paper }) => add("emailClicks", { token, kind, fallback: Boolean(fallback), position, paper }),
  };
}
