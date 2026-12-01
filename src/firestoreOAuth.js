import { hash } from "./accounts.js";
import { COLLECTIONS, DAY_MS, HOUR_MS, keyOf, later, stamp, toDate } from "./firestoreSchema.js";
import { ACCESS_TTL_S, CODE_TTL_S, REFRESH_TTL_S } from "./oauth.js";

// The Firestore version of createOAuthStore (src/oauth.js). Same methods and
// return shapes (snake_case rows, Dates for times), keyed by Firebase uid.
//
// Documents (codes and tokens stored only as SHA-256 hashes, as in 008):
//   oauthClients/{sha256(clientId)}  clientId, kind, clientName, redirectUris,
//                                    metadata (JSON text), ipHash, fetchedAt, createdAt
//   oauthFamilies/{familyId}  clientId, userId, revokedAt, issuedAt, createdAt, expireAt
//   oauthCodes/{codeHash}     clientId, userId, familyId, redirectUri,
//                             codeChallenge, scope, resource, expiresAt, usedAt,
//                             createdAt, expireAt
//   oauthTokens/{tokenHash}   kind, familyId, clientId, userId, scope, resource,
//                             expiresAt, revokedAt, lastUsedAt, createdAt, expireAt
//
// The SQL gets its safety from single statements that check and write at
// once (`update … where used_at is null returning …`). Here each of those is
// a transaction: Firestore locks what a transaction reads, so of two requests
// spending one code, the second sees used_at set and is told it was reused.
//
// metadata is kept as JSON text: a client's metadata document is arbitrary
// JSON, which can hold what Firestore can't (arrays of arrays, for one).
//
// Clean-up is by TTL instead of purgeExpired: codes and tokens 7 days past
// expiry, and a family 7 days past the last expiry of anything it issued.

const GRACE_MS = 7 * DAY_MS;
const DCR_UNUSED_DAYS = 30;

