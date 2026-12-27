/* Register a lab sample: one page. It then goes to the lab manager, who picks its tests or keeps it in the library. */
import { ArrowRight, TriangleAlert } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useRegisterSample, useSamples, useSaveSample, useSuppliers } from "@/api/hooks";
import type { SampleInput } from "@/api/lab-api";
import { Segmented } from "@/components/segmented";
import { seesResults } from "@/domain/queues";
import { MATERIAL_KINDS, UNITS, type Receipt } from "@/domain/types";
import { paneBody } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Field, FieldMessage, messageId, NativeSelect } from "@/components/field";
import { Code } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { isQuantity } from "@/domain/rules";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AttachField, Bar, barButtons, mainButton, sideButton } from "./detail-parts";
import { PurposeField } from "./sample-panel";

/** A field that takes the whole row where the form has two columns. */
const wide = "@[520px]/detail:col-span-2";
const input = "h-9 bg-card max-md:h-11";

interface Props {
  /** The switch to a delivery, where this person can register both. */
  choice?: ReactNode;
  /** Where somebody outside the lab goes after handing the sample over. */
  back?: string;
  /** A registered sample to correct, instead of a new one. */
  correct?: Receipt;
  /** Cancelled, or the correction is saved. */
  onClose: () => void;
  /** What was typed before the switch to a delivery, and where to keep it. */
  kept?: SampleInput;
  onKeep?: (draft: SampleInput) => void;
  /** The sample is registered: the form holds nothing to give back. */
  onSending?: (going: boolean) => void;
}

