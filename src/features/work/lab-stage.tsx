/* Inside the lab: entering results, extra trials, waiting for the manager, and the final result. */
import { ArrowRight, Check, ChevronDown, Clock, FileText, Hourglass, LoaderCircle, RotateCcw, RotateCw, Send, TriangleAlert, UserRoundPen } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { toast } from "sonner";
import { useCanUndo, useFinishTrials, useHandOver, useLookups, useUndo } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { DeviationList } from "@/components/deviations";
import { Banner, ReceiptStatus } from "@/components/lab";
import { TestBar } from "@/components/test-bar";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { sortQueue, type Queues } from "@/domain/queues";
import { LIVE } from "@/api/client";
import { deviationsOf, evaluate, failedTests, isLocked, isOpen, stabilityEnd, trialsMissing, trialsTooEarly } from "@/domain/rules";
import type { Evaluation, Receipt } from "@/domain/types";
import { announce } from "@/lib/announce";
import { formatDate, formatStamp, formatTime } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { Bar, barButtons, Body, mainButton, sideButton } from "./detail-parts";
import { TestsPanel } from "./tests-table";
import { TrialsPanel, useTrialsDraft } from "./trials-panel";

/** The closing card: the result, who decided, and who is told. */
export function Finale({ receipt: r, ev, lab, reason = lab }: { receipt: Receipt; ev: Evaluation; lab: boolean; /** the reason of the decision too: the lab, and Purchasing, who answers the supplier */ reason?: boolean }) {
  const { t } = useTranslation();
  const bad = ev.state === "rejected", pending = !!r.release && !r.release.sent;
  const Mark = pending ? LoaderCircle : Send;
  const told = "inline-flex items-center gap-1.5 rounded-full bg-card/80 px-2.5 py-0.5 font-medium";
  return (
    <div className={cn("animate-rise flex items-start gap-4 rounded-2xl p-5", bad ? "bg-bad-soft" : "bg-ok-soft")}>
      <svg viewBox="0 0 44 44" aria-hidden className="animate-seal size-11 shrink-0">
        <circle cx="22" cy="22" r="22" className={bad ? "fill-bad-mark" : "fill-ok-mark"} />
        <path d={bad ? "M15 15l14 14M29 15L15 29" : "M13 22.5l6 6L31 16"} fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div className="min-w-0 flex-1">
        <h2 className={cn("text-lg font-bold", bad ? "text-bad" : "text-ok")}>{t("f." + ev.state)}</h2>
        {r.decision ? (
          <>
            <p>{reason && r.decision.why ? <><bdi>{r.decision.why}</bdi><br /></> : null}<span className="text-ink-2">{t("f.by", { by: r.decision.by, at: formatStamp(r.decision.at) })}</span></p>
            {/* the lab reads the reason beside the size of what it accepted or refused */}
            {lab && deviationsOf(r).length ? <div className="mt-2 text-sm"><p className="font-semibold">{t("f.dev")}</p><DeviationList items={deviationsOf(r)} /></div> : null}
          </>
        ) : <p>{lab ? t("f.acceptedText", { n: ev.total }) : t("f.acceptedOut")}</p>}
        <ul aria-label={`${t("f.wh")}, ${t("f.pu")}`} className="mt-2.5 flex flex-wrap items-center gap-2 text-[0.8125rem]">
          <li className={told}><Mark aria-hidden className={cn("size-3.5", pending && "animate-spin")} />{t("f.wh")} · {t("f.only")}</li>
          <li className={told}><Mark aria-hidden className={cn("size-3.5", pending && "animate-spin")} />{t("f.pu")} · {r.decision ? t("f.withWhy") : t("f.only")}</li>
          <li className="flex items-center gap-1.5"><Assume id="inform" />{r.decision ? null : <Assume id="signoff" />}</li>
        </ul>
      </div>
    </div>
  );
}

