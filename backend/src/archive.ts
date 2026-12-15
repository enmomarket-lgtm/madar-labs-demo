/**
 * The archive of years. Every record of the three systems has one line in `archive_index`, written in the same transaction as the record,
 * with the same functions the demo uses to build its rows. The archive, the search box and the reports ask that table:
 * the database filters, sorts and counts, and a screen is sent the page it shows, never every record there is.
 *
 * The line keeps the record twice where it matters: as the lab sees it, and as the warehouse, the quality officer and Purchasing may.
 */
import { ARCHIVE_MAX, existingRow, GROUPS, KINDS, newRow, peopleOf, rawRow, SORT_KEYS, STAGES, type ArchivePage, type ArchiveQuery, type ArchiveRow, type Filter, type Kind, type SortKey } from "../../src/domain/archive";
import { countStates, countWeeks, NC_MAX, type Report, type ReportQuery } from "../../src/domain/reports";
import { everFailed } from "../../src/domain/rules";
import { normalize } from "../../src/domain/text";
import type { Development, Project, ReceiptState } from "../../src/domain/types";
import type { Db, Q, Row } from "./db";
import { fail } from "./errors";
import { present, type ReceiptDoc } from "./present";
import { body, list, oneOf, text } from "./validate";

/** Raised when the shape of a line changes: at the next start every line is written again. */
const INDEX_VERSION = "1";

const stagePos = (row: ArchiveRow) => STAGES[row.kind].indexOf(row.stage);

async function write(c: Q, row: ArchiveRow, out: ArchiveRow | null, extra: { chemists?: string[]; failed?: string[] } = {}) {
  const raw = row.kind === "raw" ? row : null;
  await c.query(
    `insert into archive_index (kind, id, date, name, name_key, who, who_key, people, chemists, sub, lot, supplier, supplier_id, material_id, versions, text,
       state, grp, stage, stage_pos, out_state, out_grp, out_stage, out_stage_pos, failed)
     values ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9::text[], $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25::text[])
     on conflict (kind, id) do update set date = excluded.date, name = excluded.name, name_key = excluded.name_key, who = excluded.who, who_key = excluded.who_key,
       people = excluded.people, chemists = excluded.chemists, sub = excluded.sub, lot = excluded.lot, supplier = excluded.supplier, supplier_id = excluded.supplier_id,
       material_id = excluded.material_id, versions = excluded.versions, text = excluded.text, state = excluded.state, grp = excluded.grp, stage = excluded.stage,
       stage_pos = excluded.stage_pos, out_state = excluded.out_state, out_grp = excluded.out_grp, out_stage = excluded.out_stage, out_stage_pos = excluded.out_stage_pos, failed = excluded.failed`,
    [
      row.kind, row.id, row.date, row.name, normalize(row.name), row.who, normalize(row.who), peopleOf(row).filter(Boolean), extra.chemists ?? [],
      row.kind === "existing" ? "" : row.sub, raw?.lot ?? "", raw?.supplier ?? "", raw?.supplierId ?? "", raw?.materialId ?? "", row.kind === "existing" ? row.versions : 0, normalize(row.text ?? ""),
      row.kind === "raw" ? row.state : row.status, row.group, row.stage, stagePos(row),
      out && out.kind === "raw" ? out.state : null, out?.group ?? null, out?.stage ?? null, out ? stagePos(out) : null, extra.failed ?? [],
    ]);
}

/** Called by every write of a receipt. */
export async function indexReceipt(c: Q, r: ReceiptDoc) {
  const people = [...(r.ids.assignedTo ?? []), r.ids.takenBy, r.ids.chemist].filter((id): id is string => !!id);
  // one after the other: inside a transaction there is one connection, and it answers one question at a time
  const { rows: [s] } = await c.query<{ name: string }>("select name from suppliers where id = $1", [r.supplierId]);
  const { rows: users } = people.length ? await c.query<{ id: string; name: string }>("select id, name from users where id = any($1::uuid[])", [people]) : { rows: [] };
  const supplier = s?.name ?? "", names = new Map(users.map((u) => [u.id, u.name]));
  // the two views come from the one place that decides who sees what: a line can never say more than the receipt itself would
  const lab = present(r, "mgr", names), out = present(r, "wh", names);
  await write(c, rawRow(lab, supplier), rawRow(out, supplier), { chemists: lab.chemist ? [lab.chemist] : lab.assigned?.to ?? [], failed: everFailed(lab) });
}
/** A person was renamed: the lines of the samples they hold carry the new name. */
export async function reindexPerson(c: Q, uid: string): Promise<number> {
  const { rows } = await c.query("select doc from receipts where chemist_id = $1 or $1 = any(assigned_ids)", [uid]);
  for (const x of rows) await indexReceipt(c, x.doc as ReceiptDoc);
  return rows.length;
}
/** Development files stay inside the lab: they have no line for anyone else. */
export const indexDevelopment = (c: Q, d: Development) => write(c, existingRow(d), null);
export const indexProject = (c: Q, p: Project) => write(c, newRow(p), null);

