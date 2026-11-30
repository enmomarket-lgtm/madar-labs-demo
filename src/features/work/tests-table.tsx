/* The tests of one receipt: standard, supplier value, lab result, position to the limit, verdict. */
import { Check, ChevronDown, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSetResult } from "@/api/hooks";
import type { SetResultOutcome } from "@/api/lab-api";
import { Assume } from "@/components/assume";
import { FieldMessage, NativeSelect } from "@/components/field";
import { Count, Section } from "@/components/lab";
import { LimitRuler, useRuleText } from "@/components/limit-ruler";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { judge, looksLikeSlip, parseValue } from "@/domain/rules";
import type { Receipt, TestSpec } from "@/domain/types";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/utils";

/** Moves to the next result field, the way a chemist works down the sheet. */
function focusNextResult(from: HTMLElement) {
  const all = Array.from(from.closest("table")?.querySelectorAll<HTMLElement>("[data-lab]") ?? []);
  const next = all[all.indexOf(from) + 1];
  if (next) { next.focus(); if (next instanceof HTMLInputElement) next.select(); }
}

function useShown(test: TestSpec) {
  const { t } = useTranslation();
  return (value: string) => (test.type === "text" ? (value === "ok" ? t("w.conform") : value === "nok" ? t("w.notConform") : "—") : value || "—");
}

function LabCell({ receipt: r, test, onSaved }: { receipt: Receipt; test: TestSpec; onSaved: () => void }) {
  const { t } = useTranslation(), set = useSetResult();
  const cell = r.results[test.id];
  // what the chemist is typing; null = show the saved value
  const [draft, setDraft] = useState<string | null>(null), [bad, setBad] = useState(false);
  const sending = useRef<string | null>(null);
  const verdict = judge(test, cell.lab), msg = `msg-${test.id}`;

  const say = (out: SetResultOutcome, value: string) => {
    const moved = out.after !== out.before;
    if (moved && out.after === "accepted") announce(t("say.accepted"));
    else if (out.becameFail) announce(t("say.fail", { test: test.name }));
    else if (moved && out.after === "decision") announce(t("say.decision"));
    else if (moved && out.after === "trials") announce(t("say.trials"));
    else if (judge(test, value) === true) announce(t("say.pass", { test: test.name }));
  };
  const commit = (raw: string) => {
    const value = raw.trim();
    // text that is not a number stays on screen with a message; the saved value is not touched
    const invalid = value !== "" && test.type !== "text" && !parseValue(value);
    setBad(invalid);
    if (invalid) return;
    if (value === cell.lab) { setDraft(null); return; }
    if (sending.current === value) return; // Enter and then leaving the field: one save, not two
    sending.current = value;
    set.mutate({ id: r.id, testId: test.id, field: "lab", value }, {
      onSuccess: (out) => { setDraft(null); onSaved(); say(out, value); },
      onSettled: () => { sending.current = null; }, // on failure the typed text stays in the field
    });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    commit(e.currentTarget.value);
    focusNextResult(e.currentTarget);
  };

  const note = bad ? { error: t("w.badNumber") }
    : cell.lab !== "" && verdict === null && test.type !== "text" ? { warning: t("w.cantJudge") }
      : looksLikeSlip(test, cell.lab) ? { warning: t("w.slip") }
        : cell.corrected.length ? { hint: t("w.was", { v: cell.corrected[cell.corrected.length - 1].from }) } : null;
  return (
    <div className="flex flex-col gap-1">
      {test.type === "text" ? (
        <NativeSelect data-lab id={`lab-${test.id}`} className="w-40" aria-label={t("w.labFor", { test: test.name })} value={cell.lab} onChange={(e) => commit(e.target.value)}>
          <option value="">{t("w.choose")}</option><option value="ok">{t("w.conform")}</option><option value="nok">{t("w.notConform")}</option>
        </NativeSelect>
      ) : (
        <Input data-lab id={`lab-${test.id}`} dir="ltr" inputMode="decimal" autoComplete="off" className="h-9 w-28 bg-card font-semibold"
          aria-label={t("w.labFor", { test: test.name })} aria-invalid={bad || undefined} aria-describedby={note ? msg : undefined}
          value={draft ?? cell.lab} onChange={(e) => setDraft(e.target.value)} onBlur={(e) => { if (draft !== null) commit(e.target.value); }} onKeyDown={onKeyDown} />
      )}
      {note ? <FieldMessage id={msg} {...note} /> : null}
    </div>
  );
}

function SupplierCell({ receipt: r, test }: { receipt: Receipt; test: TestSpec }) {
  const { t } = useTranslation(), set = useSetResult();
  const cell = r.results[test.id];
  const save = (value: string) => { if (value.trim() !== cell.sup) set.mutate({ id: r.id, testId: test.id, field: "sup", value: value.trim() }); };
  return test.type === "text" ? (
    <NativeSelect className="w-36" aria-label={t("w.supFor", { test: test.name })} value={cell.sup} onChange={(e) => save(e.target.value)}>
      <option value="">—</option><option value="ok">{t("w.conform")}</option><option value="nok">{t("w.notConform")}</option>
    </NativeSelect>
  ) : (
    <Input key={cell.sup} dir="ltr" inputMode="decimal" autoComplete="off" className="h-9 w-24 bg-card" aria-label={t("w.supFor", { test: test.name })} defaultValue={cell.sup} onBlur={(e) => save(e.target.value)} />
  );
}

