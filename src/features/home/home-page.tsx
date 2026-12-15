/* Home: the first thing anyone sees. Three pictures, one per system, each saying what waits for you.
   On a phone, what waits comes first as one card, and the systems are short rows under it. */
import { Archive, ArrowRight, ChevronRight, Tag } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useDevelopments, useProjects, useReceipts, useSuppliers } from "@/api/hooks";
import { PhoneTabs, SimTag } from "@/app/app-shell";
import { Alerts, LanguageMenu, MODULE_HOME, UserMenu } from "@/app/chrome";
import { useSession, type ModuleId } from "@/app/session";
import { Code, Logo, ReceiptStatus } from "@/components/lab";
import { Skeleton } from "@/components/ui/skeleton";
import { TestBar } from "@/components/test-bar";
import { buildQueues, modulesFor, seesResults, shownState, sortQueue, waitingCounts } from "@/domain/queues";
import { evaluate, isOpen } from "@/domain/rules";
import type { Receipt } from "@/domain/types";
import { useIsPhone } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

const ground = <ellipse cx="160" cy="174" rx="118" ry="9" fill="var(--art-d)" />;
// Drawn for this product. Colours come from the tile, so the pictures follow the theme.
const ART: Record<ModuleId, ReactNode> = {
  raw: <>{ground}
    <rect x="58" y="72" width="76" height="100" rx="11" fill="var(--art-a)" /><rect x="58" y="98" width="76" height="8" fill="var(--art-b)" /><rect x="58" y="138" width="76" height="8" fill="var(--art-b)" /><ellipse cx="96" cy="74" rx="38" ry="8" fill="var(--art-c)" />
    <path d="M176 56h30v9h-5v36l29 53a10 10 0 0 1-9 15h-60a10 10 0 0 1-9-15l29-53V65h-5z" fill="var(--card)" stroke="var(--art-a)" strokeWidth="4" strokeLinejoin="round" />
    <path d="M170 132h42l15 28a4 4 0 0 1-4 6h-64a4 4 0 0 1-4-6z" fill="var(--art-b)" /><circle cx="186" cy="147" r="4" fill="var(--card)" /><circle cx="201" cy="155" r="3" fill="var(--card)" />
    <circle cx="252" cy="72" r="21" fill="var(--ok-mark)" /><path d="m242 72 7 7 13-14" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" /></>,
  existing: <>{ground}
    <rect x="84" y="42" width="26" height="18" rx="4" fill="var(--art-a)" />
    <path d="M68 76a16 16 0 0 1 16-16h26a16 16 0 0 1 16 16v84a11 11 0 0 1-11 11H79a11 11 0 0 1-11-11z" fill="var(--card)" stroke="var(--art-a)" strokeWidth="4" />
    <rect x="80" y="98" width="34" height="42" rx="6" fill="var(--art-b)" />
    <rect x="160" y="122" width="34" height="49" rx="7" fill="var(--art-c)" /><rect x="202" y="98" width="34" height="73" rx="7" fill="var(--art-b)" /><rect x="244" y="70" width="34" height="101" rx="7" fill="var(--art-a)" />
    <path d="M166 104 212 78l22 8 38-34" fill="none" stroke="var(--art-a)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /><path d="M258 50h16v16" fill="none" stroke="var(--art-a)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></>,
  new: <>{ground}
    <rect x="147" y="42" width="26" height="18" rx="4" fill="var(--art-a)" />
    <path d="M130 76a16 16 0 0 1 16-16h28a16 16 0 0 1 16 16v84a11 11 0 0 1-11 11h-38a11 11 0 0 1-11-11z" fill="var(--card)" stroke="var(--art-a)" strokeWidth="4" strokeDasharray="10 8" strokeLinecap="round" />
    <path d="M160 98v40M140 118h40" stroke="var(--art-b)" strokeWidth="7" strokeLinecap="round" />
    <path d="M236 46Q236 70 260 70Q236 70 236 94Q236 70 212 70Q236 70 236 46Z" fill="var(--art-a)" /><path d="M86 92Q86 108 102 108Q86 108 86 124Q86 108 70 108Q86 108 86 92Z" fill="var(--art-b)" /><path d="M246 122Q246 133 257 133Q246 133 246 144Q246 133 235 133Q246 133 246 122Z" fill="var(--art-c)" /></>,
};
const ART_COLOURS: Record<ModuleId, string> = {
  raw: "[--art-bg:#e6ebfb] [--art-a:#2a4cc9] [--art-b:#93a7ee] [--art-c:#c5d0f8] [--art-d:#d3dbf6] dark:[--art-bg:#1c2443] dark:[--art-d:#262f55]",
  existing: "[--art-bg:#e1f1e8] [--art-a:#14794b] [--art-b:#7fc7a3] [--art-c:#b9e0cb] [--art-d:#cfe7da] dark:[--art-bg:#15301f] dark:[--art-d:#1d402b]",
  new: "[--art-bg:#ece6fa] [--art-a:#5c3db4] [--art-b:#a893e4] [--art-c:#cfc3f2] [--art-d:#dcd3f5] dark:[--art-bg:#251f43] dark:[--art-d:#312a57]",
};
const DELAY = ["", "[animation-delay:70ms]", "[animation-delay:140ms]"];

