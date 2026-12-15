/**
 * The archive's list: one row shape for the three systems, with its filters and sorting (ARC-01…08). Pure functions, no React.
 * The demo runs them in the browser over everything; the server builds the same rows once per record and lets the database filter them.
 */
import { evaluate } from "./rules";
import { normalize } from "./text";
import type { Development, DevStatus, Project, Receipt, ReceiptState, Supplier } from "./types";

const DAY = 864e5;

export type Kind = "raw" | "existing" | "new";
export const KINDS: Kind[] = ["raw", "existing", "new"];

/** The stages a record of each system can be in, in order. */
export const STAGES: Record<Kind, string[]> = {
  raw: ["check", "distribute", "take", "tests", "trials", "decision", "result"],
  existing: ["testing", "decision", "result"],
  new: ["research", "materials", "trials", "decision", "result"],
};
const RAW_STAGE: Partial<Record<ReceiptState, string>> = { check: "check", distribute: "distribute", take: "take", testing: "tests", trials: "trials", decision: "decision" };

/** One status filter serves the three systems: "accepted" also means an approved file. */
export type StatusGroup = "open" | "decision" | "accepted" | "concession" | "rejected" | "stopped";
export const GROUPS: StatusGroup[] = ["open", "decision", "accepted", "concession", "rejected", "stopped"];
const GROUP_OF: Record<ReceiptState | DevStatus, StatusGroup> = {
  check: "open", distribute: "open", take: "open", testing: "open", trials: "open", decision: "decision",
  accepted: "accepted", approved: "accepted", concession: "concession", rejected: "rejected", stopped: "stopped",
};

export type Period = "all" | "today" | "7" | "30";
export const PERIODS: Period[] = ["all", "today", "7", "30"];
/** Where a period starts: midnight for today, otherwise a number of days before now. Worked out where the reader's clock is. */
export const sinceOf = (period: Period, now = Date.now()) => (period === "today" ? new Date(now).setHours(0, 0, 0, 0) : period === "all" ? 0 : now - Number(period) * DAY);

export interface Filter {
  q: string;
  period: Period;
  module: Kind | "";
  stage: string;
  supplier: string;
  material: string;
  state: StatusGroup | "";
  chemist: string;
}
export const blankFilter = (): Filter => ({ q: "", period: "all", module: "", stage: "", supplier: "", material: "", state: "", chemist: "" });
export const isFiltered = (f: Filter) => { const blank = blankFilter(); return (Object.keys(blank) as (keyof Filter)[]).some((k) => f[k] !== blank[k]); };

export type SortKey = "date" | "num" | "name" | "module" | "stage" | "who" | "state";
export const SORT_KEYS: SortKey[] = ["date", "num", "name", "module", "stage", "who", "state"];
export interface Sort {
  key: SortKey;
  dir: 1 | -1;
}
export const DEFAULT_SORT: Sort = { key: "date", dir: -1 };
/** The same column again turns the order round; a new column starts A to Z, dates newest first. */
export const nextSort = (now: Sort, key: SortKey): Sort => (now.key === key ? { key, dir: now.dir === 1 ? -1 : 1 } : { key, dir: key === "date" ? -1 : 1 });

interface RowBase {
  id: string;
  date: number;
  name: string;
  who: string;
  stage: string;
  group: StatusGroup;
  /** What the search box looks in. Never a test result. Kept by whoever holds the list; the server does not send it. */
  text?: string;
}
export type ArchiveRow =
  | (RowBase & { kind: "raw"; state: ReceiptState; supplierId: string; materialId: string; sub: string; lot: string; supplier: string })
  | (RowBase & { kind: "existing"; status: DevStatus; versions: number })
  | (RowBase & { kind: "new"; status: DevStatus; sub: string });

const fileStage = (status: DevStatus, working: string) => (status === "decision" ? "decision" : status !== "testing" ? "result" : working);

