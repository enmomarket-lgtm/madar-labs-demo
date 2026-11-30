/* The work list: what waits for this person, what is in progress elsewhere, what is finished. */
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useSuppliers } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Code, Count, ReceiptStatus } from "@/components/lab";
import { Segmented } from "@/components/segmented";
import { seesResults, shownState, sortQueue, type Queues, type QueueTab } from "@/domain/queues";
import { evaluate, judge } from "@/domain/rules";
import type { Receipt } from "@/domain/types";
import { formatDayMonth, formatWhen } from "@/lib/format";
import { cn } from "@/lib/utils";

/** One segment per test: waiting, conforming or not. The count beside it says the same in numbers. */
export function TestBar({ receipt: r }: { receipt: Receipt }) {
  return (
    <span aria-hidden className="inline-flex gap-0.5">
      {r.tests.map((x) => { const v = judge(x, r.results[x.id]?.lab); return <i key={x.id} className={cn("h-2 w-3 rounded-xs bg-muted transition-colors", v === true && "bg-ok-mark", v === false && "bg-bad-mark")} />; })}
    </span>
  );
}

function QueueRow({ receipt: r, active }: { receipt: Receipt; active: boolean }) {
  const { t } = useTranslation(), { user } = useSession();
  const { data: suppliers = [] } = useSuppliers();
  const ev = evaluate(r), lab = seesResults(user.id), st = shownState(r, user.id);
  const trialEnd = r.extras?.stab ? formatDayMonth(r.extras.stab.start + r.extras.stab.days * 864e5) : "";
  return (
    <li>
      <Link to={`/raw/work/${r.id}`} id={`q-${r.id}`} aria-current={active ? "true" : undefined}
        className={cn("relative grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 rounded-xl px-4 py-3 outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50",
          active && "bg-primary-soft before:absolute before:inset-y-2.5 before:start-0 before:w-1 before:rounded-full before:bg-primary hover:bg-primary-soft")}>
        <span className="truncate font-semibold"><bdi>{r.name}</bdi></span>
        <span className="num text-xs text-muted-foreground">{formatWhen(r.createdAt)}</span>
        <span className="col-span-2 truncate text-[0.8125rem] text-muted-foreground"><Code>{r.id}</Code> · <bdi>{suppliers.find((s) => s.id === r.supplierId)?.name}</bdi> · <bdi>{r.qty} {r.unit}</bdi></span>
        <span className="col-span-2 mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <ReceiptStatus state={st} />
          {st === "testing" && lab ? <><TestBar receipt={r} /><span className="num text-xs text-muted-foreground"><bdi>{ev.filled}/{ev.total}</bdi></span></> : null}
          {(st === "take" || st === "testing") && user.id !== "chem" ? <span className="text-xs text-muted-foreground"><bdi>{r.chemist}</bdi></span> : null}
          {lab && ev.fails && (st === "testing" || st === "decision" || st === "trials") ? <span className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-bad"><TriangleAlert aria-hidden className="size-3.5" />{t("q.failN", { count: ev.fails })}</span> : null}
          {lab && st === "trials" && trialEnd ? <span className="text-xs text-muted-foreground">{t("q.trialsEnd", { d: trialEnd })}</span> : null}
        </span>
      </Link>
    </li>
  );
}

export function QueuePane({ queues, tabs, tab, onTab, openId }: { queues: Queues; tabs: QueueTab[]; tab: QueueTab; onTab: (tab: QueueTab) => void; openId?: string }) {
  const { t } = useTranslation(), { user } = useSession();
  const rows = sortQueue(tab, queues[tab]);
  const label = (k: QueueTab) => (k === "done" ? t("q.done") : t(`q.${k}.${user.id}`));
  const emptyKey = tab === "todo" ? `q.empty.todo.${user.id}` : tab === "done" ? "q.empty.done" : "q.empty.other";
  return (
    <>
      <div className="flex-none px-3 pt-3 pb-2">
        <Segmented name="qtab" size="sm" label={t("q.filter")} value={tab} onChange={onTab}
          options={tabs.map((k) => ({ value: k, id: `qtab-${k}`, label: <>{label(k)}{k !== "done" ? <Count alert={k === "todo" && user.id === "mgr" && queues[k].length > 0}>{queues[k].length}</Count> : null}</> }))} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {rows.length ? <ul aria-label={t("q.list")} className="flex flex-col gap-0.5">{rows.map((r) => <QueueRow key={r.id} receipt={r} active={r.id === openId} />)}</ul>
          : <p className="px-4 py-8 text-center text-muted-foreground">{t(emptyKey)}</p>}
      </div>
    </>
  );
}
