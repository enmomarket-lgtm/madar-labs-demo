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
}

export interface Material {
  id: string;
  code: string;
  name: string;
  unit: string;
  kind: "raw" | "compound";
  suppliers: string[];
  tests: TestSpec[];
  /** Needs a production trial before acceptance. */
  prod: boolean;
  /** Needs a stability test before acceptance. */
  stab: boolean;
  updated: number;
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
}

export interface QcCheck {
  result: "ok" | "remarks";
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
}

export interface Round {
  kind: "resample" | "retest";
  at: number;
  by: string;
  results: Record<string, ResultCell>;
  failed: string[];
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

export interface Receipt {
  id: string;
  materialId: string;
  name: string;
  supplierId: string;
  /** Tests and standards are copied at registration, so later edits to the material do not change this receipt. */
  tests: TestSpec[];
  results: Record<string, ResultCell>;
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
  rounds: Round[];
  release: Release | null;
  doneAt: number | null;
  log: LogEntry[];
}

export type SamplePurpose = "new" | "existing" | "later";

/** A lab sample: a material that reached the lab directly, outside any delivery. It is recorded and kept, never judged. */
export interface LabSample {
  id: string;
  name: string;
  /** Who gave it or where it came from, as typed. Not checked against the approved suppliers. */
  source: string;
  qty: string;
  unit: string;
  purpose: SamplePurpose;
  note: string;
  createdAt: number;
  by: string;
}

export type ReceiptState =
  | "check"
  | "distribute"
  | "take"
  | "testing"
  | "trials"
  | "decision"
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
  | "accepted"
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
  samples: LabSample[];
  developments: Development[];
  projects: Project[];
  notifications: Notice[];
  nextReceipt: number;
  nextSample: number;
}
