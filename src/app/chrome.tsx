/* The pieces of the frame that appear on every page: alerts, language and theme, the demo user, search. */
import { BadgeCheck, Bell, Building2, Check, ClipboardCheck, FileText, FlaskConical, Globe, Layers, ListChecks, LogOut, Moon, RotateCw, Search, Sun, Tag, TestTube, TestTubes, TriangleAlert, User, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { useSignOut } from "@/api/auth";
import { dataset, showDataset, type Dataset } from "@/api/dataset";
import { useMarkNoticeRead, useMaterials, useNotices, useReceipts, useSuppliers } from "@/api/hooks";
import { useSession, type ModuleId } from "@/app/session";
import { Code, PersonAvatar } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { buildQueues, seesResults, shownState, sortQueue } from "@/domain/queues";
import { supplierOf } from "@/domain/rules";
import type { NoticeKind, Person } from "@/domain/types";
import "@/features/account/strings";
import { LANGS, type Lang } from "@/i18n";
import { formatStamp, normalize, resultWord } from "@/lib/format";
import { useIsNarrow } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

export const MODULE_HOME: Record<ModuleId, string> = { raw: "/raw/work", existing: "/existing", new: "/new" };
const roundBtn = "size-10 rounded-full bg-card text-ink-2 shadow-panel hover:bg-card hover:text-foreground max-md:size-11";

const NOTICE_ICON: Record<NoticeKind, typeof Bell> = { fail: TriangleAlert, remarks: TriangleAlert, corrected: Check, approval: BadgeCheck, triage: TestTubes, uncoded: Tag, newSupplier: Building2, otherSupplier: Building2, noSupplier: Building2, sampleReady: TestTube, whAccepted: Check, whRejected: X, check: ClipboardCheck, distribute: Users, assigned: TestTube, resample: RotateCw, retest: RotateCw };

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
            {notices.map((n) => {
              const Icon = NOTICE_ICON[n.kind], r = receipts.find((x) => x.id === n.rid);
              const good = n.kind === "corrected" || n.kind === "approval" || n.kind === "whAccepted", bad = n.kind === "fail" || n.kind === "remarks" || n.kind === "whRejected";
              const key = n.kind === "fail" && n.args.test === "trials" ? "alerts.failTrials" : n.kind === "fail" && n.args.value === "nok" ? "alerts.failText" : "alerts." + n.kind;
              return (
                <li key={n.id}>
                  <button type="button" className="flex w-full items-start gap-3 rounded-lg px-2.5 py-2 text-start hover:bg-muted" onClick={() => { read.mutate(n.id); setOpen(false); void navigate(`/raw/work/${n.rid}`); }}>
                    <Icon aria-hidden className={cn("mt-0.5 size-4.5 shrink-0", good ? "text-ok" : bad ? "text-bad" : "text-primary-text")} />
                    <span className="min-w-0 flex-1">
                      <b className="block font-semibold"><bdi>{r ? r.name : n.rid}</bdi></b>
                      <span>{t(key, { ...n.args, value: resultWord(t, String(n.args.value ?? "")) })}</span>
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
  return (person: Person) => {
    setUser(person);
    toast(t("toast.viewAs", { name: person.name }), { id: "user" });
    // a record or a list that belonged to someone else makes no sense for the next person
    if (pathname.startsWith("/raw")) {
      const first = sortQueue("todo", buildQueues(receipts, person.id, person.name).todo)[0];
      // where the list and the record do not fit side by side, the list comes first
      void navigate(first && !narrow ? `/raw/work/${first.id}` : "/raw/work");
    }
  };
}

/** Who is using the program. In the browser-only demo: one of its people, changed here. Where there are accounts: the way out. */
export function UserMenu({ side = "top", compact, settings, className }: { side?: "top" | "bottom"; /** the picture only, for narrow bars */ compact?: boolean; /** language and theme too, where the bar has no room for their own button */ settings?: boolean; className?: string }) {
  const { t } = useTranslation(), { user, people } = useSession(), switchUser = useSwitchUser();
  const signOut = useSignOut(), demo = people.length > 0;
  const choose = (id: string) => { const person = people.find((p) => p.id === id); if (person) switchUser(person); };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" title={demo ? t("user.switch") : user.name} className={cn("flex items-center gap-2.5 rounded-full bg-card text-start shadow-panel outline-none focus-visible:ring-3 focus-visible:ring-ring/50", compact ? "size-10 justify-center max-md:size-11" : "py-2 ps-2.5 pe-4", className)}>
          <PersonAvatar initials={user.initials} />
          <span className={compact ? "sr-only" : "min-w-0 flex-1 leading-tight"}><bdi className="block font-medium">{user.name}</bdi><span className="block text-xs text-muted-foreground">{t("role." + user.role)}</span></span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={compact ? "end" : "start"} className="max-h-[min(34rem,var(--radix-dropdown-menu-content-available-height))] min-w-64 overflow-y-auto">
        {demo ? (
          <>
            <DropdownMenuLabel>{t("user.switch")}</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={user.id} onValueChange={choose}>
              {people.map((p) => (
                <DropdownMenuRadioItem key={p.id} value={p.id} data-user={p.id} className="gap-2.5 py-1.5">
                  <PersonAvatar initials={p.initials} className="size-7" />
                  <span className="leading-tight"><bdi className="block">{p.name}</bdi><small className="text-xs text-muted-foreground">{t("role." + p.role)}</small></span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("user.demoNote")}</p>
            {dataset ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t("data.title")}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={dataset} onValueChange={(next) => { if (next !== dataset) showDataset(next as Dataset); }}>
                  <DropdownMenuRadioItem value="lab" data-set="lab">{t("data.lab")}</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="demo" data-set="demo">{t("data.demo")}</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </>
            ) : null}
          </>
        ) : (
          // signed out on this screen only once the server has ended the session; if it did not, the person is told they are still in
          <DropdownMenuItem disabled={signOut.isPending} onSelect={() => signOut.mutate(undefined, { onError: () => toast.error(t("acc.out.failed"), { id: "failed" }) })}><LogOut aria-hidden className="rtl:-scale-x-100" />{t("acc.menu.out")}</DropdownMenuItem>
        )}
        {settings ? <><DropdownMenuSeparator /><DropdownMenuLabel>{t("top.lang")}</DropdownMenuLabel><Settings /></> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SearchButton() {
  const { t } = useTranslation(), navigate = useNavigate();
  const { user, people, lang, setLang } = useSession(), switchUser = useSwitchUser();
  const [open, setOpen] = useState(false), [q, setQ] = useState("");
  const { data: receipts = [] } = useReceipts(), { data: materials = [] } = useMaterials(), { data: suppliers = [] } = useSuppliers();
  const go = (run: () => void) => { setOpen(false); setQ(""); run(); };
  const hits = useMemo(() => {
    const n = normalize(q.trim());
    if (!n) return [];
    return receipts.map((r) => {
      const m = materials.find((x) => x.id === r.materialId);
      // the coded name is the lab's own; the others find a delivery by the rest
      return { r, sub: [r.id, r.order, r.trade, r.lot, supplierOf(r, suppliers), r.maker, r.origin].filter(Boolean).join(" · "), find: [m?.code, seesResults(user.id) ? m?.house : ""].filter(Boolean).join(" ") };
    }).filter(({ r, sub, find }) => normalize(`${r.name} ${sub} ${find}`).includes(n)).slice(0, 6).map(({ r, sub, find }) => ({ r, find, sub: `${sub} · ${t("state." + shownState(r, user.id))}` }));
  }, [q, receipts, materials, suppliers, user.id, t]);
  // looked for in every material, then the first twenty shown: cut before the search, a long list hid most of itself
  const found = useMemo(() => {
    const n = normalize(q.trim());
    return n ? materials.filter((m) => normalize(`${m.name} ${m.house} ${m.code} ${Object.values(m.sources).map((x) => x.trade).join(" ")}`).includes(n)).slice(0, 20) : [];
  }, [q, materials]);
  const pages: { id: string; icon: typeof Bell; label: string; to: string }[] = [
    { id: "home", icon: Layers, label: t("nav.home"), to: "/" },
    ...(["raw", "existing", "new"] as const).map((m) => ({ id: m, icon: m === "raw" ? FlaskConical : Layers, label: t("mod." + m), to: MODULE_HOME[m] })),
    ...(user.id === "wh" || user.id === "mgr" ? [{ id: "expected", icon: ListChecks, label: t("nav.expected"), to: "/raw/expected" }] : []),
    { id: "reports", icon: FileText, label: t("nav.reports"), to: "/raw/reports" },
    ...(seesResults(user.id) ? [{ id: "archive", icon: FileText, label: t("nav.register"), to: "/archive" }] : []),
  ];
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t("search.open")} title={t("search.open")} className="flex items-center gap-2 rounded-full bg-card text-start text-muted-foreground shadow-panel outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:size-11 max-md:flex-none max-md:justify-center max-md:text-ink-2 md:mx-auto md:h-10.5 md:min-w-0 md:w-[min(420px,100%)] md:px-4.5">
        <Search aria-hidden className="size-4.5" /><span className="truncate max-md:sr-only">{t("search.open")}</span>
      </button>
      <CommandDialog open={open} onOpenChange={setOpen} title={t("pl.label")} description={t("pl.ph")}>
        <CommandInput placeholder={t("pl.ph")} value={q} onValueChange={setQ} id="palette-q" />
        <CommandList>
          <CommandEmpty>{t("pl.none")}</CommandEmpty>
          {hits.length ? (
            <CommandGroup heading={t("pl.receipts")}>
              {hits.map(({ r, sub, find }) => (
                <CommandItem key={r.id} value={`${r.id} ${r.name} ${r.lot} ${sub} ${find}`} onSelect={() => go(() => void navigate(`/raw/work/${r.id}`))}>
                  <FileText aria-hidden /><span><bdi>{r.name}</bdi><span className="block text-xs text-muted-foreground"><bdi>{sub}</bdi></span></span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {user.id === "mgr" && q.trim() ? (
            <CommandGroup heading={t("pl.materials")}>
              {found.map((m) => (
                <CommandItem key={m.id} value={`${m.name} ${m.house} ${m.code} ${Object.values(m.sources).map((x) => x.trade).join(" ")}`} onSelect={() => go(() => void navigate(`/raw/materials/${m.id}`))}>
                  <FlaskConical aria-hidden /><span><bdi>{m.name}</bdi><span className="block text-xs text-muted-foreground"><Code>{m.code}</Code></span></span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          <CommandGroup heading={t("pl.actions")}>
            {pages.map((p) => <CommandItem key={p.id} value={p.label} onSelect={() => go(() => void navigate(p.to))}><p.icon aria-hidden />{t("pl.goto", { page: p.label })}</CommandItem>)}
            {people.filter((p) => p.id !== user.id).map((p) => <CommandItem key={p.id} value={`${p.name} ${t("role." + p.role)}`} onSelect={() => go(() => switchUser(p))}><User aria-hidden />{t("pl.as", { name: p.name, role: t("role." + p.role) })}</CommandItem>)}
            {LANGS.filter((l) => l.id !== lang).map((l) => <CommandItem key={l.id} value={l.label} onSelect={() => go(() => setLang(l.id))}><Globe aria-hidden />{t("pl.lang", { l: l.label })}</CommandItem>)}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </>
  );
}
