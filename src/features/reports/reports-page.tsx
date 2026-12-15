/* Materials summary: received, inspected, conforming and non-conforming for a period, the last eight weeks, and the non-conformities (REP-01, REP-02). */
import { Check, ClipboardCheck, Download, FileText, Package, TriangleAlert, type LucideIcon } from "lucide-react";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { toast } from "sonner";
import { LIVE } from "@/api/client";
import { useFetchReport, useReceipt, useReport, useSuppliers } from "@/api/hooks";
import { Card, PageLayout } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { useFailedName } from "@/components/deviations";
import { Count, ReceiptStatus } from "@/components/lab";
import { usePrinter } from "@/components/print-out";
import { ReportDialog } from "@/components/report-dialog";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { seesResults } from "@/domain/queues";
import { formatDate, formatDayMonth, formatStamp } from "@/lib/format";
import { useIsNarrow } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import { NC_MAX, OUTCOMES, periodStart, REPORT_PERIODS, scaleTop, weekStarts, type Outcome, type Report, type ReportPeriod, type WeekCount } from "./report-figures";
import "./strings";

const NC_PAGE = 8;
const OUTCOME_LABEL: Record<Outcome, string> = { ok: "p.conforming", nc: "p.nonconforming", open: "p.open" };
const OUTCOME_FILL: Record<Outcome, string> = { ok: "bg-ok-mark", nc: "bg-bad-mark", open: "bg-chart-3" };
// Green and red are hard to tell apart for some readers, so non-conforming also carries a diagonal hatch.
const HATCH: CSSProperties = { backgroundImage: "repeating-linear-gradient(135deg, transparent 0 3px, color-mix(in srgb, var(--card) 55%, transparent) 3px 5px)" };
const hatchOf = (k: Outcome) => (k === "nc" ? HATCH : undefined);

function CardHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-line px-4.5 py-3">
      <h3 className="flex items-center gap-2 text-base font-bold">{title}</h3>
      {children ? <div className="ms-auto flex flex-wrap items-center gap-3 text-[0.8125rem] text-muted-foreground">{children}</div> : null}
    </div>
  );
}

const TILE: Record<"plain" | "trial" | "ok" | "bad", string> = { plain: "bg-primary-soft text-primary-text", trial: "bg-trial-soft text-trial", ok: "bg-ok-soft text-ok", bad: "bg-bad-soft text-bad" };
function Figure({ icon: Icon, tone, label, value, note }: { icon: LucideIcon; tone: keyof typeof TILE; label: string; value: number; note?: string }) {
  return (
    <div className="border-s border-border px-4 py-1.5 first:border-s-0 max-md:odd:border-s-0 md:px-5.5">
      <dt className="flex items-center gap-2 text-[0.8125rem] text-muted-foreground"><span className={cn("grid size-7 flex-none place-items-center rounded-[9px]", TILE[tone])}><Icon aria-hidden className="size-4" /></span>{label}</dt>
      <dd className="num text-[2rem] leading-[1.15] font-semibold tracking-tight md:text-[2.5rem]">{value}{note ? <small className="mt-0.5 block text-[0.8125rem] font-normal tracking-normal text-muted-foreground">{note}</small> : null}</dd>
    </div>
  );
}

const PLOT = 200; // px from the baseline to the top of the scale

