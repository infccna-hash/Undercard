/**
 * Audit / regression harness.
 *
 * An in-memory Postgres (PGlite) set up the way a real Supabase project is:
 *   - anon / authenticated / service_role roles
 *   - Supabase's DEFAULT PRIVILEGES: all three roles get ALL on new tables and
 *     functions in `public` (this is what makes revoke-from-PUBLIC insufficient)
 *   - auth.uid() read from the request's JWT claim
 * plus a small query builder that speaks the subset of supabase-js the app uses,
 * so the real server code (fight-service, server actions) runs unmodified.
 *
 * Fault injection: `faults.push({ table, op, nth?, error })` makes the matching
 * call return an error instead of running, to simulate a timeout or crash
 * between two writes.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");

export type Op = "select" | "insert" | "update" | "delete" | "rpc";
export interface Fault {
  table: string; // table name, or function name for rpc
  op: Op;
  after?: number; // let this many matching calls succeed first (default 0: fail the next one)
  error?: { code: string; message: string };
}
export interface CallLog { table: string; op: Op }
/** Runs `fn` around the matching call, once. Used to force a specific interleaving of two requests. */
export interface Hook {
  table: string;
  op: Op;
  when: "before" | "after";
  skip?: number; // let this many matching calls pass first
  fn: () => Promise<void>;
}

export class Harness {
  faults: Fault[] = [];
  hooks: Hook[] = [];
  calls: CallLog[] = [];
  private counts = new Map<string, number>();
  constructor(public db: PGlite) {}

  /** Service-role client (bypasses RLS), like createAdminClient(). */
  admin() {
    return new Client(this, { role: "service_role" });
  }
  /** Client acting as a signed-in user, like the browser or createClient(). */
  as(userId: string) {
    return new Client(this, { role: "authenticated", uid: userId });
  }

  shouldFail(table: string, op: Op) {
    const key = `${op}:${table}`;
    const n = (this.counts.get(key) ?? 0) + 1;
    this.counts.set(key, n);
    this.calls.push({ table, op });
    void n;
    const i = this.faults.findIndex((f) => f.table === table && f.op === op);
    if (i === -1) return null;
    if ((this.faults[i].after ?? 0) > 0) {
      this.faults[i].after!--;
      return null;
    }
    const [f] = this.faults.splice(i, 1);
    return f.error ?? { code: "57014", message: `injected failure on ${op} ${table}` };
  }

  async hook(table: string, op: Op, when: "before" | "after") {
    const i = this.hooks.findIndex((k) => k.table === table && k.op === op && k.when === when);
    if (i === -1) return;
    if ((this.hooks[i].skip ?? 0) > 0) {
      this.hooks[i].skip!--;
      return;
    }
    const [k] = this.hooks.splice(i, 1);
    await k.fn();
  }

  async run(ctx: Ctx, sql: string, params: unknown[] = []) {
    return this.db.transaction(async (tx) => {
      await tx.exec(`set local role ${ctx.role}`);
      if (ctx.uid) await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [ctx.uid]);
      return tx.query<Record<string, unknown>>(sql, params);
    });
  }

  async sql<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
    return (await this.db.query<T>(sql, params)).rows;
  }
}

interface Ctx { role: "service_role" | "authenticated" | "anon"; uid?: string }

