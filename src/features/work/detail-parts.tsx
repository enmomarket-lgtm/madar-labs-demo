/* Pieces every stage of the open receipt is built from. */
import { Building2, Clock, FlaskConical, Paperclip, PencilLine } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { toast } from "sonner";
import { useApproveSupplier, useAttachCoa, useMaterials, useReceipts, useSuppliers } from "@/api/hooks";
import { paneBar, paneBody } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { FieldMessage } from "@/components/field";
import { Banner, Code, ReceiptStatus, Section } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { mayCorrect, seesResults, shownState } from "@/domain/queues";
import { evaluate, isOpen, isUncoded, supplierOf, wantsNewSample } from "@/domain/rules";
import type { Receipt } from "@/domain/types";
import { formatStamp, normalize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SamplePanel } from "./sample-panel";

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

const fileFor = (lot: string) => `certificat-${lot.trim() || "fournisseur"}.pdf`;
const fileChip = "inline-flex min-w-0 items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-[0.8125rem]";

/** The supplier's certificate on a form that is not sent yet. */
export function AttachField({ file, onFile, className }: { file: string; onFile: (file: string) => void; className?: string }) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <span id="coa-label" className="text-[0.8125rem] font-medium text-ink-2">{t("n.coa")}<span className="font-normal text-muted-foreground"> · {t("form.optional")}</span></span>
      <div className="flex items-center gap-3">
        {file ? <><span className={fileChip}><Paperclip aria-hidden className="size-3.5" /><bdi>{file}</bdi></span><Button type="button" variant="ghost" size="sm" onClick={() => onFile("")}>{t("n.attached")}</Button></>
          : <Button type="button" variant="outline" className="rounded-full" aria-describedby="coa-label" onClick={() => onFile(fileFor(""))}><Paperclip aria-hidden />{t("n.attach")}</Button>}
      </div>
      <FieldMessage hint={t("n.attachSim")} />
    </div>
  );
}

/** The same on an open record: it may arrive with the delivery, by e-mail, or in the sampler's hand, so it can be added at any stage by anyone who sees the record. */
export function CoaButton({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), attach = useAttachCoa();
  if (r.coa) return <span className={cn(fileChip, "max-w-full")} title={t("n.coa")}><Paperclip aria-hidden className="size-3.5 flex-none" /><span className="sr-only">{t("n.coa")}: </span><bdi className="truncate">{r.coa}</bdi></span>;
  return (
    <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={attach.isPending}
      onClick={() => attach.mutate({ id: r.id, file: fileFor(r.lot) }, { onSuccess: () => toast(t("n.attachSim"), { id: "coa" }) })}><Paperclip aria-hidden />{t("n.attach")}</Button>
  );
}

