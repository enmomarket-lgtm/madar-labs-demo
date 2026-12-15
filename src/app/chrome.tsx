/* The pieces of the frame that appear on every page: alerts, language and theme, the person, search. */
import { Bell, Check, ClipboardCheck, FileText, FlaskConical, Globe, Layers, Moon, RotateCw, Search, Send, Sun, Tag, TestTube, TriangleAlert, User, Users } from "lucide-react";
import { lazy, Suspense, useMemo, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { LIVE } from "@/api/client";
import { useArchive, useMarkNoticeRead, useMaterials, useNotices, useReceipts } from "@/api/hooks";
import { PEOPLE, ROLE_ORDER } from "@/api/seed";
import { useSession, type ModuleId } from "@/app/session";
import { Code, PersonAvatar } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { blankFilter, DEFAULT_SORT, KINDS } from "@/domain/archive";
import { buildQueues, modulesFor, sortQueue } from "@/domain/queues";
import type { NoticeKind, RoleId } from "@/domain/types";
import { LANGS, type Lang } from "@/i18n";
import { formatStamp } from "@/lib/format";
import { useDebounced } from "@/lib/use-debounced";
import { useIsNarrow } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

export const MODULE_HOME: Record<ModuleId, string> = { raw: "/raw/work", existing: "/existing", new: "/new" };
const roundBtn = "size-10 rounded-full bg-card text-ink-2 shadow-panel hover:bg-card hover:text-foreground max-md:size-11";

const NOTICE_ICON: Record<NoticeKind, typeof Bell> = { fail: TriangleAlert, remarks: TriangleAlert, corrected: Check, accepted: Check, check: ClipboardCheck, distribute: Users, assigned: TestTube, resample: RotateCw, retest: RotateCw, informed: Send };
// with a server, the menu under the name is the account's own: loaded apart, the demo never needs it
const AccountMenu = lazy(() => import("@/features/account/account-menu").then((m) => ({ default: m.AccountMenu })));

export function Alerts() {
  const { t } = useTranslation(), navigate = useNavigate();
  const { data: notices = [] } = useNotices(), { data: receipts = [] } = useReceipts();
  const read = useMarkNoticeRead();
  const [open, setOpen] = useState(false);
  const unread = notices.filter((n) => !n.read).length;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className={cn(roundBtn, "relative")} aria-label={unread ? t("top.alertsN", { n: unread }) : t("top.alerts")} title={t("top.alerts")}>
          <Bell aria-hidden />
          {unread ? <span aria-hidden className="num absolute -end-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full border-2 border-card bg-bad px-1 text-[10px] font-bold text-white">{unread}</span> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(20rem,calc(100vw-1rem))] p-0">
        <h2 className="border-b px-4 py-2.5 text-sm font-semibold">{t("top.alerts")}</h2>
        {notices.length ? (
          <ul className="max-h-80 overflow-auto p-1.5">
            {notices.slice(0, 6).map((n) => {
              const Icon = NOTICE_ICON[n.kind], r = receipts.find((x) => x.id === n.rid);
              // the warehouse and Purchasing are told the outcome itself: accepted, accepted with a concession, or rejected
              const outcome = n.kind === "informed" ? String(n.args.value) : "";
              const good = n.kind === "corrected" || n.kind === "accepted" || (!!outcome && outcome !== "rejected"), bad = n.kind === "fail" || n.kind === "remarks" || outcome === "rejected";
              const key = outcome ? "alerts.informed." + outcome : n.kind === "fail" && n.args.test === "trials" ? "alerts.failTrials" : "alerts." + n.kind;
              return (
                <li key={n.id}>
                  <button type="button" className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-start hover:bg-muted" onClick={() => { read.mutate(n.id); setOpen(false); void navigate(`/raw/work/${n.rid}`); }}>
                    <Icon aria-hidden className={cn("mt-0.5 size-4.5 shrink-0", good ? "text-ok" : bad ? "text-bad" : "text-primary-text")} />
                    <span className="min-w-0 flex-1">
                      <b className="block font-semibold"><bdi>{r?.name ?? n.name ?? n.rid}</bdi></b>
                      <span>{t(key, n.args)}</span>
                      {n.args.why ? <span className="block text-ink-2"><bdi>{n.args.why}</bdi></span> : null}
                      <small className="block text-xs text-muted-foreground"><Code>{n.rid}</Code> · {formatStamp(n.t)}</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : <p className="px-4 py-6 text-center text-muted-foreground">{t("alerts.none")}</p>}
      </PopoverContent>
    </Popover>
  );
}

/** Language and appearance: the items of a menu. */
function Settings() {
  const { t } = useTranslation();
  const { lang, setLang, theme, setTheme } = useSession();
  return (
    <>
      <DropdownMenuRadioGroup value={lang} onValueChange={(v) => setLang(v as Lang)}>
        {LANGS.map((l) => <DropdownMenuRadioItem key={l.id} value={l.id} lang={l.id}>{l.label}</DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
      <DropdownMenuSeparator />
      <DropdownMenuCheckboxItem checked={theme === "dark"} onCheckedChange={(on) => setTheme(on ? "dark" : "light")}>
        {theme === "dark" ? <Moon aria-hidden /> : <Sun aria-hidden />}{t("top.theme")}
      </DropdownMenuCheckboxItem>
    </>
  );
}

export function LanguageMenu() {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={roundBtn} aria-label={t("top.lang")} title={t("top.lang")}><Globe aria-hidden /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44"><Settings /></DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Changing the demo person. Inside the raw-materials system they land on the first thing that waits for them. */
function useSwitchUser() {
  const { t } = useTranslation(), navigate = useNavigate(), { pathname } = useLocation();
  const { setUser } = useSession(), { data: receipts = [] } = useReceipts();
  const narrow = useIsNarrow();
  return (id: RoleId) => {
    const person = PEOPLE[id];
    setUser(id);
    toast(t("toast.viewAs", { name: person.name }), { id: "user" });
    // a record or a list that belonged to someone else makes no sense for the next person
    if (pathname.startsWith("/raw")) {
      const first = sortQueue("todo", buildQueues(receipts, id, person.name).todo)[0];
      // where the list and the record do not fit side by side, the list comes first
      void navigate(first && !narrow ? `/raw/work/${first.id}` : "/raw/work");
    }
  };
}

type MenuProps = { side?: "top" | "bottom"; /** the picture only, for narrow bars */ compact?: boolean; /** language and theme too, where the bar has no room for their own button */ settings?: boolean; className?: string };

/** The person, as the button that opens their menu. */
function PersonButton({ compact, className, ...props }: { compact?: boolean } & ComponentProps<"button">) {
  const { t } = useTranslation(), { user } = useSession();
  return (
    <button type="button" {...props} className={cn("flex items-center gap-2.5 rounded-full bg-card text-start shadow-panel outline-none focus-visible:ring-3 focus-visible:ring-ring/50", compact ? "size-10 justify-center max-md:size-11" : "py-2 ps-2.5 pe-4", className)}>
      <PersonAvatar initials={user.initials} />
      <span className={compact ? "sr-only" : "min-w-0 flex-1 leading-tight"}><bdi className="block truncate font-medium">{user.name}</bdi><span className="block truncate text-xs text-muted-foreground">{t("role." + user.role)}</span></span>
    </button>
  );
}

/** Demo only: one of six invented people, changed from this menu. */
function DemoUserMenu({ side = "top", compact, settings, className }: MenuProps) {
  const { t } = useTranslation(), { user } = useSession(), switchUser = useSwitchUser();
  const choose = (id: string) => switchUser(id as RoleId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><PersonButton compact={compact} className={className} title={t("user.switch")} /></DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={compact ? "end" : "start"} className="max-h-[min(34rem,var(--radix-dropdown-menu-content-available-height))] min-w-64 overflow-y-auto">
        <DropdownMenuLabel>{t("user.switch")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={user.id} onValueChange={choose}>
          {ROLE_ORDER.map((id) => { const p = PEOPLE[id]; return (
            <DropdownMenuRadioItem key={id} value={id} data-user={id} className="gap-2.5 py-1.5">
              <PersonAvatar initials={p.initials} className="size-7" />
              <span className="leading-tight"><bdi className="block">{p.name}</bdi><small className="text-xs text-muted-foreground">{t("role." + p.role)}</small></span>
            </DropdownMenuRadioItem>
          ); })}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("user.demoNote")}</p>
        {settings ? <><DropdownMenuSeparator /><DropdownMenuLabel>{t("top.lang")}</DropdownMenuLabel><Settings /></> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The person using the product. With a server: their account, password and the way out. In the demo: a way to become someone else. */
export function UserMenu(props: MenuProps) {
  const { t } = useTranslation();
  if (!LIVE) return <DemoUserMenu {...props} />;
  const button = <PersonButton compact={props.compact} className={props.className} />;
  return (
    <Suspense fallback={button}>
      <AccountMenu side={props.side} align={props.compact ? "end" : "start"} trigger={button}>
        {props.settings ? <><DropdownMenuSeparator /><DropdownMenuLabel>{t("top.lang")}</DropdownMenuLabel><Settings /></> : null}
      </AccountMenu>
    </Suspense>
  );
}

export function SearchButton() {
  const { t } = useTranslation(), navigate = useNavigate();
  const { user, lang, setLang } = useSession(), switchUser = useSwitchUser();
  const [open, setOpen] = useState(false), [q, setQ] = useState("");
  const { data: materials = [] } = useMaterials();
  const go = (run: () => void) => { setOpen(false); setQ(""); run(); };
  // Every receipt can be found here, however old: the question goes to where the records are kept, once the person pauses.
  const asked = useDebounced(q.trim(), LIVE ? 200 : 0);
  const question = useMemo(() => ({ filter: { ...blankFilter(), module: "raw" as const, q: asked }, since: 0, sort: DEFAULT_SORT, kinds: [...KINDS], limit: 6 }), [asked]);
  const found = useArchive(question, open && !!asked);
  const hits = useMemo(() => (asked && q.trim() ? found.data?.rows ?? [] : []).flatMap((r) => (r.kind === "raw" ? [{ r, sub: `${r.id} · ${r.lot} · ${r.supplier} · ${t("state." + r.state)}` }] : [])), [asked, q, found.data, t]);
  const pages: { id: string; icon: typeof Bell; label: string; to: string }[] = [
    { id: "home", icon: Layers, label: t("nav.home"), to: "/" },
    ...modulesFor(user.id).map((m) => ({ id: m, icon: m === "raw" ? FlaskConical : Layers, label: t("mod." + m), to: MODULE_HOME[m] })),
    { id: "reports", icon: FileText, label: t("nav.reports"), to: "/raw/reports" },
    { id: "archive", icon: FileText, label: t("nav.register"), to: "/archive" },
    { id: "labels", icon: Tag, label: t("nav.labels"), to: "/labels" },
  ];
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t("search.open")} title={t("search.open")} className="flex items-center gap-2 rounded-full bg-card text-start text-muted-foreground shadow-panel outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:size-11 max-md:flex-none max-md:justify-center max-md:text-ink-2 md:mx-auto md:h-10.5 md:w-[min(420px,100%)] md:px-4.5">
        <Search aria-hidden className="size-4.5" /><span className="truncate max-md:sr-only">{t("search.open")}</span>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen} title={t("pl.label")} description={t("pl.ph")}>
        <CommandInput placeholder={t("pl.ph")} value={q} onValueChange={setQ} id="palette-q" />
        <CommandList>
          <CommandEmpty>{t("pl.none")}</CommandEmpty>
          {hits.length ? (
            <CommandGroup heading={t("pl.receipts")}>
              {hits.map(({ r, sub }) => (
                <CommandItem key={r.id} value={`${r.id} ${r.name} ${r.lot} ${sub}`} onSelect={() => go(() => void navigate(`/raw/work/${r.id}`))}>
                  <FileText aria-hidden /><span><bdi>{r.name}</bdi><span className="block text-xs text-muted-foreground"><bdi>{sub}</bdi></span></span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {user.id === "mgr" && q.trim() ? (
            <CommandGroup heading={t("pl.materials")}>
              {materials.slice(0, 20).map((m) => (
                <CommandItem key={m.id} value={`${m.name} ${m.code}`} onSelect={() => go(() => void navigate(`/raw/materials/${m.id}`))}>
                  <FlaskConical aria-hidden /><span><bdi>{m.name}</bdi><span className="block text-xs text-muted-foreground"><Code>{m.code}</Code></span></span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          <CommandGroup heading={t("pl.actions")}>
            {pages.map((p) => <CommandItem key={p.id} value={p.label} onSelect={() => go(() => void navigate(p.to))}><p.icon aria-hidden />{t("pl.goto", { page: p.label })}</CommandItem>)}
            {LIVE ? null : ROLE_ORDER.filter((id) => id !== user.id).map((id) => <CommandItem key={id} value={`${PEOPLE[id].name} ${t("role." + PEOPLE[id].role)}`} onSelect={() => go(() => switchUser(id))}><User aria-hidden />{t("pl.as", { name: PEOPLE[id].name, role: t("role." + PEOPLE[id].role) })}</CommandItem>)}
            {LANGS.filter((l) => l.id !== lang).map((l) => <CommandItem key={l.id} value={l.label} onSelect={() => go(() => setLang(l.id))}><Globe aria-hidden />{t("pl.lang", { l: l.label })}</CommandItem>)}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
