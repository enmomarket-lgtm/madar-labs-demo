/* The open receipt: who it is, where it stands on the six stages, and the one thing this person can do now.
   On a phone: the name, one line for the stage, and three tabs (this step, details, log). */
import { FileText, PanelRight, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { useCanUndo, useMaterials, useReceipts, useSuppliers, useUndo } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Banner, Code, ReceiptStatus } from "@/components/lab";
import { ReportDialog } from "@/components/report-dialog";
import { Segmented } from "@/components/segmented";
import { StageLine, Tracker } from "@/components/tracker";
import { Button } from "@/components/ui/button";
import { mayCorrect, seesResults, shownState, type Queues } from "@/domain/queues";
import { awaitsRelease, evaluate, isOpen, isUncoded, supplierOf, wantsNewSample } from "@/domain/rules";
import type { Receipt } from "@/domain/types";
import { formatStamp } from "@/lib/format";
import { useIsPhone } from "@/lib/use-screen";
import { DecisionStage } from "./decision-stage";
import { Bar, Body, CoaButton, KnownName, LotLinks, ShipmentPanel, SupplierQuestion, Tags, WaitBanner } from "./detail-parts";
import { Inspector, ReceiptFacts, ReceiptLog } from "./inspector";
import { Finale, LabStage } from "./lab-stage";
import { CodeStage, LibraryStage, TriageStage } from "./manager-stages";
import { ReceiveForm } from "./receive-form";
import { SampleForm } from "./sample-form";
import { AssignStage, CheckStage, NewSampleStage, TakeStage, WaitingStage } from "./stages";
import { receiptSteps } from "./steps";

interface Props {
  receipt: Receipt;
  queues: Queues;
  onStageDone: (message: string, id: string, gone?: string[]) => void;
}

