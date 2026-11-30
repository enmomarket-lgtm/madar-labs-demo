import type { LabApi } from "./lab-api";
import { createMockApi } from "./mock-api";

const storage = (() => { try { return window.localStorage; } catch { return null; } })();

/** The one place that decides where data comes from. Swap this line for an HTTP client when the back end exists. */
export const api: LabApi = createMockApi({ storage, latency: import.meta.env.MODE === "test" ? 0 : 90 });
