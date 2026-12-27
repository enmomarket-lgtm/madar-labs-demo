/* Development of an existing product: the versions of its formula side by side, each checked to add up to 100 %. */
import { Check, Copy, RotateCcw, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useSaveDevelopment } from "@/api/hooks";
import { useSession } from "@/app/session";
import { Banner, Code, FileStatus, Section } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formulaTotal, latinDigits } from "@/domain/rules";
import type { Development, FormulaVersion } from "@/domain/types";
import { formatDate, formatStamp } from "@/lib/format";
import { useSaveOnLeave } from "@/lib/use-autosave";
import { cn } from "@/lib/utils";
import { DecisionReport } from "./decision-report";
import { btn, Decided, DecisionForm, Fact, Field, FieldError, FileFrame, fileSteps, useCommit, type Choice } from "./parts";

type Group = "parts" | "results";
/** What the chemist has typed into the latest version, as typed. */
interface Typed {
  code: string;
  parts: Record<string, string>;
  results: Record<string, string>;
  note?: string;
}

const toNumber = (text: string) => Number(latinDigits(text).replace(",", ".")) || 0;
const valueOf = (v: FormulaVersion, group: Group, row: string) => String(v[group][row] ?? "");

/** The file with the typed values placed in its latest version. */
function withTyped(file: Development, typed: Typed | null): Development {
  const i = file.versions.length - 1, v = file.versions[i];
  if (!typed || typed.code !== v.code) return file;
  const parts = { ...v.parts }, results = { ...v.results };
  for (const [row, text] of Object.entries(typed.parts)) parts[row] = toNumber(text);
  for (const [row, text] of Object.entries(typed.results)) results[row] = text.trim();
  return { ...file, versions: [...file.versions.slice(0, i), { ...v, parts, results, note: typed.note ?? v.note }] };
}

const cellBase = "border-b border-line px-3 py-2 text-end whitespace-nowrap";
const rowHead = "sticky start-0 z-1 min-w-[150px] border-b border-line bg-card py-2 ps-4 pe-3 text-start font-medium";
const changedCell = "bg-primary-soft font-semibold text-primary-text";

