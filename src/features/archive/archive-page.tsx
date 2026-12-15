/* Archive: every record of the three systems in one table, with search, filters and saved filters (ARC-01…08). */
import { ArrowDown, ArrowUp, Download, Search, X } from "lucide-react";
import { useMemo, useState, type MouseEvent } from "react";
import { LIVE } from "@/api/client";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { useArchive, useFetchArchive, useMaterials, useSuppliers } from "@/api/hooks";
import { Card, PageLayout } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Code, EmptyState, FileStatus, ReceiptStatus } from "@/components/lab";
import { usePrinter } from "@/components/print-out";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatStamp } from "@/lib/format";
import { useDebounced } from "@/lib/use-debounced";
import { useIsNarrow } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import { modulesFor } from "@/domain/queues";
import {
  ARCHIVE_MAX, blankFilter, GROUPS, isFiltered, KINDS, nextSort, PERIODS, readFilter, readSort, recordPath, sinceOf, STAGES, writeAddress,
  type ArchiveQuery, type ArchiveRow, type Filter, type Kind, type Sort, type SortKey,
} from "./archive-rows";
import { loadSavedFilters, storeSavedFilters, type SavedFilter } from "./saved-filters";
import "./strings";

const PAGE = 12;
const COLUMNS: [SortKey, string][] = [["date", "g.col.opened"], ["num", "g.col.num"], ["name", "g.col.name"], ["module", "g.col.module"], ["stage", "g.col.stage"], ["who", "g.col.who"], ["state", "g.col.state"]];
const MODULE_DOT: Record<Kind, string> = { raw: "bg-primary", existing: "bg-ok-mark", new: "bg-trial-mark" };
const pill = "h-9 rounded-full";

