/* What only the lab manager does before the bench: give a code to a material that has none, and decide what a lab sample needs. */
import { ArrowRight, Check, FlaskConical, Library, Plus, TestTubes, TriangleAlert, X } from "lucide-react";
import { useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { useCodeMaterial, useCreateMaterial, useMaterials, useTriageSample } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Field, FieldMessage, messageId, NativeSelect } from "@/components/field";
import { Banner, Code, Count, ReceiptStatus, Section } from "@/components/lab";
import { useRuleText } from "@/components/limit-ruler";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { evaluate, ruleText, testsReady } from "@/domain/rules";
import { isGood, parseQuick, testFromLine, testsToCopy } from "@/domain/test-lines";
import type { Receipt, TestSpec } from "@/domain/types";
import { formatStamp, normalize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Bar, barNote, Body, ChoiceCard, mainButton, sideButton, ShipmentPanel } from "./detail-parts";

interface StageProps {
  receipt: Receipt;
  lead?: ReactNode;
  onDone: (message: string, id: string) => void;
}
const focus = (id: string) => document.getElementById(id)?.focus();
const Next = () => <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />;

/** A delivery the lab has no code for: choose the material it is, or create it. The quality check does not wait for this. */
export function CodeStage({ receipt: r, lead, onDone }: StageProps) {
  const { t } = useTranslation(), navigate = useNavigate();
  const code = useCodeMaterial(), create = useCreateMaterial(), { data: materials = [] } = useMaterials();
  // created from this delivery a moment ago: it is the one to choose as soon as it has its tests
  const fromHere = materials.find((m) => m.fromRecord === r.delivery), ready = materials.filter((m) => testsReady(m.tests));
  // already in the list under this name (capitals and accents apart): it is that one, not a second one to create
  const name = normalize(r.name).trim(), made = fromHere ?? (name ? materials.find((m) => normalize(m.name).trim() === name) : undefined);
  const [picked, setPicked] = useState(""), [tried, setTried] = useState(false);
  const id = picked || (made && testsReady(made.tests) ? made.id : ""), chosen = ready.find((m) => m.id === id);
  const error = tried && !chosen ? t("c.err") : "";
  const toMaterial = (mid: string) => void navigate(`/raw/materials/${mid}`, { state: { edit: true, returnTo: `/raw/work/${r.id}` } });
  const open = () => {
    if (made) return toMaterial(made.id);
    create.mutate({ name: r.name, unit: r.unit, fromRecord: r.delivery, supplierId: r.supplierId, trade: r.trade, maker: r.maker, origin: r.origin }, { onSuccess: (m) => toMaterial(m.id) });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!chosen) return focus("code-material");
    code.mutate({ id: r.id, materialId: chosen.id }, { onSuccess: () => onDone(t("c.done", { id: r.id, code: chosen.code }), r.id) });
  };
  return (
    <form className="contents" noValidate onSubmit={submit}>
      <Body>
        {lead}
        <Section title={t("c.title")} marks={<Assume id="uncoded" />}>
          <p>{t("c.text")}</p>
          <div className="flex flex-wrap items-end gap-3">
            <Field id="code-material" label={t("c.pick")} error={error} className="min-w-56 flex-1">
              <NativeSelect id="code-material" value={id} onChange={(e) => setPicked(e.target.value)} aria-invalid={!!error || undefined} aria-describedby={messageId("code-material", error)}>
                <option value="">{t("w.choose")}</option>
                {ready.map((m) => <option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}
              </NativeSelect>
            </Field>
            <Button type="button" variant="outline" className="rounded-full" disabled={create.isPending} onClick={open}>{made ? <FlaskConical aria-hidden /> : <Plus aria-hidden />}{t(made ? "c.finish" : "c.create")}</Button>
          </div>
          {made && !testsReady(made.tests) ? <FieldMessage warning={t(fromHere ? "c.needTests" : "c.listed", { code: made.code })} /> : null}
        </Section>
        <ShipmentPanel receipt={r} />
      </Body>
      <Bar>
        <span className={barNote}>{t(evaluate(r).state === "check" ? "c.alsoCheck" : "c.then")}</span>
        <Button type="submit" className={mainButton + " ms-auto"} disabled={code.isPending}>{t("c.go")}<Next /></Button>
      </Bar>
    </form>
  );
}

