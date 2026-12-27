/* The frame inside a system: a rail with that system's pages, a top bar, and the page itself. */
import { Archive, ArrowLeft, ChartColumn, FlaskConical, House, Inbox, Layers, ListChecks, Plus, TestTubes, type LucideIcon } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { dataset } from "@/api/dataset";
import { useDevelopments, useProjects, useReceipts } from "@/api/hooks";
import { Alerts, LanguageMenu, SearchButton, UserMenu } from "@/app/chrome";
import { useSession, type ModuleId } from "@/app/session";
import { Count, Logo } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { seesResults, waitingCounts } from "@/domain/queues";
import { useIsCompact, useIsNarrow, useIsPhone } from "@/lib/use-screen";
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

/** Said by the browser-only demo alone: with a server the data is the lab's own. */
export function SimTag() {
  const { t } = useTranslation(), { people } = useSession();
  if (!people.length) return null;
  // the lab's own list is not simulated; what matters there is that what is entered stays in this one browser
  return <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground"><i className="size-1.5 rounded-full bg-warn-mark" />{t(dataset === "lab" ? "sim.tag.lab" : "sim.tag")}</p>;
}

/** An open record: on a small screen it fills the page, and the top bar leads back to its list. */
const listOf = (path: string) => /^\/(raw\/(work|materials|samples)|existing|new)\/[^/]+$/.exec(path) ? path.replace(/\/[^/]+$/, "") : null;

interface NavItem { to: string; icon: LucideIcon; label: string; /** for the phone's tab bar, where a long name would be cut */ short?: string; end?: boolean; count?: number; /** left out of the phone's tab bar, where there is no room for it */ deskOnly?: boolean }
const ring = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/** The pages of one system, for the person who is signed in. */
function useNavItems(module: ModuleId): NavItem[] {
  const { t } = useTranslation(), { user } = useSession();
  const { data: receipts = [] } = useReceipts(), { data: developments = [] } = useDevelopments(), { data: projects = [] } = useProjects();
  const todo = waitingCounts(user.id, user.name, receipts, developments, projects).raw;
  const items: NavItem[] = [{ to: "/", icon: House, label: t("nav.home"), end: true }];
  if (module === "raw") {
    items.push({ to: "/raw/work", icon: Inbox, label: t("nav.work"), count: todo });
    // the lab manager already has six tabs on a phone: there the list opens from the register form
    if (user.id === "wh" || user.id === "mgr") items.push({ to: "/raw/expected", icon: ListChecks, label: t("nav.expected"), short: t("nav.expected.short"), deskOnly: user.id === "mgr" });
    // what reaches the lab directly, outside any delivery: the lab's own entry
    if (seesResults(user.id)) items.push({ to: "/raw/samples", icon: TestTubes, label: t("nav.samples"), short: t("nav.samples.short") });
    if (user.id === "mgr") items.push({ to: "/raw/materials", icon: FlaskConical, label: t("nav.materials") });
    items.push({ to: "/raw/reports", icon: ChartColumn, label: t("nav.reports") });
  } else items.push({ to: module === "existing" ? "/existing" : "/new", icon: Layers, label: t("nav.files") });
  // the archive is the lab's own
  if (seesResults(user.id)) items.push({ to: "/archive", icon: Archive, label: t("nav.register") });
  return items;
}
const canRegister = (role: string, module: ModuleId) => (role === "wh" || role === "mgr") && module === "raw";

