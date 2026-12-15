/* Data hooks. Screens read and change data only through these, never through `api` directly. */
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSession } from "@/app/session";
import type { ArchiveQuery } from "@/domain/archive";
import type { ReportQuery } from "@/domain/reports";
import type { Development, ExtraTrials, Material, Person, Project, Receipt, RoleId } from "@/domain/types";
import { api, LIVE } from "./client";
import { hasPendingRelease } from "@/domain/rules";
import { ApiError, type NewDevelopmentInput, type NewProjectInput, type QcInput, type RegisterInput } from "./lab-api";
import { live } from "./live";

export const keys = {
  receipts: ["receipts"] as const,
  receipt: (id: string) => ["receipt", id] as const,
  archive: ["archive"] as const,
  report: ["report"] as const,
  hints: ["hints"] as const,
  materials: ["materials"] as const,
  suppliers: ["suppliers"] as const,
  lookups: ["lookups"] as const,
  notices: (to: RoleId) => ["notices", to] as const,
  allNotices: ["notices"] as const,
  developments: ["developments"] as const,
  projects: ["projects"] as const,
  undo: (id: string) => ["undo", id] as const,
};

/**
 * With a server, other people change the lab while this screen is open. The server says when (`live.ts`);
 * asking again now and then is the safety net, and the only way while that channel is down.
 */
const again = () => (LIVE ? (live.connected ? 60_000 : 15_000) : false);

/* ---------- reading ---------- */
export function useReceipts() {
  return useQuery({
    queryKey: keys.receipts,
    queryFn: () => api.listReceipts(),
    // while a final result waits to be passed on, look again every second so the countdown ends by itself
    // (with a server that tells us, it says when the decision has been passed on)
    refetchInterval: (q) => (q.state.data && hasPendingRelease(q.state.data) ? (live.connected ? 5000 : 1000) : again()),
  });
}
/**
 * One receipt: from the working list when it is there, asked for by itself when it is older than that list
 * (a record opened from the archive, from a report or from an old alert).
 */
export function useReceipt(id: string | undefined) {
  const list = useReceipts();
  const listed = id ? list.data?.find((r) => r.id === id) : undefined;
  const older = useQuery({ queryKey: keys.receipt(id ?? ""), queryFn: () => api.getReceipt(id!), enabled: !!id && list.isSuccess && !listed, refetchInterval: again });
  return { receipt: listed ?? (id && list.isSuccess ? older.data : undefined), /** Still asking: too early to say that the record does not exist. */ looking: !!id && (list.isPending || (!listed && older.isPending)) };
}
/** What the form for a new delivery needs to know about earlier ones: asked of all the records, not only the recent ones. */
export function useReceiptHints(materialId: string, supplierId: string, lot: string) {
  return useQuery({
    queryKey: [...keys.hints, materialId, supplierId, lot], queryFn: () => api.receiptHints(materialId, supplierId, lot), enabled: !!materialId, staleTime: 30_000,
    // while the lot is being typed the last answer stands; another material or supplier starts from nothing
    placeholderData: (old, before) => (before?.queryKey[1] === materialId && before?.queryKey[2] === supplierId ? old : undefined),
  });
}
/** The same question, asked at the moment a supplier is picked. */
export function useAskReceiptHints() {
  const qc = useQueryClient();
  return (materialId: string, supplierId: string) => qc.fetchQuery({ queryKey: [...keys.hints, materialId, supplierId, ""], queryFn: () => api.receiptHints(materialId, supplierId, ""), staleTime: 30_000 });
}
/** A page of the archive. While the next one is on its way, the one on screen stays. */
export function useArchive(query: ArchiveQuery, enabled = true) {
  const { user } = useSession();
  return useQuery({ queryKey: [...keys.archive, user.uid ?? user.id, query], queryFn: () => api.searchArchive(user, query), placeholderData: keepPreviousData, refetchInterval: again, enabled });
}
/** Every row of a filtered archive, for a file or a printed list. */
export function useFetchArchive() {
  const { user } = useSession(), qc = useQueryClient();
  return (query: ArchiveQuery) => qc.fetchQuery({ queryKey: [...keys.archive, user.uid ?? user.id, query], queryFn: () => api.searchArchive(user, query) });
}
export function useReport(query: ReportQuery) {
  const { user } = useSession();
  return useQuery({ queryKey: [...keys.report, user.uid ?? user.id, query], queryFn: () => api.getReport(user, query), placeholderData: keepPreviousData, refetchInterval: again });
}
/** The same summary with every non-conformity of the period, for paper. */
export function useFetchReport() {
  const { user } = useSession(), qc = useQueryClient();
  return (query: ReportQuery) => qc.fetchQuery({ queryKey: [...keys.report, user.uid ?? user.id, query], queryFn: () => api.getReport(user, query) });
}
/** Where an attached file opens, or null when only its name is known. */
export const fileHref = (id: string | undefined) => (id ? api.fileHref(id) : null);
export const useMaterials = () => useQuery({ queryKey: keys.materials, queryFn: () => api.listMaterials() });
export const useSuppliers = () => useQuery({ queryKey: keys.suppliers, queryFn: () => api.listSuppliers() });
/** The chemists a sample can be given to, and the departments of a production trial. */
export const useLookups = () => useQuery({ queryKey: keys.lookups, queryFn: () => api.listLookups(), staleTime: 60_000 });
export const useDevelopments = () => useQuery({ queryKey: keys.developments, queryFn: () => api.listDevelopments() });
export const useProjects = () => useQuery({ queryKey: keys.projects, queryFn: () => api.listProjects() });
export function useNotices() {
  const { user } = useSession();
  return useQuery({ queryKey: keys.notices(user.id), queryFn: () => api.listNotices(user.id), refetchInterval: again });
}
export function useCanUndo(id: string | undefined) {
  const { user } = useSession();
  return useQuery({ queryKey: [...keys.undo(id ?? ""), user.id], queryFn: () => api.canUndo(user, id!), enabled: !!id });
}

