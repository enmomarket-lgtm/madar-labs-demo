/** Work lists: each role sees the stage that waits for it (QUE-01, QUE-06 … QUE-10). Pure functions over the receipts. */
import { awaitsRelease, evaluate, isOpen } from "./rules";
import type { Development, Project, Receipt, ReceiptState, RoleId } from "./types";

export type QueueTab = "todo" | "other" | "done";
export type Queues = Record<QueueTab, Receipt[]>;

/** The warehouse has nothing waiting for it after registering, and Purchasing only reads, so they get two lists instead of three. */
export const queueTabs = (role: RoleId): QueueTab[] => (role === "wh" || role === "pur" ? ["other", "done"] : ["todo", "other", "done"]);

export function buildQueues(receipts: Receipt[], role: RoleId, me: string): Queues {
  const st = (r: Receipt) => evaluate(r).state;
  const open = (r: Receipt) => isOpen(st(r));
  const finishing = (r: Receipt) => !open(r) && !!r.release && !r.release.sent;
  const closed = (r: Receipt) => !open(r) && !finishing(r);
  /** Given to me and not taken yet, or taken by me. */
  const mine = (r: Receipt) => (r.taken ? r.chemist === me : !!r.assigned?.to.includes(me));
  const done = receipts.filter(closed).sort((a, b) => (b.doneAt ?? b.createdAt) - (a.doneAt ?? a.createdAt)).slice(0, role === "pur" ? 60 : 8); // Purchasing reads decisions, so its list of them is longer
  let todo: Receipt[] = [];
  // the manager distributes too (V3, p. 3): a sample nobody has given out yet waits on both lists
  if (role === "mgr") todo = receipts.filter((r) => st(r) === "decision" || st(r) === "distribute" || (finishing(r) && !!r.decision));
  if (role === "qc") todo = receipts.filter((r) => st(r) === "check");
  if (role === "dep") todo = receipts.filter((r) => st(r) === "distribute");
  if (role === "chem") {
    todo = receipts.filter((r) => mine(r) && (st(r) === "take" || st(r) === "testing" || (finishing(r) && !r.decision)));
    // the rest of the team's samples are in sight too: one given to a colleague can be taken when he is away or busy
    const lab = (r: Receipt) => (["take", "testing", "trials", "decision"] as ReceiptState[]).includes(st(r));
    return { todo, other: receipts.filter((r) => lab(r) && !todo.includes(r)), done };
  }
  return { todo, other: receipts.filter((r) => (open(r) || finishing(r)) && !todo.includes(r)), done };
}

/** Oldest first where work waits (QUE-04); most recent first for finished records. */
export const sortQueue = (tab: QueueTab, rows: Receipt[]) => (tab === "done" ? rows : rows.slice().sort((a, b) => a.createdAt - b.createdAt));

/** Which list a receipt sits in for this person, so opening it selects the right tab. */
export function tabOf(queues: Queues, tabs: QueueTab[], id: string): QueueTab {
  return tabs.find((k) => queues[k].some((r) => r.id === id)) ?? "done";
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
  return { raw: role === "wh" || role === "pur" ? 0 : buildQueues(receipts, role, me).todo.length, existing: dev(developments), new: dev(projects) };
}

/** Test results stay inside the lab: the warehouse and the quality officer see the decision only. */
export const seesResults = (role: RoleId) => role === "chem" || role === "dep" || role === "mgr";

/** The systems a role works in. Formulas and new-product files stay inside the lab, as the server sends them. */
export const modulesFor = (role: RoleId): ("raw" | "existing" | "new")[] => (seesResults(role) ? ["raw", "existing", "new"] : ["raw"]);

/**
 * The state as this person sees it. Outside the lab nothing says that a test failed or that trials run,
 * and a final result appears only once it has been passed on (until then it can still be undone).
 */
export function shownState(r: Receipt, role: RoleId): ReceiptState {
  const state = evaluate(r).state;
  if (seesResults(role)) return state;
  return state === "decision" || state === "trials" || awaitsRelease(r) ? "testing" : state;
}
