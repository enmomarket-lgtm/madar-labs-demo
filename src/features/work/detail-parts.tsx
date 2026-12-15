/* Pieces every stage of the open receipt is built from. */
import { Clock, Paperclip } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { fileHref } from "@/api/hooks";
import { paneBar, paneBody } from "@/app/app-shell";
import { Banner, Section } from "@/components/lab";
import type { Receipt } from "@/domain/types";
import { formatStamp } from "@/lib/format";
import { cn } from "@/lib/utils";
import "./strings";

/** The scrolling part of the open receipt. */
export const Body = ({ children }: { children: ReactNode }) => (
  <div className={cn(paneBody, "px-4 lg:px-6")}><div className="flex flex-col gap-7 pt-2 pb-6">{children}</div></div>
);
/** The bar under it: what happens next, and the one main button. */
export const Bar = ({ children }: { children: ReactNode }) => (
  <div data-bar className={cn(paneBar, "flex min-h-[68px] flex-none flex-wrap items-center gap-x-3.5 gap-y-2 border-t border-border px-4 py-3 lg:px-6")}>{children}</div>
);
/** On a phone the main button takes the width of the screen, and a long label goes onto two lines instead of being cut off. */
export const mainButton = "h-11 rounded-full px-6 text-[0.9375rem] font-semibold max-md:h-auto max-md:min-h-12 max-md:shrink max-md:grow max-md:py-2 max-md:whitespace-normal";
export const sideButton = "h-9 rounded-full px-4 max-md:h-11";
/** The line of words in the bar. On a phone it sits above the button, so the button has the whole width. */
export const barNote = "text-muted-foreground max-md:basis-full";
/** Two buttons at the end of the bar. On a phone they share the width, and go under each other when both do not fit. */
export const barButtons = "ms-auto flex items-center gap-2 max-md:w-full max-md:flex-wrap";

export const WaitBanner = ({ title, text }: { title: string; text: string }) => <Banner icon={Clock} title={title}>{text}</Banner>;

/** A big radio button with a picture, a title and one line of explanation. With `multiple` it is a checkbox: several can be chosen. */
export function ChoiceCard({ name, id, value, checked, onChange, visual, title, text, multiple }: { name: string; id: string; value: string; checked: boolean; onChange: (value: string) => void; visual: ReactNode; title: ReactNode; text: ReactNode; multiple?: boolean }) {
  return (
    <label className="relative block">
      <input type={multiple ? "checkbox" : "radio"} className="peer sr-only" name={name} id={id} value={value} checked={checked} onChange={() => onChange(value)} />
      <span className={cn("grid h-full cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-0.5 rounded-2xl border border-border bg-card p-3.5 transition-colors hover:bg-secondary",
        "peer-checked:border-primary peer-checked:bg-primary-soft peer-checked:ring-1 peer-checked:ring-primary peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50")}>
        <span className="row-span-2 self-center text-primary-text [&>svg]:size-5.5">{visual}</span>
        <b className="font-semibold">{title}</b>
        <span className="text-[0.8125rem] text-muted-foreground">{text}</span>
      </span>
    </label>
  );
}

/** The supplier's certificate: its name, and a link to the file itself where one is kept. */
export function Certificate({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), href = fileHref(r.coaFile);
  if (!r.coa) return <>{t("s.none")}</>;
  if (!href) return <bdi>{r.coa}</bdi>;
  return <a href={href} target="_blank" rel="noreferrer" title={t("s.coaOpen", { name: r.coa })} className="inline-flex max-w-full items-center gap-1.5 rounded-sm text-primary-text underline underline-offset-2 outline-none hover:no-underline focus-visible:ring-3 focus-visible:ring-ring/50"><Paperclip aria-hidden className="size-3.5 shrink-0" /><bdi className="min-w-0 break-words">{r.coa}</bdi></a>;
}

/** What was registered, and what the quality officer added. */
export function ShipmentPanel({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation();
  const rows: [string, ReactNode][] = [
    ["s.received", formatStamp(r.createdAt)], ["s.registeredBy", r.registeredBy], ["s.kind", t(r.kind === "sample" ? "n.kind.sample" : "n.kind.delivery")], ["s.app", r.application ?? ""], ["s.order", r.order], ["s.prod", r.prodDate], ["s.exp", r.expDate], ["s.coa", <Certificate key="coa" receipt={r} />],
    ...(r.qc ? ([["s.samples", r.samples], ["s.sampler", r.sampler]] as [string, ReactNode][]) : []),
    ...(r.obs ? ([["s.obs", r.obs]] as [string, ReactNode][]) : []),
  ];
  return (
    <Section title={t("w.shipment")}>
      <dl className="grid grid-cols-3 gap-x-6 gap-y-3.5 @max-[560px]/detail:grid-cols-2">
        {rows.map(([k, v]) => <div key={k}><dt className="text-[0.8125rem] text-muted-foreground">{t(k)}</dt><dd className="font-medium break-words"><bdi>{v || "—"}</bdi></dd></div>)}
      </dl>
    </Section>
  );
}
