/* Registering starts with one question: a delivery, or a lab sample? The lab asked for it at the warehouse and at the lab manager.
   The lab's own entry, on the samples page, is for samples only. */
import { useEffect, useRef, useState } from "react";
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
  /** Says that a form with something in it was left, and offers it back. */
  const offerBack = (now: Drafts) => {
    const { delivery: dl, sample: sm } = now;
    const hasDelivery = !!dl && !!(dl.materialId || dl.name || dl.query || dl.qty), hasSample = !!sm && !!(sm.name || sm.qty || sm.source || sm.note);
    if (hasDelivery || hasSample) toast(t(hasDelivery ? "n.discarded" : "ls.discarded"), { id: "discard", action: { label: t("f.undo"), onClick: () => { cancelled = { by: user.id, ...now }; void navigate(here); } } });
  };
  /** Registered or cancelled: nothing is left behind. */
  const settled = useRef(false), latest = useRef<Drafts>({ what, delivery, sample }), leave = useRef(offerBack);
  useEffect(() => { latest.current = { what, delivery, sample }; leave.current = offerBack; });
  // left another way (the phone's Back, a tab of the menu, an alert): the same message as Cancel, so a slip does not cost the whole form
  useEffect(() => {
    const since = performance.now();
    // a form that goes the instant it came was never used: React's development check mounts everything twice
    return () => { if (!settled.current && performance.now() - since > 50) leave.current(latest.current); };
  }, []);
  const cancel = () => {
    settled.current = true;
    void navigate(back);
    offerBack({ what, delivery, sample });
  };
  /** From the press on Register: the request is on its way. A refused one leaves the form open, to be offered back like any other. */
  const sending = (going: boolean) => { settled.current = going; };
  const choice = samplesOnly ? undefined : (
    <div className="mt-3 flex items-center gap-1.5">
      <Segmented name="what" label={t("n.what")} value={what} onChange={setWhat} options={[{ value: "delivery", id: "what-delivery", label: t("n.delivery") }, { value: "sample", id: "what-sample", label: t("ls.one") }]} />
      <Assume id="entry" />
    </div>
  );
  return what === "sample" ? <SampleForm choice={choice} back={back} kept={sample} onKeep={setSample} onClose={cancel} onSending={sending} /> : <ReceiveForm choice={choice} kept={delivery} onKeep={setDelivery} onClose={cancel} onSending={sending} />;
}