const tag = "inline-flex w-fit items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap";
/** What is special about a record, in a word or two: a lab sample, a material with no code, a new supplier, one lot of several. */
export function Tags({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { user } = useSession();
  return (
    <>
      {r.kind === "sample" ? <span className={cn(tag, "bg-secondary text-ink-2")}>{t("ls.one")}</span> : null}
      {r.lotCount > 1 ? <span className={cn(tag, "bg-secondary text-ink-2")}>{t("lot.of", { n: r.lotNo, m: r.lotCount })}</span> : null}
      {isUncoded(r) ? <span className={cn(tag, "bg-warn-soft text-warn")}>{t("c.none")}</span> : null}
      {r.newSupplier ? <span className={cn(tag, "bg-trial-soft text-trial")}>{t("n.newSupplier")}</span> : null}
      {r.otherSupplier && r.decision?.kind !== "reject" ? <span className={cn(tag, "bg-warn-soft text-warn")}>{t("o.tag")}</span> : null}
      {/* the warehouse has no part in it */}
      {wantsNewSample(r) && user.id !== "wh" ? <span className={cn(tag, "bg-warn-soft text-warn")}>{t("w.round.resample")}</span> : null}
    </>
  );
}

/** It came from a supplier who is not approved for this material: the lab manager can approve him here. The work goes on meanwhile. */
export function SupplierQuestion({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { user } = useSession(), approve = useApproveSupplier(), { data: suppliers = [] } = useSuppliers();
  if (!r.otherSupplier || r.decision?.kind === "reject" || !seesResults(user.id)) return null;
  const name = supplierOf(r, suppliers);
  return (
    <Banner icon={Building2} tone="warn" title={t("o.title", { name })}>{t("o.text")} <Assume id="othersupplier" />
      {user.id === "mgr" ? <span className="mt-2 block"><Button type="button" variant="outline" size="sm" className="rounded-full bg-card" disabled={approve.isPending} onClick={() => approve.mutate(r.id, { onSuccess: () => { toast(t("o.done", { name }), { id: "supplier" }); document.getElementById("detail-title")?.focus(); } })}>{t("o.go")}</Button></span> : null}
    </Banner>
  );
}

/** A sample with the name of a material that already has its standards: say so before it is approved, not after. */
export function KnownName({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { data: materials = [] } = useMaterials();
  const m = r.kind === "sample" && !r.materialId && isOpen(evaluate(r).state) ? materials.find((x) => x.tests.length && normalize(x.name.trim()) === normalize(r.name.trim())) : undefined;
  return m ? <Banner icon={FlaskConical} tone="warn" title={t("o.known", { code: m.code })}>{t("o.knownText")}</Banner> : null;
}

/** Opens the registration again, for those who may still correct it. The address carries it, so Back closes the form. */
export function CorrectLink({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { user } = useSession(), { data: receipts = [] } = useReceipts();
  if (!mayCorrect(r, receipts, user.id)) return null;
  return <Button asChild variant="ghost" size="sm" className="rounded-full text-primary-text"><Link to="?correct=1"><PencilLine aria-hidden />{t("fix.open")}</Link></Button>;
}

/** The lots of one delivery, each a record of its own, with where each one stands. */
export function LotLinks({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { user } = useSession(), { data: receipts = [] } = useReceipts();
  const lots = receipts.filter((x) => x.delivery === r.delivery).sort((a, b) => a.lotNo - b.lotNo);
  if (lots.length < 2) return null;
  return (
    <nav aria-label={t("lot.list")}>
      <ul className="flex flex-wrap gap-2">
        {lots.map((x) => (
          <li key={x.id}>
            <Link to={`/raw/work/${x.id}`} aria-current={x.id === r.id ? "page" : undefined}
              className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border bg-card px-3 text-[0.8125rem] outline-none hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 aria-[current=page]:border-primary aria-[current=page]:bg-primary-soft">
              <Code>{x.lot}</Code><ReceiptStatus state={shownState(x, user.id)} />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** What was registered, and what the quality officer added. */
export function ShipmentPanel({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), { data: suppliers = [] } = useSuppliers(), sample = r.kind === "sample";
  const some = (k: string, v: string): [string, string][] => (v ? [[k, v]] : []);
  const rows: [string, string | number][] = [
    ["s.received", formatStamp(r.createdAt)], ["s.registeredBy", r.registeredBy], ...some("s.details", r.details),
    ["w.supplier", supplierOf(r, suppliers)], ["n.maker", r.maker], ["n.origin", r.origin], ["m.trade", r.trade],
    ...(sample ? [] : ([["s.app", r.application ?? ""], ["s.order", r.order], ["s.prod", r.prodDate], ["s.exp", r.expDate]] as [string, string][])), ["s.coa", r.coa || t("s.none")],
    ...(r.qc ? ([["s.samples", r.samples], ["s.sampler", r.sampler]] as [string, string | number][]) : []),
    ...(sample ? [] : some("s.obs", r.obs)),
  ];
  return (
    <Section title={t(sample ? "ls.facts" : "w.shipment")} aside={<CorrectLink receipt={r} />}>
      <dl className="grid grid-cols-3 gap-x-6 gap-y-3.5 @max-[560px]/detail:grid-cols-2">
        {rows.map(([k, v]) => <div key={k}><dt className="text-[0.8125rem] text-muted-foreground">{t(k)}</dt><dd className="font-medium break-words"><bdi>{v || "—"}</bdi></dd></div>)}
      </dl>
      {sample ? <div className="pt-2"><SamplePanel receipt={r} /></div> : null}
    </Section>
  );
}
