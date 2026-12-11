import crypto from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { hash, normalizeEmail } from "./accounts.js";
import { defaultResolver } from "./identity.js";

// Invites that raise the connector's per-account limits
// (db/migrations/009_referrals.sql). A reader's invite link is
// /invite/<code>; opening it sets the aw_ref cookie for 30 days (api/account.js),
// and an account made with it (api/verify.js) is recorded as their referral.
// The referral counts once the new reader first uses Afterword through their
// assistant: a signed-in find_papers or a record_work (api/mcp.js calls `use`).
//
// Each counted referral raises the inviter's limits by STEP (half the usual),
// and being invited raises the new reader's by one STEP, up to MAX_MULTIPLIER
// in all. Only per-account limits scale: signed-in paper searches an hour,
// notes a day and open notes. The limits on anonymous callers, sign-in codes
// and app registrations stop abuse and stay as they are.
//
// A call with us does the same in one step: a reader who has met us is at
// MAX_MULTIPLIER whatever their invites, and their vet_paper cap, which
// invites don't raise, is at MAX_MULTIPLIER too (api/mcp.js). The call is
// booked at MEETING_URL, reached through /meet (api/account.js), and recorded
// after it by `npm run meeting -- <email>` (scripts/meeting.js) in the
// meetings table (db/migrations/015_meetings_table.sql), one row per reader
// by uid. It is not on accounts: a reader who signed in through the app has
// no accounts row. With MEETING_URL unset nothing offers the call.
//
// All of the above is with the paywall off. With PAYWALL_START set
// (src/plan.js), usePlan reads what the reader's plan needs instead: invites
// scale only Starter's limits, and a call adds 30 days of Afterword Plus.

export const STEP = 0.5;
export const MAX_MULTIPLIER = 3;
export const REF_COOKIE = "aw_ref";
export const REF_DAYS = 30;
const CODE = /^[A-Za-z0-9_-]{8}$/;

export const isCode = (code) => typeof code === "string" && CODE.test(code);
export const newCode = () => crypto.randomBytes(6).toString("base64url");
export const invitePath = (code) => `/invite/${code}`;
export const inviteUrl = (origin, code) => `${origin}${invitePath(code)}`;

// counted: the reader's counted referrals. invited: they joined through
// someone's link. met: they have had a call with us, which gives the most.
export function multiplier({ counted = 0, invited = false, met = false } = {}) {
  if (met) return MAX_MULTIPLIER;
  return Math.min(MAX_MULTIPLIER, 1 + STEP * (Number(counted) + (invited ? 1 : 0)));
}

