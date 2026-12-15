/**
 * The boundary between the screens and the data.
 * Today `createMockApi` implements it in the browser. A real back end replaces that one file;
 * the screens and the rules do not change. Every call names who acts, as a signed-in session would.
 */
import type { ArchivePage, ArchiveQuery } from "@/domain/archive";
import type { Report, ReportQuery } from "@/domain/reports";
import type { Development, ExtraTrials, Material, Notice, Person, Project, Receipt, ReceiptState, RoleId, Supplier } from "@/domain/types";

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
  /** The uploaded certificate, when there is one: the answer of `uploadFile`. */
  coaFile?: string;
  kind: "delivery" | "sample";
  application: string;
  /**
   * One per delivery as the form sent it. Sent again with the same key (a second press, an answer lost on the way),
   * the server gives back the receipt it already made instead of a second one. The demo, which has no network, ignores it.
   */
  key?: string;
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

/** A file for an existing product, opened by the lab manager or the deputy for one chemist, from the formula in production. */
export interface NewDevelopmentInput {
  name: string;
  /** The formula in production it starts from, as the lab names it. */
  base: string;
  /** The chemist's name, as the lookups give it. */
  owner: string;
  /** What the work is for. */
  note: string;
  /** The formula in production: component → share in %, adding up to 100. */
  parts: Record<string, number>;
  /** The properties the versions are compared on → the value of the formula in production ("" when not known). */
  results: Record<string, string>;
}

export interface NewProjectInput {
  name: string;
  requester: string;
  brief: string;
}

/** A file kept with a record. */
export interface Attachment {
  id: string;
  name: string;
  size: number;
  mime: string;
}
/** What may be attached: a scan or a photograph of a paper, nothing that can run. */
export const FILE_TYPES = ["application/pdf", "image/jpeg", "image/png"];
export const FILE_MAX = 10 * 1024 * 1024;

/** What the form for a new delivery needs to know about the earlier ones, however old. */
export interface ReceiptHints {
  /** This material has been received before. */
  known: boolean;
  /** The last delivery of this material from this supplier: its unit is offered again. */
  last: { unit: string; at: number } | null;
  /** A receipt of the same lot of this material from this supplier. */
  duplicate: string | null;
  /** The number the next receipt will most likely get. */
  nextId: string;
}

/** An account, as an administrator sees it. With a server only. */
export interface Account {
  uid: string;
  username: string;
  name: string;
  role: RoleId;
  admin: boolean;
  active: boolean;
  mustChangePassword: boolean;
  createdAt: number;
  lastSeenAt: number | null;
  /** Where this person's alerts are also sent; null when no address was given. */
  email: string | null;
  emailAlerts: boolean;
  /** Signs in with a code from an authenticator app as well. */
  twoFactor?: boolean;
}
/** Whether the server sends e-mail at all, and from which address. */
export interface MailStatus { on: boolean; from: string | null }
/** The answer to a test letter: what the mail server said when it refused. */
export interface MailTest { ok: boolean; to: string; why: string }

/** Lists the screens need and the lab manages: who can be given a sample, and where a production trial runs. */
export interface Lookups {
  chemists: string[];
  departments: string[];
}

export type ApiErrorCode = "forbidden" | "not_found" | "invalid" | "nothing_to_undo" | "unauthorized" | "conflict" | "too_many" | "network";

export class ApiError extends Error {
  constructor(public code: ApiErrorCode, message?: string) {
    super(message ?? code);
    this.name = "ApiError";
  }
}

export interface LabApi {
  listLookups(): Promise<Lookups>;
  listSuppliers(): Promise<Supplier[]>;
  listMaterials(): Promise<Material[]>;
  createMaterial(actor: Person, name: string): Promise<Material>;
  saveMaterial(actor: Person, material: Material): Promise<Material>;
  addSupplier(actor: Person, name: string): Promise<Supplier>;

  /**
   * The receipts people work with: everything still on its way, and what was finished lately.
   * Older records are reached through `searchArchive`, `getReport` and `getReceipt`.
   */
  listReceipts(): Promise<Receipt[]>;
  /** One receipt, also one that left the working list long ago. */
  getReceipt(id: string): Promise<Receipt>;
  receiptHints(materialId: string, supplierId: string, lot: string): Promise<ReceiptHints>;
  /** A page of the archive of the three systems: filtered, sorted and counted where the records are kept. */
  searchArchive(actor: Person, query: ArchiveQuery): Promise<ArchivePage>;
  /** The figures of the materials summary. */
  getReport(actor: Person, query: ReportQuery): Promise<Report>;
  /** Keeps a file. It belongs to a record once that record names it. */
  uploadFile(actor: Person, file: File): Promise<Attachment>;
  /** Where a kept file opens, or null when only its name is known. */
  fileHref(id: string): string | null;
  /** Stage 1: the warehouse for deliveries, the lab manager for samples that reach the lab directly. */
  registerReceipt(actor: Person, input: RegisterInput): Promise<Receipt>;
  /** Stage 2, quality officer. */
  checkQuality(actor: Person, id: string, input: QcInput): Promise<Receipt>;
  /** Stage 3, lab manager or deputy: one chemist or several. */
  assignSample(actor: Person, id: string, chemists: string[]): Promise<Receipt>;
  /** Stage 4, any chemist of the team, also one the sample was not given to. */
  takeSample(actor: Person, id: string, code: string): Promise<Receipt>;
  /** Lab manager or deputy: a sample being tested goes to another chemist, when the one who took it is away or has left. */
  handOver(actor: Person, id: string, chemist: string): Promise<Receipt>;
  /** Stage 5, chemist. The verdict is derived from the saved value, never sent by the client. */
  setResult(actor: Person, id: string, testId: string, field: "lab" | "sup", value: string): Promise<SetResultOutcome>;
  saveTrials(actor: Person, id: string, extras: ExtraTrials): Promise<Receipt>;
  finishTrials(actor: Person, id: string): Promise<Receipt>;
  /** Lab manager, on any failure. */
  decide(actor: Person, id: string, kind: "resample" | "retest" | "concession" | "reject", why: string): Promise<Receipt>;
  /** Lab manager: a result that failed was corrected to a pass; the manager confirms the correction, and the record goes on. */
  confirmCorrection(actor: Person, id: string): Promise<Receipt>;
  /** Takes back the last final step on a receipt, while the warehouse and Purchasing have not been told. */
  undo(actor: Person, id: string): Promise<Receipt>;
  /** Only the person who did the step can take it back, and only until the decision is passed on. */
  canUndo(actor: Person, id: string): Promise<boolean>;

  listNotices(to: RoleId): Promise<Notice[]>;
  markNoticeRead(id: string): Promise<void>;

  listDevelopments(): Promise<Development[]>;
  saveDevelopment(actor: Person, development: Development): Promise<Development>;
  /** The lab manager or the deputy. */
  createDevelopment(actor: Person, input: NewDevelopmentInput): Promise<Development>;
  listProjects(): Promise<Project[]>;
  createProject(actor: Person, input: NewProjectInput): Promise<Project>;
  saveProject(actor: Person, project: Project): Promise<Project>;

  /** Demo only: back to the starting data. */
  reset(): Promise<void>;
}
