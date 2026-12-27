/* Archive: every record of the three systems and every lab sample in one table, with search, filters and saved filters (ARC-01…08). For the lab only. */
import { ArrowDown, ArrowUp, Download, Factory, Lock, Search, X } from "lucide-react";
import { useMemo, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { useDevelopments, useMaterials, useProjects, useReceipts, useSuppliers } from "@/api/hooks";
import { Card, PageLayout } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Code, EmptyState, FileStatus, ReceiptStatus } from "@/components/lab";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { seesResults } from "@/domain/queues";
import { formatDate } from "@/lib/format";
import { useIsNarrow } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import {
  blankFilter, buildRows, filterRows, GROUPS, isFiltered, KINDS, nextSort, PERIODS, readFilter, readSort, recordPath, sortRows, STAGES, writeAddress,
  type ArchiveRow, type Filter, type Kind, type Sort, type SortKey,
} from "./archive-rows";
import { loadSavedFilters, storeSavedFilters, type SavedFilter } from "./saved-filters";

const PAGE = 12;
const COLUMNS: [SortKey, string][] = [["date", "g.col.opened"], ["num", "g.col.num"], ["name", "g.col.name"], ["module", "g.col.module"], ["stage", "g.col.stage"], ["who", "g.col.who"], ["state", "g.col.state"]];
const MODULE_DOT: Record<Kind, string> = { raw: "bg-primary", samples: "bg-warn-mark", existing: "bg-ok-mark", new: "bg-trial-mark" };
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