function TestRow({ receipt: r, test, editable, supEdit, onSaved }: { receipt: Receipt; test: TestSpec; editable: boolean; supEdit: boolean; onSaved: () => void }) {
  const { t } = useTranslation(), rule = useRuleText(), shown = useShown(test);
  const cell = r.results[test.id], v = judge(test, cell.lab);
  return (
    <tr className={cn("border-b border-line last:border-0", v === false && "bg-bad-soft/60")}>
      <th scope="row" className="py-2.5 ps-2.5 pe-3 text-start font-medium"><span dir="auto"><bdi>{test.name}</bdi></span></th>
      <td className="py-2.5 pe-3 whitespace-nowrap text-ink-2"><bdi>{rule(test)}</bdi></td>
      <td className="py-2.5 pe-3 whitespace-nowrap text-ink-2">{editable && supEdit ? <SupplierCell receipt={r} test={test} /> : <bdi>{shown(cell.sup)}</bdi>}</td>
      <td className="py-2.5 pe-3">{editable ? <LabCell receipt={r} test={test} onSaved={onSaved} /> : <bdi className="font-semibold">{shown(cell.lab)}</bdi>}</td>
      <td className="py-2.5 pe-3"><LimitRuler test={test} lab={cell.lab} sup={cell.sup} /></td>
      <td className="py-2.5 pe-2.5 whitespace-nowrap">
        {v === true ? <span className="inline-flex items-center gap-1 font-medium text-ok"><Check aria-hidden className="size-4" strokeWidth={2.6} />{t("v.pass")}</span>
          : v === false ? <span className="inline-flex items-center gap-1 font-semibold text-bad"><X aria-hidden className="size-4" strokeWidth={2.6} />{t("v.fail")}</span>
            : <span className="text-muted-foreground">{editable ? t("v.wait") : t("v.none")}</span>}
      </td>
    </tr>
  );
}

function TestsTable({ receipt: r, editable, supEdit, onSaved }: { receipt: Receipt; editable: boolean; supEdit: boolean; onSaved: () => void }) {
  const { t } = useTranslation();
  const th = "border-b border-border py-1.5 pe-3 text-start text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground";
  return (
    <div className="overflow-x-auto">
      <table aria-label={t("w.tests")} className="w-full border-collapse">
        <thead><tr>
          <th scope="col" className={cn(th, "ps-2.5")}>{t("w.th.test")}</th><th scope="col" className={th}>{t("w.th.limit")}</th><th scope="col" className={th}>{t("w.th.sup")}</th>
          <th scope="col" className={th}><span className="inline-flex items-center gap-1.5">{t("w.th.lab")}<Assume id="rounding" /></span></th><th scope="col" className={th}>{t("w.th.pos")}</th><th scope="col" className={th}>{t("w.th.v")}</th>
        </tr></thead>
        <tbody>{r.tests.map((x) => <TestRow key={x.id} receipt={r} test={x} editable={editable} supEdit={supEdit} onSaved={onSaved} />)}</tbody>
      </table>
    </div>
  );
}

const noop = () => {};

/** `folded`: results tucked away under one line, for screens where something else comes first. */
export function TestsPanel({ receipt: r, editable = false, folded = false, onSaved = noop }: { receipt: Receipt; editable?: boolean; folded?: boolean; onSaved?: () => void }) {
  const { t } = useTranslation();
  const [supEdit, setSupEdit] = useState(false);
  if (folded) return (
    <details className="group border-t border-border pt-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg text-base font-bold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        {t("d.allResults")} <Count>{r.tests.length}</Count><ChevronDown aria-hidden className="ms-auto size-4.5 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="pt-3"><TestsTable receipt={r} editable={false} supEdit={false} onSaved={onSaved} /></div>
    </details>
  );
  const mark = "inline-block size-2.5";
  return (
    <Section title={<>{t("w.tests")} <Count>{r.tests.length}</Count></>} aside={<>
      <span aria-hidden className="flex items-center gap-3 text-xs">
        <span className="flex items-center gap-1.5"><i className={cn(mark, "h-1.5 w-4 rounded-xs bg-ok-soft ring-1 ring-ok-mark ring-inset")} />{t("w.legend.zone")}</span>
        <span className="flex items-center gap-1.5"><i className={cn(mark, "rounded-full bg-ok-mark")} />{t("w.legend.lab")}</span>
        <span className="flex items-center gap-1.5"><i className={cn(mark, "rounded-full border-2 border-muted-foreground")} />{t("w.legend.sup")}</span>
      </span>
      {editable ? <Button type="button" variant="ghost" size="sm" id="sup-edit" aria-pressed={supEdit} className="text-primary-text" onClick={() => setSupEdit(!supEdit)}>{supEdit ? t("w.supDone") : t("w.supEdit")}</Button> : null}
      {editable ? <Assume id="supvalues" /> : null}<Assume id="correct" />
    </>}>
      <TestsTable receipt={r} editable={editable} supEdit={supEdit} onSaved={onSaved} />
    </Section>
  );
}
