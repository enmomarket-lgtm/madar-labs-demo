/** Suppliers, materials with their standards, the lists the screens pick from, and the files of the two development systems. */
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Lookups } from "../../src/api/lab-api";
import { seesResults } from "../../src/domain/queues";
import { formulaTotal } from "../../src/domain/rules";
import type { Development, DevStatus, FileDecision, Material, Project, Supplier, TestSpec } from "../../src/domain/types";
import { indexDevelopment, indexProject } from "./archive";
import { actor, only, type Actor, type Deps } from "./auth";
import { audit, type Q, type Row } from "./db";
import { fail } from "./errors";
import { announce } from "./events";
import { body, bool, list, need, numOrNull, oneOf, text, type Body } from "./validate";

type ById = { Params: { id: string } };

const uid = (p: string) => p + randomBytes(6).toString("base64url");
/** "Océane" and "oceane" are the same name. */
export const nameKey = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const toSupplier = (s: Row): Supplier => ({ id: s.id, name: s.name, origin: s.origin });
export const toMaterial = (m: Row): Material => ({ id: m.id, code: m.code, name: m.name, unit: m.unit, kind: m.kind, suppliers: m.supplier_ids, tests: m.tests, prod: m.prod, stab: m.stab, updated: new Date(m.updated_at).getTime() });

const CLOSED: DevStatus[] = ["approved", "rejected", "stopped"];
const STATUSES: DevStatus[] = ["testing", "decision", ...CLOSED];

function testsInput(x: unknown): TestSpec[] {
  const seen = new Set<string>(), names = new Set<string>();
  return list(x, "tests", 80).map((raw) => {
    const t = body(raw), type = oneOf(t.type, "type", ["min", "max", "range", "text"] as const);
    const id = text(t.id, "test id", 40) || uid("t"), name = need(t.name, "test name", 120);
    if (seen.has(id)) fail("invalid", "Two tests share an id");
    if (names.has(nameKey(name))) fail("invalid", `The test "${name}" is listed twice`);
    seen.add(id); names.add(nameKey(name));
    const min = type === "min" || type === "range" ? numOrNull(t.min, "min") : null, max = type === "max" || type === "range" ? numOrNull(t.max, "max") : null;
    if ((type === "min" || type === "range") && min == null) fail("invalid", `${name}: a minimum is required`);
    if ((type === "max" || type === "range") && max == null) fail("invalid", `${name}: a maximum is required`);
    if (type === "range" && min! >= max!) fail("invalid", `${name}: the minimum must be below the maximum`);
    return { id, name, unit: text(t.unit, "unit", 20).trim(), type, min, max, text: type === "text" ? text(t.text, "text", 300) : "" };
  });
}

/** The share of each component in a formula: a percentage, never below 0 or above 100, so no total can be made up. */
const shares = (x: unknown, field: string) => Object.fromEntries(Object.entries(body(x ?? {})).slice(0, 80).map(([k, v]) => {
  const n = v === "" || v == null ? 0 : Number(v);
  return [text(k, field, 120), Number.isFinite(n) && n >= 0 && n <= 100 ? n : fail("invalid", `${field}: a share between 0 and 100`)];
}));
const textMap = (x: unknown, field: string) => Object.fromEntries(Object.entries(body(x ?? {})).slice(0, 80).map(([k, v]) => [text(k, field, 120), text(v, field, 300)]));

/**
 * A save is built on the version of the file its screen showed. If a colleague saved it since, this save would erase their
 * change: it is refused, and the screen shows the file as it now is. One's own quick saves, one after the other, are not refused.
 */
function unchangedSince(b: Body, row: Row, a: Actor) {
  // a save that does not say which version it was built on could erase anything: it is refused
  if (b.version == null || !Number.isInteger(Number(b.version))) fail("invalid", "version: the version this save is built on");
  if (Number(b.version) !== row.version && row.saved_by !== a.uid) fail("conflict", "changed_since");
}

