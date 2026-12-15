/* The work screen: the list on one side, the open receipt on the other. */
import { Inbox, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { useReceipt, useReceipts, useUndo } from "@/api/hooks";
import { SplitLayout } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { EmptyState } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsNarrow } from "@/lib/use-screen";
import { buildQueues, queueTabs, sortQueue, tabOf, type QueueTab } from "@/domain/queues";
import { evaluate, isOpen } from "@/domain/rules";
import type { Receipt } from "@/domain/types";
import { QueuePane } from "./queue-pane";
import { ReceiptDetail } from "./receipt-detail";
import { ReceiveForm } from "./receive-form";

/** Each person has their own lists, so changing the person starts the screen again. */
export function WorkPage() {
  const { user } = useSession();
  return <WorkScreen key={user.id} />;
}

/** Nothing open: a short summary instead of an empty pane. */
function Summary({ receipts }: { receipts: Receipt[] }) {
  const { t } = useTranslation();
  const [start] = useState(() => new Date().setHours(0, 0, 0, 0));
  const states = receipts.map((r) => evaluate(r).state);
  const figures: [string, number][] = [["sum.open", states.filter(isOpen).length], ["sum.decision", states.filter((s) => s === "decision").length], ["sum.today", receipts.filter((r) => r.doneAt && r.doneAt >= start).length]];
  return (
    <dl className="my-1 flex gap-7">
      {figures.map(([k, n]) => <div key={k} className="flex flex-col-reverse items-center"><dt className="text-[0.8125rem] text-muted-foreground">{t(k)}</dt><dd className="num text-[1.75rem] leading-tight font-bold">{n}</dd></div>)}
    </dl>
  );
}

function WorkScreen() {
  const { t } = useTranslation(), { user } = useSession(), { id } = useParams(), navigate = useNavigate();
  const { data, isSuccess } = useReceipts(), undo = useUndo();
  // where the list and the record do not fit side by side, the list comes first and nothing opens by itself
  const narrow = useIsNarrow();
  const receipts = useMemo(() => data ?? [], [data]);
  // deliveries are registered by the warehouse; a sample that reaches the lab directly, by the lab manager
  const tabs = queueTabs(user.id), wh = user.id === "wh" || user.id === "mgr";
  const queues = useMemo(() => buildQueues(receipts, user.id, user.name), [receipts, user.id, user.name]);
  const registering = id === "new";
  // the open record comes from the list, or is asked for by itself when it is older than the list (opened from the archive or an old alert)
  const { receipt, looking } = useReceipt(id && !registering ? id : undefined);

  // the list follows the open receipt, until the person picks another list themselves
  const key = `${id ?? ""}:${receipt ? evaluate(receipt).state : ""}`;
  const [picked, setPicked] = useState<{ tab: QueueTab; key: string } | null>(null);
  const tab = picked?.key === key ? picked.tab : receipt ? tabOf(queues, tabs, receipt.id) : tabs[0];

  // arriving with nothing open: start on the first thing that waits
  const first = sortQueue("todo", queues.todo)[0];
  const [arriving, setArriving] = useState(!id);
  if (arriving && id) setArriving(false);
  if (arriving && isSuccess && !id) {
    if (first && !narrow) return <Navigate to={`/raw/work/${first.id}`} replace />;
    setArriving(false);
  }
  if (registering && !wh) return <Navigate to="/raw/work" replace />;
  // a link to a record that is not there: with the list hidden, "pick one from the list" would lead nowhere
  if (narrow && id && !registering && isSuccess && !looking && !receipt) return <Navigate to="/raw/work" replace />;

  /** A stage is finished: the item leaves this person's list, the next one opens, and the step can be undone. */
  const stageDone = (message: string, doneId: string) => {
    const next = sortQueue("todo", queues.todo.filter((r) => r.id !== doneId))[0];
    void navigate(next && !narrow ? `/raw/work/${next.id}` : "/raw/work");
    // the button that was pressed is gone: reading continues at the next record, or at the page
    window.setTimeout(() => (document.getElementById("detail-title") ?? document.getElementById("content"))?.focus(), 120);
    toast(message, { id: "stage", duration: 10_000, action: { label: t("f.undo"), onClick: () => void undo.mutateAsync(doneId).then(() => navigate(`/raw/work/${doneId}`)).catch(() => undefined) } });
  };

  const list = isSuccess ? <QueuePane queues={queues} tabs={tabs} tab={tab} onTab={(next) => setPicked({ tab: next, key })} openId={receipt?.id} />
    : <div className="flex flex-col gap-3 p-4" aria-busy="true">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>;
  const todo = queues.todo.length;
  return (
    <SplitLayout listLabel={t("nav.work")} list={list} open={!!id}>
      {registering ? <ReceiveForm />
        : receipt ? <ReceiptDetail key={receipt.id} receipt={receipt} queues={queues} onStageDone={stageDone} />
          : isSuccess && !looking ? (
            <EmptyState icon={Inbox} title={todo ? t("w.pick") : t("q.allDone")} text={todo ? t("w.pickText") : t(`q.empty.todo.${user.id}`)}>
              <Summary receipts={receipts} />
              {wh ? <Button asChild className="h-10 rounded-full px-5"><Link to="/raw/work/new"><Plus aria-hidden />{t("act.new")}</Link></Button> : null}
            </EmptyState>
          ) : null}
    </SplitLayout>
  );
}
