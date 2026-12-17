/* Details on demand: everything known about a receipt, earlier rounds, and who did what.
   A side panel on a wide screen; on a phone the same two parts are tabs of the open receipt. */
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSuppliers } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Code } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { seesResults } from "@/domain/queues";
import { analysts, awaitsRelease, failedTrials, supplierOf } from "@/domain/rules";
import type { LogEntry, Receipt } from "@/domain/types";
import { formatStamp, resultWord } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CorrectLink } from "./detail-parts";
import { SamplePanel } from "./sample-panel";

/** Everything that was registered about a receipt. */
export function ReceiptFacts({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { user } = useSession();
  const { data: suppliers = [] } = useSuppliers();
  const sample = r.kind === "sample", yes = (ok: boolean) => t(ok ? "k.yes" : "k.no");
  const rows: [string, string | number][] = [
    ["s.received", formatStamp(r.createdAt)], ["s.registeredBy", r.registeredBy], ["s.app", r.application ?? ""], ["w.supplier", supplierOf(r, suppliers)], ["n.maker", r.maker], ["n.origin", r.origin], ["m.trade", r.trade], ["s.details", r.details],
    ["w.lot", r.lot ? r.lot + (r.lotCount > 1 ? ` (${r.lotNo}/${r.lotCount})` : "") : ""], ["w.qty", `${r.qty} ${r.unit}${r.lotCount > 1 ? ` · ${t("lot.together", { n: r.lotCount })}` : ""}`],
    ["s.order", r.order], ["s.prod", r.prodDate], ["s.exp", r.expDate],
    ["k.quantityShort", r.qc ? yes(r.qc.quantity) : ""], ["k.packaging", r.qc ? yes(r.qc.packaging) : ""], ["k.prodDates", r.qc ? yes(r.qc.prodDates) : ""], ["k.expDates", r.qc ? yes(r.qc.expDates) : ""], ["k.notes", r.qc?.notes ?? ""],
    ["s.samples", r.samples || ""], ["s.sampler", r.sampler], ["s.given", r.assigned?.to.join(", ") ?? ""], ["s.chemist", r.chemist],
    // who entered results stays in the lab, like the results themselves
    ...(seesResults(user.id) ? ([["s.analysts", analysts(r).join(", ")], ["s.approved", r.approved?.by ?? ""]] as [string, string][]) : []), ["s.coa", r.coa || t("s.none")], ["s.obs", r.obs],
  ];
  // a sample has no order, no shipment check and no lot: those lines would only be dashes
  const shown = sample ? rows.filter(([k, v]) => v && k !== "s.obs") : rows.filter(([k, v]) => v || (k !== "s.details" && k !== "k.notes"));
  return (
    <>
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2">
      {shown.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{t(k)}</dt><dd className="font-medium break-words"><bdi>{v || "—"}</bdi></dd></div>)}
    </dl>
    <div className="empty:hidden"><CorrectLink receipt={r} /></div>
    {sample ? <SamplePanel receipt={r} /> : null}
    </>
  );
}

