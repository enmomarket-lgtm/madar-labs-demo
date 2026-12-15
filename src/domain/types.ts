/** Domain types. They describe the lab's records, not any screen. */

/** The code of a role. Purchasing ("pur") is outside the lab: it is told each decision and, for a concession or a rejection, the reason. */
export type RoleId = "wh" | "qc" | "dep" | "chem" | "mgr" | "pur";
export type Role = "warehouse" | "qc" | "deputy" | "chemist" | "manager" | "purchasing";

export interface Person {
  /** The role code: every screen asks "is this the manager?" through it. */
  id: RoleId;
  name: string;
  initials: string;
  role: Role;
  /** With a server: the account behind the person. Missing in the browser-only demo. */
  uid?: string;
  username?: string;
  /** May create accounts and reset passwords. */
  admin?: boolean;
  /** A password given by an administrator must be replaced at the first sign-in. */
  mustChangePassword?: boolean;
  /** Signs in with a code from an authenticator app after the password. */
  twoFactor?: boolean;
  /** The server obliges this person to use such a code, and it is not set up yet: nothing opens before it is. */
  mustSetUpTwoFactor?: boolean;
  /** The server's rule obliges this person to use such a code: it cannot be switched off. */
  twoFactorRequired?: boolean;
  /** With a server: where this person's alerts are also sent, and whether they left that on. */
  email?: string | null;
  emailAlerts?: boolean;
  /** The language the server last knew this person to read the product in: their letters are written in it. */
  lang?: "ar" | "fr" | "en" | null;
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
  /** The tests and their standards. Outside the lab the server sends none of them: only `testCount`. */
  tests: TestSpec[];
  /** How many tests the material has: what a delivery form outside the lab needs to know. */
  testCount?: number;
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
  /** A value outside the standard corrected to one inside it: the lab manager confirmed the correction. Until then the record waits for them. */
  ok?: { by: string; at: number };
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

/** One result outside its standard, and how far: kept with the decision taken on it, and printed in its report. */
export interface Deviation {
  test: string;
  unit: string;
  /** the result as it was entered */
  value: string;
  /** which limit it crossed; "text" for a test judged by its description */
  side: "max" | "min" | "text";
  /** that limit, or for a description the one expected */
  limit: string;
  /** how far beyond the limit, in the test's unit; null for a description */
  by: number | null;
  /** that distance as a share of the limit, in percent with one decimal; null for a description or a limit of zero */
  pct: number | null;
}

export interface Decision {
  kind: "concession" | "reject";
  why: string;
  by: string;
  at: number;
  /**
   * What was outside the standard when the decision was taken, worked out by the system, so that the reason written
   * can be read beside the size of what it accepts. Decisions taken before it was kept have none: the screens work it out
   * from the results, which cannot change after a decision.
   */
  deviations?: Deviation[];
}

export interface Round {
  kind: "resample" | "retest";
  at: number;
  by: string;
  results: Record<string, ResultCell>;
  /** Names of the tests that failed, and "trials.prod" or "trials.stab" for an extra trial that failed. */
  failed: string[];
  /** The extra trials as they were, when the material has them. Rounds kept before this was added have none. */
  extras?: ExtraTrials | null;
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
  /** The name of the supplier's certificate. */
  coa: string;
  /** The certificate itself, when the file was uploaded. */
  coaFile?: string;
  createdAt: number;
  registeredBy: string;
  /** A bulk delivery, or a small sample (often brought straight to the lab). Missing on older records: a delivery. */
  kind?: "delivery" | "sample";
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
  /**
   * Set by the server for people outside the lab, who are not sent the tests or the results:
   * the state as they may see it. `evaluate` takes it as given.
   */
  shown?: ReceiptState;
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
  | "retest"
  /** The decision was passed on to the warehouse and to Purchasing. `args.value` is the outcome. */
  | "informed";

export interface Notice {
  id: string;
  to: RoleId;
  kind: NoticeKind;
  rid: string;
  t: number;
  read: boolean;
  /** `why`: the reason of a concession or a rejection, in Purchasing's alert only. */
  args: { test?: string; value?: string; why?: string };
  /** The name of the material, sent by the server so that an alert about an older record still says what it is about. */
  name?: string;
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
  /** Counts the saves of this file. A save built on an older one that a colleague has since replaced is refused, not merged. */
  version?: number;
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
  materials: string[];
  trials: ProjectTrial[];
  decision?: FileDecision;
  /** As for a development file. */
  version?: number;
}

export interface Database {
  suppliers: Supplier[];
  materials: Material[];
  receipts: Receipt[];
  developments: Development[];
  projects: Project[];
  notifications: Notice[];
  nextReceipt: number;
}
