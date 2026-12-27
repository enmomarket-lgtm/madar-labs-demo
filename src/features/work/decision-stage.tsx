/* The last word of the lab. A result outside the standard: the lab manager sees why and chooses one of four ways forward.
   Everything conforms: the manager or the deputy looks at the tests and approves the certificate. Only then is anything accepted. */
import { BadgeCheck, Ban, RotateCw, ShieldCheck, TestTube, TriangleAlert } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useApprove, useDecide } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Field, messageId } from "@/components/field";
import { Banner, Section } from "@/components/lab";
import { LimitRuler, useRuleText } from "@/components/limit-ruler";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { evaluate, failedTests, failedTrials, trialsPending } from "@/domain/rules";
import type { DecisionKind, Receipt } from "@/domain/types";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/utils";
import { Bar, barNote, Body, ChoiceCard, mainButton } from "./detail-parts";
import { TestsPanel } from "./tests-table";
import { EarlierTrials, TrialsPanel } from "./trials-panel";

type Choice = DecisionKind | "approve";
const ICON: Record<Choice, typeof Ban> = { approve: BadgeCheck, resample: TestTube, retest: RotateCw, concession: ShieldCheck, reject: Ban };
const noop = () => {};

export function DecisionStage({ receipt: r, lead, onDone }: { receipt: Receipt; lead?: ReactNode; onDone: (message: string, id: string) => void }) {
  const { t } = useTranslation(), decide = useDecide(), rule = useRuleText();
  const { user } = useSession(), approve = useApprove();
  const approving = evaluate(r).state === "approval";
  // the deputy approves; sending back or rejecting stays with the lab manager. Where everything conforms there is nothing to concede.
  const kinds: Choice[] = !approving ? ["resample", "retest", "concession", "reject"] : user.id === "mgr" ? ["approve", "resample", "retest", "reject"] : [];
  const [kind, setKind] = useState<Choice | "">(approving ? "approve" : ""), [why, setWhy] = useState(""), [tried, setTried] = useState(false);
  const failed = failedTests(r), trials = failedTrials(r.extras), without = trialsPending(r);
  // one lot, or one sample: not the whole shipment
  const word = (k: Choice) => (k !== "reject" ? k : r.kind === "sample" ? "reject.sample" : r.lotCount > 1 ? "reject.lot" : k);
  const needWhy = kind === "concession" || kind === "reject";
  const errWhy = tried && needWhy && !why.trim() ? t("d.whyErr") : "";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!kind) return document.getElementById("dec-resample")?.focus();
    if (needWhy && !why.trim()) return document.getElementById("why")?.focus();
    if (kind === "approve") return approve.mutate(r.id, { onSuccess: () => announce(t("d.done.approve")) });
    decide.mutate({ id: r.id, kind, why: needWhy ? why.trim() : "" }, {
      onSuccess: () => {
        // sent back to the chemists: it leaves this list. A final decision stays open, with its countdown.
        if (kind === "resample" || kind === "retest") onDone(t("d.done." + kind), r.id);
        else announce(t("d.done." + word(kind)));
      },
    });
  };
  return (
    <form className="contents" noValidate onSubmit={submit}>
      <Body>
        {lead}
        {approving ? <Banner icon={BadgeCheck} tone="ok" title={t("ap.title")}>{t("ap.text")} <Assume id="signoff" /></Banner> : <Section title={t("d.reason")}>
          <ul className="flex flex-col gap-2.5">
            {failed.map((x) => { const c = r.results[x.id]; return (
              <li key={x.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 rounded-2xl bg-bad-soft px-4 py-3">
                <b className="font-semibold"><bdi>{x.name}</bdi></b>
                <span className="row-span-3 self-center"><LimitRuler test={x} lab={c.lab} sup={c.sup} /></span>
                <span className="text-xl font-bold text-bad"><bdi>{x.type === "text" ? t("w.notConform") : c.lab}</bdi>{x.unit ? <small className="text-sm font-medium"> <bdi>{x.unit}</bdi></small> : null}</span>
                <span className="text-[0.8125rem] text-ink-2">{t("d.limitIs", { rule: rule(x) })} · {t("d.supSaid", { v: x.type === "text" ? (c.sup === "ok" ? t("w.conform") : "—") : c.sup || "—" })}</span>
              </li>
            ); })}
            {trials.prod ? <li className="flex flex-col gap-0.5 rounded-2xl bg-bad-soft px-4 py-3"><b className="font-semibold">{t("x.prod")}: <span className="text-bad">{t("w.notConform")}</span></b><span className="text-[0.8125rem] text-ink-2">{[r.extras?.prod?.dept, r.extras?.prod?.qty, r.extras?.prod?.obs].filter(Boolean).map((v, i) => <span key={i}>{i ? " · " : ""}<bdi>{v}</bdi></span>)}</span></li> : null}
            {trials.rows.map((row, i) => <li key={i} className="flex flex-col gap-0.5 rounded-2xl bg-bad-soft px-4 py-3"><b className="font-semibold">{t("x.stab")} · {t("x." + row.kind)} · <bdi>{row.prop}</bdi>: <span className="text-bad">{t("w.notConform")}</span></b><span className="text-[0.8125rem] text-ink-2">{t("x." + row.cond)} · {t("x.before")}: <bdi>{row.before || "—"}</bdi> · {t("x.after")}: <bdi>{row.after}</bdi></span></li>)}
          </ul>
        </Section>}
        {/* the approval is for what was measured, so the results are open above the button */}
        {approving ? <><TestsPanel receipt={r} />{r.extras ? <TrialsPanel extras={r.extras} editable={false} missing={[]} onChange={noop} onSave={noop} /> : null}</> : null}
        {kinds.length ? <fieldset className="flex flex-col gap-3">
          <legend className="mb-2.5 text-base font-bold">{t("d.choose")}</legend>
          <div className="grid grid-cols-2 gap-3 @max-[620px]/detail:grid-cols-1">
            {kinds.map((k) => { const Icon = ICON[k]; return <ChoiceCard key={k} name="decision" id={`dec-${k}`} value={k} checked={kind === k} onChange={(v) => setKind(v as Choice)} visual={<Icon aria-hidden />} title={t("d." + word(k))} text={t(`d.${word(k)}.s`)} />; })}
          </div>
          {tried && !kind ? <p role="alert" id="pick-err" className="flex items-center gap-1 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5" />{t("d.pickErr")}</p> : null}
          {kind === "concession" && without.length ? <Banner icon={TriangleAlert} tone="warn" title={t("d.without", { trials: without.map((k) => t("x." + k)).join(", ") })}>{t("d.withoutText")} <Assume id="trials" /></Banner> : null}
          {needWhy ? (
            <Field id="why" label={t("d.why")} error={errWhy} hint={t("d.whyHint")} marks={<Assume id="concession" />}>
              <Textarea id="why" dir="auto" rows={2} className="bg-card" value={why} onChange={(e) => setWhy(e.target.value)} aria-invalid={!!errWhy || undefined} aria-describedby={messageId("why", true)} />
            </Field>
          ) : null}
        </fieldset> : null}
        {approving ? null : <>{r.extras ? <TrialsPanel extras={r.extras} editable={false} missing={[]} onChange={noop} onSave={noop} /> : null}<TestsPanel receipt={r} folded /></>}
        <EarlierTrials receipt={r} />
      </Body>
      <Bar>
        <span className={barNote}>{!kind ? t("d.pickErr") : kind === "resample" || kind === "retest" ? t("d.back") : t(r.kind === "sample" ? (kind === "reject" ? "d.thenLab" : "d.thenSample") : "d.then")}</span>
        <Button type="submit" disabled={decide.isPending || approve.isPending} className={cn(mainButton, "ms-auto", kind === "reject" && "bg-bad-solid text-white hover:bg-bad-solid/90")}>{kind ? t("d." + word(kind)) : t("d.confirm")}</Button>
      </Bar>
    </form>
  );
}
