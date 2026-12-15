/** The archive, the search box and the reports ask the database. Here its answers are held against the screens' own rules, record by record. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { ReceiptHints } from "../../src/api/lab-api";
import { blankFilter, buildRows, chemistsOf, DEFAULT_SORT, KINDS, queryRows, SORT_KEYS, STAGES, type ArchivePage, type ArchiveQuery, type Filter } from "../../src/domain/archive";
import { buildReport, periodStart, REPORT_PERIODS, weekStarts, type Report } from "../../src/domain/reports";
import type { Development, Project, Receipt, Supplier } from "../../src/domain/types";
import { START, start } from "./harness";

let lab: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { lab = await start(); });
beforeEach(() => lab.reset());
afterAll(() => lab.stop());

const question = (filter: Partial<Filter> = {}, more: Partial<ArchiveQuery> = {}): ArchiveQuery => ({ filter: { ...blankFilter(), ...filter }, since: 0, sort: DEFAULT_SORT, kinds: [...KINDS], limit: 12, ...more });
const ask = async (who: string, filter: Partial<Filter> = {}, more: Partial<ArchiveQuery> = {}) => (await (await lab.as(who)).post<ArchivePage>("/api/archive/search", question(filter, more))).body;
const ids = (page: ArchivePage) => page.rows.map((r) => r.id);
/** What the demo would answer, from everything the manager is sent. */
async function expected(filter: Partial<Filter>, more: Partial<ArchiveQuery> = {}) {
  const mgr = await lab.as("fhaddad");
  const [receipts, developments, projects, suppliers] = await Promise.all([mgr.get<Receipt[]>("/api/receipts"), mgr.get<Development[]>("/api/developments"), mgr.get<Project[]>("/api/projects"), mgr.get<Supplier[]>("/api/suppliers")]);
  return queryRows(buildRows(receipts.body, developments.body, projects.body, suppliers.body), question(filter, more), chemistsOf(receipts.body));
}

