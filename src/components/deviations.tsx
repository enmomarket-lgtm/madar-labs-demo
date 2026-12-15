/* How far each result was outside its standard, in words: beside a concession or a rejection while it is written, and with it once taken. */
import { useTranslation } from "react-i18next";
import { TRIAL_PROD, TRIAL_STAB } from "@/domain/rules";
import type { Deviation } from "@/domain/types";
import { cn } from "@/lib/utils";

// a number with its unit stays in one piece, and in its own direction, inside an Arabic sentence
const own = (s: string) => "⁨" + s + "⁩";
const withUnit = (x: number | string, unit: string) => own(`${x}${unit ? " " + unit : ""}`);

/** The name of what failed: a test's own name, or a failed extra trial in the reader's language. */
export function useFailedName() {
  const { t } = useTranslation();
  return (name: string) => (name === TRIAL_PROD ? t("x.prod") : name === TRIAL_STAB ? t("x.stab") : name);
}

/** "0.226 g/cm³ above the maximum of 1.264 g/cm³ (17.9 %)" */
export function useDeviationText() {
  const { t } = useTranslation();
  return (d: Deviation) => d.side === "text"
    ? t("dev.text", { limit: d.limit || "—" })
    : t("dev." + d.side, { by: withUnit(d.by ?? 0, d.unit), limit: withUnit(d.limit, d.unit), pct: d.pct == null ? "" : " (" + own(`${d.pct} %`) + ")" });
}

export function DeviationList({ items, className }: { items: Deviation[]; className?: string }) {
  const text = useDeviationText();
  if (!items.length) return null;
  return (
    <ul className={cn("flex flex-col gap-1", className)}>
      {items.map((d) => (
        <li key={d.test}>
          <b className="font-semibold"><bdi>{d.test}</bdi></b>
          {d.side === "text" ? null : <> <span className="num font-semibold text-bad"><bdi>{d.value}{d.unit ? " " + d.unit : ""}</bdi></span></>}
          {" · "}<span>{text(d)}</span>
        </li>
      ))}
    </ul>
  );
}
