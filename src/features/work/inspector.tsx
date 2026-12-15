/* Details on demand: everything known about a receipt, earlier rounds, and who did what.
   A side panel on a wide screen; on a phone the same two parts are tabs of the open receipt. */
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSuppliers } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Code } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { seesResults } from "@/domain/queues";
import { useFailedName } from "@/components/deviations";
import { awaitsRelease } from "@/domain/rules";
import type { Receipt } from "@/domain/types";
import { formatStamp } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Certificate } from "./detail-parts";

/** Everything that was registered about a receipt. */
export function ReceiptFacts({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation();
  const { data: suppliers = [] } = useSuppliers();
  const rows: [string, ReactNode][] = [
    ["s.received", formatStamp(r.createdAt)], ["s.registeredBy", r.registeredBy], ["s.kind", t(r.kind === "sample" ? "n.kind.sample" : "n.kind.delivery")], ["s.app", r.application ?? ""], ["w.supplier", suppliers.find((s) => s.id === r.supplierId)?.name ?? ""], ["w.lot", r.lot], ["w.qty", `${r.qty} ${r.unit}`],
    ["s.order", r.order], ["s.prod", r.prodDate], ["s.exp", r.expDate],
    ["s.qc", r.qc ? (r.qc.result === "ok" ? t("k.ok") : t("k.remarks") + (r.qc.notes ? " · " + r.qc.notes : "")) : ""],
    ["s.samples", r.samples || ""], ["s.sampler", r.sampler], ["s.given", r.assigned?.to.join(", ") ?? ""], ["s.chemist", r.chemist], ["s.coa", <Certificate key="coa" receipt={r} />], ["s.obs", r.obs],
  ];
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2">
      {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{t(k)}</dt><dd className="font-medium break-words"><bdi>{v || "—"}</bdi></dd></div>)}
    </dl>
  );
}

/** Earlier rounds, for the lab, and who did what. */
export function ReceiptLog({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { user } = useSession(), failedName = useFailedName();
  const lab = seesResults(user.id);
  // Outside the lab the record shows the stages and the decision, never what failed, what was corrected or why,
  // and the decision itself only once it has been passed on.
  const hidden = ["log.fail", "log.corrected", "log.entered", "log.trials", "log.trialsDone", "log.decision.resample", "log.decision.retest"];
  const final = ["log.accepted", "log.decision.concession", "log.decision.reject"];
  const waiting = awaitsRelease(r);
  const log = r.log.filter((l) => lab || (!hidden.includes(l.key) && !(waiting && final.includes(l.key)))).slice().reverse();
  // Purchasing answers the supplier, so it reads the reason of a concession or a rejection
  const reason = (key: string) => lab || user.id === "pur" || !key.startsWith("log.decision");
  return (
    <>
          {r.rounds.length && lab ? (
            <section className="flex flex-col gap-2">
              <h3 className="font-bold">{t("s.rounds")}</h3>
              <ol className="flex flex-col gap-2">
                {r.rounds.map((x, i) => (
                  <li key={x.at}><b className="num">{i + 1}.</b> {t("w.round." + x.kind)} · {formatStamp(x.at)}
                    <span className="block text-ink-2">{x.failed.map((name) => { const test = r.tests.find((y) => y.name === name); return <bdi key={name} className="me-3">{test ? <>{name}: {x.results[test.id]?.lab}</> : failedName(name)}</bdi>; })}</span>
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
                  <span>{t(l.key, l.args)}{l.args.why && reason(l.key) ? <> — <bdi>{l.args.why}</bdi></> : null}</span>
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
