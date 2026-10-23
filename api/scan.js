import { neon } from "@neondatabase/serverless";
import slugs from "../slugs.json" with { type: "json" };
import { publicSlugEntries } from "../src/publicAuthors.js";

// Card QR codes encode afterword.fyi/c/<slug>; vercel.json rewrites that here.
// Log the scan, then send the reader to the author page. Only the slug is
// stored (the table stamps the time): no IP, no user agent (eng re-review SC2).
// Only GET counts as a scan: HEAD from link checkers and previewers redirects
// the same way but isn't logged. A failed or slow insert never blocks the redirect.

const KNOWN_SLUGS = new Set([...slugs, ...publicSlugEntries()].map((e) => e.slug));
const INSERT_TIMEOUT_MS = 1500;

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`scans insert timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function logScan(slug, { env = process.env, connect = neon } = {}) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const sql = connect(env.DATABASE_URL);
  await withTimeout(sql`insert into scans (slug) values (${slug})`, INSERT_TIMEOUT_MS);
}

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader("Location", location);
  // Every scan must reach the function, so the redirect is never cached.
  res.setHeader("Cache-Control", "no-store");
  res.end();
}

export function createHandler({ known = KNOWN_SLUGS, log = logScan } = {}) {
  return async function handler(req, res) {
    const slug = String(req.query?.slug ?? "");
    if (!known.has(slug)) return redirect(res, "/");
    if ((req.method ?? "GET") === "GET") {
      try {
        await log(slug);
      } catch (err) {
        console.error(`[scan] ${slug}: ${err.message}`);
      }
    }
    return redirect(res, `/a/${slug}`);
  };
}

export default createHandler();
