/* Extra trials some materials need before they can be accepted: a production trial and a stability test. */
import { ChevronDown, Plus, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLookups, useSaveTrials } from "@/api/hooks";
import { Field, FieldMessage, NativeSelect } from "@/components/field";
import { Section } from "@/components/lab";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { seriesOf } from "@/domain/rules";
import type { ExtraTrials, ProductionTrial, Receipt, StabilityRow, Verdict } from "@/domain/types";
import { formatDate } from "@/lib/format";
import { focusSoon } from "@/lib/focus";
import { useSaveOnLeave } from "@/lib/use-autosave";
import { useNow } from "@/lib/use-now";
import { cn } from "@/lib/utils";
import { useSeriesName } from "./tests-table";

/** What the chemist is filling in. It is saved as they go; a new round or an undo starts again from the saved copy. */
export function useTrialsDraft(r: Receipt) {
  const save = useSaveTrials();
  const stamp = `${r.id}:${r.rounds.length}:${r.extras ? 1 : 0}`;
  const [draft, setDraft] = useState({ stamp, extras: r.extras });
  if (draft.stamp !== stamp) setDraft({ stamp, extras: r.extras });
  const extras = draft.stamp === stamp ? draft.extras : r.extras;
  /** Typed and not sent yet. */
  const unsent = useRef(false);
  // the browser's Back sends no blur: what is still in a field is saved as the page goes
  useSaveOnLeave(() => { if (unsent.current && extras) save.mutate({ id: r.id, extras }); });
  return {
    extras,
    /** `keep`: also send it to the server now (choices). Typing is sent when the field is left. */
    change: (next: ExtraTrials, keep = true) => { setDraft({ stamp, extras: next }); unsent.current = !keep; if (keep) save.mutate({ id: r.id, extras: next }); },
    flush: () => { unsent.current = false; return extras ? save.mutateAsync({ id: r.id, extras }) : Promise.resolve(r); },
  };
}

const small = "text-[0.8125rem] font-medium text-ink-2";

function VerdictChoice({ name, value, onChange, disabled, invalid }: { name: string; value: Verdict; onChange: (v: Verdict) => void; disabled: boolean; invalid: boolean }) {
  const { t } = useTranslation();
  if (disabled) return (
    <div className="flex flex-col gap-1.5">
      <span className={small}>{t("x.verdict")}</span>
      <span className={cn("font-medium", value === "ok" && "text-ok", value === "nok" && "text-bad")}>{value === "ok" ? t("w.conform") : value === "nok" ? t("w.notConform") : "—"}</span>
    </div>
  );
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className={cn(small, "mb-1.5")}>{t("x.verdict")}</legend>
      <Segmented name={name} size="sm" label={t("x.verdict")} value={value} onChange={onChange} options={[{ value: "ok", id: `${name}-ok`, label: t("w.conform") }, { value: "nok", id: `${name}-nok`, label: t("w.notConform") }]} />
      {invalid ? <FieldMessage error={t("x.required")} /> : null}
    </fieldset>
  );
}

const ReadOnly = ({ label, value }: { label: ReactNode; value: string }) => (
  <div className="flex min-w-0 flex-col gap-1.5"><span className={small}>{label}</span><span className="font-medium break-words"><bdi>{value || "—"}</bdi></span></div>
);

/** One cell per day; long runs fall back to one filling bar. */
function DayBar({ done, days }: { done: number; days: number }) {
  if (days > 60) return <span className="block h-2 overflow-hidden rounded-full bg-muted"><i className="block h-full rounded-full bg-trial-mark" style={{ width: `${(100 * done) / days}%` }} /></span>;
  return <span className="flex gap-0.5">{Array.from({ length: days }, (_, i) => <i key={i} className={cn("h-2 flex-1 rounded-xs bg-muted", i < done && "bg-trial-mark")} />)}</span>;
}

interface Props {
  extras: ExtraTrials;
  editable: boolean;
  /** Fields still empty, shown after the chemist tried to finish. */
  missing: string[];
  onChange: (next: ExtraTrials, keep?: boolean) => void;
  onSave: () => void;
}

