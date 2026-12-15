/** The invented lab of the browser demo, loaded into a real database: to try the product, and for the tests. Never for the live system. */
import { createSeed, DEPARTMENTS } from "../../src/api/seed";
import type { RoleId } from "../../src/domain/types";
import { indexDevelopment, indexProject } from "./archive";
import type { Db } from "./db";
import { hashPassword } from "./passwords";
import type { ReceiptDoc } from "./present";
import { saveReceipt } from "./receipts";
import { nameKey } from "./routes-catalog";

export const DEMO_PEOPLE: { username: string; name: string; role: RoleId; admin?: boolean }[] = [
  { username: "ksow", name: "K. Sow", role: "wh" },
  { username: "mndiaye", name: "M. Ndiaye", role: "qc" },
  { username: "omansour", name: "O. Mansour", role: "dep" },
  { username: "adiop", name: "A. Diop", role: "chem" },
  { username: "sfall", name: "S. Fall", role: "chem" },
  { username: "nkane", name: "N. Kane", role: "chem" },
  { username: "fhaddad", name: "F. Haddad", role: "mgr", admin: true },
  { username: "rgueye", name: "R. Gueye", role: "pur" },
];

const TABLES = "known_devices, recovery_codes, login_challenges, register_keys, mail_outbox, archive_index, files, notice_reads, notices, receipt_undo, receipts, material_history, materials, suppliers, developments, projects, departments, sessions, login_attempts, audit_log, users";

/**
 * For a trial installation on a host with no command line: fills the database with the demo only while it holds
 * no account and no record at all. Never erases anything. Returns what it loaded, or null when it left things alone.
 */
export async function seedDemoIfEmpty(db: Db, o: { now: number; password: string }) {
  const { rows: [{ n }] } = await db.query<{ n: number }>("select (select count(*) from users)::int + (select count(*) from receipts)::int as n");
  return n === 0 ? seedDemo(db, o) : null;
}

/** Empties the database and fills it with the demo. Everything that was there is lost. */
export async function seedDemo(db: Db, { now, password }: { now: number; password: string }) {
  const seed = createSeed(now), hash = await hashPassword(password);
  await db.tx(async (c) => {
    // the trail refuses to be emptied (migration 009); the demo's reset is the one step allowed to, for this transaction only
    await c.query("set local madar.reset = 'on'");
    await c.query(`truncate ${TABLES} restart identity cascade`);
    const ids = new Map<string, string>();
    for (const p of DEMO_PEOPLE) {
      const { rows: [u] } = await c.query<{ id: string }>("insert into users (username, name, role, admin, password_hash) values ($1, $2, $3, $4, $5) returning id", [p.username, p.name, p.role, !!p.admin, hash]);
      ids.set(p.name, u.id);
    }
    // rows keep the order of the demo
    const at = (i: number) => new Date(now - 30 * 864e5 + i * 1000);
    for (const [i, name] of DEPARTMENTS.entries()) await c.query("insert into departments (name, position) values ($1, $2)", [name, i]);
    for (const [i, s] of seed.suppliers.entries()) await c.query("insert into suppliers (id, name, name_key, origin, created_at) values ($1, $2, $3, $4, $5)", [s.id, s.name, nameKey(s.name), s.origin, at(i)]);
    for (const [i, m] of seed.materials.entries()) {
      await c.query("insert into materials (id, code, name, unit, kind, supplier_ids, tests, prod, stab, created_at, updated_at) values ($1, $2, $3, $4, $5, $6::text[], $7::jsonb, $8, $9, $10, $11)",
        [m.id, m.code, m.name, m.unit, m.kind, m.suppliers, JSON.stringify(m.tests), m.prod, m.stab, at(i), new Date(m.updated)]);
    }
    for (const r of seed.receipts) {
      const m = seed.materials.find((x) => x.id === r.materialId)!;
      const team = r.assigned?.to.map((name) => ids.get(name)) ?? [];
      const doc: ReceiptDoc = {
        ...r, trials: r.trials ?? { prod: m.prod, stab: m.stab },
        ids: {
          registeredBy: ids.get(r.registeredBy), qcBy: r.qc ? ids.get(r.qc.by) : undefined, assignedBy: r.assigned ? ids.get(r.assigned.by) : undefined,
          assignedTo: r.assigned && team.every(Boolean) ? (team as string[]) : undefined,
          takenBy: r.taken ? ids.get(r.taken.by) : undefined, chemist: r.taken ? ids.get(r.taken.by) : undefined, decisionBy: r.decision ? ids.get(r.decision.by) : undefined,
        },
      };
      await saveReceipt(c, doc, true);
    }
    for (const n of seed.notifications) {
      // an alert to "the chemist" goes to each chemist the sample was given to
      const team = n.kind === "assigned" ? seed.receipts.find((r) => r.id === n.rid)?.assigned?.to.map((name) => ids.get(name)) ?? [] : [null];
      for (const user of team) await c.query("insert into notices (to_role, to_user, kind, receipt_id, test, value, created_at) values ($1, $2, $3, $4, $5, $6, $7)", [user ? null : n.to, user, n.kind, n.rid, n.args.test ?? "", n.args.value ?? "", new Date(n.t)]);
    }
    for (const d of seed.developments) { await c.query("insert into developments (id, doc) values ($1, $2::json)", [d.id, JSON.stringify(d)]); await indexDevelopment(c, d); }
    for (const p of seed.projects) { await c.query("insert into projects (id, doc) values ($1, $2::jsonb)", [p.id, JSON.stringify(p)]); await indexProject(c, p); }
    await c.query("select setval('receipt_num', $1)", [seed.nextReceipt - 1]);
  });
  return { accounts: DEMO_PEOPLE.map((p) => p.username), receipts: seed.receipts.length };
}
