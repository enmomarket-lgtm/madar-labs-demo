/* Data hooks. Screens read and change data only through these, never through `api` directly. */
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSession } from "@/app/session";
import type { Development, ExtraTrials, Material, Person, Project, Receipt, RoleId } from "@/domain/types";
import { api } from "./client";
import { seesResults } from "@/domain/queues";
import { hasPendingRelease } from "@/domain/rules";
import type { NewProjectInput, QcInput, RegisterInput, SampleInput } from "./lab-api";

export const keys = {
  receipts: ["receipts"] as const,
  materials: ["materials"] as const,
  suppliers: ["suppliers"] as const,
  samples: ["samples"] as const,
  notices: (to: RoleId) => ["notices", to] as const,
  allNotices: ["notices"] as const,
  developments: ["developments"] as const,
  projects: ["projects"] as const,
  undo: (id: string) => ["undo", id] as const,
};

/* ---------- reading ---------- */
export function useReceipts() {
  return useQuery({
    queryKey: keys.receipts,
    queryFn: () => api.listReceipts(),
    // while a final result waits to be passed on, look again every second so the countdown ends by itself
    refetchInterval: (q) => (q.state.data && hasPendingRelease(q.state.data) ? 1000 : false),
  });
}
export function useReceipt(id: string | undefined) {
  const q = useReceipts();
  return { ...q, receipt: id ? q.data?.find((r) => r.id === id) : undefined };
}
export const useMaterials = () => useQuery({ queryKey: keys.materials, queryFn: () => api.listMaterials() });
export const useSuppliers = () => useQuery({ queryKey: keys.suppliers, queryFn: () => api.listSuppliers() });
/** Lab samples are the lab's own: for the warehouse and the quality officer nothing is asked for, and the list stays empty. */
export function useSamples() {
  const { user } = useSession(), lab = seesResults(user.id);
  return useQuery({ queryKey: [...keys.samples, lab], queryFn: () => api.listSamples(user), enabled: lab });
}
export const useDevelopments = () => useQuery({ queryKey: keys.developments, queryFn: () => api.listDevelopments() });
export const useProjects = () => useQuery({ queryKey: keys.projects, queryFn: () => api.listProjects() });
export function useNotices() {
  const { user } = useSession();
  return useQuery({ queryKey: keys.notices(user.id), queryFn: () => api.listNotices(user.id) });
}
export function useCanUndo(id: string | undefined) {
  const { user } = useSession();
  return useQuery({ queryKey: [...keys.undo(id ?? ""), user.id], queryFn: () => api.canUndo(user, id!), enabled: !!id });
}

/* ---------- changing ---------- */
const putReceipt = (qc: QueryClient, r: Receipt) => {
  qc.setQueryData<Receipt[]>(keys.receipts, (old) => (old ? (old.some((x) => x.id === r.id) ? old.map((x) => (x.id === r.id ? r : x)) : [r, ...old]) : [r]));
  void qc.invalidateQueries({ queryKey: keys.allNotices });
  void qc.invalidateQueries({ queryKey: keys.undo(r.id) });
};

/** A change to one receipt: the answer replaces the cached copy at once, so the screen never waits for a second request. */
function useReceiptAction<Args>(run: (actor: Person, args: Args) => Promise<Receipt>) {
  const { user } = useSession(), qc = useQueryClient();
  return useMutation({ mutationFn: (args: Args) => run(user, args), onSuccess: (r) => putReceipt(qc, r) });
}

export const useRegisterReceipt = () => useReceiptAction((a, input: RegisterInput) => api.registerReceipt(a, input));
export const useCheckQuality = () => useReceiptAction((a, v: { id: string; input: QcInput }) => api.checkQuality(a, v.id, v.input));
export const useAssignSample = () => useReceiptAction((a, v: { id: string; chemists: string[] }) => api.assignSample(a, v.id, v.chemists));
export const useTakeSample = () => useReceiptAction((a, v: { id: string; code: string }) => api.takeSample(a, v.id, v.code));
export const useSaveTrials = () => useReceiptAction((a, v: { id: string; extras: ExtraTrials }) => api.saveTrials(a, v.id, v.extras));
export const useFinishTrials = () => useReceiptAction((a, id: string) => api.finishTrials(a, id));
export const useDecide = () => useReceiptAction((a, v: { id: string; kind: "resample" | "retest" | "concession" | "reject"; why: string }) => api.decide(a, v.id, v.kind, v.why));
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
  return useMutation({
    mutationFn: (args: Args) => run(user, args),
    onSuccess: () => Promise.all(invalidate.map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
}
export const useCreateMaterial = () => useSave((a, name: string) => api.createMaterial(a, name), [keys.materials]);
export const useSaveMaterial = () => useSave((a, m: Material) => api.saveMaterial(a, m), [keys.materials]);
export const useAddSupplier = () => useSave((a, name: string) => api.addSupplier(a, name), [keys.suppliers]);
export const useAddSample = () => useSave((a, input: SampleInput) => api.addSample(a, input), [keys.samples]);
export const useSaveSample = () => useSave((a, v: { id: string; patch: Partial<Pick<SampleInput, "purpose" | "note">> }) => api.saveSample(a, v.id, v.patch), [keys.samples]);
export const useSaveDevelopment = () => useSave((a, d: Development) => api.saveDevelopment(a, d), [keys.developments]);
export const useCreateProject = () => useSave((a, input: NewProjectInput) => api.createProject(a, input), [keys.projects]);
export const useSaveProject = () => useSave((a, p: Project) => api.saveProject(a, p), [keys.projects]);

/** Demo only: back to the starting data. */
export function useResetDemo() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api.reset(), onSuccess: () => qc.invalidateQueries() });
}
