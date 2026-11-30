/* The limit ruler: the allowed zone, the lab value (solid) and the supplier's value (hollow), with the margin in words. */
import { useTranslation } from "react-i18next";
import { judge, margin, ruler, ruleText } from "@/domain/rules";
import type { TestSpec } from "@/domain/types";
import { cn } from "@/lib/utils";

/** The standard in the reader's language: "max 1.5 %". */
export function useRuleText() {
  const { t } = useTranslation();
  return (test: TestSpec) => ruleText(test, { min: t("word.min"), max: t("word.max") });
}

/** "0.3 % over max", in words, for a measured value. */
export function useMarginText() {
  const { t } = useTranslation();
  return (test: TestSpec, raw: string) => {
    const m = margin(test, raw);
    if (!m) return "";
    const v = m.by + (test.unit && test.unit.length <= 3 ? " " + test.unit : "");
    return t("ruler." + (m.kind === "inside" ? (m.side === "max" ? "under" : "above") : m.side === "max" ? "over" : "below"), { v });
  };
}

export function LimitRuler({ test, lab, sup, className }: { test: TestSpec; lab: string; sup: string; className?: string }) {
  const { t } = useTranslation();
  const rule = useRuleText(), marginText = useMarginText();
  const g = ruler(test, lab, sup);
  if (!g) return null;
  const m = margin(test, lab), fail = judge(test, lab) === false, note = marginText(test, lab);
  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      <div dir="ltr" role="img" aria-label={t("ruler.aria", { lab: g.lab == null ? "—" : lab, rule: rule(test), note })} className="relative h-3.5 w-32">
        <span className="absolute inset-x-0 top-1.5 h-0.5 rounded-full bg-border" />
        <span className="absolute top-1 h-1.5 rounded-xs bg-ok-soft ring-1 ring-ok-mark ring-inset" style={{ left: `${g.from}%`, width: `${g.to - g.from}%` }} />
        {g.sup != null ? <span className="absolute top-0.5 -ml-[5px] size-2.5 rounded-full border-2 border-muted-foreground bg-card" style={{ left: `${g.sup}%` }} /> : null}
        {g.lab != null ? <span className={cn("absolute top-0.5 -ml-[5px] size-2.5 ring-2 ring-card transition-[left] duration-300", fail ? "rotate-45 rounded-xs bg-bad-mark" : "rounded-full bg-ok-mark")} style={{ left: `${g.lab}%` }} /> : null}
      </div>
      <span aria-hidden className={cn("num text-xs whitespace-nowrap text-muted-foreground", m?.kind === "out" && "font-semibold text-bad", m?.kind === "inside" && m.tight && "font-medium text-warn")}>{note || " "}</span>
    </div>
  );
}