/** A phone: the pages sit under the thumb, on the home screen too. Registering starts from a round button on the work list. */
export function PhoneTabs({ module = "raw" }: { module?: ModuleId }) {
  const { t } = useTranslation(), { user } = useSession(), { pathname } = useLocation();
  const items = useNavItems(module).filter((n) => !n.deskOnly);
  // the lab manager has six pages: the names get a little smaller so that all six stay readable
  const many = items.length > 5;
  return (
    <nav aria-label={t("nav.main")} className={cn("relative flex flex-none items-stretch border-t border-border bg-card pb-[env(safe-area-inset-bottom)]", many ? "px-0" : "px-1")}>
      {canRegister(user.id, module) && pathname === "/raw/work" ? (
        <Link to="/raw/work/new" aria-label={t("act.new")} title={t("act.new")} className={cn("absolute end-4 bottom-full mb-4 grid size-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_10px_24px_-8px_var(--primary)]", ring)}><Plus aria-hidden className="size-6" /></Link>
      ) : null}
      {items.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.end}
          className={({ isActive }) => cn("group relative flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl leading-tight font-medium text-ink-2", many ? "px-0 text-[10px] ltr:tracking-tight" : "px-1 text-[11px]", ring, isActive && "font-semibold text-primary-text")}>
          <span className="relative grid h-7 w-12 place-items-center rounded-full group-aria-[current=page]:bg-primary-soft">
            <n.icon aria-hidden className="size-5" />
            {n.count ? <span className="absolute -end-1.5 -top-1"><Count alert={user.id === "mgr"}>{n.count}</Count></span> : null}
          </span>
          <span className="max-w-full truncate">{n.short ?? n.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export function AppShell() {
  const { t } = useTranslation(), { user } = useSession(), module = useModule(), { pathname } = useLocation();
  const items = useNavItems(module);
  const phone = useIsPhone(), narrow = useIsNarrow(), compact = useIsCompact();
  const main = useRef<HTMLElement>(null);
  // after moving to another page, reading starts at its content; opening a record inside a page leaves the focus where it is
  const page = pathname.split("/").slice(0, pathname.startsWith("/raw") ? 3 : 2).join("/");
  // on a narrow screen the list and the record replace each other, so opening or leaving a record is a move too
  const place = narrow ? pathname : page;
  useEffect(() => { main.current?.focus({ preventScroll: true }); }, [place]);

  const registers = canRegister(user.id, module);
  const back = narrow ? listOf(pathname) : null;
  // a phone: the open record is the screen itself, from edge to edge, down to its own button
  const full = phone && !!back;

  return (
    <div className="flex h-full flex-col md:grid md:grid-cols-[84px_minmax(0,1fr)] xl:grid-cols-[236px_minmax(0,1fr)]">
      {phone ? null : (
        <aside className="flex min-h-0 flex-col gap-5 overflow-y-auto px-1.5 py-4 xl:px-3.5 xl:py-5">
          <Link to="/" aria-label={t("nav.home")} title={t("nav.home")} className={cn("mx-auto rounded-xl max-xl:hidden", ring)}><Logo /></Link>
          {registers ? (
            <Button asChild className="h-13 rounded-full text-base shadow-[0_6px_16px_-8px_var(--primary)] max-xl:mx-auto max-xl:size-12 max-xl:p-0">
              <Link to="/raw/work/new" title={t("act.new")}><Plus aria-hidden className="size-5" /><span className="max-xl:sr-only">{t("act.new")}</span></Link>
            </Button>
          ) : null}
          <nav aria-label={t("nav.main")} className="flex flex-col gap-1">
            {items.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.end} title={n.label}
                className={({ isActive }) => cn("relative flex min-h-11 items-center gap-3 rounded-full px-4 font-medium text-ink-2 hover:bg-card max-xl:flex-col max-xl:justify-center max-xl:gap-0.5 max-xl:rounded-2xl max-xl:px-0.5 max-xl:py-2 max-xl:text-[11px] max-xl:leading-tight", ring, isActive && "bg-card font-semibold text-primary-text shadow-panel")}>
                <n.icon aria-hidden className="size-5" />
                {/* the narrow rail of a tablet takes the short name, like the phone's tabs */}
                <span className="min-w-0 flex-1 truncate max-xl:max-w-full max-xl:flex-none">{compact && n.short ? n.short : n.label}</span>
                {n.count ? <span className="max-xl:absolute max-xl:end-2.5 max-xl:top-1"><Count alert={user.id === "mgr"}>{n.count}</Count></span> : null}
              </NavLink>
            ))}
          </nav>
          {compact ? null : <div className="mt-auto flex flex-col gap-2"><UserMenu className="w-full" /><SimTag /></div>}
        </aside>
      )}
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col px-2 pb-2 md:ps-0 md:pe-3.5 md:pb-3.5", full && "px-0 pb-0")}>
        <header className={cn("flex h-14 flex-none items-center gap-2 ps-1.5 md:h-[68px] md:gap-3", full && "ps-3.5 pe-2")}>
          {back ? <Button asChild variant="ghost" size="icon" className="size-10 rounded-full bg-card text-ink-2 shadow-panel max-md:size-11"><Link to={back} aria-label={t("nav.back")} title={t("nav.back")}><ArrowLeft aria-hidden className="rtl:-scale-x-100" /></Link></Button> : null}
          <h1 className="truncate text-lg font-bold max-md:flex-1 md:min-w-0 md:text-xl lg:flex-none">{t("mod." + module)}</h1>
          {/* search belongs to the lists; inside a record on a phone its room goes to the title */}
          {full ? null : <SearchButton />}
          {/* a phone has room for three buttons: language and theme move into the person's menu */}
          <div className="flex flex-none items-center gap-1.5"><Alerts />{phone ? null : <LanguageMenu />}{compact ? <UserMenu side="bottom" compact settings={phone} /> : null}</div>
        </header>
        <main ref={main} id="content" tabIndex={-1} className="flex min-h-0 flex-1 outline-none"><Suspense fallback={<div aria-busy="true" className="flex-1 rounded-[18px] bg-card/60" />}><Outlet /></Suspense></main>
      </div>
      {/* inside an open record the tabs give their room to the record's own button */}
      {phone && !back ? <PhoneTabs module={module} /> : null}
    </div>
  );
}

