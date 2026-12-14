/**
 * The boundary between the screens and the data.
 * Today `createMockApi` implements it in the browser. A real back end replaces that one file;
 * the screens and the rules do not change. Every call names who acts, as a signed-in session would.
 */
import type { Development, ExtraTrials, LabSample, Material, Notice, Person, Project, Receipt, ReceiptState, RoleId, SamplePurpose, Supplier } from "@/domain/types";

export interface RegisterInput {
  materialId: string;
  supplierId: string;
  qty: string;
  unit: string;
  lot: string;
  order: string;
  prodDate: string;
  expDate: string;
  obs: string;
  coa: string;
  application: string;
}

export interface SampleInput {
  name: string;
  source: string;
  qty: string;
  unit: string;
  purpose: SamplePurpose;
  note: string;
}

export interface QcInput {
  result: "ok" | "remarks";
  notes: string;
  samples: number;
}

export interface SetResultOutcome {
  receipt: Receipt;
  before: ReceiptState;
  after: ReceiptState;
  /** This entry turned a test from conforming or empty to failing. */
  becameFail: boolean;
  corrected: boolean;
}

export interface NewProjectInput {
  name: string;
  requester: string;
  brief: string;
}

export class ApiError extends Error {
  constructor(public code: "forbidden" | "not_found" | "invalid" | "nothing_to_undo", message?: string) {
    super(message ?? code);
    this.name = "ApiError";
  }
}

export interface LabApi {
  listSuppliers(): Promise<Supplier[]>;
  listMaterials(): Promise<Material[]>;
  createMaterial(actor: Person, name: string): Promise<Material>;
  saveMaterial(actor: Person, material: Material): Promise<Material>;
  addSupplier(actor: Person, name: string): Promise<Supplier>;

  listReceipts(): Promise<Receipt[]>;
  /** Stage 1: a delivery, by the warehouse or the lab manager. */
  registerReceipt(actor: Person, input: RegisterInput): Promise<Receipt>;
  /** Stage 2, quality officer. */
  checkQuality(actor: Person, id: string, input: QcInput): Promise<Receipt>;
  /** Stage 3, lab manager or deputy: one chemist or several. */
  assignSample(actor: Person, id: string, chemists: string[]): Promise<Receipt>;
  /** Stage 4, any chemist of the team, also one the sample was not given to. */
  takeSample(actor: Person, id: string, code: string): Promise<Receipt>;
  /** Stage 5, chemist. The verdict is derived from the saved value, never sent by the client. */
  setResult(actor: Person, id: string, testId: string, field: "lab" | "sup", value: string): Promise<SetResultOutcome>;
  saveTrials(actor: Person, id: string, extras: ExtraTrials): Promise<Receipt>;
  finishTrials(actor: Person, id: string): Promise<Receipt>;
  /** Lab manager, on any failure. */
  decide(actor: Person, id: string, kind: "resample" | "retest" | "concession" | "reject", why: string): Promise<Receipt>;
  /** Takes back the last final step on a receipt, while the warehouse and Purchasing have not been told. */
  undo(actor: Person, id: string): Promise<Receipt>;
  /** Only the person who did the step can take it back, and only until the decision is passed on. */
  canUndo(actor: Person, id: string): Promise<boolean>;

  /** The lab only: the warehouse and the quality officer have no part in lab samples, and are not sent them. */
  listSamples(actor: Person): Promise<LabSample[]>;
  /** The lab only. A sample that reached it directly is recorded in one step: no check, no decision, nobody is told. */
  addSample(actor: Person, input: SampleInput): Promise<LabSample>;
  /** The lab can change what a sample is for, and its note. Only what is sent changes. */
  saveSample(actor: Person, id: string, patch: Partial<Pick<SampleInput, "purpose" | "note">>): Promise<LabSample>;

  listNotices(to: RoleId): Promise<Notice[]>;
  markNoticeRead(id: string): Promise<void>;

  listDevelopments(): Promise<Development[]>;
  saveDevelopment(actor: Person, development: Development): Promise<Development>;
  listProjects(): Promise<Project[]>;
  createProject(actor: Person, input: NewProjectInput): Promise<Project>;
  saveProject(actor: Person, project: Project): Promise<Project>;

  /** Demo only: back to the starting data. */
  reset(): Promise<void>;
}