/** The tests of one lab sample: copied from a material, or typed one per line. */
function TestPicker({ tests, onTests, invalid }: { tests: TestSpec[]; onTests: (tests: TestSpec[]) => void; invalid: boolean }) {
  const { t } = useTranslation(), rule = useRuleText(), { data: materials = [] } = useMaterials();
  const [text, setText] = useState("");
  const parsed = parseQuick(text, tests), good = parsed.filter(isGood), refused = parsed.filter((p) => !p.ok);
  const words = { min: t("word.min"), max: t("word.max") };
  const add = () => {
    if (good.length) onTests([...tests, ...good.map(testFromLine)]);
    setText(refused.map((p) => p.line).join("\n")); // lines that were refused stay, to be corrected
    focus("triage-quick");
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); add(); } };
  return (
    <Section title={<>{t("tr.tests")} <Count>{tests.length}</Count></>}>
      <div className="grid grid-cols-1 items-start gap-3.5 rounded-2xl bg-secondary p-4 @[620px]/detail:grid-cols-2">
        <Field id="triage-copy" label={t("m.copyFrom")}>
          {/* choosing copies at once, and the field is ready for another */}
          <NativeSelect id="triage-copy" value="" onChange={(e) => { const from = materials.find((m) => m.id === e.target.value); if (from) onTests([...tests, ...testsToCopy(from, { tests })]); }}>
            <option value="">{t("w.choose")}</option>
            {materials.filter((m) => testsReady(m.tests)).map((m) => <option key={m.id} value={m.id}>{m.name} ({m.tests.length})</option>)}
          </NativeSelect>
        </Field>
        <Field id="triage-quick" label={t("m.quick")}>
          <div className="flex items-end gap-2">
            <Textarea id="triage-quick" dir="ltr" rows={1} value={text} placeholder={t("m.quickPh")} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} className="max-h-42 min-h-9 flex-1 resize-y bg-card py-1.5" />
            <Button type="button" variant="outline" className="rounded-full bg-card" onClick={add}><Plus aria-hidden />{t("m.quickAddNone")}</Button>
          </div>
          {parsed.length ? (
            <ul aria-live="polite" className="flex flex-col gap-1 text-[0.8125rem]">
              {parsed.map((p, i) => p.ok
                ? <li key={i} className="flex flex-wrap items-center gap-2"><Check aria-hidden className="size-3.5 shrink-0 text-ok" /><b className="font-semibold"><bdi>{p.name}</bdi></b><bdi className="num">{ruleText(p, words)}</bdi></li>
                : <li key={i} className="flex flex-wrap items-center gap-2 text-bad"><TriangleAlert aria-hidden className="size-3.5 shrink-0" /><bdi>{p.line}</bdi><span>{t("m.err." + p.why)}</span></li>)}
            </ul>
          ) : null}
        </Field>
      </div>
      {tests.length ? (
        <ul className="flex flex-col divide-y divide-line">
          {tests.map((x) => (
            <li key={x.id} className="flex items-center gap-3 py-1.5">
              <span className="min-w-0 flex-1 font-medium"><bdi>{x.name}</bdi></span><span className="text-ink-2"><bdi>{rule(x)}</bdi></span>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t("m.removeSupplier", { name: x.name })} onClick={() => onTests(tests.filter((y) => y.id !== x.id))}><X aria-hidden /></Button>
            </li>
          ))}
        </ul>
      ) : null}
      {invalid ? <FieldMessage error={t("tr.errTests")} /> : null}
    </Section>
  );
}