/** Writes every line again. Needed after a person was renamed (their name is on the lines), and when the lines change shape. */
export async function reindexAll(db: Db): Promise<number> {
  return db.tx(async (c) => {
    await c.query("delete from archive_index");
    const receipts = await c.query("select doc from receipts"), developments = await c.query("select doc from developments"), projects = await c.query("select doc from projects");
    for (const x of receipts.rows) await indexReceipt(c, x.doc as ReceiptDoc);
    for (const x of developments.rows) await indexDevelopment(c, x.doc as Development);
    for (const x of projects.rows) await indexProject(c, x.doc as Project);
    await c.query("insert into meta (key, value) values ('archive_index', $1) on conflict (key) do update set value = excluded.value", [INDEX_VERSION]);
    return receipts.rows.length + developments.rows.length + projects.rows.length;
  });
}

/** At every start: a database that came from an older version, or lines of an older shape, are brought up to date. */
export async function ensureIndex(db: Db): Promise<number> {
  const { rows: [x] } = await db.query<{ version: string | null; lines: number; records: number }>(
    `select (select value from meta where key = 'archive_index') as version, (select count(*) from archive_index)::int as lines,
            ((select count(*) from receipts) + (select count(*) from developments) + (select count(*) from projects))::int as records`);
  return x.version === INDEX_VERSION && x.lines === x.records ? 0 : reindexAll(db);
}

/* ---------- reading what a screen sent ---------- */

const instant = (x: unknown, field: string) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.floor(x) : fail("invalid", `${field} must be an instant`));
const count = (x: unknown, max: number) => Math.min(max, Math.max(1, Math.floor(Number(x)) || 1));

export function archiveQuery(x: unknown): ArchiveQuery {
  const b = body(x), f = body(b.filter), s = body(b.sort);
  const module = f.module ? oneOf(f.module, "module", KINDS) : "";
  const filter: Filter = {
    q: text(f.q, "q", 200), period: "all", module, stage: text(f.stage, "stage", 20),
    supplier: text(f.supplier, "supplier", 64), material: text(f.material, "material", 64), state: f.state ? oneOf(f.state, "state", GROUPS) : "", chemist: text(f.chemist, "chemist", 80),
  };
  const kinds = list(b.kinds ?? KINDS, "kinds", 3).map((k) => oneOf(k, "kinds", KINDS));
  return { filter, since: instant(b.since ?? 0, "since"), sort: { key: oneOf(s.key, "sort", SORT_KEYS), dir: s.dir === 1 ? 1 : -1 }, kinds: KINDS.every((k) => kinds.includes(k)) ? kinds : KINDS, limit: count(b.limit, ARCHIVE_MAX) };
}

export function reportQuery(x: unknown): ReportQuery {
  const b = body(x), weeks = list(b.weeks, "weeks", 9).map((w) => instant(w, "weeks"));
  if (weeks.length !== 9 || weeks.some((w, i) => i > 0 && w <= weeks[i - 1])) fail("invalid", "weeks must be nine instants in order");
  return { since: instant(b.since, "since"), weeks, limit: count(b.limit, NC_MAX) };
}

/* ---------- asking the index ---------- */

const toRow = (x: Row, lab: boolean): ArchiveRow => {
  const base = { id: x.id as string, date: Number(x.date), name: x.name as string, who: x.who as string, stage: (lab ? x.stage : x.out_stage) as string, group: (lab ? x.grp : x.out_grp) as ArchiveRow["group"] };
  if (x.kind === "raw") return { ...base, kind: "raw", state: lab ? x.state : x.out_state, supplierId: x.supplier_id, materialId: x.material_id, sub: x.sub, lot: x.lot, supplier: x.supplier };
  if (x.kind === "existing") return { ...base, kind: "existing", status: x.state, versions: x.versions };
  return { ...base, kind: "new", status: x.state, sub: x.sub };
};

