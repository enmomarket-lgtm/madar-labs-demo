/*
 * A result is outside the standard: the lab manager sees why and chooses one of four ways forward.
 * Or a result outside it was corrected to a pass: the person who typed it does not clear it alone, the manager
 * confirms the correction or has the sample tested again.
 */
import { Ban, CheckCheck, RotateCw, ShieldCheck, TestTube, TriangleAlert } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useConfirmCorrection, useDecide } from "@/api/hooks";
import { Assume } from "@/components/assume";
import { DeviationList } from "@/components/deviations";
import { Field, messageId } from "@/components/field";
import { Section } from "@/components/lab";
import { LimitRuler, useRuleText } from "@/components/limit-ruler";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { correctedFailures, deviations, failedTests, failedTrials } from "@/domain/rules";
import type { DecisionKind, Receipt } from "@/domain/types";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/utils";
import { Bar, barNote, Body, ChoiceCard, mainButton } from "./detail-parts";
import { TestsPanel } from "./tests-table";

type Choice = DecisionKind | "confirmFix";
const KINDS: { kind: Choice; icon: typeof Ban }[] = [{ kind: "resample", icon: TestTube }, { kind: "retest", icon: RotateCw }, { kind: "concession", icon: ShieldCheck }, { kind: "reject", icon: Ban }];
// nothing fails now: there is nothing to accept by concession or to reject
const FIX_KINDS: { kind: Choice; icon: typeof Ban }[] = [{ kind: "confirmFix", icon: CheckCheck }, { kind: "retest", icon: RotateCw }, { kind: "resample", icon: TestTube }];

export function DecisionStage({ receipt: r, lead, onDone }: { receipt: Receipt; lead?: ReactNode; onDone: (message: string, id: string) => void }) {
  const { t } = useTranslation(), decide = useDecide(), confirmFix = useConfirmCorrection(), rule = useRuleText();
  const [kind, setKind] = useState<Choice | "">(""), [why, setWhy] = useState(""), [tried, setTried] = useState(false);
  const failed = failedTests(r), needWhy = kind === "concession" || kind === "reject", off = deviations(r);
  const fixed = correctedFailures(r), onlyFixed = !failed.length && !failedTrials(r.extras).length && fixed.length > 0;
  const kinds = onlyFixed ? FIX_KINDS : KINDS, pending = decide.isPending || confirmFix.isPending;
  const errWhy = tried && needWhy && !why.trim() ? t("d.whyErr") : "";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!kind) return document.getElementById(`dec-${kinds[0].kind}`)?.focus();
    if (needWhy && !why.trim()) return document.getElementById("why")?.focus();
    if (kind === "confirmFix") return confirmFix.mutate(r.id, { onSuccess: () => announce(t("d.done.confirmFix")) });
    decide.mutate({ id: r.id, kind, why: why.trim() }, {
      onSuccess: () => {
        // sent back to the chemists: it leaves this list. A final decision stays open, with its countdown.
        if (kind === "resample" || kind === "retest") onDone(t("d.done." + kind), r.id);
        else announce(t("d.done." + kind));
      },
    });
  };
  return (
    <form className="contents" noValidate onSubmit={submit}>
      <Body>
        {lead}
        <Section title={t("d.reason")}>
          <ul className="flex flex-col gap-2.5">
            {failed.map((x) => { const c = r.results[x.id]; return (
              <li key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 rounded-2xl bg-bad-soft px-4 py-3">
                <b className="font-semibold"><bdi>{x.name}</bdi></b>
                <span className="row-span-3 self-center"><LimitRuler test={x} lab={c.lab} sup={c.sup} /></span>
                <span className="text-xl font-bold text-bad"><bdi>{x.type === "text" ? t("w.notConform") : c.lab}</bdi>{x.unit ? <small className="text-sm font-medium"> <bdi>{x.unit}</bdi></small> : null}</span>
                <span className="text-[0.8125rem] text-ink-2">{t("d.limitIs", { rule: rule(x) })} · {t("d.supSaid", { v: x.type === "text" ? (c.sup === "ok" ? t("w.conform") : "—") : c.sup || "—" })}</span>
              </li>
            ); })}
            {/* what was typed first and what stands now, and who changed it: the manager judges the correction itself */}
            {fixed.map((x) => { const c = r.results[x.id], last = c.corrected[c.corrected.length - 1]; return (
              <li key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 rounded-2xl bg-warn-soft px-4 py-3">
                <b className="font-semibold"><bdi>{x.name}</bdi> · <span className="font-medium">{t("d.fixed")}</span></b>
                <span className="row-span-2 self-center"><LimitRuler test={x} lab={c.lab} sup={c.sup} /></span>
                <span className="text-[0.8125rem] text-ink-2">{t("d.fixedLine", { from: last?.from ?? "—", to: c.lab, by: last?.by ?? "—" })} · {t("d.limitIs", { rule: rule(x) })}</span>
              </li>
            ); })}
            {!failed.length && !onlyFixed ? <li className="rounded-2xl bg-bad-soft px-4 py-3 font-semibold">{t("d.trialFail")}</li> : null}
          </ul>
        </Section>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2.5 text-base font-bold">{t("d.choose")}</legend>
          <div className="grid grid-cols-2 gap-3 @max-[620px]/detail:grid-cols-1">
            {kinds.map(({ kind: k, icon: Icon }) => <ChoiceCard key={k} name="decision" id={`dec-${k}`} value={k} checked={kind === k} onChange={(v) => setKind(v as Choice)} visual={<Icon aria-hidden />} title={t("d." + k)} text={t(`d.${k}.s`)} />)}
          </div>
          {tried && !kind ? <p role="alert" id="pick-err" className="flex items-center gap-1 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5" />{t("d.pickErr")}</p> : null}
          {/* the size of what is accepted or refused, right where the reason for it is written */}
          {needWhy && off.length ? (
            <div id="dev-box" className="rounded-2xl border border-line bg-card px-4 py-3 text-sm">
              <p className="font-semibold">{t("d.dev." + kind)}</p>
              <DeviationList items={off} className="mt-1" />
              <p className="mt-1.5 text-[0.8125rem] text-ink-2">{t("d.dev.kept")}</p>
            </div>
          ) : null}
          {needWhy ? (
            <Field id="why" label={t("d.why")} error={errWhy} hint={t("d.whyHint")} marks={<Assume id="concession" />}>
              <Textarea id="why" dir="auto" rows={2} className="bg-card" value={why} onChange={(e) => setWhy(e.target.value)} aria-invalid={!!errWhy || undefined} aria-describedby={messageId("why", true)} />
            </Field>
          ) : null}
        </fieldset>
        <TestsPanel receipt={r} folded />
      </Body>
      <Bar>
        <span className={barNote}>{!kind ? t(onlyFixed ? "d.fixedNote" : "d.pickErr") : kind === "resample" || kind === "retest" ? t("d.back") : kind === "confirmFix" ? t("d.confirmFix.s") : t("d.then")}</span>
        <Button type="submit" disabled={pending} className={cn(mainButton, "ms-auto", kind === "reject" && "bg-bad-solid text-white hover:bg-bad-solid/90")}>{kind ? t("d." + kind) : t("d.confirm")}</Button>
      </Bar>
    </form>
  );
}