export function ExistingDetail({ file }: { file: Development }) {
  const { t } = useTranslation(), { user } = useSession();
  const commit = useCommit(file, useSaveDevelopment());
  const [typed, setTyped] = useState<Typed | null>(null);
  const [sendError, setSendError] = useState<"" | "total" | "results">("");
  const [added, setAdded] = useState("");
  const title = useRef<HTMLHeadingElement>(null);

  const shown = withTyped(file, typed), versions = shown.versions;
  const base = versions[0], last = versions[versions.length - 1], saved = file.versions[file.versions.length - 1];
  const mine = typed && typed.code === last.code ? typed : null;
  const mgr = user.id === "mgr", editable = user.id === "chem" && file.status === "testing";
  // the reference formula is never changed: a new version is made from it
  const canType = editable && versions.length > 1;
  const requests = file.requests ?? [], asked = requests.at(-1), earlier = file.status === "testing" ? requests.slice(0, -1) : requests;
  const stage = file.status === "testing" ? 2 : file.status === "decision" ? 3 : 4;

  const type = (change: (now: Typed) => Typed) => {
    setTyped((old) => change(old && old.code === last.code ? old : { code: last.code, parts: {}, results: {} }));
    setSendError("");
  };
  const keep = () => { if (JSON.stringify(shown) !== JSON.stringify(file)) commit((d) => withTyped(d, typed)); };
  // the browser's Back sends no blur: a value still in its cell is saved as the page goes
  useSaveOnLeave(() => { if (editable) keep(); });
  const backToTitle = () => title.current?.focus();
  // the message of a new version belongs to this file: it goes with the page
  useEffect(() => () => { toast.dismiss("version"); }, [file.id]);

  const addVersion = () => {
    const code = "V" + String(versions.length).padStart(2, "0");
    setAdded(code);
    setSendError("");
    commit((d) => {
      const now = withTyped(d, typed), from = now.versions[now.versions.length - 1];
      if (now.versions.some((v) => v.code === code)) return now; // pressed twice: the first press already made it
      const next: FormulaVersion = { code, note: "", parts: { ...from.parts }, results: Object.fromEntries(Object.keys(from.results).map((k) => [k, ""])), createdAt: Date.now() };
      return { ...now, versions: [...now.versions, next] };
    }, () => toast(t("dv.versionAdded", { v: code }), {
      id: "version", duration: 10_000,
      // made by mistake: it goes again, as long as it is still the last one
      action: { label: t("f.undo"), onClick: () => { setTyped(null); setAdded(""); commit((d) => (d.status === "testing" && d.versions.at(-1)?.code === code ? { ...d, versions: d.versions.slice(0, -1) } : d)); } },
    }));
  };
  const send = () => {
    if (formulaTotal(last) !== 100) { setSendError("total"); return; }
    if (Object.values(last.results).some((x) => x === "")) { setSendError("results"); return; }
    commit((d) => ({ ...withTyped(d, typed), status: "decision" }), () => { toast(t("dv.sent")); backToTitle(); });
  };
  // sent by mistake: the chemist takes the file back, as long as the manager has not decided
  const takeBack = () => commit((d) => (d.status === "decision" ? { ...d, status: "testing" } : d), () => { toast(t("dvx.tookBack")); backToTitle(); });
  const decide = (choice: Choice, why: string) => commit(
    (d) => (choice === "more" ? { ...d, status: "testing", requests: [...(d.requests ?? []), { why: why.trim(), by: user.name, at: Date.now() }] } : { ...d, status: choice === "approve" ? "approved" : "rejected", decision: { kind: choice, why: why || t("dv.approve.s"), by: user.name, at: Date.now() } }),
    () => { toast(t("dv.decided")); backToTitle(); },
  );

  const cell = (v: FormulaVersion, i: number, group: Group, row: string) => {
    const value = valueOf(v, group, row), changed = i > 0 && value !== "" && value !== valueOf(base, group, row);
    if (!canType || i !== versions.length - 1) return <td key={v.code} className={cn(cellBase, changed && changedCell)}><bdi>{value === "" ? "—" : value}</bdi></td>;
    return (
      <td key={v.code} className={cn(cellBase, "py-1.5", changed && changedCell)}>
        <Input dir="ltr" inputMode={group === "parts" ? "decimal" : undefined} autoComplete="off" aria-label={t("dv.cell", { row, v: v.code })}
          value={mine?.[group][row] ?? valueOf(saved, group, row)}
          onChange={(e) => { const text = e.target.value; type((now) => ({ ...now, [group]: { ...now[group], [row]: text } })); }}
          onBlur={() => {
            // a percentage is shown back as the number that was understood
            if (group === "parts") setTyped((now) => (now && now.parts[row] !== undefined ? { ...now, parts: { ...now.parts, [row]: String(toNumber(now.parts[row])) } } : now));
            keep();
          }}
          className="inline-block h-8 w-[76px] bg-card px-2 text-end font-normal text-foreground" />
      </td>
    );
  };
  const line = (group: Group, row: string) => (
    <tr key={group + row}><th scope="row" className={rowHead}><bdi>{row}</bdi></th>{versions.map((v, i) => cell(v, i, group, row))}</tr>
  );
  const errorText = sendError === "total" ? t("dv.errTotal", { v: last.code, n: formulaTotal(last) }) : sendError === "results" ? t("dv.errResults", { v: last.code }) : "";

  return (
    <FileFrame titleRef={title} name={file.name} code={file.id} formulas
      facts={<><Fact label={t("dv.basedOn")}><bdi>{file.base}</bdi></Fact><Fact label={t("dv.owner")}><bdi>{file.owner}</bdi></Fact></>}
      actions={<><FileStatus status={file.status} /><DecisionReport file={shown} /></>}
      steps={fileSteps([t("dv.s.sample"), t("dv.s.formulas"), t("dv.s.testing"), t("dv.s.decision"), t("step.result")], stage, file.status)}
      bar={editable ? (
        <>
          {errorText ? <FieldError>{errorText}</FieldError> : <span className="text-muted-foreground">{t("dv.versionsN", { count: versions.length })}</span>}
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" className={btn.plain} onClick={addVersion}><Copy aria-hidden />{t("dv.newVersion", { v: last.code })}</Button>
            <Button type="button" className={btn.primary} onClick={send}>{t("dv.send")}</Button>
          </div>
        </>
      ) : (
        <>
          <FileStatus status={file.status} />{file.status === "decision" && !mgr ? <span className="text-muted-foreground">{t("dv.waiting")}</span> : null}
          {file.status === "decision" && user.id === "chem" ? <Button type="button" variant="outline" className={cn(btn.plain, "ms-auto")} onClick={takeBack}><RotateCcw aria-hidden />{t("dvx.takeBack")}</Button> : null}
        </>
      )}>
      {asked && file.status === "testing" ? <Banner icon={RotateCcw} tone="warn" title={t("dv.asked")}><span className="block"><bdi>{asked.why}</bdi></span><span className="block text-[0.8125rem] text-muted-foreground"><bdi>{asked.by}</bdi> · {formatStamp(asked.at)}</span></Banner> : null}
      <Decided status={file.status} decision={file.decision} />
      {file.status === "decision" && mgr ? <DecisionForm withMore onDecide={decide} /> : null}
      <Section title={t("dv.compare")} aside={t("dv.compareHint")}>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a table that scrolls sideways must be reachable from the keyboard */}
        <div tabIndex={0} role="region" aria-label={t("dv.compare")} className="overflow-x-auto rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <table className="w-full border-collapse border-t border-line text-[0.8125rem]">
            <thead>
              <tr className="bg-secondary text-muted-foreground">
                <th scope="col" className={cn(rowHead, "bg-secondary font-semibold")}>{t("dv.component")}</th>
                {versions.map((v) => <th key={v.code} scope="col" className={cn(cellBase, "font-semibold")}><Code>{v.code}</Code></th>)}
              </tr>
            </thead>
            <tbody>
              {Object.keys(base.parts).map((row) => line("parts", row))}
              <tr className="font-semibold">
                <th scope="row" className={cn(rowHead, "font-semibold")}>{t("dv.total")}</th>
                {versions.map((v) => {
                  const total = formulaTotal(v), ok = total === 100, why = ok ? undefined : t("dv.errTotal", { v: v.code, n: total });
                  return (
                    <td key={v.code} title={why} className={cn(cellBase, !ok && "bg-bad-soft text-bad")}>
                      <span className="inline-flex items-center gap-1.5"><bdi>{total}</bdi>{ok ? <Check aria-hidden className="size-3.5" /> : <><TriangleAlert aria-hidden className="size-3.5" /><span className="sr-only">{why}</span></>}</span>
                    </td>
                  );
                })}
              </tr>
              <tr><th scope="colgroup" colSpan={versions.length + 1} className="border-b border-border px-4 pt-4 pb-2 text-start text-xs font-semibold text-muted-foreground">{t("dv.results")}</th></tr>
              {Object.keys(base.results).map((row) => line("results", row))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-2 pt-1.5 text-[0.8125rem]">
          {versions.map((v, i) => canType && i === versions.length - 1 ? (
            <Field key={v.code} id="dv-note" label={t("dv.versionNote", { v: v.code })}>
              <Input id="dv-note" dir="auto" autoComplete="off" autoFocus={added === v.code} value={mine?.note ?? v.note} onChange={(e) => { const note = e.target.value; type((now) => ({ ...now, note })); }} onBlur={keep} className="h-9 bg-card" />
            </Field>
          ) : (
            <p key={v.code}><Code>{v.code}</Code> · <bdi>{v.note}</bdi> <span className="text-muted-foreground">· {formatDate(v.createdAt)}</span></p>
          ))}
        </div>
      </Section>
      {/* while the last one is being worked on it stands at the top */}
      {earlier.length ? (
        <Section title={t("dv.askedAll")}>
          <ul className="flex flex-col gap-2 text-[0.8125rem]">{earlier.map((x) => <li key={x.at}><bdi>{x.why}</bdi> <span className="text-muted-foreground">· <bdi>{x.by}</bdi> · {formatStamp(x.at)}</span></li>)}</ul>
        </Section>
      ) : null}
    </FileFrame>
  );
}
