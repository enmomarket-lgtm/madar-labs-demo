/** The archive screen's own helpers: where a record opens, and how the filters live in the address. The rows and their filters are in the domain. */
import { blankFilter, DEFAULT_SORT, GROUPS, KINDS, PERIODS, SORT_KEYS, STAGES, type ArchiveRow, type Filter, type Kind, type Sort, type StatusGroup } from "@/domain/archive";

export * from "@/domain/archive";

/** The address of a record's own page. */
export const recordPath = (r: Pick<ArchiveRow, "kind" | "id">) => (r.kind === "raw" ? `/raw/work/${r.id}` : `/${r.kind}/${r.id}`);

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
    // these three only exist for raw materials
    supplier: raw ? params.get("supplier") ?? "" : "",
    material: raw ? params.get("material") ?? "" : "",
    chemist: raw ? params.get("chemist") ?? "" : "",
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