export function TrialsPanel({ extras: x, editable, missing, onChange, onSave }: Props) {
  const { t } = useTranslation(), now = useNow(60_000), { data: lookups } = useLookups();
  const miss = (k: string) => missing.includes(k);
  const p = x.prod, s = x.stab;
  // a department that is saved stays in the list, also when the lab has since taken it out of it
  const departments = [...new Set([...(lookups?.departments ?? []), ...(p?.dept ? [p.dept] : [])])];
  const setProd = (patch: Partial<ProductionTrial>, keep = true) => { if (p) onChange({ ...x, prod: { ...p, ...patch } }, keep); };
  const setRow = (i: number, patch: Partial<StabilityRow>, keep = true) => { if (s) onChange({ ...x, stab: { ...s, rows: s.rows.map((row, k) => (k === i ? { ...row, ...patch } : row)) } }, keep); };
  const setDays = (days: number) => { if (s) onChange({ ...x, stab: { ...s, days } }); };
  const addRow = (kind: StabilityRow["kind"]) => {
    if (!s) return;
    // under the same condition as the line before it
    const cond = s.rows.findLast((row) => row.kind === kind)?.cond ?? (kind === "thermal" ? "oven" : "uv");
    onChange({ ...x, stab: { ...s, rows: [...s.rows, { kind, cond, prop: "", before: "", after: "", verdict: "" }] } });
    focusSoon(`prop-${s.rows.length}`);
  };
  const removeRow = (i: number) => {
    if (!s) return;
    onChange({ ...x, stab: { ...s, rows: s.rows.filter((_, k) => k !== i) } });
    focusSoon(`prop-${Math.max(0, i - 1)}`);
  };
  const input = "h-9 bg-card max-md:h-11";

  const kindOf = (row: StabilityRow) => <><span className="text-trial">{t("x." + row.kind)}</span> · {t("x.prop")}</>;
  const named = (row: StabilityRow, when: string) => (row.prop.trim() ? <><bdi>{row.prop}</bdi> · {when}</> : when);
  let stability: ReactNode = null;
  if (s) {
    const dayN = Math.min(s.days, Math.max(0, Math.floor((now - s.start) / 864e5))), end = s.start + s.days * 864e5;
    const preset = [7, 15, 30].includes(s.days) ? String(s.days) : "other";
    const duration = editable ? (
      <>
        <Segmented name="dur" size="sm" label={t("x.duration")} value={preset} onChange={(v) => setDays(v === "other" ? ([7, 15, 30].includes(s.days) ? 21 : s.days) : Number(v))}
          options={[...[7, 15, 30].map((n) => ({ value: String(n), id: `dur-${n}`, label: t("x.days", { n }) })), { value: "other", id: "dur-other", label: t("x.other") }]} />
        {preset === "other" ? <Input id="dur-custom" type="number" min={1} max={365} className="h-8 w-20 bg-card" aria-label={t("x.custom")} value={s.days} onChange={(e) => setDays(Math.max(1, Math.min(365, Number(e.target.value) || 1)))} /> : null}
      </>
    ) : <span>{t("x.days", { n: s.days })}</span>;
    stability = (
      <Section title={t("x.stab")} aside={duration}>
        <div role="img" aria-label={t("x.dayOf", { n: dayN, m: s.days })} className="flex flex-col gap-1.5">
          <DayBar done={dayN} days={s.days} />
          <span className="flex justify-between gap-4 text-xs text-muted-foreground"><span>{t("x.started", { d: formatDate(s.start) })} · {t("x.dayOf", { n: dayN, m: s.days })}</span><span>{t("x.ends", { d: formatDate(end) })}</span></span>
        </div>
        <div className="flex flex-col gap-3">
          {s.rows.map((row, i) => (
            <div key={i} className="grid grid-cols-[repeat(4,minmax(0,1fr))_auto] items-start gap-3 rounded-2xl bg-secondary p-3.5 @max-[720px]/detail:grid-cols-2">
              {editable ? (
                <Field id={`prop-${i}`} label={kindOf(row)}>
                  <Input id={`prop-${i}`} dir="auto" list="x-props" autoComplete="off" className={input} placeholder={t("x.propPh")} value={row.prop} aria-invalid={(miss("stab" + i) && !row.prop.trim()) || undefined} onChange={(e) => setRow(i, { prop: e.target.value }, false)} onBlur={onSave} />
                </Field>
              ) : <ReadOnly label={kindOf(row)} value={row.prop} />}
              {editable ? (
                <>
                  <Field id={`cond-${i}`} label={t("x.cond")}>
                    <NativeSelect id={`cond-${i}`} value={row.cond} onChange={(e) => setRow(i, { cond: e.target.value })}>
                      {(row.kind === "thermal" ? ["oven", "fridge", "sun"] : ["sunlight", "uv"]).map((c) => <option key={c} value={c}>{t("x." + c)}</option>)}
                    </NativeSelect>
                  </Field>
                  <Field id={`before-${i}`} label={named(row, t("x.before"))}>
                    <Input id={`before-${i}`} dir="auto" className={input} value={row.before} onChange={(e) => setRow(i, { before: e.target.value }, false)} onBlur={onSave} />
                  </Field>
                  <Field id={`after-${i}`} label={named(row, t("x.after"))}>
                    <Input id={`after-${i}`} dir="auto" className={input} value={row.after} aria-invalid={(miss("stab" + i) && !row.after) || undefined} onChange={(e) => setRow(i, { after: e.target.value }, false)} onBlur={onSave} />
                  </Field>
                </>
              ) : (
                <>
                  <ReadOnly label={t("x.cond")} value={t("x." + row.cond)} />
                  <ReadOnly label={named(row, t("x.before"))} value={row.before} />
                  <ReadOnly label={named(row, t("x.after"))} value={row.after} />
                </>
              )}
              <div className="flex items-start gap-2">
                <VerdictChoice name={`sv${i}`} value={row.verdict} onChange={(verdict) => setRow(i, { verdict })} disabled={!editable} invalid={miss("stab" + i) && !row.verdict} />
                {/* one property at least stays under heat, and one under light */}
                {editable && s.rows.filter((y) => y.kind === row.kind).length > 1 ? <Button type="button" variant="ghost" size="icon-sm" className="ms-auto mt-5 flex-none rounded-full text-muted-foreground" aria-label={`${t("x.removeRow")}: ${t("x." + row.kind)} ${row.prop}`} title={t("x.removeRow")} onClick={() => removeRow(i)}><X aria-hidden /></Button> : null}
              </div>
            </div>
          ))}
        </div>
        {editable ? <div className="flex flex-wrap gap-1">
          <datalist id="x-props">{(lookups?.properties ?? []).map((p) => <option key={p} value={p} />)}</datalist>
          <Button type="button" variant="ghost" size="sm" className="text-primary-text" onClick={() => addRow("thermal")}><Plus aria-hidden />{t("x.addHeat")}</Button>
          <Button type="button" variant="ghost" size="sm" className="text-primary-text" onClick={() => addRow("light")}><Plus aria-hidden />{t("x.addLight")}</Button>
        </div> : null}
      </Section>
    );
  }

  return (
    <>
      {p ? (
        <Section title={t("x.prod")}>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
            {editable ? (
              <>
                <Field id="p-dept" label={t("x.dept")} error={miss("dept") ? t("x.required") : ""}>
                  <NativeSelect id="p-dept" value={p.dept} aria-invalid={miss("dept") || undefined} onChange={(e) => setProd({ dept: e.target.value })}>
                    <option value="">{t("w.choose")}</option>
                    {departments.map((d) => <option key={d} value={d}>{d}</option>)}
                  </NativeSelect>
                </Field>
                <Field id="p-qty" label={t("x.qtySent")} error={miss("qty") ? t("x.required") : ""}>
                  <Input id="p-qty" dir="auto" className={input} placeholder="50 kg" value={p.qty} aria-invalid={miss("qty") || undefined} onChange={(e) => setProd({ qty: e.target.value }, false)} onBlur={onSave} />
                </Field>
                <Field id="p-obs" label={t("x.obs")} className="col-span-2">
                  <Input id="p-obs" dir="auto" className={input} value={p.obs} onChange={(e) => setProd({ obs: e.target.value }, false)} onBlur={onSave} />
                </Field>
              </>
            ) : (
              <>
                <ReadOnly label={t("x.dept")} value={p.dept} />
                <ReadOnly label={t("x.qtySent")} value={p.qty} />
                <div className="col-span-2"><ReadOnly label={t("x.obs")} value={p.obs} /></div>
              </>
            )}
            <VerdictChoice name="pv" value={p.verdict} onChange={(verdict) => setProd({ verdict })} disabled={!editable} invalid={miss("prodVerdict")} />
          </div>
        </Section>
      ) : null}
      {stability}
    </>
  );
}

const noop = () => {};
/** The trials of the samples before this one, folded away. Nothing that was tried is lost when a new sample comes. */
export function EarlierTrials({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), nameOf = useSeriesName(), series = seriesOf(r);
  return r.rounds.map((x, i) => x.extras ? (
    <details key={x.at} className="group border-t border-border pt-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg text-base font-bold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        {t("x.earlier", { name: nameOf(series[i]) })}<ChevronDown aria-hidden className="ms-auto size-4.5 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-6 pt-3"><TrialsPanel extras={x.extras} editable={false} missing={[]} onChange={noop} onSave={noop} /></div>
    </details>
  ) : null);
}
