/* The frame inside a system: a rail with that system's pages, a top bar, and the page itself. */
import { Archive, ChartColumn, FlaskConical, House, Inbox, Layers, Plus, type LucideIcon } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { useDevelopments, useProjects, useReceipts } from "@/api/hooks";
import { Alerts, LanguageMenu, SearchButton, UserMenu } from "@/app/chrome";
import { useSession, type ModuleId } from "@/app/session";
import { Count, Logo } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { waitingCounts } from "@/domain/queues";
import { cn } from "@/lib/utils";

const moduleOfPath = (path: string): ModuleId | null => (path.startsWith("/raw") ? "raw" : path.startsWith("/existing") ? "existing" : path.startsWith("/new") ? "new" : null);

/** The system the person is in. The archive is shared, so it keeps the system they came from. */
function useModule(): ModuleId {
  const { pathname } = useLocation();
  const [last, setLast] = useState<ModuleId>(() => moduleOfPath(pathname) ?? "raw");
  const here = moduleOfPath(pathname);
  if (here && here !== last) setLast(here); // remember it while rendering; no effect needed
  return here ?? last;
}

export function SimTag() {
  const { t } = useTranslation();
  return <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground"><i className="size-1.5 rounded-full bg-warn-mark" />{t("sim.tag")}</p>;
}

export function AppShell() {
  const { t } = useTranslation(), { user } = useSession(), module = useModule(), { pathname } = useLocation();
  const { data: receipts = [] } = useReceipts(), { data: developments = [] } = useDevelopments(), { data: projects = [] } = useProjects();
  const todo = waitingCounts(user.id, user.name, receipts, developments, projects).raw;
  const main = useRef<HTMLElement>(null);
  // after moving to another page, reading starts at its content; opening a record inside a page leaves the focus where it is
  const page = pathname.split("/").slice(0, pathname.startsWith("/raw") ? 3 : 2).join("/");
  useEffect(() => { main.current?.focus({ preventScroll: true }); }, [page]);

  const items: { to: string; icon: LucideIcon; label: string; end?: boolean; count?: number }[] = [{ to: "/", icon: House, label: t("nav.home"), end: true }];
  if (module === "raw") {
    items.push({ to: "/raw/work", icon: Inbox, label: t("nav.work"), count: todo });
    if (user.id === "mgr") items.push({ to: "/raw/materials", icon: FlaskConical, label: t("nav.materials") });
    items.push({ to: "/raw/reports", icon: ChartColumn, label: t("nav.reports") });
  } else items.push({ to: module === "existing" ? "/existing" : "/new", icon: Layers, label: t("nav.files") });
  items.push({ to: "/archive", icon: Archive, label: t("nav.register") });

  return (
    <div className="grid h-full grid-cols-[236px_minmax(0,1fr)]">
      <aside className="flex min-h-0 flex-col gap-5 overflow-y-auto px-3.5 py-5">
        <Link to="/" aria-label={t("nav.home")} title={t("nav.home")} className="mx-auto rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><Logo /></Link>
        {user.id === "wh" && module === "raw" ? (
          <Button asChild className="h-13 rounded-full text-base shadow-[0_6px_16px_-8px_var(--primary)]"><Link to="/raw/work/new"><Plus aria-hidden className="size-5" />{t("act.new")}</Link></Button>
        ) : null}
        <nav aria-label={t("nav.main")} className="flex flex-col gap-1">
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} title={n.label}
              className={({ isActive }) => cn("flex min-h-11 items-center gap-3 rounded-full px-4 font-medium text-ink-2 outline-none hover:bg-card focus-visible:ring-3 focus-visible:ring-ring/50", isActive && "bg-card font-semibold text-primary-text shadow-panel")}>
              <n.icon aria-hidden className="size-5" /><span className="min-w-0 flex-1 truncate">{n.label}</span>
              {n.count ? <Count alert={user.id === "mgr"}>{n.count}</Count> : null}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-2"><UserMenu className="w-full" /><SimTag /></div>
      </aside>
      <div className="flex min-h-0 min-w-0 flex-col pe-3.5 pb-3.5">
        <header className="flex h-[68px] flex-none items-center gap-3 ps-1.5">
          <h1 className="text-xl font-bold whitespace-nowrap">{t("mod." + module)}</h1>
          <SearchButton />
          <div className="flex items-center gap-1.5"><Alerts /><LanguageMenu /></div>
        </header>
        <main ref={main} id="content" tabIndex={-1} className="flex min-h-0 flex-1 outline-none"><Suspense fallback={<div aria-busy="true" className="flex-1 rounded-[18px] bg-card/60" />}><Outlet /></Suspense></main>
      </div>
    </div>
  );
}

/* Two layouts every page chooses from. */

/** A list on one side and the open item on the other. */
export function SplitLayout({ list, listLabel, children }: { list: React.ReactNode; listLabel: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[316px_minmax(0,1fr)] gap-3.5">
      <section aria-label={listLabel} className="flex min-h-0 flex-col overflow-hidden rounded-[18px] bg-card shadow-panel">{list}</section>
      <div className="@container/detail flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[18px] bg-card shadow-panel">{children}</div>
    </div>
  );
}

/** A full-width page that scrolls: a heading on the canvas, then white cards. */
export function PageLayout({ title, text, actions, children }: { title: string; text?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-0 flex-1 overflow-auto">
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-end gap-4 px-2 pt-2">
          <div><h2 className="text-[1.625rem] font-bold">{title}</h2>{text ? <p className="text-muted-foreground">{text}</p> : null}</div>
          {actions ? <div className="ms-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
        {children}
      </div>
    </div>
  );
}

/** A white card on the canvas, for full-width pages. */
export const Card = ({ className, ...props }: React.ComponentProps<"section">) => <section className={cn("rounded-[18px] bg-card shadow-panel", className)} {...props} />;