const ANY = "__any";
/** A filter with many values. `any` is the first choice and means "no filter". */
function Pick({ label, any, value, options, onChange }: { label: string; any?: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return (
    <Select value={value || ANY} onValueChange={(v) => onChange(v === ANY ? "" : v)}>
      <SelectTrigger aria-label={label} className={cn(pill, "bg-card ps-4 pe-3 text-[0.8125rem] data-[size=default]:h-9")}><SelectValue /></SelectTrigger>
      <SelectContent position="popper" align="start">
        {any ? <SelectItem value={ANY}>{any}</SelectItem> : null}
        {options.map(([id, text]) => <SelectItem key={id} value={id}><bdi>{text}</bdi></SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** The list on paper: every record of the filtered archive, black on white. */
function PrintedList({ rows, total, title, filters, footer, stageLabel }: { rows: ArchiveRow[]; total: number; title: string; filters: string; footer: string; stageLabel: (kind: Kind, stage: string) => string }) {
  const { t } = useTranslation();
  const cell = "border border-[#9aa1b0] px-2 py-1 text-start align-top";
  return (
    <article className="flex flex-col gap-3 text-[11px] leading-snug">
      <header><h1 className="text-lg font-bold">{title}</h1><p>{filters}</p><p>{t("g.count", { count: total })}{total > rows.length ? ` · ${t("g.showing", { a: rows.length, b: total })}` : ""}</p></header>
      <table className="w-full border-collapse">
        <thead><tr>{["g.col.opened", "g.col.num", "g.col.name", "g.col.details", "g.col.module", "g.col.stage", "g.col.who", "g.col.state"].map((k) => <th key={k} scope="col" className={cn(cell, "bg-[#eef0f5] font-semibold")}>{t(k)}</th>)}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.kind + r.id}>
            <td className={cn(cell, "num whitespace-nowrap")}><bdi>{formatDate(r.date)}</bdi></td><td className={cn(cell, "whitespace-nowrap")}><bdi>{r.id}</bdi></td><td className={cell}><bdi>{r.name}</bdi></td>
            <td className={cell}><bdi>{r.kind === "existing" ? t("dv.versionsN", { count: r.versions }) : r.sub}</bdi></td><td className={cell}>{t("mod." + r.kind)}</td><td className={cell}>{stageLabel(r.kind, r.stage)}</td>
            <td className={cell}><bdi>{r.who || "—"}</bdi></td><td className={cell}>{r.kind === "raw" ? t("state." + r.state) : t("dv.st." + r.status)}</td>
          </tr>
        ))}</tbody>
      </table>
      <footer className="text-[10px] text-[#555b6b]">{footer}</footer>
    </article>
  );
}

export function ArchivePage() {
  const { t } = useTranslation(), navigate = useNavigate(), { user, dir } = useSession();
  const [params, setParams] = useSearchParams();
  const phone = useIsNarrow();
  const suppliers = useSuppliers(), materials = useMaterials();

  // The address holds the filters. Only the search text is also kept here, so typing never waits for the address.
  const fromAddress = useMemo(() => readFilter(params), [params]), sort = useMemo(() => readSort(params), [params]);
  const [typed, setTyped] = useState(fromAddress.q);
  const filter: Filter = useMemo(() => ({ ...fromAddress, q: typed }), [fromAddress, typed]);
  const filterKey = JSON.stringify(filter);
  const [shown, setShown] = useState({ for: filterKey, limit: PAGE });
  const limit = shown.for === filterKey ? shown.limit : PAGE; // a new filter starts again from the first rows
  const who = user.uid ?? user.id;
  const [saved, setSaved] = useState<SavedFilter[]>(() => loadSavedFilters(who));

  // The records are filtered, sorted and counted where they are kept; this screen is sent the rows it shows.
  // With a server, what is typed is asked once the person pauses.
  const asked = useDebounced(typed, LIVE ? 250 : 0);
  const since = useMemo(() => sinceOf(fromAddress.period), [fromAddress.period]);
  // sorting by system follows the names of the systems in the reader's language
  const kinds = useMemo(() => KINDS.slice().sort((a, b) => t("mod." + a).localeCompare(t("mod." + b), "fr")), [t]);
  const question: Omit<ArchiveQuery, "limit"> = useMemo(() => ({ filter: { ...fromAddress, q: asked }, since, sort, kinds }), [fromAddress, asked, since, sort, kinds]);
  const archive = useArchive({ ...question, limit }), fetchAll = useFetchArchive();
  const loading = archive.isPending;
  const visible = archive.data?.rows ?? [], total = archive.data?.total ?? 0;
  // a sample not taken yet is listed under the chemists it was given to, so they can be chosen too
  const chemists = archive.data?.chemists ?? [];
  const [paper, print] = usePrinter(), [working, setWorking] = useState(false);

  const stageLabel = (kind: Kind | "", stage: string) => t((kind === "raw" || stage === "result" ? "step." : "dv.s.") + stage);
  const apply = (next: Filter, order: Sort = sort) => { setTyped(next.q); setParams(writeAddress(params, next, order), { replace: true }); };
  const set = (patch: Partial<Filter>) => apply({ ...filter, ...patch });
  // another system has other stages and statuses, and only raw materials have a supplier, a material and a chemist
  const setModule = (module: Kind | "") => set({ module, stage: "", state: "", ...(module === "raw" ? {} : { supplier: "", material: "", chemist: "" }) });
  const clear = () => { apply(blankFilter()); document.getElementById("archive-q")?.focus(); };

  const nameOf = (s: SavedFilter) => (s.key ? t(s.key) : s.name ?? "");
  /** A short name for a saved filter, built from what is selected. */
  const filterName = (f: Filter) => [
    f.q.trim(), f.module && t("mod." + f.module), f.stage && stageLabel(f.module, f.stage), f.state && t("g.st." + f.state),
    f.material && (materials.data?.find((m) => m.id === f.material)?.name ?? f.material), f.supplier && (suppliers.data?.find((s) => s.id === f.supplier)?.name ?? f.supplier),
    f.chemist, f.period !== "all" && t("g." + f.period),
  ].filter(Boolean).join(" · ");
  const keep = (list: SavedFilter[]) => { setSaved(list); storeSavedFilters(who, list); };
  const save = () => { keep([...saved, { name: filterName(filter), f: { ...filter, q: filter.q.trim() } }]); toast(t("g.savedToast"), { id: "saved-filter" }); };

  /** Every record of the filtered archive, for a file or for paper: asked for at that moment, not kept on the screen. */
  const everyRow = async () => {
    setWorking(true);
    try { return await fetchAll({ ...question, limit: ARCHIVE_MAX }); }
    catch { toast.error(t("g.exportFailed"), { id: "export" }); return null; }
    finally { setWorking(false); }
  };
  const exportExcel = async () => {
    if (!LIVE) return void toast(t("g.exportSim", { n: total }), { id: "export" });
    const all = await everyRow();
    if (!all) return;
    const head = ["g.col.opened", "g.col.num", "g.col.name", "g.col.details", "g.col.module", "g.col.stage", "g.col.who", "g.col.state"].map((k) => t(k));
    const body = all.rows.map((r) => [formatDate(r.date), r.id, r.name, r.kind === "existing" ? t("dv.versionsN", { count: r.versions }) : r.sub, t("mod." + r.kind), stageLabel(r.kind, r.stage), r.who, r.kind === "raw" ? t("state." + r.state) : t("dv.st." + r.status)]);
    const file = `${t("g.file")}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    try {
      const { saveBlob, writeXlsx } = await import("@/lib/xlsx");
      saveBlob(await writeXlsx([head, ...body], { sheet: t("g.title"), widths: [12, 12, 34, 40, 20, 18, 22, 22], rtl: dir === "rtl" }), file);
      toast(t("g.exported", { count: all.rows.length, file }), { id: "export", description: all.total > all.rows.length ? t("g.exportCap", { n: all.rows.length }) : undefined });
    } catch { toast.error(t("g.exportFailed"), { id: "export" }); }
  };
  const exportPdf = async () => {
    if (!LIVE) return void toast(t("g.exportSim", { n: total }), { id: "export" });
    const all = await everyRow();
    if (!all) return;
    toast(t("g.printHint"), { id: "export" });
    print(<PrintedList rows={all.rows} total={all.total} title={t("g.title")} filters={isFiltered(filter) ? t("g.printFilters", { f: filterName(filter) }) : t("g.printAll")}
      footer={t("g.printedOn", { d: formatStamp(Date.now()), name: user.name })} stageLabel={stageLabel} />);
  };
  // The name in each row is the link; a click anywhere else on the row follows it, unless the person is selecting text.
  const openRow = (e: MouseEvent<HTMLTableRowElement>, r: ArchiveRow) => {
    if ((e.target as HTMLElement).closest("a, button") || window.getSelection()?.toString()) return;
    void navigate(recordPath(r));
  };

  return (
    <PageLayout title={t("g.title")} text={<span className="inline-flex flex-wrap items-center gap-1.5">{t("g.sub")}<Assume id="retention" /></span>} actions={<>
      <Button variant="outline" className="h-10 rounded-full border-transparent bg-card px-4 shadow-panel" disabled={working} onClick={() => void exportExcel()}><Download aria-hidden />{t("g.excel")}</Button>
      <Button variant="outline" className="h-10 rounded-full border-transparent bg-card px-4 shadow-panel" disabled={working} onClick={() => void exportPdf()}><Download aria-hidden />{t("g.pdf")}</Button>
    </>}>
      {paper}
      <Card className="mb-1 flex flex-col">
        <div role="search" className="flex flex-wrap items-center gap-2 px-3 pt-3.5 pb-3 md:px-4.5">
          <Input id="archive-q" type="search" dir="auto" value={typed} onChange={(e) => set({ q: e.target.value })} placeholder={t("g.search")} aria-label={t("g.searchLbl")} className="h-10 min-w-[200px] flex-1 rounded-full px-4" />
          {/* outside the lab there is one system only, and nothing to choose */}
          {modulesFor(user.id).length > 1 ? (
            <Segmented size="sm" className="max-md:w-full max-md:flex-nowrap max-md:overflow-x-auto max-md:[scrollbar-width:none]" label={t("g.moduleLbl")} name="archive-module" value={filter.module || "all"} onChange={(v) => setModule(v === "all" ? "" : v)}
              options={[{ value: "all", label: t("g.allMods") }, ...modulesFor(user.id).map((k) => ({ value: k, label: t("mod." + k) }))]} />
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2 px-3 pb-3.5 md:px-4.5">
          {filter.module ? <Pick label={t("g.stageLbl")} any={t("g.anyStage")} value={filter.stage} onChange={(stage) => set({ stage })} options={STAGES[filter.module].map((s) => [s, stageLabel(filter.module, s)])} /> : null}
          <Pick label={t("g.stateLbl")} any={t("g.anyState")} value={filter.state} onChange={(state) => set({ state: state as Filter["state"] })} options={GROUPS.map((g) => [g, t("g.st." + g)])} />
          <Pick label={t("g.period")} value={filter.period} onChange={(period) => set({ period: period as Filter["period"] })} options={PERIODS.map((p) => [p, t("g." + p)])} />
          {filter.module === "raw" ? <>
            <Pick label={t("g.materialLbl")} any={t("g.anyMaterial")} value={filter.material} onChange={(material) => set({ material })} options={(materials.data ?? []).map((m) => [m.id, m.name])} />
            <Pick label={t("g.supplierLbl")} any={t("g.anySupplier")} value={filter.supplier} onChange={(supplier) => set({ supplier })} options={(suppliers.data ?? []).map((s) => [s.id, s.name])} />
            <Pick label={t("g.chemistLbl")} any={t("g.anyChemist")} value={filter.chemist} onChange={(chemist) => set({ chemist })} options={chemists.map((c) => [c, c])} />
          </> : null}
          {/* as cards the records have no column headings to press: the order is chosen here */}
          {phone ? <span className="inline-flex items-center gap-1">
            <Pick label={t("g.sort")} value={sort.key} onChange={(key) => apply(filter, nextSort(sort, key as SortKey))} options={COLUMNS.map(([key, label]) => [key, t(label)])} />
            <Button variant="ghost" size="icon" className="size-9 rounded-full" aria-label={t("g.sortDir")} title={t("g.sortDir")} onClick={() => apply(filter, nextSort(sort, sort.key))}>{sort.dir === 1 ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}</Button>
          </span> : null}
          {isFiltered(filter) ? <>
            <Button variant="ghost" className={cn(pill, "px-3 text-primary-text")} onClick={clear}><X aria-hidden />{t("g.clear")}</Button>
            <Button variant="ghost" className={cn(pill, "px-3 text-primary-text")} onClick={save}>{t("g.save")}</Button>
          </> : null}
        </div>
        {saved.length ? (
          <div className="flex flex-wrap items-center gap-2 px-3 pb-3.5 md:px-4.5">
            <span id="archive-saved" className="text-[0.8125rem] text-muted-foreground">{t("g.saved")}</span>
            <ul aria-labelledby="archive-saved" className="flex flex-wrap items-center gap-2">
              {saved.map((s, i) => (
                <li key={i} className="inline-flex min-h-[34px] items-center gap-1 rounded-full border bg-card ps-1 pe-1">
                  <button type="button" onClick={() => apply({ ...s.f })} className="rounded-full px-2.5 py-1 text-[0.8125rem] font-medium text-primary-text outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"><bdi>{nameOf(s)}</bdi></button>
                  <button type="button" onClick={() => keep(saved.filter((_, j) => j !== i))} aria-label={t("g.removeSaved", { name: nameOf(s) })} className="grid size-[26px] place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-bad focus-visible:ring-3 focus-visible:ring-ring/50"><X aria-hidden className="size-3.5" /></button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {loading ? (
          <div className="flex flex-col gap-3 border-t border-line px-4.5 py-4" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-9" />)}</div>
        ) : visible.length ? (
          <>
            {phone ? (
              <ul aria-label={t("g.title")} className="flex flex-col border-t border-line">
                {visible.map((r) => (
                  <li key={r.kind + r.id} className="relative flex flex-col gap-1 border-b border-line px-4 py-3 last:border-b-0">
                    <span className="flex items-start gap-3">
                      {/* the whole card follows the link */}
                      <Link to={recordPath(r)} className="min-w-0 flex-1 text-[0.9375rem] leading-snug font-semibold text-primary-text outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"><bdi>{r.name}</bdi></Link>
                      <span className="num flex-none text-xs text-muted-foreground"><bdi>{formatDate(r.date)}</bdi></span>
                    </span>
                    <span className="text-[0.8125rem] text-muted-foreground"><Code>{r.id}</Code> · <bdi>{r.kind === "existing" ? t("dv.versionsN", { count: r.versions }) : r.sub}</bdi></span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.8125rem]">
                      {r.kind === "raw" ? <ReceiptStatus state={r.state} pill /> : <FileStatus status={r.status} />}
                      <span className="inline-flex items-center gap-1.5 text-ink-2"><i aria-hidden className={cn("size-2 rounded-[3px]", MODULE_DOT[r.kind])} />{t("mod." + r.kind)} · {stageLabel(r.kind, r.stage)}</span>
                      {r.who ? <span className="text-muted-foreground"><bdi>{r.who}</bdi></span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
            <Table className="text-[0.8125rem]">
              <TableHeader className="bg-secondary [&_tr]:border-line">
                <TableRow className="border-t border-line hover:bg-transparent">
                  {COLUMNS.map(([key, label]) => (
                    <TableHead key={key} scope="col" aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className="h-auto p-0">
                      <button type="button" onClick={() => apply(filter, nextSort(sort, key))} title={t("g.sortBy", { col: t(label) })}
                        className="flex min-h-10 w-full items-center gap-1 px-4 text-start font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
                        {t(label)}{sort.key === key ? (sort.dir === 1 ? <ArrowUp aria-hidden className="size-3.5" /> : <ArrowDown aria-hidden className="size-3.5" />) : null}
                      </button>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((r) => (
                  // the name is a real link for keyboard and screen reader; the row click only saves the mouse some aiming
                  <TableRow key={r.kind + r.id} onClick={(e) => openRow(e, r)} className="cursor-pointer border-line">
                    <TableCell className="num px-4 py-3"><bdi>{formatDate(r.date)}</bdi></TableCell>
                    <TableCell className="px-4 py-3"><Code>{r.id}</Code></TableCell>
                    <TableCell className="px-4 py-3">
                      <Link to={recordPath(r)} className="rounded-sm font-semibold text-primary-text outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"><bdi>{r.name}</bdi></Link>
                      <span className="block text-xs text-muted-foreground"><bdi>{r.kind === "existing" ? t("dv.versionsN", { count: r.versions }) : r.sub}</bdi></span>
                    </TableCell>
                    <TableCell className="px-4 py-3"><span className="inline-flex items-center gap-1.5 whitespace-nowrap"><i aria-hidden className={cn("size-2 rounded-[3px]", MODULE_DOT[r.kind])} />{t("mod." + r.kind)}</span></TableCell>
                    <TableCell className="px-4 py-3">{stageLabel(r.kind, r.stage)}</TableCell>
                    <TableCell className="px-4 py-3"><bdi>{r.who || "—"}</bdi></TableCell>
                    <TableCell className="px-4 py-3">{r.kind === "raw" ? <ReceiptStatus state={r.state} pill /> : <FileStatus status={r.status} />}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4.5 py-3 text-[0.8125rem] text-muted-foreground">
              <span aria-live="polite">{t("g.count", { count: total })} · {t("g.showing", { a: visible.length, b: total })}</span>
              {total > visible.length ? <Button variant="outline" size="sm" className="rounded-full bg-card px-3.5" onClick={() => setShown({ for: filterKey, limit: limit + PAGE })}>{t("g.more")}</Button> : null}
            </div>
          </>
        ) : (
          <div className="border-t border-line" aria-live="polite">
            <EmptyState icon={Search} title={t("g.noneTitle")} text={t("g.noneText")}><Button variant="outline" className="rounded-full bg-card px-4" onClick={clear}>{t("g.clear")}</Button></EmptyState>
          </div>
        )}
      </Card>
    </PageLayout>
  );
}
