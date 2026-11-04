import { neon } from "@neondatabase/serverless";
import slugs from "../slugs.json" with { type: "json" };
import { openTarget } from "../src/site.js";
import { publicSlugEntries } from "../src/publicAuthors.js";

// The link around a recommended paper on an author page is /o/<slug>/<kind>/<n>;
// vercel.json rewrites that here. kind is "idea" (the paper behind a study idea)
// or "pick" (a reading-list pick) and n counts from 1 down the page. Log the open,
// then send the reader to the paper. The destination comes from the deployed data
// (ideas.json, recs.json) through openTarget, never from the request, so this
// can't be used as an open redirect. Only the slug, kind, position and paper are
// stored (the table stamps the time): no IP, no user agent, no cookie.
// Only GET counts: HEAD from link checkers and previewers redirects the same way
// but isn't logged. A failed or slow insert never blocks the redirect.

const KNOWN_SLUGS = new Set([...slugs, ...publicSlugEntries()].map((e) => e.slug));
const POSITION = /^[1-9][0-9]{0,1}$/;
const INSERT_TIMEOUT_MS = 1500;

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`clicks insert timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// The DOI (lowercase) for a doi.org link, else the URL: what the clicks table
// stores, so a rewritten ideas.json or recs.json can't change what a row means.
export function paperId(url) {
  const match = /^https:\/\/(?:dx\.)?doi\.org\/(10\.[0-9]{4,9}\/[^\s]+)$/i.exec(url);
  return match ? match[1].toLowerCase() : url;
}

export async function logOpen({ slug, kind, position, url }, { env = process.env, connect = neon } = {}) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const sql = connect(env.DATABASE_URL);
  await withTimeout(
    sql`insert into clicks (slug, kind, position, paper) values (${slug}, ${kind}, ${position}, ${paperId(url)})`,
    INSERT_TIMEOUT_MS,
  );
}

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader("Location", location);
  // Every open must reach the function, so the redirect is never cached.
  res.setHeader("Cache-Control", "no-store");
  res.end();
}

export function createHandler({ known = KNOWN_SLUGS, target = openTarget, log = logOpen } = {}) {
  return async function handler(req, res) {
    const slug = String(req.query?.slug ?? "");
    if (!known.has(slug)) return redirect(res, "/about");
    const kind = String(req.query?.kind ?? "");
    const n = String(req.query?.n ?? "");
    let url = null;
    try {
      url = POSITION.test(n) ? target(slug, kind, Number(n)) : null;
    } catch (err) {
      console.error(`[open] ${slug}/${kind}/${n}: ${err.message}`);
    }
    if (!url) return redirect(res, `/a/${slug}`);
    if ((req.method ?? "GET") === "GET") {
      try {
        await log({ slug, kind, position: Number(n), url });
      } catch (err) {
        console.error(`[open] ${slug}/${kind}/${n}: ${err.message}`);
      }
    }
    return redirect(res, url);
  };
}

export default createHandler();