describe("the archive", () => {
  it("lists the records of the three systems, newest first, a page at a time", async () => {
    const first = await ask("fhaddad");
    expect(first.total).toBe(55);
    expect(first.rows).toHaveLength(12);
    expect(first.rows[0]).toMatchObject({ kind: "raw", id: "R-0415", name: "Parfum citron vert", group: "open" });
    expect(first.rows.map((r) => r.date)).toEqual(first.rows.map((r) => r.date).sort((a, b) => b - a));
    expect(first.chemists).toEqual(expect.arrayContaining(["A. Diop", "S. Fall"]));
    // "show more" asks again for a longer page: the first rows are the same ones
    const more = await ask("fhaddad", {}, { limit: 24 });
    expect(more.rows).toHaveLength(24);
    expect(ids(more).slice(0, 12)).toEqual(ids(first));
    // what the search looks in stays where the records are kept
    expect(JSON.stringify(more)).not.toContain('"text"');
  });

  it("answers every filter as the screens' own rules would", async () => {
    const citric = (await (await lab.as("fhaddad")).receipt("R-0411")).materialId;
    const filters: Partial<Filter>[] = [
      {}, { module: "raw" }, { module: "existing" }, { module: "new" }, { state: "open" }, { state: "decision" }, { state: "accepted" }, { state: "rejected" }, { state: "concession" }, { state: "stopped" }, { q: "si-2609-07" }, { q: "  MALI " }, { q: "océane" }, { q: "oceane" },
      { q: "r-041" }, { q: "100%_" }, { module: "raw", chemist: "S. Fall", state: "open" }, { chemist: "A. Diop" }, { supplier: "atlas" }, { material: citric }, { module: "raw", stage: "result" },
      { module: "new", stage: "trials" }, { module: "existing", stage: "testing" }, { module: "raw", stage: "tests" }, { module: "raw", stage: "decision" }, { q: "zzzz" },
    ];
    for (const filter of filters) {
      const [got, want] = [await ask("fhaddad", filter, { limit: 5000 }), await expected(filter, { limit: 5000 })];
      expect(got.total, JSON.stringify(filter)).toBe(want.total);
      expect(ids(got).sort(), JSON.stringify(filter)).toEqual(ids(want).sort());
      expect(got.chemists).toEqual(want.chemists);
    }
    // the period is an instant the screen works out on its own clock
    const month = { since: START - 30 * 864e5, limit: 5000 };
    expect(ids(await ask("fhaddad", {}, month)).sort()).toEqual(ids(await expected({}, month)).sort());
    expect((await ask("fhaddad", { q: "si-2609-07" })).rows[0]).toMatchObject({ id: "R-0411", lot: "SI-2609-07", state: "decision", name: "Acide citrique monohydraté" });
    expect((await ask("fhaddad", { module: "raw", chemist: "S. Fall", state: "open" })).rows.find((r) => r.id === "R-0413")).toMatchObject({ who: "A. Diop, S. Fall" });
  });

  it("sorts on every column, both ways, and always the same way", async () => {
    const all = await expected({}, { limit: 5000 });
    for (const key of SORT_KEYS) for (const dir of [1, -1] as const) {
      const got = await ask("fhaddad", {}, { sort: { key, dir }, limit: 5000 });
      expect(got.rows).toHaveLength(55);
      const value = (r: ArchivePage["rows"][number]) => (key === "date" ? r.date : key === "module" ? KINDS.indexOf(r.kind) : key === "stage" ? STAGES[r.kind].indexOf(r.stage) : key === "num" ? r.id : key === "state" ? r.group : "");
      // names are compared without accents or capitals, so only their order as a whole is held against the screens' rules
      if (key !== "name" && key !== "who") for (let i = 1; i < got.rows.length; i++) {
        const [a, b] = [value(got.rows[i - 1]), value(got.rows[i])];
        expect(a === b || (a < b ? 1 : -1) === dir, `${key} ${dir} at ${i}: ${a} then ${b}`).toBe(true);
      }
      expect(ids(got).slice().sort()).toEqual(ids(all).slice().sort());
      expect(ids(await ask("fhaddad", {}, { sort: { key, dir }, limit: 5000 }))).toEqual(ids(got));
    }
    // the receipt numbers are in the same order as the screens put them
    expect(ids(await ask("fhaddad", {}, { sort: { key: "num", dir: 1 }, limit: 5000 }))).toEqual(ids(await expected({}, { sort: { key: "num", dir: 1 }, limit: 5000 })));
    // sorting by system follows the names of the systems in the reader's language
    expect((await ask("fhaddad", {}, { sort: { key: "module", dir: 1 }, kinds: ["new", "existing", "raw"] })).rows[0].kind).toBe("new");
    expect((await ask("fhaddad", {}, { sort: { key: "name", dir: 1 }, limit: 1 })).rows[0].name).toBe("Acide citrique monohydraté");
  });

  it("gives nobody outside the lab a development file, a failure or a decision that was not passed on", async () => {
    await (await lab.as("fhaddad")).post("/api/receipts/R-0411/decision", { kind: "reject", why: "Hors norme." });
    for (const who of ["ksow", "mndiaye", "rgueye"]) {
      const all = await ask(who, {}, { limit: 5000 });
      expect(all.total).toBe(50);
      expect(all.rows.every((r) => r.kind === "raw")).toBe(true);
      // rejected a moment ago, and the lab can still take it back: outside, the sample is in the lab
      expect(all.rows.find((r) => r.id === "R-0411")).toMatchObject({ state: "testing", group: "open", stage: "tests" });
      expect((await ask(who, { module: "existing" })).total).toBe(0);
      expect((await ask(who, { q: "DEV-014" })).total).toBe(0);
      expect((await ask(who, { state: "decision" })).total).toBe(0);
      expect((await ask(who, { module: "raw", stage: "decision" })).total).toBe(0);
      expect((await ask(who, { state: "open" })).rows.some((r) => r.id === "R-0411")).toBe(true);
    }
    expect((await ask("fhaddad", { q: "R-0411" })).rows[0]).toMatchObject({ state: "rejected", group: "rejected" });
    await lab.release();
    expect((await ask("ksow", { q: "R-0411" })).rows[0]).toMatchObject({ state: "rejected", group: "rejected", stage: "result" });
  });

  it("follows every change the moment it is saved", async () => {
    const [wh, mgr] = [await lab.as("ksow"), await lab.as("fhaddad")];
    const made = (await wh.post<Receipt>("/api/receipts", { materialId: "nacl", supplierId: "teranga", qty: "30", unit: "t", lot: "TD-2612-77", order: "", prodDate: "", expDate: "", obs: "", coa: "", kind: "delivery", application: "Usine de Bamako" })).body;
    expect((await ask("fhaddad")).total).toBe(56);
    expect(ids(await ask("ksow", { q: "td-2612-77" }))).toEqual([made.id]);
    expect(ids(await ask("ksow", { q: "bamako" }))).toEqual([made.id]);
    // a new development file, and a person who changes name
    const project = (await mgr.post<Project>("/api/projects", { name: "Lessive liquide concentrée", requester: "Direction commerciale", brief: "Une lessive concentrée pour le marché régional." })).body;
    expect((await ask("fhaddad", { module: "new" })).rows[0]).toMatchObject({ id: project.id, name: "Lessive liquide concentrée", stage: "research" });
    const fall = (await mgr.get<{ uid: string; name: string }[]>("/api/accounts")).body.find((a) => a.name === "S. Fall")!;
    expect((await mgr.patch(`/api/accounts/${fall.uid}`, { name: "S. Fall-Diagne" })).status).toBe(200);
    const renamed = await ask("fhaddad", { module: "raw", chemist: "S. Fall-Diagne", state: "open" });
    expect(renamed.rows.find((r) => r.id === "R-0413")).toMatchObject({ who: "A. Diop, S. Fall-Diagne" });
    expect(renamed.chemists).toContain("S. Fall-Diagne");
    expect((await ask("fhaddad", { chemist: "S. Fall", module: "raw", state: "open" })).total).toBe(0);
  });

  it("refuses a question it cannot read, and anyone not signed in", async () => {
    const mgr = await lab.as("fhaddad");
    expect((await mgr.post("/api/archive/search", { ...question(), sort: { key: "password", dir: 1 } })).status).toBe(400);
    expect((await mgr.post("/api/archive/search", { ...question({ module: "everything" as never }) })).status).toBe(400);
    expect((await mgr.post("/api/archive/search", { ...question(), since: "yesterday" })).status).toBe(400);
    // more than an export may hold is cut to what it may hold
    expect((await mgr.post<ArchivePage>("/api/archive/search", { ...question(), limit: 1e9 })).body.rows).toHaveLength(55);
    expect((await lab.anon("POST", "/api/archive/search", question())).status).toBe(401);
  });
});

