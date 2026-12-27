/* Inside the lab: entering results, extra trials, waiting for the manager, and the final result. */
import { ArrowRight, Check, Clock, FileText, Hourglass, LoaderCircle, RotateCcw, RotateCw, Send, TriangleAlert, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { toast } from "sonner";
import { useCanUndo, useFinishTrials, useUndo } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Banner, ReceiptStatus } from "@/components/lab";
import { TestBar } from "@/components/test-bar";
import { Button } from "@/components/ui/button";
import { sortQueue, type Queues } from "@/domain/queues";
import { analysts, evaluate, failedTests, isLocked, isOpen, trialsMissing, wantsNewSample } from "@/domain/rules";
import type { Evaluation, Receipt } from "@/domain/types";
import { announce } from "@/lib/announce";
import { formatStamp, formatTime } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { Bar, barButtons, Body, mainButton, sideButton } from "./detail-parts";
import { JoinedMaterial } from "./manager-stages";
import { TestsPanel } from "./tests-table";
import { EarlierTrials, TrialsPanel, useTrialsDraft } from "./trials-panel";
import { UseRemarks } from "./use-remarks";

/** The closing card: the result, who decided, and who is told. */
export function Finale({ receipt: r, ev, lab }: { receipt: Receipt; ev: Evaluation; lab: boolean }) {
  const { t } = useTranslation();
  const sample = r.kind === "sample", bad = ev.state === "rejected", pending = !!r.release && !r.release.sent;
  const Mark = pending ? LoaderCircle : Send;
  const told = "inline-flex items-center gap-1.5 rounded-full bg-card/80 px-2.5 py-0.5 font-medium";
  return (
    <div className={cn("animate-rise flex items-start gap-4 rounded-2xl p-5", bad ? "bg-bad-soft" : "bg-ok-soft")}>
      <svg viewBox="0 0 44 44" aria-hidden className="animate-seal size-11 shrink-0">
        <circle cx="22" cy="22" r="22" className={bad ? "fill-bad-mark" : "fill-ok-mark"} />
        <path d={bad ? "M15 15l14 14M29 15L15 29" : "M13 22.5l6 6L31 16"} fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="min-w-0 flex-1">
        <h2 className={cn("text-lg font-bold", bad ? "text-bad" : "text-ok")}>{t((sample ? "f.sample." : bad && r.lotCount > 1 ? "f.lot." : "f.") + ev.state)}</h2>
        {r.decision ? (
          <p>{lab ? <><bdi>{r.decision.why}</bdi><br /></> : null}<span className="text-ink-2">{t("f.by", { by: r.decision.by, at: formatStamp(r.decision.at) })}</span></p>
        ) : <p>{lab ? t("f.acceptedText", { n: ev.total }) : null}{r.approved ? <span className="text-ink-2"> {t("f.approvedBy", { by: r.approved.by, at: formatStamp(r.approved.at) })}</span> : null}</p>}
        {lab && r.decision?.withoutTrials ? <p className="font-medium text-warn">{t("f.without", { trials: r.decision.withoutTrials.map((k) => t("x." + k)).join(", ") })}</p> : null}
        {sample && bad ? <p className="mt-1 text-[0.8125rem] text-ink-2">{t("d.thenLab")}</p> : (
          <ul aria-label={t("f.told")} className="mt-2.5 flex flex-wrap items-center gap-2 text-[0.8125rem]">
            {/* an approved sample concerns Purchasing only; the warehouse has no part in it */}
            {sample ? null : <li className={told}><Mark aria-hidden className={cn("size-3.5", pending && "animate-spin")} />{t("f.wh")} · {t("f.only")}</li>}
            <li className={told}><Mark aria-hidden className={cn("size-3.5", pending && "animate-spin")} />{t("f.pu")} · {t(sample ? "f.approvedMaterial" : r.decision ? "f.withWhy" : "f.only")}</li>
            <li className="flex items-center gap-1.5"><Assume id="inform" /></li>
          </ul>
        )}
      </div>
    </div>
  );
}

interface Props {
  receipt: Receipt;
  queues: Queues;
  lead?: ReactNode;
  onReport: () => void;
}

