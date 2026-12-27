/* The three stages before the bench: quality check, distribution, sample receipt. */
import { ArrowRight, Plus, RotateCw, TriangleAlert, Users, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAssignSample, useCheckQuality, useDeliveries, useReceipts, useTakeNewSample, useTakeSample } from "@/api/hooks";
import type { LotInput } from "@/api/lab-api";
import { CHEMISTS } from "@/api/seed";
import { Assume } from "@/components/assume";
import { Field, messageId } from "@/components/field";
import { Banner, Count, PersonAvatar, ReceiptStatus, Section } from "@/components/lab";
import { useRuleText } from "@/components/limit-ruler";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { isUncoded, evaluate, parseDate } from "@/domain/rules";
import type { Receipt, ReceiptState } from "@/domain/types";
import { announce } from "@/lib/announce";
import { initialsOf, normalize } from "@/lib/format";
import { Bar, barNote, Body, ChoiceCard, mainButton, ShipmentPanel, WaitBanner } from "./detail-parts";

const Next = () => <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />;
const focus = (id: string) => document.getElementById(id)?.focus();
const ErrorLine = ({ children }: { children: ReactNode }) => <p role="alert" className="flex items-center gap-1 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5" />{children}</p>;

interface StageProps {
  receipt: Receipt;
  /** Shown above everything, e.g. remarks from the quality check. */
  lead?: ReactNode;
  /** The step is done: the next item opens and the step can be undone. `gone`: every record this step took off the list, if more than this one. */
  onDone: (message: string, id: string, gone?: string[]) => void;
}

type Answer = "" | "yes" | "no";
const POINTS = ["quantity", "packaging", "prodDates", "expDates"] as const;
type Point = (typeof POINTS)[number];
interface LotRow extends LotInput { key: number }

