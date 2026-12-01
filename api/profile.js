import {
  MAX_WORKING_ON,
  SESSION_COOKIE,
  defaultStore,
  isChecked,
  nextBriefing,
  readBody,
  readCookie,
  send,
  wantsJson,
} from "../src/accounts.js";
import { errorStep, renderStepPage, savedStep } from "../src/followForm.js";
import { isUnverified } from "../src/identity.js";
import { trackLater } from "../src/analytics.js";

// POST /api/profile: save the optional "What are you working on now?" answer
// for the signed-in reader, or skip it (skip=1). Either way it sends
// working_on_answered to PostHog with saved: true or false, never the answer.

export function createHandler({ store = () => defaultStore(), now = () => new Date(), analytics = trackLater } = {}) {
  return async function handler(req, res) {
    if (req.method !== "POST") {
      return send(res, 405, { json: { error: "method_not_allowed" }, headers: { Allow: "POST" } });
    }
    const body = readBody(req);
    const json = wantsJson(req);
    const reply = (status, fragment, error) =>
      json
        ? send(res, status, { json: { ok: !error, error, html: fragment } })
        : send(res, status, { html: renderStepPage({ fragment }) });

    const text = String(body.working_on ?? "").trim().slice(0, MAX_WORKING_ON);
    const saving = !isChecked(body.skip) && text.length > 0;
    try {
      const db = store();
      const user = await db.sessionUser(readCookie(req, SESSION_COOKIE));
      if (!user) return reply(401, errorStep("signed_out"), "signed_out");
      if (saving) await db.saveWorkingOn(user.user_id, text);
      try {
        analytics({ distinctId: user.user_id, event: "working_on_answered", properties: { saved: saving } });
      } catch (err) {
        console.error(`[profile] analytics: ${err.message}`);
      }
    } catch (err) {
      console.error(`[profile] ${err.message}`);
      if (isUnverified(err)) return reply(409, errorStep("unverified_email"), "unverified_email");
      return reply(502, errorStep("send_failed"), "send_failed");
    }
    return reply(200, savedStep({ next: nextBriefing(now()), saved: saving }));
  };
}

export default createHandler();
