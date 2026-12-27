/** The archive's list: one row shape for the three systems and the lab samples, with its filters and sorting (ARC-01…08). Pure functions, no React. */
import { evaluate, supplierOf, wantsNewSample } from "@/domain/rules";
import type { Development, DevStatus, Material, Project, Receipt, ReceiptState, Role, Supplier } from "@/domain/types";
import { normalize } from "@/lib/format";

const DAY = 864e5;

export type Kind = "raw" | "samples" | "existing" | "new";
export const KINDS: Kind[] = ["raw", "samples", "existing", "new"];

/** The stages a record of each system can be in, in order. */
export const STAGES: Record<Kind, string[]> = {
  raw: ["check", "coding", "distribute", "take", "tests", "trials", "decision", "approval", "result"],
  samples: ["triage", "distribute", "take", "tests", "trials", "decision", "approval", "library", "result"],
  existing: ["testing", "decision", "result"],
  new: ["research", "materials", "trials", "decision", "result"],
};
const RAW_STAGE: Partial<Record<ReceiptState, string>> = { triage: "triage", library: "library", coding: "coding", approval: "approval", check: "check", distribute: "distribute", take: "take", testing: "tests", trials: "trials", decision: "decision" };
/** Whose turn it is while a record waits for a role and not for a named person. From the sample receipt on, it is with its chemists. */
const TURN: Partial<Record<ReceiptState, Role>> = { triage: "manager", coding: "manager", check: "qc", distribute: "deputy", decision: "manager", approval: "manager" };

/** One status filter serves the three systems: "accepted" also means an approved file. */
export type StatusGroup = "open" | "decision" | "accepted" | "concession" | "rejected" | "stopped" | "library";
export const GROUPS: StatusGroup[] = ["open", "decision", "accepted", "concession", "rejected", "stopped", "library"];
const GROUP_OF: Record<ReceiptState | DevStatus, StatusGroup> = {
  triage: "open", coding: "open", library: "library", approval: "decision", check: "open", distribute: "open", take: "open", testing: "open", trials: "open", decision: "decision",
  accepted: "accepted", approved: "accepted", concession: "concession", rejected: "rejected", stopped: "stopped",
};

export type Period = "all" | "today" | "7" | "30";
export const PERIODS: Period[] = ["all", "today", "7", "30"];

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
  /** Who has the record now, by name. Empty while it waits for a role: then `role` says which. On a closed record, who worked on it. */
  who: string;
  role?: Role;
  /** The chemists the record was given to, or the one who took it; the owner of a file. What the chemist filter looks in. */
  chemists: string[];
  stage: string;
  group: StatusGroup;
  /** What the search box looks in. Never a test result. */
  text: string;
}
export type ArchiveRow =
  | (RowBase & { kind: "raw" | "samples"; state: ReceiptState; supplierId: string; materialId: string; sub: string; /** a problem found in production after it was accepted */ used: boolean })
  | (RowBase & { kind: "existing"; status: DevStatus; versions: number })
  | (RowBase & { kind: "new"; status: DevStatus; sub: string });

const fileStage = (status: DevStatus, working: string) => (status === "decision" ? "decision" : status !== "testing" ? "result" : working);
/** A file is with its chemist, and with the lab manager while it waits for his decision. */
const fileTurn = (x: { status: DevStatus; owner: string }): Pick<RowBase, "who" | "role" | "chemists"> => ({ who: x.status === "decision" ? "" : x.owner, ...(x.status === "decision" ? { role: "manager" as const } : {}), chemists: [x.owner] });

export function buildRows(receipts: Receipt[], developments: Development[], projects: Project[], suppliers: Supplier[], materials: Material[] = []): ArchiveRow[] {
  const raw = receipts.map((r): ArchiveRow => {
    const state = evaluate(r).state, sup = supplierOf(r, suppliers), m = materials.find((x) => x.id === r.materialId);
    // a new sample asked for by the lab manager is the quality officer's to take, though the record stands at the bench
    const chemists = r.chemist ? [r.chemist] : r.assigned?.to ?? [], role = wantsNewSample(r) ? "qc" : TURN[state];
    return {
      kind: r.kind === "sample" ? "samples" : "raw", id: r.id, date: r.createdAt, name: r.name, who: role ? "" : chemists.join(", ") || r.registeredBy, ...(role ? { role } : {}), chemists, state, group: GROUP_OF[state], stage: RAW_STAGE[state] ?? "result",
      supplierId: r.supplierId, materialId: r.materialId, sub: [sup, r.maker, r.origin, r.lot, `${r.qty} ${r.unit}`].filter(Boolean).join(" · "), used: r.remarks.length > 0,
      text: `${r.id} ${r.order} ${r.name} ${m ? `${m.code} ${m.house} ${m.name}` : ""} ${r.trade} ${r.lot} ${sup} ${r.maker} ${r.origin} ${r.application ?? ""} ${r.kind === "sample" ? r.obs : ""} ${r.remarks.map((x) => x.text).join(" ")}`,
    };
  });
  const existing = developments.map((d): ArchiveRow => ({
    kind: "existing", id: d.id, date: d.createdAt, name: d.name, ...fileTurn(d), status: d.status, group: GROUP_OF[d.status], stage: fileStage(d.status, "testing"),
    versions: d.versions.length, text: `${d.id} ${d.name} ${d.owner} ${d.versions.map((v) => v.code).join(" ")}`,
  }));
  const fresh = projects.map((p): ArchiveRow => ({
    kind: "new", id: p.id, date: p.createdAt, name: p.name, ...fileTurn(p), status: p.status, group: GROUP_OF[p.status],
    stage: fileStage(p.status, p.materials.length ? (p.trials.length ? "trials" : "materials") : "research"),
    sub: p.requester, text: `${p.id} ${p.name} ${p.owner} ${p.trials.map((v) => v.code).join(" ")}`,
  }));
  return [...raw, ...existing, ...fresh];
}