/** Only the lab manager decides on a file; the server writes who and when. */
function decided<K extends FileDecision["kind"]>(b: Body, old: { status: DevStatus; decision?: FileDecision }, a: Actor, now: number, kinds: readonly K[]): { status: DevStatus; decision?: FileDecision } {
  if (CLOSED.includes(old.status)) return fail("invalid", "This file is closed");
  const status = oneOf(b.status, "status", STATUSES);
  if (!CLOSED.includes(status)) return { status };
  only(a, "mgr");
  const d = body(b.decision), kind = oneOf(d.kind, "decision", kinds), why = text(d.why, "why", 1000).trim();
  if (kind !== "approve" && !why) fail("invalid", "A rejection or a stop needs a written reason");
  if (status !== (kind === "approve" ? "approved" : kind === "reject" ? "rejected" : "stopped")) fail("invalid", "Status and decision do not match");
  return { status, decision: { kind, why, by: a.name, at: now } };
}

export function registerCatalogRoutes(app: FastifyInstance, { db, config }: Deps) {
  const lab = (req: { actor: Actor | null }) => { const a = actor(req); return seesResults(a.role) ? a : fail("forbidden", "Development files stay inside the lab"); };
  const history = (c: Q, m: Material, a: Actor) => c.query("insert into material_history (material_id, saved_by, doc) values ($1, $2, $3::jsonb)", [m.id, a.uid, JSON.stringify(m)]);

  app.get("/api/lookups", async (req): Promise<Lookups> => {
    const inside = seesResults(actor(req).role);
    const [chemists, departments] = await Promise.all([
      db.query<{ name: string }>("select name from users where role = 'chem' and active order by lower(name)"),
      db.query<{ name: string }>("select name from departments order by position, name"),
    ]);
    // where production trials run is the lab's business
    return { chemists: chemists.rows.map((x) => x.name), departments: inside ? departments.rows.map((x) => x.name) : [] };
  });

  /* ---------- suppliers ---------- */
  app.get("/api/suppliers", async (req) => { actor(req); return (await db.query("select * from suppliers order by created_at, name")).rows.map(toSupplier); });

  app.post("/api/suppliers", async (req) => {
    const a = actor(req); only(a, "mgr");
    const name = need(body(req.body).name, "name", 120);
    // a supplier typed again, with or without its accents, is the one already there
    const { rows: [s] } = await db.query(
      `with new as (insert into suppliers (id, name, name_key) values ($1, $2, $3) on conflict (name_key) do nothing returning *)
       select * from new union all select * from suppliers where name_key = $3 limit 1`, [uid("s"), name, nameKey(name)]);
    await audit(db, a, "supplier.add", s.id, { name: s.name });
    await announce(db, "catalog");
    return toSupplier(s);
  });

  /* ---------- materials and their standards (lab manager only) ---------- */
  app.get("/api/materials", async (req) => {
    const inside = seesResults(actor(req).role), all = (await db.query("select * from materials order by created_at, code")).rows.map(toMaterial);
    // the standards stay inside the lab: outside it a material is its name, its suppliers, and how many tests it has
    return inside ? all : all.map((m) => ({ ...m, tests: [], testCount: m.tests.length, prod: false, stab: false }));
  });

  app.post("/api/materials", async (req) => {
    const a = actor(req); only(a, "mgr");
    const name = need(body(req.body).name, "name", 120);
    return db.tx(async (c) => {
      await c.query("lock table materials in share row exclusive mode");
      const { rows: [{ n }] } = await c.query<{ n: number }>("select coalesce(max(nullif(regexp_replace(code, '\\D', '', 'g'), '')::int), 0) + 1 as n from materials");
      const { rows: [row] } = await c.query("insert into materials (id, code, name, updated_at) values ($1, $2, $3, $4) returning *", [uid("m"), "MP-" + String(n).padStart(4, "0"), name, new Date(config.now())]);
      const m = toMaterial(row);
      await history(c, m, a);
      await audit(c, a, "material.create", m.id, { code: m.code, name });
      await announce(c, "catalog");
      return m;
    });
  });

  app.put<ById>("/api/materials/:id", async (req) => {
    const a = actor(req); only(a, "mgr");
    const b = body(req.body);
    return db.tx(async (c) => {
      const { rows: [old] } = await c.query("select * from materials where id = $1 for update", [req.params.id]);
      if (!old) return fail("not_found");
      const suppliers = [...new Set(list(b.suppliers, "suppliers", 100).map((x) => text(x, "supplier", 64)))];
      const { rows: [{ n }] } = await c.query<{ n: number }>("select count(*)::int as n from suppliers where id = any($1::text[])", [suppliers]);
      if (n !== suppliers.length) fail("invalid", "Unknown supplier");
      // receipts already registered keep the standards they were registered with: they hold their own copy
      const { rows: [row] } = await c.query(
        "update materials set name = $2, unit = $3, kind = $4, supplier_ids = $5::text[], tests = $6::jsonb, prod = $7, stab = $8, updated_at = $9 where id = $1 returning *",
        [old.id, need(b.name, "name", 120), text(b.unit, "unit", 16).trim() || "kg", oneOf(b.kind, "kind", ["raw", "compound"] as const), suppliers, JSON.stringify(testsInput(b.tests)), bool(b.prod, "prod"), bool(b.stab, "stab"), new Date(config.now())]);
      const m = toMaterial(row);
      await history(c, m, a);
      await audit(c, a, "material.save", m.id, { name: m.name, tests: m.tests.length });
      await announce(c, "catalog");
      return m;
    });
  });

  /* ---------- development of existing products: formulas stay inside the lab ---------- */
  app.get("/api/developments", async (req) => {
    if (!seesResults(actor(req).role)) return [];
    return (await db.query("select doc, version from developments order by (doc->>'createdAt')::bigint desc")).rows.map((x) => ({ ...(x.doc as Development), version: x.version as number }));
  });

  // A file is opened by the lab manager or the deputy, who hand work out, and belongs to the chemist they name. It starts
  // from the formula in production (V00), which is never changed afterwards: each change is a new version beside it.
  app.post("/api/developments", async (req) => {
    const a = lab(req), b = body(req.body);
    only(a, "mgr", "dep");
    const name = need(b.name, "name", 160), base = need(b.base, "base", 300), note = need(b.note, "note", 2000), owner = need(b.owner, "owner", 120);
    const parts = shares(b.parts, "component"), results = textMap(b.results, "property");
    if (!Object.keys(parts).length || Object.keys(parts).some((k) => !k.trim())) fail("invalid", "component: each component of the formula in production, with its name");
    if (formulaTotal({ parts }) !== 100) fail("invalid", "component: the formula in production adds up to 100 %");
    if (!Object.keys(results).length || Object.keys(results).some((k) => !k.trim())) fail("invalid", "property: at least one property to compare the versions on");
    return db.tx(async (c) => {
      const { rows: [chemist] } = await c.query<{ name: string }>("select name from users where role = 'chem' and active and name = $1", [owner]);
      if (!chemist) return fail("invalid", "owner: one of the lab's chemists");
      await c.query("lock table developments in share row exclusive mode");
      const { rows: [{ n }] } = await c.query<{ n: number }>("select coalesce(max(nullif(regexp_replace(id, '\\D', '', 'g'), '')::int), 0) + 1 as n from developments");
      const at = config.now();
      const d: Development = { id: "DEV-" + String(n).padStart(3, "0"), name, base, owner: chemist.name, status: "testing", createdAt: at, note,
        versions: [{ code: "V00", note: "Formule de référence", parts, results, createdAt: at }] };
      // json, not jsonb: the components stay in the order they were written (migration 011)
      await c.query("insert into developments (id, doc, saved_by) values ($1, $2::json, $3)", [d.id, JSON.stringify(d), a.uid]);
      await indexDevelopment(c, d);
      await announce(c, "catalog");
      await audit(c, a, "development.open", d.id, { name, owner: chemist.name });
      return { ...d, version: 1 };
    });
  });

  app.put<ById>("/api/developments/:id", async (req) => {
    const a = lab(req), b = body(req.body);
    return db.tx(async (c) => {
      const { rows: [row] } = await c.query("select doc, version, saved_by from developments where id = $1 for update", [req.params.id]);
      if (!row) return fail("not_found");
      const old = row.doc as Development;
      unchangedSince(b, row, a);
      const versions = list(b.versions, "versions", 80).map((raw) => { const v = body(raw); return { code: need(v.code, "code", 20), note: text(v.note, "note", 500), parts: shares(v.parts, "component"), results: textMap(v.results, "result"), createdAt: 0 }; });
      // when each version was first saved is written by the server: kept for the versions it knew, now for new ones
      const first = new Map(old.versions.map((v) => [v.code, v.createdAt]));
      for (const v of versions) v.createdAt = first.get(v.code) ?? config.now();
      const next: Development = { id: old.id, name: need(b.name, "name", 160), base: text(b.base, "base", 300), owner: old.owner, createdAt: old.createdAt, note: text(b.note, "note", 2000), versions, ...decided(b, old, a, config.now(), ["approve", "reject"] as const) };
      // the version it replaces is kept: a formula or a result typed over can always be found again
      await c.query("insert into development_history (development_id, version, doc, replaced_by) values ($1, $2, $3::json, $4)", [old.id, row.version, JSON.stringify(old), a.uid]);
      const { rows: [{ version }] } = await c.query<{ version: number }>(
        "update developments set doc = $2::json, version = version + 1, saved_by = $3, updated_at = now() where id = $1 returning version", [old.id, JSON.stringify(next), a.uid]);
      await indexDevelopment(c, next);
      await announce(c, "catalog");
      await audit(c, a, "development.save", old.id, { status: next.status, versions: versions.length, version });
      return { ...next, version };
    });
  });

  /* ---------- new products ---------- */
  app.get("/api/projects", async (req) => {
    if (!seesResults(actor(req).role)) return [];
    return (await db.query("select doc, version from projects order by (doc->>'createdAt')::bigint desc")).rows.map((x) => ({ ...(x.doc as Project), version: x.version as number }));
  });

  app.post("/api/projects", async (req) => {
    const a = lab(req), b = body(req.body);
    const name = need(b.name, "name", 160), requester = need(b.requester, "requester", 120), brief = need(b.brief, "brief", 4000);
    return db.tx(async (c) => {
      await c.query("lock table projects in share row exclusive mode");
      const { rows: [{ n }] } = await c.query<{ n: number }>("select coalesce(max(nullif(regexp_replace(id, '\\D', '', 'g'), '')::int), 0) + 1 as n from projects");
      const p: Project = { id: "PRJ-" + String(n).padStart(3, "0"), name, requester, owner: a.name, status: "testing", stage: 1, createdAt: config.now(), brief, research: "", materials: [], trials: [] };
      await c.query("insert into projects (id, doc, saved_by) values ($1, $2::jsonb, $3)", [p.id, JSON.stringify(p), a.uid]);
      await indexProject(c, p);
      await announce(c, "catalog");
      await audit(c, a, "project.create", p.id, { name });
      return { ...p, version: 1 };
    });
  });

  app.put<ById>("/api/projects/:id", async (req) => {
    const a = lab(req), b = body(req.body);
    return db.tx(async (c) => {
      const { rows: [row] } = await c.query("select doc, version, saved_by from projects where id = $1 for update", [req.params.id]);
      if (!row) return fail("not_found");
      const old = row.doc as Project;
      unchangedSince(b, row, a);
      const trials = list(b.trials, "trials", 80).map((raw) => { const v = body(raw); return { code: need(v.code, "code", 20), note: text(v.note, "note", 500), result: text(v.result, "result", 500) }; });
      const next: Project = {
        id: old.id, name: need(b.name, "name", 160), requester: old.requester, owner: old.owner, createdAt: old.createdAt,
        stage: Math.min(6, Math.max(1, Math.round(Number(b.stage)) || old.stage)), brief: text(b.brief, "brief", 4000), research: text(b.research, "research", 4000),
        materials: list(b.materials, "materials", 100).map((x) => text(x, "material", 64)), trials, ...decided(b, old, a, config.now(), ["approve", "reject", "stop"] as const),
      };
      await c.query("insert into project_history (project_id, version, doc, replaced_by) values ($1, $2, $3::jsonb, $4)", [old.id, row.version, JSON.stringify(old), a.uid]);
      const { rows: [{ version }] } = await c.query<{ version: number }>(
        "update projects set doc = $2::jsonb, version = version + 1, saved_by = $3, updated_at = now() where id = $1 returning version", [old.id, JSON.stringify(next), a.uid]);
      await indexProject(c, next);
      await announce(c, "catalog");
      await audit(c, a, "project.save", old.id, { status: next.status, stage: next.stage, version });
      return { ...next, version };
    });
  });
}
