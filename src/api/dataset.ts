/* Which starting data the browser-only trial shows. A real server has its own data: then there is nothing to choose. */

/** "lab": the lab's own list of materials and suppliers, and nothing else. "demo": the invented story used to show the program. */
export type Dataset = "demo" | "lab";

const KEY = "madar-labs-data";
const isDataset = (x: unknown): x is Dataset => x === "demo" || x === "lab";
type Kept = Pick<Storage, "getItem" | "setItem">;

/** Asked for in the address (`?data=lab`), else the one last chosen in this browser, else the default. What the address asks for is remembered. */
export function readDataset(search: string, storage: Kept | null, fallback: Dataset): Dataset {
  const asked = new URLSearchParams(search).get("data");
  try {
    if (isDataset(asked)) storage?.setItem(KEY, asked);
    else { const kept = storage?.getItem(KEY); if (isDataset(kept)) return kept; }
  } catch { /* storage closed: nothing is remembered */ }
  return isDataset(asked) ? asked : fallback;
}

const storage = (() => { try { return window.localStorage; } catch { return null; } })();
// tests are written against the invented story; a build can ask for it too (VITE_DATA=demo)
export const defaultDataset = (mode: string, asked: string | undefined): Dataset => (asked === "demo" || mode === "test" ? "demo" : "lab");
const first = defaultDataset(import.meta.env.MODE, import.meta.env.VITE_DATA as string | undefined);

/** Said to the window when the browser does not keep what is entered on the lab's list. */
export const NOT_KEPT = "madar-labs-not-kept";

/** The data this page was opened with. Null with a real server. */
export const dataset: Dataset | null = import.meta.env.VITE_API === "http" ? null : readDataset(window.location.search, storage, first);
/** Invented rows, such as the simulated Excel files, are offered only beside invented data: never mixed into the lab's own. */
export const invented = dataset === "demo";

/** Shows the other data. It is remembered, and the program opens again at its first screen: a record of one set does not exist in the other. */
export function showDataset(next: Dataset) {
  let kept = true;
  try { storage?.setItem(KEY, next); } catch { kept = false; }
  window.location.assign(import.meta.env.BASE_URL + (kept && storage ? "" : "?data=" + next));
}
