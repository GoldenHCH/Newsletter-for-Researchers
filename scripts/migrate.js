import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

// Applies db/migrations/*.sql in name order. Every migration is written to be
// safe to re-run (create ... if not exists), so there is no tracking table.
// Usage: DATABASE_URL=... node scripts/migrate.js

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "db", "migrations");

// Neon's HTTP driver runs one statement per query; migrations keep each
// statement ending in ";" at the end of a line.
export function splitStatements(text) {
  return text
    .replace(/^\s*--.*$/gm, "")
    .split(/;\s*$/m)
    .map((s) => s.trim())
    .filter(Boolean);
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const sql = neon(process.env.DATABASE_URL);
  const files = (await readdir(DIR)).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    const statements = splitStatements(await readFile(path.join(DIR, file), "utf8"));
    for (const statement of statements) await sql.query(statement);
    console.log(`[migrate] ${file}: ${statements.length} statement(s)`);
  }
}

main().catch((err) => {
  console.error("[migrate] Fatal:", err.message);
  process.exit(1);
});
