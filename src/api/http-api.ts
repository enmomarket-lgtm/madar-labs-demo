/**
 * LabApi over HTTP: the second implementation of the same interface, for a real server.
 * Who acts is never sent: the server reads it from the session, and answers with what that person may see.
 * Every route is listed in docs/BACKEND.md; that page and this file change together.
 */
import type { Development, Expected, Material, Notice, Person, Project, Receipt, Supplier } from "@/domain/types";
import { ApiError, type ApiErrorCode, type LabApi, type Lookups, type SetResultOutcome } from "./lab-api";

type Method = "GET" | "POST" | "PUT" | "PATCH";

export interface HttpOptions {
  /** Where the server answers. By default `/api` beside the pages. */
  base?: string;
  /** For tests: what sends the request. */
  fetch?: typeof fetch;
  /** For tests: what opens the stream of changes. Without one (an old browser), nothing is watched. */
  events?: (url: string) => Pick<EventSource, "close" | "onmessage">;
}

/** What a status means when the server's answer does not say it itself (a proxy's error page). */
const BY_STATUS: Record<number, ApiErrorCode> = { 400: "invalid", 401: "unauthorized", 403: "forbidden", 404: "not_found", 409: "conflict", 422: "invalid", 429: "too_many", 502: "network", 503: "network", 504: "network" };
const CODES: ApiErrorCode[] = ["forbidden", "not_found", "invalid", "nothing_to_undo", "unauthorized", "conflict", "too_many", "network", "server"];

const seg = encodeURIComponent;
const receipt = (id: string) => `/receipts/${seg(id)}`;

