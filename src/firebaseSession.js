// A Firebase Auth session for the server pages (docs/designs/firebase-identity.md,
// "Sign-in"). The Afterword app signs in with Google through Firebase; when it
// sends the reader back to a server page (for now only /oauth/authorize, the
// connector's sign-in), it first posts the reader's ID token to /api/session
// (api/account.js), which swaps it for a Firebase session cookie, __session.
// The connector's consent page then knows the reader without an email code,
// and issues the OAuth code for their Firebase uid.
//
// - The ID token is checked with revocation, and its email must be verified,
//   so "Continue as" always names an address someone proved they own.
// - A recent sign-in (auth_time in the last 5 minutes, Firebase's rule for
//   long sessions) gets a 7-day cookie. An older one, a reader who signed
//   into the app days ago, gets a 15-minute cookie (Firebase's minimum is 5):
//   enough to finish connecting in one click, short enough that a token
//   lifted from an old tab buys little.
// - The cookie is HttpOnly, Secure, SameSite=Lax, on this host.
// - Ending it clears the cookie and revokes the reader's refresh tokens. The
//   app's sign-out does this (DELETE /api/session, which ends a Neon session
//   too), and /account's sign-out clears both cookies and then signs out of
//   the app (/sign-in?signout=1), so the next reader on a shared computer can't connect
//   an assistant as the last one.
//
// The cookie is named __session because that is the one cookie Firebase
// Hosting passes through to functions, should these pages move there.

export const FIREBASE_SESSION_COOKIE = "__session";
export const SESSION_DAYS = 7;
export const RECENT_SIGNIN_S = 5 * 60;
export const SESSION_S = SESSION_DAYS * 24 * 3600;
export const SHORT_SESSION_S = 15 * 60;

// Why a session was refused, as /api/session reports it.
export class SessionError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// Firebase Admin's definite verdict on a token or cookie, as opposed to a
// failure to check it, which callers report as unavailable (and which must
// not sign anyone out). Expired, revoked, disabled and deleted users have
// codes of their own. auth/argument-error covers a bad signature, an
// unknown key id, a wrong audience or issuer and a malformed token, but
// firebase-admin also reports a failure to fetch Google's public keys under
// it ("Error fetching public keys for Google certs: …", "Error fetching Json
// Web Keys: …"), so those messages are not a verdict. auth/internal-error
// (a backend 5xx) and anything else is not one either.
const VERDICTS = new Set([
  "auth/id-token-expired",
  "auth/session-cookie-expired",
  "auth/id-token-revoked",
  "auth/session-cookie-revoked",
  "auth/user-disabled",
  "auth/user-not-found",
]);
export function rejected(err) {
  const code = typeof err?.code === "string" ? err.code : "";
  if (VERDICTS.has(code)) return true;
  return code === "auth/argument-error" && !/error fetching/i.test(String(err?.message ?? ""));
}

export function firebaseSessionCookie(value, maxAgeSeconds = SESSION_S) {
  const maxAge = value ? maxAgeSeconds : 0;
  return `${FIREBASE_SESSION_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

// auth: Firebase Admin's Auth (src/firebase.js).
export function createFirebaseSession({ auth, now = Date.now }) {
  return {
    // { cookie, maxAge } (seconds) for a good ID token, or a SessionError.
    async start(idToken) {
      if (typeof idToken !== "string" || !idToken) throw new SessionError("no_token", "Send the Firebase ID token");
      let decoded;
      try {
        decoded = await auth.verifyIdToken(idToken, true);
      } catch (err) {
        if (!rejected(err)) throw err;
        throw new SessionError("invalid_token", "The ID token is invalid, expired or revoked");
      }
      if (decoded.email_verified !== true) throw new SessionError("unverified_email", "The account's email address isn't verified");
      const recent = now() / 1000 - Number(decoded.auth_time) < RECENT_SIGNIN_S;
      const maxAge = recent ? SESSION_S : SHORT_SESSION_S;
      const cookie = await auth.createSessionCookie(idToken, { expiresIn: maxAge * 1000 });
      return { cookie, maxAge };
    },

    // The reader behind a session cookie, as { user_id: uid, email }; null
    // when it is missing, expired or revoked, or its email isn't verified
    // (cookies minted before /api/session checked that). Throws when Firebase
    // can't be asked, so the caller can tell "not signed in" from "can't tell".
    async user(cookie) {
      if (!cookie) return null;
      let decoded;
      try {
        decoded = await auth.verifySessionCookie(cookie, true);
      } catch (err) {
        if (rejected(err)) return null;
        throw err;
      }
      return decoded.email_verified === true ? { user_id: decoded.uid, email: decoded.email ?? "" } : null;
    },

    // The reader behind an app ID token (an Authorization: Bearer header), as
    // { user_id: uid, email }, with no recent sign-in needed: the app polls
    // with it. checkRevoked: false skips Firebase's user lookup, for the
    // read-only /api/connection polled every few seconds; an ID token lasts
    // an hour at most. email is set only when it is verified. Null when
    // Firebase rejects the token; throws when Firebase can't be asked.
    async idTokenUser(idToken, { checkRevoked = true } = {}) {
      if (typeof idToken !== "string" || !idToken) return null;
      try {
        const decoded = await auth.verifyIdToken(idToken, checkRevoked);
        return { user_id: decoded.uid, email: decoded.email_verified === true ? (decoded.email ?? "") : "" };
      } catch (err) {
        if (rejected(err)) return null;
        throw err;
      }
    },

    // Signs the reader out everywhere: their refresh tokens are revoked, so
    // every session cookie made from them stops verifying.
    async end(cookie) {
      const user = await this.user(cookie);
      if (user) await auth.revokeRefreshTokens(user.user_id);
    },
  };
}

// The session for this deployment, Firebase Admin loaded on first use. A
// setup that fails (no FIREBASE_SERVICE_ACCOUNT, say) throws, as above.
export function defaultFirebaseSession(env = process.env) {
  let session = null;
  const load = async () => {
    if (!session) {
      const { getFirebase } = await import("./firebase.js");
      const { auth } = await getFirebase(env);
      session = createFirebaseSession({ auth });
    }
    return session;
  };
  return {
    start: async (idToken) => (await load()).start(idToken),
    user: async (cookie) => (cookie ? (await load()).user(cookie) : null),
    idTokenUser: async (idToken, options) => (idToken ? (await load()).idTokenUser(idToken, options) : null),
    end: async (cookie) => (cookie ? (await load()).end(cookie) : undefined),
  };
}
