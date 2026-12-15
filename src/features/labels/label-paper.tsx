/* The label on a finished-product bag, laid out like the client's own paper form (SER-PET line): the same rows in the same
   order, always in English, always black on white. What it adds: the numbers people look for on a stacked bag (batch,
   bag, weight) printed large, the units printed, and a QR code that reads the label out. A field left empty prints
   blank and a choice left open prints its circles empty, so anything can still be written or ticked by hand. */
import type { ReactNode } from "react";
import { LIVE } from "@/api/client";
import { QrCode } from "@/components/qr-code";
import { cn } from "@/lib/utils";
import { GRADES, printed, qrText, type BagLabel, type Sheet } from "./model";

// paper colours on purpose: the label looks the same in light and dark, like a printed form
const INK = "#141414";

function Row({ name, children, className }: { name: string; children?: ReactNode; className?: string }) {
  return (
    <div className="grid min-h-0 grid-cols-[44%_56%] border-t-[0.3mm] border-[#141414]">
      <div className="flex items-center border-e-[0.3mm] border-[#141414] bg-[#eceef1] px-[3.5mm] text-[11pt] leading-tight font-bold">{name}</div>
      <div className={cn("flex min-w-0 items-center gap-[2mm] px-[3.5mm] text-[14pt] font-semibold", className)}>{children}</div>
    </div>
  );
}

/** A choice of the form: a circle filled when chosen, empty to be ticked by hand. */
function Mark({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <span className="flex items-center gap-[1.8mm] text-[12.5pt] font-semibold">
      <span aria-hidden className="size-[4.8mm] flex-none rounded-full border-[0.45mm] border-[#141414]" style={on ? { background: INK } : undefined} />
      {children}{on ? <span className="sr-only"> (selected)</span> : null}
    </span>
  );
}

/** A quantity and its unit: the unit is always printed, so a weight written by hand has its place before it. */
const Amount = ({ value, unit, big }: { value: string; unit: string; big?: boolean }) => (
  <>
    <span className={cn("min-w-0 flex-1 truncate tabular-nums", big && "text-[18pt] font-extrabold")}>{value}</span>
    <span className="flex-none text-[11pt] font-bold">{unit}</span>
  </>
);

export function LabelPaper({ label }: { label: BagLabel }) {
  const p = printed(label), qr = qrText(label);
  return (
    <article lang="en" dir="ltr" aria-label={`Label, bag ${p.bag || "—"}`}
      className="relative flex h-[198mm] w-[136mm] flex-none flex-col overflow-hidden border-[0.5mm] border-[#141414] bg-white text-start leading-normal text-[#141414]">
      <header className="flex h-[30mm] flex-none items-center gap-[4mm] bg-[#141414] ps-[5mm] pe-[3mm] text-white">
        <div className="flex min-w-0 flex-1 flex-col gap-[1mm]">
          <span className="text-[8pt] font-semibold tracking-[0.2em] text-white/70">FINISHED PRODUCT</span>
          <span className="truncate text-[21pt] leading-none font-extrabold tracking-[0.02em]">{p.line}</span>
        </div>
        {qr ? <QrCode text={qr} label="QR code: this bag's label" className="size-[24mm] flex-none" /> : null}
      </header>
      <div className="grid min-h-0 flex-1 grid-rows-[repeat(11,minmax(0,1fr))] [&>div:first-child]:border-t-0">
        <Row name="Product"><span className="truncate">{p.product}</span></Row>
        <Row name="Date"><span className="tabular-nums">{p.date}</span></Row>
        <Row name="Shift" className="gap-[7mm]"><Mark on={p.shift === "am"}>AM</Mark><Mark on={p.shift === "pm"}>PM</Mark></Row>
        <Row name="Batch No." className="text-[20pt] font-extrabold tabular-nums"><span className="truncate">{p.batch}</span></Row>
        <Row name="Bag No." className="text-[20pt] font-extrabold tabular-nums"><span className="truncate">{p.bag}</span></Row>
        <Row name="Quality Grade" className="gap-[2.4mm]">
          {GRADES.map((g) => (
            <span key={g} className="grid size-[10mm] flex-none place-items-center rounded-full border-[0.45mm] border-[#141414] text-[13pt] font-bold"
              style={p.grade === g ? { background: INK, color: "#fff" } : undefined}>
              {g}{p.grade === g ? <span className="sr-only"> (selected)</span> : null}
            </span>
          ))}
        </Row>
        <Row name="Color"><span className="truncate">{p.color}</span></Row>
        <Row name="Gross Weight"><Amount value={p.weight} unit="kg" big /></Row>
        <Row name="Moisture"><Amount value={p.moisture} unit="%" /></Row>
        <Row name="Flex Size"><span className="truncate">{p.flex}</span></Row>
        <Row name="Washing Type" className="gap-[7mm]"><Mark on={p.washing === "hot"}>Hot</Mark><Mark on={p.washing === "cold"}>Cold</Mark></Row>
      </div>
      {/* in the demo the paper says what it is; with a server it is the company's own label. The words are drawn by
          CSS: a mark to be seen, not text to be read, so contrast checks and screen readers rightly pass over it */}
      {LIVE ? null : <span aria-hidden className="pointer-events-none absolute start-1/2 top-[58%] -translate-x-1/2 -translate-y-1/2 -rotate-[30deg] text-[24pt] font-bold tracking-[0.08em] whitespace-nowrap text-[#141821]/[0.08] before:content-['SPECIMEN_·_DEMO']" />}
    </article>
  );
}

/**
 * What goes to the printer: the page size set for this print only, then one label (A5) or the same label twice side by
 * side on a landscape A4, with a dashed line to cut along. Each sheet leaves 5 mm round the edge, which printers cannot reach.
 */
export function LabelSheet({ label, sheet }: { label: BagLabel; sheet: Sheet }) {
  return (
    <div className={cn("flex items-start", sheet === "a4" && "w-[285mm] justify-between")}>
      <style>{`@page { size: ${sheet === "a4" ? "A4 landscape" : "A5 portrait"}; margin: 5mm; }`}</style>
      <LabelPaper label={label} />
      {sheet === "a4" ? <><span aria-hidden className="h-[198mm] border-s-[0.3mm] border-dashed border-[#9aa0a8]" /><LabelPaper label={label} /></> : null}
    </div>
  );
}
