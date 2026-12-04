// Vérifie la migration styles sur un Postgres en mémoire, comme db:check :
// contraintes, RLS des pièges, et lisibilité de la solution du puzzle.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(process.cwd());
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

const dir = join(root, "supabase/migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
for (const f of files) {
  try {
    await db.exec(readFileSync(join(dir, f), "utf8"));
    console.log("migration ok :", f);
  } catch (e) {
    console.log("MIGRATION EN ÉCHEC :", f, "->", e.message);
    process.exit(1);
  }
}

const q = async (sql, params) => (await db.query(sql, params)).rows;

// 1) contraintes sur rumours après la dernière migration
console.log("\n1) contraintes rumours :");
const cons = await q(`select conname, pg_get_constraintdef(oid) def from pg_constraint
  where conrelid = 'public.rumours'::regclass and contype = 'c' order by conname`);
if (!cons.length) console.log("   AUCUNE contrainte CHECK sur rumours");
for (const c of cons) console.log("   " + c.conname + " : " + c.def);

// 2) style : 'brawler' accepté, 'slugger' refusé
console.log("\n2) colonne profiles.style :");
const u1 = "11111111-1111-1111-1111-111111111111";
const u2 = "22222222-2222-2222-2222-222222222222";
await db.exec(`insert into auth.users (id) values ('${u1}'), ('${u2}') on conflict do nothing`);
await db.exec(`insert into public.profiles (id, handle, display_name) values ('${u1}','aaa','A'), ('${u2}','bbb','B') on conflict do nothing`);
for (const v of ["brawler", "slugger"]) {
  try {
    await db.exec(`update public.profiles set style = '${v}' where id = '${u1}'`);
    console.log(`   style '${v}' : accepté`);
  } catch (e) {
    console.log(`   style '${v}' : REFUSÉ (${e.message.split("\n")[0]})`);
  }
}

// 3) RLS fight_traps : le poseur lit, l'adversaire non
console.log("\n3) RLS fight_traps :");
await db.exec(`insert into public.fights (id, challenger_id, opponent_id, status)
  values ('33333333-3333-3333-3333-333333333333','${u1}','${u2}','active')`);
await db.exec(`insert into public.fight_traps (fight_id, side, action, set_on_turn)
  values ('33333333-3333-3333-3333-333333333333','a','strike',1)`);
const asUser = async (uid, sql) => {
  await db.exec(`set role authenticated; select set_config('test.uid','${uid || ""}',false);`);
  const rows = await q(sql);
  await db.exec(`reset role;`);
  return rows;
};
const mine = await asUser(u1, `select side, action from public.fight_traps`);
const theirs = await asUser(u2, `select side, action from public.fight_traps`);
const anon = await asUser(null, `select side, action from public.fight_traps`);
console.log(`   poseur (u1) voit : ${mine.length} ligne(s) ${JSON.stringify(mine)}`);
console.log(`   adversaire (u2) voit : ${theirs.length} ligne(s) ${JSON.stringify(theirs)}`);
console.log(`   non connecté voit : ${anon.length} ligne(s)`);

// 4) la solution du puzzle est-elle lisible par un joueur ?
console.log("\n4) daily_puzzles côté joueur :");
await db.exec(`insert into public.daily_puzzles (day, puzzle) values ('2026-12-07', '{"solution":["strike","strike"]}'::jsonb)`);
const pz = await asUser(u1, `select day from public.daily_puzzles`);
console.log(`   joueur connecté lit ${pz.length} ligne(s) (0 attendu : servi par le serveur)`);

// 5) puzzle_solves : chacun ses lignes
console.log("\n5) RLS puzzle_solves :");
await db.exec(`insert into public.puzzle_solves (user_id, day, attempts) values ('${u1}','2026-12-07',2)`);
const s1 = await asUser(u1, `select day, attempts from public.puzzle_solves`);
const s2 = await asUser(u2, `select day, attempts from public.puzzle_solves`);
console.log(`   u1 voit ${s1.length} ligne(s) · u2 voit ${s2.length} ligne(s)`);
await db.close();