/** A receipt as one line of the archive. The state is the one the receipt shows to whoever it was prepared for. */
export function rawRow(r: Receipt, supplier: string): ArchiveRow {
  const state = evaluate(r).state;
  return {
    kind: "raw", id: r.id, date: r.createdAt, name: r.name, who: r.chemist || r.assigned?.to.join(", ") || r.registeredBy, state, group: GROUP_OF[state], stage: RAW_STAGE[state] ?? "result",
    supplierId: r.supplierId, materialId: r.materialId, sub: [supplier, r.lot, `${r.qty} ${r.unit}`].filter(Boolean).join(" · "), lot: r.lot, supplier,
    text: `${r.id} ${r.name} ${r.lot} ${supplier} ${r.application ?? ""}`,
  };
}
export const existingRow = (d: Development): ArchiveRow => ({
  kind: "existing", id: d.id, date: d.createdAt, name: d.name, who: d.owner, status: d.status, group: GROUP_OF[d.status], stage: fileStage(d.status, "testing"),
  versions: d.versions.length, text: `${d.id} ${d.name} ${d.owner} ${d.versions.map((v) => v.code).join(" ")}`,
});
export const newRow = (p: Project): ArchiveRow => ({
  kind: "new", id: p.id, date: p.createdAt, name: p.name, who: p.owner, status: p.status, group: GROUP_OF[p.status],
  stage: fileStage(p.status, p.materials.length ? (p.trials.length ? "trials" : "materials") : "research"),
  sub: p.requester, text: `${p.id} ${p.name} ${p.owner} ${p.trials.map((v) => v.code).join(" ")}`,
});

export function buildRows(receipts: Receipt[], developments: Development[], projects: Project[], suppliers: Supplier[]): ArchiveRow[] {
  const supplierName = (id: string) => suppliers.find((s) => s.id === id)?.name ?? "";
  return [...receipts.map((r) => rawRow(r, supplierName(r.supplierId))), ...developments.map(existingRow), ...projects.map(newRow)];
}

/** A sample not taken yet is listed under the chemists it was given to, so they can be chosen in the filter too. */
export const peopleOf = (r: Pick<ArchiveRow, "who">) => r.who.split(", ");
export const chemistsOf = (receipts: Receipt[]) => [...new Set(receipts.flatMap((r) => (r.chemist ? [r.chemist] : r.assigned?.to ?? [])))].sort();

export function filterRows(rows: ArchiveRow[], f: Filter, since: number): ArchiveRow[] {
  const q = normalize(f.q.trim());
  return rows.filter((r) =>
    r.date >= since && (!f.module || r.kind === f.module) && (!f.stage || r.stage === f.stage) && (!f.state || r.group === f.state) &&
    (!f.supplier || (r.kind === "raw" && r.supplierId === f.supplier)) && (!f.material || (r.kind === "raw" && r.materialId === f.material)) &&
    (!f.chemist || peopleOf(r).includes(f.chemist)) && (!q || normalize(r.text ?? "").includes(q)));
}

/** `kinds` is the three systems in the order of their names in the reader's language: sorting by system follows it. */
/** A record's number for sorting: R-9999 comes before R-10000. The server sorts the same way. */
export const numKey = (id: string) => id.replace(/\d+$/, (d) => d.padStart(12, "0"));

export function sortRows(rows: ArchiveRow[], sort: Sort, kinds: Kind[]): ArchiveRow[] {
  const value: Record<SortKey, (r: ArchiveRow) => string | number> = {
    date: (r) => r.date, num: (r) => numKey(r.id), name: (r) => r.name, module: (r) => kinds.indexOf(r.kind),
    stage: (r) => STAGES[r.kind].indexOf(r.stage), who: (r) => r.who, state: (r) => r.group,
  };
  const of = value[sort.key];
  return rows.slice().sort((a, b) => {
    const x = of(a), y = of(b);
    return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "fr")) * sort.dir;
  });
}

/* ---------- asking for a page of the archive ---------- */

/** The most rows one request may ask for: an export, never a screen. */
export const ARCHIVE_MAX = 5000;

export interface ArchiveQuery {
  filter: Filter;
  /** The start of the filter's period, as an instant. */
  since: number;
  sort: Sort;
  /** The systems, in the order of their names in the reader's language. */
  kinds: Kind[];
  /** How many rows, from the first. "Show more" asks again for a longer list. */
  limit: number;
}

export interface ArchivePage {
  rows: ArchiveRow[];
  /** How many records match, shown or not. */
  total: number;
  /** The chemists who appear on a receipt: the choices of that filter. */
  chemists: string[];
}

/** One page, from every row a person may see. This is the whole of the demo's archive; the server asks its database instead. */
export function queryRows(all: ArchiveRow[], q: ArchiveQuery, chemists: string[]): ArchivePage {
  const rows = sortRows(filterRows(all, q.filter, q.since), q.sort, q.kinds);
  return { rows: rows.slice(0, Math.min(Math.max(1, q.limit), ARCHIVE_MAX)).map((r) => ({ ...r, text: undefined })), total: rows.length, chemists };
}