export function createHttpApi(options: HttpOptions = {}): LabApi {
  const base = options.base ?? import.meta.env.BASE_URL.replace(/\/$/, "") + "/api";
  const send = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const events = options.events ?? (typeof EventSource === "undefined" ? null : (url: string) => new EventSource(url));

  async function request<T>(method: Method, path: string, payload?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await send(base + path, {
        method,
        // the session travels in a cookie of this site only
        credentials: "same-origin",
        // the server refuses a change without the first header, which a page of another site cannot add
        headers: { "X-Requested-With": "madar", ...(payload === undefined ? {} : { "Content-Type": "application/json" }) },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
    } catch {
      throw new ApiError("network", "The server cannot be reached");
    }
    if (res.ok) {
      if (res.status === 204) return undefined as T;
      // a page that is not the server's own answer (a proxy's, a hotel's sign-in page) must not be taken for data
      try { return (await res.json()) as T; } catch { throw new ApiError("server", "The answer could not be read"); }
    }
    let code: ApiErrorCode = BY_STATUS[res.status] ?? (res.status >= 500 ? "server" : "invalid"), message = res.statusText;
    try {
      const answer = (await res.json()) as { error?: { code?: string; message?: string } };
      if (CODES.includes(answer.error?.code as ApiErrorCode)) code = answer.error!.code as ApiErrorCode;
      message = answer.error?.message ?? message;
    } catch { /* not our server's answer: the status says enough */ }
    throw new ApiError(code, message);
  }
  const get = <T,>(path: string) => request<T>("GET", path);
  // every change carries a body, even an empty one, so the server always reads JSON
  const post = <T,>(path: string, payload: unknown = {}) => request<T>("POST", path, payload);
  const put = <T,>(path: string, payload: unknown = {}) => request<T>("PUT", path, payload);
  const patch = <T,>(path: string, payload: unknown = {}) => request<T>("PATCH", path, payload);

  return {
    me: async () => (await get<{ user: Person | null }>("/auth/me")).user,
    signIn: async (input) => {
      const { user } = await post<{ user: Person | null }>("/auth/login", input);
      // a server that asks for a second step (a code) needs its own screen: this client has none yet
      if (!user) throw new ApiError("forbidden", "A second sign-in step is needed");
      return user;
    },
    signOut: async () => { await post("/auth/logout"); },
    // the accounts are real: nobody is chosen from a list
    listDemoPeople: async () => [],
    listLookups: () => get<Lookups>("/lookups"),
    watch: (onChange) => {
      if (!events) return () => undefined;
      const source = events(base + "/events");
      // only the kind of change travels ("receipts", "catalog"), never a record: what a person may see is asked for again
      source.onmessage = (e) => onChange(String(e.data));
      return () => source.close();
    },

    listSuppliers: () => get<Supplier[]>("/suppliers"),
    listMaterials: () => get<Material[]>("/materials"),
    createMaterial: (_actor, init) => post<Material>("/materials", init),
    saveMaterial: (_actor, material) => put<Material>(`/materials/${seg(material.id)}`, material),
    addSupplier: (_actor, name) => post<Supplier>("/suppliers", { name }),

    listReceipts: () => get<Receipt[]>("/receipts"),
    registerReceipt: (_actor, input) => post<Receipt>("/receipts", input),
    correctReceipt: (_actor, id, input) => put<Receipt>(receipt(id), input),
    approveSupplier: (_actor, id) => post<Receipt>(`${receipt(id)}/supplier/approve`),
    registerSample: (_actor, input) => post<Receipt>("/samples", input),
    triageSample: (_actor, id, input) => post<Receipt>(`${receipt(id)}/triage`, input),
    saveSample: (_actor, id, change) => patch<Receipt>(`${receipt(id)}/sample`, change),
    codeMaterial: (_actor, id, materialId) => post<Receipt>(`${receipt(id)}/material`, { materialId }),
    checkQuality: (_actor, id, input) => post<Receipt>(`${receipt(id)}/check`, input),
    assignSample: (_actor, id, chemists, allLots) => post<Receipt>(`${receipt(id)}/assign`, { chemists, allLots: !!allLots }),
    takeSample: (_actor, id, code) => post<Receipt>(`${receipt(id)}/take`, { code }),
    setResult: (_actor, id, testId, field, value) => put<SetResultOutcome>(`${receipt(id)}/results/${seg(testId)}`, { field, value }),
    saveObservation: (_actor, id, text, testId) => put<Receipt>(`${receipt(id)}/observation`, { text, ...(testId ? { testId } : {}) }),
    takeNewSample: (_actor, id) => post<Receipt>(`${receipt(id)}/new-sample`),
    saveTrials: (_actor, id, extras) => put<Receipt>(`${receipt(id)}/trials`, extras),
    finishTrials: (_actor, id) => post<Receipt>(`${receipt(id)}/trials/finish`),
    approve: (_actor, id) => post<Receipt>(`${receipt(id)}/approve`),
    decide: (_actor, id, kind, why) => post<Receipt>(`${receipt(id)}/decision`, { kind, why }),
    attachCoa: (_actor, id, file) => post<Receipt>(`${receipt(id)}/coa`, { file }),
    addRemark: (_actor, id, text) => post<Receipt>(`${receipt(id)}/remarks`, { text }),
    undo: (_actor, id) => post<Receipt>(`${receipt(id)}/undo`),
    canUndo: async (_actor, id) => (await get<{ can: boolean }>(`${receipt(id)}/can-undo`)).can,

    listExpected: () => get<Expected[]>("/expected"),
    importExpected: async (_actor, rows) => (await post<{ added: number }>("/expected/import", { rows })).added,

    listNotices: () => get<Notice[]>("/notices"),
    markNoticeRead: async (id) => { await post(`/notices/${seg(id)}/read`); },

    listDevelopments: () => get<Development[]>("/developments"),
    saveDevelopment: (_actor, development) => put<Development>(`/developments/${seg(development.id)}`, development),
    listProjects: () => get<Project[]>("/projects"),
    createProject: (_actor, input) => post<Project>("/projects", input),
    saveProject: (_actor, project) => put<Project>(`/projects/${seg(project.id)}`, project),

    // the records are real: there is no first data to go back to
    reset: async () => undefined,
  };
}