/** With every system in sight a stage is chosen together with its system: the stages are not the same from one to the other. */
function StageOfAny({ label, any, groups, onChange }: { label: string; any: string; groups: { kind: Kind; title: string; stages: [string, string][] }[]; onChange: (kind: Kind, stage: string) => void }) {
  return (
    <Select value={ANY} onValueChange={(v) => { const [kind, stage] = v.split(":"); if (stage) onChange(kind as Kind, stage); }}>
      <SelectTrigger aria-label={label} className={cn(pill, "bg-card ps-4 pe-3 text-[0.8125rem] data-[size=default]:h-9")}><SelectValue /></SelectTrigger>
      <SelectContent position="popper" align="start">
        <SelectItem value={ANY}>{any}</SelectItem>
        {groups.map((g) => (
          <SelectGroup key={g.kind}>
            <SelectLabel>{g.title}</SelectLabel>
            {g.stages.map(([id, text]) => <SelectItem key={id} value={`${g.kind}:${id}`}><bdi>{text}</bdi></SelectItem>)}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

export function ArchivePage() {
  const { t } = useTranslation(), { user } = useSession();
  if (!seesResults(user.id)) return <div className="flex flex-1 rounded-[18px] bg-card shadow-panel"><EmptyState icon={Lock} title={t("nav.register")} text={t("g.labOnly")} /></div>;
  return <Archive />;
}

/** Accepted, then a problem in production: seen at a glance when a supplier is searched. */
const UsedMark = () => {
  const { t } = useTranslation();
  return <span className="inline-flex items-center gap-1 rounded-full bg-warn-soft px-2 py-0.5 text-xs font-medium whitespace-nowrap text-warn"><Factory aria-hidden className="size-3" />{t("u.mark")}</span>;
};

function Archive() {
  const { t } = useTranslation(), navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const phone = useIsNarrow();
  const receipts = useReceipts(), developments = useDevelopments(), projects = useProjects(), suppliers = useSuppliers(), materials = useMaterials();
  const loading = receipts.isPending || developments.isPending || projects.isPending || suppliers.isPending;

  // The address holds the filters. Only the search text is also kept here, so typing never waits for the address.
  const fromAddress = useMemo(() => readFilter(params), [params]), sort = useMemo(() => readSort(params), [params]);
  const [typed, setTyped] = useState(fromAddress.q);
  const filter: Filter = useMemo(() => ({ ...fromAddress, q: typed }), [fromAddress, typed]);
  const filterKey = JSON.stringify(filter);
  const [shown, setShown] = useState({ for: filterKey, limit: PAGE });
  const limit = shown.for === filterKey ? shown.limit : PAGE; // a new filter starts again from the first rows
  const [saved, setSaved] = useState<SavedFilter[]>(loadSavedFilters);

  const all = useMemo(() => buildRows(receipts.data ?? [], developments.data ?? [], projects.data ?? [], suppliers.data ?? [], materials.data ?? []), [receipts.data, developments.data, projects.data, suppliers.data, materials.data]);
  // whose turn it is: a name, or the role it waits for
  const whoOf = useMemo(() => (r: ArchiveRow) => (r.role ? t("role." + r.role) : r.who), [t]);
  const rows = useMemo(() => sortRows(filterRows(all, filter), sort, (kind) => t("mod." + kind), whoOf), [all, filter, sort, t, whoOf]);
  const visible = rows.slice(0, limit);
  // a sample not taken yet is listed under the chemists it was given to, so they can be chosen too; so can the chemist of a file
  const chemists = useMemo(() => [...new Set(all.flatMap((r) => r.chemists))].sort(), [all]);

  const stageLabel = (kind: Kind | "", stage: string) => t((kind === "raw" || kind === "samples" || stage === "result" ? "step." : "dv.s.") + stage);
  const apply = (next: Filter, order: Sort = sort) => { setTyped(next.q); setParams(writeAddress(params, next, order), { replace: true }); };
  const set = (patch: Partial<Filter>) => apply({ ...filter, ...patch });
  // another system has other stages and statuses, and only raw materials have a supplier and a material
  const setModule = (module: Kind | "") => set({ module, stage: "", state: "", ...(module === "raw" ? {} : { supplier: "", material: "" }) });
  const clear = () => { apply(blankFilter()); document.getElementById("archive-q")?.focus(); };

  const nameOf = (s: SavedFilter) => (s.key ? t(s.key) : s.name ?? "");
  /** A short name for a saved filter, built from what is selected. */
  const filterName = (f: Filter) => [
    f.q.trim(), f.module && t("mod." + f.module), f.stage && stageLabel(f.module, f.stage), f.state && t("g.st." + f.state),
    f.material && (materials.data?.find((m) => m.id === f.material)?.name ?? f.material), f.supplier && (suppliers.data?.find((s) => s.id === f.supplier)?.name ?? f.supplier),
    f.chemist, f.period !== "all" && t("g." + f.period),
  ].filter(Boolean).join(" · ");
  const keep = (list: SavedFilter[]) => { setSaved(list); storeSavedFilters(list); };
  const save = () => { keep([...saved, { name: filterName(filter), f: { ...filter, q: filter.q.trim() } }]); toast(t("g.savedToast"), { id: "saved-filter" }); };

  const exportRows = () => toast(t("g.exportSim", { n: rows.length }), { id: "export" });
  // The name in each row is the link; a click anywhere else on the row follows it, unless the person is selecting text.
  const openRow = (e: MouseEvent<HTMLTableRowElement>, r: ArchiveRow) => {
    if ((e.target as HTMLElement).closest("a, button") || window.getSelection()?.toString()) return;
    void navigate(recordPath(r));
  };

  return (
    <PageLayout title={t("g.title")} text={<span className="inline-flex flex-wrap items-center gap-1.5">{t("g.sub")}<Assume id="retention" /></span>} actions={<>
      <Button variant="outline" className="h-10 rounded-full border-transparent bg-card px-4 shadow-panel" onClick={exportRows}><Download aria-hidden />{t("g.excel")}</Button>
      <Button variant="outline" className="h-10 rounded-full border-transparent bg-card px-4 shadow-panel" onClick={exportRows}><Download aria-hidden />{t("g.pdf")}</Button>
    </>}>
      <Card className="mb-1 flex flex-col">
        <div role="search" className="flex flex-wrap items-center gap-2 px-3 pt-3.5 pb-3 md:px-4.5">
          <Input id="archive-q" type="search" dir="auto" value={typed} onChange={(e) => set({ q: e.target.value })} placeholder={t("g.search")} aria-label={t("g.searchLbl")} className="h-10 min-w-[200px] flex-1 rounded-full px-4" />
          <Segmented size="sm" className="max-md:w-full max-md:flex-nowrap max-md:overflow-x-auto max-md:[scrollbar-width:none]" label={t("g.moduleLbl")} name="archive-module" value={filter.module || "all"} onChange={(v) => setModule(v === "all" ? "" : v)}
            options={[{ value: "all", label: t("g.allMods") }, ...KINDS.map((k) => ({ value: k, label: t("mod." + k) }))]} />
        </div>
        <div className="flex flex-wrap items-center gap-2 px-3 pb-3.5 md:px-4.5">
          {filter.module ? <Pick label={t("g.stageLbl")} any={t("g.anyStage")} value={filter.stage} onChange={(stage) => set({ stage })} options={STAGES[filter.module].map((s) => [s, stageLabel(filter.module, s)])} />
            : <StageOfAny label={t("g.stageLbl")} any={t("g.anyStage")} onChange={(module, stage) => set({ module, stage })} groups={KINDS.map((k) => ({ kind: k, title: t("mod." + k), stages: STAGES[k].map((s) => [s, stageLabel(k, s)]) }))} />}
          <Pick label={t("g.stateLbl")} any={t("g.anyState")} value={filter.state} onChange={(state) => set({ state: state as Filter["state"] })} options={GROUPS.map((g) => [g, t("g.st." + g)])} />
          <Pick label={t("g.period")} value={filter.period} onChange={(period) => set({ period: period as Filter["period"] })} options={PERIODS.map((p) => [p, t("g." + p)])} />
          {filter.module === "raw" ? <>
            <Pick label={t("g.materialLbl")} any={t("g.anyMaterial")} value={filter.material} onChange={(material) => set({ material })} options={(materials.data ?? []).map((m) => [m.id, m.name])} />
            <Pick label={t("g.supplierLbl")} any={t("g.anySupplier")} value={filter.supplier} onChange={(supplier) => set({ supplier })} options={(suppliers.data ?? []).map((s) => [s.id, s.name])} />
          </> : null}
          <Pick label={t("g.chemistLbl")} any={t("g.anyChemist")} value={filter.chemist} onChange={(chemist) => set({ chemist })} options={chemists.map((c) => [c, c])} />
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
        ) : rows.length ? (
          <>
            {phone ? (
              <ul aria-label={t("g.title")} className="flex flex-col border-t border-line">
                {visible.map((r) => (
                  <li key={r.id} className="relative flex flex-col gap-1 border-b border-line px-4 py-3 last:border-b-0">
                    <span className="flex items-start gap-3">
                      {/* the whole card follows the link */}
                      <Link to={recordPath(r)} className="min-w-0 flex-1 text-[0.9375rem] leading-snug font-semibold text-primary-text outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset"><bdi>{r.name}</bdi></Link>
                      <span className="num flex-none text-xs text-muted-foreground"><bdi>{formatDate(r.date)}</bdi></span>
                    </span>
                    <span className="text-[0.8125rem] text-muted-foreground"><Code>{r.id}</Code> · <bdi>{r.kind === "existing" ? t("dv.versionsN", { count: r.versions }) : r.sub}</bdi></span>
                    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.8125rem]">
                      {"state" in r ? <ReceiptStatus state={r.state} pill /> : <FileStatus status={r.status} />}{"used" in r && r.used ? <UsedMark /> : null}
                      <span className="inline-flex items-center gap-1.5 text-ink-2"><i aria-hidden className={cn("size-2 rounded-[3px]", MODULE_DOT[r.kind])} />{t("mod." + r.kind)} · {stageLabel(r.kind, r.stage)}</span>
                      {whoOf(r) ? <span className="text-muted-foreground"><bdi>{whoOf(r)}</bdi></span> : null}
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
                        className="flex min-h-10 w-full items-center gap-1 px-3 text-start font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
                        {t(label)}{sort.key === key ? (sort.dir === 1 ? <ArrowUp aria-hidden className="size-3.5" /> : <ArrowDown aria-hidden className="size-3.5" />) : null}
                      </button>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {visible.map((r) => (
                  // the name is a real link for keyboard and screen reader; the row click only saves the mouse some aiming
                  <TableRow key={r.id} onClick={(e) => openRow(e, r)} className="cursor-pointer border-line">
                    <TableCell className="num px-3 py-3"><bdi>{formatDate(r.date)}</bdi></TableCell>
                    <TableCell className="px-3 py-3"><Code>{r.id}</Code></TableCell>
                    <TableCell className="px-3 py-3 whitespace-normal">
                      <Link to={recordPath(r)} className="rounded-sm font-semibold text-primary-text outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"><bdi>{r.name}</bdi></Link>
                      <span className="block text-xs text-muted-foreground"><bdi>{r.kind === "existing" ? t("dv.versionsN", { count: r.versions }) : r.sub}</bdi></span>
                    </TableCell>
                    <TableCell className="px-3 py-3 whitespace-normal"><span className="inline-flex items-center gap-1.5 whitespace-nowrap"><i aria-hidden className={cn("size-2 rounded-[3px]", MODULE_DOT[r.kind])} />{t("mod." + r.kind)}</span></TableCell>
                    <TableCell className="px-3 py-3 whitespace-normal">{stageLabel(r.kind, r.stage)}</TableCell>
                    <TableCell className="px-3 py-3 whitespace-normal"><bdi>{whoOf(r) || "—"}</bdi></TableCell>
                    <TableCell className="px-3 py-3 whitespace-normal"><span className="flex flex-col items-start gap-1">{"state" in r ? <ReceiptStatus state={r.state} pill /> : <FileStatus status={r.status} />}{"used" in r && r.used ? <UsedMark /> : null}</span></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4.5 py-3 text-[0.8125rem] text-muted-foreground">
              <span aria-live="polite">{t("g.count", { count: rows.length })} · {t("g.showing", { a: visible.length, b: rows.length })}</span>
              {rows.length > visible.length ? <Button variant="outline" size="sm" className="rounded-full bg-card px-3.5" onClick={() => setShown({ for: filterKey, limit: limit + PAGE })}>{t("g.more")}</Button> : null}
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
