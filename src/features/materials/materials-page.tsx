/* Materials and standards, for the lab manager only. The open material is in the address; reading is simple, editing opens in place. */
import { Check, FlaskConical, Info, Lock, Paperclip, Plus, TriangleAlert, Upload, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { LIVE } from "@/api/client";
import { useCreateMaterial, useMaterials, useSaveMaterial, useSuppliers } from "@/api/hooks";
import { listCard, SplitLayout } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Code, EmptyState, StatusLabel } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Material } from "@/domain/types";
import { normalize } from "@/lib/format";
import { useIsNarrow } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import { MaterialDetail, type ChangeMaterial } from "./material-detail";
import { FileImportDialog } from "./file-import";
import { IMPORT_FILE, IMPORT_PREVIEW, IMPORT_ROWS, importInto, isReady, linesByMaterial, type ImportRow } from "./model";

export function MaterialsPage() {
  const { t } = useTranslation(), { user } = useSession();
  if (user.id !== "mgr") {
    return <div className="flex flex-1 rounded-[18px] bg-card shadow-panel"><EmptyState icon={Lock} title={t("title.materials")} text={t("m.mgrOnly")} /></div>;
  }
  return <ManagerView />;
}

function ManagerView() {
  const { t } = useTranslation(), { id } = useParams(), navigate = useNavigate(), location = useLocation();
  const { data, isPending } = useMaterials(), { data: suppliers = [] } = useSuppliers();
  const { mutate: save, isPending: saving, variables: sent } = useSaveMaterial();
  const create = useCreateMaterial();
  const [q, setQ] = useState(""), [importing, setImporting] = useState(false);

  // a change shows at once: until the saved list comes back, the copy that was sent stands in for it
  const materials = useMemo(() => (data ?? []).map((m) => (saving && sent?.id === m.id ? sent : m)), [data, saving, sent]);
  const latest = useRef(materials);
  useEffect(() => { latest.current = materials; }, [materials]);
  const change = useCallback<ChangeMaterial>((mid, fn) => {
    const base = latest.current.find((m) => m.id === mid);
    if (!base) return;
    const next = fn(base);
    if (next === base) return;
    latest.current = latest.current.map((m) => (m.id === mid ? next : m)); // two changes in a row build on each other
    save(next);
  }, [save]);

  const list = useMemo(() => {
    const n = normalize(q.trim());
    return materials.filter((m) => !n || normalize(m.name + " " + m.code).includes(n)).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  }, [materials, q]);
  const current = id ? materials.find((m) => m.id === id) : undefined;
  const from = location.state as { edit?: boolean; returnTo?: string } | null;
  const narrow = useIsNarrow();

  const createMaterial = () => create.mutate("", { onSuccess: (m) => { setQ(""); void navigate(`/raw/materials/${m.id}`, { state: { edit: true } }); } });
  const runImport = () => {
    Object.entries(IMPORT_ROWS).forEach(([mid, lines]) => change(mid, (m) => importInto(m, lines)));
    setImporting(false);
    toast(t("imp.done"));
  };

  /** The rows of a real file that were understood: each material gets the tests it does not have yet. */
  const importFile = (rows: ImportRow[]) => {
    const lines = linesByMaterial(rows);
    lines.forEach((typed, mid) => change(mid, (m) => importInto(m, typed)));
    const ready = rows.filter((r) => r.check === "ok").length;
    toast(t("imp.doneN", { rows: ready, materials: lines.size, left: rows.length - ready }), { id: "import" });
  };

  return (
    <SplitLayout listLabel={t("m.list")} open={!!id} list={<>
      <div className="flex flex-none flex-col gap-3 px-3.5 pt-4 pb-2 max-md:px-0.5 max-md:pt-1 max-md:pb-3">
        <Button type="button" onClick={createMaterial} disabled={create.isPending} className="h-10 rounded-full shadow-[0_6px_16px_-8px_var(--primary)]"><Plus aria-hidden />{t("m.new")}</Button>
        <Button type="button" variant="outline" onClick={() => setImporting(true)} className="h-9 rounded-full border-control bg-card hover:bg-secondary"><Upload aria-hidden />{t("m.import")}</Button>
        <Input type="search" dir="auto" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("m.find")} placeholder={t("m.find")} className="h-9 rounded-full bg-card px-4 max-md:h-11" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3 max-md:px-0.5 max-md:pb-6">
        {isPending ? (
          <div aria-hidden className="flex flex-col gap-1.5 pt-1">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-[62px] rounded-[14px]" />)}</div>
        ) : (
          <>
            <ul aria-label={t("m.list")} className="flex flex-col gap-0.5 max-md:gap-2.5">
              {list.map((m) => <li key={m.id}><MaterialRow m={m} current={m.id === id} /></li>)}
            </ul>
            {!list.length ? <p className="px-4 py-6 text-center text-muted-foreground">{t("n.nomatch")}</p> : null}
          </>
        )}
      </div>
    </>}>
      {current ? (
        <MaterialDetail key={current.id} material={current} materials={materials} suppliers={suppliers} change={change} startEditing={from?.edit === true} returnTo={from?.returnTo} />
      ) : isPending ? null : narrow && id ? <Navigate to="/raw/materials" replace /> : (
        <EmptyState icon={FlaskConical} title={t("title.materials")} text={t("m.autosave")} />
      )}
      {LIVE ? <FileImportDialog open={importing} onOpenChange={setImporting} materials={materials} onImport={importFile} /> : <ImportDialog open={importing} onOpenChange={setImporting} onImport={runImport} />}
    </SplitLayout>
  );
}

