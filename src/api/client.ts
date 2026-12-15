import { createHttpApi } from "./http-api";
import type { LabApi } from "./lab-api";
import { createMockApi } from "./mock-api";

const storage = (() => { try { return window.localStorage; } catch { return null; } })();

/**
 * True when the screens talk to the real server: people sign in, and the records live in its database.
 * Chosen at build time (`npm run dev:live`, `npm run build:live`). Otherwise this is the browser-only demo with invented data.
 */
export const LIVE = import.meta.env.VITE_API === "http";

/** The one place that decides where data comes from. */
export const api: LabApi = LIVE ? createHttpApi() : createMockApi({ storage, latency: import.meta.env.MODE === "test" ? 0 : 90 });