/** Stage 2: the quality officer checks the shipment point by point, writes its lots and takes the samples. */
export function CheckStage({ receipt: r, lead, onDone }: StageProps) {
  const { t } = useTranslation(), check = useCheckQuality(), { data: receipts = [] } = useDeliveries();
  const [answers, setAnswers] = useState<Record<Point, Answer>>({ quantity: "", packaging: "", prodDates: "", expDates: "" });
  const [lots, setLots] = useState<LotRow[]>([{ key: 0, lot: "", prodDate: r.prodDate, expDate: r.expDate }]);
  // the number follows the lots until the officer writes another one
  const [samples, setSamples] = useState<string | null>(null), [notes, setNotes] = useState(""), [tried, setTried] = useState(false);
  const bad = POINTS.some((k) => answers[k] === "no"), shownSamples = samples ?? String(Math.max(2, lots.length));
  const errNotes = tried && bad && !notes.trim() ? t("k.errNotes") : "";
  const errSamples = !(Number(shownSamples) >= lots.length) ? t("k.errSamples") : "";
  const patch = (key: number, change: Partial<LotInput>) => setLots((list) => list.map((x) => (x.key === key ? { ...x, ...change } : x)));
  const addLot = () => {
    const key = Math.max(...lots.map((x) => x.key)) + 1;
    setLots([...lots, { key, lot: "", prodDate: "", expDate: "" }]);
    window.setTimeout(() => focus(`lot-${key}`), 60);
  };
  const removeLot = (key: number) => { setLots(lots.filter((x) => x.key !== key)); window.setTimeout(() => focus("lot-add"), 60); };

  const issues = lots.map((x) => {
    const lot = normalize(x.lot.trim()), prod = parseDate(x.prodDate), exp = parseDate(x.expDate);
    const dup = lot ? receipts.find((y) => y.delivery !== r.delivery && y.supplierId === r.supplierId && (r.materialId ? y.materialId === r.materialId : normalize(y.name) === normalize(r.name)) && normalize(y.lot) === lot) : undefined;
    return {
      lot: !lot ? t("n.errLot") : lots.some((y) => y.key !== x.key && normalize(y.lot.trim()) === lot) ? t("k.errSameLot") : "",
      lotWarning: dup ? t("n.warnDup", { id: dup.id }) : "",
      prod: x.prodDate.trim() && !prod ? t("n.errDate") : "",
      exp: x.expDate.trim() && !exp ? t("n.errDate") : prod && exp && exp.sort < prod.sort ? t("n.errDates") : "",
      expWarning: exp && exp.sort < new Date().toISOString().slice(0, 10) ? t("n.warnExpired") : "",
    };
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    const open = POINTS.find((k) => !answers[k]);
    if (open) return focus(`chk-${open}-yes`);
    if (bad && !notes.trim()) return focus("qc-notes");
    const at = issues.findIndex((x) => x.lot || x.prod || x.exp);
    if (at >= 0) return focus(`${issues[at].lot ? "lot" : issues[at].prod ? "prod" : "exp"}-${lots[at].key}`);
    if (errSamples) return focus("qc-samples");
    const input = { quantity: answers.quantity === "yes", packaging: answers.packaging === "yes", prodDates: answers.prodDates === "yes", expDates: answers.expDates === "yes", notes, samples: Number(shownSamples), lots: lots.map(({ lot, prodDate, expDate }) => ({ lot, prodDate, expDate })) };
    check.mutate({ id: r.id, input }, { onSuccess: (out) => onDone(t((lots.length > 1 ? "k.sentLots" : "k.sent") + (isUncoded(r) ? ".code" : ""), { id: r.id, n: lots.length }), out.id, [r.id]) });
  };
  return (
    <form className="contents" id="qc-form" noValidate onSubmit={submit}>
      <Body>
        {lead}
        <Section title={t("k.title")} marks={<Assume id="qcpass" />}>
          <div className="flex flex-col divide-y divide-line">
            {POINTS.map((k) => { const ask = t("k." + k, { qty: `${r.qty} ${r.unit}` }); return (
              <div key={k} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 first:pt-0">
                <span aria-hidden className="min-w-0 flex-1 basis-56 font-medium">{ask}</span>
                <span className="flex flex-col items-end gap-1">
                  <Segmented name={`chk-${k}`} label={ask} value={answers[k]} onChange={(v) => setAnswers((x) => ({ ...x, [k]: v }))} options={[{ value: "yes", id: `chk-${k}-yes`, label: t("k.yes") }, { value: "no", id: `chk-${k}-no`, label: t("k.no") }]} />
                  {tried && !answers[k] ? <ErrorLine>{t("k.errResult")}</ErrorLine> : null}
                </span>
              </div>
            ); })}
          </div>
          <Field id="qc-notes" label={t("k.notes")} optional={!bad} error={errNotes} hint={t("k.notesHint")}>
            <Textarea id="qc-notes" dir="auto" rows={2} className="bg-card" value={notes} onChange={(e) => setNotes(e.target.value)} aria-invalid={!!errNotes || undefined} aria-describedby={messageId("qc-notes", true)} />
          </Field>
        </Section>
        <Section title={<>{t("k.lots")} <Count>{lots.length}</Count></>} marks={<><Assume id="lots" /><Assume id="duplicate" /></>}>
          <p className="text-[0.8125rem] text-muted-foreground">{t("k.lotsHint")}</p>
          <ul className="flex flex-col gap-3">
            {lots.map((x, i) => { const bug = issues[i], n = i + 1, errLot = tried ? bug.lot : ""; return (
              <li key={x.key} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2.5 rounded-2xl bg-secondary p-3.5 @max-[640px]/detail:grid-cols-2">
                <Field id={`lot-${x.key}`} label={<>{t("n.lot")}{lots.length > 1 ? ` ${n}` : ""}</>} error={errLot} warning={bug.lotWarning} className="@max-[640px]/detail:col-span-2">
                  <Input id={`lot-${x.key}`} dir="ltr" autoComplete="off" required className="h-9 bg-card max-md:h-11" value={x.lot} onChange={(e) => patch(x.key, { lot: e.target.value })} aria-invalid={!!errLot || undefined} aria-describedby={messageId(`lot-${x.key}`, errLot || bug.lotWarning)} />
                </Field>
                <Field id={`prod-${x.key}`} label={t("n.prod")} error={bug.prod && tried ? bug.prod : ""}>
                  <Input id={`prod-${x.key}`} dir="ltr" autoComplete="off" inputMode="numeric" placeholder={t("n.datePh")} className="h-9 bg-card max-md:h-11" value={x.prodDate} onChange={(e) => patch(x.key, { prodDate: e.target.value })} aria-invalid={(!!bug.prod && tried) || undefined} aria-describedby={messageId(`prod-${x.key}`, bug.prod && tried)} />
                </Field>
                <Field id={`exp-${x.key}`} label={t("n.exp")} error={bug.exp && tried ? bug.exp : ""} warning={bug.expWarning}>
                  <Input id={`exp-${x.key}`} dir="ltr" autoComplete="off" inputMode="numeric" placeholder={t("n.datePh")} className="h-9 bg-card max-md:h-11" value={x.expDate} onChange={(e) => patch(x.key, { expDate: e.target.value })} aria-invalid={(!!bug.exp && tried) || undefined} aria-describedby={messageId(`exp-${x.key}`, (bug.exp && tried) || bug.expWarning)} />
                </Field>
                {lots.length > 1 ? <Button type="button" variant="ghost" size="icon" className="mt-6 rounded-full @max-[640px]/detail:col-span-2 @max-[640px]/detail:mt-0" aria-label={t("k.removeLot", { n })} title={t("k.removeLot", { n })} onClick={() => removeLot(x.key)}><X aria-hidden /></Button> : null}
              </li>
            ); })}
          </ul>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <Button type="button" variant="outline" id="lot-add" className="rounded-full" onClick={addLot}><Plus aria-hidden />{t("k.addLot")}</Button>
            <Field id="qc-samples" label={t("k.samples")} error={errSamples} hint={lots.length > 1 ? t("k.samplesHint") : undefined} className="w-44">
              <Input id="qc-samples" dir="ltr" type="number" min={lots.length} max={200} inputMode="numeric" className="h-9 bg-card max-md:h-11" value={shownSamples} onChange={(e) => setSamples(e.target.value)} aria-invalid={!!errSamples || undefined} aria-describedby={messageId("qc-samples", !!errSamples || lots.length > 1)} />
            </Field>
          </div>
        </Section>
        <ShipmentPanel receipt={r} />
      </Body>
      <Bar>
        <span className={barNote}>{t(isUncoded(r) ? "k.then.code" : "k.then")}</span>
        <Button type="submit" className={mainButton + " ms-auto"} disabled={check.isPending}>{t("k.send")}<Next /></Button>
      </Bar>
    </form>
  );
}

/** The lab manager asked for a new sample of this delivery: the quality officer takes it and says so. Nothing of the first results is shown. */
export function NewSampleStage({ receipt: r, lead, onDone }: StageProps) {
  const { t } = useTranslation(), take = useTakeNewSample();
  const submit = (e: FormEvent) => { e.preventDefault(); take.mutate(r.id, { onSuccess: () => onDone(t("k.newSampleDone", { id: r.id }), r.id) }); };
  return (
    <form className="contents" onSubmit={submit}>
      <Body>
        {lead}
        <Banner icon={RotateCw} tone="warn" title={t("w.round.resample")}>{t("k.resampleText", { by: r.rounds.at(-1)?.by })} <Assume id="newsample" /></Banner>
        <ShipmentPanel receipt={r} />
      </Body>
      <Bar>
        <span className={barNote}>{t("k.newSampleThen")}</span>
        <Button type="submit" className={mainButton + " ms-auto"} disabled={take.isPending}>{t("k.newSampleGo")}<Next /></Button>
      </Bar>
    </form>
  );
}

/** Stage 3: the lab manager or the deputy gives the sample to one chemist or several. The whole team still sees it. */
export function AssignStage({ receipt: r, lead, onDone }: StageProps) {
  const { t } = useTranslation(), assign = useAssignSample();
  const { data: receipts = [] } = useReceipts();
  const [to, setTo] = useState<string[]>([]), [tried, setTried] = useState(false);
  const toggle = (name: string) => setTo((list) => (list.includes(name) ? list.filter((x) => x !== name) : CHEMISTS.filter((x) => x === name || list.includes(x))));
  // a sample counts for the chemist who took it; before that, for those it was given to
  const inHand = (name: string) => receipts.filter((x) => (x.taken ? x.chemist === name : !!x.assigned?.to.includes(name)) && (["take", "testing", "trials"] as ReceiptState[]).includes(evaluate(x).state)).length;
  const names = to.join(", ");
  // the lots of one delivery usually go to the same people: one step for all of them, unless the manager says otherwise
  const waiting = receipts.filter((x) => x.delivery === r.delivery && evaluate(x).state === "distribute"), [allLots, setAllLots] = useState(true);
  const together = allLots && waiting.length > 1;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!to.length) return focus("as-0");
    assign.mutate({ id: r.id, chemists: to, allLots: together }, { onSuccess: () => onDone(t("a.sent", { id: together ? r.delivery : r.id, name: names }), r.id, together ? waiting.map((x) => x.id) : [r.id]) });
  };
  return (
    <form className="contents" noValidate onSubmit={submit}>
      <Body>
        {lead}
        <fieldset className="flex flex-col gap-2.5" aria-describedby="as-hint">
          <legend className="mb-2.5 flex items-center gap-1.5 text-base font-bold">{t("a.title")}<Assume id="assign" /></legend>
          <div className="grid grid-cols-3 gap-3 @max-[640px]/detail:grid-cols-1">
            {CHEMISTS.map((name, i) => { const n = inHand(name); return (
              <ChoiceCard key={name} multiple name="chemist" id={`as-${i}`} value={name} checked={to.includes(name)} onChange={toggle} visual={<PersonAvatar initials={initialsOf(name)} className="size-9" />}
                title={<bdi>{name}</bdi>} text={n ? t("a.load", { count: n }) : t("a.free")} />
            ); })}
          </div>
          {tried && !to.length ? <span id="as-hint"><ErrorLine>{t("a.err")}</ErrorLine></span> : <p id="as-hint" className="text-[0.8125rem] text-muted-foreground">{t("a.hint")}</p>}
          {waiting.length > 1 ? <span className="flex items-center gap-2.5"><Switch id="as-all" checked={allLots} onCheckedChange={setAllLots} /><Label htmlFor="as-all" className="font-normal">{t("a.allLots", { n: waiting.length })}</Label></span> : null}
        </fieldset>
        <ShipmentPanel receipt={r} />
      </Body>
      <Bar>
        <span className={barNote}>{t("a.waitText")}</span>
        <Button type="submit" className={mainButton + " ms-auto"} disabled={assign.isPending}>{to.length === 1 ? t("a.sendTo", { name: names }) : to.length ? t("a.sendMany", { count: to.length }) : t("a.send")}<Next /></Button>
      </Bar>
    </form>
  );
}

