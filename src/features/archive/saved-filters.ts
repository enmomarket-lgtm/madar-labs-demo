/** Saved archive filters. They belong to this browser, not to the lab's data: nothing here goes through the API. */
import { blankFilter, readFilter, type Filter } from "./archive-rows";

export interface SavedFilter {
  /** A wording key, for the two filters every browser starts with. */
  key?: string;
  /** The name built when a person saves their own filter. */
  name?: string;
  f: Filter;
}

const KEY = "madar-labs-archive-filters-v1";

const starters = (): SavedFilter[] => [
  { key: "g.seedDecision", f: { ...blankFilter(), state: "decision" } },
  { key: "g.seedRejected", f: { ...blankFilter(), module: "raw", state: "rejected", period: "30" } },
];

const isSaved = (x: unknown): x is SavedFilter => {
  if (!x || typeof x !== "object") return false;
  const s = x as Partial<SavedFilter>;
  return !!s.f && typeof s.f === "object" && (typeof s.key === "string" || typeof s.name === "string");
};

export function loadSavedFilters(): SavedFilter[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return starters();
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return starters();
    // stored text is checked like an address: a missing or odd field becomes "no filter"
    return list.filter(isSaved).map((s) => ({ key: s.key, name: s.name, f: readFilter(new URLSearchParams(Object.entries(s.f).filter((e): e is [string, string] => typeof e[1] === "string"))) }));
  } catch {
    return starters(); // storage blocked or unreadable: the page still works
  }
}

export function storeSavedFilters(list: SavedFilter[]): void {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode or full storage: kept for this visit only */ }
}