describe("the reports", () => {
  const body = (period: (typeof REPORT_PERIODS)[number], limit = 50) => ({ since: periodStart(period, START), weeks: weekStarts(START), limit });

  it("counts every period as the screens' own rules do", async () => {
    const mgr = await lab.as("fhaddad");
    const receipts = (await mgr.get<Receipt[]>("/api/receipts")).body;
    for (const period of REPORT_PERIODS) {
      const got = (await mgr.post<Report>("/api/reports/summary", body(period))).body, want = buildReport(receipts, body(period));
      expect({ ...got, ncRows: got.ncRows.map((r) => ({ ...r, failed: [...r.failed].sort() })) }, period).toEqual({ ...want, ncRows: want.ncRows.map((r) => ({ ...r, failed: [...r.failed].sort() })) });
    }
    const month = (await mgr.post<Report>("/api/reports/summary", body("month"))).body;
    expect(month).toMatchObject({ received: 38, inspected: 32, ok: 23, nc: 9, open: 6 });
    expect(month.weeks).toHaveLength(8);
    expect(month.ncRows.find((r) => r.id === "R-0411")).toMatchObject({ state: "decision", failed: ["Humidité"] });
    // the list is a page too
    const short = (await mgr.post<Report>("/api/reports/summary", body("year", 2))).body;
    expect(short.ncRows).toHaveLength(2);
    expect(short.ncTotal).toBeGreaterThan(2);
  });

  it("tells the warehouse and Purchasing what they were told, and never which test failed", async () => {
    const mgr = await lab.as("fhaddad");
    const before = (await (await lab.as("ksow")).post<Report>("/api/reports/summary", body("month"))).body;
    // a failure the manager has not decided on is, outside the lab, a sample still in the lab
    expect(before.ncRows.some((r) => r.id === "R-0411")).toBe(false);
    expect(before).toMatchObject({ received: 38, open: 7, nc: 8 });
    await mgr.post("/api/receipts/R-0411/decision", { kind: "reject", why: "Hors norme." });
    await lab.release();
    for (const who of ["ksow", "mndiaye", "rgueye"]) {
      const after = (await (await lab.as(who)).post<Report>("/api/reports/summary", body("month"))).body;
      expect(after).toMatchObject({ received: 38, open: 6, nc: 9 });
      expect(after.ncTotal).toBe(after.nc);
      expect(after.ncRows.find((r) => r.id === "R-0411")).toMatchObject({ state: "rejected", failed: [] });
      expect(after.ncRows.every((r) => r.failed.length === 0 && (r.state === "rejected" || r.state === "concession"))).toBe(true);
      expect(JSON.stringify(after)).not.toContain("Humidité");
    }
  });

  it("refuses weeks that are not nine instants in order", async () => {
    const mgr = await lab.as("fhaddad");
    expect((await mgr.post("/api/reports/summary", { ...body("month"), weeks: [1, 2, 3] })).status).toBe(400);
    expect((await mgr.post("/api/reports/summary", { ...body("month"), weeks: weekStarts(START).reverse() })).status).toBe(400);
  });
});