/** Stage 4: a chemist confirms the sample is in hand. Any chemist of the team can, also one it was not given to. */
export function TakeStage({ receipt: r, lead, forColleague }: Omit<StageProps, "onDone"> & { forColleague?: boolean }) {
  const { t } = useTranslation(), take = useTakeSample(), rule = useRuleText();
  const [code, setCode] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    take.mutate({ id: r.id, code }, { onSuccess: () => { announce(t("t.done")); window.setTimeout(() => focus(`lab-${r.tests[0]?.id}`), 60); } });
  };
  return (
    <form className="contents" noValidate onSubmit={submit}>
      <Body>
        {lead}
        {forColleague ? <Banner icon={Users} title={t("t.given", { name: r.assigned?.to.join(", ") })}>{t("t.givenText")}</Banner> : null}
        <Section title={t("t.title")} marks={<Assume id="assign" />}>
          <p>{t("t.text")}</p>
          <Field id="take-code" label={t("t.code")} optional className="max-w-56" marks={<Assume id="samplecode" />}>
            <Input id="take-code" dir="ltr" autoComplete="off" className="h-9 bg-card max-md:h-11" placeholder={t("t.codePh")} value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <ul className="flex flex-col divide-y divide-line rounded-2xl bg-secondary px-4 py-1">
            {r.tests.map((x) => <li key={x.id} className="flex items-center justify-between gap-4 py-2"><span><bdi>{x.name}</bdi></span><span className="text-ink-2"><bdi>{rule(x)}</bdi></span></li>)}
          </ul>
        </Section>
      </Body>
      <Bar><Button type="submit" className={mainButton + " ms-auto"} disabled={take.isPending}>{forColleague ? t("t.goFor") : t("t.go")}<Next /></Button></Bar>
    </form>
  );
}

/** A stage before the bench, seen by someone it does not wait for. */
export function WaitingStage({ receipt: r, lead, state }: { receipt: Receipt; lead?: ReactNode; state: "triage" | "check" | "coding" | "distribute" | "take" }) {
  const { t } = useTranslation();
  const [title, text] = {
    triage: [t("tr.wait"), t("tr.waitText")],
    // what has arrived and was not sampled yet is in everyone's sight, so nobody forgets it
    check: [t("k.wait"), t("k.waitText")],
    coding: [t("c.wait"), t("c.waitText")],
    distribute: [t("a.wait"), t("a.waitText")],
    take: [t("t.wait", { name: r.assigned?.to.join(", ") }), t("t.waitText")],
  }[state];
  return (
    <>
      <Body>{lead}<WaitBanner title={title} text={text} /><ShipmentPanel receipt={r} /></Body>
      <Bar><ReceiptStatus state={state} pill /><span className="text-muted-foreground">{text}</span></Bar>
    </>
  );
}