// Where a call is booked: MEETING_URL when it is an https address, else null.
export function meetingUrl(env = process.env) {
  try {
    const url = new URL(String(env.MEETING_URL ?? "").trim());
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

// The link pages and limit messages show: /meet on this deployment, which
// counts the click and goes on to MEETING_URL. from: "account" | "limit".
export const MEET_FROM = new Set(["account", "limit"]);
export const meetPath = (from) => (MEET_FROM.has(from) ? `/meet?from=${from}` : "/meet");
export const meetLink = (origin, from, env = process.env) => (meetingUrl(env) ? `${origin}${meetPath(from)}` : null);

export const scaled = (base, m = 1) => Math.floor(base * m);

// A timestamp column as a Date, or null.
const asDate = (value) => {
  if (value == null) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

// One inbox, however it is spelled: lowercase, no +tag, and for Gmail no dots.
export function canonicalEmail(email) {
  const [local = "", domain = ""] = normalizeEmail(email).split("@");
  const d = domain === "googlemail.com" ? "gmail.com" : domain;
  let l = local.split("+")[0];
  if (d === "gmail.com") l = l.replace(/\./g, "");
  return `${l}@${d}`;
}

export const emailKey = (email) => hash(canonicalEmail(email));

export const refCookie = (code) => `${REF_COOKIE}=${code}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${REF_DAYS * 24 * 3600}`;
export const clearRefCookie = () => `${REF_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;

// resolveUid: a user id → the reader's Firebase uid (src/identity.js). The
// other methods are called with an id already resolved (a session or an
// access token); attribute gets the id of a code sign-in, so it resolves.
// uidByEmail: an address → the uid of the Firebase user who has it, or null
// (createUidByEmail), for a reader with no accounts row.
export function createReferralStore(sql, { resolveUid = async (id) => id, uidByEmail = async () => null } = {}) {
  return {
    // The account's invite code, made the first time it is needed. Null when
    // there is no account row.
    async code(userId) {
      const [row] = await sql`
        update accounts set referral_code = coalesce(referral_code, ${newCode()})
        where user_id = ${userId} returning referral_code`;
      return row?.referral_code ?? null;
    },

    // Records a new account as the referral of the code's owner. Refused for
    // an unknown code, the owner's own account or inbox, and an inbox that
    // was already someone's referral. True when recorded.
    async attribute(id, code, email) {
      if (!isCode(code)) return false;
      const refereeId = await resolveUid(id);
      // The owner's address: Neon Auth's while their row has a Neon id, else
      // accounts.email. Their code may be the one their legacy row had before
      // a merge (src/identity.js migrateUser): invite links already shared work.
      const [owner] = await sql`
        select a.user_id, coalesce(u.email, a.email) as email
        from accounts a left join neon_auth."user" u on u.id::text = a.user_id
        where a.referral_code = ${code} or a.legacy_referral_code = ${code}`;
      if (!owner || owner.user_id === refereeId) return false;
      if (canonicalEmail(owner.email) === canonicalEmail(email)) return false;
      const rows = await sql`
        insert into referrals (referee_id, referrer_id, email_key)
        values (${refereeId}, ${owner.user_id}, ${emailKey(email)})
        on conflict do nothing returning referee_id`;
      return rows.length > 0;
    },

    // The reader is using Afterword: counts their own referral the first time,
    // and returns their limit multiplier. One round trip. onCounted runs when
    // this call is the one that counted it (api/mcp.js sends referral_counted).
    async use(userId, onCounted) {
      const [row] = await sql`
        with counted as (
          update referrals set counted_at = now()
          where referee_id = ${userId} and counted_at is null
          returning referee_id
        )
        select (select count(*) from referrals where referrer_id = ${userId} and counted_at is not null)::int as counted,
               exists (select 1 from referrals where referee_id = ${userId}) as invited,
               exists (select 1 from meetings where user_id = ${userId}) as met,
               exists (select 1 from counted) as just_counted`;
      if (row?.just_counted) onCounted?.();
      return multiplier(row);
    },

    // What src/plan.js planFor needs, in one round trip, counting the
    // reader's own referral the first time as `use` does (count: false reads
    // without counting, for /account). → { userId, createdAt, metAt,
    // subscriptionStatus, subscriptionPlan, subscriptionPeriodEnd,
    // subscriptionCancelAtPeriodEnd, counted, invited, team }, dates as Date or
    // null; every account field null (the cancel flag false) when there is no
    // account row. metAt comes from meetings (migration 015), so it is there
    // for a reader with no account row too. A column a migration hasn't added yet makes the read fail
    // with undefined_column, and it runs again with less: without 014's
    // cancel flag (false), then without 013's subscription columns (null), so
    // readers still get their trial.
    async usePlan(userId, onCounted, { count = true } = {}) {
      const read = (level) =>
        level === 2
          ? sql`
            with counted as (
              update referrals set counted_at = now()
              where referee_id = ${userId} and counted_at is null and ${count}::boolean
              returning referee_id
            )
            select (select count(*) from referrals where referrer_id = ${userId} and counted_at is not null)::int as counted,
                   exists (select 1 from referrals where referee_id = ${userId}) as invited,
                   exists (select 1 from counted) as just_counted,
                   a.created_at, (select m.met_at from meetings m where m.user_id = ${userId}) as met_at,
                   a.subscription_status, a.subscription_plan, a.subscription_period_end,
                   a.subscription_cancel_at_period_end
            from (select 1) as one left join accounts a on a.user_id = ${userId}`
          : level === 1
          ? sql`
            with counted as (
              update referrals set counted_at = now()
              where referee_id = ${userId} and counted_at is null and ${count}::boolean
              returning referee_id
            )
            select (select count(*) from referrals where referrer_id = ${userId} and counted_at is not null)::int as counted,
                   exists (select 1 from referrals where referee_id = ${userId}) as invited,
                   exists (select 1 from counted) as just_counted,
                   a.created_at, (select m.met_at from meetings m where m.user_id = ${userId}) as met_at,
                   a.subscription_status, a.subscription_plan, a.subscription_period_end
            from (select 1) as one left join accounts a on a.user_id = ${userId}`
          : sql`
            with counted as (
              update referrals set counted_at = now()
              where referee_id = ${userId} and counted_at is null and ${count}::boolean
              returning referee_id
            )
            select (select count(*) from referrals where referrer_id = ${userId} and counted_at is not null)::int as counted,
                   exists (select 1 from referrals where referee_id = ${userId}) as invited,
                   exists (select 1 from counted) as just_counted,
                   a.created_at, (select m.met_at from meetings m where m.user_id = ${userId}) as met_at
            from (select 1) as one left join accounts a on a.user_id = ${userId}`;
      let rows;
      for (let level = 2; ; level--) {
        try {
          rows = await read(level);
          break;
        } catch (err) {
          // 42703: undefined_column, a migration not run yet. The failed
          // statement changed nothing, so the referral is counted by the retry.
          if (err?.code !== "42703" || level === 0) throw err;
          console.error(`[referrals] usePlan: ${level === 2 ? "cancel column missing (run migration 014)" : "subscription columns missing (run migration 013)"}`);
        }
      }
      const row = rows?.[0] ?? {};
      if (row.just_counted) onCounted?.();
      return {
        userId,
        createdAt: asDate(row.created_at),
        metAt: asDate(row.met_at),
        subscriptionStatus: row.subscription_status ?? null,
        subscriptionPlan: row.subscription_plan ?? null,
        subscriptionPeriodEnd: asDate(row.subscription_period_end),
        subscriptionCancelAtPeriodEnd: Boolean(row.subscription_cancel_at_period_end),
        counted: Number(row.counted) || 0,
        invited: Boolean(row.invited),
        // The team mark lives only in Firestore (src/team.js readPlan fills
        // it in); it is here so both stores return the same shape.
        team: false,
      };
    },

    // Whether the reader has had a call with us (vet_paper's cap, api/mcp.js).
    async met(userId) {
      const [row] = await sql`select exists (select 1 from meetings where user_id = ${userId}) as met`;
      return Boolean(row?.met);
    },

    // Records the call for the reader with this address (scripts/meeting.js).
    // Null when nobody has it; else { userId, already }, already true when an
    // earlier run recorded it (the first date is kept). The reader is found
    // by their accounts row, whose id may be a Neon one, so it is resolved
    // (and its rows moved) first; a reader with no accounts row, who signed
    // in through the app, is found by their Firebase user.
    async meet(email) {
      const address = normalizeEmail(email);
      const [found] = await sql`
        select a.user_id
        from accounts a left join neon_auth."user" u on u.id::text = a.user_id
        where lower(coalesce(u.email, a.email)) = ${address}
        order by a.created_at limit 1`;
      const userId = found ? await resolveUid(found.user_id) : await uidByEmail(address);
      if (!userId) return null;
      const [row] = await sql`
        insert into meetings (user_id) values (${userId})
        on conflict (user_id) do nothing returning user_id`;
      return { userId, already: !row };
    },

    // For /account: the invite code and what it has earned.
    async summary(userId) {
      const code = await this.code(userId);
      const [row] = await sql`
        select (select count(*) from referrals where referrer_id = ${userId} and counted_at is not null)::int as counted,
               (select count(*) from referrals where referrer_id = ${userId} and counted_at is null)::int as waiting,
               exists (select 1 from referrals where referee_id = ${userId}) as invited,
               exists (select 1 from meetings where user_id = ${userId}) as met`;
      return { code, counted: row.counted, waiting: row.waiting, invited: row.invited, met: Boolean(row.met), multiplier: multiplier(row) };
    },
  };
}

// An address → the uid of the Firebase user who has it, or null when there is
// none or its email is unverified: an unverified user may have been made by
// someone else with that address (src/identity.js).
export function createUidByEmail(auth) {
  return async (email) => {
    try {
      const user = await auth.getUserByEmail(email);
      return user.emailVerified === true ? user.uid : null;
    } catch (err) {
      if (err?.code === "auth/user-not-found") return null;
      throw err;
    }
  };
}

// Firebase Admin (FIREBASE_SERVICE_ACCOUNT) loads only if meet needs it.
export function defaultReferralStore(env = process.env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const uidByEmail = async (email) => {
    const { getFirebase } = await import("./firebase.js");
    return createUidByEmail((await getFirebase(env)).auth)(email);
  };
  return createReferralStore(neon(env.DATABASE_URL), { resolveUid: defaultResolver(env), uidByEmail });
}
