/* Pieces every stage of the open receipt is built from. */
import { Clock } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Banner, Section } from "@/components/lab";
import type { Receipt } from "@/domain/types";
import { formatStamp } from "@/lib/format";
import { cn } from "@/lib/utils";

/** The scrolling part of the open receipt. */
export const Body = ({ children }: { children: ReactNode }) => (
  <div className="min-h-0 flex-1 overflow-y-auto px-6"><div className="flex flex-col gap-7 pt-2 pb-6">{children}</div></div>
);
/** The bar under it: what happens next, and the one main button. */
export const Bar = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-[68px] flex-none flex-wrap items-center gap-x-3.5 gap-y-2 border-t border-border px-6 py-3">{children}</div>
);
export const mainButton = "h-11 rounded-full px-6 text-[0.9375rem] font-semibold";
export const sideButton = "h-9 rounded-full px-4";

export const WaitBanner = ({ title, text }: { title: string; text: string }) => <Banner icon={Clock} title={title}>{text}</Banner>;

/** A big radio button with a picture, a title and one line of explanation. */
export function ChoiceCard({ name, id, value, checked, onChange, visual, title, text }: { name: string; id: string; value: string; checked: boolean; onChange: (value: string) => void; visual: ReactNode; title: ReactNode; text: ReactNode }) {
  return (
    <label className="relative block">
      <input type="radio" className="peer sr-only" name={name} id={id} value={value} checked={checked} onChange={() => onChange(value)} />
      <span className={cn("grid h-full cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-0.5 rounded-2xl border border-border bg-card p-3.5 transition-colors hover:bg-secondary",
        "peer-checked:border-primary peer-checked:bg-primary-soft peer-checked:ring-1 peer-checked:ring-primary peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50")}>
        <span className="row-span-2 self-center text-primary-text [&>svg]:size-5.5">{visual}</span>
        <b className="font-semibold">{title}</b>
        <span className="text-[0.8125rem] text-muted-foreground">{text}</span>
      </span>
    </label>
  );
}

/** What the warehouse registered, and what the quality officer added. */
export function ShipmentPanel({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation();
  const rows: [string, string | number][] = [
    ["s.received", formatStamp(r.createdAt)], ["s.registeredBy", r.registeredBy], ["s.order", r.order], ["s.prod", r.prodDate], ["s.exp", r.expDate], ["s.coa", r.coa || t("s.none")],
    ...(r.qc ? ([["s.samples", r.samples], ["s.sampler", r.sampler]] as [string, string | number][]) : []),
    ...(r.obs ? ([["s.obs", r.obs]] as [string, string][]) : []),
  ];
  return (
    <Section title={t("w.shipment")}>
      <dl className="grid grid-cols-3 gap-x-6 gap-y-3.5 @max-[560px]/detail:grid-cols-2">
        {rows.map(([k, v]) => <div key={k}><dt className="text-[0.8125rem] text-muted-foreground">{t(k)}</dt><dd className="font-medium break-words"><bdi>{v || "—"}</bdi></dd></div>)}
      </dl>
    </Section>
  );
}
