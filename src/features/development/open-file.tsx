/* Opening a file for an existing product. The lab manager or the deputy, who hand work out, name the chemist in charge and
   give the formula in production it starts from, typed or pasted from a spreadsheet. That formula becomes V00 and is never
   changed: each change the chemist makes is a new version beside it. */
import { FilePlus2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useCreateDevelopment, useDevelopments, useLookups } from "@/api/hooks";
import { PersonAvatar } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formulaTotal, parseFormulaLines, parsePropertyLines } from "@/domain/rules";
import { ChoiceCard } from "@/features/work/detail-parts";
import { initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";
import { btn, Field, FieldError, Modal } from "./parts";
import "./strings";

const BLANK = { name: "", base: "", owner: "", note: "", parts: "", props: "" };
type Key = keyof typeof BLANK;
/** The order the fields come in, so the first one with a problem gets the focus. */
const ORDER: Key[] = ["name", "base", "owner", "note", "parts", "props"];
const hint = "text-[0.8125rem] text-muted-foreground";

export function OpenFile({ onOpened }: { onOpened: (id: string) => void }) {
  const { t } = useTranslation();
  const create = useCreateDevelopment(), chemists = useLookups().data?.chemists ?? [], files = useDevelopments().data ?? [];
  const [open, setOpen] = useState(false), [form, setForm] = useState(BLANK), [tried, setTried] = useState(false);

  const formula = parseFormulaLines(form.parts), props = parsePropertyLines(form.props);
  const parts = Object.fromEntries(formula.rows.map((r) => [r.name, r.value])), total = formulaTotal({ parts });
  const problem: Partial<Record<Key, string>> = {};
  for (const k of ["name", "base", "note"] as const) if (!form[k].trim()) problem[k] = t("dv.required");
  if (!form.owner) problem.owner = t("dvn.ownerErr");
  if (formula.bad.length) problem.parts = t("dvn.bad", { lines: formula.bad.join(" · ") });
  else if (!formula.rows.length) problem.parts = t("dvn.partsNone");
  else if (total !== 100) problem.parts = t("dvn.partsErr", { total });
  if (props.bad.length) problem.props = t("dvn.bad", { lines: props.bad.join(" · ") });
  else if (!props.rows.length) problem.props = t("dvn.propsNone");
  const shown = (k: Key) => (tried ? problem[k] : undefined);

  const control = (k: Exclude<Key, "owner">, extra?: string) => ({
    id: `dvn-${k}`, name: k, dir: "auto", value: form[k], "aria-invalid": !!shown(k) || undefined,
    "aria-describedby": [shown(k) ? `dvn-${k}-err` : "", extra ?? ""].filter(Boolean).join(" ") || undefined,
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value })),
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTried(true);
    const first = ORDER.find((k) => problem[k]);
    if (first) { e.currentTarget.querySelector<HTMLElement>(first === "owner" ? "input[name=dvn-owner]" : `#dvn-${first}`)?.focus(); return; }
    create.mutate(
      { name: form.name.trim(), base: form.base.trim(), owner: form.owner, note: form.note.trim(), parts, results: Object.fromEntries(props.rows.map((r) => [r.name, r.value])) },
      { onSuccess: (d) => { setOpen(false); toast(t("dvn.opened", { id: d.id, name: d.owner })); onOpened(d.id); }, onError: () => toast.error(t("dvx.saveErr")) },
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setForm(BLANK); setTried(false); } }}>
      <DialogTrigger asChild><Button type="button" variant="outline" className={cn(btn.plain, "w-full")}><FilePlus2 aria-hidden />{t("dvn.button")}</Button></DialogTrigger>
      <Modal title={t("dvn.title")} text={t("dvn.sub")} className="sm:max-w-xl">
        <form noValidate onSubmit={submit}>
          <div className="flex max-h-[min(68dvh,640px)] flex-col gap-3.5 overflow-y-auto px-5 pt-1.5 pb-4">
            <Field id="dvn-name" label={t("dvn.name")} error={shown("name")}><Input autoFocus autoComplete="off" className="h-9" {...control("name")} /></Field>
            <Field id="dvn-base" label={t("dvn.base")} error={shown("base")}>
              <Input autoComplete="off" className="h-9" placeholder={t("dvn.basePh")} {...control("base")} />
            </Field>
            <fieldset className="flex min-w-0 flex-col gap-1.5" aria-describedby={shown("owner") ? "dvn-owner-err" : undefined}>
              <legend className="mb-1.5 text-sm font-medium">{t("dvn.owner")}</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {chemists.map((name, i) => {
                  const n = files.filter((f) => f.owner === name && f.status === "testing").length;
                  return (
                    <ChoiceCard key={name} name="dvn-owner" id={`dvn-owner-${i}`} value={name} checked={form.owner === name} onChange={(owner) => setForm((f) => ({ ...f, owner }))}
                      visual={<PersonAvatar initials={initialsOf(name)} className="size-8" />} title={<bdi>{name}</bdi>} text={n ? t("dvn.load", { count: n }) : t("dvn.free")} />
                  );
                })}
              </div>
              {shown("owner") ? <FieldError id="dvn-owner-err">{shown("owner")}</FieldError> : null}
            </fieldset>
            <Field id="dvn-note" label={t("dvn.note")} error={shown("note")}><Textarea rows={2} placeholder={t("dvn.notePh")} {...control("note")} /></Field>
            <Field id="dvn-parts" label={t("dvn.parts")} error={shown("parts")}>
              <p id="dvn-parts-hint" className={hint}>{t("dvn.partsHint")}</p>
              <Textarea rows={6} spellCheck={false} className="font-mono text-[0.8125rem]" placeholder={"Eau déminéralisée 76,4\nSLES 70 % 8\n…"} {...control("parts", "dvn-parts-hint dvn-parts-total")} />
              {/* read back as it is understood, before anything is sent */}
              <p id="dvn-parts-total" aria-live="polite" className={cn(hint, formula.rows.length && total === 100 && !formula.bad.length && "text-ok")}>
                {formula.rows.length ? t("dvn.partsRead", { count: formula.rows.length, total }) : null}
              </p>
            </Field>
            <Field id="dvn-props" label={t("dvn.props")} error={shown("props")}>
              <p id="dvn-props-hint" className={hint}>{t("dvn.propsHint")}</p>
              <Textarea rows={4} spellCheck={false} className="font-mono text-[0.8125rem]" placeholder={"pH 7,4\nAspect: limpide\n…"} {...control("props", "dvn-props-hint")} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <DialogClose asChild><Button type="button" variant="outline" className={btn.plain}>{t("imp.cancel")}</Button></DialogClose>
            <Button type="submit" className={btn.primary} disabled={create.isPending}>{t("dvn.open")}</Button>
          </div>
        </form>
      </Modal>
    </Dialog>
  );
}
