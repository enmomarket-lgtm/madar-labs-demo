/* A new product: from the request, through research, raw materials and trial formulas, to the manager's decision. It can be stopped on the way. */
import { FlaskConical, Plus, RotateCcw, Square, TestTubes } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { toast } from "sonner";
import { useMaterials, useSamples, useSaveProject } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Code, Count, FileStatus, Section } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { seesResults } from "@/domain/queues";
import type { Project } from "@/domain/types";
import { formatDate } from "@/lib/format";
import { useSaveOnLeave } from "@/lib/use-autosave";
import { cn } from "@/lib/utils";
import { btn, Decided, DecisionForm, Fact, Field, FieldError, FileFrame, fileSteps, Modal, useCommit, type Choice } from "./parts";

const VERSION = "Version"; // the lab's own word, the same in the three languages
const th = "bg-secondary px-3 py-2 text-start text-[0.8125rem] font-semibold text-muted-foreground";
const td = "border-b border-line px-3 py-3 text-start align-top";

/** Stopping needs a written reason. The file stays in the list and in the archive. */
function StopProject({ name, onStop, onStopped }: { name: string; onStop: (why: string) => void; onStopped: () => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false), [why, setWhy] = useState(""), [tried, setTried] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null), stopped = useRef(false);
  const missing = tried && !why.trim();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!why.trim()) { field.current?.focus(); return; }
    stopped.current = true;
    onStop(why.trim());
    setOpen(false);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setWhy(""); setTried(false); } }}>
      <DialogTrigger asChild><Button type="button" variant="outline" size="sm" className={btn.small}><Square aria-hidden />{t("dv.stop")}</Button></DialogTrigger>
      {/* once stopped, the button that opened this is gone: reading goes back to the file's name */}
      <Modal title={t("dv.stop")} text={<bdi>{name}</bdi>} onCloseAutoFocus={(e) => { if (stopped.current) { e.preventDefault(); onStopped(); } }}>
        <form noValidate onSubmit={submit}>
          <div className="px-5 pt-1.5 pb-4">
            <Field id="stop-why" label={t("dv.stopWhy")} error={missing ? t("d.whyErr") : undefined}>
              <Textarea ref={field} id="stop-why" dir="auto" rows={3} autoFocus value={why} onChange={(e) => setWhy(e.target.value)} aria-invalid={missing || undefined} aria-describedby={missing ? "stop-why-err" : undefined} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <DialogClose asChild><Button type="button" variant="outline" className={btn.plain}>{t("imp.cancel")}</Button></DialogClose>
            <Button type="submit" className={btn.danger}>{t("dv.stopConfirm")}</Button>
          </div>
        </form>
      </Modal>
    </Dialog>
  );
}