/** Stacked columns, one per week. Time runs left to right in every language, like the dates under it. */
function WeekChart({ weeks }: { weeks: WeekCount[] }) {
  const { t } = useTranslation();
  const top = scaleTop(weeks);
  return (
    <div dir="ltr" role="group" aria-label={t("p.chartAria")} className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-2 px-4.5 pt-9 pb-3">
      <div aria-hidden className="num relative text-[11px] text-muted-foreground" style={{ height: PLOT }}>
        {[0, 1, 2, 3, 4].map((i) => <span key={i} className="absolute end-0 translate-y-1/2" style={{ bottom: `${i * 25}%` }}>{(top * i) / 4}</span>)}
      </div>
      <div className="relative flex items-end justify-around gap-1.5 border-b border-border" style={{ height: PLOT }}>
        {[1, 2, 3, 4].map((i) => <span key={i} aria-hidden className="absolute inset-x-0 h-px bg-line" style={{ bottom: `${i * 25}%` }} />)}
        {weeks.map((w, i) => {
          const name = t("p.weekOf", { d: formatDayMonth(w.from) });
          const stack = OUTCOMES.filter((k) => w[k]).reverse(); // drawn from the top down: still open, non-conforming, conforming
          return (
            <button key={w.from} type="button" aria-label={`${name}: ${w.total} (${OUTCOMES.map((k) => `${t(OUTCOME_LABEL[k])} ${w[k]}`).join(", ")})`}
              className="group relative z-1 flex h-full max-w-14 flex-1 cursor-default flex-col items-center justify-end rounded-sm outline-none hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/60">
              {w.total ? <span aria-hidden className="num pb-0.5 text-[11px] font-semibold text-ink-2">{w.total}</span> : null}
              {stack.map((k, j) => (
                <span key={k} aria-hidden style={{ height: (w[k] / top) * PLOT, ...hatchOf(k) }}
                  className={cn("block w-[min(24px,70%)] flex-none border-card", OUTCOME_FILL[k], j === 0 && "rounded-t-[4px]", j < stack.length - 1 && "border-b-2")} />
              ))}
              {/* beside the column, so it never hides the marks it explains; the later weeks open towards the middle */}
              <span aria-hidden dir="auto" className={cn("pointer-events-none absolute top-1 z-10 hidden rounded-md bg-foreground px-2.5 py-2 text-start text-xs leading-relaxed whitespace-nowrap text-background shadow-md group-hover:block group-focus-visible:block",
                i < weeks.length / 2 ? "start-full ms-1" : "end-full me-1")}>
                <b className="block font-semibold">{name}</b>
                {OUTCOMES.map((k) => <span key={k} className="block">{t(OUTCOME_LABEL[k])}: {w[k]}</span>)}
              </span>
            </button>
          );
        })}
      </div>
      <div aria-hidden className="num col-start-2 flex justify-around gap-1.5 pt-1.5 text-[11px] text-muted-foreground">
        {weeks.map((w) => <span key={w.from} className="max-w-14 flex-1 text-center">{formatDayMonth(w.from)}</span>)}
      </div>
    </div>
  );
}

const th = "h-10 px-4.5 font-medium text-muted-foreground";
const td = "px-4.5 py-3";

