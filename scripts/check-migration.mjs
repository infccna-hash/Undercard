// Applies the migration + seed to an in-memory Postgres (PGlite) with a minimal
// stand-in for Supabase's auth schema, then checks the RLS rules that matter:
// fighters can read fights, but never an opponent's hidden move.
// Run: npm run db:check
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const db = new PGlite();

await db.exec(`
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public, auth to anon, authenticated, service_role;
  alter default privileges in schema public grant select on tables to anon, authenticated;
  alter default privileges in schema public grant all on tables to service_role;
`);

const migrations = readdirSync(join(root, "supabase/migrations")).sort();
for (const f of migrations) {
  await db.exec(readFileSync(join(root, "supabase/migrations", f), "utf8"));
  console.log("applied", f);
}
await db.exec(readFileSync(join(root, "supabase/seed.sql"), "utf8"));
console.log("applied seed.sql");

const A = "00000000-0000-0000-0000-00000000000a";
const B = "00000000-0000-0000-0000-00000000000b";
await db.exec(`
  insert into auth.users values ('${A}'), ('${B}');
  insert into profiles (id, handle) values ('${A}', 'alpha'), ('${B}', 'bravo');
`);
const { rows: [fight] } = await db.query(
  `insert into fights (challenger_id, opponent_id, status) values ($1, $2, 'active') returning id`, [A, B]);
await db.query(`insert into fight_moves (fight_id, round, fighter_id, move) values ($1, 1, $2, 'heavy'), ($1, 1, $3, 'block')`,
  [fight.id, A, B]);

let failures = 0;
const expect = (label, ok) => { console.log(ok ? "  ok  " : "  FAIL", label); if (!ok) failures++; };

// Duplicate open fight in reverse direction must be rejected.
try {
  await db.query(`insert into fights (challenger_id, opponent_id) values ($1, $2)`, [B, A]);
  expect("one open fight per pair", false);
} catch { expect("one open fight per pair", true); }

// As fighter A, through RLS.
await db.exec(`set role authenticated; set test.uid = '${A}';`);
const moves = await db.query(`select fighter_id, move from fight_moves`);
expect("A sees exactly one move (their own)", moves.rows.length === 1 && moves.rows[0].fighter_id === A);
const fights = await db.query(`select id from fights`);
expect("A can read the fight", fights.rows.length === 1);
const invites = await db.query(`select * from chapter_invites`);
expect("A cannot read invite codes without membership", invites.rows.length === 0);
try {
  await db.query(`update profiles set respect = 99999 where id = $1`, [A]);
  const { rows } = await db.query(`select respect from profiles where id = $1`, [A]);
  expect("A cannot edit their own respect", rows[0].respect === 1000);
} catch { expect("A cannot edit their own respect", true); }
try {
  await db.query(`select apply_fight_stats($1, 500, 1, 0, 0, 0)`, [A]);
  expect("A cannot call apply_fight_stats", false);
} catch { expect("A cannot call apply_fight_stats", true); }
const assignments = await db.query(`select title from assignments where week_start = date_trunc('week', current_date)::date`);
expect("a current assignment exists", assignments.rows.length === 1);

await db.exec(`reset role;`);
await db.query(`select apply_fight_stats($1, 16, 1, 0, 0, 1)`, [A]);
const { rows: [p] } = await db.query(`select respect, wins, bruises from profiles where id = $1`, [A]);
expect("apply_fight_stats updates atomically", p.respect === 1016 && p.wins === 1 && p.bruises === 1);

console.log(failures ? `\n${failures} check(s) failed` : "\nall database checks passed");
process.exit(failures ? 1 : 0);
