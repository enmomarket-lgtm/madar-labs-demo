/* Lab samples: materials that reach the lab directly, outside any delivery. Recorded in one step and kept.
   Nothing is checked, nothing is decided, nobody is told. For the lab only: the manager, the deputy, the chemists. */
import { ArrowRight, Layers, Lock, Plus, TestTubes, TriangleAlert } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { useAddSample, useProjects, useSamples, useSaveSample } from "@/api/hooks";
import type { SampleInput } from "@/api/lab-api";
import { listCard, paneBody, SplitLayout } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Field, FieldMessage, messageId, NativeSelect } from "@/components/field";
import { Code, EmptyState, Section } from "@/components/lab";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { seesResults } from "@/domain/queues";
import type { LabSample, SamplePurpose } from "@/domain/types";
import { Bar, barButtons, Body, mainButton, sideButton } from "@/features/work/detail-parts";
import { formatDate, formatStamp, normalize } from "@/lib/format";
import { useIsNarrow } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

const PURPOSES: SamplePurpose[] = ["new", "existing", "later"];
const UNITS = ["kg", "g", "L", "mL"];
const isQuantity = (text: string) => /^\d[\d\s.,]*$/.test(text.trim());
/** A field that takes the whole row where the form has two columns. */
const wide = "@[520px]/detail:col-span-2";

export function SamplesPage() {
  const { t } = useTranslation(), { user } = useSession();
  // samples never pass through the warehouse or the quality check, so those two roles have no part in them
  if (!seesResults(user.id)) {
    return <div className="flex flex-1 rounded-[18px] bg-card shadow-panel"><EmptyState icon={Lock} title={t("nav.samples")} text={t("ls.labOnly")} /></div>;
  }
  return <LabView />;
}

function LabView() {
  const { t } = useTranslation(), { id } = useParams();
  const { data: samples = [], isPending } = useSamples();
  const [q, setQ] = useState("");
  const narrow = useIsNarrow();
  const n = normalize(q.trim());
  // newest first, as they are kept
  const list = samples.filter((s) => !n || normalize(`${s.name} ${s.id} ${s.source}`).includes(n));
  const current = id && id !== "new" ? samples.find((s) => s.id === id) : undefined;

  return (
    <SplitLayout listLabel={t("nav.samples")} open={!!id} list={<>
      <div className="flex flex-none flex-col gap-3 px-3.5 pt-4 pb-2 max-md:px-0.5 max-md:pt-1 max-md:pb-3">
        <Button asChild className="h-10 rounded-full shadow-[0_6px_16px_-8px_var(--primary)] max-md:h-12">
          <Link to="/raw/samples/new" id="new-sample"><Plus aria-hidden />{t("ls.new")}</Link>
        </Button>
        <div className="flex items-start gap-1.5 px-1 text-[0.8125rem] text-muted-foreground"><p className="min-w-0 flex-1">{t("ls.intro")}</p><Assume id="labsample" /></div>
        <Input type="search" dir="auto" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("ls.find")} placeholder={t("ls.find")} className="h-9 rounded-full bg-card px-4 max-md:h-11" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3 max-md:px-0.5 max-md:pb-6">
        {isPending ? (
          <div aria-hidden className="flex flex-col gap-1.5 pt-1">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[84px] rounded-[14px]" />)}</div>
        ) : (
          <>
            <ul aria-label={t("nav.samples")} className="flex flex-col gap-0.5 max-md:gap-2.5">
              {list.map((s) => <li key={s.id}><SampleRow sample={s} current={s.id === id} /></li>)}
            </ul>
            {!list.length ? <p className="px-4 py-6 text-center text-muted-foreground">{samples.length ? t("n.nomatch") : t("ls.none")}</p> : null}
          </>
        )}
      </div>
    </>}>
      {id === "new" ? <SampleForm samples={samples} />
        : current ? <SampleDetail key={current.id} sample={current} />
          : isPending ? null
            : narrow && id ? <Navigate to="/raw/samples" replace />
              : <EmptyState icon={TestTubes} title={t("nav.samples")} text={t("ls.intro")} />}
    </SplitLayout>
  );
}

const PurposeChip = ({ purpose }: { purpose: SamplePurpose }) => {
  const { t } = useTranslation();
  return <span className="w-fit rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-ink-2">{t("ls.purpose." + purpose)}</span>;
};

function SampleRow({ sample: s, current }: { sample: LabSample; current: boolean }) {
  return (
    <Link to={`/raw/samples/${s.id}`} id={`s-${s.id}`} aria-current={current ? "true" : undefined}
      className={cn(listCard, "relative flex flex-col gap-0.5 rounded-[14px] px-4 py-3 outline-none max-md:py-3.5 max-md:hover:bg-card hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset aria-[current=true]:bg-primary-soft aria-[current=true]:before:absolute aria-[current=true]:before:inset-y-2.5 aria-[current=true]:before:start-0 aria-[current=true]:before:w-1 aria-[current=true]:before:rounded-full aria-[current=true]:before:bg-primary")}>
      <span className="line-clamp-2 text-[0.9375rem] leading-snug font-semibold max-md:text-base"><bdi>{s.name}</bdi></span>
      <span className="truncate text-[0.8125rem] text-muted-foreground"><Code>{s.id}</Code> · <bdi>{s.qty} {s.unit}</bdi>{s.source ? <> · <bdi>{s.source}</bdi></> : null}</span>
      <span className="mt-1 flex"><PurposeChip purpose={s.purpose} /></span>
    </Link>
  );
}

