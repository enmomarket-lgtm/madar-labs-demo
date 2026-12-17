/* Lab samples: materials that reach the lab directly, outside any delivery. They follow the steps of a delivery, but start and end in the lab.
   This page is their list; the open sample is the same screen as an open delivery. For the lab only: the manager, the deputy, the chemists. */
import { Lock, Plus, TestTubes } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useParams } from "react-router";
import { useReceipts, useSamples } from "@/api/hooks";
import { listCard, SplitLayout } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Code, EmptyState, ReceiptStatus } from "@/components/lab";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { buildQueues, seesResults } from "@/domain/queues";
import { evaluate } from "@/domain/rules";
import type { Receipt } from "@/domain/types";
import { ReceiptDetail } from "@/features/work/receipt-detail";
import { NewRecord } from "@/features/work/new-record";
import { useStageDone } from "@/features/work/use-stage-done";
import { normalize } from "@/lib/format";
import { useIsNarrow } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

export function SamplesPage() {
  const { t } = useTranslation(), { user } = useSession();
  // samples never pass through the warehouse or the quality check, so those two roles have no part in them
  if (!seesResults(user.id)) {
    return <div className="flex flex-1 rounded-[18px] bg-card shadow-panel"><EmptyState icon={Lock} title={t("nav.samples")} text={t("ls.labOnly")} /></div>;
  }
  return <LabView key={user.id} />;
}

function LabView() {
  const { t } = useTranslation(), { user } = useSession(), { id } = useParams();
  const { data: samples = [], isPending } = useSamples(), { data: receipts } = useReceipts();
  const [q, setQ] = useState(""), [view, setView] = useState<"all" | "library">("all");
  const narrow = useIsNarrow();
  const queues = useMemo(() => buildQueues(receipts ?? [], user.id, user.name), [receipts, user.id, user.name]);
  const stageDone = useStageDone(queues.todo, true);
  const n = normalize(q.trim());
  const list = samples.filter((s) => (view === "all" || evaluate(s).state === "library") && (!n || normalize(`${s.name} ${s.trade} ${s.id} ${s.source} ${s.maker} ${s.origin}`).includes(n))).sort((a, b) => b.createdAt - a.createdAt);
  const current = id && id !== "new" ? samples.find((s) => s.id === id) : undefined;

  return (
    <SplitLayout listLabel={t("nav.samples")} open={!!id} list={<>
      <div className="flex flex-none flex-col gap-3 px-3.5 pt-4 pb-2 max-md:px-0.5 max-md:pt-1 max-md:pb-3">
        <Button asChild className="h-10 rounded-full shadow-[0_6px_16px_-8px_var(--primary)] max-md:h-12">
          <Link to="/raw/samples/new" id="new-sample"><Plus aria-hidden />{t("ls.new")}</Link>
        </Button>
        <Input type="search" dir="auto" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("ls.find")} placeholder={t("ls.find")} className="h-9 rounded-full bg-card px-4 max-md:h-11" />
        <div className="flex items-center gap-1.5"><Segmented size="sm" name="ls-view" label={t("q.filter")} value={view} onChange={setView} options={[{ value: "all", id: "ls-all", label: t("ls.all") }, { value: "library", id: "ls-library", label: t("ls.library") }]} /><Assume id="labsample" /></div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3 max-md:px-0.5 max-md:pb-6">
        {isPending ? (
          <div aria-hidden className="flex flex-col gap-1.5 pt-1">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[84px] rounded-[14px]" />)}</div>
        ) : (
          <>
            <ul aria-label={t("nav.samples")} className="flex flex-col gap-0.5 max-md:gap-2.5">
              {list.map((s) => <li key={s.id}><SampleRow sample={s} current={s.id === id} /></li>)}
            </ul>
            {!list.length ? <p className="px-4 py-6 text-center text-muted-foreground">{samples.length ? t("ls.nomatch") : t("ls.none")}</p> : null}
          </>
        )}
      </div>
    </>}>
      {id === "new" ? <NewRecord back="/raw/samples" samplesOnly />
        : current ? <ReceiptDetail key={current.id} receipt={current} queues={queues} onStageDone={stageDone} />
          : isPending ? null
            : narrow && id ? <Navigate to="/raw/samples" replace />
              : <EmptyState icon={TestTubes} title={t("nav.samples")} text={t("ls.intro")} />}
    </SplitLayout>
  );
}

function SampleRow({ sample: s, current }: { sample: Receipt; current: boolean }) {
  const { t } = useTranslation();
  return (
    <Link to={`/raw/samples/${s.id}`} id={`s-${s.id}`} aria-current={current ? "true" : undefined}
      className={cn(listCard, "relative flex flex-col gap-0.5 rounded-[14px] px-4 py-3 outline-none max-md:py-3.5 max-md:hover:bg-card hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset aria-[current=true]:bg-primary-soft aria-[current=true]:before:absolute aria-[current=true]:before:inset-y-2.5 aria-[current=true]:before:start-0 aria-[current=true]:before:w-1 aria-[current=true]:before:rounded-full aria-[current=true]:before:bg-primary")}>
      <span className="line-clamp-2 text-[0.9375rem] leading-snug font-semibold max-md:text-base"><bdi>{s.name}</bdi></span>
      <span className="truncate text-[0.8125rem] text-muted-foreground"><Code>{s.id}</Code> · <bdi>{s.qty} {s.unit}</bdi>{s.source ? <> · <bdi>{s.source}</bdi></> : null}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1"><ReceiptStatus state={evaluate(s).state} /><span className="w-fit rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-ink-2">{t("ls.purpose." + s.purpose)}</span></span>
    </Link>
  );
}
