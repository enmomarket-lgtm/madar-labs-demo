/* Purchasing's weekly list of deliveries that should arrive. An arrival is ticked off by itself when it is registered; what did not arrive stays. */
import { Check, Info, ListChecks, Lock, Paperclip, TriangleAlert, Upload, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { useExpected, useImportExpected, useMaterials } from "@/api/hooks";
import { Card, PageLayout } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Code, Count, EmptyState, StatusLabel } from "@/components/lab";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { testsReady } from "@/domain/rules";
import type { Expected } from "@/domain/types";
import { formatDate, formatStamp } from "@/lib/format";
import { useIsNarrow } from "@/lib/use-screen";
import { invented } from "@/api/dataset";
import { IMPORT_FILE, importRows, isLate } from "./model";

export function ExpectedPage() {
  const { t } = useTranslation(), { user } = useSession();
  // the list serves whoever registers deliveries
  if (user.id !== "wh" && user.id !== "mgr") return <div className="flex flex-1 rounded-[18px] bg-card shadow-panel"><EmptyState icon={Lock} title={t("ex.title")} text={t("ex.locked")} /></div>;
  return <List />;
}

const td = "px-4 py-3";

function List() {
  const { t } = useTranslation(), navigate = useNavigate(), phone = useIsNarrow();
  const { data = [], isPending } = useExpected(), { data: materials = [] } = useMaterials();
  const [view, setView] = useState<"open" | "arrived">("open"), [importing, setImporting] = useState(false);
  const open = useMemo(() => data.filter((x) => !x.arrived).sort((a, b) => a.due - b.due), [data]);
  const arrived = useMemo(() => data.filter((x) => x.arrived).sort((a, b) => b.arrived!.at - a.arrived!.at), [data]);
  const rows = view === "open" ? open : arrived, late = open.filter((x) => isLate(x)).length;

  const register = (line: Expected) => {
    const m = materials.find((x) => x.id === line.materialId);
    void navigate("/raw/work/new", { state: { line, coded: !!m && testsReady(m.tests), approved: !!m?.suppliers.includes(line.supplierId), trade: m?.sources[line.supplierId]?.trade ?? "" } });
  };
  const status = (x: Expected) => (x.arrived ? <StatusLabel icon={Check} tone="ok" pill>{t("ex.arrivedOn", { t: formatStamp(x.arrived.at) })}</StatusLabel> : isLate(x) ? <StatusLabel icon={TriangleAlert} tone="warn" pill>{t("ex.late")}</StatusLabel> : <span className="text-muted-foreground">{t("ex.waiting")}</span>);
  const from = (x: Expected) => [x.supplier, x.maker, x.origin].filter(Boolean).join(" · ");
  const action = (x: Expected) => (x.arrived
    ? <Link to={`/raw/work/${x.arrived.delivery}`} className="rounded-sm font-medium text-primary-text outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"><Code>{x.arrived.delivery}</Code></Link>
    : <Button type="button" variant="outline" size="sm" className="rounded-full bg-card max-md:h-10" aria-label={t("ex.registerFor", { name: x.name, order: x.order })} onClick={() => register(x)}>{t("ex.register")}</Button>);

  return (
    <PageLayout title={t("ex.title")} text={<span className="inline-flex flex-wrap items-center gap-1.5">{t("ex.sub")}<Assume id="expected" /></span>}
      // the weekly file is a picture of one, with invented orders: never offered beside a lab's own materials
      actions={invented ? <Button type="button" className="h-10 rounded-full px-5" onClick={() => setImporting(true)}><Upload aria-hidden />{t("ex.import")}</Button> : undefined}>
      <Card className="mb-1">
        <div className="flex flex-wrap items-center gap-3 px-4.5 py-3.5">
          <Segmented size="sm" name="expected-view" label={t("ex.title")} value={view} onChange={setView}
            options={[{ value: "open", id: "ex-open", label: <>{t("ex.open")}<Count>{open.length}</Count></> }, { value: "arrived", id: "ex-arrived", label: <>{t("ex.arrived")}<Count>{arrived.length}</Count></> }]} />
          {late ? <span className="text-[0.8125rem] font-medium text-warn">{t("ex.lateN", { count: late })}</span> : null}
        </div>
        {isPending ? <div className="flex flex-col gap-3 border-t border-line px-4.5 py-4" aria-busy="true">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-9" />)}</div>
          : !rows.length ? <div className="border-t border-line"><EmptyState icon={ListChecks} title={t(!data.length ? "ex.noneYet" : view === "open" ? "ex.noneOpen" : "ex.noneArrived")} /></div>
            : phone ? (
              <ul aria-label={t("ex.title")} className="flex flex-col border-t border-line">
                {rows.map((x) => (
                  <li key={x.id} className="flex flex-col gap-1 border-b border-line px-4 py-3 last:border-b-0">
                    <span className="flex items-start gap-3"><b className="min-w-0 flex-1 leading-snug font-semibold"><bdi>{x.name}</bdi></b><span className="num flex-none text-xs text-muted-foreground"><bdi>{formatDate(x.due)}</bdi></span></span>
                    <span className="text-[0.8125rem] text-muted-foreground"><Code>{x.order}</Code> · <bdi>{x.qty} {x.unit}</bdi><bdi className="block">{from(x)}</bdi></span>
                    <span className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[0.8125rem]">{status(x)}{action(x)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Table className="text-[0.8125rem]">
                <TableHeader className="bg-secondary [&_tr]:border-line">
                  <TableRow className="border-t border-line hover:bg-transparent">
                    {["ex.due", "n.order", "g.col.material", "ex.from", "n.qty", "g.col.state", "ex.delivery"].map((k) => <TableHead key={k} scope="col" className="h-10 px-4 text-muted-foreground">{t(k)}</TableHead>)}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((x) => (
                    <TableRow key={x.id} className="border-line">
                      <TableCell className={td + " num"}><bdi>{formatDate(x.due)}</bdi></TableCell>
                      <TableCell className={td}><Code>{x.order}</Code></TableCell>
                      <TableCell className={td + " font-semibold"}><bdi>{x.name}</bdi></TableCell>
                      <TableCell className={td + " whitespace-normal"}><bdi>{from(x)}</bdi></TableCell>
                      <TableCell className={td}><bdi>{x.qty} {x.unit}</bdi></TableCell>
                      <TableCell className={td}>{status(x)}</TableCell>
                      <TableCell className={td}>{action(x)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
      </Card>
      {importing ? <ImportDialog known={data} onClose={() => { setImporting(false); setView("open"); }} /> : null}
    </PageLayout>
  );
}

/** Simulated: no file is read. The rows stand for what the product will show before anything is added to the list. */
function ImportDialog({ known, onClose }: { known: Expected[]; onClose: () => void }) {
  const { t } = useTranslation(), add = useImportExpected();
  const [rows] = useState(() => importRows(Date.now()));
  const isKnown = (order: string, name: string) => known.some((x) => x.order === order && x.name === name);
  const fresh = rows.filter((x) => !isKnown(x.order, x.name)).length;
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[18px] sm:max-w-3xl">
        <DialogHeader className="pe-9">
          <DialogTitle className="text-lg font-bold">{t("ex.importTitle")}</DialogTitle>
          <DialogDescription className="flex items-start gap-2 rounded-xl bg-muted px-3 py-2 text-ink-2"><Info aria-hidden className="mt-0.5 size-4 shrink-0" />{t("ex.importSim")}</DialogDescription>
        </DialogHeader>
        <DialogClose asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={t("dlg.close")} title={t("dlg.close")} className="absolute end-2.5 top-2.5 rounded-full"><X aria-hidden /></Button></DialogClose>
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground"><Paperclip aria-hidden className="size-3.5" /><bdi>{IMPORT_FILE}</bdi></span>
        <Table className="text-[0.8125rem]">
          <TableHeader><TableRow className="hover:bg-transparent">{["n.order", "g.col.material", "w.supplier", "n.qty", "ex.due", "imp.check"].map((k) => <TableHead key={k} scope="col" className="h-9 text-muted-foreground">{t(k)}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {rows.map((x) => (
              <TableRow key={x.order + x.name} className="hover:bg-transparent">
                <TableCell><Code>{x.order}</Code></TableCell><TableCell><bdi>{x.name}</bdi></TableCell><TableCell><bdi>{x.supplier}</bdi></TableCell><TableCell><bdi>{x.qty} {x.unit}</bdi></TableCell><TableCell className="num"><bdi>{formatDate(x.due)}</bdi></TableCell>
                <TableCell>{isKnown(x.order, x.name) ? <span className="text-muted-foreground">{t("ex.already")}</span> : <StatusLabel icon={Check} tone="ok">{t("ex.new")}</StatusLabel>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="outline" className="rounded-full border-control bg-card px-4 hover:bg-secondary">{t("imp.cancel")}</Button></DialogClose>
          <Button type="button" className="rounded-full px-4" disabled={!fresh || add.isPending} onClick={() => add.mutate(rows, { onSuccess: (n) => { toast(t("ex.added", { count: n }), { id: "expected" }); onClose(); } })}>{fresh ? t("ex.addN", { count: fresh }) : t("ex.nothingNew")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