/** A lab sample has arrived: test it, or keep it in the library without testing. */
export function TriageStage({ receipt: r, lead, onDone, startWith = "" }: StageProps & { startWith?: "" | "test" }) {
  const { t } = useTranslation(), triage = useTriageSample();
  const [way, setWay] = useState<"" | "test" | "library">(startWith), [tests, setTests] = useState<TestSpec[]>([]), [prod, setProd] = useState(false), [stab, setStab] = useState(false), [tried, setTried] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!way) return focus("tr-test");
    if (way === "test" && !tests.length) return focus("triage-quick");
    triage.mutate({ id: r.id, input: way === "test" ? { way, tests, prod, stab } : { way } }, { onSuccess: () => onDone(t("tr.done." + way, { id: r.id }), r.id) });
  };
  return (
    <form className="contents" noValidate onSubmit={submit}>
      <Body>
        {lead}
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2.5 flex items-center gap-1.5 text-base font-bold">{t("tr.title")}<Assume id="labsample" /></legend>
          <div className="grid grid-cols-2 gap-3 @max-[620px]/detail:grid-cols-1">
            <ChoiceCard name="triage" id="tr-test" value="test" checked={way === "test"} onChange={() => setWay("test")} visual={<TestTubes aria-hidden />} title={t("tr.test")} text={t("tr.test.s")} />
            {startWith ? null : <ChoiceCard name="triage" id="tr-library" value="library" checked={way === "library"} onChange={() => setWay("library")} visual={<Library aria-hidden />} title={t("tr.library")} text={t("tr.library.s")} />}
          </div>
          {tried && !way ? <FieldMessage error={t("tr.err")} /> : null}
        </fieldset>
        {way === "test" ? (
          <>
            <TestPicker tests={tests} onTests={setTests} invalid={tried && !tests.length} />
            <Section title={t("m.extras")}>
              <div className="flex flex-wrap gap-x-7 gap-y-3">
                <span className="flex items-center gap-2.5"><Switch id="tr-prod" checked={prod} onCheckedChange={setProd} /><Label htmlFor="tr-prod" className="font-normal">{t("x.prod")}</Label></span>
                <span className="flex items-center gap-2.5"><Switch id="tr-stab" checked={stab} onCheckedChange={setStab} /><Label htmlFor="tr-stab" className="font-normal">{t("x.stab")}</Label></span>
              </div>
            </Section>
          </>
        ) : null}
        <ShipmentPanel receipt={r} />
      </Body>
      <Bar>
        <span className={barNote}>{t(way === "library" ? "tr.then.library" : "tr.then.test")}</span>
        <Button type="submit" className={mainButton + " ms-auto"} disabled={triage.isPending}>{t(way === "library" ? "tr.go.library" : "tr.go.test")}<Next /></Button>
      </Bar>
    </form>
  );
}

/** A sample kept without testing. The lab manager can still send it for testing later. */
export function LibraryStage({ receipt: r, lead, onDone }: StageProps) {
  const { t } = useTranslation(), { user } = useSession(), [testing, setTesting] = useState(false);
  if (testing) return <TriageStage receipt={r} lead={lead} onDone={onDone} startWith="test" />;
  return (
    <>
      <Body>
        {lead}
        <Banner icon={Library} title={t("state.library")}>{t("tr.kept", { by: r.triage?.by ?? "", at: formatStamp(r.triage?.at ?? r.createdAt) })}</Banner>
        <ShipmentPanel receipt={r} />
      </Body>
      <Bar>
        <ReceiptStatus state="library" pill />
        {user.id === "mgr" ? <Button type="button" variant="outline" className={cn(sideButton, "ms-auto")} onClick={() => setTesting(true)}><TestTubes aria-hidden />{t("tr.later")}</Button> : null}
      </Bar>
    </>
  );
}

/** The sample was approved: the material it became. */
export function JoinedMaterial({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { user } = useSession(), { data: materials = [] } = useMaterials();
  const m = materials.find((x) => x.id === r.materialId);
  if (r.kind !== "sample" || !r.release?.sent || !m) return null;
  return (
    <Banner icon={FlaskConical} tone="ok" title={t("f.joined")}>
      {user.id === "mgr" ? <Link to={`/raw/materials/${m.id}`} className="font-medium underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><Code>{m.code}</Code> · <bdi>{m.name}</bdi></Link> : <><Code>{m.code}</Code> · <bdi>{m.name}</bdi></>}
      {!m.suppliers.length ? <span className="mt-0.5 flex items-center gap-1 font-medium text-warn"><TriangleAlert aria-hidden className="size-3.5 shrink-0" />{t("m.lacks.supplier")}</span> : null}
    </Banner>
  );
}
