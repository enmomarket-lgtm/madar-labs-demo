/* The open receipt: who it is, where it stands on the six stages, and the one thing this person can do now. */
import { FileText, PanelRight, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useMaterials, useSuppliers } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Banner, Code, ReceiptStatus } from "@/components/lab";
import { ReportDialog } from "@/components/report-dialog";
import { Tracker } from "@/components/tracker";
import { Button } from "@/components/ui/button";
import { seesResults, shownState, type Queues } from "@/domain/queues";
import { evaluate, isOpen } from "@/domain/rules";
import type { Receipt } from "@/domain/types";
import { formatStamp } from "@/lib/format";
import { DecisionStage } from "./decision-stage";
import { Bar, Body, ShipmentPanel, WaitBanner } from "./detail-parts";
import { Inspector } from "./inspector";
import { Finale, LabStage } from "./lab-stage";
import { AssignStage, CheckStage, TakeStage, WaitingStage } from "./stages";
import { receiptSteps } from "./steps";

interface Props {
  receipt: Receipt;
  queues: Queues;
  onStageDone: (message: string, id: string) => void;
}

export function ReceiptDetail({ receipt: r, queues, onStageDone }: Props) {
  const { t } = useTranslation(), { user } = useSession();
  const { data: suppliers = [] } = useSuppliers(), { data: materials = [] } = useMaterials();
  const [inspect, setInspect] = useState(false), [report, setReport] = useState(false);
  const ev = evaluate(r), st = ev.state, role = user.id;
  const lab = seesResults(role), mine = role === "chem" && r.assigned?.to === user.name;
  // outside the lab: no failures, and a final result only once it has been passed on
  const seen = shownState(r, role);

  const lead = r.qc && r.qc.result !== "ok" ? <Banner icon={TriangleAlert} tone="warn" title={t("k.remarksBanner")}><bdi>{r.qc.notes}</bdi> <span className="text-muted-foreground">· <bdi>{r.qc.by}</bdi></span></Banner> : null;

  let stage;
  if (st === "check") stage = role === "qc" ? <CheckStage receipt={r} lead={lead} onDone={onStageDone} /> : <WaitingStage receipt={r} lead={lead} state="check" />;
  else if (st === "distribute") stage = role === "dep" ? <AssignStage receipt={r} lead={lead} onDone={onStageDone} /> : <WaitingStage receipt={r} lead={lead} state="distribute" />;
  else if (st === "take") stage = mine ? <TakeStage receipt={r} lead={lead} /> : <WaitingStage receipt={r} lead={lead} state="take" />;
  else if (!lab) stage = (
    // outside the lab: the decision only, never the results
    <>
      <Body>{lead}{isOpen(seen) ? <WaitBanner title={t("lab.inLab")} text={t("lab.inLabText")} /> : <Finale receipt={r} ev={ev} lab={false} />}<ShipmentPanel receipt={r} /></Body>
      <Bar><ReceiptStatus state={seen} pill /><span className="text-muted-foreground">{isOpen(seen) ? t("lab.inLabText") : t("f.sent", { t: formatStamp(r.doneAt ?? r.createdAt) })}</span></Bar>
    </>
  );
  else if (st === "decision" && role === "mgr") stage = <DecisionStage receipt={r} lead={lead} onDone={onStageDone} />;
  else stage = <LabStage receipt={r} queues={queues} lead={lead} onReport={() => setReport(true)} />;

  const fact = "flex items-baseline gap-1.5";
  return (
    <>
      <header className="flex flex-none flex-col gap-4 px-6 pt-5 pb-2.5">
        <div className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h2 id="detail-title" tabIndex={-1} className="text-[1.375rem] leading-tight font-bold outline-none"><bdi>{r.name}</bdi></h2>
            <dl className="mt-1.5 flex flex-wrap gap-x-5.5 gap-y-0.5 text-[0.8125rem]">
              <div className={fact}><dt className="text-muted-foreground">{t("w.num")}</dt><dd className="font-medium"><Code>{r.id}</Code></dd></div>
              <div className={fact}><dt className="text-muted-foreground">{t("w.supplier")}</dt><dd className="font-medium"><bdi>{suppliers.find((s) => s.id === r.supplierId)?.name}</bdi></dd></div>
              <div className={fact}><dt className="text-muted-foreground">{t("w.lot")}</dt><dd className="font-medium"><Code>{r.lot}</Code></dd></div>
              <div className={fact}><dt className="text-muted-foreground">{t("w.qty")}</dt><dd className="font-medium"><bdi>{r.qty} {r.unit}</bdi></dd></div>
            </dl>
          </div>
          <div className="flex flex-none items-center gap-2">
            <ReceiptStatus state={seen} pill />
            {lab && r.taken && st !== "testing" ? <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setReport(true)}><FileText aria-hidden />{t("w.report")}</Button> : null}
            <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setInspect(true)}><PanelRight aria-hidden className="rtl:-scale-x-100" />{t("w.details")}</Button>
          </div>
        </div>
        <Tracker steps={receiptSteps(r, materials.find((m) => m.id === r.materialId), t, seen, lab)} label={t("w.progress")} />
      </header>
      {stage}
      <Inspector receipt={r} open={inspect} onOpenChange={setInspect} />
      {report ? <ReportDialog receipt={r} open onOpenChange={setReport} /> : null}
    </>
  );
}
