/**
 * LabApi over HTTP: the second implementation of the same interface, for a real server.
 * Who acts is never sent: the server reads it from the session, and answers with what that person may see.
 * Every route is listed in docs/BACKEND.md; that page and this file change together.
 */
import type { Development, Expected, Material, Notice, Person, Project, Receipt, Supplier } from "@/domain/types";
import { ApiError, STREAM_REFUSED, type ApiErrorCode, type LabApi, type Lookups, type SetResultOutcome } from "./lab-api";

type Method = "GET" | "POST" | "PUT" | "PATCH";

export interface HttpOptions {
  /** Where the server answers. By default `/api` beside the pages. */
  base?: string;
  /** For tests: what sends the request. */
  fetch?: typeof fetch;
  /** For tests: what opens the stream of changes. Without one (an old browser), nothing is watched. */
  events?: (url: string) => Pick<EventSource, "close" | "onmessage" | "onopen" | "onerror" | "readyState" | "addEventListener">;
}

/** A stream the browser has given up on (`EventSource.CLOSED`): it opens a dropped line again by itself, but not one the server refused or closed. */
const GIVEN_UP = 2;
/** How long to wait before such a stream is opened again. */
const REOPEN = 15_000;
/** A stream that is open and delivering (`EventSource.OPEN`). */
const OPEN = 1;
/** The server sends a sign of life (`event: beat`) every 25 seconds. An open stream silent for longer than this tells us nothing. */
const QUIET = 40_000;

// When a person last pressed a key, clicked or touched this page. The screens ask again by themselves now and then; the server
// lets those requests keep a session alive only while someone is at the computer, so a screen left open still signs out.
let lastInput = Date.now(), listening = false;
function listenForInput() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  for (const kind of ["pointerdown", "keydown", "touchstart", "wheel"]) window.addEventListener(kind, () => { lastInput = Date.now(); }, { capture: true, passive: true });
}
const idleSeconds = () => String(Math.max(0, Math.round((Date.now() - lastInput) / 1000)));

/** What a status means when the server's answer does not say it itself (a proxy's error page). */
const BY_STATUS: Record<number, ApiErrorCode> = { 400: "invalid", 401: "unauthorized", 403: "forbidden", 404: "not_found", 409: "conflict", 422: "invalid", 429: "too_many", 502: "network", 503: "network", 504: "network" };
const CODES: ApiErrorCode[] = ["forbidden", "not_found", "invalid", "nothing_to_undo", "unauthorized", "conflict", "too_many", "network", "server"];

const seg = encodeURIComponent;
const receipt = (id: string) => `/receipts/${seg(id)}`;

export function createHttpApi(options: HttpOptions = {}): LabApi {
  const base = options.base ?? import.meta.env.BASE_URL.replace(/\/$/, "") + "/api";
  const send = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const events = options.events ?? (typeof EventSource === "undefined" ? null : (url: string) => new EventSource(url));
  listenForInput();

  /** `read`: false where nobody reads the answer, which may then be empty. */
  async function request<T>(method: Method, path: string, payload?: unknown, read = true): Promise<T> {
    let res: Response;
    try {
      res = await send(base + path, {
        method,
        // the session travels in a cookie of this site only
        credentials: "same-origin",
        // the server refuses a change without the first header, which a page of another site cannot add
        // the second says how long nobody has touched the page: only a person at the computer keeps a session alive
        headers: { "X-Requested-With": "madar", "X-Idle": idleSeconds(), ...(payload === undefined ? {} : { "Content-Type": "application/json" }) },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
    } catch {
      throw new ApiError("network", "The server cannot be reached");
    }
    if (res.ok) {
      if (res.status === 204 || res.status === 205) return undefined as T;
      const text = await res.text().catch(() => null);
      // nothing at all is an answer where nobody reads it
      if (!read && text === "") return undefined as T;
      // a page that is not the server's own answer (a proxy's, a hotel's sign-in page) must not be taken for data, nor for a yes
      try { return JSON.parse(text ?? "") as T; } catch { throw new ApiError("server", "The answer could not be read"); }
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
  const post = <T,>(path: string, payload: unknown = {}, read = true) => request<T>("POST", path, payload, read);
  const put = <T,>(path: string, payload: unknown = {}) => request<T>("PUT", path, payload);
  const patch = <T,>(path: string, payload: unknown = {}) => request<T>("PATCH", path, payload);

  return {
    me: async () => {
      try { return (await get<{ user: Person | null } | null>("/auth/me"))?.user ?? null; } catch (error) {
        // "nobody is signed in" may also be said as a refusal: it is an answer, not a fault
        if (error instanceof ApiError && error.code === "unauthorized") return null;
        throw error;
      }
    },
    signIn: async (input) => {
      const { user } = await post<{ user: Person | null }>("/auth/login", input);
      // a server that asks for a second step (a code) needs its own screen: this client has none yet
      if (!user) throw new ApiError("forbidden", "A second sign-in step is needed");
      return user;
    },
    signOut: async () => { await post("/auth/logout", {}, false); },
    // the accounts are real: nobody is chosen from a list
    listDemoPeople: async () => [],
    listLookups: () => get<Lookups>("/lookups"),
    watch: (onChange) => {
      if (!events) return () => undefined;
      let source: ReturnType<typeof events> | null = null, timer: ReturnType<typeof setTimeout> | undefined, stopped = false, gap = false, heard = 0;
      const open = () => {
        const mine = source = events(base + "/events");
        heard = Date.now();
        // back after a gap: anything may have happened meanwhile
        mine.onopen = () => { heard = Date.now(); if (gap) { gap = false; onChange("all"); } };
        mine.addEventListener("beat", () => { heard = Date.now(); });
        // only the kind of change travels ("receipts", "catalog"), never a record: what a person may see is asked for again
        mine.onmessage = (e) => { heard = Date.now(); onChange(String(e.data)); };
        mine.onerror = () => {
          gap = true;
          // a dropped line is the browser's to open again; one the server refused is ours
          if (stopped || mine !== source || mine.readyState !== GIVEN_UP) return;
          mine.close();
          // perhaps the session has ended, on a screen nobody is at: the screen asks who is signed in
          onChange(STREAM_REFUSED);
          timer = setTimeout(open, REOPEN);
        };
      };
      open();
      // Open, and silent for too long: a proxy holds the lines back, or the line is dead and the browser has not noticed.
      // Nothing would say so. It is opened again, and everything is asked again: at worst the screens ask by themselves at this pace.
      const watchdog = setInterval(() => {
        if (!source || source.readyState !== OPEN || Date.now() - heard <= QUIET) return;
        gap = true;
        source.close();
        open();
      }, 5_000);
      return () => { stopped = true; clearTimeout(timer); clearInterval(watchdog); source?.close(); };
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
    markNoticeRead: async (id) => { await post(`/notices/${seg(id)}/read`, {}, false); },

    listDevelopments: () => get<Development[]>("/developments"),
    saveDevelopment: (_actor, development) => put<Development>(`/developments/${seg(development.id)}`, development),
    listProjects: () => get<Project[]>("/projects"),
    createProject: (_actor, input) => post<Project>("/projects", input),
    saveProject: (_actor, project) => put<Project>(`/projects/${seg(project.id)}`, project),

    // the records are real: there is no first data to go back to
    reset: async () => undefined,
  };
}