export function ProjectDetail({ file }: { file: Project }) {
  const { t } = useTranslation(), { user } = useSession();
  const commit = useCommit(file, useSaveProject());
  const { data: allMaterials = [] } = useMaterials(), { data: allSamples = [] } = useSamples();
  const [research, setResearch] = useState<string | null>(null);
  const [trial, setTrial] = useState({ note: "", result: "" }), [trialTried, setTrialTried] = useState(false);
  const [noTrial, setNoTrial] = useState(false);
  const title = useRef<HTMLHeadingElement>(null), trialNote = useRef<HTMLInputElement>(null);

  const mgr = user.id === "mgr", lab = seesResults(user.id);
  const canStop = lab && (file.status === "testing" || file.status === "decision");
  const editable = user.id === "chem" && file.status === "testing";
  const stage = file.status === "testing" ? (file.materials.length ? (file.trials.length ? 3 : 2) : 1) : file.status === "stopped" ? file.stage : 4;
  const chosen = file.materials.flatMap((id) => allMaterials.filter((m) => m.id === id));
  // lab samples sit beside the catalogue; only the lab knows them, so only the lab sees them here
  const chosenSamples = lab ? file.materials.flatMap((id) => allSamples.filter((s) => s.id === id)) : [];
  const toAdd = allMaterials.filter((m) => !file.materials.includes(m.id));
  const samplesToAdd = allSamples.filter((s) => !file.materials.includes(s.id));
  const noteMissing = trialTried && !trial.note.trim();
  const backToTitle = () => title.current?.focus();

  /** Every change carries the research notes as typed, so a note still in the field is never lost. */
  const change = (step: (p: Project) => Project, done?: () => void) => commit((p) => step({ ...p, research: research ?? p.research }), done);

  const addTrial = (e: FormEvent) => {
    e.preventDefault();
    setTrialTried(true);
    const note = trial.note.trim(), result = trial.result.trim();
    if (!note) { trialNote.current?.focus(); return; }
    change((p) => ({ ...p, trials: [...p.trials, { code: "V" + String(p.trials.length).padStart(2, "0"), note, result }] }));
    setTrial({ note: "", result: "" });
    setTrialTried(false);
    setNoTrial(false);
    trialNote.current?.focus();
  };
  // the browser's Back sends no blur: notes still in the field are saved as the page goes
  useSaveOnLeave(() => { if (editable && research !== null && research !== file.research) change((p) => p); });
  const send = () => {
    // a trial typed and not added yet goes with the file: the manager decides on all of it
    const note = trial.note.trim(), result = trial.result.trim();
    if (!note && result) { setTrialTried(true); trialNote.current?.focus(); return; }
    if (!file.trials.length && !note) { setNoTrial(true); return; }
    change((p) => ({ ...p, trials: note ? [...p.trials, { code: "V" + String(p.trials.length).padStart(2, "0"), note, result }] : p.trials, status: "decision" }), () => { setTrial({ note: "", result: "" }); setTrialTried(false); toast(t("dv.sent")); backToTitle(); });
  };
  // sent by mistake: the chemist takes the file back, as long as the manager has not decided
  const takeBack = () => change((p) => (p.status === "decision" ? { ...p, status: "testing" } : p), () => { toast(t("dvx.tookBack")); backToTitle(); });
  const stop = (why: string) => change(
    (p) => ({ ...p, status: "stopped", stage, decision: { kind: "stop", why, by: user.name, at: Date.now() } }),
    () => toast(t("dv.stopped")),
  );
  const decide = (choice: Choice, why: string) => change(
    (p) => ({ ...p, status: choice === "approve" ? "approved" : "rejected", decision: { kind: choice === "approve" ? "approve" : "reject", why: why || t("dv.approve.s"), by: user.name, at: Date.now() } }),
    () => { toast(t("dv.decided")); backToTitle(); },
  );

  return (
    <FileFrame titleRef={title} name={file.name} code={file.id}
      facts={<><Fact label={t("dv.requester")}><bdi>{file.requester}</bdi></Fact><Fact label={t("dv.opened")}><bdi>{formatDate(file.createdAt)}</bdi></Fact></>}
      actions={<><FileStatus status={file.status} />{canStop ? <StopProject name={file.name} onStop={stop} onStopped={backToTitle} /> : null}</>}
      steps={fileSteps([t("dv.s.request"), t("dv.s.research"), t("dv.s.materials"), t("dv.s.trials"), t("dv.s.decision")], stage, file.status)}
      bar={editable ? (
        <>
          {noTrial ? <FieldError>{t("dv.errTrial")}</FieldError> : null}
          <div className="ms-auto"><Button type="button" className={btn.primary} onClick={send}>{t("dv.send")}</Button></div>
        </>
      ) : (
        <>
          <FileStatus status={file.status} />{file.status === "decision" && !mgr ? <span className="text-muted-foreground">{t("dv.waiting")}</span> : null}
          {file.status === "decision" && user.id === "chem" ? <Button type="button" variant="outline" className={cn(btn.plain, "ms-auto")} onClick={takeBack}><RotateCcw aria-hidden />{t("dvx.takeBack")}</Button> : null}
        </>
      )}>
      <Decided status={file.status} decision={file.decision} />
      {file.status === "decision" && mgr ? <DecisionForm withMore={false} onDecide={decide} /> : null}

      <Section title={t("dv.brief")}>
        <p><bdi>{file.brief}</bdi></p>
        {editable ? (
          <Field id="pr-research" label={t("dv.research")}>
            <Textarea id="pr-research" dir="auto" rows={2} value={research ?? file.research} onChange={(e) => setResearch(e.target.value)}
              onBlur={() => { if (research !== null && research !== file.research) change((p) => p); }} className="bg-card" />
          </Field>
        ) : (
          <div><span className="text-[0.8125rem] text-muted-foreground">{t("dv.research")}</span><p><bdi>{file.research || "—"}</bdi></p></div>
        )}
      </Section>

      <Section title={t("dv.rawMaterials")} aside={t("dv.linked")}>
        <div className="flex flex-wrap items-center gap-2">
          {chosen.map((m) => (
            <Link key={m.id} to={`/archive?module=raw&material=${encodeURIComponent(m.id)}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-control bg-card px-3 text-[0.8125rem] font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
              <FlaskConical aria-hidden className="size-3.5" /><bdi>{m.name}</bdi>
            </Link>
          ))}
          {chosenSamples.map((s) => (
            <Link key={s.id} to={`/raw/samples/${s.id}`} title={t("ls.one")}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-dashed border-control bg-card px-3 text-[0.8125rem] font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50">
              <TestTubes aria-hidden className="size-3.5" /><bdi>{s.name}</bdi><span className="sr-only"> · {t("ls.one")}</span>
            </Link>
          ))}
          {editable && toAdd.length + samplesToAdd.length ? (
            <Select value="" onValueChange={(id) => { if (id) change((p) => (p.materials.includes(id) ? p : { ...p, materials: [...p.materials, id] })); }}>
              <SelectTrigger aria-label={t("dv.addMaterial")} className="max-w-full rounded-full border-control bg-card px-3"><SelectValue placeholder={t("dv.addMaterial")} /></SelectTrigger>
              <SelectContent position="popper" align="start">
                {toAdd.map((m) => <SelectItem key={m.id} value={m.id}><bdi>{m.name}</bdi></SelectItem>)}
                {samplesToAdd.length ? (
                  <SelectGroup>
                    <SelectLabel>{t("nav.samples")}</SelectLabel>
                    {samplesToAdd.map((s) => <SelectItem key={s.id} value={s.id}><bdi>{s.name}</bdi></SelectItem>)}
                  </SelectGroup>
                ) : null}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      </Section>

      <Section title={<span className="inline-flex items-center gap-2">{t("dv.trials")} <Count>{file.trials.length}</Count></span>}>
        {file.trials.length ? (
          <table className="w-full border-collapse">
            <thead><tr><th scope="col" className={cn(th, "w-28")}>{VERSION}</th><th scope="col" className={th}>{t("dv.trialNote")}</th><th scope="col" className={th}>{t("dv.trialResult")}</th></tr></thead>
            <tbody>
              {file.trials.map((x) => (
                <tr key={x.code}><td className={td}><Code>{x.code}</Code></td><td className={td}><bdi>{x.note}</bdi></td><td className={td}><bdi>{x.result || "—"}</bdi></td></tr>
              ))}
            </tbody>
          </table>
        ) : <p className="py-3 text-muted-foreground">{t("dv.noTrials")}</p>}
        {editable ? (
          <form noValidate onSubmit={addTrial} className="flex flex-col gap-3 pt-1.5">
            <div className="grid grid-cols-2 gap-3 @max-[640px]/detail:grid-cols-1">
              <Field id="trial-note" label={t("dv.trialNote")} error={noteMissing ? t("dv.required") : undefined}>
                <Input ref={trialNote} id="trial-note" dir="auto" autoComplete="off" value={trial.note} onChange={(e) => setTrial({ ...trial, note: e.target.value })} aria-invalid={noteMissing || undefined} aria-describedby={noteMissing ? "trial-note-err" : undefined} className="h-9 bg-card" />
              </Field>
              <Field id="trial-result" label={t("dv.trialResult")}>
                <Input id="trial-result" dir="auto" autoComplete="off" value={trial.result} onChange={(e) => setTrial({ ...trial, result: e.target.value })} className="h-9 bg-card" />
              </Field>
            </div>
            <div><Button type="submit" variant="outline" size="sm" className={btn.small}><Plus aria-hidden />{t("dv.addTrial")}</Button></div>
          </form>
        ) : null}
      </Section>
    </FileFrame>
  );
}
