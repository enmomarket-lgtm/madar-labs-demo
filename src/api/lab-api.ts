/**
 * The boundary between the screens and the data.
 * `createMockApi` implements it in the browser; `createHttpApi` implements it over HTTP for a real server (docs/BACKEND.md).
 * The screens and the rules are the same for both. Every call names who acts; a real server ignores that and reads it from the session.
 */
import type { MaterialKind, DecisionKind, Development, Expected, ExtraTrials, Material, Notice, Person, Project, Receipt, ReceiptState, RoleId, SamplePurpose, Supplier, TestSpec } from "@/domain/types";

export interface RegisterInput {
  /** Empty for a material the lab has not coded yet: `name` and `supplier` then say what arrived and from whom. */
  materialId: string;
  supplierId: string;
  name: string;
  details: string;
  /** The supplier as typed: for a material with no code, or a supplier who is not approved for this one (`supplierId` is then empty). */
  supplier: string;
  trade: string;
  maker: string;
  origin: string;
  qty: string;
  unit: string;
  order: string;
  prodDate: string;
  expDate: string;
  obs: string;
  coa: string;
  application: string;
  /** The line of Purchasing's list this arrival was registered from. Without it the line is looked for. */
  expectedId?: string;
}

export interface SampleInput {
  name: string;
  kind: MaterialKind;
  trade: string;
  source: string;
  maker: string;
  origin: string;
  qty: string;
  unit: string;
  coa: string;
  purpose: SamplePurpose;
  note: string;
}

export interface LotInput {
  lot: string;
  prodDate: string;
  expDate: string;
}

export interface QcInput {
  quantity: boolean;
  packaging: boolean;
  prodDates: boolean;
  expDates: boolean;
  notes: string;
  samples: number;
  lots: LotInput[];
}

/** The lab manager's answer to a new sample: the tests it needs, or the library. */
export type TriageInput = { way: "library" } | { way: "test"; tests: TestSpec[]; prod: boolean; stab: boolean };

export type MaterialInit = Partial<Pick<Material, "name" | "kind" | "unit" | "fromRecord">> & { supplierId?: string; trade?: string; maker?: string; origin?: string };

/** One row of Purchasing's weekly list, as it stands in the file. */
export type ExpectedRow = Pick<Expected, "order" | "name" | "supplier" | "maker" | "origin" | "qty" | "unit" | "due">;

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

/**
 * Why a request was refused. The screens tell the person in their own language from this word, never from the message.
 * `unauthorized`: nobody is signed in any more. `conflict`: someone else changed the record meanwhile.
 * `network`: the server could not be reached. `server`: it was reached and had a fault of its own.
 */
/** Said by `watch` when the server will not tell it about changes any more: the session may have ended. The screen then asks who is signed in. */
export const STREAM_REFUSED = "refused";

export type ApiErrorCode = "forbidden" | "not_found" | "invalid" | "nothing_to_undo" | "unauthorized" | "conflict" | "too_many" | "network" | "server";

export class ApiError extends Error {
  constructor(public code: ApiErrorCode, message?: string) {
    super(message ?? code);
    this.name = "ApiError";
  }
}

export interface SignInInput {
  username: string;
  password: string;
}

/** The short lists the forms offer. They are the lab's own, so they come from the server like any other data. */
export interface Lookups {
  /** Who can be given a sample, by the name written on the records. */
  chemists: string[];
  /** Where a production trial can be run. */
  departments: string[];
  /** Proposed for a stability test; the chemist can write any other. */
  properties: string[];
}

export interface LabApi {
  /** Who is signed in; null when nobody is. In the browser-only demo there is always someone: the person last chosen. */
  me(): Promise<Person | null>;
  /** In the browser-only demo "signing in" is choosing one of its people by their role (`username`), with no password. */
  signIn(input: SignInInput): Promise<Person>;
  signOut(): Promise<void>;
  /** Demo only: the people one can be, in the order of the flow. A real server answers with none, and the menu offers to sign out instead. */
  listDemoPeople(): Promise<Person[]>;
  listLookups(): Promise<Lookups>;
  /**
   * Tells when somebody else changed the lab's data, with the kind of change ("receipts", "catalog"; any other word means everything).
   * Never a record: what a person may see is asked for again. One word is not a change: `STREAM_REFUSED`.
   * Answers the function that stops it.
   */
  watch(onChange: (topic: string) => void): () => void;