export function ReceiptDetail({ receipt: r, queues, onStageDone }: Props) {
  const { t } = useTranslation(), { user } = useSession();
  const { data: suppliers = [] } = useSuppliers(), { data: materials = [] } = useMaterials(), { data: receipts = [] } = useReceipts();
  const [params, setParams] = useSearchParams();
  const [inspect, setInspect] = useState(false), [report, setReport] = useState(false);
  const { data: canUndo, refetch: askUndo } = useCanUndo(r.id), undo = useUndo(), navigate = useNavigate(), { pathname } = useLocation();
  const phone = useIsPhone(), [view, setView] = useState<"step" | "details" | "log">("step");
  // taking a step back has no way back itself: the button asks for a second press, and forgets the first after a few seconds
  const [sureFor, setSureFor] = useState(""), sure = sureFor === r.id;
  useEffect(() => {
    if (!sureFor) return;
    const id = window.setTimeout(() => setSureFor(""), 6000);
    return () => window.clearTimeout(id);
  }, [sureFor]);
  const ev = evaluate(r), st = ev.state, role = user.id;
  const lab = seesResults(role), chem = role === "chem";
  // the lab's management gives the samples out: the manager or the deputy
  const gives = role === "dep" || role === "mgr";
  // outside the lab: no failures, and a final result only once it has been passed on
  const seen = shownState(r, role);

  const correcting = params.has("correct") && mayCorrect(r, receipts, role) && suppliers.length > 0, was = useRef(correcting);
  // the form opens and closes in place: the keyboard goes on from its title, or from the record's
  useEffect(() => {
    if (was.current === correcting) return;
    was.current = correcting;
    const id = window.setTimeout(() => document.getElementById("detail-title")?.focus(), 60);
    return () => window.clearTimeout(id);
  }, [correcting]);

  const remarks = r.qc && r.qc.result !== "ok" ? <Banner icon={TriangleAlert} tone="warn" title={t("k.remarksBanner")}><bdi>{r.qc.notes}</bdi> <span className="text-muted-foreground">· <bdi>{r.qc.by}</bdi></span></Banner> : null;
  const lead = <>{remarks}<SupplierQuestion receipt={r} /><KnownName receipt={r} /></>;

  let stage;
  if (st === "triage") stage = role === "mgr" ? <TriageStage receipt={r} lead={lead} onDone={onStageDone} /> : <WaitingStage receipt={r} lead={lead} state="triage" />;
  else if (st === "library") stage = <LibraryStage receipt={r} lead={lead} onDone={onStageDone} />;
  // the code can be given from the first day, while the quality check is still to come
  else if (role === "mgr" && isUncoded(r)) stage = <CodeStage receipt={r} lead={lead} onDone={onStageDone} />;
  else if (st === "coding") stage = <WaitingStage receipt={r} lead={lead} state="coding" />;
  else if (st === "check") stage = role === "qc" ? <CheckStage receipt={r} lead={lead} onDone={onStageDone} /> : <WaitingStage receipt={r} lead={lead} state="check" />;
  else if (st === "distribute") stage = gives ? <AssignStage receipt={r} lead={lead} onDone={onStageDone} /> : <WaitingStage receipt={r} lead={lead} state="distribute" />;
  // every chemist sees the sample and can take it, also when it was given to a colleague
  else if (st === "take") stage = chem ? <TakeStage receipt={r} lead={lead} forColleague={!r.assigned?.to.includes(user.name)} /> : <WaitingStage receipt={r} lead={lead} state="take" />;
  // the quality officer takes the new sample the manager asked for; it is wanted until the lab has a result for it
  else if (role === "qc" && wantsNewSample(r)) stage = <NewSampleStage receipt={r} lead={lead} onDone={onStageDone} />;
  else if (!lab) stage = (
    // outside the lab: the decision only, never the results
    <>
      <Body>{lead}{isOpen(seen) ? <WaitBanner title={t("lab.inLab")} text={t("lab.inLabText")} /> : <Finale receipt={r} ev={ev} lab={false} />}<ShipmentPanel receipt={r} /></Body>
      <Bar><ReceiptStatus state={seen} pill /><span className="text-muted-foreground">{isOpen(seen) ? t("lab.inLabText") : t("f.sent", { t: formatStamp(r.doneAt ?? r.createdAt) })}</span></Bar>
    </>
  );
  else if ((st === "decision" && role === "mgr") || (st === "approval" && gives)) stage = <DecisionStage receipt={r} lead={lead} onDone={onStageDone} />;
  else stage = <LabStage receipt={r} queues={queues} lead={lead} onReport={() => setReport(true)} />;

  // Correcting the registration takes the place of the record until it is saved or left.
  // The step stays in place behind it, as on a phone behind the other tabs, so what was typed in it is kept.
  if (correcting) {
    const close = () => { setInspect(false); const next = new URLSearchParams(params); next.delete("correct"); setParams(next, { replace: true }); };
    return (
      <>
        {r.kind === "sample" ? <SampleForm correct={r} onClose={close} /> : <ReceiveForm correct={{ receipt: r, supplier: supplierOf(r, suppliers) }} onClose={close} />}
        <div hidden className="contents">{stage}</div>
      </>
    );
  }

  const supplier = supplierOf(r, suppliers);
  const steps = receiptSteps(r, materials.find((m) => m.id === r.materialId), t, seen, lab);
  // The step this person did last on this record stays his to take back while nobody has gone on from it: the message that offers it lasts ten seconds, a mistake is often seen later.
  // A decision on its way to the warehouse has its own button, beside the countdown.
  const takeBack = () => undo.mutate(r.id, {
    onSuccess: (out) => {
      setSureFor("");
      toast(t("toast.undoneStep"), { id: "stage" });
      // the lots of a quality check become one delivery again: the record has another number
      if (out.id !== r.id) void navigate(pathname.replace(/[^/]+$/, out.id));
      window.setTimeout(() => document.getElementById("detail-title")?.focus(), 120);
    },
    onError: () => void askUndo(),
  });
  const undoButton = canUndo && !awaitsRelease(r) ? (
    <Button type="button" variant={sure ? "destructive" : "outline"} size="sm" className="rounded-full" disabled={undo.isPending} aria-label={sure ? undefined : t("f.undoStep")} title={sure ? undefined : t("f.undoStep")}
      onClick={sure ? takeBack : () => setSureFor(r.id)} onBlur={() => setSureFor("")}>
      <RotateCcw aria-hidden />{t(sure ? "f.undoSure" : "f.undo")}
    </Button>
  ) : null;
  const reportButton = lab && r.taken && st !== "testing" ? <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setReport(true)}><FileText aria-hidden />{t("w.report")}</Button> : null;

  if (phone) return (
    <>
      <header className="flex flex-none flex-col gap-3 px-4 pt-4 pb-1">
        <div>
          <h2 id="detail-title" tabIndex={-1} className="text-xl leading-snug font-bold outline-none"><bdi>{r.name}</bdi></h2>
          <p className="mt-0.5 truncate text-[0.8125rem] text-muted-foreground"><Code>{r.id}</Code> · {supplier ? <><bdi>{supplier}</bdi> · </> : null}<bdi>{r.qty} {r.unit}</bdi></p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ReceiptStatus state={seen} pill /><Tags receipt={r} />
          {/* a closed record has the report as its main button, at the bottom */}
          {undoButton || (reportButton && isOpen(st)) ? <span className="ms-auto flex flex-wrap items-center gap-2">{undoButton}{isOpen(st) ? reportButton : null}</span> : null}
        </div>
        <LotLinks receipt={r} />
        <StageLine steps={steps} label={t("w.progress")} />
        <Segmented name="rtab" label={t("w.tabs")} value={view} onChange={setView} className="flex w-full flex-nowrap *:min-w-0 *:flex-1"
          options={[{ value: "step", id: "rtab-step", label: !isOpen(seen) ? t("step.result") : lab && st === "testing" ? t("w.tests") : t("w.tab.step") }, { value: "details", id: "rtab-details", label: t("w.details") }, { value: "log", id: "rtab-log", label: t("w.tab.log") }]} />
      </header>
      {/* the step stays in place behind the other tabs, so what was typed in it is kept */}
      <div hidden={view !== "step"} className="contents">{stage}</div>
      {view === "details" ? <Body><div><CoaButton receipt={r} /></div><ReceiptFacts receipt={r} /></Body> : view === "log" ? <Body><ReceiptLog receipt={r} /></Body> : null}
      {report ? <ReportDialog receipt={r} open onOpenChange={setReport} /> : null}
    </>
  );

  const fact = "flex items-baseline gap-1.5";
  return (
    <>
      <header className="flex flex-none flex-col gap-4 px-4 pt-4 pb-2.5 lg:px-6 lg:pt-5">
        <div className="flex flex-wrap items-start gap-x-4 gap-y-2.5">
          <div className="min-w-0 flex-1 basis-64">
            <div className="flex flex-wrap items-center gap-2"><h2 id="detail-title" tabIndex={-1} className="text-[1.375rem] leading-tight font-bold outline-none"><bdi>{r.name}</bdi></h2><Tags receipt={r} /></div>
          </div>
          <div className="flex flex-none flex-wrap items-center gap-2">
            <ReceiptStatus state={seen} pill />
            <CoaButton receipt={r} />
            {reportButton}
            {undoButton}
            <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setInspect(true)}><PanelRight aria-hidden className="rtl:-scale-x-100" />{t("w.details")}</Button>
          </div>
        </div>
        <dl className="-mt-2.5 flex flex-wrap gap-x-5.5 gap-y-0.5 text-[0.8125rem]">
          <div className={fact}><dt className="text-muted-foreground">{t(r.kind === "sample" ? "ls.num" : "w.num")}</dt><dd className="font-medium"><Code>{r.id}</Code></dd></div>
          {([["w.supplier", supplier], ["n.maker", r.maker], ["n.origin", r.origin]] as const).map(([k, v]) => (v ? <div key={k} className={fact}><dt className="text-muted-foreground">{t(k)}</dt><dd className="font-medium"><bdi>{v}</bdi></dd></div> : null))}
          {r.lot ? <div className={fact}><dt className="text-muted-foreground">{t("w.lot")}</dt><dd className="font-medium"><Code>{r.lot}</Code></dd></div> : null}
          <div className={fact}><dt className="text-muted-foreground">{t("w.qty")}</dt><dd className="font-medium"><bdi>{r.qty} {r.unit}</bdi>{r.lotCount > 1 ? <> · {t("lot.together", { n: r.lotCount })}</> : null}</dd></div>
        </dl>
        <LotLinks receipt={r} />
        <Tracker steps={steps} label={t("w.progress")} />
      </header>
      {/* the same element as on a phone, in the same place: a phone turned on its side keeps what was typed */}
      <div className="contents">{stage}</div>
      <Inspector receipt={r} open={inspect} onOpenChange={setInspect} />
      {report ? <ReportDialog receipt={r} open onOpenChange={setReport} /> : null}
    </>
  );
}