/** The purpose is a choice of three. The control names itself to a screen reader; the visible label is for the eye only. */
function PurposeField({ value, onChange }: { value: SamplePurpose; onChange: (purpose: SamplePurpose) => void }) {
  const { t } = useTranslation();
  return (
    <div className={cn(wide, "flex flex-col gap-1.5")}>
      <span aria-hidden className="text-[0.8125rem] font-medium text-ink-2">{t("ls.purpose")}</span>
      {/* on a phone the three choices share the width, and a long one goes onto two lines */}
      <Segmented name="ls-purpose" label={t("ls.purpose")} value={value} onChange={onChange}
        className="max-md:flex max-md:w-full max-md:flex-nowrap max-md:rounded-3xl max-md:*:min-w-0 max-md:*:flex-1 max-md:[&_span]:h-full max-md:[&_span]:rounded-[20px] max-md:[&_span]:px-2 max-md:[&_span]:py-1.5 max-md:[&_span]:text-center max-md:[&_span]:leading-tight max-md:[&_span]:whitespace-normal"
        options={PURPOSES.map((p) => ({ value: p, id: `ls-purpose-${p}`, label: t("ls.purpose." + p) }))} />
    </div>
  );
}

function SampleForm({ samples }: { samples: LabSample[] }) {
  const { t } = useTranslation(), { user } = useSession(), navigate = useNavigate();
  const add = useAddSample();
  const [d, setD] = useState<SampleInput>({ name: "", source: "", qty: "", unit: "kg", purpose: "later", note: "" });
  const [touched, setTouched] = useState<Record<string, boolean>>({}), [tried, setTried] = useState(false);
  const [today] = useState(() => formatDate(Date.now()));
  const set = (patch: Partial<SampleInput>) => setD((x) => ({ ...x, ...patch }));
  const errors = { name: d.name.trim() ? "" : t("ls.errName"), qty: isQuantity(d.qty) ? "" : t("n.errQty") };
  const show = (k: keyof typeof errors) => (tried || touched[k] ? errors[k] : "");
  const nextNumber = "ECH-" + String(Math.max(0, ...samples.map((s) => Number(s.id.replace(/\D/g, "")) || 0)) + 1).padStart(3, "0");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    const first = errors.name ? "name" : errors.qty ? "qty" : "";
    if (first) { document.getElementById(`ls-${first}`)?.focus(); return; }
    add.mutate(d, { onSuccess: (s) => { toast(t("ls.added", { id: s.id }), { id: "ls-added" }); void navigate(`/raw/samples/${s.id}`); } });
  };

  return (
    <form className="contents" id="sample-form" noValidate onSubmit={submit}>
      <header className="flex-none px-4 pt-4 pb-3 lg:px-6 lg:pt-5">
        <div className="flex items-center gap-1.5"><h2 id="detail-title" tabIndex={-1} className="text-[1.375rem] leading-tight font-bold outline-none">{t("ls.new")}</h2><Assume id="labsample" /></div>
        <p className="text-muted-foreground">{t("ls.newSub")}</p>
      </header>
      <div className={cn(paneBody, "px-4 lg:px-6")}>
        <div className="flex max-w-[760px] flex-col gap-5 pt-2 pb-6">
          <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 @[520px]/detail:grid-cols-2">
            <Field id="ls-name" label={t("ls.name")} error={show("name")} className={wide}>
              <Input id="ls-name" dir="auto" required autoComplete="off" className="h-9 bg-card max-md:h-11" value={d.name} onChange={(e) => set({ name: e.target.value })} onBlur={() => setTouched((x) => ({ ...x, name: true }))}
                aria-invalid={!!show("name") || undefined} aria-describedby={messageId("ls-name", show("name"))} />
            </Field>
            <Field id="ls-qty" label={t("n.qty")} error={show("qty")}>
              <div className="flex gap-2">
                <Input id="ls-qty" dir="ltr" inputMode="decimal" required autoComplete="off" className="h-9 bg-card max-md:h-11" value={d.qty} onChange={(e) => set({ qty: e.target.value })} onBlur={() => setTouched((x) => ({ ...x, qty: true }))}
                  aria-invalid={!!show("qty") || undefined} aria-describedby={messageId("ls-qty", show("qty"))} />
                <NativeSelect aria-label={t("n.unit")} className="w-20 max-md:h-11" value={d.unit} onChange={(e) => set({ unit: e.target.value })}>{UNITS.map((u) => <option key={u} value={u}>{u}</option>)}</NativeSelect>
              </div>
            </Field>
            <Field id="ls-source" label={t("ls.source")} optional hint={t("ls.sourceHint")}>
              <Input id="ls-source" dir="auto" autoComplete="off" className="h-9 bg-card max-md:h-11" value={d.source} onChange={(e) => set({ source: e.target.value })} aria-describedby="ls-source-msg" />
            </Field>
            <PurposeField value={d.purpose} onChange={(purpose) => set({ purpose })} />
            <Field id="ls-note" label={t("ls.note")} optional className={wide}>
              <Textarea id="ls-note" dir="auto" rows={2} className="bg-card" value={d.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
          </div>
          <div className="flex flex-col gap-1.5">
            <dl aria-label={t("n.auto")} className="flex flex-wrap gap-x-8 gap-y-2 rounded-2xl bg-secondary px-4 py-3">
              <div><dt className="text-[0.8125rem] text-muted-foreground">{t("ls.num")}</dt><dd className="font-medium"><Code>{nextNumber}</Code></dd></div>
              <div><dt className="text-[0.8125rem] text-muted-foreground">{t("n.autoDate")}</dt><dd className="font-medium"><bdi>{today}</bdi></dd></div>
              <div><dt className="text-[0.8125rem] text-muted-foreground">{t("ls.by")}</dt><dd className="font-medium"><bdi>{user.name}</bdi></dd></div>
            </dl>
            <FieldMessage hint={t("n.auto")} />
          </div>
        </div>
      </div>
      <Bar>
        {tried && (errors.name || errors.qty) ? <p role="alert" className="flex items-center gap-1 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5" />{t("n.fix")}</p> : null}
        <div className={barButtons}>
          <Button asChild variant="outline" className={sideButton}><Link to="/raw/samples">{t("n.cancel")}</Link></Button>
          <Button type="submit" className={mainButton} disabled={add.isPending}>{t("ls.save")}<ArrowRight aria-hidden className="rtl:-scale-x-100" /></Button>
        </div>
      </Bar>
    </form>
  );
}

