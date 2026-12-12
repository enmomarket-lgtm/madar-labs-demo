/* The tests of one receipt: standard, supplier value, lab result, position to the limit, verdict.
   A table where there is room; in a narrow pane, and so on a phone, a checklist. */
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

/**
 * In a narrow pane each test is one line of a checklist: a mark, the name over its limit and the supplier's value,
 * and the result at the end of the line. From 480 px the position to the limit sits between them.
 */
const list = {
  row: "slim:relative slim:grid slim:grid-cols-[1.25rem_minmax(0,1fr)_auto] slim:items-start slim:gap-x-3 slim:gap-y-0.5 slim:px-3 slim:py-3 slim:@[480px]/detail:grid-cols-[1.25rem_minmax(0,1fr)_auto_auto] slim:@[480px]/detail:gap-x-4",
  mark: "slim:col-start-1 slim:row-start-1 slim:p-0 slim:pt-0.5",
  name: "slim:col-start-2 slim:row-start-1 slim:p-0 slim:text-[0.9375rem] slim:font-semibold",
  limit: "slim:col-start-2 slim:row-start-2 slim:p-0 slim:text-[0.8125rem] slim:whitespace-normal slim:text-muted-foreground",
  sup: "slim:col-start-2 slim:row-start-3 slim:flex slim:flex-wrap slim:items-center slim:gap-x-1.5 slim:p-0 slim:text-[0.8125rem] slim:text-muted-foreground slim:before:content-[attr(data-label)]",
  pos: "slim:hidden slim:p-0 slim:@[480px]/detail:col-start-3 slim:@[480px]/detail:row-span-3 slim:@[480px]/detail:row-start-1 slim:@[480px]/detail:block slim:@[480px]/detail:self-center",
  lab: "slim:col-start-3 slim:row-span-3 slim:row-start-1 slim:self-center slim:justify-self-end slim:@[480px]/detail:col-start-4",
  note: "slim:col-start-2 slim:col-end-[-1] slim:row-start-4 slim:mt-1",
  next: "slim:bg-primary-soft/60 slim:before:absolute slim:before:inset-y-2.5 slim:before:start-0 slim:before:w-1 slim:before:rounded-full slim:before:bg-primary",
};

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
    <div className="flex flex-col gap-1 slim:contents">
      {test.type === "text" ? (
        <NativeSelect data-lab id={`lab-${test.id}`} className={cn("w-40 slim:h-11 slim:w-32", list.lab)} aria-label={t("w.labFor", { test: test.name })} value={cell.lab} onChange={(e) => commit(e.target.value)}>
          <option value="">{t("w.choose")}</option><option value="ok">{t("w.conform")}</option><option value="nok">{t("w.notConform")}</option>
        </NativeSelect>
      ) : (
        <Input data-lab id={`lab-${test.id}`} dir="ltr" inputMode="decimal" autoComplete="off" className={cn("h-9 w-28 bg-card font-semibold slim:h-11 slim:w-24 slim:text-center", list.lab)}
          aria-label={t("w.labFor", { test: test.name })} aria-invalid={bad || undefined} aria-describedby={note ? msg : undefined}
          value={draft ?? cell.lab} onChange={(e) => setDraft(e.target.value)} onBlur={(e) => { if (draft !== null) commit(e.target.value); }} onKeyDown={onKeyDown} />
      )}
      {note ? <FieldMessage id={msg} {...note} className={list.note} /> : null}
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

