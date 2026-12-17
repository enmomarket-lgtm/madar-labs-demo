/* After a delivery was accepted: what production found while using it. The lab writes it, Purchasing is told, and it shows when the supplier is searched. */
import { Factory, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useAddRemark } from "@/api/hooks";
import { Assume } from "@/components/assume";
import { Field, messageId } from "@/components/field";
import { Banner, Count, Section } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { Receipt } from "@/domain/types";
import { formatStamp } from "@/lib/format";

export function UseRemarks({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), add = useAddRemark();
  const [open, setOpen] = useState(false), [text, setText] = useState(""), [tried, setTried] = useState(false);
  // only a delivery that was accepted reaches production
  if (r.kind !== "delivery" || !r.release?.sent || r.decision?.kind === "reject") return null;
  const error = tried && !text.trim() ? t("u.err") : "";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!text.trim()) return document.getElementById("use-text")?.focus();
    add.mutate({ id: r.id, text }, { onSuccess: () => { setOpen(false); setText(""); setTried(false); toast(t("u.done"), { id: "use" }); } });
  };
  return (
    <Section title={<>{t("u.title")} {r.remarks.length ? <Count>{r.remarks.length}</Count> : null}</>} marks={<Assume id="useremark" />}
      aside={open ? null : <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => { setOpen(true); window.setTimeout(() => document.getElementById("use-text")?.focus(), 60); }}><Plus aria-hidden />{t("u.add")}</Button>}>
      {r.remarks.map((x) => <Banner key={x.id} icon={Factory} tone="warn" title={<bdi>{x.text}</bdi>}><bdi>{x.by}</bdi> · {formatStamp(x.at)} · {t("u.told")}</Banner>)}
      {open ? (
        <form noValidate onSubmit={submit} className="flex flex-col gap-3 rounded-2xl bg-secondary p-4">
          <Field id="use-text" label={t("u.label")} error={error} hint={t("u.hint")}>
            <Textarea id="use-text" dir="auto" rows={2} className="bg-card" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!!error || undefined} aria-describedby={messageId("use-text", true)} />
          </Field>
          <div className="flex gap-2"><Button type="submit" variant="outline" className="rounded-full bg-card" disabled={add.isPending}>{t("u.save")}</Button><Button type="button" variant="ghost" className="rounded-full" onClick={() => { setOpen(false); setTried(false); }}>{t("n.cancel")}</Button></div>
        </form>
      ) : !r.remarks.length ? <p className="text-[0.8125rem] text-muted-foreground">{t("u.none")}</p> : null}
    </Section>
  );
}
