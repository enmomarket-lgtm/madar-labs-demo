/** Domain types. They describe the lab's records, not any screen. */

export type RoleId = "wh" | "qc" | "dep" | "chem" | "mgr";
export type Role = "warehouse" | "qc" | "deputy" | "chemist" | "manager";

export interface Person {
  id: RoleId;
  name: string;
  initials: string;
  role: Role;
}

export type LimitType = "min" | "max" | "range" | "text";

/** One test of a material with its standard. */
export interface TestSpec {
  id: string;
  name: string;
  unit: string;
  type: LimitType;
  min: number | null;
  max: number | null;
  /** Expected description, for descriptive tests. */
  text: string;
}

export interface Supplier {
  id: string;
  name: string;
  origin: string;
  /** Typed on a delivery's form: it leaves the list again when that was a mistake. */
  typed?: boolean;
}

export type MaterialKind = "raw" | "pack" | "perfume";
export const MATERIAL_KINDS: MaterialKind[] = ["raw", "pack", "perfume"];
/** The units a quantity can have, the same list on every form. */
export const UNITS = ["kg", "t", "g", "L", "mL", "pcs"];

/** What changes from one supplier of a material to another. */
export interface Source {
  /** The name this supplier sells it under. */
  trade: string;
  /** The factory that makes it; the supplier may only sell it. */
  maker: string;
  /** Country of origin. */
  origin: string;
}

export interface Material {
  id: string;
  code: string;
  /** The scientific name. The same for every supplier, like the coded name. */
  name: string;
  /** The coded name used inside Madar. */
  house: string;
  unit: string;
  kind: MaterialKind;
  suppliers: string[];
  /** By supplier id. A supplier with nothing recorded yet is missing here. */
  sources: Record<string, Source>;
  /** The approved sample or the uncoded delivery this material was created from. */
  fromRecord?: string;
  tests: TestSpec[];
  /** The finished products it goes into, in the lab's own words. From the lab's list; the screens only show it. */
  uses?: string[];
  /** Needs a production trial before acceptance. */
  prod: boolean;
  /** Needs a stability test before acceptance. */
  stab: boolean;
  updated: number;
  /** Who changed what, oldest first. The server writes it. */
  history?: MaterialChange[];
}

/** One change to a material. No `from`: it was added. No `to`: it was removed. */
export interface MaterialChange {
  id: string;
  at: number;
  /** Empty string = the system. */
  by: string;
  what: "created" | "name" | "house" | "code" | "unit" | "kind" | "supplier" | "source" | "test" | "prod" | "stab";
  /** The test or the supplier it is about, so a later change of the same one can be told. */
  ref: string;
  name: string;
  from?: TestSpec | string;
  to?: TestSpec | string;
}

export interface Correction {
  from: string;
  at: number;
  by: string;
}

/** A lab result is kept as typed ("1,5", "<0.1", "ok"); the rules parse it. */
export interface ResultCell {
  lab: string;
  sup: string;
  corrected: Correction[];
  /** Who entered the lab value, and when. Any chemist may finish a colleague's sample. */
  by?: string;
  at?: number;
  /** What the chemist observed during this test. */
  obs?: string;
}

export interface QcCheck {
  /** "ok" when the points below are all in order. */
  result: "ok" | "remarks";
  /** What arrived is the quantity that was registered. */
  quantity: boolean;
  packaging: boolean;
  /** Production dates are clear and written. */
  prodDates: boolean;
  /** Expiry dates are clear and written. */
  expDates: boolean;
  notes: string;
  by: string;
  at: number;
}

export interface Assignment {
  /** One chemist or several. The sample shows for the whole team, and any chemist may take it. */
  to: string[];
  by: string;
  at: number;
}

export interface SampleReceipt {
  by: string;
  at: number;
  code: string;
}

export type Verdict = "" | "ok" | "nok";

export interface ProductionTrial {
  dept: string;
  qty: string;
  obs: string;
  verdict: Verdict;
}

export interface StabilityRow {
  kind: "thermal" | "light";
  cond: string;
  prop: string;
  before: string;
  after: string;
  verdict: Verdict;
}

export interface StabilityTest {
  days: number;
  start: number;
  rows: StabilityRow[];
}

export interface ExtraTrials {
  prod: ProductionTrial | null;
  stab: StabilityTest | null;
  done: boolean;
}

export type DecisionKind = "resample" | "retest" | "concession" | "reject";

export interface Decision {
  kind: "concession" | "reject";
  why: string;
  by: string;
  at: number;
  /** A concession given before these trials were finished. */
  withoutTrials?: ("prod" | "stab")[];
}

/** The lab manager's choice for a lab sample: test it, or keep it in the sample library. */
export interface Triage {
  way: "test" | "library";
  by: string;
  at: number;
}

/** The certificate was looked at and approved. Without it nothing is accepted. */
export interface Approval {
  by: string;
  at: number;
}

/** A problem found in production after the delivery was accepted. */
export interface UseRemark {
  id: string;
  text: string;
  by: string;
  at: number;
}

export type SamplePurpose = "new" | "existing" | "later";

/** Results that were set aside when a new sample or a new test was asked for. They keep their own dated column. */
export interface Round {
  kind: "resample" | "retest";
  at: number;
  by: string;
  results: Record<string, ResultCell>;
  failed: string[];
  /** The trials done in this round, if any. */
  extras?: ExtraTrials;
  /** What the chemist wrote about this round as a whole. */
  note?: string;
  /** A new sample of a delivery: who took it, and when. */
  taken?: { by: string; at: number };
}