export async function createHarness(opts: { seed?: boolean } = {}) {
  const db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create publication supabase_realtime;
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    grant usage on schema public, auth to anon, authenticated, service_role;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    -- Supabase's real defaults for objects created in public by the postgres role:
    alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `);
  for (const f of readdirSync(join(root, "supabase/migrations")).sort()) {
    await db.exec(readFileSync(join(root, "supabase/migrations", f), "utf8"));
  }
  if (opts.seed !== false) await db.exec(readFileSync(join(root, "supabase/seed.sql"), "utf8"));
  return new Harness(db);
}

let userCounter = 0;
/** Creates an auth user + profile and returns the profile row. */
export async function makeFighter(h: Harness, handle?: string, extra: Record<string, unknown> = {}) {
  userCounter++;
  const id = `00000000-0000-4000-8000-${String(userCounter).padStart(12, "0")}`;
  await h.sql(`insert into auth.users (id) values ($1)`, [id]);
  const cols = ["id", "handle", ...Object.keys(extra)];
  const vals = [id, handle ?? `fighter_${userCounter}`, ...Object.values(extra)];
  const rows = await h.sql(
    `insert into profiles (${cols.join(",")}) values (${cols.map((_, i) => `$${i + 1}`).join(",")}) returning *`,
    vals,
  );
  return rows[0] as unknown as import("@/lib/types").Profile;
}

// ---------------------------------------------------------------------------
// Minimal supabase-js look-alike
// ---------------------------------------------------------------------------
type Filter = { sql: string; params: unknown[] };
type Result = { data: unknown; error: { code: string; message: string } | null; count?: number | null };

class Client {
  constructor(private h: Harness, private ctx: Ctx) {}
  from(table: string) {
    return new Query(this.h, this.ctx, table);
  }
  async rpc(fn: string, args: Record<string, unknown>): Promise<Result> {
    const fail = this.h.shouldFail(fn, "rpc");
    if (fail) return { data: null, error: fail };
    const keys = Object.keys(args);
    try {
      const r = await this.h.run(
        this.ctx,
        `select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`,
        keys.map((k) => args[k]),
      );
      return { data: r.rows, error: null };
    } catch (e) {
      return { data: null, error: pgErr(e) };
    }
  }
}

function pgErr(e: unknown) {
  const err = e as { code?: string; message?: string };
  return { code: err.code ?? "XX000", message: err.message ?? String(e) };
}

class Query implements PromiseLike<Result> {
  private op: Op = "select";
  private cols = "*";
  private returning: string | null = null;
  private values: Record<string, unknown>[] = [];
  private patch: Record<string, unknown> = {};
  private filters: Filter[] = [];
  private orderBy: string[] = [];
  private lim: number | null = null;
  private mode: "one" | "maybe" | null = null;
  private countMode = false;
  private head = false;

  constructor(private h: Harness, private ctx: Ctx, private table: string) {}

  select(cols = "*", opts?: { count?: "exact"; head?: boolean }) {
    if (this.op === "select") this.cols = cols;
    else this.returning = cols;
    if (opts?.count) this.countMode = true;
    if (opts?.head) this.head = true;
    return this;
  }
  insert(v: Record<string, unknown> | Record<string, unknown>[]) {
    this.op = "insert";
    this.values = Array.isArray(v) ? v : [v];
    return this;
  }
  update(p: Record<string, unknown>) {
    this.op = "update";
    this.patch = p;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  private push(sqlFrag: (n: number) => string, ...params: unknown[]) {
    this.filters.push({ sql: "", params });
    const f = this.filters.at(-1)!;
    f.sql = sqlFrag(0); // placeholder; numbered at build time
    (f as Filter & { make: typeof sqlFrag }).make = sqlFrag;
    return this;
  }
  eq(c: string, v: unknown) { return this.push((n) => `"${c}" = $${n}`, v); }
  gt(c: string, v: unknown) { return this.push((n) => `"${c}" > $${n}`, v); }
  lt(c: string, v: unknown) { return this.push((n) => `"${c}" < $${n}`, v); }
  gte(c: string, v: unknown) { return this.push((n) => `"${c}" >= $${n}`, v); }
  lte(c: string, v: unknown) { return this.push((n) => `"${c}" <= $${n}`, v); }
  neq(c: string, v: unknown) { return this.push((n) => `"${c}" <> $${n}`, v); }
  ilike(c: string, v: unknown) { return this.push((n) => `"${c}" ilike $${n}`, v); }
  not(c: string, op: "is", v: null) {
    void op; void v;
    this.filters.push({ sql: "", params: [], make: () => `"${c}" is not null` } as Filter & { make: (n: number) => string });
    return this;
  }
  in(c: string, v: unknown[]) { return this.push((n) => `"${c}" = any($${n})`, v); }
  is(c: string, v: null) {
    void v;
    this.filters.push({ sql: "", params: [], make: () => `"${c}" is null` } as Filter & { make: (n: number) => string });
    return this;
  }
  or(expr: string) {
    // supports PostgREST's "a.eq.x,b.eq.y" and nested "and(a.eq.x,b.eq.y),and(...)"
    const split = (e: string) => {
      const out: string[] = [];
      let depth = 0;
      let cur = "";
      for (const ch of e) {
        if (ch === "," && depth === 0) { out.push(cur); cur = ""; continue; }
        if (ch === "(") depth++;
        if (ch === ")") depth--;
        cur += ch;
      }
      out.push(cur);
      return out;
    };
    const values: string[] = [];
    const render = (e: string, joiner: "or" | "and"): ((n: number) => string) => {
      const parts = split(e).map((p): ((n: number) => string) => {
        const group = /^(and|or)\((.*)\)$/.exec(p);
        if (group) return render(group[2], group[1] as "and" | "or");
        const [c, op, ...rest] = p.split(".");
        if (op !== "eq") throw new Error(`pg-supabase: or() supports only eq, got ${p}`);
        const i = values.push(rest.join(".")) - 1;
        return (n) => `"${c}"::text = $${n + i}`;
      });
      return (n) => "(" + parts.map((f) => f(n)).join(` ${joiner} `) + ")";
    };
    const make = render(expr, "or");
    return this.push(make, ...values);
  }
  order(c: string, o?: { ascending?: boolean }) {
    this.orderBy.push(`"${c}" ${o?.ascending === false ? "desc" : "asc"}`);
    return this;
  }
  limit(n: number) { this.lim = n; return this; }
  maybeSingle<T = unknown>() { this.mode = "maybe"; return this as unknown as PromiseLike<{ data: T | null; error: Result["error"] }>; }
  singleRow<T = unknown>() { this.mode = "one"; return this as unknown as PromiseLike<{ data: T; error: Result["error"] }>; }

  private where(params: unknown[]) {
    if (!this.filters.length) return "";
    const parts = this.filters.map((f) => {
      const start = params.length + 1;
      params.push(...f.params);
      return (f as Filter & { make: (n: number) => string }).make(start);
    });
    return " where " + parts.join(" and ");
  }

  private build(): { sql: string; params: unknown[] } {
    const params: unknown[] = [];
    const t = `public.${this.table}`;
    if (this.op === "select") {
      const sel = this.head ? "count(*)::int as count" : this.cols === "*" ? "*" : this.cols;
      let sql = `select ${sel} from ${t}${this.where(params)}`;
      if (!this.head && this.orderBy.length) sql += ` order by ${this.orderBy.join(", ")}`;
      if (!this.head && this.lim !== null) sql += ` limit ${this.lim}`;
      return { sql, params };
    }
    if (this.op === "insert") {
      const cols = Object.keys(this.values[0]);
      const rows = this.values.map(
        (v) => "(" + cols.map((c) => { params.push(v[c]); return `$${params.length}`; }).join(",") + ")",
      );
      return {
        sql: `insert into ${t} (${cols.map((c) => `"${c}"`).join(",")}) values ${rows.join(",")}` +
          (this.returning ? ` returning ${this.returning}` : ""),
        params,
      };
    }
    if (this.op === "update") {
      const sets = Object.entries(this.patch).map(([c, v]) => { params.push(v); return `"${c}" = $${params.length}`; });
      return { sql: `update ${t} set ${sets.join(", ")}${this.where(params)}` + (this.returning ? ` returning ${this.returning}` : ""), params };
    }
    return { sql: `delete from ${t}${this.where(params)}` + (this.returning ? ` returning ${this.returning}` : ""), params };
  }

  async exec(): Promise<Result> {
    await this.h.hook(this.table, this.op, "before");
    try {
      return await this.execInner();
    } finally {
      await this.h.hook(this.table, this.op, "after");
    }
  }

  private async execInner(): Promise<Result> {
    const fail = this.h.shouldFail(this.table, this.op);
    if (fail) return { data: null, error: fail };
    const { sql, params } = this.build();
    let rows: Record<string, unknown>[];
    try {
      rows = (await this.h.run(this.ctx, sql, params)).rows;
    } catch (e) {
      return { data: null, error: pgErr(e) };
    }
    if (this.head) return { data: null, error: null, count: Number(rows[0]?.count ?? 0) };
    const data = this.op !== "select" && !this.returning ? null : rows;
    if (this.mode === "maybe") {
      if (data && (data as unknown[]).length > 1) return { data: null, error: { code: "PGRST116", message: "multiple rows" } };
      return { data: (data as unknown[] | null)?.[0] ?? null, error: null };
    }
    if (this.mode === "one") {
      if (!data || (data as unknown[]).length !== 1) return { data: null, error: { code: "PGRST116", message: "expected one row" } };
      return { data: (data as unknown[])[0], error: null };
    }
    return { data, error: null, count: this.countMode ? (data as unknown[]).length : undefined };
  }

  then<A = Result, B = never>(ok?: ((v: Result) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.exec().then(ok, bad);
  }
}

// `single()` is a method on supabase-js builders; attach it here so app code can call it.
(Query.prototype as unknown as { single: () => unknown }).single = function (this: Query) {
  return (this as unknown as { singleRow: () => unknown }).singleRow();
};
