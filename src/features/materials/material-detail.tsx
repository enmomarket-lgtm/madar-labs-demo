/* The open material: identity, approved suppliers, tests with their standards, quick entry and extra trials. Every change saves at once. */
import { ArrowLeft, Check, ChevronDown, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { toast } from "sonner";
import { useAddSupplier } from "@/api/hooks";
import { paneBody } from "@/app/app-shell";
import { Code, Count, Section, StatusLabel } from "@/components/lab";
import { useRuleText } from "@/components/limit-ruler";
import { Segmented, type SegmentedOption } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { hasLimits, parseValue, ruleText } from "@/domain/rules";
import { Assume } from "@/components/assume";
import { isGood, parseQuick, testFromLine, testsToCopy } from "@/domain/test-lines";
import { UNITS, type LimitType, type Material, type MaterialChange, type MaterialKind, type Source, type Supplier, type TestSpec } from "@/domain/types";
import { formatStamp } from "@/lib/format";
import { useSaveOnLeave } from "@/lib/use-autosave";
import { cn } from "@/lib/utils";
import { lacks } from "./model";

/** Changes one material, starting from its latest saved or sent copy. */
export type ChangeMaterial = (id: string, fn: (m: Material) => Material) => void;
type Update = (fn: (m: Material) => Material) => void;

const KINDS: MaterialKind[] = ["raw", "pack", "perfume"];
const SOURCE: (keyof Source)[] = ["trade", "maker", "origin"];
const blankSource: Source = { trade: "", maker: "", origin: "" };
const TYPES: LimitType[] = ["min", "max", "range", "text"];
const EXAMPLES = ["pH 6,5 - 9,5", "Pureté min 99,5 %", "Fer max 5 ppm", "Aspect: poudre blanche"];

const outline = "rounded-full border-control bg-card px-3.5 hover:bg-secondary";
const quiet = "rounded-full px-3 text-primary-text hover:bg-primary-soft hover:text-primary-text";
const field = "h-9 bg-card";
const fieldGrid = "grid grid-cols-[repeat(auto-fill,minmax(min(190px,100%),1fr))] items-start gap-4";
/** A field two columns wide, where there are two columns. */
const wide = "@[480px]/detail:col-span-2";

/* ---------- small fields: they hold only what is being typed, and save when the person leaves the field ---------- */

function useDraft(value: string) {
  const [draft, setDraft] = useState(value), [from, setFrom] = useState(value);
  if (from !== value) { setFrom(value); setDraft(value); } // the saved value changed under the field
  return [draft, setDraft] as const;
}

function TextField({ label, value, onCommit, dir, className, autoFocus }: { label: string; value: string; onCommit: (v: string) => void; dir: "auto" | "ltr"; className?: string; autoFocus?: boolean }) {
  const id = useId(), input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useDraft(value);
  const commit = () => { if (draft !== value) onCommit(draft); };
  useSaveOnLeave(commit); // the browser's Back sends no blur
  // a moment later, because the frame moves the reading point to the page when the address changes
  useEffect(() => {
    if (!autoFocus) return;
    const timer = window.setTimeout(() => input.current?.focus());
    return () => window.clearTimeout(timer);
  }, [autoFocus]);
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <Input ref={input} id={id} dir={dir} value={draft} className={field}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
    </div>
  );
}

function LimitField({ label, value, onCommit }: { label: string; value: number | null; onCommit: (v: number | null) => void }) {
  const { t } = useTranslation(), id = useId();
  const [draft, setDraft] = useDraft(value == null ? "" : String(value));
  const [bad, setBad] = useState(false);
  const commit = () => {
    const v = parseValue(draft);
    if (draft.trim() && (!v || v.op)) { setBad(true); return; }
    setBad(false);
    const n = v ? v.n : null;
    if (n !== value) onCommit(n);
  };
  useSaveOnLeave(commit); // the browser's Back sends no blur
  return (
    <div className="flex w-[130px] flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} dir="ltr" inputMode="decimal" value={draft} className={field} aria-invalid={bad || undefined} aria-describedby={bad ? id + "-err" : undefined}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
      {bad ? <p id={id + "-err"} role="alert" className="text-[0.8125rem] font-medium text-bad">{t("m.numErr")}</p> : null}
    </div>
  );
}

