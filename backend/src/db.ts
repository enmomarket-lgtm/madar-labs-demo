/** PostgreSQL: one pool, transactions, and the schema files in ../migrations applied in order. */
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

// counts and identity columns are 64-bit in PostgreSQL; here they are always small enough for a number
pg.types.setTypeParser(20, (v) => Number(v));

export type Client = pg.PoolClient;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a row is whatever the query selected
export type Row = Record<string, any>;
/** Anything a query can be sent to: the pool, or one connection inside a transaction. */
export interface Q {
  query<R extends Row = Row>(text: string, params?: unknown[]): Promise<{ rows: R[]; rowCount: number | null }>;
}
export interface Db extends Q {
  pool: pg.Pool;
  /** Everything inside succeeds together or not at all. */
  tx<T>(run: (c: Client) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function createDb(url: string): Db {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  // a dropped idle connection must not take the server down; the pool opens another
  pool.on("error", (e) => console.error("[db] idle connection lost:", e.message));
  return {
    pool,
    query: <R extends Row = Row>(text: string, params?: unknown[]) => pool.query<R>(text, params),
    async tx(run) {
      const c = await pool.connect();
      try {
        await c.query("begin");
        const out = await run(c);
        await c.query("commit");
        return out;
      } catch (e) {
        await c.query("rollback").catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    },
    close: () => pool.end(),
  };
}

export const APP_ROLE = "madar_app";

/**
 * The role the running server works as, made or brought up to date by the owner at every start: it reads and changes
 * the lab's records, but can only add to the audit trail and read it, and cannot change the schema, empty a table, or
 * make roles. A flaw anywhere in the server could not erase the trail through it. Returns the address to connect with.
 */
export async function workingRole(owner: Db, ownerUrl: string, password: string): Promise<string> {
  await owner.tx(async (c) => {
    // only one start at a time makes or changes the role
    await c.query("select pg_advisory_xact_lock(7203115)");
    const { rows: [exists] } = await c.query("select 1 from pg_roles where rolname = $1", [APP_ROLE]);
    // the password goes in as a literal PostgreSQL quotes itself (format %L): nothing in it can change the statement
    const { rows: [{ sql }] } = await c.query<{ sql: string }>(
      `select format('${exists ? "alter" : "create"} role %I login password %L nosuperuser nocreatedb nocreaterole noreplication nobypassrls', $1::text, $2::text) as sql`, [APP_ROLE, password]);
    await c.query(sql);
    await c.query(`grant usage on schema public to ${APP_ROLE}`);
    await c.query(`revoke create on schema public from ${APP_ROLE}`);
    await c.query(`grant select, insert, update, delete on all tables in schema public to ${APP_ROLE}`);
    await c.query(`grant usage, select on all sequences in schema public to ${APP_ROLE}`);
    // the trail: added to and read, never changed or emptied; the list of applied schema files: read only
    await c.query(`revoke update, delete, truncate on audit_log from ${APP_ROLE}`);
    await c.query(`revoke insert, update, delete, truncate on schema_migrations from ${APP_ROLE}`);
  });
  const url = new URL(ownerUrl);
  url.username = APP_ROLE;
  url.password = encodeURIComponent(password);
  return url.toString();
}

/** Applies the schema files that this database has not seen yet. Safe to run at every start, and from two servers at once. */
export async function migrate(db: Db): Promise<string[]> {
  const dir = fileURLToPath(new URL("../migrations/", import.meta.url));
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  return db.tx(async (c) => {
    await c.query("select pg_advisory_xact_lock(7203114)");
    await c.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    const done = new Set((await c.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name));
    const applied: string[] = [];
    for (const f of files) {
      if (done.has(f)) continue;
      await c.query(await readFile(dir + f, "utf8"));
      await c.query("insert into schema_migrations (name) values ($1)", [f]);
      applied.push(f);
    }
    return applied;
  });
}

/** One line in the trail of who did what. Never changed afterwards. */
export async function audit(c: Q, who: { uid: string; name: string } | null, action: string, target = "", detail: Record<string, unknown> = {}) {
  await c.query("insert into audit_log (user_id, actor, action, target, detail) values ($1, $2, $3, $4, $5::jsonb)", [who?.uid ?? null, who?.name ?? "", action, target, JSON.stringify(detail)]);
}