/** Earlier rounds, for the lab, and who did what. */
export function ReceiptLog({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { user } = useSession();
  const lab = seesResults(user.id);
  // Outside the lab the record shows the stages and the decision, never what failed, what was corrected or why,
  // and the decision itself only once it has been passed on.
  const hidden = ["log.fail", "log.corrected", "log.entered", "log.conform", "log.continued", "log.useRemark", "log.trials", "log.trialsDone", "log.decision.resample", "log.decision.retest", ...(user.id === "qc" ? [] : ["log.newSample"])];
  const final = ["log.approved", "log.decision.concession", "log.decision.reject"];
  const waiting = awaitsRelease(r);
  const log = r.log.filter((l) => lab || (!hidden.includes(l.key) && !(waiting && final.includes(l.key)))).slice().reverse();
  // a corrected field is named in the reader's language, and so is the kind of material
  const argsOf = (l: LogEntry) => {
    if (l.key === "log.fail" || l.key === "log.corrected") return Object.fromEntries(Object.entries(l.args).map(([k, v]) => [k, k === "test" ? v : resultWord(t, String(v))]));
    if (l.key !== "log.fixed") return l.args;
    const value = (v: string | number) => (l.args.field === "m.kind" && v !== "—" ? t("m.kind." + v) : v);
    return { field: t(String(l.args.field)), from: value(l.args.from), to: value(l.args.to) };
  };
  const reason = (key: string) => lab || !key.startsWith("log.decision");
  return (
    <>
          {r.rounds.length && lab ? (
            <section className="flex flex-col gap-2">
              <h3 className="font-bold">{t("s.rounds")}</h3>
              <ol className="flex flex-col gap-2">
                {r.rounds.map((x, i) => (
                  <li key={x.at}><b className="num">{i + 1}.</b> {t("w.round." + x.kind)} · {formatStamp(x.at)}
                    <span className="block text-ink-2">{x.failed.map((name) => { const test = r.tests.find((y) => y.name === name); return <bdi key={name} className="me-3">{name}: {test ? (test.type === "text" ? t("w.notConform") : x.results[test.id]?.lab) : ""}</bdi>; })}
                      {failedTrials(x.extras).prod ? <span className="me-3">{t("x.prod")}: {t("w.notConform")}</span> : null}
                      {failedTrials(x.extras).rows.map((row, k) => <span key={k} className="me-3">{t("x." + row.kind)} · <bdi>{row.prop}</bdi>: <bdi>{row.after}</bdi></span>)}</span>
                    {r.tests.filter((y) => x.results[y.id]?.obs).map((y) => <span key={y.id} className="block text-ink-2"><bdi>{y.name}</bdi>: <bdi>{x.results[y.id].obs}</bdi></span>)}
                    {x.note ? <span className="block text-ink-2">{t("w.note")}: <bdi>{x.note}</bdi></span> : null}
                    {x.taken ? <span className="block text-ink-2">{t("w.newSampleBy", { by: x.taken.by, at: formatStamp(x.taken.at) })}</span> : null}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
          <section className="flex flex-col gap-2">
            <h3 className="font-bold">{t("s.activity")}</h3>
            <ol className="flex flex-col">
              {log.map((l) => (
                <li key={l.id} className="relative flex flex-col gap-0.5 border-s-2 border-border pb-3.5 ps-4 last:pb-0">
                  <i aria-hidden className={cn("absolute -start-[5px] top-1.5 size-2 rounded-full bg-control", l.tone === "ok" && "bg-ok-mark", l.tone === "bad" && "bg-bad-mark")} />
                  <span>{t(l.key === "log.fail" && l.args.value === "nok" ? "log.failText" : l.key, argsOf(l))}{l.args.why && reason(l.key) ? <> — <bdi>{l.args.why}</bdi></> : null}</span>
                  <time className="text-xs text-muted-foreground">{l.who ? <bdi>{l.who}</bdi> : t("log.system")} · {formatStamp(l.t)}</time>
                </li>
              ))}
            </ol>
          </section>
    </>
  );
}

export function Inspector({ receipt: r, open, onOpenChange }: { receipt: Receipt; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation(), { dir } = useSession();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side={dir === "rtl" ? "left" : "right"} showCloseButton={false} className="w-[min(420px,100vw)] gap-0 data-[side=left]:w-[min(420px,100vw)] data-[side=right]:w-[min(420px,100vw)] data-[side=left]:sm:max-w-[420px] data-[side=right]:sm:max-w-[420px]">
        <SheetHeader className="flex-row items-start gap-3 border-b px-5 py-4">
          <div className="min-w-0 flex-1"><SheetTitle className="text-base font-bold">{t("s.title")}</SheetTitle><SheetDescription><Code>{r.id}</Code> · <bdi>{r.name}</bdi></SheetDescription></div>
          <SheetClose asChild><Button variant="ghost" size="icon-sm" aria-label={t("dlg.close")}><X aria-hidden /></Button></SheetClose>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-4"><ReceiptFacts receipt={r} /><ReceiptLog receipt={r} /></div>
      </SheetContent>
    </Sheet>
  );
}