export function createFirestoreOAuthStore({ firestore, now = () => new Date() }) {
  const col = (name) => firestore.collection(COLLECTIONS[name]);
  const clientRef = (clientId) => col("oauthClients").doc(keyOf(clientId));
  const live = (data, at) => data.revokedAt === null && data.expiresAt.toMillis() > at.getTime();

  // Revokes a family, for a spent code or refresh token used again. The
  // family is marked first, so an issueTokens that runs after it sees the
  // mark and writes nothing; the tokens are read after, so they include any
  // pair an issueTokens committed just before.
  const revokeFamily = async (familyId) => {
    const at = stamp(now());
    const ref = col("oauthFamilies").doc(familyId);
    await firestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists && snap.data().revokedAt === null) tx.update(ref, { revokedAt: at });
    });
    const { docs } = await col("oauthTokens").where("familyId", "==", familyId).where("revokedAt", "==", null).get();
    await commitAll(docs.map((d) => [d.ref, { revokedAt: at }]));
    return docs.length;
  };

  // Updates in batches of at most 400 (a batch holds 500 writes).
  const commitAll = async (updates) => {
    for (let i = 0; i < updates.length; i += 400) {
      const batch = firestore.batch();
      for (const [ref, data] of updates.slice(i, i + 400)) batch.update(ref, data);
      await batch.commit();
    }
  };

  return {
    revokeFamily,

    async client(clientId) {
      const snap = await clientRef(clientId).get();
      if (!snap.exists) return null;
      const c = snap.data();
      return { client_id: c.clientId, kind: c.kind, client_name: c.clientName, redirect_uris: c.redirectUris, fetched_at: toDate(c.fetchedAt) };
    },

    // Caches a fetched Client ID Metadata Document. A DCR client can't be
    // overwritten this way, as in the SQL's `where kind = 'cimd'`.
    async saveCimdClient(doc) {
      const { client_id, client_name, redirect_uris } = doc;
      const ref = clientRef(client_id);
      const at = stamp(now());
      await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists && snap.data().kind !== "cimd") return;
        tx.set(ref, {
          clientId: client_id,
          kind: "cimd",
          clientName: client_name,
          redirectUris: redirect_uris,
          metadata: JSON.stringify(doc),
          ipHash: null,
          fetchedAt: at,
          createdAt: snap.exists ? snap.data().createdAt : at,
        });
      });
    },

    // Registers a DCR client unless this IP has registered `limit` in the
    // last hour. Registrations nobody finished, 30 days on, are deleted, and
    // an IP hash goes once it is an hour old and can no longer count.
    async registerClient({ client_id, client_name, redirect_uris, metadata, ip, limit }) {
      const at = now();
      const hourAgo = stamp(later(at, -HOUR_MS));
      const ipHash = hash(ip);

      const stale = await col("oauthClients").where("kind", "==", "dcr").where("createdAt", "<", stamp(later(at, -DCR_UNUSED_DAYS * DAY_MS))).get();
      for (const d of stale.docs) {
        const held = await col("oauthTokens").where("clientId", "==", d.data().clientId).where("expiresAt", ">", stamp(at)).count().get();
        if (held.data().count === 0) await d.ref.delete();
      }
      // Only DCR clients carry an IP hash, and only for an hour, so this
      // reads a handful of documents.
      const hashed = await col("oauthClients").where("ipHash", "!=", null).get();
      await commitAll(hashed.docs.filter((d) => d.data().createdAt.toMillis() < hourAgo.toMillis()).map((d) => [d.ref, { ipHash: null }]));

      const recent = await col("oauthClients").where("ipHash", "==", ipHash).where("createdAt", ">", hourAgo).count().get();
      if (recent.data().count >= limit) return { limited: true };
      await clientRef(client_id).create({
        clientId: client_id,
        kind: "dcr",
        clientName: client_name ?? null,
        redirectUris: redirect_uris,
        metadata: JSON.stringify(metadata ?? {}),
        ipHash,
        fetchedAt: null,
        createdAt: stamp(at),
      });
      return { limited: false };
    },

    // A consent: a new family, and the code that starts it.
    async createCode({ codeHash, clientId, userId, familyId, redirectUri, codeChallenge, scope, resource }) {
      const at = now();
      const expiresAt = later(at, CODE_TTL_S * 1000);
      const batch = firestore.batch();
      batch.create(col("oauthFamilies").doc(familyId), {
        clientId,
        userId,
        revokedAt: null,
        issuedAt: null,
        createdAt: stamp(at),
        expireAt: stamp(later(expiresAt, GRACE_MS)),
      });
      batch.create(col("oauthCodes").doc(codeHash), {
        clientId,
        userId,
        familyId,
        redirectUri,
        codeChallenge,
        scope,
        resource,
        expiresAt: stamp(expiresAt),
        usedAt: null,
        createdAt: stamp(at),
        expireAt: stamp(later(expiresAt, GRACE_MS)),
      });
      await batch.commit();
    },

    // Spends a code, so two requests can't both use it. { code } when it was
    // unspent (live says whether it was still in its 60 seconds),
    // { reused: true } when it was already spent (its family is revoked),
    // {} when it never existed.
    async spendCode(codeHash) {
      const at = now();
      const ref = col("oauthCodes").doc(codeHash);
      const result = await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists) return {};
        const c = snap.data();
        if (c.usedAt !== null) return { spentFamily: c.familyId };
        tx.update(ref, { usedAt: stamp(at) });
        return {
          code: {
            client_id: c.clientId,
            user_id: c.userId,
            family_id: c.familyId,
            redirect_uri: c.redirectUri,
            code_challenge: c.codeChallenge,
            scope: c.scope,
            resource: c.resource,
            live: c.expiresAt.toMillis() > at.getTime(),
          },
        };
      });
      if (!result.spentFamily) return result;
      await revokeFamily(result.spentFamily);
      return { reused: true };
    },

    // A new access and refresh pair, only while the family isn't revoked:
    // { issued: false } when it is. The transaction reads the family, so a
    // revocation committing at the same moment makes it retry and see the mark.
    async issueTokens({ familyId, clientId, userId, scope, resource, accessHash, refreshHash }) {
      const at = now();
      const familyRef = col("oauthFamilies").doc(familyId);
      return firestore.runTransaction(async (tx) => {
        const family = await tx.get(familyRef);
        if (!family.exists || family.data().revokedAt !== null) return { issued: false };
        const pair = [
          [accessHash, "access", later(at, ACCESS_TTL_S * 1000)],
          [refreshHash, "refresh", later(at, REFRESH_TTL_S * 1000)],
        ];
        const lastExpiry = later(at, REFRESH_TTL_S * 1000);
        const familyExpiry = Math.max(family.data().expireAt.toMillis(), later(lastExpiry, GRACE_MS).getTime());
        tx.update(familyRef, { issuedAt: stamp(at), expireAt: stamp(new Date(familyExpiry)) });
        for (const [tokenHash, kind, expiresAt] of pair) {
          tx.create(col("oauthTokens").doc(tokenHash), {
            kind,
            familyId,
            clientId,
            userId,
            scope,
            resource,
            expiresAt: stamp(expiresAt),
            revokedAt: null,
            lastUsedAt: null,
            createdAt: stamp(at),
            expireAt: stamp(later(expiresAt, GRACE_MS)),
          });
        }
        return { issued: true };
      });
    },

    // Spends a refresh token. { token } when it was live; { reused: true }
    // when it was already spent or revoked (the family is revoked: someone
    // else may hold a copy); {} when unknown or expired.
    async rotateRefresh(tokenHash) {
      const at = now();
      const ref = col("oauthTokens").doc(tokenHash);
      const result = await firestore.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        if (!snap.exists || snap.data().kind !== "refresh") return {};
        const t = snap.data();
        if (t.revokedAt !== null) return { spentFamily: t.familyId };
        if (t.expiresAt.toMillis() <= at.getTime()) return {};
        tx.update(ref, { revokedAt: stamp(at), lastUsedAt: stamp(at) });
        return { token: { family_id: t.familyId, client_id: t.clientId, user_id: t.userId, scope: t.scope, resource: t.resource } };
      });
      if (!result.spentFamily) return result;
      await revokeFamily(result.spentFamily);
      return { reused: true };
    },

    // TTL policies on expireAt do this job here (see the header).
    async purgeExpired() {},

    // The live access token's reader and audience, or null.
    async accessToken(tokenHash) {
      const at = now();
      const snap = await col("oauthTokens").doc(tokenHash).get();
      if (!snap.exists) return null;
      const t = snap.data();
      if (t.kind !== "access" || !live(t, at)) return null;
      if (shouldRecordUse(toDate(t.lastUsedAt), at)) await snap.ref.update({ lastUsedAt: stamp(at) });
      return { user_id: t.userId, client_id: t.clientId, scope: t.scope, resource: t.resource };
    },

    // The apps connected to a reader's account: those holding a live token.
    // connected_at is the first token the app ever got for this reader, so
    // it doesn't move forward with every refresh. One query over the
    // reader's tokens, grouped here.
    async connections(userId) {
      const at = now();
      const { docs } = await col("oauthTokens").where("userId", "==", userId).get();
      const apps = new Map();
      for (const d of docs) {
        const t = d.data();
        const app = apps.get(t.clientId) ?? { first: Infinity, live: false, lastUsed: null };
        app.first = Math.min(app.first, t.createdAt.toMillis());
        if (live(t, at)) {
          app.live = true;
          if (t.lastUsedAt && (!app.lastUsed || t.lastUsedAt.toMillis() > app.lastUsed.getTime())) app.lastUsed = t.lastUsedAt.toDate();
        }
        apps.set(t.clientId, app);
      }
      const rows = [];
      for (const [clientId, app] of apps) {
        if (!app.live) continue;
        const snap = await clientRef(clientId).get();
        if (!snap.exists) continue;
        const c = snap.data();
        rows.push({ client_id: c.clientId, kind: c.kind, client_name: c.clientName, redirect_uris: c.redirectUris, connected_at: new Date(app.first), last_used_at: app.lastUsed });
      }
      return rows.sort((a, b) => a.connected_at - b.connected_at);
    },

    // Disconnect: revokes every family this app has for the reader, spends
    // their codes not yet exchanged, then revokes their live tokens. As in
    // revokeFamily, the families are marked first, so an exchange or refresh
    // already under way gets no pair. A family made after the families are
    // read is left alone: that is the reader connecting again.
    async disconnect(userId, clientId) {
      const at = stamp(now());
      const families = await col("oauthFamilies").where("userId", "==", userId).where("clientId", "==", clientId).get();
      const revoked = new Set();
      for (const f of families.docs) {
        await firestore.runTransaction(async (tx) => {
          const snap = await tx.get(f.ref);
          if (snap.exists && snap.data().revokedAt === null) tx.update(f.ref, { revokedAt: at });
        });
        revoked.add(f.id);
      }
      const codes = [];
      for (const familyId of revoked) {
        const { docs } = await col("oauthCodes").where("familyId", "==", familyId).where("usedAt", "==", null).get();
        codes.push(...docs.map((d) => [d.ref, { usedAt: at }]));
      }
      await commitAll(codes);
      const tokens = await col("oauthTokens").where("userId", "==", userId).where("clientId", "==", clientId).where("revokedAt", "==", null).get();
      const mine = tokens.docs.filter((d) => revoked.has(d.data().familyId));
      await commitAll(mine.map((d) => [d.ref, { revokedAt: at }]));
      return mine.length;
    },
  };
}

// Whether this use of an access token should write lastUsedAt. /account
// shows it as "last used"; every write is a Firestore write on the
// connector's busiest path (every /mcp call checks its token).
// lastUsedAt: a Date, or null for a token never used. at: this call's Date.
// Writes on first use, then at most once every USE_WRITE_EVERY_MS, so
// /account's "last used" is at most 5 minutes behind and a busy assistant
// costs about 13 writes per hourly token instead of one per call. A time
// ahead of this call (clocks differ a little between instances) writes too,
// so a skewed value can't freeze the field.
export const USE_WRITE_EVERY_MS = 5 * 60 * 1000;

export function shouldRecordUse(lastUsedAt, at) {
  if (!lastUsedAt) return true;
  const age = at.getTime() - lastUsedAt.getTime();
  return age < 0 || age >= USE_WRITE_EVERY_MS;
}