function TestRow({ receipt: r, test, editable, supEdit, next, onSaved }: { receipt: Receipt; test: TestSpec; editable: boolean; supEdit: boolean; /** the next result to enter */ next: boolean; onSaved: () => void }) {
  const { t } = useTranslation(), rule = useRuleText(), shown = useShown(test);
  const cell = r.results[test.id], v = judge(test, cell.lab);
  // in the checklist the verdict is a round mark; its word stays for screen readers
  const dot = "slim:grid slim:size-5 slim:place-items-center slim:rounded-full slim:text-white", word = "slim:sr-only";
  return (
    <tr data-next={next || undefined} className={cn("border-b border-line last:border-0", list.row, v === false && "bg-bad-soft/60", next && list.next)}>
      <th scope="row" className={cn("py-2.5 ps-2.5 pe-3 text-start font-medium", list.name)}><span dir="auto"><bdi>{test.name}</bdi></span></th>
      <td className={cn("py-2.5 pe-3 whitespace-nowrap text-ink-2", list.limit)}><bdi>{rule(test)}</bdi></td>
      <td data-label={t("w.th.sup")} className={cn("py-2.5 pe-3 whitespace-nowrap text-ink-2", list.sup, !cell.sup && !(editable && supEdit) && "slim:hidden")}>{editable && supEdit ? <SupplierCell receipt={r} test={test} /> : <bdi>{shown(cell.sup)}</bdi>}</td>
      <td className="py-2.5 pe-3 slim:contents">{editable ? <LabCell receipt={r} test={test} onSaved={onSaved} /> : <bdi className={cn("font-semibold", list.lab)}>{shown(cell.lab)}</bdi>}</td>
      <td className={cn("py-2.5 pe-3", list.pos)}><LimitRuler test={test} lab={cell.lab} sup={cell.sup} /></td>
      <td className={cn("py-2.5 pe-2.5 whitespace-nowrap", list.mark)}>
        {v === true ? <span className="inline-flex items-center gap-1 font-medium text-ok"><span className={cn(dot, "slim:bg-ok-mark")}><Check aria-hidden className="size-4 slim:size-3" strokeWidth={2.6} /></span><span className={word}>{t("v.pass")}</span></span>
          : v === false ? <span className="inline-flex items-center gap-1 font-semibold text-bad"><span className={cn(dot, "slim:bg-bad-mark")}><X aria-hidden className="size-4 slim:size-3" strokeWidth={2.6} /></span><span className={word}>{t("v.fail")}</span></span>
            : <span className="text-muted-foreground"><i aria-hidden className="hidden size-5 rounded-full border-2 border-control slim:block" /><span className={word}>{editable ? t("v.wait") : t("v.none")}</span></span>}
      </td>
    </tr>
  );
}

function TestsTable({ receipt: r, editable, supEdit, onSaved }: { receipt: Receipt; editable: boolean; supEdit: boolean; onSaved: () => void }) {
  const { t } = useTranslation();
  const next = editable ? r.tests.find((x) => !r.results[x.id]?.lab)?.id : undefined;
  const th = "border-b border-border py-1.5 pe-3 text-start text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground";
  return (
    <div className="overflow-x-auto">
      <table aria-label={t("w.tests")} className="w-full border-collapse slim:block">
        <thead className="slim:hidden"><tr>
          <th scope="col" className={cn(th, "ps-2.5")}>{t("w.th.test")}</th><th scope="col" className={th}>{t("w.th.limit")}</th><th scope="col" className={th}>{t("w.th.sup")}</th>
          <th scope="col" className={th}><span className="inline-flex items-center gap-1.5">{t("w.th.lab")}<Assume id="rounding" /></span></th><th scope="col" className={th}>{t("w.th.pos")}</th><th scope="col" className={th}>{t("w.th.v")}</th>
        </tr></thead>
        <tbody className="slim:block">{r.tests.map((x) => <TestRow key={x.id} receipt={r} test={x} editable={editable} supEdit={supEdit} next={x.id === next} onSaved={onSaved} />)}</tbody>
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
      {/* the legend explains the position to the limit, which a phone has no room for */}
      <span aria-hidden className="flex items-center gap-3 text-xs @max-[480px]/detail:hidden">
        <span className="flex items-center gap-1.5"><i className={cn(mark, "h-1.5 w-4 rounded-xs bg-ok-soft ring-1 ring-ok-mark ring-inset")} />{t("w.legend.zone")}</span>
        <span className="flex items-center gap-1.5"><i className={cn(mark, "rounded-full bg-ok-mark")} />{t("w.legend.lab")}</span>
        <span className="flex items-center gap-1.5"><i className={cn(mark, "rounded-full border-2 border-muted-foreground")} />{t("w.legend.sup")}</span>
      </span>
      {editable ? <Button type="button" variant="ghost" size="sm" id="sup-edit" aria-pressed={supEdit} className="text-primary-text" onClick={() => setSupEdit(!supEdit)}>{supEdit ? t("w.supDone") : t("w.supEdit")}</Button> : null}
      {editable ? <Assume id="supvalues" /> : null}<Assume id="correct" />
      {/* as cards the table has no headings, so the mark of the result column moves up here */}
      <span className="hidden slim:inline-flex"><Assume id="rounding" /></span>
    </>}>
      <TestsTable receipt={r} editable={editable} supEdit={supEdit} onSaved={onSaved} />
    </Section>
  );
}
