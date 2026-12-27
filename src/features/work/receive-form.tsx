/* Register a delivery: one page that unfolds. Material, then supplier, then details. The warehouse manager or the lab manager.
   A material the lab has not coded yet is registered by its name; the lab manager is asked for the code. Lot numbers are for the quality officer. */
import { ArrowRight, Building2, Check, Copy, FlaskConical, ListChecks, Search, TriangleAlert } from "lucide-react";
import { useEffect, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { useCorrectReceipt, useDeliveries, useExpected, useMaterials, useRegisterReceipt, useSuppliers } from "@/api/hooks";
import type { RegisterInput } from "@/api/lab-api";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Field, FieldMessage, messageId, NativeSelect } from "@/components/field";
import { Code } from "@/components/lab";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { answers, isQuantity, matchExpected, parseDate, testsReady } from "@/domain/rules";
import { UNITS, type Expected, type Material, type Receipt } from "@/domain/types";
import { formatDate, normalize } from "@/lib/format";
import { focusSoon } from "@/lib/focus";
import { cn } from "@/lib/utils";
import { paneBody } from "@/app/app-shell";
import { AttachField, Bar, barButtons, mainButton, sideButton } from "./detail-parts";

export interface Draft extends RegisterInput {
  query: string;
  /** Date of the delivery the unit was copied from. */
  from: string;
  /** The lab has no code for it yet. */
  uncoded: boolean;
  /** A supplier who is not approved for this material: his name is typed, and the lab manager is asked. */
  other: boolean;
}
const blank = (): Draft => ({
  uncoded: false, other: false, materialId: "", query: "", supplierId: "", name: "", details: "", supplier: "", trade: "", maker: "", origin: "",
  qty: "", unit: "kg", order: "", prodDate: "", expDate: "", obs: "", coa: "", application: "", from: "",
});
/** Opened from a line of Purchasing's list: what the list says is already filled in. */
export interface FromExpected { line: Expected; /** a material that can be received by its code */ coded: boolean; /** from one of its approved suppliers */ approved: boolean; trade: string }
const draftFrom = ({ line: x, coded, approved, trade }: FromExpected): Draft => ({
  ...blank(), expectedId: x.id, uncoded: !coded, qty: x.qty, unit: x.unit, order: x.order, trade, maker: x.maker, origin: x.origin,
  ...(coded ? { materialId: x.materialId, ...(approved ? { supplierId: x.supplierId } : { other: true, supplier: x.supplier }) } : { name: x.name, supplier: x.supplier }),
});
/** A registered delivery, opened again to correct it. */
const draftOf = (r: Receipt, supplier: string): Draft => ({
  ...blank(), uncoded: !r.materialId, other: !!r.otherSupplier, materialId: r.materialId, supplierId: r.otherSupplier || !r.materialId ? "" : r.supplierId, name: r.materialId ? "" : r.name, details: r.details, supplier,
  trade: r.trade, maker: r.maker, origin: r.origin, qty: r.qty, unit: r.unit, order: r.order, prodDate: r.prodDate, expDate: r.expDate, obs: r.obs, coa: r.coa, application: r.application ?? "",
});
/** A field that takes the whole row where the form has two columns. */
const wide = "@[520px]/detail:col-span-2";

type Issues = Partial<Record<"material" | "name" | "supplier" | "qty" | "prodDate" | "expDate", string>>;

function useIssues(d: Draft) {
  const { t } = useTranslation();
  const errors: Issues = {}, warnings: Issues = {};
  if (d.uncoded) {
    if (!d.name.trim()) errors.name = t("n.errName");
    if (!d.supplier.trim()) errors.supplier = t("n.errSupplierName");
  } else {
    if (!d.materialId) errors.material = t("n.errMaterial");
    if (d.other ? !d.supplier.trim() : !d.supplierId) errors.supplier = t(d.other ? "n.errSupplierName" : "n.errSupplier");
  }
  if (!isQuantity(d.qty)) errors.qty = t("n.errQty");
  const prod = parseDate(d.prodDate), exp = parseDate(d.expDate);
  if (d.prodDate.trim() && !prod) errors.prodDate = t("n.errDate");
  if (d.expDate.trim() && !exp) errors.expDate = t("n.errDate");
  else if (prod && exp && exp.sort < prod.sort) errors.expDate = t("n.errDates");
  else if (exp && exp.sort < new Date().toISOString().slice(0, 10)) warnings.expDate = t("n.warnExpired");
  return { errors, warnings };
}

