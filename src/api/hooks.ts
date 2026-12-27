/* Data hooks. Screens read and change data only through these, never through `api` directly. */
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useSession } from "@/app/session";
import type { Development, ExtraTrials, Material, Person, Project, Receipt, RoleId } from "@/domain/types";
import { api } from "./client";
import { seesResults } from "@/domain/queues";
import { awaitsRelease, hasPendingRelease } from "@/domain/rules";
import type { ExpectedRow, MaterialInit, NewProjectInput, QcInput, RegisterInput, SampleInput, TriageInput } from "./lab-api";

export const keys = {
  receipts: ["receipts"] as const,
  materials: ["materials"] as const,
  suppliers: ["suppliers"] as const,
  expected: ["expected"] as const,
  notices: (to: RoleId) => ["notices", to] as const,
  allNotices: ["notices"] as const,
  developments: ["developments"] as const,
  projects: ["projects"] as const,
  undo: (id: string) => ["undo", id] as const,
  lookups: ["lookups"] as const,
};

/* ---------- reading ---------- */
/** Every record this person may see: deliveries, one per lot, and for the lab its samples too. */
export function useReceipts() {
  const { user } = useSession(), qc = useQueryClient();
  // what the server sends depends on the person, so each kind of person has their own copy
  const queryKey = [...keys.receipts, seesResults(user.id)];
  return useQuery({
    queryKey,
    queryFn: async () => {
      const waiting = (list: Receipt[] | undefined) => list?.filter(awaitsRelease).map((r) => r.id) ?? [];
      const before = waiting(qc.getQueryData<Receipt[]>(queryKey)), now = await api.listReceipts(user), still = waiting(now);
      // a decision was passed on meanwhile: it brought alerts, an approved sample brought a material and perhaps a supplier, and it can no longer be undone
      if (before.some((id) => !still.includes(id))) [keys.allNotices, keys.materials, keys.suppliers, ["undo"]].forEach((key) => void qc.invalidateQueries({ queryKey: key }));
      return now;
    },
    // while a final result waits to be passed on, look again every second so the countdown ends by itself
    refetchInterval: (q) => (q.state.data && hasPendingRelease(q.state.data) ? 1000 : false),
  });
}
export function useReceipt(id: string | undefined) {
  const q = useReceipts();
  // a link to a delivery that has since been split into lots leads to its first lot
  return { ...q, receipt: id ? q.data?.find((r) => r.id === id) ?? q.data?.find((r) => r.delivery === id) : undefined };
}
export const useMaterials = () => useQuery({ queryKey: keys.materials, queryFn: () => api.listMaterials() });
export const useSuppliers = () => useQuery({ queryKey: keys.suppliers, queryFn: () => api.listSuppliers() });
/** The short lists the forms offer: chemists, departments, properties. They change rarely. */
export const useLookups = () => useQuery({ queryKey: keys.lookups, queryFn: () => api.listLookups(), staleTime: 60_000 });
/** Deliveries only, without the lab's own samples. */
export function useDeliveries() {
  const q = useReceipts();
  return { ...q, data: useMemo(() => q.data?.filter((r) => r.kind === "delivery"), [q.data]) };
}
/** Lab samples are the lab's own: for the warehouse and the quality officer the list stays empty. */
export function useSamples() {
  const q = useReceipts();
  return { ...q, data: useMemo(() => q.data?.filter((r) => r.kind === "sample"), [q.data]) };
}
/** Purchasing's list, for those who register deliveries. */
export function useExpected() {
  const { user } = useSession(), registers = user.id === "wh" || user.id === "mgr";
  return useQuery({ queryKey: [...keys.expected, registers], queryFn: () => api.listExpected(user), enabled: registers });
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
  // a lab sample goes only into the lab's copy
  qc.setQueriesData<Receipt[]>({ queryKey: keys.receipts, predicate: (q) => r.kind !== "sample" || q.queryKey[1] === true }, (old) => {
    if (!old) return old;
    // a quality check turns one delivery into its lots, and taking it back turns them into one again: the other shape goes at once
    const rest = old.filter((x) => x.id === r.id || x.delivery !== r.delivery || x.lotCount === r.lotCount);
    return rest.some((x) => x.id === r.id) ? rest.map((x) => (x.id === r.id ? r : x)) : [r, ...rest];
  });
  // one step can change several lots; the answer is only one of them
  if (r.lotCount > 1) void qc.invalidateQueries({ queryKey: keys.receipts });
  void qc.invalidateQueries({ queryKey: keys.allNotices });
  void qc.invalidateQueries({ queryKey: keys.undo(r.id) });
};

