import { createHttpApi } from "./http-api";
import type { LabApi } from "./lab-api";
import { createMockApi } from "./mock-api";

const storage = (() => { try { return window.localStorage; } catch { return null; } })();

/**
 * True when the screens talk to a real server: people sign in, and the records live in its database.
 * Chosen at build time (`npm run dev:live`, `npm run build:live`). Otherwise the data is kept in this browser by the stand-in.
 */
export const LIVE = import.meta.env.VITE_API === "http";

/** The one place that decides where data comes from. Nothing outside `src/api` imports it: the screens use the hooks. */
export const api: LabApi = LIVE ? createHttpApi() : createMockApi({ storage, latency: import.meta.env.MODE === "test" ? 0 : 90 });