export function filterRows(rows: ArchiveRow[], f: Filter, now = Date.now()): ArchiveRow[] {
  const q = normalize(f.q.trim());
  const since = f.period === "today" ? new Date(now).setHours(0, 0, 0, 0) : f.period === "all" ? 0 : now - Number(f.period) * DAY;
  return rows.filter((r) =>
    r.date >= since && (!f.module || r.kind === f.module) && (!f.stage || r.stage === f.stage) && (!f.state || r.group === f.state) &&
    (!f.supplier || (r.kind === "raw" && r.supplierId === f.supplier)) && (!f.material || (r.kind === "raw" && r.materialId === f.material)) &&
    (!f.chemist || r.chemists.includes(f.chemist)) && (!q || normalize(r.text).includes(q)));
}

export function sortRows(rows: ArchiveRow[], sort: Sort, moduleLabel: (kind: Kind) => string, whoLabel: (r: ArchiveRow) => string = (r) => r.who): ArchiveRow[] {
  const value: Record<SortKey, (r: ArchiveRow) => string | number> = {
    date: (r) => r.date, num: (r) => r.id, name: (r) => r.name, module: (r) => moduleLabel(r.kind),
    stage: (r) => STAGES[r.kind].indexOf(r.stage), who: whoLabel, state: (r) => r.group,
  };
  const of = value[sort.key];
  return rows.slice().sort((a, b) => {
    const x = of(a), y = of(b);
    return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y), "fr")) * sort.dir;
  });
}

/** The address of a record's own page. */
export const recordPath = (r: Pick<ArchiveRow, "kind" | "id">) => (r.kind === "raw" ? `/raw/work/${r.id}` : r.kind === "samples" ? `/raw/samples/${r.id}` : `/${r.kind}/${r.id}`);

/* ---------- the filters live in the address, so a filtered view can be reloaded or sent to someone ---------- */
const FILTER_KEYS = Object.keys(blankFilter()) as (keyof Filter)[];
const oneOf = <T extends string>(list: readonly T[], x: string | null, fallback: T): T => (list.includes(x as T) ? (x as T) : fallback);

/** Reads the filters from the address. A value that makes no sense is ignored, as if it were not there. */
export function readFilter(params: URLSearchParams): Filter {
  const module = oneOf<Kind | "">(KINDS, params.get("module"), "");
  const stage = params.get("stage") ?? "", raw = module === "raw";
  return {
    q: params.get("q") ?? "",
    period: oneOf(PERIODS, params.get("period"), "all"),
    module,
    stage: module && STAGES[module].includes(stage) ? stage : "",
    state: oneOf<StatusGroup | "">(GROUPS, params.get("state"), ""),
    // these two only exist for raw materials
    supplier: raw ? params.get("supplier") ?? "" : "",
    material: raw ? params.get("material") ?? "" : "",
    // a delivery, a sample and a file all have their chemist
    chemist: params.get("chemist") ?? "",
  };
}
export function readSort(params: URLSearchParams): Sort {
  const key = oneOf(SORT_KEYS, params.get("sort"), DEFAULT_SORT.key);
  const dir = params.get("dir");
  return { key, dir: dir === "asc" ? 1 : dir === "desc" ? -1 : key === "date" ? -1 : 1 };
}
/** Writes filters and order into the address; anything else already there (the language, for one) is kept. */
export function writeAddress(params: URLSearchParams, f: Filter, sort: Sort): URLSearchParams {
  const next = new URLSearchParams(params), blank = blankFilter();
  FILTER_KEYS.forEach((k) => { if (f[k] !== blank[k]) next.set(k, f[k]); else next.delete(k); });
  if (sort.key === DEFAULT_SORT.key && sort.dir === DEFAULT_SORT.dir) { next.delete("sort"); next.delete("dir"); }
  else { next.set("sort", sort.key); next.set("dir", sort.dir === 1 ? "asc" : "desc"); }
  return next;
}