function WeekTable({ weeks }: { weeks: WeekCount[] }) {
  const { t } = useTranslation();
  return (
    <Table className="text-[0.8125rem]">
      <caption className="sr-only">{t("p.chartTitle")}</caption>
      <TableHeader className="bg-secondary [&_tr]:border-line">
        <TableRow className="hover:bg-transparent"><TableHead scope="col" className={th}>{t("p.week")}</TableHead>{OUTCOMES.map((k) => <TableHead key={k} scope="col" className={th}>{t(OUTCOME_LABEL[k])}</TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>
        {weeks.map((w) => (
          <TableRow key={w.from} className="border-line">
            <TableHead scope="row" className={cn(td, "h-auto font-normal")}><bdi>{t("p.weekOf", { d: formatDayMonth(w.from) })}</bdi></TableHead>
            {OUTCOMES.map((k) => <TableCell key={k} className={cn(td, "num")}>{w[k]}</TableCell>)}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The summary on paper: the figures, the eight weeks as a table, and every non-conformity of the period. */
function PrintedReport({ report: s, title, range, footer, lab, supplierName }: { report: Report; title: string; range: string; footer: string; lab: boolean; supplierName: (id: string) => string }) {
  const { t } = useTranslation();
  const failedName = useFailedName();
  const cell = "border border-[#9aa1b0] px-2 py-1 text-start align-top", head = cell + " bg-[#eef0f5] font-semibold";
  const share = (n: number) => t("p.ofInspected", { p: s.inspected ? Math.round((100 * n) / s.inspected) : 0 });
  return (
    <article className="flex flex-col gap-4 text-[12px] leading-snug">
      <header><h1 className="text-lg font-bold">{title}</h1><p>{range}</p></header>
      <table className="w-full border-collapse">
        <thead><tr>{["p.received", "p.open", "p.inspected", "p.conforming", "p.nonconforming"].map((k) => <th key={k} scope="col" className={head}>{t(k)}</th>)}</tr></thead>
        <tbody><tr><td className={cell}>{s.received}</td><td className={cell}>{s.open}</td><td className={cell}>{s.inspected}</td><td className={cell}>{s.ok} · {share(s.ok)}</td><td className={cell}>{s.nc} · {share(s.nc)}</td></tr></tbody>
      </table>
      <section><h2 className="mb-1.5 font-bold">{t("p.chartTitle")}</h2>
        <table className="w-full border-collapse">
          <thead><tr><th scope="col" className={head}>{t("p.week")}</th>{OUTCOMES.map((k) => <th key={k} scope="col" className={head}>{t(OUTCOME_LABEL[k])}</th>)}</tr></thead>
          <tbody>{s.weeks.map((w) => <tr key={w.from}><td className={cell}><bdi>{t("p.weekOf", { d: formatDayMonth(w.from) })}</bdi></td>{OUTCOMES.map((k) => <td key={k} className={cell}>{w[k]}</td>)}</tr>)}</tbody>
        </table>
      </section>
      <section><h2 className="mb-1.5 font-bold">{t("p.nc")} ({s.ncTotal})</h2>
        {s.ncRows.length ? (
          <table className="w-full border-collapse">
            <thead><tr><th scope="col" className={head}>{t("g.col.date")}</th><th scope="col" className={head}>{t("g.col.num")}</th><th scope="col" className={head}>{t("g.col.material")}</th><th scope="col" className={head}>{t("g.col.supplier")}</th>{lab ? <th scope="col" className={head}>{t("p.col.failed")}</th> : null}<th scope="col" className={head}>{t("p.col.outcome")}</th></tr></thead>
            <tbody>{s.ncRows.map((r) => <tr key={r.id}><td className={cell + " whitespace-nowrap"}><bdi>{formatDate(r.createdAt)}</bdi></td><td className={cell + " whitespace-nowrap"}><bdi>{r.id}</bdi></td><td className={cell}><bdi>{r.name}</bdi></td><td className={cell}><bdi>{supplierName(r.supplierId)}</bdi></td>{lab ? <td className={cell}><bdi>{r.failed.map(failedName).join(", ")}</bdi></td> : null}<td className={cell}>{t("state." + r.state)}</td></tr>)}</tbody>
          </table>
        ) : <p>{t("p.ncNone")}</p>}
      </section>
      <footer className="text-[10px] text-[#555b6b]">{footer}</footer>
    </article>
  );
}

export function ReportsPage() {
  const { t } = useTranslation(), { user } = useSession(), failedName = useFailedName();
  const [params, setParams] = useSearchParams();
  const asked = params.get("period");
  const period: ReportPeriod = REPORT_PERIODS.includes(asked as ReportPeriod) ? (asked as ReportPeriod) : "week";
  const setPeriod = (p: ReportPeriod) => { const next = new URLSearchParams(params); if (p === "week") next.delete("period"); else next.set("period", p); setParams(next, { replace: true }); };
  const { data: suppliers = [] } = useSuppliers();
  const [asTable, setAsTable] = useState(false);
  const phone = useIsNarrow();
  const [more, setMore] = useState({ for: period, limit: NC_PAGE });
  const [reportId, setReportId] = useState<string | null>(null);
  // Test results stay inside the lab: the warehouse and the quality officer get the counts and the decision, not the tests or the report.
  const lab = seesResults(user.id);

  // The figures are counted where the records are kept: this screen is sent the numbers and the rows it lists, not every receipt.
  const limit = more.for === period ? more.limit : NC_PAGE;
  const since = useMemo(() => periodStart(period), [period]), weekly = useMemo(() => weekStarts(), []);
  const { data, isPending } = useReport({ since, weeks: weekly, limit }), fetchReport = useFetchReport();
  const s = data ?? { received: 0, inspected: 0, ok: 0, nc: 0, open: 0, weeks: [], ncRows: [], ncTotal: 0 };
  const weeks = s.weeks, listed = s.ncRows, ncTotal = s.ncTotal;
  const share = (n: number) => t("p.ofInspected", { p: s.inspected ? Math.round((100 * n) / s.inspected) : 0 });
  const supplierName = (id: string) => suppliers.find((x) => x.id === id)?.name ?? "";
  // the report is written from the receipt itself, which may be long out of the working list
  const { receipt: reported } = useReceipt(reportId ?? undefined);
  const range = t("p.range." + period);
  const [paper, print] = usePrinter(), [working, setWorking] = useState(false);
  const exportPdf = async () => {
    if (!LIVE) return void toast(t("g.exportSim", { n: s.received }), { id: "export" });
    setWorking(true);
    try {
      const all = await fetchReport({ since, weeks: weekly, limit: NC_MAX });
      toast(t("p.printHint"), { id: "export" });
      print(<PrintedReport report={all} title={t("p.title")} range={range} lab={lab} supplierName={supplierName} footer={t("p.printedOn", { d: formatStamp(Date.now()), name: user.name })} />);
    } catch { toast.error(t("p.printFailed"), { id: "export" }); }
    finally { setWorking(false); }
  };

  return (
    <PageLayout title={t("p.title")} text={t("p.sub")} actions={<>
      <Segmented size="sm" label={t("p.periodLbl")} name="report-period" value={period} onChange={setPeriod} options={REPORT_PERIODS.map((p) => ({ value: p, label: t("p." + p) }))} />
      <Button variant="outline" className="h-10 rounded-full border-transparent bg-card px-4 shadow-panel" disabled={working} onClick={() => void exportPdf()}><Download aria-hidden />{t("g.pdf")}</Button>
    </>}>
      {paper}
      <Card aria-label={range}>
        <CardHead title={range} />
        {isPending ? <div className="grid grid-cols-2 gap-4 px-4.5 py-5 md:grid-cols-4" aria-busy="true">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div> : (
          <dl className="grid grid-cols-2 gap-y-5 px-0.5 py-4.5 md:grid-cols-4" aria-live="polite">
            <Figure icon={Package} tone="plain" label={t("p.received")} value={s.received} note={s.open ? `${s.open} ${t("p.open").toLowerCase()}` : undefined} />
            <Figure icon={ClipboardCheck} tone="trial" label={t("p.inspected")} value={s.inspected} />
            <Figure icon={Check} tone="ok" label={t("p.conforming")} value={s.ok} note={share(s.ok)} />
            <Figure icon={TriangleAlert} tone="bad" label={t("p.nonconforming")} value={s.nc} note={share(s.nc)} />
          </dl>
        )}
      </Card>

      <Card>
        <CardHead title={t("p.chartTitle")}>
          <ul className="flex flex-wrap items-center gap-3 text-xs">
            {OUTCOMES.map((k) => <li key={k} className="inline-flex items-center gap-1.5"><i aria-hidden style={hatchOf(k)} className={cn("size-2.5 flex-none rounded-[3px]", OUTCOME_FILL[k])} />{t(OUTCOME_LABEL[k])}</li>)}
          </ul>
          <Button variant="outline" size="sm" className="h-8 rounded-full bg-card px-3.5 text-foreground" onClick={() => setAsTable((x) => !x)}>{t(asTable ? "p.asChart" : "p.asTable")}</Button>
        </CardHead>
        {isPending ? <div className="px-4.5 py-5" aria-busy="true"><Skeleton className="h-52" /></div> : asTable ? <WeekTable weeks={weeks} /> : <WeekChart weeks={weeks} />}
      </Card>

      <Card className="mb-1">
        <CardHead title={<>{t("p.nc")} <Count>{ncTotal}</Count></>}>{t("p.ncNote")}</CardHead>
        {isPending ? <div className="flex flex-col gap-3 px-4.5 py-4" aria-busy="true">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-9" />)}</div> : ncTotal ? (
          <>
            {phone ? (
              <ul aria-label={t("p.nc")} className="flex flex-col">
                {listed.map((r) => (
                  <li key={r.id} className="flex flex-col gap-1 border-b border-line px-4 py-3 last:border-b-0">
                    <span className="flex items-start gap-3">
                      <b className="min-w-0 flex-1 text-[0.9375rem] leading-snug font-semibold"><bdi>{r.name}</bdi></b>
                      <span className="num flex-none text-xs text-muted-foreground"><bdi>{formatDate(r.createdAt)}</bdi></span>
                    </span>
                    <span className="text-[0.8125rem] text-muted-foreground"><bdi>{supplierName(r.supplierId)}</bdi></span>
                    {lab ? <span className="text-[0.8125rem] text-ink-2">{t("p.col.failed")}: <bdi>{r.failed.map(failedName).join(", ")}</bdi></span> : null}
                    <span className="mt-1 flex flex-wrap items-center justify-between gap-2">
                      <ReceiptStatus state={r.state} pill />
                      {lab ? <Button variant="outline" size="sm" className="h-9 rounded-full bg-card px-3.5" aria-label={t("p.openReportFor", { id: r.id })} onClick={() => setReportId(r.id)}><FileText aria-hidden />{t("p.openReport")}</Button> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
            <Table className="text-[0.8125rem]">
              <TableHeader className="bg-secondary [&_tr]:border-line">
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="col" className={th}>{t("g.col.date")}</TableHead>
                  <TableHead scope="col" className={th}>{t("g.col.material")}</TableHead>
                  <TableHead scope="col" className={th}>{t("g.col.supplier")}</TableHead>
                  {lab ? <TableHead scope="col" className={th}>{t("p.col.failed")}</TableHead> : null}
                  <TableHead scope="col" className={th}>{t("p.col.outcome")}</TableHead>
                  {lab ? <TableHead scope="col" className={th}>{t("p.col.report")}</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {listed.map((r) => (
                  <TableRow key={r.id} className="border-line">
                    <TableCell className={cn(td, "num")}><bdi>{formatDate(r.createdAt)}</bdi></TableCell>
                    <TableCell className={td}><bdi>{r.name}</bdi></TableCell>
                    <TableCell className={td}><bdi>{supplierName(r.supplierId)}</bdi></TableCell>
                    {lab ? <TableCell className={td}><bdi>{r.failed.map(failedName).join(", ")}</bdi></TableCell> : null}
                    <TableCell className={td}><ReceiptStatus state={r.state} pill /></TableCell>
                    {lab ? <TableCell className={td}><Button variant="outline" size="sm" className="h-8 rounded-full bg-card px-3" aria-label={t("p.openReportFor", { id: r.id })} onClick={() => setReportId(r.id)}><FileText aria-hidden />{t("p.openReport")}</Button></TableCell> : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            )}
            {ncTotal > NC_PAGE ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4.5 py-3 text-[0.8125rem] text-muted-foreground">
                <span aria-live="polite">{t("g.showing", { a: listed.length, b: ncTotal })}</span>
                {ncTotal > listed.length ? <Button variant="outline" size="sm" className="rounded-full bg-card px-3.5 text-foreground" onClick={() => setMore({ for: period, limit: limit + NC_PAGE })}>{t("g.more")}</Button> : null}
              </div>
            ) : null}
          </>
        ) : <p className="px-4.5 py-8 text-center text-muted-foreground">{t("p.ncNone")}</p>}
      </Card>
      {lab && reported ? <ReportDialog receipt={reported} open onOpenChange={(open) => { if (!open) setReportId(null); }} /> : null}
    </PageLayout>
  );
}
