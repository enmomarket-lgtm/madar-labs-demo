/** The role the server works as: the lab's records yes; the schema, emptying tables and changing the audit trail no. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit, createDb, migrate, workingRole, type Db } from "../src/db";

const OWNER = process.env.TEST_DATABASE_URL ?? "postgres://madar@127.0.0.1:54329/madar_test";
let owner: Db, app: Db;
beforeAll(async () => {
  owner = createDb(OWNER);
  await migrate(owner);
  app = createDb(await workingRole(owner, OWNER, "a-role-password-for-tests'; drop table users; --"));
});
afterAll(async () => { await app.close(); await owner.close(); });

const refused = (p: Promise<unknown>) => expect(p).rejects.toThrow(/permission denied|must be owner/);

describe("the server's database role", () => {
  it("reads and changes the lab's records, and adds to the trail", async () => {
    expect((await app.query("select count(*)::int as n from users")).rows[0].n).toBeGreaterThanOrEqual(0);
    await app.tx(async (c) => {
      await audit(c, null, "test.role", "x");
      await c.query("update sessions set seen_at = seen_at where false");
      await c.query("delete from login_attempts where false");
    });
  });

  it("cannot change or erase the trail, nor the schema", async () => {
    await refused(app.query("update audit_log set action = action where false"));
    await refused(app.query("delete from audit_log where false"));
    await refused(app.query("truncate audit_log"));
    await refused(app.query("truncate users cascade"));
    await refused(app.query("create table stolen (x int)"));
    await refused(app.query("alter table users add column x int"));
    await refused(app.query("drop table receipts"));
    await refused(app.query("delete from schema_migrations where false"));
    await refused(app.query("create role someone"));
    const { rows: [r] } = await owner.query("select rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles where rolname = 'madar_app'");
    expect(r).toEqual({ rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolbypassrls: false });
  });

  it("is brought up to date again at the next start, password included, without error", async () => {
    const url = await workingRole(owner, OWNER, "another-password-for-tests");
    expect(new URL(url).username).toBe("madar_app");
    expect((await owner.query("select 1 from users limit 0")).rowCount).toBe(0);
  });
});