/** The card keeps one height, with or without a bar of tests, and its place is held while the list loads: nothing under it moves. */
const nextBox = "min-h-[12.75rem] rounded-[22px]";

/** A phone: the first thing that waits for this person, with the one button that opens it. */
function NextCard({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { user } = useSession();
  const { data: suppliers = [] } = useSuppliers();
  const ev = evaluate(r), st = shownState(r, user.id);
  const mine = st === "testing" && !!r.taken && r.chemist === user.name;
  return (
    <Link to={`/raw/work/${r.id}`} id="next"
      className={cn(nextBox, "flex flex-col gap-3 bg-card p-4 shadow-[0_1px_2px_rgb(20_24_40/0.05),0_14px_30px_-16px_rgb(20_24_40/0.3)] outline-none focus-visible:ring-3 focus-visible:ring-ring/60")}>
      <span className="flex items-center gap-2"><span className="text-[0.8125rem] font-semibold text-primary-text">{t("hm.next")}</span><span className="ms-auto"><ReceiptStatus state={st} pill /></span></span>
      <span className="flex flex-col gap-0.5">
        <b className="text-lg leading-snug font-bold"><bdi>{r.name}</bdi></b>
        <span className="truncate text-[0.8125rem] text-muted-foreground"><Code>{r.id}</Code> · <bdi>{suppliers.find((s) => s.id === r.supplierId)?.name}</bdi></span>
      </span>
      {st === "testing" && seesResults(user.id) ? <span className="flex items-center gap-3"><TestBar receipt={r} wide /><span className="num text-xs font-medium text-ink-2"><bdi>{ev.filled}/{ev.total}</bdi></span></span> : null}
      <span className="mt-auto flex h-12 flex-none items-center justify-center gap-2 rounded-full bg-primary text-[0.9375rem] font-semibold text-primary-foreground">{t(mine ? "hm.next.continue" : "hm.next.open")}<ArrowRight aria-hidden className="size-4.5 rtl:-scale-x-100" /></span>
    </Link>
  );
}

export function HomePage() {
  const { t } = useTranslation(), { user, lang } = useSession();
  const { data: receipts = [], isPending: loading } = useReceipts(), { data: developments = [] } = useDevelopments(), { data: projects = [] } = useProjects();
  const waiting = waitingCounts(user.id, user.name, receipts, developments, projects);
  const phone = useIsPhone();
  // a receipt that was just finished stays in the list for ten seconds, in case the step is undone: real work comes before it
  const todo = sortQueue("todo", buildQueues(receipts, user.id, user.name).todo);
  const next = todo.find((r) => isOpen(evaluate(r).state)) ?? todo[0];
  const now = new Date(), h = now.getHours();
  const today = new Intl.DateTimeFormat({ ar: "ar-EG-u-nu-latn", fr: "fr-FR", en: "en-GB" }[lang], { weekday: "long", day: "numeric", month: "long" }).format(now);
  return (
    <div className="flex h-full flex-col bg-[radial-gradient(820px_460px_at_88%_-6%,#dfe6fb_0,transparent_62%),radial-gradient(760px_480px_at_6%_104%,#e9e2fa_0,transparent_60%),radial-gradient(700px_400px_at_52%_112%,#dcefe4_0,transparent_60%)] dark:bg-none">
      <header className="flex h-14 flex-none items-center gap-2 px-4 md:h-[68px] md:gap-3 md:px-7">
        <Logo className="max-md:w-[84px]" /><span className="flex-1" />
        <Alerts />{phone ? null : <LanguageMenu />}<UserMenu side="bottom" compact={phone} settings={phone} />
      </header>
      {/* auto margins centre the content and still let it scroll from its top when the screen is short */}
      <main id="content" className="flex min-h-0 flex-1 flex-col overflow-auto px-4 pt-2 pb-6 md:px-7 md:pb-10">
        <div className="flex w-[min(1100px,100%)] flex-col gap-5 md:m-auto md:gap-6.5">
          <div>
            <span className="mb-1 block text-[0.8125rem] font-semibold text-primary-text">{today}</span>
            <h1 className="text-2xl font-bold md:text-[2rem]">{t(h < 12 ? "hm.morning" : h < 18 ? "hm.hello" : "hm.evening", { name: user.name })}</h1>
            {phone ? null : <p className="mt-0.5 text-base text-ink-2">{t("hm.pick")}</p>}
          </div>
          {phone ? (
            <>
              {/* nothing ever waits for the warehouse, so no place is held for it */}
              {next ? <NextCard receipt={next} /> : loading && user.id !== "wh" ? <Skeleton aria-hidden className={nextBox} /> : null}
              <section className="flex flex-col gap-2.5">
                <h2 className="px-1 text-[0.8125rem] font-semibold text-ink-2">{t("hm.systems")}</h2>
                {modulesFor(user.id).map((mod) => (
                  <Link key={mod} to={MODULE_HOME[mod]} id={`tile-${mod}`}
                    className={cn("flex items-center gap-3.5 rounded-2xl bg-card p-2.5 pe-3 shadow-panel outline-none focus-visible:ring-3 focus-visible:ring-ring/60", ART_COLOURS[mod])}>
                    <span aria-hidden className="block h-14 w-[4.5rem] flex-none overflow-hidden rounded-xl bg-(--art-bg)"><svg viewBox="0 0 320 200" focusable="false" className="block size-full">{ART[mod]}</svg></span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <b className="truncate text-base font-bold">{t("mod." + mod)}</b>
                      <span className="truncate text-[0.8125rem] text-ink-2">{t(`hm.${mod}.s`)}</span>
                      <span className="sr-only">{waiting[mod] ? t("hm.waiting", { count: waiting[mod] }) : t("hm.none")}</span>
                    </span>
                    {waiting[mod] ? <span aria-hidden className="num grid h-6 min-w-6 flex-none place-items-center rounded-full bg-primary px-1.5 text-xs font-bold text-primary-foreground">{waiting[mod]}</span> : null}
                    <ChevronRight aria-hidden className="size-5 flex-none text-muted-foreground rtl:-scale-x-100" />
                  </Link>
                ))}
              </section>
              {/* the tabs hold the pages of a system; the bag labels are reached from here */}
              <Link to="/labels" className="inline-flex h-11 items-center gap-2 self-start rounded-full px-3 font-medium text-primary-text outline-none hover:bg-primary-soft focus-visible:ring-3 focus-visible:ring-ring/50"><Tag aria-hidden className="size-4" />{t("hm.labels")}</Link>
              <SimTag />
            </>
          ) : <>
          <div className={cn("grid gap-3 md:gap-4 lg:gap-5.5", modulesFor(user.id).length > 1 ? "md:grid-cols-3" : "md:max-w-md")}>
            {modulesFor(user.id).map((mod, i) => (
              <Link key={mod} to={MODULE_HOME[mod]} id={`tile-${mod}`}
                className={cn("group animate-rise flex flex-col overflow-hidden rounded-[22px] bg-card shadow-[0_1px_2px_rgb(20_24_40/0.05),0_10px_26px_-14px_rgb(20_24_40/0.22)] outline-none transition-[translate,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-[0_1px_2px_rgb(20_24_40/0.05),0_22px_40px_-18px_rgb(20_24_40/0.34)] focus-visible:ring-3 focus-visible:ring-ring/60", ART_COLOURS[mod], DELAY[i])}>
                <span aria-hidden className="relative block aspect-16/10 overflow-hidden bg-(--art-bg) after:absolute after:inset-0 after:-translate-x-[120%] after:bg-[linear-gradient(105deg,transparent_40%,rgb(255_255_255/0.55)_50%,transparent_60%)] after:transition-transform after:duration-700 group-hover:after:translate-x-[120%]">
                  <svg viewBox="0 0 320 200" focusable="false" className="block size-full transition-transform duration-500 group-hover:scale-[1.045]">{ART[mod]}</svg>
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5 px-4 py-3.5 md:px-5.5 md:pt-4.5 md:pb-5">
                  <b className="text-lg font-bold md:text-xl">{t("mod." + mod)}</b>
                  <span className="text-ink-2">{t(`hm.${mod}.s`)}</span>
                  <span className="mt-2 flex min-h-7 items-center gap-2 md:mt-3.5">
                    {waiting[mod] ? <span className="rounded-full bg-primary px-3.5 py-0.5 text-[0.8125rem] font-semibold text-primary-foreground">{t("hm.waiting", { count: waiting[mod] })}</span>
                      : <span className="text-[0.8125rem] text-muted-foreground">{t("hm.none")}</span>}
                    <ArrowRight aria-hidden className="ms-auto size-5 text-primary-text transition-transform group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
                  </span>
                </span>
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/archive" className="inline-flex h-9 items-center gap-2 rounded-full px-3 font-medium text-primary-text outline-none hover:bg-primary-soft focus-visible:ring-3 focus-visible:ring-ring/50"><Archive aria-hidden className="size-4" />{t("hm.archive")}</Link>
            <Link to="/labels" className="inline-flex h-9 items-center gap-2 rounded-full px-3 font-medium text-primary-text outline-none hover:bg-primary-soft focus-visible:ring-3 focus-visible:ring-ring/50"><Tag aria-hidden className="size-4" />{t("hm.labels")}</Link>
            <span className="flex-1" /><SimTag />
          </div>
          </>}
        </div>
      </main>
      {phone ? <PhoneTabs /> : null}
    </div>
  );
}
