/* The progress line of one record: its stages, plus a code, extra trials and a decision when they apply. */
import type { TFunction } from "i18next";
import type { TrackerStep } from "@/components/tracker";
import { evaluate, isOpen, isUncoded } from "@/domain/rules";
import type { Material, Receipt, ReceiptState } from "@/domain/types";
import { formatWhen } from "@/lib/format";

const by = (who: string, at: number) => `${who} · ${formatWhen(at)}`;

/** `st` is the state as the reader sees it; `lab` is false for the warehouse and the quality officer, who are not shown failures or trials. */
export function receiptSteps(r: Receipt, material: Material | undefined, t: TFunction, st: ReceiptState, lab: boolean): TrackerStep[] {
  const ev = evaluate(r), closed = !isOpen(st);
  const sample = r.kind === "sample";
  if (st === "library") return [
    { key: "register", label: t("step.register"), status: "done", sub: by(r.registeredBy, r.createdAt) },
    { key: "library", label: t("step.library"), status: "result-ok", sub: r.triage ? by(r.triage.by, r.triage.at) : "" },
  ];
  // a lab sample starts with the manager's choice of tests, a delivery with the quality check
  const pos = st === "coding" ? 1 : (sample ? ["triage", "distribute", "take", "testing"] : ["check", "distribute", "take", "testing"]).indexOf(st);
  const stage = (i: number): TrackerStep["status"] => (pos === -1 || pos > i ? "done" : pos === i ? "current" : "todo");
  const steps: TrackerStep[] = [
    { key: "register", label: t("step.register"), status: "done", sub: by(r.registeredBy, r.createdAt) },
    sample ? { key: "triage", label: t("step.triage"), status: stage(0), sub: r.triage ? by(r.triage.by, r.triage.at) : "" }
      : { key: "check", label: t("step.check"), status: stage(0), sub: r.qc ? by(r.qc.by, r.qc.at) : "" },
    ...(isUncoded(r) ? [{ key: "coding", label: t("step.coding"), status: st === "coding" ? "current" : "todo" } satisfies TrackerStep] : []),
    { key: "distribute", label: t("step.distribute"), status: st === "coding" ? "todo" : stage(1), sub: r.assigned ? by(r.assigned.by, r.assigned.at) : "" },
    { key: "take", label: t("step.take"), status: stage(2), sub: r.taken ? by(r.taken.by, r.taken.at) : r.assigned ? r.assigned.to.join(", ") : "" },
    { key: "tests", label: t("step.tests"), status: stage(3), sub: r.taken && lab ? `${ev.filled} / ${ev.total}` : "", progress: lab && ev.total ? ev.filled / ev.total : 0 },
  ];
  const need = r.trials ?? material;
  if (lab && (r.extras || (need && (need.prod || need.stab) && pos >= 0)))
    steps.push({ key: "trials", label: t("step.trials"), status: st === "trials" ? "current" : r.extras?.done ? "done" : "todo" });
  // the lab's last word: a decision when something failed, otherwise the approval of the certificate
  if (lab && (st === "decision" || r.decision || ev.fails > 0))
    steps.push({ key: "decision", label: t("step.decision"), status: st === "decision" ? "current" : r.decision ? "done" : "todo", sub: r.decision ? by(r.decision.by, r.decision.at) : "" });
  else if (lab) steps.push({ key: "approval", label: t("step.approval"), status: st === "approval" ? "current" : r.approved ? "done" : "todo", sub: r.approved ? by(r.approved.by, r.approved.at) : "" });
  steps.push({ key: "result", label: t("step.result"), status: closed ? (st === "rejected" ? "result-bad" : "result-ok") : "todo", sub: closed && r.doneAt ? formatWhen(r.doneAt) : "" });
  // in a narrow pane only the time is shown
  return steps.map((s) => ({ ...s, short: s.sub?.includes(" · ") ? s.sub.split(" · ").pop() : s.sub }));
}
