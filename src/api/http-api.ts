/**
 * LabApi over HTTP: the second implementation of the same interface, this time against the real server.
 * Who acts is not sent: the server reads it from the session, and answers with what that person may see.
 */
import type { ArchivePage } from "@/domain/archive";
import type { Report } from "@/domain/reports";
import type { Development, ExtraTrials, Material, Notice, Project, Receipt, Supplier } from "@/domain/types";
import { ApiError, type ApiErrorCode, type Attachment, type LabApi, type Lookups, type ReceiptHints, type SetResultOutcome } from "./lab-api";

/** Fired when the server no longer knows the person: the session ended, or the account was switched off. */
export const SIGNED_OUT = "madar:signed-out";
/** The server holds this person back until they do something first (a new password, the authenticator app). */
export const HELD_BACK = "madar:held-back";
const BASE = import.meta.env.BASE_URL.replace(/\/$/, "") + "/api";
export const API_BASE = BASE;

type Method = "GET" | "POST" | "PUT" | "PATCH";

// When a person last pressed a key, clicked or touched this page. The screens ask again by themselves now and then; the server
// lets those requests keep a session alive only while someone is at the computer, so a screen left open still signs out.
let lastInput = Date.now();
if (typeof window !== "undefined" && window.addEventListener) {
  for (const kind of ["pointerdown", "keydown", "touchstart", "wheel"]) window.addEventListener(kind, () => { lastInput = Date.now(); }, { capture: true, passive: true });
}
const idleSeconds = () => String(Math.max(0, Math.round((Date.now() - lastInput) / 1000)));

async function send<T>(method: Method, path: string, headers: Record<string, string>, body?: string | Blob): Promise<T> {
  let res: Response;
  try {
    // the server refuses a change without the first header, which a page of another site cannot add
    res = await fetch(BASE + path, { method, credentials: "same-origin", headers: { "X-Requested-With": "madar", "X-Idle": idleSeconds(), ...headers }, body });
  } catch {
    throw new ApiError("network", "The server cannot be reached");
  }
  if (res.ok) return (await res.json()) as T;
  let code: ApiErrorCode = "invalid", message = res.statusText;
  try {
    const answer = (await res.json()) as { error?: { code?: ApiErrorCode; message?: string } };
    code = answer.error?.code ?? code; message = answer.error?.message ?? message;
  } catch { /* not our server's answer (a proxy's error page): the status says enough */ }
  if (res.status === 401 && !path.startsWith("/auth/")) window.dispatchEvent(new Event(SIGNED_OUT));
  // a screen left open while the rule changed (an update that asks administrators for a code): the page that asks for it comes up
  if (res.status === 403 && (message === "two_factor_required" || message === "password_change_required") && !path.startsWith("/auth/")) window.dispatchEvent(new Event(HELD_BACK));
  throw new ApiError(code, message);
}

export const request = <T,>(method: Method, path: string, payload?: unknown): Promise<T> =>
  send<T>(method, path, payload === undefined ? {} : { "Content-Type": "application/json" }, payload === undefined ? undefined : JSON.stringify(payload));

/** A file travels as it is, with its name beside it: the server reads the type from the file's own first bytes. */
const upload = (file: File) => send<Attachment>("POST", "/files", { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) }, file);

const get = <T,>(path: string) => request<T>("GET", path);
// every change carries a body, even an empty one, so the server always reads JSON
const post = <T,>(path: string, payload: unknown = {}) => request<T>("POST", path, payload);
const put = <T,>(path: string, payload: unknown = {}) => request<T>("PUT", path, payload);
const seg = encodeURIComponent;
const receipt = (id: string) => `/receipts/${seg(id)}`;

export function createHttpApi(): LabApi {
  return {
    listLookups: () => get<Lookups>("/lookups"),
    listSuppliers: () => get<Supplier[]>("/suppliers"),
    listMaterials: () => get<Material[]>("/materials"),
    createMaterial: (_actor, name) => post<Material>("/materials", { name }),
    saveMaterial: (_actor, material) => put<Material>(`/materials/${seg(material.id)}`, material),
    addSupplier: (_actor, name) => post<Supplier>("/suppliers", { name }),

    listReceipts: () => get<Receipt[]>("/receipts"),
    getReceipt: (id) => get<Receipt>(receipt(id)),
    receiptHints: (materialId, supplierId, lot) => post<ReceiptHints>("/receipts/hints", { materialId, supplierId, lot }),
    searchArchive: (_actor, query) => post<ArchivePage>("/archive/search", query),
    getReport: (_actor, query) => post<Report>("/reports/summary", query),
    uploadFile: (_actor, file) => upload(file),
    fileHref: (id) => `${BASE}/files/${seg(id)}`,
    registerReceipt: (_actor, input) => post<Receipt>("/receipts", input),
    checkQuality: (_actor, id, input) => post<Receipt>(`${receipt(id)}/check`, input),
    assignSample: (_actor, id, chemists) => post<Receipt>(`${receipt(id)}/assign`, { chemists }),
    handOver: (_actor, id, chemist) => post<Receipt>(`${receipt(id)}/hand-over`, { chemist }),
    takeSample: (_actor, id, code) => post<Receipt>(`${receipt(id)}/take`, { code }),
    setResult: (_actor, id, testId, field, value) => put<SetResultOutcome>(`${receipt(id)}/results/${seg(testId)}`, { field, value }),
    saveTrials: (_actor, id, extras: ExtraTrials) => put<Receipt>(`${receipt(id)}/trials`, extras),
    finishTrials: (_actor, id) => post<Receipt>(`${receipt(id)}/trials/finish`),
    decide: (_actor, id, kind, why) => post<Receipt>(`${receipt(id)}/decision`, { kind, why }),
    confirmCorrection: (_actor, id) => post<Receipt>(`${receipt(id)}/correction/confirm`, {}),
    undo: (_actor, id) => post<Receipt>(`${receipt(id)}/undo`),
    canUndo: async (_actor, id) => (await get<{ can: boolean }>(`${receipt(id)}/can-undo`)).can,

    listNotices: () => get<Notice[]>("/notices"),
    markNoticeRead: async (id) => { await post(`/notices/${seg(id)}/read`); },

    listDevelopments: () => get<Development[]>("/developments"),
    saveDevelopment: (_actor, development) => put<Development>(`/developments/${seg(development.id)}`, development),
    createDevelopment: (_actor, input) => post<Development>("/developments", input),
    listProjects: () => get<Project[]>("/projects"),
    createProject: (_actor, input) => post<Project>("/projects", input),
    saveProject: (_actor, project) => put<Project>(`/projects/${seg(project.id)}`, project),

    // the records are real: there is no first data to go back to
    reset: async () => undefined,
  };
}
