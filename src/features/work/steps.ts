/* The progress line of one receipt: six stages, plus extra trials and a decision when they apply. */
import type { TFunction } from "i18next";
import type { TrackerStep } from "@/components/tracker";
import { evaluate, isOpen } from "@/domain/rules";
import type { Material, Receipt, ReceiptState } from "@/domain/types";
import { formatWhen } from "@/lib/format";

const by = (who: string, at: number) => `${who} · ${formatWhen(at)}`;

/** `st` is the state as the reader sees it; `lab` is false for the warehouse and the quality officer, who are not shown failures or trials. */
export function receiptSteps(r: Receipt, material: Material | undefined, t: TFunction, st: ReceiptState, lab: boolean): TrackerStep[] {
  const ev = evaluate(r), closed = !isOpen(st);
  const pos = (["check", "distribute", "take", "testing"] as string[]).indexOf(st);
  const stage = (i: number): TrackerStep["status"] => (pos === -1 || pos > i ? "done" : pos === i ? "current" : "todo");
  const steps: TrackerStep[] = [
    { key: "register", label: t("step.register"), status: "done", sub: by(r.registeredBy, r.createdAt) },
    { key: "check", label: t("step.check"), status: stage(0), sub: r.qc ? by(r.qc.by, r.qc.at) : "" },
    { key: "distribute", label: t("step.distribute"), status: stage(1), sub: r.assigned ? by(r.assigned.by, r.assigned.at) : "" },
    { key: "take", label: t("step.take"), status: stage(2), sub: r.taken ? by(r.taken.by, r.taken.at) : r.assigned ? r.assigned.to.join(", ") : "" },
    { key: "tests", label: t("step.tests"), status: stage(3), sub: r.taken && lab ? `${ev.filled} / ${ev.total}` : "", progress: lab && ev.total ? ev.filled / ev.total : 0 },
  ];
  const need = r.trials ?? material;
  if (lab && (r.extras || (need && (need.prod || need.stab) && pos >= 0)))
    steps.push({ key: "trials", label: t("step.trials"), status: st === "trials" ? "current" : r.extras?.done ? "done" : "todo" });
  if (lab && (st === "decision" || r.decision || r.rounds.length > 0 || ev.fails > 0))
    steps.push({ key: "decision", label: t("step.decision"), status: st === "decision" ? "current" : r.decision ? "done" : "todo", sub: r.decision ? by(r.decision.by, r.decision.at) : "" });
  steps.push({ key: "result", label: t("step.result"), status: closed ? (st === "rejected" ? "result-bad" : "result-ok") : "todo", sub: closed && r.doneAt ? formatWhen(r.doneAt) : "" });
  // in a narrow pane only the time is shown
  return steps.map((s) => ({ ...s, short: s.sub?.includes(" · ") ? s.sub.split(" · ").pop() : s.sub }));
}