export function LabStage({ receipt: r, queues, lead, onReport }: Props) {
  const { t } = useTranslation(), { user } = useSession();
  const ev = evaluate(r), st = ev.state, closed = !isOpen(st);
  // any chemist can finish what a colleague started; who received the sample stays on the record
  const works = user.id === "chem", forColleague = works && r.chemist !== user.name;
  const editable = works && !isLocked(r) && (st === "testing" || st === "decision" || st === "approval");
  const pending = closed && !!r.release && !r.release.sent;

  const trials = useTrialsDraft(r), finish = useFinishTrials(), undo = useUndo();
  const { data: canUndo } = useCanUndo(r.id);
  const [saves, setSaves] = useState(0), [triedTrials, setTriedTrials] = useState(false), [finishing, setFinishing] = useState(false);
  const now = useNow(1000, pending);
  const missing = triedTrials && trials.extras ? trialsMissing({ extras: trials.extras }) : [];

  const finishTrials = () => {
    const x = trials.extras;
    if (!x) return;
    const miss = trialsMissing({ extras: x });
    if (miss.length) {
      setTriedTrials(true);
      const first = miss[0], row = first.startsWith("stab") ? first.slice(4) : "";
      const id = first === "dept" ? "p-dept" : first === "qty" ? "p-qty" : first === "prodVerdict" ? "pv-ok" : !x.stab?.rows[+row]?.prop.trim() ? `prop-${row}` : x.stab.rows[+row].after ? `sv${row}-ok` : `after-${row}`;
      document.getElementById(id)?.focus();
      return;
    }
    setTriedTrials(false);
    // a second press while the first is on its way would be refused, and say "not saved" about a step that worked
    setFinishing(true);
    void trials.flush().then(() => finish.mutateAsync(r.id)).then((after) => { if (evaluate(after).state === "approval") announce(t("say.approval")); }).catch(() => undefined).finally(() => setFinishing(false));
  };
  const nextEmpty = () => {
    const el = Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-lab]")).find((x) => !x.value);
    el?.focus();
  };

  /* ---------- what is shown ---------- */
  const stab = r.extras?.stab, running = !!stab && now < stab.start + stab.days * 864e5;
  const body: ReactNode[] = [];
  const last = r.rounds[r.rounds.length - 1];
  if (forColleague && isOpen(st)) body.push(<Banner key="colleague" icon={Users} title={t("w.colleague", { name: r.chemist })}>{t("w.colleagueText")}</Banner>);
  if (last && st === "testing") body.push(<Banner key="round" icon={RotateCw} tone="warn" title={t("w.round." + last.kind)}>{t("w.roundText", { n: r.rounds.length + 1, by: last.by })}
    {/* the bench is not held up: the chemist can start, and sees whether the new sample has been handed over */}
    {last.kind === "resample" && r.kind === "delivery" ? <span className="block">{last.taken ? t("w.newSampleBy", { by: last.taken.by, at: formatStamp(last.taken.at) }) : wantsNewSample(r) ? <>{t("w.newSampleWait")} <Assume id="newsample" /></> : null}</span> : null}
  </Banner>);
  if (st === "decision") body.push(<Banner key="withmgr" icon={Clock} tone="warn" title={t("w.withMgr")}>{t("w.withMgrText")} {editable ? t(ev.fails ? "w.failFix" : "w.failFixTrial") : ""}</Banner>);
  if (st === "approval") body.push(<Banner key="approval" icon={Clock} tone="ok" title={t("ap.wait")}>{t("ap.waitText")}</Banner>);
  if (st === "trials") body.push(<Banner key="trialsb" icon={Hourglass} tone="trial" title={<span className="inline-flex items-center gap-1.5">{t("x.banner")}<Assume id="trials" /></span>}>{t("x.bannerText")} {running ? t("x.early") : null}</Banner>);
  const trialsPanel = (canEdit: boolean) => (trials.extras ? <TrialsPanel key="trials" extras={trials.extras} editable={canEdit} missing={missing} onChange={trials.change} onSave={() => void trials.flush()} /> : null);
  if (closed) body.push(<Finale key="finale" receipt={r} ev={ev} lab />, <JoinedMaterial key="joined" receipt={r} />, <UseRemarks key="use" receipt={r} />, <TestsPanel key="tests" receipt={r} editable={editable} onSaved={() => setSaves((n) => n + 1)} />, trialsPanel(false));
  else if (st === "trials") body.push(trialsPanel(works), <TestsPanel key="fold" receipt={r} folded />);
  else {
    body.push(<TestsPanel key="tests" receipt={r} editable={editable} onSaved={() => setSaves((n) => n + 1)} />);
    if (r.extras && (st === "approval" || st === "decision")) body.push(trialsPanel(false));
    if (st === "testing" && ev.fails) {
      const when = r.log.filter((l) => l.key === "log.fail").pop();
      body.push(
        <Banner key="failing" icon={TriangleAlert} tone="bad" title={<>{t("w.failCount", { count: ev.fails })}: {failedTests(r).map((x, i) => <span key={x.id}>{i ? ", " : ""}<bdi>{x.name}</bdi></span>)}</>}>
          {t("w.failText", { time: when ? formatTime(when.t) : "" })} {t("w.failFix")}
        </Banner>,
      );
    }
  }

  body.push(<EarlierTrials key="earlier" receipt={r} />);

  /* ---------- the bar under it ---------- */
  let bar: ReactNode;
  if (st === "testing" && editable) bar = (
    <>
      <TestBar receipt={r} className="max-md:hidden" />
      <div>
        <div className="text-base font-semibold">{t("w.entered", { n: ev.filled, m: ev.total })}</div>
        <span key={saves} className={cn("flex items-center gap-1 text-xs text-muted-foreground", saves > 0 && "animate-rise text-ok")}><Check aria-hidden className="size-3.5" />{t("w.saved")}</span>
      </div>
      {/* on a phone the banner above the bar says it already */}
      {ev.fails ? <span className="inline-flex items-center gap-1.5 rounded-full bg-bad-soft px-3 py-1 text-[0.8125rem] font-medium text-bad max-md:hidden"><TriangleAlert aria-hidden className="size-3.5" />{t("w.failCount", { count: ev.fails })} · {t("w.alerted")}</span> : null}
      <Button type="button" className={mainButton + " ms-auto"} onClick={nextEmpty}>{t("w.nextEmpty")}<ArrowRight aria-hidden className="rtl:-scale-x-100" /></Button>
    </>
  );
  else if (st === "testing") bar = (
    <>
      <TestBar receipt={r} />
      <div><div className="text-base font-semibold">{t("w.beingTested", { who: analysts(r).join(", ") })}</div><span className="text-xs text-muted-foreground">{t("w.entered", { n: ev.filled, m: ev.total })}</span></div>
    </>
  );
  else if (st === "decision") bar = <><ReceiptStatus state="decision" pill /><span className="text-muted-foreground">{t("w.withMgr")}</span></>;
  else if (st === "approval") bar = <><ReceiptStatus state="approval" pill /><span className="text-muted-foreground">{t("ap.waitText")}</span></>;
  else if (st === "trials") bar = (
    <>
      {/* on a phone the chemist's button takes the bar; for anyone else the status is all the bar has to say */}
      <span className={cn("contents", works && "max-md:hidden")}><ReceiptStatus state="trials" pill /></span>
      {missing.length ? <span role="alert" className="flex items-center gap-1 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5" />{t("x.missing")}</span> : null}
      {works ? <Button type="button" className={mainButton + " ms-auto"} disabled={finishing || finish.isPending} onClick={finishTrials}>{t("x.finish")}</Button> : null}
    </>
  );
  else {
    const next = sortQueue("todo", queues.todo.filter((x) => x.id !== r.id && isOpen(evaluate(x).state)))[0];
    bar = (
      <>
        {pending ? (
          <>
            <LoaderCircle aria-hidden className="size-4 animate-spin text-muted-foreground" />
            <span>{t(r.kind === "sample" ? (st === "rejected" ? "f.closingIn" : "f.sendingSample") : "f.sendingIn", { n: Math.max(0, Math.ceil(((r.release?.at ?? 0) - now) / 1000)) })}</span>
            {canUndo ? <Button type="button" variant="outline" className={sideButton} disabled={undo.isPending} onClick={() => undo.mutate(r.id, { onSuccess: () => toast(t("toast.undone"), { id: "decision" }) })}><RotateCcw aria-hidden />{t("f.undo")}</Button> : null}
          </>
        ) : <span className="contents max-md:hidden"><ReceiptStatus state={st} pill /><span className="text-muted-foreground">{t(r.kind === "sample" ? (st === "rejected" ? "f.closedAt" : "f.sentSample") : "f.sent", { t: formatStamp(r.doneAt ?? r.createdAt) })}</span></span>}
        <div className={barButtons}>
          {next ? <Button asChild variant="outline" className={sideButton}><Link to={`/raw/work/${next.id}`}>{t("f.next")}<ArrowRight aria-hidden className="rtl:-scale-x-100" /></Link></Button> : null}
          <Button type="button" className={mainButton} onClick={onReport}><FileText aria-hidden />{t("f.openReport")}</Button>
        </div>
      </>
    );
  }

  return <><Body>{lead}{body}</Body><Bar>{bar}</Bar></>;
}
