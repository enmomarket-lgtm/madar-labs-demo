/* Pieces shared by the two kinds of file: the frame of an open file, the manager's decision, the recorded decision, a dialog. */
import { Ban, Check, RotateCcw, Square, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps, type FormEvent, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { paneBar, paneBody } from "@/app/app-shell";
import { Banner, Code } from "@/components/lab";
import { Tracker, type TrackerStep } from "@/components/tracker";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Assume } from "@/components/assume";
import type { DevStatus, FileDecision } from "@/domain/types";
import { formatStamp } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Button shapes of this screen area: pills, one primary per view. */
export const btn = {
  primary: "h-10 rounded-full px-5 shadow-[0_6px_16px_-8px_var(--primary)]",
  plain: "h-10 rounded-full border-control bg-card px-4",
  small: "h-8 rounded-full border-control bg-card px-3",
  danger: "h-10 rounded-full bg-bad-solid px-5 text-white hover:bg-bad-solid/85",
};

/** The progress line of a file: stages before `current` are done; a closed file ends on its result. */
export function fileSteps(labels: string[], current: number, status: DevStatus): TrackerStep[] {
  const closed = status === "approved" || status === "rejected" || status === "stopped";
  return labels.map((label, i) => ({
    key: String(i),
    label,
    status: i === labels.length - 1 && closed ? (status === "approved" ? "result-ok" : "result-bad") : i < current ? "done" : i === current ? "current" : "todo",
  }));
}

interface Saver<T> {
  mutate: (value: T, options?: { onSuccess?: () => void; onError?: () => void; onSettled?: () => void }) => void;
}
/**
 * Saves a change to the open file. A second change made before the first answer comes back
 * starts from what was just sent, so quick steps in a row never undo each other.
 * A change asked for later, from a message that is still on screen, starts from the file as it is by then and never from the copy
 * that message was made with. A change that leaves the file as it is saves nothing.
 */
export function useCommit<T>(file: T, save: Saver<T>) {
  const { t } = useTranslation();
  const sent = useRef<T | null>(null), latest = useRef(file);
  useEffect(() => { latest.current = file; });
  return (change: (from: T) => T, done?: () => void) => {
    const from = sent.current ?? latest.current, next = change(from);
    if (next === from) return;
    sent.current = next;
    save.mutate(next, {
      onSuccess: done,
      onError: () => toast.error(t("dvx.saveErr")),
      onSettled: () => { if (sent.current === next) sent.current = null; },
    });
  };
}

export const FieldError = ({ id, children }: { id?: string; children: ReactNode }) => (
  <p id={id} role="alert" className="flex items-center gap-1.5 text-[0.8125rem] text-bad"><TriangleAlert aria-hidden className="size-3.5 shrink-0" /><span>{children}</span></p>
);

/** A label, its control and the error right under it. The control carries `id`, and `aria-describedby={id + "-err"}` when there is an error. */
export function Field({ id, label, error, className, children }: { id: string; label: ReactNode; error?: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error ? <FieldError id={`${id}-err`}>{error}</FieldError> : null}
    </div>
  );
}

export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex gap-1.5"><dt className="flex-none text-muted-foreground">{label}</dt><dd className="font-medium">{children}</dd></div>
);

/** An open file: its name and facts, the progress line, the content that scrolls, and the bar of actions at the bottom. */
export function FileFrame({ name, code, formulas, facts, actions, steps, bar, titleRef, children }: {
  name: string; code: string; /** existing products: formulas are an assumed part of the file */ formulas?: boolean; facts: ReactNode; actions: ReactNode; steps: TrackerStep[]; bar: ReactNode; titleRef: Ref<HTMLHeadingElement>; children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex flex-none flex-col gap-4.5 px-4 pt-4 pb-4 lg:px-6 lg:pt-5.5">
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2.5">
          <div className="min-w-0 flex-1 basis-64">
            <div className="flex flex-wrap items-center gap-1.5"><h2 ref={titleRef} tabIndex={-1} className="text-[1.375rem] leading-tight lg:text-[1.625rem] font-bold outline-none"><bdi>{name}</bdi></h2><Assume id="develop" />{formulas ? <Assume id="formulas" /> : null}</div>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-x-5.5 gap-y-0.5 text-[0.8125rem]">
              <Code>{code}</Code>
              <dl className="flex flex-wrap gap-x-5.5 gap-y-0.5">{facts}</dl>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </div>
        <Tracker steps={steps} label={t("dvx.progress")} />
      </div>
      <div className={paneBody}><div className="flex flex-col gap-5.5 px-4 pt-1 pb-6 lg:px-6">{children}</div></div>
      <div className={cn(paneBar, "flex min-h-[76px] flex-none flex-wrap items-center gap-3 border-t border-line px-4 py-3.5 lg:px-6")}>{bar}</div>
    </>
  );
}