  listSuppliers(): Promise<Supplier[]>;
  listMaterials(): Promise<Material[]>;
  createMaterial(actor: Person, init: MaterialInit): Promise<Material>;
  /** What changed is written in the material's history, with the name of the person. */
  saveMaterial(actor: Person, material: Material): Promise<Material>;
  addSupplier(actor: Person, name: string): Promise<Supplier>;

  /** Deliveries and lab samples. The warehouse and the quality officer are never sent the samples. */
  listReceipts(actor: Person): Promise<Receipt[]>;
  /** Stage 1: a delivery, by the warehouse or the lab manager. */
  registerReceipt(actor: Person, input: RegisterInput): Promise<Receipt>;
  /**
   * A mistake made at registration. Until the quality check, everything, by the warehouse or the lab manager.
   * After it, the lab manager only, and no longer the material, the supplier or the dates; every lot gets the change. Never on a closed delivery.
   */
  correctReceipt(actor: Person, id: string, input: RegisterInput): Promise<Receipt>;
  /** Lab manager: the supplier of this record becomes an approved one of its material. */
  approveSupplier(actor: Person, id: string): Promise<Receipt>;
  /** A sample that reached the lab directly. The lab only; the lab manager is told. */
  registerSample(actor: Person, input: SampleInput): Promise<Receipt>;
  /** Lab manager: which tests a sample needs, or the library without testing. Also for a sample already in the library. */
  triageSample(actor: Person, id: string, input: TriageInput): Promise<Receipt>;
  /** The lab can change what a sample is for and its note, and until it is closed also correct what was registered. Only what is sent changes. */
  saveSample(actor: Person, id: string, patch: Partial<Omit<SampleInput, "coa">>): Promise<Receipt>;
  /** Lab manager: which material an uncoded delivery is. Its supplier becomes an approved one of that material. */
  codeMaterial(actor: Person, id: string, materialId: string): Promise<Receipt>;
  /** Stage 2, quality officer. From here each lot is its own record; the answer is the first one. */
  checkQuality(actor: Person, id: string, input: QcInput): Promise<Receipt>;
  /** Stage 3, lab manager or deputy: one chemist or several. `allLots`: also the other lots of this delivery that wait for it. */
  assignSample(actor: Person, id: string, chemists: string[], allLots?: boolean): Promise<Receipt>;
  /** Stage 4, any chemist of the team, also one the sample was not given to. */
  takeSample(actor: Person, id: string, code: string): Promise<Receipt>;
  /** Stage 5, chemist. The verdict is derived from the saved value, never sent by the client. */
  setResult(actor: Person, id: string, testId: string, field: "lab" | "sup", value: string): Promise<SetResultOutcome>;
  /** What the chemist observed, about one test or (no `testId`) about the whole sample. */
  saveObservation(actor: Person, id: string, text: string, testId?: string): Promise<Receipt>;
  /** Quality officer: the new sample the lab manager asked for has been taken. */
  takeNewSample(actor: Person, id: string): Promise<Receipt>;
  saveTrials(actor: Person, id: string, extras: ExtraTrials): Promise<Receipt>;
  finishTrials(actor: Person, id: string): Promise<Receipt>;
  /** Lab manager or deputy, when every result conforms. Only now is it accepted. */
  approve(actor: Person, id: string): Promise<Receipt>;
  /** Lab manager, on any failure, or instead of approving. */
  decide(actor: Person, id: string, kind: "resample" | "retest" | DecisionKind, why: string): Promise<Receipt>;
  /** The supplier's certificate, at any stage, by anyone who can open the record. */
  attachCoa(actor: Person, id: string, file: string): Promise<Receipt>;
  /** The lab, on an accepted delivery: a problem found in production. Purchasing is told. */
  addRemark(actor: Person, id: string, text: string): Promise<Receipt>;
  /** Takes back the last final step on a receipt, while the warehouse and Purchasing have not been told. */
  undo(actor: Person, id: string): Promise<Receipt>;
  /** Only the person who did the step can take it back, and only until the decision is passed on. */
  canUndo(actor: Person, id: string): Promise<boolean>;

  /** Purchasing's list, for those who register deliveries. */
  listExpected(actor: Person): Promise<Expected[]>;
  /** Adds the rows that are not on the list yet. Answers how many were added. */
  importExpected(actor: Person, rows: ExpectedRow[]): Promise<number>;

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