describe("the working list and what lies behind it", () => {
  it("keeps the list to what is on its way and what was finished lately; older records open one at a time", async () => {
    const old = await start({ recentDays: 3 });
    try {
      const mgr = await old.as("fhaddad");
      const list = (await mgr.get<Receipt[]>("/api/receipts")).body;
      // the demo's records are fewer than the sixty the list always keeps
      expect(list).toHaveLength(50);
      await old.db.query("update receipts set done_at = done_at - interval '2 years', created_at = created_at - interval '2 years' where id = 'R-0370'");
      const one = await mgr.receipt("R-0370");
      expect(one).toMatchObject({ id: "R-0370" });
      expect(one.tests.length).toBeGreaterThan(0);
      // the same record, as the warehouse may see it
      expect((await (await old.as("ksow")).receipt("R-0370")).tests).toEqual([]);
      expect((await mgr.get("/api/receipts/R-9999")).status).toBe(404);
    } finally { await old.app.close(); await old.db.close(); }
  });

  it("drops what was finished long ago from the list once there are more than sixty", async () => {
    const wh = await lab.as("ksow");
    // seventy old deliveries, all accepted two years ago
    await lab.db.query(
      `insert into receipts (id, num, material_id, supplier_id, name, lot, state, created_at, done_at, doc)
       select 'R-9' || lpad(n::text, 3, '0'), 9000 + n, material_id, supplier_id, name, 'OLD-' || n, 'accepted', now() - interval '2 years', now() - interval '2 years' + interval '1 day',
              jsonb_set(jsonb_set(doc, '{id}', to_jsonb('R-9' || lpad(n::text, 3, '0'))), '{lot}', to_jsonb('OLD-' || n))
       from receipts, generate_series(1, 70) n where id = 'R-0370'`);
    const list = (await wh.get<Receipt[]>("/api/receipts")).body;
    // the seven on their way, and the sixty finished last: the demo's forty-three and seventeen of the old ones
    expect(list).toHaveLength(67);
    expect(list.filter((r) => r.id.startsWith("R-9"))).toHaveLength(17);
    expect((await wh.receipt("R-9001")).lot).toBe("OLD-1");
  });

  it("tells the form for a new delivery what the earlier ones say, from every record", async () => {
    const [wh, mgr] = [await lab.as("ksow"), await lab.as("fhaddad")];
    const r = await mgr.receipt("R-0411");
    const hints = (await wh.post<ReceiptHints>("/api/receipts/hints", { materialId: r.materialId, supplierId: r.supplierId, lot: " si-2609-07 " })).body;
    expect(hints).toMatchObject({ known: true, duplicate: "R-0411", nextId: "R-0416" });
    expect(hints.last).toMatchObject({ unit: r.unit });
    // another lot of the same material is no duplicate; the same lot from another supplier is not one either
    expect((await wh.post<ReceiptHints>("/api/receipts/hints", { materialId: r.materialId, supplierId: r.supplierId, lot: "SI-2612-01" })).body.duplicate).toBeNull();
    expect((await wh.post<ReceiptHints>("/api/receipts/hints", { materialId: r.materialId, supplierId: "nobody", lot: "SI-2609-07" })).body).toMatchObject({ known: true, duplicate: null, last: null });
    // a material that has never been delivered
    const fresh = (await mgr.post<{ id: string }>("/api/materials", { name: "Glycérine végétale" })).body;
    expect((await mgr.post<ReceiptHints>("/api/receipts/hints", { materialId: fresh.id, supplierId: "atlas", lot: "" })).body).toMatchObject({ known: false, last: null, duplicate: null });
    // the form belongs to those who register
    expect((await (await lab.as("adiop")).post("/api/receipts/hints", { materialId: r.materialId, supplierId: r.supplierId, lot: "" })).status).toBe(403);
  });
});
