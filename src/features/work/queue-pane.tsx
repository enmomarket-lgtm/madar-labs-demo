/* The work list: what waits for this person, what is in progress elsewhere, what is finished. */
import { TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useSuppliers } from "@/api/hooks";
import { listCard } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Code, Count, ReceiptStatus } from "@/components/lab";
import { Segmented } from "@/components/segmented";
import { TestBar } from "@/components/test-bar";
import { seesResults, shownState, sortQueue, type Queues, type QueueTab } from "@/domain/queues";
import { evaluate, supplierOf } from "@/domain/rules";
import type { Receipt } from "@/domain/types";
import { formatDayMonth, formatWhen } from "@/lib/format";
import { useIsPhone } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import { Tags } from "./detail-parts";

/** One receipt in the list. On a phone it is a card: the status as a chip, and the tests as a bar across it. */
function QueueRow({ receipt: r, active }: { receipt: Receipt; active: boolean }) {
  const { t } = useTranslation(), { user } = useSession(), phone = useIsPhone();
  const { data: suppliers = [] } = useSuppliers();
  const ev = evaluate(r), lab = seesResults(user.id), st = shownState(r, user.id);
  const trialEnd = r.extras?.stab ? formatDayMonth(r.extras.stab.start + r.extras.stab.days * 864e5) : "";
  return (
    <li>
      <Link to={`/raw/work/${r.id}`} id={`q-${r.id}`} aria-current={active ? "true" : undefined}
        className={cn("relative grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-0.5 rounded-xl px-4 py-3 outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 max-md:py-3.5 max-md:hover:bg-card", listCard,
          active && "bg-primary-soft before:absolute before:inset-y-2.5 before:start-0 before:w-1 before:rounded-full before:bg-primary hover:bg-primary-soft")}>
        <span className="truncate font-semibold max-md:line-clamp-2 max-md:text-base max-md:leading-snug max-md:whitespace-normal"><bdi>{r.name}</bdi></span>
        <span className="num text-xs text-muted-foreground">{formatWhen(r.createdAt)}</span>
        <span className="col-span-2 truncate text-[0.8125rem] text-muted-foreground"><Code>{r.id}</Code> · {supplierOf(r, suppliers) ? <><bdi>{supplierOf(r, suppliers)}</bdi> · </> : null}<bdi>{r.qty} {r.unit}</bdi></span>
        <span className="col-span-2 mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 max-md:mt-2 max-md:gap-y-2.5">
          <ReceiptStatus state={st} pill={phone} /><Tags receipt={r} />
          {st === "testing" && lab ? <span className="inline-flex items-center gap-2.5 max-md:order-last max-md:flex max-md:basis-full"><TestBar receipt={r} wide={phone} /><span className="num text-xs text-muted-foreground"><bdi>{ev.filled}/{ev.total}</bdi></span></span> : null}
          {(st === "take" || st === "testing" || (user.id === "chem" && (st === "trials" || st === "decision"))) && (r.taken ? r.chemist !== user.name : true) ? <span className="text-xs text-muted-foreground"><bdi>{r.taken ? r.chemist : r.assigned?.to.join(", ")}</bdi></span> : null}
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
  const label = (k: QueueTab) => (k === "todo" || k === "other" ? t(`q.${k}.${user.id}`) : t("q." + k));
  const emptyKey = tab === "todo" ? `q.empty.todo.${user.id}` : "q.empty." + tab;
  return (
    <>
      <div className="flex-none px-3 pt-3 pb-2 max-md:px-0 max-md:pt-1 max-md:pb-3">
        {/* narrow list: the three names and two counts share one line */}
        <Segmented name="qtab" size="sm" label={t("q.filter")} value={tab} onChange={onTab} className="w-full flex-nowrap *:flex-auto [&>label>span]:gap-1 [&>label>span]:px-1.5"
          options={tabs.map((k) => ({ value: k, id: `qtab-${k}`, label: <>{label(k)}{k === "todo" || k === "other" ? <Count alert={k === "todo" && user.id === "mgr" && queues[k].length > 0}>{queues[k].length}</Count> : null}</> }))} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 max-md:px-0.5 max-md:pb-24">
        {rows.length ? <ul aria-label={t("q.list")} className="flex flex-col gap-0.5 max-md:gap-2.5">{rows.map((r) => <QueueRow key={r.id} receipt={r} active={r.id === openId} />)}</ul>
          : <p className="px-4 py-8 text-center text-muted-foreground">{t(emptyKey)}</p>}
      </div>
    </>
  );
}