/** One choice among a few, with its name shown above it. */
function Choice<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: SegmentedOption<T>[]; onChange: (v: T) => void; className?: string }) {
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="mb-1.5 text-sm leading-none font-medium">{label}</legend>
      <Segmented size="sm" label={label} value={value} options={options} onChange={onChange} />
    </fieldset>
  );
}

const Heading = ({ children, count }: { children: ReactNode; count?: number }) => (
  <span className="inline-flex items-center gap-2">{children}{count == null ? null : <Count>{count}</Count>}</span>
);

/* ---------- the parts of the page ---------- */

function Identity({ m, update }: { m: Material; update: Update }) {
  const { t } = useTranslation(), unitId = useId();
  return (
    <Section title={t("m.identity")} marks={<Assume id="names" />}>
      <div className={fieldGrid}>
        <TextField className={wide} label={t("m.name")} dir="auto" autoFocus value={m.name} onCommit={(name) => update((c) => ({ ...c, name }))} />
        <TextField label={t("m.house")} dir="auto" value={m.house} onCommit={(house) => update((c) => ({ ...c, house }))} />
        <TextField label={t("m.code")} dir="ltr" value={m.code} onCommit={(code) => update((c) => ({ ...c, code }))} />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={unitId}>{t("m.unit")}</Label>
          <Select value={m.unit} onValueChange={(unit) => update((c) => ({ ...c, unit }))}>
            <SelectTrigger id={unitId} dir="ltr" className="w-full bg-card data-[size=default]:h-9"><SelectValue /></SelectTrigger>
            <SelectContent>{UNITS.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <Choice className={wide} label={t("m.kind")} value={m.kind} options={KINDS.map((k) => ({ value: k, label: t("m.kind." + k) }))} onChange={(kind) => update((c) => ({ ...c, kind }))} />
      </div>
    </Section>
  );
}

function Suppliers({ m, suppliers, update }: { m: Material; suppliers: Supplier[]; update: Update }) {
  const { t } = useTranslation(), inputId = useId(), listId = useId();
  const add = useAddSupplier();
  const [adding, setAdding] = useState(false), [name, setName] = useState(""), [open, setOpen] = useState<string | null>(null);
  const addButton = useRef<HTMLButtonElement>(null), refocus = useRef(false);
  // after a supplier is added, the cursor goes back to "Add supplier"
  useEffect(() => { if (!adding && refocus.current) { refocus.current = false; addButton.current?.focus(); } }, [adding]);
  const nameOf = (id: string) => suppliers.find((s) => s.id === id)?.name ?? id;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (clean) add.mutate(clean, { onSuccess: (s) => update((c) => (c.suppliers.includes(s.id) ? c : { ...c, suppliers: [...c.suppliers, s.id] })) });
    refocus.current = true; setAdding(false); setName("");
  };
  const remove = (sid: string) => {
    const at = m.suppliers.indexOf(sid);
    update((c) => ({ ...c, suppliers: c.suppliers.filter((x) => x !== sid) }));
    toast(t("m.supRemoved", { name: nameOf(sid) }), {
      action: { label: t("f.undo"), onClick: () => update((c) => (c.suppliers.includes(sid) ? c : { ...c, suppliers: [...c.suppliers.slice(0, at), sid, ...c.suppliers.slice(at)] })) },
    });
    addButton.current?.focus();
  };

  return (
    <Section title={<Heading count={m.suppliers.length}>{t("m.suppliers")}</Heading>} marks={<Assume id="persupplier" />}>
      {m.suppliers.length ? (
        <ul className="flex flex-col border-t border-border">
          {m.suppliers.map((sid) => {
            const src = m.sources[sid] ?? blankSource, expanded = open === sid, known = SOURCE.filter((k) => src[k]);
            return (
              <li key={sid} className="border-b border-border">
                <div className="flex items-center gap-1 pe-2">
                  <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : sid)}
                    className="grid min-h-[52px] min-w-0 flex-1 grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_auto] items-center gap-3 px-4 py-2 text-start outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
                    <span className="font-semibold"><bdi>{nameOf(sid)}</bdi></span>
                    {/* the product's own name at this supplier, then who makes it and where */}
                    <span className="text-[0.8125rem] wrap-anywhere text-ink-2">{known.length ? known.map((k, i) => <span key={k}>{i ? " · " : ""}<bdi>{src[k]}</bdi></span>) : t("m.noSource")}</span>
                    <ChevronDown aria-hidden className={cn("size-4 text-muted-foreground transition-transform duration-200", expanded && "rotate-180")} />
                  </button>
                  <button type="button" onClick={() => remove(sid)} aria-label={t("m.removeSupplier", { name: nameOf(sid) })}
                    className="grid size-8 flex-none place-items-center rounded-full text-muted-foreground outline-none hover:bg-muted hover:text-bad focus-visible:ring-3 focus-visible:ring-ring/50">
                    <X aria-hidden className="size-3.5" />
                  </button>
                </div>
                {expanded ? (
                  <div className={cn("animate-rise bg-secondary px-4 pt-3 pb-4", fieldGrid)}>
                    {SOURCE.map((k) => <TextField key={k} label={t(k === "trade" ? "m.trade" : "n." + k)} dir="auto" value={src[k]} onCommit={(v) => update((c) => ({ ...c, sources: { ...c.sources, [sid]: { ...(c.sources[sid] ?? blankSource), [k]: v } } }))} />)}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {adding ? (
          <form onSubmit={submit} className="w-[min(300px,100%)]">
            <label htmlFor={inputId} className="sr-only">{t("m.supplierName")}</label>
            <Input id={inputId} autoFocus dir="auto" list={listId} autoComplete="off" value={name} placeholder={t("m.supplierName")} className={field}
              onChange={(e) => setName(e.target.value)} onBlur={() => { if (!refocus.current) { setAdding(false); setName(""); } }} />
            <datalist id={listId}>{suppliers.filter((s) => !m.suppliers.includes(s.id)).map((s) => <option key={s.id} value={s.name} />)}</datalist>
          </form>
        ) : (
          <Button ref={addButton} type="button" variant="ghost" size="sm" className={quiet} onClick={() => setAdding(true)}><Plus aria-hidden />{t("m.addSupplier")}</Button>
        )}
      </div>
      {!m.suppliers.length ? <p className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-warn"><TriangleAlert aria-hidden className="size-3.5 shrink-0" />{t("m.noSupplier")}</p> : null}
    </Section>
  );
}

function TestEditor({ test, onChange, onRemove }: { test: TestSpec; onChange: (patch: Partial<TestSpec>) => void; onRemove: () => void }) {
  const { t } = useTranslation();
  const reversed = test.type === "range" && test.min != null && test.max != null && test.min >= test.max;
  // a limit that the new kind of standard does not use is cleared
  const setType = (type: LimitType) => onChange({ type, ...(type === "max" ? { min: null } : type === "min" ? { max: null } : type === "text" ? { min: null, max: null } : {}) });
  return (
    <div className="animate-rise flex flex-col gap-3 bg-secondary px-4 pt-3 pb-4">
      <div className={fieldGrid}>
        <TextField label={t("m.testName")} dir="auto" value={test.name} onCommit={(name) => onChange({ name })} />
        <TextField label={t("m.testUnit")} dir="ltr" value={test.unit} onCommit={(unit) => onChange({ unit })} />
      </div>
      <Choice label={t("m.type")} value={test.type} options={TYPES.map((k) => ({ value: k, label: t("m.t." + k) }))} onChange={setType} />
      <div className="flex flex-wrap items-start gap-3">
        {test.type === "min" || test.type === "range" ? <LimitField label={t("m.min")} value={test.min} onCommit={(min) => onChange({ min })} /> : null}
        {test.type === "max" || test.type === "range" ? <LimitField label={t("m.max")} value={test.max} onCommit={(max) => onChange({ max })} /> : null}
        {test.type === "text" ? <TextField className="min-w-[200px] flex-1" label={t("m.text")} dir="auto" value={test.text} onCommit={(text) => onChange({ text })} /> : null}
      </div>
      {reversed ? <p role="alert" className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5 shrink-0" />{t("m.rangeErr")}</p>
        : !hasLimits(test) ? <p className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-warn"><TriangleAlert aria-hidden className="size-3.5 shrink-0" />{t("m.noLimit")}</p> : null}
      <div><Button type="button" variant="ghost" size="sm" className={quiet} onClick={onRemove}><Trash2 aria-hidden />{t("m.removeTest")}</Button></div>
    </div>
  );
}

function QuickAdd({ m, update, box }: { m: Material; update: Update; box: RefObject<HTMLTextAreaElement | null> }) {
  const { t } = useTranslation(), id = useId();
  const [text, setText] = useState(""), [refusedOnAdd, setRefusedOnAdd] = useState(false);
  const parsed = parseQuick(text, m.tests), good = parsed.filter(isGood), refused = parsed.filter((p) => !p.ok);
  const words = { min: t("word.min"), max: t("word.max") };

  const add = () => {
    box.current?.focus();
    setRefusedOnAdd(refused.length > 0); // while typing, a half-written line is not yet a mistake
    if (!good.length) return;
    update((c) => ({ ...c, tests: [...c.tests, ...good.map(testFromLine)] }));
    setText(refused.map((p) => p.line).join("\n")); // lines that were refused stay, to be corrected
    toast(t("m.added", { count: good.length }));
  };
  // Enter adds, as in any one-line field; Shift+Enter starts another line
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } };

  return (
    <div className="mt-3 flex flex-col gap-2 rounded-[14px] bg-secondary p-4">
      <div className="flex items-center gap-1.5"><Label htmlFor={id}>{t("m.quick")}</Label><Assume id="quickadd" /></div>
      <div className="flex flex-wrap items-end gap-2">
        <Textarea ref={box} id={id} dir="ltr" rows={1} value={text} placeholder={t("m.quickPh")} onChange={(e) => { setText(e.target.value); setRefusedOnAdd(false); }} onKeyDown={onKeyDown}
          aria-invalid={refusedOnAdd || undefined} aria-describedby={parsed.length ? id + "-read" : undefined} className="max-h-42 min-h-11 min-w-48 flex-1 resize-y bg-card py-2.5 leading-normal" />
        <Button type="button" onClick={add} className="h-10 rounded-full px-4.5 shadow-[0_6px_16px_-8px_var(--primary)]">{good.length ? t("m.quickAdd", { count: good.length }) : t("m.quickAddNone")}</Button>
      </div>
      {parsed.length ? (
        <ul id={id + "-read"} aria-live="polite" className="flex flex-col gap-1 text-[0.8125rem]">
          {parsed.map((p, i) => p.ok ? (
            <li key={i} className="animate-rise flex flex-wrap items-center gap-2">
              <Check aria-hidden className="size-3.5 shrink-0 text-ok" /><b className="font-semibold"><bdi>{p.name}</bdi></b>
              <span className="rounded-full border border-border px-2 py-px text-xs whitespace-nowrap text-muted-foreground">{t("m.t." + p.type)}</span>
              <bdi className="num">{ruleText(p, words)}</bdi>
            </li>
          ) : (
            <li key={i} className="animate-rise flex flex-wrap items-center gap-2 text-bad">
              <TriangleAlert aria-hidden className="size-3.5 shrink-0" /><bdi>{p.line}</bdi><span>{t("m.err." + p.why)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span>{t("m.examples")}</span>
        {EXAMPLES.map((line) => (
          <button key={line} type="button" dir="ltr" onClick={() => { setText((now) => (now.trim() ? now.trim() + "\n" : "") + line); box.current?.focus(); }}
            className="min-h-[26px] rounded-md border border-dashed border-control bg-card px-2 text-xs font-medium text-ink-2 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">{line}</button>
        ))}
      </div>
    </div>
  );
}

function Tests({ m, others, update }: { m: Material; others: Material[]; update: Update }) {
  const { t } = useTranslation(), rule = useRuleText();
  const [open, setOpen] = useState<string | null>(null);
  const quickBox = useRef<HTMLTextAreaElement>(null);

  const patch = (id: string, change: Partial<TestSpec>) => update((c) => ({ ...c, tests: c.tests.map((x) => (x.id === id ? { ...x, ...change } : x)) }));
  const remove = (id: string) => {
    const at = m.tests.findIndex((x) => x.id === id), gone = m.tests[at];
    if (!gone) return;
    update((c) => ({ ...c, tests: c.tests.filter((x) => x.id !== id) }));
    setOpen(null);
    toast(t("m.testRemoved", { name: gone.name || "—" }), {
      action: { label: t("f.undo"), onClick: () => update((c) => (c.tests.some((x) => x.id === id) ? c : { ...c, tests: [...c.tests.slice(0, at), gone, ...c.tests.slice(at)] })) },
    });
    quickBox.current?.focus();
  };
  const copyFrom = (from: Material) => {
    const added = testsToCopy(from, m), ids = new Set(added.map((x) => x.id));
    if (added.length) update((c) => ({ ...c, tests: [...c.tests, ...added] }));
    toast(t("m.copied", { n: t("n.testsN", { count: added.length }), name: from.name }), {
      action: added.length ? { label: t("f.undo"), onClick: () => update((c) => ({ ...c, tests: c.tests.filter((x) => !ids.has(x.id)) })) } : undefined,
    });
  };

  return (
    <Section title={<Heading count={m.tests.length}>{t("m.tests")}</Heading>} aside={<>
      <span className="inline-flex items-center gap-1.5">{t("m.freeze")}<Assume id="freeze" /></span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" disabled={!others.length} className={cn(outline, "h-8 text-foreground")}>{t("m.copyFrom")}<ChevronDown aria-hidden className="text-muted-foreground" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-64">
          {others.map((x) => (
            <DropdownMenuItem key={x.id} onSelect={() => copyFrom(x)} className="py-1.5"><bdi>{x.name}</bdi><span className="num ms-auto ps-3 text-muted-foreground">({x.tests.length})</span></DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </>}>
      <div>
        <ul className="flex flex-col border-t border-border">
          {m.tests.map((x) => {
            const expanded = open === x.id;
            return (
              <li key={x.id} className="border-b border-border">
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : x.id)}
                  className="grid min-h-[52px] w-full grid-cols-[minmax(0,1.2fr)_minmax(0,1.4fr)_auto] items-center gap-3 px-4 py-2 text-start outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
                  <span className="font-semibold"><bdi>{x.name || "—"}</bdi></span>
                  <span className="num wrap-anywhere text-ink-2">{hasLimits(x) ? <bdi>{rule(x)}</bdi> : <span className="inline-flex items-center gap-1 font-medium text-warn"><TriangleAlert aria-hidden className="size-3.5 shrink-0" />{t("m.err.limitShort")}</span>}</span>
                  <ChevronDown aria-hidden className={cn("size-4 text-muted-foreground transition-transform duration-200", expanded && "rotate-180")} />
                </button>
                {expanded ? <TestEditor test={x} onChange={(change) => patch(x.id, change)} onRemove={() => remove(x.id)} /> : null}
              </li>
            );
          })}
        </ul>
        <QuickAdd m={m} update={update} box={quickBox} />
      </div>
    </Section>
  );
}

function Extras({ m, update }: { m: Material; update: Update }) {
  const { t } = useTranslation(), id = useId();
  return (
    <Section title={t("m.extras")} marks={<Assume id="trials" />} aside={t("m.extrasHint")}>
      <div className="flex flex-wrap gap-x-7 gap-y-3">
        {(["prod", "stab"] as const).map((k) => (
          <div key={k} className="flex items-center gap-2.5">
            <Switch id={id + k} checked={m[k]} onCheckedChange={(on) => update((c) => ({ ...c, [k]: on }))} />
            <Label htmlFor={id + k} className="font-normal">{t("x." + k)}</Label>
          </div>
        ))}
      </div>
    </Section>
  );
}

/** Who changed the identity, a supplier or a standard, when, and what it was before. */
function History({ m }: { m: Material }) {
  const { t } = useTranslation(), rule = useRuleText();
  const list = (m.history ?? []).slice().reverse();
  if (!list.length) return null;
  const value = (h: MaterialChange, v: MaterialChange["from"]) => (v === undefined ? "—" : typeof v === "string" ? (h.what === "kind" ? t("m.kind." + v) : v) : hasLimits(v) ? rule(v) : "—");
  const say = (h: MaterialChange) => {
    if (h.what === "created") return t("h.created");
    if (h.what === "supplier") return t(h.to ? "h.supplierAdded" : "h.supplierRemoved", { name: h.name });
    if (h.what === "prod" || h.what === "stab") return t(h.to ? "h.on" : "h.off", { what: t("x." + h.what) });
    if (h.what === "source") return t("h.changed", { what: h.name, from: value(h, h.from), to: value(h, h.to) });
    if (h.what !== "test") return t("h.changed", { what: t("m." + h.what), from: value(h, h.from), to: value(h, h.to) });
    if (!h.from) return t("h.added", { what: h.name, to: value(h, h.to) });
    if (!h.to) return t("h.removed", { what: h.name, from: value(h, h.from) });
    const before = typeof h.from === "string" ? "" : h.from.name;
    return t("h.changed", { what: h.name, from: (before && before !== h.name ? before + " " : "") + value(h, h.from), to: value(h, h.to) });
  };
  return (
    <details className="group border-t border-border pt-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg text-base font-bold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        {t("m.history")} <Count>{list.length}</Count><ChevronDown aria-hidden className="ms-auto size-4.5 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <ol className="flex flex-col gap-2.5 pt-3">
        {list.map((h) => <li key={h.id} className="flex flex-col"><span className="wrap-anywhere"><bdi>{say(h)}</bdi></span><span className="text-xs text-muted-foreground">{h.by ? <bdi>{h.by}</bdi> : t("log.system")} · {formatStamp(h.at)}</span></li>)}
      </ol>
    </details>
  );
}

export function MaterialDetail({ material: m, materials, suppliers, change, startEditing, returnTo }: {
  material: Material; materials: Material[]; suppliers: Supplier[]; change: ChangeMaterial;
  /** A material that was just created opens with its identity ready to fill in. */
  startEditing: boolean;
  /** Where the person came from to create this material, if anywhere. */
  returnTo?: string;
}) {
  const { t } = useTranslation();
  const [identity, setIdentity] = useState(startEditing);
  const update: Update = (fn) => change(m.id, fn), lack = lacks(m);
  return (
    <>
      <header className="flex flex-none flex-col gap-3 px-4 pt-4 pb-4 lg:px-6 lg:pt-5.5">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <h2 className="text-[1.375rem] leading-tight font-bold lg:text-[1.625rem]"><bdi className="wrap-anywhere">{m.name || t("m.untitled")}</bdi></h2>
            <dl className="mt-2 flex flex-wrap gap-x-5.5 gap-y-0.5 text-[0.8125rem] [&_dd]:font-medium [&_dt]:text-muted-foreground [&>div]:flex [&>div]:gap-1.5">
              {m.house ? <div><dt>{t("m.house")}</dt><dd><Code>{m.house}</Code></dd></div> : null}
              <div><dt>{t("m.code")}</dt><dd><Code>{m.code}</Code></dd></div>
              <div><dt>{t("m.kind")}</dt><dd>{t("m.kind." + m.kind)}</dd></div>
              <div><dt>{t("m.unit")}</dt><dd><bdi>{m.unit}</bdi></dd></div>
              {m.uses?.length ? <div><dt>{t("m.uses")}</dt><dd><bdi>{m.uses.join(", ")}</bdi></dd></div> : null}
              {m.fromRecord ? <div><dt>{t("m.from")}</dt><dd><Link to={(m.fromRecord.startsWith("ECH") ? "/raw/samples/" : "/raw/work/") + m.fromRecord} className="underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><Code>{m.fromRecord}</Code></Link></dd></div> : null}
            </dl>
          </div>
          <div className="flex flex-wrap items-center gap-2 [&>span:first-child]:whitespace-normal">
            {!lack ? <StatusLabel icon={Check} tone="ok" pill>{t("m.ready")}</StatusLabel> : <StatusLabel icon={TriangleAlert} tone="warn" pill>{t("m.lacks." + lack)}</StatusLabel>}
            <Button type="button" variant="outline" size="sm" className={outline} aria-expanded={identity} onClick={() => setIdentity((on) => !on)}>{t(identity ? "m.doneIdentity" : "m.editIdentity")}</Button>
          </div>
        </div>
        {returnTo ? <div><Button asChild size="sm" className="rounded-full px-3.5"><Link to={returnTo}><ArrowLeft aria-hidden className="rtl:-scale-x-100" />{t("m.backReceipt")}</Link></Button></div> : null}
      </header>
      <div className={paneBody}>
        <div className="flex flex-col gap-7 px-4 pt-2 pb-6 lg:px-6">
          {identity ? <Identity m={m} update={update} /> : null}
          <Suppliers m={m} suppliers={suppliers} update={update} />
          <Tests m={m} others={materials.filter((x) => x.id !== m.id && x.tests.length)} update={update} />
          <Extras m={m} update={update} />
          <History m={m} />
        </div>
      </div>
    </>
  );
}
