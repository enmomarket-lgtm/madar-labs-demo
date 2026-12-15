/* Bag labels: the label stuck on each finished-product bag, filled in here and printed instead of written on the paper form.
   Beside the form, the label exactly as it will print. Nothing goes to the server: what stays the same from one bag to the
   next is kept on this computer, so a run of bags is the same few fields, then "Next bag", then print. */
import { ArrowRight, Printer } from "lucide-react";
import { useEffect, useState, type ChangeEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { LIVE } from "@/api/client";
import { Card, PageLayout } from "@/app/app-shell";
import { Assume } from "@/components/assume";
import { Field, messageId } from "@/components/field";
import { usePrinter } from "@/components/print-out";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { announce } from "@/lib/announce";
import { cn } from "@/lib/utils";
import { LabelPaper, LabelSheet } from "./label-paper";
import { bagNumber, GRADES, invalid, loadLabel, nextBag, storeLabel, type BagLabel, type Grade, type Sheet, type Shift, type Washing } from "./model";
import "./strings";

type Typed = "line" | "product" | "batch" | "bag" | "color" | "weight" | "moisture" | "flex";
type Checked = "weight" | "moisture" | "bag";

/** A choice made with a row of buttons: its name above them (the buttons carry it for screen readers too). */
const Choice = ({ name, children, className }: { name: string; children: ReactNode; className?: string }) => (
  <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
    <span aria-hidden className="text-[0.8125rem] font-medium text-ink-2">{name}</span>
    {children}
  </div>
);

export function LabelsPage() {
  const { t } = useTranslation();
  const [start] = useState(() => loadLabel());
  const [label, setLabel] = useState<BagLabel>(start.label), [sheet, setSheet] = useState<Sheet>(start.sheet);
  // a field with something wrong in it says so once it is left, or when printing is asked
  const [left, setLeft] = useState<Partial<Record<Checked, boolean>>>({}), [tried, setTried] = useState(false);
  const [paper, print] = usePrinter();
  useEffect(() => { storeLabel(label, sheet); }, [label, sheet]);

  const set = <K extends keyof BagLabel>(key: K, value: BagLabel[K]) => setLabel((l) => ({ ...l, [key]: value }));
  const bad = invalid(label);
  const error = (key: Checked) => (bad[key] && (left[key] || tried) ? t(`lb.err.${key}`) : undefined);
  const typed = (key: Typed, extra: Partial<React.ComponentProps<"input">> = {}) => {
    const problem = key === "weight" || key === "moisture" || key === "bag" ? error(key) : undefined;
    return {
      // the label is written in English: "13 M.L" must not read "M.L 13" on an Arabic screen
      id: `lb-${key}`, value: label[key], dir: "auto", autoComplete: "off", maxLength: 40, ...extra,
      onChange: (e: ChangeEvent<HTMLInputElement>) => set(key, e.target.value),
      onBlur: key === "weight" || key === "moisture" || key === "bag" ? () => setLeft((s) => ({ ...s, [key]: true })) : undefined,
      "aria-invalid": problem ? true : undefined, "aria-describedby": messageId(`lb-${key}`, problem),
    };
  };

  const next = () => {
    const n = nextBag(label);
    setLabel(n); setTried(false); setLeft({});
    announce(t("lb.nextDone", { bag: n.bag }));
  };
  const printLabel = () => {
    const wrong = (["bag", "weight", "moisture"] as const).find((k) => bad[k]);
    if (wrong) { setTried(true); document.getElementById(`lb-${wrong}`)?.focus(); announce(t("lb.fix")); return; }
    if (LIVE) print(<LabelSheet label={label} sheet={sheet} />);
    else toast(t("rp.printSim"), { id: "print" });
  };

  const hand = { value: "" as const, label: t("lb.hand") };
  return (
    <PageLayout title={t("lb.title")} text={t("lb.sub")} actions={<>
      <Button type="button" variant="outline" className="h-10 rounded-full px-4.5" onClick={next} disabled={bagNumber(label.bag) == null}><ArrowRight aria-hidden className="rtl:-scale-x-100" />{t("lb.next")}</Button>
      <Button type="button" className="h-10 rounded-full px-5" onClick={printLabel}><Printer aria-hidden />{t("lb.print")}</Button>
    </>}>
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1fr)_auto]">
        <Card aria-label={t("lb.form")} className="@container flex flex-col gap-5 p-4 md:p-5.5">
          <div className="grid gap-4 @lg:grid-cols-2">
            <Field id="lb-line" label={t("lb.line")}><Input {...typed("line")} /></Field>
            <Field id="lb-product" label={t("lb.product")}><Input {...typed("product")} /></Field>
            <Field id="lb-date" label={t("lb.date")}><Input id="lb-date" type="date" value={label.date} onChange={(e) => set("date", e.target.value)} /></Field>
            <Choice name={t("lb.shift")}>
              <Segmented<Shift> label={t("lb.shift")} value={label.shift} onChange={(v) => set("shift", v)} options={[{ value: "am", label: t("lb.am") }, { value: "pm", label: t("lb.pm") }, hand]} />
            </Choice>
            <Field id="lb-batch" label={t("lb.batch")}><Input {...typed("batch", { maxLength: 24 })} /></Field>
            <Field id="lb-bag" label={t("lb.bag")} error={error("bag")}><Input {...typed("bag", { inputMode: "numeric", maxLength: 6 })} /></Field>
            <Choice name={t("lb.grade")} className="@lg:col-span-2">
              <Segmented<Grade> label={t("lb.grade")} value={label.grade} onChange={(v) => set("grade", v)} options={[...GRADES.map((g) => ({ value: g, label: g })), hand]} />
            </Choice>
            <Field id="lb-weight" label={t("lb.weight")} error={error("weight")}><Input {...typed("weight", { inputMode: "decimal", maxLength: 8 })} /></Field>
            <Field id="lb-moisture" label={t("lb.moisture")} error={error("moisture")} marks={<Assume id="labelMoisture" />}><Input {...typed("moisture", { inputMode: "decimal", maxLength: 6 })} /></Field>
            <Field id="lb-color" label={t("lb.color")}><Input {...typed("color")} /></Field>
            <Field id="lb-flex" label={t("lb.flex")} marks={<Assume id="labelFlexUnit" />}><Input {...typed("flex")} /></Field>
            <Choice name={t("lb.washing")} className="@lg:col-span-2">
              <Segmented<Washing> label={t("lb.washing")} value={label.washing} onChange={(v) => set("washing", v)} options={[{ value: "hot", label: t("lb.hot") }, { value: "cold", label: t("lb.cold") }, hand]} />
            </Choice>
          </div>
          <div className="flex flex-col gap-3 border-t pt-4">
            <Choice name={t("lb.sheet")}>
              <Segmented<Sheet> label={t("lb.sheet")} value={sheet} onChange={setSheet} options={[{ value: "a4", label: t("lb.a4") }, { value: "a5", label: t("lb.a5") }]} />
            </Choice>
            <p className="flex items-start gap-1.5 text-[0.8125rem] text-muted-foreground"><span>{t("lb.kept")}</span><Assume id="labelKept" /></p>
          </div>
        </Card>
        <Card aria-label={t("lb.preview")} className="flex flex-col gap-3 p-4 md:p-5">
          <h3 className="text-[0.8125rem] font-semibold text-ink-2">{t("lb.preview")}</h3>
          <div className="grid place-items-center rounded-xl bg-muted p-4 max-sm:p-2">
            {/* the label is drawn at its printed size, and shown smaller where the screen is narrow */}
            <div className="shadow-panel max-sm:[zoom:0.6] lg:[zoom:0.72] xl:[zoom:0.82] 2xl:[zoom:1]"><LabelPaper label={label} /></div>
          </div>
        </Card>
      </div>
      {paper}
    </PageLayout>
  );
}