export interface LogEntry {
  id: string;
  t: number;
  /** Empty string = the system. */
  who: string;
  key: string;
  args: Record<string, string | number>;
  tone: "" | "ok" | "bad";
}

export interface Release {
  at: number;
  sent: boolean;
}

/**
 * One record the lab works on: one lot of a delivery, or one lab sample.
 * A delivery is one record until the quality officer enters its lots; from then on each lot has its own.
 */
export interface Receipt {
  id: string;
  kind: "delivery" | "sample";
  /** The number of the delivery, shared by its lots. For a sample, its own number. */
  delivery: string;
  lotNo: number;
  lotCount: number;
  /** Empty while the material has no code: an uncoded delivery, or a sample that is not approved yet. */
  materialId: string;
  name: string;
  /** What the warehouse wrote about a material with no code. */
  details: string;
  /** Empty for a sample: where it came from is then `source`, as typed. */
  supplierId: string;
  source: string;
  trade: string;
  maker: string;
  origin: string;
  /** The first delivery ever received from this supplier. */
  newSupplier: boolean;
  /** It came from a supplier who was not approved for this material. The lab manager is asked. */
  otherSupplier?: boolean;
  /** Samples only: what it is for, and the type the material gets when it joins the list. */
  purpose: SamplePurpose;
  materialKind?: MaterialKind;
  triage: Triage | null;
  /** Tests and standards are copied at registration, so later edits to the material do not change this receipt. */
  tests: TestSpec[];
  results: Record<string, ResultCell>;
  /** What the chemist observed about the sample as a whole. `obs` is what was written at registration. */
  note?: string;
  lot: string;
  qty: string;
  unit: string;
  order: string;
  prodDate: string;
  expDate: string;
  samples: number;
  sampler: string;
  obs: string;
  coa: string;
  createdAt: number;
  registeredBy: string;
  /** Where the material will be used: a product, or a factory, lab or warehouse, possibly in another country. */
  application?: string;
  /** The extra trials the material needed on the day of registration. Missing on older records: the material is asked. */
  trials?: { prod: boolean; stab: boolean };
  qc: QcCheck | null;
  assigned: Assignment | null;
  taken: SampleReceipt | null;
  chemist: string;
  extras: ExtraTrials | null;
  decision: Decision | null;
  approved: Approval | null;
  rounds: Round[];
  remarks: UseRemark[];
  release: Release | null;
  doneAt: number | null;
  log: LogEntry[];
}

/** One line of Purchasing's weekly list. */
export interface Expected {
  id: string;
  order: string;
  name: string;
  /** Empty when the material or the supplier is not known to the lab yet. */
  materialId: string;
  supplierId: string;
  supplier: string;
  maker: string;
  origin: string;
  qty: string;
  unit: string;
  /** The day it should arrive. */
  due: number;
  /** The delivery that arrived for it, and when. */
  arrived: { delivery: string; at: number } | null;
}

export type ReceiptState =
  | "triage"
  | "library"
  | "check"
  | "coding"
  | "distribute"
  | "take"
  | "testing"
  | "trials"
  | "decision"
  | "approval"
  | "accepted"
  | "concession"
  | "rejected";

export interface Evaluation {
  verdicts: (boolean | null)[];
  total: number;
  filled: number;
  fails: number;
  needsTrials: boolean;
  state: ReceiptState;
}

export type NoticeKind =
  | "fail"
  | "corrected"
  | "approval"
  | "triage"
  | "uncoded"
  | "newSupplier"
  | "otherSupplier"
  | "noSupplier"
  | "sampleReady"
  | "whAccepted"
  | "whRejected"
  | "remarks"
  | "check"
  | "distribute"
  | "assigned"
  | "resample"
  | "retest";

export interface Notice {
  id: string;
  to: RoleId;
  kind: NoticeKind;
  rid: string;
  t: number;
  read: boolean;
  args: { test?: string; value?: string };
}

export type DevStatus = "testing" | "decision" | "approved" | "rejected" | "stopped";

export interface FileDecision {
  kind: "approve" | "reject" | "stop";
  why: string;
  by: string;
  at: number;
}

export interface FormulaVersion {
  code: string;
  note: string;
  parts: Record<string, number>;
  results: Record<string, string>;
  createdAt: number;
}

/** Module 2: development of an existing product. */
export interface Development {
  id: string;
  name: string;
  base: string;
  owner: string;
  status: DevStatus;
  createdAt: number;
  note: string;
  versions: FormulaVersion[];
  /** Each time the manager asked for another trial, and why. Oldest first. */
  requests?: { why: string; by: string; at: number }[];
  decision?: FileDecision;
}

export interface ProjectTrial {
  code: string;
  note: string;
  result: string;
}

/** Module 3: a new product, from request to decision. */
export interface Project {
  id: string;
  name: string;
  requester: string;
  owner: string;
  status: DevStatus;
  stage: number;
  createdAt: number;
  brief: string;
  research: string;
  /** Materials of the catalogue and lab samples, by id. */
  materials: string[];
  trials: ProjectTrial[];
  decision?: FileDecision;
}

export interface Database {
  suppliers: Supplier[];
  materials: Material[];
  receipts: Receipt[];
  expected: Expected[];
  developments: Development[];
  projects: Project[];
  notifications: Notice[];
  nextReceipt: number;
  nextSample: number;
  nextExpected: number;
}
