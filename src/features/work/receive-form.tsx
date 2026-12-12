/* Register a delivery or a sample: one page that unfolds. Material, then supplier, then details. The warehouse manager, or the lab manager for what reaches the lab directly. */
import { ArrowRight, Check, Copy, FlaskConical, Paperclip, Search, TriangleAlert } from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useMaterials, useReceipts, useRegisterReceipt, useSuppliers } from "@/api/hooks";
import type { RegisterInput } from "@/api/lab-api";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Field, FieldMessage, messageId, NativeSelect } from "@/components/field";
import { Code } from "@/components/lab";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { parseDate } from "@/domain/rules";
import type { Material, Receipt } from "@/domain/types";
import { formatDate, normalize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { paneBody } from "@/app/app-shell";
import { Bar, barButtons, mainButton, sideButton } from "./detail-parts";

interface Draft extends RegisterInput {
  query: string;
  /** Date of the delivery the unit was copied from. */
  from: string;
}
const blank = (kind: Draft["kind"]): Draft => ({ materialId: "", query: "", supplierId: "", qty: "", unit: "kg", lot: "", order: "", prodDate: "", expDate: "", obs: "", coa: "", kind, application: "", from: "" });
// a discarded draft can be brought back from the toast
let discarded: Draft | null = null;

/** A field that takes the whole row where the form has two columns. */
const wide = "@[520px]/detail:col-span-2";

type Issues = Partial<Record<"material" | "supplier" | "qty" | "lot" | "prodDate" | "expDate", string>>;

function useIssues(d: Draft, receipts: Receipt[]) {
  const { t } = useTranslation();
  const errors: Issues = {}, warnings: Issues = {};
  if (!d.materialId) errors.material = t("n.errMaterial");
  if (!d.supplierId) errors.supplier = t("n.errSupplier");
  if (!/^\d[\d\s.,]*$/.test(d.qty.trim())) errors.qty = t("n.errQty");
  if (!d.lot.trim()) errors.lot = t("n.errLot");
  const prod = parseDate(d.prodDate), exp = parseDate(d.expDate);
  if (d.prodDate.trim() && !prod) errors.prodDate = t("n.errDate");
  if (d.expDate.trim() && !exp) errors.expDate = t("n.errDate");
  else if (prod && exp && exp.sort < prod.sort) errors.expDate = t("n.errDates");
  else if (exp && exp.sort < new Date().toISOString().slice(0, 10)) warnings.expDate = t("n.warnExpired");
  const dup = d.lot.trim() ? receipts.find((r) => r.supplierId === d.supplierId && r.materialId === d.materialId && normalize(r.lot) === normalize(d.lot.trim())) : undefined;
  if (dup) warnings.lot = t("n.warnDup", { id: dup.id });
  return { errors, warnings };
}

/** Step 1: type a few letters, pick the material. Arrow keys and Enter work from the field. */
function MaterialPicker({ query, onQuery, onPick, invalid }: { query: string; onQuery: (q: string) => void; onPick: (m: Material) => void; invalid: boolean }) {
  const { t } = useTranslation();
  const { data: materials = [] } = useMaterials();
  const [hi, setHi] = useState(0);
  const n = normalize(query.trim());
  const hits = materials.filter((m) => m.tests.length && (!n || normalize(`${m.name} ${m.code}`).includes(n)));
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
            <span className="block text-[0.8125rem] text-muted-foreground"><Code>{m.code}</Code> · {t("n.testsN", { count: m.tests.length })} · {t("n.supN", { count: m.suppliers.length })}</span>
          </li>
        ))}
        {!hits.length ? <li role="presentation" className="px-3.5 py-3 text-muted-foreground">{t("n.nomatch")} {t("n.onlyMgr")}</li> : null}
      </ul>
      {invalid ? <FieldMessage error={t("n.errMaterial")} /> : null}
    </div>
  );
}

