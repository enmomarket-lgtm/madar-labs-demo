/* What only a lab sample has: what it is for, a note, and the product files that use it. */
import { Layers } from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { toast } from "sonner";
import { useProjects, useSaveSample } from "@/api/hooks";
import type { SampleInput } from "@/api/lab-api";
import { Field } from "@/components/field";
import { Code } from "@/components/lab";
import { Segmented } from "@/components/segmented";
import { Textarea } from "@/components/ui/textarea";
import { useAutosave } from "@/lib/use-autosave";
import type { Receipt, SamplePurpose } from "@/domain/types";

const PURPOSES: SamplePurpose[] = ["new", "existing", "later"];

/** The purpose is a choice of three. The control names itself to a screen reader; the visible label is for the eye only. */
export function PurposeField({ value, onChange, className }: { value: SamplePurpose; onChange: (purpose: SamplePurpose) => void; className?: string }) {
  const { t } = useTranslation(), name = useId();
  return (
    <div className={className}>
      <span aria-hidden className="mb-1.5 block text-[0.8125rem] font-medium text-ink-2">{t("ls.purpose")}</span>
      {/* on a phone the three choices share the width, and a long one goes onto two lines */}
      <Segmented name={name} label={t("ls.purpose")} value={value} onChange={onChange}
        className="max-md:flex max-md:w-full max-md:flex-nowrap max-md:rounded-3xl max-md:*:min-w-0 max-md:*:flex-1 max-md:[&_span]:h-full max-md:[&_span]:rounded-[20px] max-md:[&_span]:px-2 max-md:[&_span]:py-1.5 max-md:[&_span]:text-center max-md:[&_span]:leading-tight max-md:[&_span]:whitespace-normal"
        options={PURPOSES.map((p) => ({ value: p, label: t("ls.purpose." + p) }))} />
    </div>
  );
}

export function SamplePanel({ receipt: r }: { receipt: Receipt }) {
  const { t } = useTranslation(), id = useId();
  const save = useSaveSample(), { data: projects = [] } = useProjects();
  // what is being changed here; null = show what is saved. The same sample can be open in the details panel too.
  const [purpose, setPurpose] = useState<SamplePurpose | null>(null);
  const usedIn = projects.filter((p) => p.materials.includes(r.id));
  // each change sends its own field only, so one never writes an old value over the other
  const change = (patch: Partial<Pick<SampleInput, "purpose" | "note">>) => save.mutateAsync({ id: r.id, patch }).then(() => toast(t("ls.saved"), { id: "ls-saved" }));
  const note = useAutosave(r.obs, (text) => change({ note: text }));
  return (
    <div className="flex flex-col gap-3.5">
      {/* the choice shows at once, before the answer comes back */}
      <PurposeField value={purpose ?? r.purpose} onChange={(next) => { setPurpose(next); change({ purpose: next }).catch(() => undefined).finally(() => setPurpose(null)); }} />
      <Field id={id} label={t("ls.note")} optional>
        <Textarea id={id} dir="auto" rows={2} className="bg-card" value={note.draft ?? r.obs} onChange={(e) => note.type(e.target.value)} onBlur={() => note.leave()} />
      </Field>
      {usedIn.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[0.8125rem] text-muted-foreground">{t("ls.usedIn")}</span>
          {usedIn.map((p) => (
            <Link key={p.id} to={`/new/${p.id}`} className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-control bg-card px-3 text-[0.8125rem] font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
              <Layers aria-hidden className="size-3.5" /><bdi>{p.name}</bdi> · <Code>{p.id}</Code>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