export function SampleForm({ choice, back = "/raw/work", correct, onClose, kept, onKeep, onSending }: Props) {
  const { t } = useTranslation(), { user } = useSession(), navigate = useNavigate();
  const add = useRegisterSample(), save = useSaveSample(), { data: samples = [] } = useSamples(), { data: suppliers = [] } = useSuppliers();
  const [d, setD] = useState<SampleInput>(() => kept ?? (correct ? { name: correct.name, kind: correct.materialKind ?? "raw", trade: correct.trade, source: correct.source, maker: correct.maker, origin: correct.origin, qty: correct.qty, unit: correct.unit, coa: correct.coa, purpose: correct.purpose, note: correct.obs } : { name: "", kind: "raw", trade: "", source: "", maker: "", origin: "", qty: "", unit: "kg", coa: "", purpose: "later", note: "" }));
  useEffect(() => { onKeep?.(d); }, [d, onKeep]);
  const [touched, setTouched] = useState<Record<string, boolean>>({}), [tried, setTried] = useState(false);
  const [today] = useState(() => formatDate(Date.now()));
  // the warehouse hands it over: it neither follows the sample nor sees the lab's numbering
  const lab = seesResults(user.id);
  const set = (patch: Partial<SampleInput>) => setD((x) => ({ ...x, ...patch }));
  const errors = { name: d.name.trim() ? "" : t("ls.errName"), qty: isQuantity(d.qty) ? "" : t("n.errQty") };
  const show = (k: keyof typeof errors) => (tried || touched[k] ? errors[k] : "");
  const nextNumber = "ECH-" + String(Math.max(0, ...samples.map((s) => Number(s.id.replace(/\D/g, "")) || 0)) + 1).padStart(3, "0");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    const first = errors.name ? "name" : errors.qty ? "qty" : "";
    if (first) { document.getElementById(`ls-${first}`)?.focus(); return; }
    if (correct) {
      // what it is for, its note and its certificate are changed on the sample itself
      const { name, kind, trade, source, maker, origin, qty, unit } = d, patch = { name, kind, trade, source, maker, origin, qty, unit };
      return save.mutate({ id: correct.id, patch }, { onSuccess: (s) => { toast(t("fix.done", { id: s.id }), { id: "ls-added" }); onClose(); } });
    }
    onSending?.(true);
    add.mutate(d, { onSuccess: (s) => { toast(t("ls.added", { id: s.id }), { id: "ls-added" }); void navigate(lab ? `/raw/samples/${s.id}` : back); }, onError: () => onSending?.(false) });
  };
  const text = (id: "name" | "trade" | "source" | "maker" | "origin", label: string, o: { className?: string; list?: string } = {}) => {
    const error = id === "name" ? show("name") : "";
    return (
      <Field id={`ls-${id}`} label={label} optional={id !== "name"} error={error} className={o.className}>
        <Input id={`ls-${id}`} dir="auto" autoComplete="off" required={id === "name"} list={o.list} className={input} value={d[id]} onChange={(e) => set({ [id]: e.target.value })} onBlur={() => setTouched((x) => ({ ...x, [id]: true }))}
          aria-invalid={!!error || undefined} aria-describedby={messageId(`ls-${id}`, error)} />
      </Field>
    );
  };

  return (
    <form className="contents" id="sample-form" noValidate onSubmit={submit}>
      <header className="flex-none px-4 pt-4 pb-3 lg:px-6 lg:pt-5">
        <div className="flex items-center gap-1.5"><h2 id="detail-title" tabIndex={-1} className="text-[1.375rem] leading-tight font-bold outline-none">{t(correct ? "fix.open" : "ls.new")}</h2><Assume id={correct ? "correction" : "labsample"} /></div>
        <p className="text-muted-foreground">{correct ? <><Code>{correct.id}</Code> · {t("fix.sub")}</> : t("ls.newSub")}</p>
        {choice}
      </header>
      <div className={cn(paneBody, "px-4 lg:px-6")}>
        <div className="flex max-w-[760px] flex-col gap-5 pt-2 pb-6">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 @[520px]/detail:grid-cols-2">
            {text("name", t("ls.name"), { className: wide })}
            <Field id="ls-qty" label={t("n.qty")} error={show("qty")}>
              <div className="flex gap-2">
                <Input id="ls-qty" dir="ltr" inputMode="decimal" required autoComplete="off" className={input} value={d.qty} onChange={(e) => set({ qty: e.target.value })} onBlur={() => setTouched((x) => ({ ...x, qty: true }))}
                  aria-invalid={!!show("qty") || undefined} aria-describedby={messageId("ls-qty", show("qty"))} />
                <NativeSelect aria-label={t("n.unit")} className="w-20 max-md:h-11" value={d.unit} onChange={(e) => set({ unit: e.target.value })}>{UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</NativeSelect>
              </div>
            </Field>
            {text("trade", t("m.trade"))}
            {text("source", t("ls.source"), { className: wide, list: "ls-suppliers" })}
            <datalist id="ls-suppliers">{suppliers.map((s) => <option key={s.id} value={s.name} />)}</datalist>
            {text("maker", t("n.maker"))}
            {text("origin", t("n.origin"))}
            <div className={cn("flex flex-col gap-1.5", wide)}>
              <span aria-hidden className="text-[0.8125rem] font-medium text-ink-2">{t("m.kind")}</span>
              <Segmented name="ls-kind" label={t("m.kind")} value={d.kind} onChange={(kind) => set({ kind })} options={MATERIAL_KINDS.map((k) => ({ value: k, label: t("m.kind." + k) }))} className="max-md:rounded-3xl" />
            </div>
            {correct ? null : <>
            <PurposeField className={wide} value={d.purpose} onChange={(purpose) => set({ purpose })} />
            <AttachField className={wide} file={d.coa} onFile={(coa) => set({ coa })} />
            <Field id="ls-note" label={t("ls.note")} optional className={wide}>
              <Textarea id="ls-note" dir="auto" rows={2} className="bg-card" value={d.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
            </>}
          </div>
          {correct ? null : <div className="flex flex-col gap-1.5">
            <dl aria-label={t("n.auto")} className="flex flex-wrap gap-x-8 gap-y-2 rounded-2xl bg-secondary px-4 py-3">
              {lab ? <div><dt className="text-[0.8125rem] text-muted-foreground">{t("ls.num")}</dt><dd className="font-medium"><Code>{nextNumber}</Code></dd></div> : null}
              <div><dt className="text-[0.8125rem] text-muted-foreground">{t("n.autoDate")}</dt><dd className="font-medium"><bdi>{today}</bdi></dd></div>
              <div><dt className="text-[0.8125rem] text-muted-foreground">{t("ls.by")}</dt><dd className="font-medium"><bdi>{user.name}</bdi></dd></div>
            </dl>
            <FieldMessage hint={t("n.auto")} />
          </div>}
        </div>
      </div>
      <Bar>
        {tried && (errors.name || errors.qty) ? <p role="alert" className="flex items-center gap-1 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5" />{t("n.fix")}</p> : null}
        <div className={barButtons}>
          <Button type="button" variant="outline" className={sideButton} onClick={onClose}>{t("n.cancel")}</Button>
          <Button type="submit" className={mainButton} disabled={add.isPending || save.isPending}>{t(correct ? "fix.save" : "ls.save")}<ArrowRight aria-hidden className="rtl:-scale-x-100" /></Button>
        </div>
      </Bar>
    </form>
  );
}