/**
 * The lab manager or the deputy gives a sample being tested to another chemist: the one who took it is away, or has left.
 * Whatever was entered stays; the log says who handed it over, from whom, to whom.
 */
function HandOver({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), handOver = useHandOver();
  const { data: lookups } = useLookups();
  const others = (lookups?.chemists ?? []).filter((name) => name !== r.chemist);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" className={sideButton + " ms-auto"} disabled={!others.length || handOver.isPending}><UserRoundPen aria-hidden />{t("w.handOver")}<ChevronDown aria-hidden className="text-muted-foreground" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-56">
        <DropdownMenuLabel className="text-muted-foreground">{t("w.handOverTo")}</DropdownMenuLabel>
        {others.map((name) => (
          <DropdownMenuItem key={name} className="py-1.5" onSelect={() => handOver.mutate({ id: r.id, chemist: name }, { onSuccess: () => toast(t("w.handedOver", { id: r.id, name }), { id: "hand-over" }) })}><bdi>{name}</bdi></DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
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
  const mine = user.id === "chem" && r.chemist === user.name;
  const editable = mine && !isLocked(r) && (st === "testing" || st === "decision" || (st === "accepted" && !!r.release));
  const pending = closed && !!r.release && !r.release.sent;
  // a sample whose chemist is away does not wait for them
  const canHandOver = (user.id === "mgr" || user.id === "dep") && !!r.taken && !isLocked(r) && (st === "testing" || st === "trials");

  const trials = useTrialsDraft(r), finish = useFinishTrials(), undo = useUndo();
  const { data: canUndo } = useCanUndo(r.id);
  const [saves, setSaves] = useState(0), [triedTrials, setTriedTrials] = useState(false);
  const now = useNow(1000, pending);
  const missing = triedTrials && trials.extras ? trialsMissing({ extras: trials.extras }) : [];
  // the stability test runs its whole length before the trials are finished, unless it has already failed; the demo lets them be finished early
  const clock = useNow(60_000, st === "trials");
  const early = st === "trials" && trialsTooEarly(trials.extras ?? r.extras, clock), waitStab = early && LIVE;
  const stabEnd = stabilityEnd(trials.extras ?? r.extras);

  const finishTrials = () => {
    const x = trials.extras;
    if (!x) return;
    const miss = trialsMissing({ extras: x });
    if (miss.length) {
      setTriedTrials(true);
      const first = miss[0], row = first.startsWith("stab") ? first.slice(4) : "";
      const id = first === "dept" ? "p-dept" : first === "qty" ? "p-qty" : first === "prodVerdict" ? "pv-ok" : x.stab?.rows[+row]?.after ? `sv${row}-ok` : `after-${row}`;
      document.getElementById(id)?.focus();
      return;
    }
    setTriedTrials(false);
    void trials.flush().then(() => finish.mutateAsync(r.id)).then((after) => { if (evaluate(after).state === "accepted") announce(t("say.accepted")); }).catch(() => undefined);
  };
  const nextEmpty = () => {
    const el = Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-lab]")).find((x) => !x.value);
    el?.focus();
  };

  /* ---------- what is shown ---------- */
  const body: ReactNode[] = [];
  const last = r.rounds[r.rounds.length - 1];
  if (last && st === "testing") body.push(<Banner key="round" icon={RotateCw} tone="warn" title={t("w.round." + last.kind)}>{t("w.roundText", { n: r.rounds.length + 1, by: last.by })}</Banner>);
  if (st === "decision") body.push(<Banner key="withmgr" icon={Clock} tone="warn" title={t("w.withMgr")}>{t("w.withMgrText")} {editable ? t("w.failFix") : ""}</Banner>);
  if (st === "trials") body.push(<Banner key="trialsb" icon={Hourglass} tone="trial" title={<span className="inline-flex items-center gap-1.5">{t("x.banner")}<Assume id="trials" /></span>}>{t("x.bannerText")} {early ? (LIVE ? t("x.until", { d: stabEnd ? formatDate(stabEnd) : "" }) : t("x.early")) : null}</Banner>);
  const trialsPanel = (canEdit: boolean) => (trials.extras ? <TrialsPanel key="trials" extras={trials.extras} editable={canEdit} missing={missing} onChange={trials.change} onSave={() => void trials.flush()} /> : null);
  if (closed) body.push(<Finale key="finale" receipt={r} ev={ev} lab />, <TestsPanel key="tests" receipt={r} editable={editable} onSaved={() => setSaves((n) => n + 1)} />, trialsPanel(false));
  else if (st === "trials") body.push(trialsPanel(mine), <TestsPanel key="fold" receipt={r} folded />);
  else {
    body.push(<TestsPanel key="tests" receipt={r} editable={editable} onSaved={() => setSaves((n) => n + 1)} />);
    if (st === "testing" && ev.fails) {
      const when = r.log.filter((l) => l.key === "log.fail").pop();
      body.push(
        <Banner key="failing" icon={TriangleAlert} tone="bad" title={<>{t("w.failCount", { count: ev.fails })}: {failedTests(r).map((x, i) => <span key={x.id}>{i ? ", " : ""}<bdi>{x.name}</bdi></span>)}</>}>
          {t("w.failText", { time: when ? formatTime(when.t) : "" })} {t("w.failFix")}
        </Banner>,
      );
    }
  }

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
      <div><div className="text-base font-semibold">{t("w.beingTested", { who: r.chemist })}</div><span className="text-xs text-muted-foreground">{t("w.entered", { n: ev.filled, m: ev.total })}</span></div>
      {canHandOver ? <HandOver receipt={r} /> : null}
    </>
  );
  else if (st === "decision") bar = <><ReceiptStatus state="decision" pill /><span className="text-muted-foreground">{t("w.withMgr")}</span></>;
  else if (st === "trials") bar = (
    <>
      {/* on a phone the chemist's button takes the bar; for anyone else the status is all the bar has to say */}
      <span className={cn("contents", mine && "max-md:hidden")}><ReceiptStatus state="trials" pill /></span>
      {missing.length ? <span role="alert" className="flex items-center gap-1 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5" />{t("x.missing")}</span> : null}
      {mine ? <Button type="button" className={mainButton + " ms-auto"} disabled={finish.isPending || waitStab} onClick={finishTrials}>{t("x.finish")}</Button> : null}
      {canHandOver ? <HandOver receipt={r} /> : null}
    </>
  );
  else {
    const next = sortQueue("todo", queues.todo.filter((x) => x.id !== r.id && isOpen(evaluate(x).state)))[0];
    bar = (
      <>
        {pending ? (
          <>
            <LoaderCircle aria-hidden className="size-4 animate-spin text-muted-foreground" />
            <span>{t("f.sendingIn", { n: Math.max(0, Math.ceil(((r.release?.at ?? 0) - now) / 1000)) })}</span>
            {canUndo ? <Button type="button" variant="outline" className={sideButton} disabled={undo.isPending} onClick={() => undo.mutate(r.id, { onSuccess: () => toast(t("toast.undone"), { id: "decision" }) })}><RotateCcw aria-hidden />{t("f.undo")}</Button> : null}
          </>
        ) : <span className="contents max-md:hidden"><ReceiptStatus state={st} pill /><span className="text-muted-foreground">{t("f.sent", { t: formatStamp(r.doneAt ?? r.createdAt) })}</span></span>}
        <div className={barButtons}>
          {next ? <Button asChild variant="outline" className={sideButton}><Link to={`/raw/work/${next.id}`}>{t("f.next")}<ArrowRight aria-hidden className="rtl:-scale-x-100" /></Link></Button> : null}
          <Button type="button" className={mainButton} onClick={onReport}><FileText aria-hidden />{t("f.openReport")}</Button>
        </div>
      </>
    );
  }

  return <><Body>{lead}{body}</Body><Bar>{bar}</Bar></>;
}