/** What was decided, by whom and when. It stays on the file for good. */
export function Decided({ status, decision }: { status: DevStatus; decision?: FileDecision }) {
  const { t } = useTranslation();
  if (!decision) return null;
  return (
    <Banner icon={status === "approved" ? Check : status === "rejected" ? X : Square} tone={status === "approved" ? "ok" : status === "rejected" ? "bad" : "neutral"} title={t("dv.st." + status)}>
      <span className="block"><bdi>{decision.why}</bdi></span>
      <span className="block text-[0.8125rem] text-muted-foreground">{t("f.by", { by: decision.by, at: formatStamp(decision.at) })}</span>
    </Banner>
  );
}

export type Choice = "approve" | "more" | "reject";
const CHOICE_ICON: Record<Choice, LucideIcon> = { approve: Check, more: RotateCcw, reject: Ban };

/** The lab manager's decision on a file. Anything but an approval needs a written reason. */
export function DecisionForm({ withMore, onDecide }: { withMore: boolean; onDecide: (choice: Choice, why: string) => void }) {
  const { t } = useTranslation();
  const [choice, setChoice] = useState<Choice | "">(""), [why, setWhy] = useState(""), [tried, setTried] = useState(false);
  const whyField = useRef<HTMLTextAreaElement>(null);
  const choices: Choice[] = withMore ? ["approve", "more", "reject"] : ["approve", "reject"];
  const needWhy = choice === "reject" || choice === "more", whyMissing = tried && needWhy && !why.trim();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!choice) return;
    if (needWhy && !why.trim()) { whyField.current?.focus(); return; }
    onDecide(choice, why.trim());
  };
  return (
    <form noValidate onSubmit={submit}>
      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-2.5"><h2 className="text-base font-bold">{t("dv.decide")}</h2></legend>
        <div className={cn("grid gap-3 @max-[640px]/detail:grid-cols-1", withMore ? "grid-cols-3" : "grid-cols-2")}>
          {choices.map((k) => {
            const Icon = CHOICE_ICON[k];
            return (
              <label key={k} className="relative flex cursor-pointer">
                <input type="radio" name="file-decision" value={k} checked={choice === k} onChange={() => setChoice(k)} className="peer sr-only" />
                <span className="grid flex-1 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 rounded-[14px] border border-control px-4.5 py-4 transition-colors peer-checked:border-primary peer-checked:bg-primary-soft peer-checked:shadow-[inset_0_0_0_1px_var(--primary)] peer-focus-visible:ring-3 peer-focus-visible:ring-ring/50 hover:bg-secondary peer-checked:hover:bg-primary-soft [&>svg]:text-ink-2 peer-checked:[&>svg]:text-primary-text">
                  <Icon aria-hidden className="row-span-2 mt-0.5 size-5" />
                  <b className="font-semibold">{t("dv." + k)}</b>
                  <span className="text-[0.8125rem] text-muted-foreground">{t(`dv.${k}.s`)}</span>
                </span>
              </label>
            );
          })}
        </div>
        {tried && !choice ? <FieldError>{t("dvx.pick")}</FieldError> : null}
        {needWhy ? (
          <Field id="dev-why" label={t("d.why")} error={whyMissing ? t("d.whyErr") : undefined}>
            <Textarea ref={whyField} id="dev-why" dir="auto" rows={2} value={why} onChange={(e) => setWhy(e.target.value)} aria-invalid={whyMissing || undefined} aria-describedby={whyMissing ? "dev-why-err" : undefined} className="bg-card" />
          </Field>
        ) : null}
        <div><Button type="submit" className={btn.primary}>{t("dv.confirm")}</Button></div>
      </fieldset>
    </form>
  );
}

/** The inside of a dialog: a heading with its close button, then the content. */
export function Modal({ title, text, className, children, ...props }: { title: string; text: ReactNode } & Omit<ComponentProps<typeof DialogContent>, "title">) {
  const { t } = useTranslation();
  return (
    <DialogContent showCloseButton={false} className={cn("gap-0 rounded-[18px] p-0 sm:max-w-md", className)} {...props}>
      <div className="flex items-start gap-3 px-5 pt-4 pb-3">
        <DialogHeader className="min-w-0 flex-1 gap-1">
          <DialogTitle className="text-lg leading-snug font-bold">{title}</DialogTitle>
          <DialogDescription>{text}</DialogDescription>
        </DialogHeader>
        <DialogClose asChild><Button type="button" variant="ghost" size="icon" className="flex-none rounded-full" aria-label={t("dlg.close")} title={t("dlg.close")}><X aria-hidden /></Button></DialogClose>
      </div>
      {children}
    </DialogContent>
  );
}
