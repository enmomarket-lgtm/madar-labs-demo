/* The three stages before the bench: quality check, distribution, sample receipt. */
import { ArrowRight, TriangleAlert, Users } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useAssignSample, useCheckQuality, useLookups, useReceipts, useTakeSample } from "@/api/hooks";
import { Assume } from "@/components/assume";
import { Field, messageId } from "@/components/field";
import { Banner, PersonAvatar, ReceiptStatus, Section } from "@/components/lab";
import { useRuleText } from "@/components/limit-ruler";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { evaluate } from "@/domain/rules";
import type { Receipt, ReceiptState } from "@/domain/types";
import { announce } from "@/lib/announce";
import { initialsOf } from "@/lib/format";
import { Bar, barNote, Body, ChoiceCard, mainButton, ShipmentPanel, WaitBanner } from "./detail-parts";

const Next = () => <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />;
const focus = (id: string) => document.getElementById(id)?.focus();
const ErrorLine = ({ children }: { children: ReactNode }) => <p role="alert" className="flex items-center gap-1 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5" />{children}</p>;

interface StageProps {
  receipt: Receipt;
  /** Shown above everything, e.g. remarks from the quality check. */
  lead?: ReactNode;
  /** The step is done: the next item opens and the step can be undone. */
  onDone: (message: string, id: string) => void;
}

/** Stage 2: the quality officer checks the shipment and takes the samples. */
export function CheckStage({ receipt: r, lead, onDone }: StageProps) {
  const { t } = useTranslation(), check = useCheckQuality();
  const [result, setResult] = useState<"" | "ok" | "remarks">(""), [samples, setSamples] = useState("2"), [notes, setNotes] = useState(""), [tried, setTried] = useState(false);
  const errNotes = tried && result === "remarks" && !notes.trim() ? t("k.errNotes") : "";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!result) return focus("qcres-ok");
    if (result === "remarks" && !notes.trim()) return focus("qc-notes");
    check.mutate({ id: r.id, input: { result, notes, samples: Number(samples) || 1 } }, { onSuccess: () => onDone(t("k.sent", { id: r.id }), r.id) });
  };
  return (
    <form className="contents" id="qc-form" noValidate onSubmit={submit}>
      <Body>
        {lead}
        <ShipmentPanel receipt={r} />
        <Section title={t("k.title")} marks={<><Assume id="entry" /><Assume id="qcpass" /></>}>
          <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4 @max-[520px]/detail:grid-cols-1">
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-[0.8125rem] font-medium text-ink-2">{t("k.result")}</legend>
              <Segmented name="qcres" label={t("k.result")} value={result} onChange={setResult} options={[{ value: "ok", id: "qcres-ok", label: t("k.ok") }, { value: "remarks", id: "qcres-remarks", label: t("k.remarks") }]} />
              {tried && !result ? <ErrorLine>{t("k.errResult")}</ErrorLine> : null}
            </fieldset>
            <Field id="qc-samples" label={t("k.samples")}>
              <Input id="qc-samples" dir="ltr" type="number" min={1} max={50} inputMode="numeric" className="h-9 bg-card" value={samples} onChange={(e) => setSamples(e.target.value)} />
            </Field>
          </div>
          <Field id="qc-notes" label={t("k.notes")} optional={result !== "remarks"} error={errNotes} hint={t("k.notesHint")}>
            <Textarea id="qc-notes" dir="auto" rows={2} className="bg-card" value={notes} onChange={(e) => setNotes(e.target.value)} aria-invalid={!!errNotes || undefined} aria-describedby={messageId("qc-notes", true)} />
          </Field>
        </Section>
      </Body>
      <Bar>
        <span className={barNote}>{t("k.waitText")}</span>
        <Button type="submit" className={mainButton + " ms-auto"} disabled={check.isPending}>{t("k.send")}<Next /></Button>
      </Bar>
    </form>
  );
}

/** Stage 3: the lab manager or the deputy gives the sample to one chemist or several. The whole team still sees it. */
export function AssignStage({ receipt: r, lead, onDone }: StageProps) {
  const { t } = useTranslation(), assign = useAssignSample();
  const { data: receipts = [] } = useReceipts(), { data: lookups } = useLookups();
  const chemists = lookups?.chemists ?? [];
  const [to, setTo] = useState<string[]>([]), [tried, setTried] = useState(false);
  const toggle = (name: string) => setTo((list) => (list.includes(name) ? list.filter((x) => x !== name) : chemists.filter((x) => x === name || list.includes(x))));
  // a sample counts for the chemist who took it; before that, for those it was given to
  const inHand = (name: string) => receipts.filter((x) => (x.taken ? x.chemist === name : !!x.assigned?.to.includes(name)) && (["take", "testing", "trials"] as ReceiptState[]).includes(evaluate(x).state)).length;
  const names = to.join(", ");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!to.length) return focus("as-0");
    assign.mutate({ id: r.id, chemists: to }, { onSuccess: () => onDone(t("a.sent", { id: r.id, name: names }), r.id) });
  };
  return (
    <form className="contents" noValidate onSubmit={submit}>
      <Body>
        {lead}
        <fieldset className="flex flex-col gap-2.5" aria-describedby="as-hint">
          <legend className="mb-2.5 flex items-center gap-1.5 text-base font-bold">{t("a.title")}<Assume id="assign" /></legend>
          <div className="grid grid-cols-3 gap-3 @max-[640px]/detail:grid-cols-1">
            {chemists.map((name, i) => { const n = inHand(name); return (
              <ChoiceCard key={name} multiple name="chemist" id={`as-${i}`} value={name} checked={to.includes(name)} onChange={toggle} visual={<PersonAvatar initials={initialsOf(name)} className="size-9" />}
                title={<bdi>{name}</bdi>} text={n ? t("a.load", { count: n }) : t("a.free")} />
            ); })}
          </div>
          {tried && !to.length ? <span id="as-hint"><ErrorLine>{t("a.err")}</ErrorLine></span> : <p id="as-hint" className="text-[0.8125rem] text-muted-foreground">{t("a.hint")}</p>}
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
            <Input id="take-code" dir="ltr" autoComplete="off" className="h-9 bg-card" placeholder={t("t.codePh")} value={code} onChange={(e) => setCode(e.target.value)} />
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

/** Any of the three stages, seen by someone it does not wait for. */
export function WaitingStage({ receipt: r, lead, state }: { receipt: Receipt; lead?: ReactNode; state: "check" | "distribute" | "take" }) {
  const { t } = useTranslation();
  const text = state === "check" ? t("k.waitText") : state === "distribute" ? t("a.waitText") : t("t.waitText");
  const title = state === "check" ? t("k.wait") : state === "distribute" ? t("a.wait") : t("t.wait", { name: r.assigned?.to.join(", ") });
  return (
    <>
      <Body>{lead}<WaitBanner title={title} text={text} /><ShipmentPanel receipt={r} /></Body>
      <Bar><ReceiptStatus state={state} pill /><span className="text-muted-foreground">{text}</span></Bar>
    </>
  );
}