/** Step 1: type a few letters, pick the material. Arrow keys and Enter work from the field. */
function MaterialPicker({ query, onQuery, onPick, onUncoded, invalid }: { query: string; onQuery: (q: string) => void; onPick: (m: Material) => void; /** not in the list: register it by its name */ onUncoded: () => void; invalid: boolean }) {
  const { t } = useTranslation();
  const { data: materials = [] } = useMaterials();
  const [hi, setHi] = useState(0);
  const n = normalize(query.trim());
  // while a test or a limit is missing it cannot be received by its code; it can be by its name
  const hits = materials.filter((m) => testsReady(m.tests) && (!n || normalize(`${m.name} ${m.house} ${m.code} ${Object.values(m.sources).map((x) => x.trade).join(" ")}`).includes(n)));
  const at = Math.min(hi, Math.max(0, hits.length - 1));
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setHi(Math.min(at + 1, hits.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi(Math.max(at - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (hits[at]) onPick(hits[at]); }
  };
  const marked = (text: string) => {
    const i = n ? normalize(text).indexOf(n) : -1, len = query.trim().length;
    return i < 0 ? text : <>{text.slice(0, i)}<mark className="rounded-xs bg-warn-soft text-inherit">{text.slice(i, i + len)}</mark>{text.slice(i + len)}</>;
  };
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="material" className="sr-only">{t("n.material")}</label>
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-4.5 -translate-y-1/2 text-muted-foreground" />
        <Input id="material" dir="auto" role="combobox" aria-autocomplete="list" aria-expanded aria-controls="material-list" aria-activedescendant={hits[at] ? `m-${hits[at].id}` : undefined} aria-invalid={invalid || undefined}
          autoComplete="off" className="h-11 rounded-full bg-card ps-11 text-base" placeholder={t("n.ph")} value={query} onChange={(e) => { onQuery(e.target.value); setHi(0); }} onKeyDown={onKeyDown} />
      </div>
      <ul id="material-list" role="listbox" aria-label={t("n.s1")} className="flex max-h-72 flex-col gap-0.5 overflow-y-auto rounded-2xl bg-secondary p-1.5">
        {hits.map((m, i) => (
          // the field keeps the focus; the pointer and the arrow keys both choose from this list
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <li key={m.id} id={`m-${m.id}`} role="option" aria-selected={i === at} onClick={() => onPick(m)} onMouseEnter={() => setHi(i)}
            className={cn("cursor-pointer rounded-xl px-3.5 py-2", i === at && "bg-card shadow-panel")}>
            <b dir="auto" className="font-semibold"><bdi>{marked(m.name)}</bdi></b>
            <span className="block text-[0.8125rem] text-muted-foreground"><Code>{m.code}</Code>{m.house ? <> · <Code>{m.house}</Code></> : null} · {t("n.testsN", { count: m.tests.length })} · {t("n.supN", { count: m.suppliers.length })}</span>
          </li>
        ))}
        {!hits.length ? <li role="presentation" className="px-3.5 py-3 text-muted-foreground">{t("n.nomatch")}</li> : null}
      </ul>
      {invalid ? <FieldMessage error={t("n.errMaterial")} /> : null}
      {!hits.length ? <Button type="button" variant="outline" className="w-fit rounded-full" onClick={onUncoded}>{t("n.asUncoded")}</Button> : null}
    </div>
  );
}

function Step({ n, done, title, marks, children }: { /** none when it is the only step on the page */ n?: number; done: boolean; title: string; marks?: ReactNode; children: ReactNode }) {
  if (!n) return <section className="flex flex-col gap-3.5"><div className="flex items-center gap-1.5"><h3 className="text-base font-bold">{title}</h3>{marks}</div>{children}</section>;
  return (
    <section className="animate-rise grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2.5 gap-y-3 lg:gap-x-3.5">
      <span aria-hidden className={cn("num grid size-8 place-items-center rounded-full text-[0.8125rem] font-bold", done ? "bg-ok-mark text-white" : "bg-primary-soft text-primary-text")}>{done ? <Check className="size-4" strokeWidth={3} /> : n}</span>
      <div className="flex items-center gap-1.5 self-center"><h3 className="text-base font-bold">{title}</h3>{marks}</div>
      <div className="col-span-2 flex flex-col gap-3.5 @[520px]/detail:col-span-1 @[520px]/detail:col-start-2">{children}</div>
    </section>
  );
}

interface FormProps {
  /** The switch to a lab sample, where this person can register both. */
  choice?: ReactNode;
  /** A registered delivery to correct, instead of a new one. */
  correct?: { receipt: Receipt; supplier: string };
  /** Cancelled, or the correction is saved. */
  onClose: () => void;
  /** What was typed before the switch to a lab sample, and where to keep it. */
  kept?: Draft;
  onKeep?: (draft: Draft) => void;
  /** The delivery is registered: the form holds nothing to give back. */
  onSending?: (going: boolean) => void;
}

export function ReceiveForm({ choice, correct, onClose, kept, onKeep, onSending }: FormProps) {
  const { t } = useTranslation(), { user } = useSession(), navigate = useNavigate();
  const { data: materials = [] } = useMaterials(), { data: suppliers = [] } = useSuppliers(), { data: receipts = [] } = useDeliveries(), { data: expected = [] } = useExpected();
  const arriving = useLocation().state as FromExpected | null;
  const register = useRegisterReceipt(), save = useCorrectReceipt();
  // after the quality check the material, the supplier and the dates are no longer the form's to change
  const late = !!correct?.receipt.qc;
  const [d, setD] = useState<Draft>(() => { if (correct) return draftOf(correct.receipt, correct.supplier); return kept ?? (arriving?.line ? draftFrom(arriving) : blank()); });
  useEffect(() => { onKeep?.(d); }, [d, onKeep]);
  const [touched, setTouched] = useState<Record<string, boolean>>({}), [tried, setTried] = useState(false);
  const [today] = useState(() => formatDate(Date.now()));
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const m = materials.find((x) => x.id === d.materialId);
  const { errors, warnings } = useIssues(d);
  const show = (k: keyof Issues) => (tried || touched[k] ? errors[k] ?? "" : "");
  const warn = (k: keyof Issues) => (tried || touched[k] ? warnings[k] ?? "" : "");
  // a material received for the first time: where it will be used matters most then
  const firstTime = !!m && !receipts.some((r) => r.materialId === m.id);
  const nextNumber = "R-" + String(Math.max(0, ...receipts.map((r) => Number(r.delivery.replace(/\D/g, "")) || 0)) + 1).padStart(4, "0");

  // a delivery that Purchasing announced is ticked off its list by itself: say so before it is registered
  const arrival = d.uncoded ? { order: d.order, materialId: "", supplierId: "", supplier: d.supplier, name: d.name }
    : { order: d.order, materialId: d.materialId, supplierId: d.supplierId, supplier: d.other ? d.supplier : suppliers.find((x) => x.id === d.supplierId)?.name ?? "", name: m?.name ?? "" };
  const announced = correct ? undefined : expected.find((x) => x.id === d.expectedId && !x.arrived && answers(x, arrival)) ?? matchExpected(expected, arrival);
  /** Another material or supplier than the line this form was opened from: the line and its order number no longer belong to it. */
  const letGo = (): Partial<Draft> => (d.expectedId ? { expectedId: undefined, order: "" } : {});
  const isNew = (sid: string) => receipts.length > 0 && !receipts.some((r) => r.supplierId === sid);

  const pickSupplier = (materialId: string, supplierId: string) => {
    // the manufacturer and the origin recorded for this supplier come with him; they can still be changed
    const source = materials.find((x) => x.id === materialId)?.sources[supplierId];
    // the unit is the one used last time for this material from this supplier
    const last = receipts.find((r) => r.materialId === materialId && r.supplierId === supplierId);
    set({ ...(arriving?.line.supplierId === supplierId ? {} : letGo()), supplierId, other: false, supplier: "", trade: source?.trade ?? "", maker: source?.maker ?? "", origin: source?.origin ?? "", ...(last ? { unit: last.unit, from: formatDate(last.createdAt) } : { from: "" }) });
    focusSoon("n-qty");
  };
  const pickOther = () => { set({ ...letGo(), other: true, supplierId: "", supplier: "", trade: "", maker: "", origin: "", from: "" }); focusSoon("n-supplier"); };
  const pickMaterial = (mat: Material) => {
    set({ materialId: mat.id, query: "", unit: mat.unit, supplierId: "", from: "" });
    if (!mat.suppliers.length) pickOther();
    else if (mat.suppliers.length === 1) pickSupplier(mat.id, mat.suppliers[0]);
    else focusSoon(`sup-${mat.suppliers[0]}`);
  };
  const setUncoded = (uncoded: boolean) => {
    if (uncoded === d.uncoded) return;
    // What was typed to find the material is most likely its name. If it finds one material of the list that still lacks its tests,
    // that material's own name is proposed: the lab manager is then led to it, not to a second material of almost the same name.
    const typed = normalize(d.query.trim()), listed = typed ? materials.filter((x) => !testsReady(x.tests) && normalize(x.name).includes(typed)) : [];
    set(uncoded ? { uncoded, name: d.name || (listed.length === 1 ? listed[0].name : d.query.trim()), materialId: "", supplierId: "", other: false, from: "" } : { uncoded, supplier: "" });
    focusSoon(uncoded ? "n-name" : "material");
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    const first = (Object.keys(errors) as (keyof Issues)[])[0];
    if (first) { document.getElementById(first === "material" ? "material" : first === "supplier" && !d.uncoded && !d.other ? `sup-${m?.suppliers[0] ?? ""}` : `n-${first}`)?.focus(); return; }
    const input: RegisterInput = {
      materialId: d.uncoded ? "" : d.materialId, supplierId: d.uncoded || d.other ? "" : d.supplierId, name: d.name, details: d.details, supplier: d.uncoded || d.other ? d.supplier : "", trade: d.trade, maker: d.maker, origin: d.origin,
      qty: d.qty, unit: d.unit, order: d.order, prodDate: d.prodDate, expDate: d.expDate, obs: d.obs, coa: d.coa, application: d.application, expectedId: d.expectedId,
    };
    if (correct) return save.mutate({ id: correct.receipt.id, input }, { onSuccess: (r) => { toast(t("fix.done", { id: r.id }), { id: "registered" }); onClose(); } });
    onSending?.(true);
    register.mutate(input, { onSuccess: (r) => { toast(t(d.uncoded ? "n.registeredUncoded" : "n.registered", { id: r.id }), { id: "registered" }); void navigate(`/raw/work/${r.id}`); }, onError: () => onSending?.(false) });
  };

  const text = (id: "name" | "supplier" | "trade" | "maker" | "origin" | "order" | "prodDate" | "expDate" | "obs" | "application", label: string, o: { required?: boolean; dir?: "ltr" | "auto"; date?: boolean; className?: string; marks?: ReactNode; hint?: string; list?: string } = {}) => {
    const key = id as keyof Issues, error = show(key), warning = warn(key);
    return (
      <Field id={`n-${id}`} label={label} optional={!o.required} error={error} warning={warning} hint={o.date ? t("n.dateHint") : o.hint} className={o.className} marks={o.marks}>
        <Input id={`n-${id}`} dir={o.dir ?? "auto"} autoComplete="off" required={o.required} list={o.list} className="h-9 bg-card" inputMode={o.date ? "numeric" : undefined} placeholder={o.date ? t("n.datePh") : undefined}
          value={d[id]} onChange={(e) => set({ [id]: e.target.value })} onBlur={() => setTouched((x) => ({ ...x, [id]: true }))} aria-invalid={!!error || undefined} aria-describedby={messageId(`n-${id}`, error || warning || o.date || o.hint)} />
      </Field>
    );
  };

  return (
    <form className="contents" id="receive-form" noValidate onSubmit={submit}>
      <header className="flex-none px-4 pt-4 pb-3 lg:px-6 lg:pt-5">
        <div className="flex items-center gap-1.5"><h2 id="detail-title" tabIndex={-1} className="text-[1.375rem] leading-tight font-bold outline-none">{t(correct ? "fix.open" : "n.title")}</h2><Assume id={correct ? "correction" : "quantity"} /></div>
        <p className="text-muted-foreground">{correct ? <><Code>{correct.receipt.delivery}</Code> · </> : null}{t(late ? "fix.late" : correct ? "fix.sub" : "n.sub")}</p>
        {choice}
        {expected.some((x) => !x.arrived) && !d.expectedId && !correct ? <p className="mt-2 text-[0.8125rem]"><Link to="/raw/expected" className="inline-flex items-center gap-1.5 font-medium text-primary-text underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><ListChecks aria-hidden className="size-3.5" />{t("n.fromList")}</Link></p> : null}
      </header>
      <div className={cn(paneBody, "px-4 lg:px-6")}>
        <div className="flex max-w-[760px] flex-col gap-7 pt-2 pb-6">
          {late ? (
            <div className="flex items-center gap-3 rounded-2xl bg-secondary px-4 py-3">
              <FlaskConical aria-hidden className="size-5 text-primary-text" />
              <div className="min-w-0 flex-1"><b className="font-semibold"><bdi>{correct.receipt.name}</bdi></b><span className="block text-[0.8125rem] text-muted-foreground"><bdi>{correct.supplier}</bdi></span></div>
            </div>
          ) : <>
          <Step n={1} done={d.uncoded ? !!d.name.trim() : !!m} title={t("n.s1")} marks={<Assume id="uncoded" />}>
            {d.expectedId ? null : <Segmented name="coded" label={t("n.coding")} value={d.uncoded ? "no" : "yes"} onChange={(v) => setUncoded(v === "no")} options={[{ value: "yes", id: "coded-yes", label: t("n.coded") }, { value: "no", id: "coded-no", label: t("n.uncoded") }]} />}
            {d.uncoded ? (
              <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 @[520px]/detail:grid-cols-2">
                {text("name", t("n.name"), { required: true, className: wide, hint: t("n.nameHint") })}
                <Field id="n-details" label={t("s.details")} optional className={wide}>
                  <Textarea id="n-details" dir="auto" rows={2} className="bg-card" value={d.details} onChange={(e) => set({ details: e.target.value })} />
                </Field>
              </div>
            ) : m ? (
              <div className="flex items-center gap-3 rounded-2xl bg-secondary px-4 py-3">
                <FlaskConical aria-hidden className="size-5 text-primary-text" />
                <div className="min-w-0 flex-1"><b className="font-semibold"><bdi>{m.name}</bdi></b><span className="block text-[0.8125rem] text-muted-foreground"><Code>{m.code}</Code>{m.house ? <> · <Code>{m.house}</Code></> : null} · {t("m.kind." + m.kind)}</span></div>
                <Button type="button" variant="outline" size="sm" id="change-material" className="rounded-full" onClick={() => { set({ materialId: "", supplierId: "", other: false, supplier: "", from: "", ...letGo() }); focusSoon("material"); }}>{t("n.change")}</Button>
              </div>
            ) : <MaterialPicker query={d.query} onQuery={(query) => set({ query })} onPick={pickMaterial} onUncoded={() => setUncoded(true)} invalid={tried && !d.materialId} />}
          </Step>
          {d.uncoded ? (
            <Step n={2} done={!!d.supplier.trim()} title={t("n.s2")}>
              {text("supplier", t("w.supplier"), { required: true, list: "n-suppliers" })}
              <datalist id="n-suppliers">{suppliers.map((x) => <option key={x.id} value={x.name} />)}</datalist>
            </Step>
          ) : m ? (
            <Step n={2} done={d.other ? !!d.supplier.trim() : !!d.supplierId} title={t("n.s2")} marks={<><Assume id="persupplier" /><Assume id="othersupplier" /></>}>
              {m.suppliers.length ? <fieldset>
                <legend className="sr-only">{t("n.approved")}</legend>
                <div className="flex flex-wrap gap-2">
                  {m.suppliers.map((sid) => (
                    <label key={sid} className="relative">
                      <input type="radio" className="peer sr-only" name="supplier" id={`sup-${sid}`} value={sid} checked={d.supplierId === sid} onChange={() => pickSupplier(m.id, sid)} />
                      <span className="flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-border bg-card px-4.5 font-medium transition-colors hover:bg-secondary peer-checked:border-primary peer-checked:bg-primary-soft peer-checked:text-primary-text peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50"><bdi>{suppliers.find((s) => s.id === sid)?.name}</bdi>{isNew(sid) ? <span className="rounded-full bg-trial-soft px-2 py-0.5 text-xs text-trial">{t("n.newSupplier")}</span> : null}</span>
                    </label>
                  ))}
                  <label className="relative">
                    <input type="radio" className="peer sr-only" name="supplier" id="sup-other" value="" checked={d.other} onChange={pickOther} />
                    <span className="flex min-h-10 cursor-pointer items-center gap-2 rounded-full border border-dashed border-control bg-card px-4.5 font-medium transition-colors hover:bg-secondary peer-checked:border-solid peer-checked:border-primary peer-checked:bg-primary-soft peer-checked:text-primary-text peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50"><Building2 aria-hidden className="size-4" />{t("n.otherSupplier")}</span>
                  </label>
                </div>
              </fieldset> : <p className="text-ink-2">{t("n.noneApproved")}</p>}
              {d.other ? <>
                {text("supplier", t("w.supplier"), { required: true, list: "n-suppliers", hint: t("n.otherHint") })}
                <datalist id="n-suppliers">{suppliers.filter((x) => !m.suppliers.includes(x.id)).map((x) => <option key={x.id} value={x.name} />)}</datalist>
              </> : tried && !d.supplierId ? <FieldMessage error={t("n.errSupplier")} /> : <FieldMessage hint={t("n.approvedHint")} />}
            </Step>
          ) : null}
          </>}
          {d.uncoded || (m && (d.supplierId || d.other)) ? (
            <Step n={late ? undefined : 3} done={false} title={t("n.s3")} marks={<Assume id="required" />}>
              {announced ? <p className="flex items-start gap-2 rounded-2xl bg-ok-soft px-4 py-2.5 text-[0.8125rem]"><ListChecks aria-hidden className="mt-0.5 size-4 flex-none text-ok" /><span>{t("n.announced", { order: announced.order, qty: `${announced.qty} ${announced.unit}`, d: formatDate(announced.due) })}</span></p> : null}
              {d.from ? <p className="flex items-center gap-1.5 text-[0.8125rem] text-muted-foreground"><Copy aria-hidden className="size-3.5" />{t("n.fromLast", { d: d.from })}</p> : null}
              <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 @[520px]/detail:grid-cols-2">
                <Field id="n-qty" label={t("n.qty")} error={show("qty")}>
                  <div className="flex gap-2">
                    <Input id="n-qty" dir="ltr" inputMode="decimal" required autoComplete="off" className="h-9 bg-card" value={d.qty} onChange={(e) => set({ qty: e.target.value })} onBlur={() => setTouched((x) => ({ ...x, qty: true }))} aria-invalid={!!show("qty") || undefined} aria-describedby={messageId("n-qty", show("qty"))} />
                    <NativeSelect aria-label={t("n.unit")} className="w-20" value={d.unit} onChange={(e) => set({ unit: e.target.value })}>{UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</NativeSelect>
                  </div>
                </Field>
                {text("order", t("n.order"), { dir: "ltr" })}
                {text("trade", t("m.trade"))}
                {text("maker", t("n.maker"), { marks: <Assume id="source" /> })}
                {text("origin", t("n.origin"), { hint: t("n.originHint") })}
                {text("application", t("n.app"), { className: wide, hint: firstTime ? t("n.appFirst") : t("n.appHint"), marks: <Assume id="application" /> })}
                {/* after the quality check each lot has its own dates */}
                {late ? null : <>{text("prodDate", t("n.prod"), { dir: "ltr", date: true })}{text("expDate", t("n.exp"), { dir: "ltr", date: true })}</>}
                <AttachField className={wide} file={d.coa} onFile={(coa) => set({ coa })} />
                {text("obs", t("n.obs"), { className: wide })}
              </div>
              <div className="flex flex-col gap-1.5">
                <dl aria-label={t("n.auto")} className="flex flex-wrap gap-x-8 gap-y-2 rounded-2xl bg-secondary px-4 py-3">
                  <div><dt className="text-[0.8125rem] text-muted-foreground">{t("n.autoNum")}</dt><dd className="font-medium"><Code>{correct?.receipt.delivery ?? nextNumber}</Code></dd></div>
                  <div><dt className="text-[0.8125rem] text-muted-foreground">{t("n.autoDate")}</dt><dd className="font-medium"><bdi>{correct ? formatDate(correct.receipt.createdAt) : today}</bdi></dd></div>
                  <div><dt className="text-[0.8125rem] text-muted-foreground">{t("n.autoBy")}</dt><dd className="font-medium"><bdi>{correct?.receipt.registeredBy ?? user.name}</bdi></dd></div>
                </dl>
                <FieldMessage hint={t("n.auto")} />
              </div>
            </Step>
          ) : null}
        </div>
      </div>
      <Bar>
        {tried && Object.keys(errors).length ? <p role="alert" className="flex items-center gap-1 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5" />{t("n.fix")}</p> : null}
        <div className={barButtons}>
          <Button type="button" variant="outline" className={sideButton} onClick={onClose}>{t("n.cancel")}</Button>
          <Button type="submit" className={mainButton} disabled={register.isPending || save.isPending}>{t(correct ? "fix.save" : "n.save")}<ArrowRight aria-hidden className="rtl:-scale-x-100" /></Button>
        </div>
      </Bar>
    </form>
  );
}