/** A change to one receipt: the answer replaces the cached copy at once, so the screen never waits for a second request. */
function useReceiptAction<Args>(run: (actor: Person, args: Args) => Promise<Receipt>, also: readonly (readonly unknown[])[] = []) {
  const { user } = useSession(), qc = useQueryClient();
  return useMutation({
    mutationFn: (args: Args) => run(user, args),
    onSuccess: (r) => { putReceipt(qc, r); also.forEach((queryKey) => void qc.invalidateQueries({ queryKey })); },
  });
}

export const useRegisterReceipt = () => useReceiptAction((a, input: RegisterInput) => api.registerReceipt(a, input), [keys.suppliers, keys.expected]);
export const useCorrectReceipt = () => useReceiptAction((a, v: { id: string; input: RegisterInput }) => api.correctReceipt(a, v.id, v.input), [keys.suppliers, keys.expected]);
export const useApproveSupplier = () => useReceiptAction((a, id: string) => api.approveSupplier(a, id), [keys.materials, keys.suppliers, keys.receipts]);
export const useRegisterSample = () => useReceiptAction((a, input: SampleInput) => api.registerSample(a, input));
export const useTriageSample = () => useReceiptAction((a, v: { id: string; input: TriageInput }) => api.triageSample(a, v.id, v.input));
export const useSaveSample = () => useReceiptAction((a, v: { id: string; patch: Partial<Omit<SampleInput, "coa">> }) => api.saveSample(a, v.id, v.patch));
export const useCodeMaterial = () => useReceiptAction((a, v: { id: string; materialId: string }) => api.codeMaterial(a, v.id, v.materialId), [keys.materials, keys.expected]);
export const useApprove = () => useReceiptAction((a, id: string) => api.approve(a, id));
export const useAttachCoa = () => useReceiptAction((a, v: { id: string; file: string }) => api.attachCoa(a, v.id, v.file));
export const useAddRemark = () => useReceiptAction((a, v: { id: string; text: string }) => api.addRemark(a, v.id, v.text));
export const useCheckQuality = () => useReceiptAction((a, v: { id: string; input: QcInput }) => api.checkQuality(a, v.id, v.input));
export const useAssignSample = () => useReceiptAction((a, v: { id: string; chemists: string[]; allLots?: boolean }) => api.assignSample(a, v.id, v.chemists, v.allLots));
export const useTakeSample = () => useReceiptAction((a, v: { id: string; code: string }) => api.takeSample(a, v.id, v.code));
export const useSaveObservation = () => useReceiptAction((a, v: { id: string; text: string; testId?: string }) => api.saveObservation(a, v.id, v.text, v.testId));
export const useTakeNewSample = () => useReceiptAction((a, id: string) => api.takeNewSample(a, id));
export const useSaveTrials = () => useReceiptAction((a, v: { id: string; extras: ExtraTrials }) => api.saveTrials(a, v.id, v.extras));
export const useFinishTrials = () => useReceiptAction((a, id: string) => api.finishTrials(a, id));
export const useDecide = () => useReceiptAction((a, v: { id: string; kind: "resample" | "retest" | "concession" | "reject"; why: string }) => api.decide(a, v.id, v.kind, v.why));
export const useUndo = () => useReceiptAction((a, id: string) => api.undo(a, id), [keys.materials, keys.expected]);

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
export const useCreateMaterial = () => useSave((a, init: MaterialInit) => api.createMaterial(a, init), [keys.materials]);
export const useSaveMaterial = () => useSave((a, m: Material) => api.saveMaterial(a, m), [keys.materials, keys.receipts, keys.allNotices]);
export const useAddSupplier = () => useSave((a, name: string) => api.addSupplier(a, name), [keys.suppliers]);
export const useImportExpected = () => useSave((a, rows: ExpectedRow[]) => api.importExpected(a, rows), [keys.expected]);
export const useSaveDevelopment = () => useSave((a, d: Development) => api.saveDevelopment(a, d), [keys.developments]);
export const useCreateProject = () => useSave((a, input: NewProjectInput) => api.createProject(a, input), [keys.projects]);
export const useSaveProject = () => useSave((a, p: Project) => api.saveProject(a, p), [keys.projects]);

/** Demo only: back to the starting data. */
export function useResetDemo() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: () => api.reset(), onSuccess: () => qc.invalidateQueries() });
}
