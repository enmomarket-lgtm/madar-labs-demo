/* The workflow line (WF-01 … WF-06): one circle per stage, the label under it, who did it and when. */
import { Check, X } from "lucide-react";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export interface TrackerStep {
  key: string;
  label: string;
  status: "done" | "current" | "todo" | "result-ok" | "result-bad";
  /** Who and when, or a count. */
  sub?: string;
  /** Shorter line for narrow panes. */
  short?: string;
  /** 0..1, how far the current stage has come. */
  progress?: number;
}

/** The same line for a phone: the stage in words, "stage 5 of 6", and one bar with a piece per stage. */
export function StageLine({ steps, label }: { steps: TrackerStep[]; label: string }) {
  const { t } = useTranslation();
  const at = Math.max(0, steps.findIndex((s) => s.status === "current" || s.status.startsWith("result")));
  const now = steps[at];
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2 rounded-2xl bg-secondary px-3.5 py-3">
      <p className="flex items-baseline gap-2">
        <b className="flex-none font-semibold">{now.label}</b>
        {/* a stage in progress says how far it is, or who has it; a date beside "Result" would read as a score */}
        {now.short && now.status === "current" ? <bdi className="num min-w-0 truncate text-[0.8125rem] text-ink-2">{now.short}</bdi> : null}
        <span className="ms-auto flex-none text-[0.8125rem] text-muted-foreground">{t("w.stageOf", { n: at + 1, m: steps.length })}</span>
      </p>
      <span aria-hidden className="flex gap-1">
        {steps.map((s) => (
          <i key={s.key} style={{ "--p": `${Math.round(100 * (s.progress ?? 0))}%` } as CSSProperties} className={cn("h-1.5 flex-1 rounded-full bg-border",
            s.status === "done" && "bg-ok-mark", s.status === "result-ok" && "bg-ok-mark", s.status === "result-bad" && "bg-bad-mark",
            s.status === "current" && (s.progress ? "bg-[linear-gradient(to_right,var(--primary)_var(--p),var(--border)_var(--p))] rtl:bg-[linear-gradient(to_left,var(--primary)_var(--p),var(--border)_var(--p))]" : "bg-primary"))} />
        ))}
      </span>
    </div>
  );
}

export function Tracker({ steps, label }: { steps: TrackerStep[]; label: string }) {
  const { t } = useTranslation();
  return (
    <ol aria-label={label} className="flex items-start">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        // in a narrow pane only the stage that matters now keeps its words; the others keep their circle
        const lead = s.status === "current" || s.status.startsWith("result");
        return (
          <li key={s.key} aria-current={s.status === "current" ? "step" : undefined} data-status={s.status}
            className={cn("relative flex min-w-0 flex-col pe-1.5", last ? "flex-none pe-0" : "flex-1", lead && !last && "@max-[520px]/detail:flex-[3]")} style={{ "--p": `${Math.round(100 * (s.progress ?? 0))}%` } as CSSProperties}>
            {!last ? (
              <span aria-hidden className={cn("absolute start-[42px] end-0.5 top-[15px] h-1.5 rounded-full bg-muted @max-[520px]/detail:start-[35px] @max-[520px]/detail:end-0",
                s.status === "done" && "bg-linear-to-r from-[#146f46] to-[#2cb877] rtl:bg-linear-to-l",
                s.status === "current" && "bg-[linear-gradient(to_right,var(--primary)_var(--p),var(--muted)_var(--p))] rtl:bg-[linear-gradient(to_left,var(--primary)_var(--p),var(--muted)_var(--p))]")} />
            ) : null}
            <span className={cn("num relative z-1 m-1 mb-1.5 grid size-7 place-items-center rounded-full text-xs font-bold transition-colors",
              s.status === "todo" && "bg-muted text-muted-foreground",
              s.status === "done" && "bg-linear-to-br from-[#1f9a61] to-[#0f6e43] text-white",
              s.status === "current" && "bg-primary text-primary-foreground ring-4 ring-primary/20",
              s.status === "result-ok" && "animate-seal bg-ok-mark text-white ring-4 ring-ok-mark/25",
              s.status === "result-bad" && "animate-seal bg-bad-mark text-white ring-4 ring-bad-mark/25")}>
              {s.status === "done" || s.status === "result-ok" ? <Check aria-hidden className="size-3.5" strokeWidth={3} /> : s.status === "result-bad" ? <X aria-hidden className="size-3.5" strokeWidth={3} /> : i + 1}
            </span>
            <b className={cn("ps-1 text-[0.8125rem] leading-snug", s.status === "current" ? "font-bold" : "font-medium", !lead && "@max-[520px]/detail:sr-only")}>{s.label}</b>
            <span title={s.sub} className={cn("min-h-[1.5em] truncate ps-1 text-xs text-muted-foreground", !lead && "@max-[520px]/detail:hidden")}>
              {s.sub ? <><bdi className="@max-[760px]/detail:hidden">{s.sub}</bdi><bdi className="hidden @max-[760px]/detail:inline">{s.short ?? s.sub}</bdi></> : null}
            </span>
            <span className="sr-only">{t("step." + (s.status.startsWith("result") ? "done" : s.status))}</span>
          </li>
        );
      })}
    </ol>
  );
}