function MaterialRow({ m, current }: { m: Material; current: boolean }) {
  const { t } = useTranslation();
  return (
    <Link to={`/raw/materials/${m.id}`} aria-current={current ? "true" : undefined}
      className={cn(listCard, "relative flex flex-col gap-0.5 rounded-[14px] px-4 py-3 outline-none max-md:py-3.5 max-md:hover:bg-card hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset aria-[current=true]:bg-primary-soft aria-[current=true]:before:absolute aria-[current=true]:before:inset-y-2.5 aria-[current=true]:before:start-0 aria-[current=true]:before:w-1 aria-[current=true]:before:rounded-full aria-[current=true]:before:bg-primary")}>
      <span className="line-clamp-2 text-[0.9375rem] leading-snug font-semibold"><bdi>{m.name || t("m.untitled")}</bdi></span>
      <span className="truncate text-[0.8125rem] text-muted-foreground">
        <Code>{m.code}</Code> · {m.tests.length ? t("n.testsN", { count: m.tests.length }) : t("m.noTests")} · {t("n.supN", { count: m.suppliers.length })}
      </span>
      {!isReady(m) ? <span className="mt-1 [&>span]:items-start [&>span]:whitespace-normal [&_svg]:mt-0.5"><StatusLabel icon={TriangleAlert} tone="warn">{t("m.draft")}</StatusLabel></span> : null}
    </Link>
  );
}

/** Simulated: no file is read. The rows stand for what the product will show before anything is saved. */
function ImportDialog({ open, onOpenChange, onImport }: { open: boolean; onOpenChange: (open: boolean) => void; onImport: () => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="rounded-[18px] sm:max-w-2xl">
        <DialogHeader className="pe-9">
          <DialogTitle className="text-lg font-bold">{t("imp.title")}</DialogTitle>
          <DialogDescription className="flex items-start gap-2 rounded-xl bg-muted px-3 py-2 text-ink-2"><Info aria-hidden className="mt-0.5 size-4 shrink-0" />{t("imp.sim")}</DialogDescription>
        </DialogHeader>
        <DialogClose asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("dlg.close")} title={t("dlg.close")} className="absolute end-2.5 top-2.5 rounded-full"><X aria-hidden /></Button>
        </DialogClose>
        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground"><Paperclip aria-hidden className="size-3.5" /><bdi>{IMPORT_FILE}</bdi></span>
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {["imp.row", "imp.material", "imp.test", "imp.std", "imp.check"].map((k) => <TableHead key={k} scope="col" className="h-9 text-[0.8125rem] text-muted-foreground">{t(k)}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {IMPORT_PREVIEW.map((r) => (
              <TableRow key={r.row} className="hover:bg-transparent">
                <TableCell className="num">{r.row}</TableCell>
                <TableCell><bdi>{r.material}</bdi></TableCell>
                <TableCell><bdi>{r.test}</bdi></TableCell>
                <TableCell><bdi>{r.standard || "—"}</bdi></TableCell>
                <TableCell>{r.ok ? <StatusLabel icon={Check} tone="ok">{t("imp.ok")}</StatusLabel> : <StatusLabel icon={TriangleAlert} tone="bad">{t("imp.bad")}</StatusLabel>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="outline" className="rounded-full border-control bg-card px-4 hover:bg-secondary">{t("imp.cancel")}</Button></DialogClose>
          <Button type="button" onClick={onImport} className="rounded-full px-4">{t("imp.go")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