/** `lab` says which of the two views the person gets. Everything else is the question as the screen asked it. */
/** A record's number for sorting: R-9999 before R-10000, as `numKey` does in the screens. */
const NUM_KEY = "coalesce(regexp_replace(id, '[0-9]+$', '') || lpad(substring(id from '[0-9]+$'), 12, '0'), id)";

export async function searchArchive(db: Q, lab: boolean, q: ArchiveQuery): Promise<ArchivePage> {
  const f = q.filter, values: unknown[] = [], where: string[] = [];
  const add = (sql: string, value: unknown) => { values.push(value); where.push(`(${sql.replaceAll("?", "$" + values.length)})`); };
  const col = lab ? { state: "state", grp: "grp", stage: "stage", pos: "stage_pos" } : { state: "out_state", grp: "out_grp", stage: "out_stage", pos: "out_stage_pos" };
  if (!lab) where.push("(out_state is not null)");
  if (q.since > 0) add("date >= ?", q.since);
  if (f.module) add("kind = ?", f.module);
  if (f.stage) add(`${col.stage} = ?`, f.stage);
  if (f.state) add(`${col.grp} = ?`, f.state);
  if (f.supplier) add("kind = 'raw' and supplier_id = ?", f.supplier);
  if (f.material) add("kind = 'raw' and material_id = ?", f.material);
  if (f.chemist) add("? = any(people)", f.chemist);
  const words = normalize(f.q.trim());
  // % and _ are letters here, not wildcards
  if (words) add("text like ? escape '\\'", `%${words.replace(/[\\%_]/g, "\\$&")}%`);
  const filter = where.length ? "where " + where.join(" and ") : "";

  const { rows: [{ n: total }] } = await db.query<{ n: number }>(`select count(*)::int as n from archive_index ${filter}`, values);
  const order: Record<Exclude<SortKey, "module">, string> = { date: "date", num: `${NUM_KEY} collate "C"`, name: 'name_key collate "C"', stage: col.pos, who: 'who_key collate "C"', state: `${col.grp} collate "C"` };
  const page = [...values];
  let by: string;
  // the systems in the order of their names in the reader's language
  if (q.sort.key === "module") { page.push(q.kinds satisfies Kind[]); by = `array_position($${page.length}::text[], kind)`; } else by = order[q.sort.key];
  page.push(q.limit);
  const { rows } = await db.query(`select * from archive_index ${filter} order by ${by} ${q.sort.dir === 1 ? "asc" : "desc"}, date desc, id collate "C" desc limit $${page.length}`, page);
  const { rows: chemists } = await db.query<{ name: string }>("select distinct c as name from archive_index, unnest(chemists) as c order by 1");
  return { rows: rows.map((x) => toRow(x, lab)), total, chemists: chemists.map((x) => x.name) };
}

/**
 * The figures of the materials summary. The lab's list of non-conformities is every receipt with a result outside the standard, with the tests that failed.
 * Outside the lab it is the deliveries they were told were rejected or accepted with a concession, without the tests.
 */
export async function report(db: Q, lab: boolean, q: ReportQuery): Promise<Report> {
  const state = lab ? "state" : "out_state";
  const [period, weeks] = await Promise.all([
    db.query<{ state: ReceiptState; n: number }>(`select ${state} as state, count(*)::int as n from archive_index where kind = 'raw' and date >= $1 group by 1`, [q.since]),
    db.query<{ date: number; state: ReceiptState }>(`select date, ${state} as state from archive_index where kind = 'raw' and date >= $1 and date < $2`, [q.weeks[0], q.weeks[8]]),
  ]);
  const counts = countStates(period.rows.flatMap((x) => Array.from({ length: x.n }, () => x.state)));
  const out: Report = { ...counts, weeks: countWeeks(weeks.rows.map((x) => ({ at: Number(x.date), state: x.state })), q.weeks), ncRows: [], ncTotal: 0 };
  const failed = `kind = 'raw' and date >= $1 and ${lab ? "cardinality(failed) > 0" : "out_state in ('rejected', 'concession')"}`;
  const [{ rows: [{ n }] }, { rows }] = await Promise.all([
    db.query<{ n: number }>(`select count(*)::int as n from archive_index where ${failed}`, [q.since]),
    db.query(`select id, name, date, supplier_id, ${state} as state, failed from archive_index where ${failed} order by date desc, id collate "C" desc limit $2`, [q.since, q.limit]),
  ]);
  return { ...out, ncTotal: n, ncRows: rows.map((x) => ({ id: x.id, name: x.name, createdAt: Number(x.date), supplierId: x.supplier_id, state: x.state, failed: lab ? x.failed : [] })) };
}
