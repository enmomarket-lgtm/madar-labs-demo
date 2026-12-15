/**
 * Who sees what. The rules of the lab, applied before anything leaves the server:
 * test results, failures and the reasons of decisions stay inside the lab. The warehouse, the quality officer
 * and Purchasing are sent the stages and, once it has been passed on, the decision. Purchasing alone also gets its reason.
 */
import { seesResults } from "../../src/domain/queues";
import { awaitsRelease, evaluate, isOpen } from "../../src/domain/rules";
import type { LogEntry, Receipt, ReceiptState, RoleId } from "../../src/domain/types";

/** The accounts behind the names on a receipt. Authorisation uses these, never the names. */
export interface Ids {
  registeredBy?: string;
  qcBy?: string;
  assignedBy?: string;
  assignedTo?: string[];
  takenBy?: string;
  chemist?: string;
  decisionBy?: string;
}
/** A receipt as it is stored. */
export type ReceiptDoc = Receipt & { ids: Ids };

/** What happens at the bench. */
const LAB_ONLY = new Set(["log.fail", "log.corrected", "log.entered", "log.trials", "log.trialsDone", "log.decision.resample", "log.decision.retest"]);
/** The end of a receipt: hidden outside the lab until it is passed on, because until then it can be taken back. */
const FINAL = new Set(["log.accepted", "log.decision.concession", "log.decision.reject"]);

/** The state as someone outside the lab may know it. */
export function outsideState(r: ReceiptDoc): ReceiptState {
  const state = evaluate(r).state;
  return state === "decision" || state === "trials" || awaitsRelease(r) ? "testing" : state;
}

function outsideLog(r: ReceiptDoc, role: RoleId, closed: boolean): LogEntry[] {
  return r.log
    .filter((l) => !LAB_ONLY.has(l.key) && (closed || !FINAL.has(l.key)))
    .map((l) => {
      if (!l.key.startsWith("log.decision") || role === "pur" || l.args.why == null) return l;
      return { ...l, args: Object.fromEntries(Object.entries(l.args).filter(([k]) => k !== "why")) };
    });
}

/**
 * The receipt as this person may see it. Names of people still at work on it follow their accounts,
 * so a renamed colleague is still recognised as the one who holds the sample.
 */
export function present(doc: ReceiptDoc, role: RoleId, names: Map<string, string>): Receipt {
  const { ids, ...r } = doc;
  const name = (id: string | undefined, recorded: string) => (id && names.get(id)) || recorded;
  const assigned = r.assigned && { ...r.assigned, to: ids.assignedTo ? ids.assignedTo.map((id, i) => name(id, r.assigned!.to[i] ?? "")) : r.assigned.to };
  const taken = r.taken && { ...r.taken, by: name(ids.takenBy, r.taken.by) };
  const full: Receipt = { ...r, assigned, taken, chemist: name(ids.chemist, r.chemist) };
  if (seesResults(role)) return full;

  const shown = outsideState(doc), closed = !isOpen(shown);
  return {
    ...full,
    tests: [],
    results: {},
    // the certificate of analysis carries results and standards: Purchasing gets its name, not the file
    coaFile: role === "pur" ? undefined : full.coaFile,
    trials: undefined,
    extras: null,
    rounds: [],
    // the decision itself; how far the results were outside the standard is a result, and stays inside the lab
    decision: closed && r.decision ? { kind: r.decision.kind, why: role === "pur" ? r.decision.why : "", by: r.decision.by, at: r.decision.at } : null,
    release: closed ? r.release : null,
    doneAt: closed ? r.doneAt : null,
    log: outsideLog(doc, role, closed),
    shown,
  };
}
