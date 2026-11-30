/* Home: the first thing anyone sees. Three pictures, one per system, each saying what waits for you. */
import { Archive, ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { useDevelopments, useProjects, useReceipts } from "@/api/hooks";
import { SimTag } from "@/app/app-shell";
import { Alerts, LanguageMenu, MODULE_HOME, UserMenu } from "@/app/chrome";
import { useSession, type ModuleId } from "@/app/session";
import { Logo } from "@/components/lab";
import { waitingCounts } from "@/domain/queues";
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

export function HomePage() {
  const { t } = useTranslation(), { user, lang } = useSession();
  const { data: receipts = [] } = useReceipts(), { data: developments = [] } = useDevelopments(), { data: projects = [] } = useProjects();
  const waiting = waitingCounts(user.id, user.name, receipts, developments, projects);
  const now = new Date(), h = now.getHours();
  const today = new Intl.DateTimeFormat({ ar: "ar-EG-u-nu-latn", fr: "fr-FR", en: "en-GB" }[lang], { weekday: "long", day: "numeric", month: "long" }).format(now);
  return (
    <div className="flex h-full flex-col bg-[radial-gradient(820px_460px_at_88%_-6%,#dfe6fb_0,transparent_62%),radial-gradient(760px_480px_at_6%_104%,#e9e2fa_0,transparent_60%),radial-gradient(700px_400px_at_52%_112%,#dcefe4_0,transparent_60%)] dark:bg-none">
      <header className="flex h-[68px] flex-none items-center gap-3 px-7">
        <Logo /><span className="flex-1" />
        <Alerts /><LanguageMenu /><UserMenu side="bottom" />
      </header>
      <main id="content" className="grid min-h-0 flex-1 place-items-center overflow-auto px-7 pt-2 pb-10">
        <div className="flex w-[min(1100px,100%)] flex-col gap-6.5">
          <div>
            <span className="mb-1 block text-[0.8125rem] font-semibold text-primary-text">{today}</span>
            <h1 className="text-[2rem] font-bold">{t(h < 12 ? "hm.morning" : h < 18 ? "hm.hello" : "hm.evening", { name: user.name })}</h1>
            <p className="mt-0.5 text-base text-ink-2">{t("hm.pick")}</p>
          </div>
          <div className="grid grid-cols-3 gap-5.5">
            {(["raw", "existing", "new"] as const).map((mod, i) => (
              <Link key={mod} to={MODULE_HOME[mod]} id={`tile-${mod}`}
                className={cn("group animate-rise flex flex-col overflow-hidden rounded-[22px] bg-card shadow-[0_1px_2px_rgb(20_24_40/0.05),0_10px_26px_-14px_rgb(20_24_40/0.22)] outline-none transition-[translate,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-[0_1px_2px_rgb(20_24_40/0.05),0_22px_40px_-18px_rgb(20_24_40/0.34)] focus-visible:ring-3 focus-visible:ring-ring/60", ART_COLOURS[mod], DELAY[i])}>
                <span aria-hidden className="relative block aspect-16/10 overflow-hidden bg-(--art-bg) after:absolute after:inset-0 after:-translate-x-[120%] after:bg-[linear-gradient(105deg,transparent_40%,rgb(255_255_255/0.55)_50%,transparent_60%)] after:transition-transform after:duration-700 group-hover:after:translate-x-[120%]">
                  <svg viewBox="0 0 320 200" focusable="false" className="block size-full transition-transform duration-500 group-hover:scale-[1.045]">{ART[mod]}</svg>
                </span>
                <span className="flex flex-col gap-0.5 px-5.5 pt-4.5 pb-5">
                  <b className="text-xl font-bold">{t("mod." + mod)}</b>
                  <span className="text-ink-2">{t(`hm.${mod}.s`)}</span>
                  <span className="mt-3.5 flex min-h-7 items-center gap-2">
                    {waiting[mod] ? <span className="rounded-full bg-primary px-3.5 py-0.5 text-[0.8125rem] font-semibold text-primary-foreground">{t("hm.waiting", { count: waiting[mod] })}</span>
                      : <span className="text-[0.8125rem] text-muted-foreground">{t("hm.none")}</span>}
                    <ArrowRight aria-hidden className="ms-auto size-5 text-primary-text transition-transform group-hover:translate-x-1 rtl:-scale-x-100 rtl:group-hover:-translate-x-1" />
                  </span>
                </span>
              </Link>
            ))}
          </div>
          <div className="flex items-center gap-3">
            <Link to="/archive" className="inline-flex h-9 items-center gap-2 rounded-full px-3 font-medium text-primary-text outline-none hover:bg-primary-soft focus-visible:ring-3 focus-visible:ring-ring/50"><Archive aria-hidden className="size-4" />{t("hm.archive")}</Link>
            <span className="flex-1" /><SimTag />
          </div>
        </div>
      </main>
    </div>
  );
}
