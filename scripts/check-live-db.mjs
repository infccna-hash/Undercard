#!/usr/bin/env node
/**
 * Does the LIVE database actually have what the migrations promise?
 *
 * `npm run db:check` replays the SQL into a throwaway in-memory Postgres, which
 * proves the migration files are valid and prove nothing about the database the
 * app is talking to. That gap is how the fight page shipped against a database
 * without `fights.simultaneous`: every server action failed with a generic
 * message while the checks were green.
 *
 * This script reads the migrations, builds the list of objects they create, and
 * asks the real database which of them exist. Missing anything -> exit 1.
 *
 *   npm run db:live
 *   PSQL="docker exec -i supabase-db psql -U supabase_admin -d postgres" npm run db:live
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "supabase", "migrations");

const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
if (!files.length) {
  console.error("No migrations found in supabase/migrations");
  process.exit(1);
}

/** @type {Map<string, string>} "table:name" | "column:table.name" -> first file that asked for it */
const required = new Map();
const note = (key, file) => {
  if (!required.has(key)) required.set(key, file);
};

for (const file of files) {
  const sql = readFileSync(join(dir, file), "utf8");
  for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?public\.(\w+)/gi)) {
    note(`table:${m[1]}`, file);
  }
  for (const m of sql.matchAll(/alter\s+table\s+public\.(\w+)\s+add\s+column\s+(?:if\s+not\s+exists\s+)?(\w+)/gi)) {
    note(`column:${m[1]}.${m[2]}`, file);
  }
}

// What the live database has, in one round trip.
const query = `
  select 'table:'||table_name from information_schema.tables where table_schema='public'
  union all
  select 'column:'||table_name||'.'||column_name from information_schema.columns where table_schema='public'
`;
const psqlParts = (process.env.PSQL || "psql").split(/\s+/).filter(Boolean);
let raw = "";
try {
  raw = execFileSync(
    psqlParts[0],
    [...psqlParts.slice(1), "-At", "-c", query],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
} catch (err) {
  console.error("Could not query the live database.");
  console.error(String(err.stderr || err.message).trim().split("\n").slice(0, 4).join("\n"));
  console.error('\nSet PSQL, e.g.  PSQL="docker exec -i supabase-db psql -U supabase_admin -d postgres" npm run db:live');
  process.exit(2);
}

const have = new Set(raw.split("\n").map((l) => l.trim()).filter(Boolean));
const missing = [...required].filter(([key]) => !have.has(key));

if (missing.length) {
  console.error(`Live database is behind: ${missing.length} of ${required.size} objects are missing.`);
  for (const [key, file] of missing) {
    const [kind, name] = key.split(":");
    console.error(`  MISSING ${kind} ${name}   (asked for by ${file})`);
  }
  process.exit(1);
}

console.log(`Live database matches the migrations: ${required.size} objects present.`);
