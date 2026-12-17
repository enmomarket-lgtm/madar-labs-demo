/** Work lists: each role sees the stage that waits for it (QUE-01, QUE-06 … QUE-10). Pure functions over the receipts. */
import { awaitsRelease, evaluate, isOpen, isUncoded, wantsNewSample } from "./rules";
import type { Development, Project, Receipt, ReceiptState, RoleId } from "./types";

export type QueueTab = "todo" | "other" | "done" | "accepted" | "rejected";
export type Queues = Record<QueueTab, Receipt[]>;

/** Nothing waits for the warehouse after registering. It needs to know what was accepted and what was rejected, without searching. */
export const queueTabs = (role: RoleId): QueueTab[] => (role === "wh" ? ["other", "accepted", "rejected"] : ["todo", "other", "done"]);

export function buildQueues(receipts: Receipt[], role: RoleId, me: string): Queues {
  const st = (r: Receipt) => evaluate(r).state;
  const open = (r: Receipt) => isOpen(st(r));
  const finishing = (r: Receipt) => !open(r) && !!r.release && !r.release.sent;
  const closed = (r: Receipt) => !open(r) && !finishing(r);
  /** Given to me and not taken yet, or taken by me. */
  const mine = (r: Receipt) => (r.taken ? r.chemist === me : !!r.assigned?.to.includes(me));
  /** Just approved or decided by me: it stays in sight while it can still be taken back. */
  const myLast = (r: Receipt) => finishing(r) && (r.decision?.by ?? r.approved?.by) === me;
  const ended = receipts.filter(closed).sort((a, b) => (b.doneAt ?? b.createdAt) - (a.doneAt ?? a.createdAt));
  // the warehouse and the quality officer have no archive, so their lists are complete; for the lab the list holds the latest, the archive the rest
  const wh = role === "wh", done = wh ? [] : role === "qc" ? ended : ended.slice(0, 8);
  const accepted = wh ? ended.filter((r) => st(r) !== "rejected") : [], rejected = wh ? ended.filter((r) => st(r) === "rejected") : [];
  let todo: Receipt[] = [];
  if (role === "mgr") todo = receipts.filter((r) => (["decision", "approval", "triage", "coding"] as ReceiptState[]).includes(st(r)) || (open(r) && isUncoded(r)) || myLast(r));
  if (role === "qc") todo = receipts.filter((r) => st(r) === "check" || wantsNewSample(r));
  if (role === "dep") todo = receipts.filter((r) => st(r) === "distribute" || st(r) === "approval" || myLast(r));
  if (role === "chem") todo = receipts.filter((r) => mine(r) && (["take", "testing", "trials"] as ReceiptState[]).includes(st(r)));
  // everything else on its way is in sight too: what has arrived and was not sampled, and a colleague's sample that anyone can finish
  return { todo, other: receipts.filter((r) => (open(r) || finishing(r)) && !todo.includes(r)), done, accepted, rejected };
}

/** A stability test that is still running: there is nothing to do on it before its last day. */
const running = (r: Receipt, now: number) => evaluate(r).state === "trials" && !!r.extras?.stab && r.extras.stab.start + r.extras.stab.days * 864e5 > now;
/** Oldest first where work waits (QUE-04), with what can only be done later at the end; most recent first for finished records. */
export const sortQueue = (tab: QueueTab, rows: Receipt[], now = Date.now()) =>
  (tab === "done" || tab === "accepted" || tab === "rejected" ? rows : rows.slice().sort((a, b) => Number(running(a, now)) - Number(running(b, now)) || a.createdAt - b.createdAt));

/** Which list a receipt sits in for this person, so opening it selects the right tab. */
export function tabOf(queues: Queues, tabs: QueueTab[], id: string): QueueTab {
  return tabs.find((k) => queues[k].some((r) => r.id === id)) ?? tabs[tabs.length - 1];
}

export interface WaitingCounts {
  raw: number;
  existing: number;
  new: number;
}

/** What waits for a person in each of the three systems (shown on the home screen). */
export function waitingCounts(role: RoleId, me: string, receipts: Receipt[], developments: Development[], projects: Project[]): WaitingCounts {
  const dev = (list: { status: string; owner: string }[]) =>
    list.filter((x) => (role === "mgr" ? x.status === "decision" : role === "chem" ? x.status === "testing" && x.owner === me : false)).length;
  return { raw: role === "wh" ? 0 : buildQueues(receipts, role, me).todo.length, existing: dev(developments), new: dev(projects) };
}

/** Test results stay inside the lab: the warehouse and the quality officer see the decision only. */
export const seesResults = (role: RoleId) => role === "chem" || role === "dep" || role === "mgr";

/**
 * The state as this person sees it. Outside the lab nothing says that a test failed, that trials run or that an approval is due,
 * and a final result appears only once it has been passed on (until then it can still be undone).
 */
export function shownState(r: Receipt, role: RoleId): ReceiptState {
  const state = evaluate(r).state;
  if (seesResults(role)) return state;
  return state === "decision" || state === "trials" || state === "approval" || awaitsRelease(r) ? "testing" : state;
}

/**
 * A mistake made at registration. A delivery: the warehouse or the lab manager until the quality check, then the lab manager while none of its lots is closed.
 * A sample: the lab, until it is closed.
 */
export function mayCorrect(r: Receipt, receipts: Receipt[], role: RoleId): boolean {
  const state = evaluate(r).state;
  if (r.kind === "sample") return seesResults(role) && (isOpen(state) || state === "library");
  if (role !== "wh" && role !== "mgr") return false;
  return r.qc === null || (role === "mgr" && receipts.every((x) => x.delivery !== r.delivery || isOpen(evaluate(x).state)));
}
