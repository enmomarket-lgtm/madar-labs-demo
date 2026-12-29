import { dataset, NOT_KEPT } from "./dataset";
import { createHttpApi } from "./http-api";
import type { LabApi } from "./lab-api";
import { createLabList } from "./lab-list";
import { createMockApi, type MockOptions } from "./mock-api";

const storage = (() => { try { return window.localStorage; } catch { return null; } })();

/**
 * True when the screens talk to a real server: people sign in, and the records live in its database.
 * Chosen at build time (`npm run dev:live`, `npm run build:live`). Otherwise the data is kept in this browser by the stand-in.
 */
export const LIVE = import.meta.env.VITE_API === "http";

/** The lab's own list has a place of its own in the browser, and what is entered on it is kept from day to day. A change of the stored shape needs a new number here. */
export const LAB_LIST: MockOptions = {
  seed: () => createLabList(), key: "madar-labs-db-lab-v1", lasting: true,
  // the list is the lab manager's to see and to complete: a first visit opens as that person, not on three empty work lists
  first: "mgr", userKey: "madar-labs-user-lab-v1",
  onNotKept: () => window.dispatchEvent(new Event(NOT_KEPT)),
};

/** The one place that decides where data comes from. Nothing outside `src/api` imports it: the screens use the hooks. */
export const api: LabApi = LIVE ? createHttpApi() : createMockApi({ storage, latency: import.meta.env.MODE === "test" ? 0 : 90, ...(dataset === "lab" ? LAB_LIST : {}) });
