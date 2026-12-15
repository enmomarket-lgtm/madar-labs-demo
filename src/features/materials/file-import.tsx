/* Standards from an Excel file: the file is read in the browser, every row is shown as understood or refused, and nothing is saved before the manager confirms. */
import { Check, Download, Info, Paperclip, TriangleAlert, Upload, X } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSession } from "@/app/session";
import { StatusLabel } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Material } from "@/domain/types";
import { IMPORT_MAX, readImport, type ImportCheck, type ImportRow } from "./model";
import "./strings";

/** How many rows of a long file are shown: enough to check it, not so many that the page is slow. */
const SHOWN = 200;
const REFUSED: Record<Exclude<ImportCheck, "ok">, string> = { material: "imp.noMaterial", standard: "imp.noStandard", dup: "imp.dup" };

export function FileImportDialog({ open, onOpenChange, materials, onImport }: { open: boolean; onOpenChange: (open: boolean) => void; materials: Material[]; onImport: (rows: ImportRow[]) => void }) {
  const { t } = useTranslation(), { dir } = useSession();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState(""), [rows, setRows] = useState<ImportRow[] | null>(null), [error, setError] = useState(""), [reading, setReading] = useState(false);
  const ready = rows?.filter((r) => r.check === "ok").length ?? 0;

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setFile(picked.name); setRows(null); setError(""); setReading(true);
    try {
      const { readXlsx } = await import("@/lib/xlsx");
      const sheet = await readXlsx(picked);
      if (sheet.length - 1 > IMPORT_MAX) setError(t("imp.tooMany", { n: IMPORT_MAX }));
      else { const read = readImport(sheet, materials); if (read.length) setRows(read); else setError(t("imp.empty")); }
    } catch { setError(t("imp.unreadable")); }
    finally { setReading(false); }
  };
  const template = async () => {
    const { saveBlob, writeXlsx } = await import("@/lib/xlsx");
    const name = materials.find((m) => m.name)?.name ?? "";
    const sheet = [[t("imp.material"), t("imp.test"), t("imp.std")], [name, t("imp.ex.t1"), t("imp.ex.max")], [name, t("imp.ex.t2"), t("imp.ex.range")], [name, t("imp.ex.t3"), t("imp.ex.text")]];
    saveBlob(await writeXlsx(sheet, { sheet: t("imp.std"), widths: [36, 28, 24], rtl: dir === "rtl" }), t("imp.templateName") + ".xlsx");
  };
  const close = (next: boolean) => { if (!next) { setFile(""); setRows(null); setError(""); } onOpenChange(next); };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent showCloseButton={false} className="flex max-h-[calc(100dvh-3rem)] flex-col rounded-[18px] max-sm:max-h-[calc(100dvh-1rem)] sm:max-w-2xl">
        <DialogHeader className="pe-9">
          <DialogTitle className="text-lg font-bold">{t("imp.title")}</DialogTitle>
          <DialogDescription className="flex items-start gap-2 rounded-xl bg-muted px-3 py-2 text-ink-2"><Info aria-hidden className="mt-0.5 size-4 shrink-0" />{t("imp.how")}</DialogDescription>
        </DialogHeader>
        <DialogClose asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t("dlg.close")} title={t("dlg.close")} className="absolute end-2.5 top-2.5 rounded-full"><X aria-hidden /></Button>
        </DialogClose>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={input} type="file" id="imp-file" className="sr-only" tabIndex={-1} aria-hidden accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => void choose(e)} />
          <Button type="button" variant={rows ? "outline" : "default"} className="rounded-full px-4" disabled={reading} onClick={() => input.current?.click()}><Upload aria-hidden />{reading ? t("imp.reading") : rows ? t("imp.other") : t("imp.choose")}</Button>
          <Button type="button" variant="ghost" className="rounded-full px-3 text-primary-text" onClick={() => void template()}><Download aria-hidden />{t("imp.template")}</Button>
        </div>
        <div aria-live="polite" className="flex min-h-0 flex-1 flex-col gap-3">
          {file ? <span className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground"><Paperclip aria-hidden className="size-3.5 shrink-0" /><bdi className="truncate">{file}</bdi></span> : null}
          {error ? <p role="alert" className="flex items-start gap-1.5 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" />{error}</p> : null}
          {rows ? (
            <>
              <p className="text-[0.8125rem] text-muted-foreground">{t("imp.summary", { ok: ready, bad: rows.length - ready })}{rows.length > SHOWN ? " · " + t("imp.shown", { n: SHOWN }) : ""}</p>
              <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-border">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      {["imp.row", "imp.material", "imp.test", "imp.std", "imp.check"].map((k) => <TableHead key={k} scope="col" className="sticky top-0 h-9 bg-card text-[0.8125rem] text-muted-foreground">{t(k)}</TableHead>)}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.slice(0, SHOWN).map((r) => (
                      <TableRow key={r.row} className="hover:bg-transparent">
                        <TableCell className="num">{r.row}</TableCell>
                        <TableCell className="whitespace-normal"><bdi>{r.material || "—"}</bdi></TableCell>
                        <TableCell className="whitespace-normal"><bdi>{r.test || "—"}</bdi></TableCell>
                        <TableCell className="whitespace-normal"><bdi>{r.standard || "—"}</bdi></TableCell>
                        <TableCell>{r.check === "ok" ? <StatusLabel icon={Check} tone="ok">{t("imp.ok")}</StatusLabel> : <StatusLabel icon={TriangleAlert} tone="bad">{t(REFUSED[r.check])}</StatusLabel>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          ) : null}
        </div>
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="outline" className="rounded-full border-control bg-card px-4 hover:bg-secondary">{t("imp.cancel")}</Button></DialogClose>
          <Button type="button" disabled={!ready} onClick={() => { if (rows) onImport(rows); close(false); }} className="rounded-full px-4">{t("imp.goN", { count: ready })}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
