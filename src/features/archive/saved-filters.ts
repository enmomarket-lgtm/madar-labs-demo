/**
 * Saved archive filters. They stay in this browser, not in the lab's data: nothing here goes through the API.
 * Each person has their own list, so on a computer the lab shares, one person's filters are not the next one's.
 */
import { blankFilter, readFilter, type Filter } from "./archive-rows";

export interface SavedFilter {
  /** A wording key, for the two filters every browser starts with. */
  key?: string;
  /** The name built when a person saves their own filter. */
  name?: string;
  f: Filter;
}

const KEY = "madar-labs-archive-filters-v2";
/** The account with a server; the role in the demo, where one browser plays every role. */
const keyOf = (who: string) => `${KEY}:${who}`;

const starters = (): SavedFilter[] => [
  { key: "g.seedDecision", f: { ...blankFilter(), state: "decision" } },
  { key: "g.seedRejected", f: { ...blankFilter(), module: "raw", state: "rejected", period: "30" } },
];

const isSaved = (x: unknown): x is SavedFilter => {
  if (!x || typeof x !== "object") return false;
  const s = x as Partial<SavedFilter>;
  return !!s.f && typeof s.f === "object" && (typeof s.key === "string" || typeof s.name === "string");
};

export function loadSavedFilters(who: string): SavedFilter[] {
  try {
    const raw = localStorage.getItem(keyOf(who));
    if (raw === null) return starters();
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return starters();
    // stored text is checked like an address: a missing or odd field becomes "no filter"
    return list.filter(isSaved).map((s) => ({ key: s.key, name: s.name, f: readFilter(new URLSearchParams(Object.entries(s.f).filter((e): e is [string, string] => typeof e[1] === "string"))) }));
  } catch {
    return starters(); // storage blocked or unreadable: the page still works
  }
}

export function storeSavedFilters(who: string, list: SavedFilter[]): void {
  try { localStorage.setItem(keyOf(who), JSON.stringify(list)); } catch { /* private mode or full storage: kept for this visit only */ }
}