function SampleDetail({ sample: s }: { sample: LabSample }) {
  const { t } = useTranslation();
  const save = useSaveSample(), { data: projects = [] } = useProjects();
  const [note, setNote] = useState(s.note), [purpose, setPurpose] = useState(s.purpose);
  const usedIn = projects.filter((p) => p.materials.includes(s.id));
  // each change sends its own field only, so one never writes an old value over the other
  const change = (patch: Partial<Pick<SampleInput, "purpose" | "note">>) => save.mutate({ id: s.id, patch }, { onSuccess: () => toast(t("ls.saved"), { id: "ls-saved" }) });
  const facts: [string, string][] = [[t("ls.source"), s.source], [t("n.qty"), `${s.qty} ${s.unit}`], [t("ls.by"), s.by], [t("n.autoDate"), formatStamp(s.createdAt)]];

  return (
    <>
      <header className="flex flex-none flex-col gap-2 px-4 pt-4 pb-3 lg:px-6 lg:pt-5">
        <div>
          <h2 id="detail-title" tabIndex={-1} className="text-xl leading-snug font-bold outline-none"><bdi>{s.name}</bdi></h2>
          <p className="mt-0.5 truncate text-[0.8125rem] text-muted-foreground"><Code>{s.id}</Code> · {t("ls.one")} · <bdi>{s.qty} {s.unit}</bdi></p>
        </div>
        <div className="flex items-start gap-1.5 text-[0.8125rem] text-muted-foreground"><p className="min-w-0">{t("ls.intro")}</p><Assume id="labsample" /></div>
      </header>
      <Body>
        <Section title={t("ls.facts")}>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 @[520px]/detail:grid-cols-4">
            {facts.map(([label, value]) => (
              <div key={label} className="min-w-0"><dt className="text-[0.8125rem] text-muted-foreground">{label}</dt><dd className="font-medium break-words"><bdi>{value || "—"}</bdi></dd></div>
            ))}
          </dl>
        </Section>
        <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 @[520px]/detail:grid-cols-2">
          {/* the choice shows at once, before the answer comes back */}
          <PurposeField value={purpose} onChange={(next) => { setPurpose(next); change({ purpose: next }); }} />
          <Field id="ls-note" label={t("ls.note")} optional className={wide}>
            <Textarea id="ls-note" dir="auto" rows={3} className="bg-card" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => { if (note.trim() !== s.note) change({ note }); }} />
          </Field>
        </div>
        <Section title={t("ls.usedIn")}>
          {usedIn.length ? (
            <ul className="flex flex-wrap gap-2">
              {usedIn.map((p) => (
                <li key={p.id}>
                  <Link to={`/new/${p.id}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-control bg-card px-3 text-[0.8125rem] font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
                    <Layers aria-hidden className="size-3.5" /><bdi>{p.name}</bdi> · <Code>{p.id}</Code>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-muted-foreground">{t("ls.usedNone")}</p>}
        </Section>
      </Body>
    </>
  );
}
