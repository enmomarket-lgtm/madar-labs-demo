/* Small building blocks shared by every screen: logo, person, status, code, empty state, section. */
import { BadgeCheck, Check, CircleDot, ClipboardCheck, Hourglass, Library, Square, Tag, TestTube, TestTubes, TriangleAlert, Users, X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { LOGO_BOX, LOGO_SHAPES } from "@/components/logo-paths";
import type { DevStatus, ReceiptState } from "@/domain/types";
import { cn } from "@/lib/utils";

/** The client's logo in two tones of the text colour, so it sits on the page itself in the light and the dark theme. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox={LOGO_BOX} role="img" aria-label="Madar Group" className={cn("h-auto w-[104px] text-foreground", className)}>
      {LOGO_SHAPES.map((s, i) => <path key={i} fill="currentColor" fillOpacity={s.tone === "main" ? undefined : 0.45} fillRule={s.evenOdd ? "evenodd" : undefined} d={s.d} />)}
    </svg>
  );
}

const TONES = ["bg-[#dfe6fb] text-[#1f3a9c]", "bg-[#dcefe4] text-[#0f5c38]", "bg-[#e9e2fa] text-[#4a2d96]", "bg-[#fdebd3] text-[#7a4300]", "bg-[#fbe1df] text-[#8f1e14]"];
/** Each person keeps one soft colour everywhere, so a name is recognised at a glance. */
export function PersonAvatar({ initials, className }: { initials: string; className?: string }) {
  const x = initials.charCodeAt(0) || 0, y = initials.charCodeAt(1) || 0;
  return <span dir="ltr" className={cn("grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold", TONES[(x + y * 4 + (x ^ y) * 4) % 5], className)}>{initials}</span>;
}

/** Codes, lot numbers and ids: always left to right, digits of equal width. */
export const Code = ({ children }: { children: ReactNode }) => <span className="code">{children}</span>;

type Tone = "neutral" | "info" | "warn" | "trial" | "ok" | "bad";
const toneText: Record<Tone, string> = { neutral: "text-muted-foreground", info: "text-primary-text", warn: "text-warn", trial: "text-trial", ok: "text-ok", bad: "text-bad" };
const toneFill: Record<Tone, string> = { neutral: "bg-muted", info: "bg-primary-soft", warn: "bg-warn-soft", trial: "bg-trial-soft", ok: "bg-ok-soft", bad: "bg-bad-soft" };

const RECEIPT_STATUS: Record<ReceiptState, { icon: LucideIcon; tone: Tone }> = {
  triage: { icon: TestTubes, tone: "warn" },
  library: { icon: Library, tone: "neutral" },
  check: { icon: ClipboardCheck, tone: "neutral" },
  coding: { icon: Tag, tone: "warn" },
  distribute: { icon: Users, tone: "neutral" },
  take: { icon: TestTube, tone: "neutral" },
  testing: { icon: CircleDot, tone: "info" },
  decision: { icon: TriangleAlert, tone: "warn" },
  trials: { icon: Hourglass, tone: "trial" },
  approval: { icon: BadgeCheck, tone: "warn" },
  accepted: { icon: Check, tone: "ok" },
  concession: { icon: Check, tone: "ok" },
  rejected: { icon: X, tone: "bad" },
};
const DEV_STATUS: Record<DevStatus, { icon: LucideIcon; tone: Tone }> = {
  testing: { icon: CircleDot, tone: "info" },
  decision: { icon: TriangleAlert, tone: "warn" },
  approved: { icon: Check, tone: "ok" },
  rejected: { icon: X, tone: "bad" },
  stopped: { icon: Square, tone: "neutral" },
};

/** Status is always shape + word + colour, never colour alone. */
export function StatusLabel({ icon: Icon, tone, pill, children }: { icon: LucideIcon; tone: Tone; pill?: boolean; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[0.8125rem] font-medium whitespace-nowrap", toneText[tone], pill && cn("rounded-full px-2.5 py-0.5", toneFill[tone]))}>
      <Icon aria-hidden className="size-3.5 shrink-0" strokeWidth={2.2} />
      <span>{children}</span>
    </span>
  );
}
export function ReceiptStatus({ state, pill }: { state: ReceiptState; pill?: boolean }) {
  const { t } = useTranslation();
  return <StatusLabel {...RECEIPT_STATUS[state]} pill={pill}>{t("state." + state)}</StatusLabel>;
}
export function FileStatus({ status, pill = true }: { status: DevStatus; pill?: boolean }) {
  const { t } = useTranslation();
  return <StatusLabel {...DEV_STATUS[status]} pill={pill}>{t("dv.st." + status)}</StatusLabel>;
}

export function EmptyState({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      <span className="grid size-16 place-items-center rounded-[20px] bg-primary-soft text-primary-text"><Icon aria-hidden className="size-7" /></span>
      <h2 className="text-lg font-semibold">{title}</h2>
      {text ? <p className="max-w-[42ch] text-muted-foreground">{text}</p> : null}
      {children}
    </div>
  );
}

/** A section inside a pane: a heading and content, separated from its neighbours by space, not by a box. */
export function Section({ title, marks, aside, children, className }: { title: ReactNode; /** "≈" marks for assumed points */ marks?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("flex flex-col gap-2.5", className)}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5"><h2 className="text-base font-bold">{title}</h2>{marks}</div>
        {aside ? <div className="ms-auto flex flex-wrap items-center gap-3 text-[0.8125rem] text-muted-foreground">{aside}</div> : null}
      </div>
      {children}
    </section>
  );
}

export const Count = ({ children, alert }: { children: ReactNode; alert?: boolean }) => (
  <span className={cn("num inline-grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-xs font-semibold", alert ? "bg-bad text-white" : "bg-muted text-ink-2")}>{children}</span>
);

type BannerTone = "neutral" | "warn" | "bad" | "ok" | "trial";
const bannerTone: Record<BannerTone, string> = { neutral: "bg-muted", warn: "bg-warn-soft [&_strong]:text-warn [&>svg]:text-warn", bad: "bg-bad-soft [&_strong]:text-bad [&>svg]:text-bad", ok: "bg-ok-soft [&_strong]:text-ok [&>svg]:text-ok", trial: "bg-trial-soft [&_strong]:text-trial [&>svg]:text-trial" };
export function Banner({ icon: Icon, tone = "neutral", title, children }: { icon: LucideIcon; tone?: BannerTone; title: ReactNode; children?: ReactNode }) {
  return (
    <div className={cn("animate-rise flex items-start gap-3 rounded-2xl px-4 py-3", bannerTone[tone])}>
      <Icon aria-hidden className="mt-0.5 size-5 shrink-0" />
      <div className="min-w-0 flex-1"><strong className="block font-semibold">{title}</strong>{children ? <p className="text-ink-2">{children}</p> : null}</div>
    </div>
  );
}