/* Two layouts every page chooses from. */

/** On a small screen the open item scrolls as one page, and its bar of actions stays at the bottom. */
export const paneBody = "min-h-0 flex-1 overflow-y-auto max-lg:flex-[1_0_auto] max-lg:overflow-visible";
export const paneBar = "max-lg:sticky max-lg:bottom-0 max-lg:z-10 max-lg:bg-card max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-md:shadow-[0_-10px_24px_-18px_rgb(20_24_40/0.45)]";
/** On a phone a list has no panel of its own: each of its items is a card on the canvas. */
export const listCard = "max-md:rounded-2xl max-md:bg-card max-md:shadow-panel";

/** A list on one side and the open item on the other. Where both do not fit, the list alone, or the item alone when `open`.
    On a phone the list sits on the canvas as cards, and the open item fills the screen. */
export function SplitLayout({ list, listLabel, open, children }: { list: React.ReactNode; listLabel: string; /** an item is open */ open: boolean; children: React.ReactNode }) {
  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3.5 lg:grid-cols-[316px_minmax(0,1fr)]">
      <section aria-label={listLabel} className={cn("flex min-h-0 flex-col overflow-hidden rounded-[18px] bg-card shadow-panel max-md:rounded-none max-md:bg-transparent max-md:shadow-none", open && "max-lg:hidden")}>{list}</section>
      <div className={cn("@container/detail flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[18px] bg-card shadow-panel max-lg:scroll-pb-32 max-lg:overflow-y-auto max-md:rounded-t-[22px] max-md:rounded-b-none", !open && "max-lg:hidden")}>{children}</div>
    </div>
  );
}

/** A full-width page that scrolls: a heading on the canvas, then white cards. */
export function PageLayout({ title, text, actions, children }: { title: string; text?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-0 flex-1 overflow-auto">
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 px-2 pt-1 md:pt-2">
          <div><h2 className="text-[1.375rem] font-bold md:text-[1.625rem]">{title}</h2>{text ? <p className="text-muted-foreground">{text}</p> : null}</div>
          {actions ? <div className="ms-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
        {children}
      </div>
    </div>
  );
}

/** A white card on the canvas, for full-width pages. */
export const Card = ({ className, ...props }: React.ComponentProps<"section">) => <section className={cn("rounded-[18px] bg-card shadow-panel", className)} {...props} />;
