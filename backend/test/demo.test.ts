/** A trial installation (DEMO_ON_EMPTY) fills an empty database with the demo, and never touches one that holds anything. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, migrate } from "../src/db";
import { seedDemo, seedDemoIfEmpty } from "../src/demo";

const URL = process.env.TEST_DATABASE_URL ?? "postgres://madar@127.0.0.1:54329/madar_test";
const db = createDb(URL);
const o = { now: new Date(2026, 11, 14, 14, 0, 0).getTime(), password: "test-password-1" };
const count = async (table: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n;

beforeAll(async () => { await migrate(db); await seedDemo(db, o); });
afterAll(() => db.close());

describe("the demo on a trial installation", () => {
  it("leaves a database alone as soon as it holds an account or a record", async () => {
    await db.query("update receipts set doc = jsonb_set(doc, '{lot}', '\"KEPT\"') where id = 'R-0401'");
    expect(await seedDemoIfEmpty(db, o)).toBeNull();
    expect((await db.query<{ lot: string }>("select doc->>'lot' as lot from receipts where id = 'R-0401'")).rows[0]!.lot).toBe("KEPT");

    // accounts alone are enough: a lab that has only created its people so far is not a trial
    await db.query("truncate receipts cascade");
    expect(await seedDemoIfEmpty(db, o)).toBeNull();
    expect(await count("receipts")).toBe(0);
  });

  it("fills a database that holds nothing, with the demo's accounts, records and archive", async () => {
    await db.query("truncate users, receipts cascade");
    const loaded = await seedDemoIfEmpty(db, o);
    expect(loaded?.receipts).toBe(50);
    expect(loaded?.accounts).toContain("fhaddad");
    expect(await count("users")).toBe(8);
    expect(await count("archive_index")).toBe(55);
    // once loaded, a restart loads nothing again
    expect(await seedDemoIfEmpty(db, o)).toBeNull();
  });
});