/* ---------- changing ---------- */
const putReceipt = (qc: QueryClient, r: Receipt) => {
  qc.setQueryData<Receipt[]>(keys.receipts, (old) => (old ? (old.some((x) => x.id === r.id) ? old.map((x) => (x.id === r.id ? r : x)) : [r, ...old]) : [r]));
  qc.setQueryData(keys.receipt(r.id), r);
  // everything counted or listed from the receipts is out of date now
  for (const queryKey of [keys.allNotices, keys.undo(r.id), keys.archive, keys.report, keys.hints]) void qc.invalidateQueries({ queryKey });
};

/** A change to one receipt: the answer replaces the cached copy at once, so the screen never waits for a second request. */
function useReceiptAction<Args>(run: (actor: Person, args: Args) => Promise<Receipt>) {
  const { user } = useSession(), qc = useQueryClient();
  return useMutation({ mutationFn: (args: Args) => run(user, args), onSuccess: (r) => putReceipt(qc, r) });
}

export const useRegisterReceipt = () => useReceiptAction((a, input: RegisterInput) => api.registerReceipt(a, input));
export const useCheckQuality = () => useReceiptAction((a, v: { id: string; input: QcInput }) => api.checkQuality(a, v.id, v.input));
export const useAssignSample = () => useReceiptAction((a, v: { id: string; chemists: string[] }) => api.assignSample(a, v.id, v.chemists));
export const useHandOver = () => useReceiptAction((a, v: { id: string; chemist: string }) => api.handOver(a, v.id, v.chemist));
export const useTakeSample = () => useReceiptAction((a, v: { id: string; code: string }) => api.takeSample(a, v.id, v.code));
export const useSaveTrials = () => useReceiptAction((a, v: { id: string; extras: ExtraTrials }) => api.saveTrials(a, v.id, v.extras));
export function useFinishTrials() {
  const qc = useQueryClient();
  // a department typed for the first time is now one the server offers
  return useReceiptAction(async (a, id: string) => { const r = await api.finishTrials(a, id); void qc.invalidateQueries({ queryKey: keys.lookups }); return r; });
}
export const useDecide = () => useReceiptAction((a, v: { id: string; kind: "resample" | "retest" | "concession" | "reject"; why: string }) => api.decide(a, v.id, v.kind, v.why));
export const useConfirmCorrection = () => useReceiptAction((a, id: string) => api.confirmCorrection(a, id));
export const useUndo = () => useReceiptAction((a, id: string) => api.undo(a, id));

export function useSetResult() {
  const { user } = useSession(), qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; testId: string; field: "lab" | "sup"; value: string }) => api.setResult(user, v.id, v.testId, v.field, v.value),
    onSuccess: (out) => putReceipt(qc, out.receipt),
  });
}

export function useMarkNoticeRead() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (id: string) => api.markNoticeRead(id), onSuccess: () => qc.invalidateQueries({ queryKey: keys.allNotices }) });
}

function useSave<Args, Out>(run: (actor: Person, args: Args) => Promise<Out>, invalidate: readonly (readonly unknown[])[]) {
  const { user } = useSession(), qc = useQueryClient();
  const reload = () => Promise.all(invalidate.map((queryKey) => qc.invalidateQueries({ queryKey })));
  return useMutation({
    mutationFn: (args: Args) => run(user, args),
    onSuccess: reload,
    // a colleague saved the file first: the screen shows it as it now is, and the change can be made again on top of theirs
    onError: (e) => { if (e instanceof ApiError && e.code === "conflict") void reload(); },
  });
}
export const useCreateMaterial = () => useSave((a, name: string) => api.createMaterial(a, name), [keys.materials]);
export const useSaveMaterial = () => useSave((a, m: Material) => api.saveMaterial(a, m), [keys.materials]);
export const useAddSupplier = () => useSave((a, name: string) => api.addSupplier(a, name), [keys.suppliers]);
export const useSaveDevelopment = () => useSave((a, d: Development) => api.saveDevelopment(a, d), [keys.developments, keys.archive]);
export const useCreateDevelopment = () => useSave((a, input: NewDevelopmentInput) => api.createDevelopment(a, input), [keys.developments, keys.archive]);
export const useCreateProject = () => useSave((a, input: NewProjectInput) => api.createProject(a, input), [keys.projects, keys.archive]);
export const useSaveProject = () => useSave((a, p: Project) => api.saveProject(a, p), [keys.projects, keys.archive]);
/** Sends a file to be kept. The form that asked says itself what went wrong, beside its own field. */
export function useUploadFile() {
  const { user } = useSession();
  return useMutation({ mutationFn: (file: File) => api.uploadFile(user, file), meta: { quiet: true } });
}

/** Demo only: back to the starting data. */
export function useResetDemo() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api.reset(), onSuccess: () => qc.invalidateQueries() });
}