function Step({ n, done, title, marks, children }: { n: number; done: boolean; title: string; marks?: ReactNode; children: ReactNode }) {
  return (
    <section className="animate-rise grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2.5 gap-y-3 lg:gap-x-3.5">
      <span aria-hidden className={cn("num grid size-8 place-items-center rounded-full text-[0.8125rem] font-bold", done ? "bg-ok-mark text-white" : "bg-primary-soft text-primary-text")}>{done ? <Check className="size-4" strokeWidth={3} /> : n}</span>
      <div className="flex items-center gap-1.5 self-center"><h3 className="text-base font-bold">{title}</h3>{marks}</div>
      <div className="col-span-2 flex flex-col gap-3.5 @[520px]/detail:col-span-1 @[520px]/detail:col-start-2">{children}</div>
    </section>
  );
}

export function ReceiveForm() {
  const { t } = useTranslation(), { user } = useSession(), navigate = useNavigate();
  const { data: materials = [] } = useMaterials(), { data: suppliers = [] } = useSuppliers(), { data: receipts = [] } = useReceipts();
  const register = useRegisterReceipt();
  const [d, setD] = useState<Draft>(() => { const back = discarded; discarded = null; return back ?? blank(user.id === "mgr" ? "sample" : "delivery"); });
  const [touched, setTouched] = useState<Record<string, boolean>>({}), [tried, setTried] = useState(false);
  const [today] = useState(() => formatDate(Date.now()));
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));
  const m = materials.find((x) => x.id === d.materialId);
  const { errors, warnings } = useIssues(d, receipts);
  const show = (k: keyof Issues) => (tried || touched[k] ? errors[k] ?? "" : "");
  const warn = (k: keyof Issues) => (tried || touched[k] ? warnings[k] ?? "" : "");
  // a material received for the first time: where it will be used matters most then
  const firstTime = !!m && !receipts.some((r) => r.materialId === m.id);
  const nextNumber = "R-0" + (Math.max(0, ...receipts.map((r) => Number(r.id.replace(/\D/g, "")) || 0)) + 1);

  const pickSupplier = (materialId: string, supplierId: string) => {
    // the unit is the one used last time for this material from this supplier
    const last = receipts.find((r) => r.materialId === materialId && r.supplierId === supplierId);
    set({ supplierId, ...(last ? { unit: last.unit, from: formatDate(last.createdAt) } : { from: "" }) });
    window.setTimeout(() => document.getElementById("n-qty")?.focus(), 60);
  };
  const pickMaterial = (mat: Material) => {
    set({ materialId: mat.id, query: "", unit: mat.unit, supplierId: "", from: "" });
    if (mat.suppliers.length === 1) pickSupplier(mat.id, mat.suppliers[0]);
    else window.setTimeout(() => document.getElementById(`sup-${mat.suppliers[0]}`)?.focus(), 60);
  };
  const cancel = () => {
    const had = !!(d.materialId || d.lot || d.qty);
    void navigate("/raw/work");
    if (had) toast(t("n.discarded"), { id: "discard", action: { label: t("f.undo"), onClick: () => { discarded = d; void navigate("/raw/work/new"); } } });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    const first = (Object.keys(errors) as (keyof Issues)[])[0];
    if (first) { document.getElementById(first === "material" ? "material" : first === "supplier" ? `sup-${m?.suppliers[0] ?? ""}` : `n-${first}`)?.focus(); return; }
    const input: RegisterInput = { materialId: d.materialId, supplierId: d.supplierId, qty: d.qty, unit: d.unit, lot: d.lot, order: d.order, prodDate: d.prodDate, expDate: d.expDate, obs: d.obs, coa: d.coa, kind: d.kind, application: d.application };
    register.mutate(input, { onSuccess: (r) => { toast(t("n.registered", { id: r.id }), { id: "registered" }); void navigate(`/raw/work/${r.id}`); } });
  };

  const text = (id: "lot" | "order" | "prodDate" | "expDate" | "obs" | "application", label: string, o: { required?: boolean; dir?: "ltr" | "auto"; date?: boolean; className?: string; marks?: ReactNode; hint?: string } = {}) => {
    const plain = id === "order" || id === "obs" || id === "application";
    const key = id as keyof Issues, error = plain ? "" : show(key), warning = plain ? "" : warn(key);
    return (
      <Field id={`n-${id}`} label={label} optional={!o.required} error={error} warning={warning} hint={o.date ? t("n.dateHint") : o.hint} className={o.className} marks={o.marks}>
        <Input id={`n-${id}`} dir={o.dir ?? "auto"} autoComplete="off" required={o.required} className="h-9 bg-card" inputMode={o.date ? "numeric" : undefined} placeholder={o.date ? t("n.datePh") : undefined}
          value={d[id]} onChange={(e) => set({ [id]: e.target.value })} onBlur={() => setTouched((x) => ({ ...x, [id]: true }))} aria-invalid={!!error || undefined} aria-describedby={messageId(`n-${id}`, error || warning || o.date || o.hint)} />
      </Field>
    );
  };

  return (
    <form className="contents" id="receive-form" noValidate onSubmit={submit}>
      <header className="flex-none px-4 pt-4 pb-3 lg:px-6 lg:pt-5">
        <div className="flex items-center gap-1.5"><h2 id="detail-title" tabIndex={-1} className="text-[1.375rem] leading-tight font-bold outline-none">{t("n.title")}</h2><Assume id="entry" /><Assume id="quantity" /></div>
        <p className="text-muted-foreground">{t("n.sub")}</p>
      </header>
      <div className={cn(paneBody, "px-4 lg:px-6")}>
        <div className="flex max-w-[760px] flex-col gap-7 pt-2 pb-6">
          <Step n={1} done={!!m} title={t("n.s1")}>
            {m ? (
              <div className="flex items-center gap-3 rounded-2xl bg-secondary px-4 py-3">
                <FlaskConical aria-hidden className="size-5 text-primary-text" />
                <div className="min-w-0 flex-1"><b className="font-semibold"><bdi>{m.name}</bdi></b><span className="block text-[0.8125rem] text-muted-foreground"><Code>{m.code}</Code>{m.kind === "compound" ? <> · {t("n.compound")}</> : null}</span></div>
                <Button type="button" variant="outline" size="sm" id="change-material" className="rounded-full" onClick={() => { set({ materialId: "", supplierId: "", from: "" }); window.setTimeout(() => document.getElementById("material")?.focus(), 60); }}>{t("n.change")}</Button>
              </div>
            ) : <MaterialPicker query={d.query} onQuery={(query) => set({ query })} onPick={pickMaterial} invalid={tried && !d.materialId} />}
          </Step>
          {m ? (
            <Step n={2} done={!!d.supplierId} title={t("n.s2")} marks={<><Assume id="persupplier" />{m.kind === "compound" ? <Assume id="compound" /> : null}</>}>
              <fieldset>
                <legend className="sr-only">{t("n.approved")}</legend>
                <div className="flex flex-wrap gap-2">
                  {m.suppliers.map((sid) => (
                    <label key={sid} className="relative">
                      <input type="radio" className="peer sr-only" name="supplier" id={`sup-${sid}`} value={sid} checked={d.supplierId === sid} onChange={() => pickSupplier(m.id, sid)} />
                      <span className="flex min-h-10 cursor-pointer items-center rounded-full border border-border bg-card px-4.5 font-medium transition-colors hover:bg-secondary peer-checked:border-primary peer-checked:bg-primary-soft peer-checked:text-primary-text peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50"><bdi>{suppliers.find((s) => s.id === sid)?.name}</bdi></span>
                    </label>
                  ))}
                </div>
              </fieldset>
              {tried && !d.supplierId ? <FieldMessage error={t("n.errSupplier")} /> : <FieldMessage hint={t("n.approved")} />}
            </Step>
          ) : null}
          {m && d.supplierId ? (
            <Step n={3} done={false} title={t("n.s3")} marks={<Assume id="required" />}>
              {d.from ? <p className="flex items-center gap-1.5 text-[0.8125rem] text-muted-foreground"><Copy aria-hidden className="size-3.5" />{t("n.fromLast", { d: d.from })}</p> : null}
              {/* the control names itself to a screen reader; the visible label is for the eye only */}
              <div id="n-kind-box" className="flex flex-col gap-1.5">
                <span aria-hidden className="text-[0.8125rem] font-medium text-ink-2">{t("n.kind")}</span>
                <Segmented name="n-kind" label={t("n.kind")} value={d.kind} onChange={(kind) => set({ kind })} options={[{ value: "delivery", id: "n-kind-delivery", label: t("n.kind.delivery") }, { value: "sample", id: "n-kind-sample", label: t("n.kind.sample") }]} />
              </div>
              <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 @[520px]/detail:grid-cols-2">
                <Field id="n-qty" label={t("n.qty")} error={show("qty")}>
                  <div className="flex gap-2">
                    <Input id="n-qty" dir="ltr" inputMode="decimal" required autoComplete="off" className="h-9 bg-card" value={d.qty} onChange={(e) => set({ qty: e.target.value })} onBlur={() => setTouched((x) => ({ ...x, qty: true }))} aria-invalid={!!show("qty") || undefined} aria-describedby={messageId("n-qty", show("qty"))} />
                    <NativeSelect aria-label={t("n.unit")} className="w-20" value={d.unit} onChange={(e) => set({ unit: e.target.value })}>{["kg", "t", "g", "L"].map((u) => <option key={u} value={u}>{u}</option>)}</NativeSelect>
                  </div>
                </Field>
                {text("lot", t("n.lot"), { required: true, dir: "ltr", marks: <Assume id="duplicate" /> })}
                {text("application", t("n.app"), { className: wide, hint: firstTime ? t("n.appFirst") : t("n.appHint"), marks: <Assume id="application" /> })}
                {text("order", t("n.order"), { dir: "ltr" })}
                {text("prodDate", t("n.prod"), { dir: "ltr", date: true })}
                {text("expDate", t("n.exp"), { dir: "ltr", date: true })}
                <div className={cn(wide, "flex flex-col gap-1.5")}>
                  <span id="coa-label" className="text-[0.8125rem] font-medium text-ink-2">{t("n.coa")}<span className="font-normal text-muted-foreground"> · {t("form.optional")}</span></span>
                  <div className="flex items-center gap-3">
                    {d.coa ? <><span className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-[0.8125rem]"><Paperclip aria-hidden className="size-3.5" /><bdi>{d.coa}</bdi></span><Button type="button" variant="ghost" size="sm" onClick={() => set({ coa: "" })}>{t("n.attached")}</Button></>
                      : <Button type="button" variant="outline" className="rounded-full" aria-describedby="coa-label" onClick={() => set({ coa: `certificat-${d.lot.trim() || "fournisseur"}.pdf` })}><Paperclip aria-hidden />{t("n.attach")}</Button>}
                  </div>
                  <FieldMessage hint={t("n.attachSim")} />
                </div>
                {text("obs", t("n.obs"), { className: wide })}
              </div>
              <div className="flex flex-col gap-1.5">
                <dl aria-label={t("n.auto")} className="flex flex-wrap gap-x-8 gap-y-2 rounded-2xl bg-secondary px-4 py-3">
                  <div><dt className="text-[0.8125rem] text-muted-foreground">{t("n.autoNum")}</dt><dd className="font-medium"><Code>{nextNumber}</Code></dd></div>
                  <div><dt className="text-[0.8125rem] text-muted-foreground">{t("n.autoDate")}</dt><dd className="font-medium"><bdi>{today}</bdi></dd></div>
                  <div><dt className="text-[0.8125rem] text-muted-foreground">{t("n.autoBy")}</dt><dd className="font-medium"><bdi>{user.name}</bdi></dd></div>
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
          <Button type="button" variant="outline" className={sideButton} onClick={cancel}>{t("n.cancel")}</Button>
          <Button type="submit" className={mainButton} disabled={register.isPending}>{t("n.save")}<ArrowRight aria-hidden className="rtl:-scale-x-100" /></Button>
        </div>
      </Bar>
    </form>
  );
}
