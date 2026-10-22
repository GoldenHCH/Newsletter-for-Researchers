// The links in a weekly email, kept apart from src/send.js so the
// /e/<token>/<n> function (api/email-open.js) loads only this.

export const TOKEN = /^[A-Za-z0-9_-]{16}$/;

// The link behind position n of an email, from the deployed map only, and
// only to https.
export function emailTarget(token, position, links) {
  if (!TOKEN.test(String(token)) || !Object.hasOwn(links, token) || !Array.isArray(links[token])) return null;
  const entry = links[token].find((l) => l.position === position);
  return entry && typeof entry.url === "string" && /^https:\/\//.test(entry.url) ? entry : null;
}
