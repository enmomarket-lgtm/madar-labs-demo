/* Registering starts with one question: a delivery, or a lab sample? The lab asked for it at the warehouse and at the lab manager.
   The lab's own entry, on the samples page, is for samples only. */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import type { SampleInput } from "@/api/lab-api";
import { useSession } from "@/app/session";
import { Assume } from "@/components/assume";
import { Segmented } from "@/components/segmented";
import type { RoleId } from "@/domain/types";
import { ReceiveForm, type Draft } from "./receive-form";
import { SampleForm } from "./sample-form";

interface Drafts { what: "delivery" | "sample"; delivery?: Draft; sample?: SampleInput }
// what was cancelled can be brought back from the toast, by the same person
let cancelled: (Drafts & { by: RoleId }) | null = null;

interface Props { back: string; /** the lab's own entry: no delivery there */ samplesOnly?: boolean }

/** Each visit starts a new form, also when Undo is pressed while another one is open. */
export function NewRecord(props: Props) {
  const { key } = useLocation();
  return <Forms key={key} {...props} />;
}

function Forms({ back, samplesOnly }: Props) {
  const { t } = useTranslation(), { user } = useSession(), navigate = useNavigate(), { pathname: here } = useLocation();
  const [start] = useState(() => (cancelled?.by === user.id ? cancelled : null));
  useEffect(() => { cancelled = null; }, []);
  const [what, setWhat] = useState<Drafts["what"]>(samplesOnly ? "sample" : start?.what ?? "delivery");
  // what was typed in one form is still there after a look at the other
  const [delivery, setDelivery] = useState(start?.delivery), [sample, setSample] = useState(start?.sample);
  const cancel = () => {
    const hasDelivery = !!delivery && !!(delivery.materialId || delivery.name || delivery.query || delivery.qty), hasSample = !!sample && !!(sample.name || sample.qty || sample.source || sample.note);
    void navigate(back);
    if (hasDelivery || hasSample) toast(t(hasDelivery ? "n.discarded" : "ls.discarded"), { id: "discard", action: { label: t("f.undo"), onClick: () => { cancelled = { by: user.id, what, delivery, sample }; void navigate(here); } } });
  };
  const choice = samplesOnly ? undefined : (
    <div className="mt-3 flex items-center gap-1.5">
      <Segmented name="what" label={t("n.what")} value={what} onChange={setWhat} options={[{ value: "delivery", id: "what-delivery", label: t("n.delivery") }, { value: "sample", id: "what-sample", label: t("ls.one") }]} />
      <Assume id="entry" />
    </div>
  );
  return what === "sample" ? <SampleForm choice={choice} back={back} kept={sample} onKeep={setSample} onClose={cancel} /> : <ReceiveForm choice={choice} kept={delivery} onKeep={setDelivery} onClose={cancel} />;
}
