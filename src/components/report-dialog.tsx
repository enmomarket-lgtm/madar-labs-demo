/* The result report of one receipt, written by the system in the layout of the lab's own form (RD.ENR02). Always French, like the form. */
import { Printer, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useSuppliers } from "@/api/hooks";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { analysts, evaluate, failedTrials, judge, ruleText, seriesOf, supplierOf, type Series } from "@/domain/rules";
import type { ExtraTrials, Receipt, TestSpec } from "@/domain/types";
import { formatDate } from "@/lib/format";

const frVerdict = (v: boolean | null) => (v === true ? "✓ Conforme" : v === false ? "✕ Non conforme" : "");
const frChoice = (v: string) => (v === "ok" ? "✓ Conforme" : v === "nok" ? "✕ Non conforme" : "");
const frValue = (test: TestSpec, v: string) => (test.type === "text" ? (v === "ok" ? "Conforme" : v === "nok" ? "Non conforme" : "") : v);
const frRule = (test: TestSpec) => ruleText(test, { min: "min", max: "max" });
const frCond: Record<string, string> = { oven: "Étuve", fridge: "Réfrigérateur", sun: "Soleil", sunlight: "Lumière du jour", uv: "UV" };
const frDecision: Record<string, string> = { reject: "Refusée", concession: "Acceptée avec dérogation", resample: "Nouvel échantillon demandé", retest: "Nouvelle analyse demandée" };

const cell = "border border-[#9aa1b0] px-2 py-1 text-start align-top";
const head = cell + " bg-[#eef0f5] font-semibold";

const frTrial = { prod: "test production", stab: "test de stabilité" };
const frKind = { thermal: "Thermique", light: "Lumière" };
/** The trials that did not conform, by name. */
const frFailed = (x: ExtraTrials | null | undefined) => { const f = failedTrials(x); return [...(f.prod ? [frTrial.prod] : []), ...f.rows.map((row) => `stabilité ${frKind[row.kind].toLowerCase()} · ${row.prop}`)]; };
/** The trials of an earlier round, on one line. */
const frTrials = (x: ExtraTrials) => [
  ...(x.prod ? [`test production (${[x.prod.dept, x.prod.qty, x.prod.obs].filter(Boolean).join(", ")}) ${frChoice(x.prod.verdict)}`] : []),
  ...(x.stab?.rows.map((row) => `${frKind[row.kind]} (${frCond[row.cond] ?? row.cond}) · ${row.prop} : ${row.before || "—"} → ${row.after || "—"} ${frChoice(row.verdict)}`) ?? []),
].join(" ; ");

/** What the report shows: every sample that has results, oldest first. The verdict is for the latest one that has any. */
function read(r: Receipt) {
  const ev = evaluate(r), all = seriesOf(r), current = ev.filled > 0 || all.length === 1, series = current ? all : all.slice(0, -1);
  const source = series[series.length - 1].results, extras = current ? r.extras : r.rounds[r.rounds.length - 1].extras ?? r.extras;
  return { ev, series, source, extras, current, nc: r.tests.some((x) => judge(x, source[x.id]?.lab) === false) || frFailed(extras).length > 0 };
}
const frSeries = (s: Series) => `Éch. ${s.sample}${s.test > 1 ? `, analyse ${s.test}` : ""}${s.at ? ` · ${formatDate(s.at)}` : ""}`;

/** The paper itself. It keeps its own black-on-white look in both themes, because it is a printed form. */
function ReportDocument({ receipt: r, supplier }: { receipt: Receipt; supplier: string }) {
  const { ev, series, source, extras, current, nc } = read(r), sample = r.kind === "sample", several = series.length > 1;
  const general = r.decision ? frDecision[r.decision.kind]
    : ev.state === "accepted" ? `✓ Conforme. ${sample ? "Échantillon approuvé." : "Matière acceptée."}`
      : ev.state === "approval" ? "Analyses conformes. En attente d’approbation."
        : ev.state === "decision" ? "✕ Non conforme. En attente de décision."
          : ev.state === "trials" ? "Analyses conformes. Essais complémentaires en cours."
            : (nc ? "✕ Non conforme. " : "") + (current ? "" : `${frDecision[r.rounds[r.rounds.length - 1].kind]}. `) + "Analyse en cours.";
  /** A trial the material needs and that was never made is said, not passed over. */
  const missing = (k: "prod" | "stab") => (r.trials?.[k] ? (r.decision?.withoutTrials?.includes(k) ? "Demandé pour cette matière, non réalisé" : "Demandé pour cette matière, pas encore commencé") : "Non demandé pour cette matière");
  // The trials are set up before they begin, with the department and the quantity of the sample before: only what has begun is printed.
  const now = extras === r.extras && !extras?.done, x0 = extras?.prod, s0 = extras?.stab;
  const p = x0 && (!now || x0.obs || x0.verdict || ((x0.dept || x0.qty) && !r.rounds.some((x) => x.extras))) ? x0 : null;
  const st = s0 && (!now || ev.state === "trials" || s0.rows.some((x) => x.after || x.verdict)) ? s0 : null;
  // the analysis is finished once somebody approved it or decided; until the result is passed on, the last thing written on the record gives the date
  const analysed = r.doneAt ?? Math.max(r.createdAt, ...r.log.map((l) => l.t));
  return (
    <article lang="fr" dir="ltr" className="mx-auto flex w-full max-w-[760px] min-w-[640px] flex-col gap-3.5 bg-white p-7 text-[12.5px] leading-snug text-[#12151d] shadow-panel">
      <div className="grid grid-cols-[1fr_2fr_1fr] border border-[#9aa1b0] text-center [&>div]:grid [&>div]:place-items-center [&>div]:p-2 [&>div+div]:border-s [&>div+div]:border-[#9aa1b0]">
        <div><b>R&amp;D</b></div><div><b>{nc ? "RAPPORT DE NON-CONFORMITÉ" : sample ? "RAPPORT D’ÉCHANTILLON" : "RAPPORT DES MATIÈRES PREMIÈRES"}</b></div><div><span>Réf. RD.ENR02<br />{r.id}</span></div>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1">
        <span>Date de réception : <b>{formatDate(r.createdAt)}</b></span><span>Fournisseur : <b>{supplier}</b></span>
        <span>Nom de la matière première : <b>{r.name}</b></span><span>Fabricant : <b>{r.maker || "—"}</b></span>
        <span>Nom commercial : <b>{r.trade || "—"}</b></span><span>Origine : <b>{r.origin || "—"}</b></span>
        <span>Lot N° : <b>{r.lot || "—"}</b>{r.lotCount > 1 ? ` (${r.lotNo}/${r.lotCount})` : ""}</span><span>Numéro de commande : <b>{r.order || "—"}</b></span>
        <span>Quantité : <b>{r.qty} {r.unit}</b>{r.lotCount > 1 ? ` (les ${r.lotCount} lots ensemble)` : ""}</span><span>Date sortie analyse : <b>{r.decision || r.approved ? formatDate(analysed) : "—"}</b></span>
        <span>Prod : <b>{r.prodDate || "—"}</b> · Exp : <b>{r.expDate || "—"}</b></span><span>Société : ________________</span>
      </div>
      {/* what was written about it before the bench, at the gate and at the quality check: the paper carries every note of the record */}
      {r.obs.trim() || r.qc?.notes.trim() ? (
        <div>
          {r.obs.trim() ? <div>{sample ? "Note à l’enregistrement" : "Observations à la réception"} : <bdi>{r.obs}</bdi></div> : null}
          {r.qc?.notes.trim() ? <div>Remarques du contrôle qualité : <bdi>{r.qc.notes}</bdi> (<bdi>{r.qc.by}</bdi>)</div> : null}
        </div>
      ) : null}
      <table className="w-full border-collapse">
        <thead><tr><th className={head}>TESTS</th><th className={head}>RÉSULTATS FOURNISSEUR</th>{series.map((s, i) => <th key={i} className={head}>RÉSULTATS LABO{several ? <><br /><span className="font-normal">{frSeries(s)}</span></> : null}</th>)}<th className={head}>NORMES</th><th className={head}>OBSERVATIONS</th></tr></thead>
        <tbody>{r.tests.map((x) => { const c = source[x.id]; return (
          <tr key={x.id}><td className={cell}>{x.name}{x.unit ? ` (${x.unit})` : ""}</td><td className={cell}>{frValue(x, c.sup)}</td>{series.map((s, i) => { const v = s.results[x.id]?.lab ?? ""; return <td key={i} className={cell}><b>{frValue(x, v)}</b>{several && judge(x, v) === false ? " ✕" : ""}</td>; })}<td className={cell}>{frRule(x)}</td>
            <td className={cell}>{frVerdict(judge(x, c.lab))}{c.corrected.length ? ` (corrigé, avant : ${c.corrected.map((k) => frValue(x, k.from)).join(", ")})` : ""}
              {/* with several samples side by side, each remark says which sample it is about */}
              {series.map((s, i) => { const obs = s.results[x.id]?.obs; return obs ? <div key={i}>{several ? `${frSeries(s)} : ` : ""}{obs}</div> : null; })}</td></tr>
        ); })}</tbody>
      </table>
      <table className="w-full border-collapse">
        <thead><tr><th colSpan={2} className={head}>TEST PRODUCTION</th></tr></thead>
        <tbody>{p ? (
          <><tr><td className={cell + " w-[30%]"}>Département</td><td className={cell}>{p.dept || "—"}</td></tr><tr><td className={cell}>Quantité envoyée</td><td className={cell}>{p.qty || "—"}</td></tr><tr><td className={cell}>Observations</td><td className={cell}>{p.obs || "—"} {frChoice(p.verdict)}</td></tr></>
        ) : <tr><td colSpan={2} className={cell}>{missing("prod")}</td></tr>}</tbody>
      </table>
      {st ? (
        <table className="w-full border-collapse">
          <thead><tr><th colSpan={5} className={head}>TEST DE STABILITÉ · {st.days} jours à partir du {formatDate(st.start)}</th></tr><tr><th className={head}>TYPE</th><th className={head}>CONDITION</th><th className={head}>AVANT</th><th className={head}>APRÈS</th><th className={head}>CONFORMITÉ</th></tr></thead>
          <tbody>{st.rows.map((x, i) => <tr key={i}><td className={cell}>{frKind[x.kind]} · {x.prop}</td><td className={cell}>{frCond[x.cond] ?? x.cond}</td><td className={cell}>{x.before}</td><td className={cell}>{x.after || "—"}</td><td className={cell}>{frChoice(x.verdict) || (r.decision ? "Non terminé" : "En cours")}</td></tr>)}</tbody>
        </table>
      ) : r.trials?.stab ? <table className="w-full border-collapse"><thead><tr><th className={head}>TEST DE STABILITÉ</th></tr></thead><tbody><tr><td className={cell}>{missing("stab")}</td></tr></tbody></table> : null}
      <div>Observation générale : <b>{general}</b>
        {series.map((s, i) => (s.note ? <div key={i}>{several ? `${frSeries(s)} : ` : ""}{s.note}</div> : null))}
        {r.decision ? <div>Décision de {r.decision.by}, le {formatDate(r.decision.at)} : {r.decision.why}</div> : null}
        {r.decision?.withoutTrials ? <div>Acceptée sans attendre : {r.decision.withoutTrials.map((k) => frTrial[k]).join(", ")}.</div> : null}
        {r.rounds.length ? <div>Séries précédentes : {r.rounds.map((x, i) => { const failed = [...x.failed, ...frFailed(x.extras)]; return `${i + 1}. ${frDecision[x.kind]}${failed.length ? ` (${failed.join(", ")})` : ""}`; }).join(" ; ")}</div> : null}
        {r.rounds.map((x, i) => (x.extras && x.extras !== extras ? <div key={x.at}>Essais de la série {i + 1} : {frTrials(x.extras)}</div> : null))}
      </div>
      {/* what production found while using the delivery, written after it was accepted: it belongs to the same paper */}
      {r.remarks.length ? (
        <div><b>Remarques de la production, après acceptation :</b>
          <ul className="list-disc ps-5">{r.remarks.map((x) => <li key={x.id}>{formatDate(x.at)} · <bdi>{x.text}</bdi> (<bdi>{x.by}</bdi>)</li>)}</ul>
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-6 pt-6"><div>Chimiste : <b>{analysts(r).join(", ") || r.chemist}</b></div><div>Responsable R&amp;D : {r.decision || r.approved ? <b>{r.decision?.by ?? r.approved?.by}</b> : null}{r.approved ? `, approuvé le ${formatDate(r.approved.at)}` : null}</div></div>
    </article>
  );
}

function Preparing({ label }: { label: string }) {
  return <div role="status" aria-label={label} className="mx-auto flex w-full max-w-[760px] flex-col gap-3 bg-white p-7">{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-5" style={{ width: `${60 + ((i * 37) % 40)}%` }} />)}</div>;
}

/** Mount it only while it is open: each opening builds the document again. */
export function ReportDialog({ receipt: r, open, onOpenChange }: { receipt: Receipt; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  const { data: suppliers = [] } = useSuppliers();
  const [ready, setReady] = useState(false);
  const title = t(read(r).nc ? "rp.ncTitle" : "rp.title");
  // a short wait stands in for the server building the document
  useEffect(() => { const id = window.setTimeout(() => setReady(true), 420); return () => window.clearTimeout(id); }, []);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="flex max-h-[calc(100dvh-3rem)] flex-col gap-0 overflow-hidden p-0 max-sm:max-h-[calc(100dvh-1rem)] max-sm:max-w-[calc(100%-1rem)] sm:max-w-[860px]">
        <div className="flex items-start gap-3 border-b px-5 py-4">
          <div className="min-w-0 flex-1"><DialogTitle className="text-base font-bold">{title}</DialogTitle><DialogDescription>{t("rp.sub")}</DialogDescription></div>
          <DialogClose asChild><Button variant="ghost" size="icon-sm" aria-label={t("dlg.close")} id="report-close"><X aria-hidden /></Button></DialogClose>
        </div>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region must be reachable by keyboard */}
        <div tabIndex={0} role="region" aria-label={title} className="min-h-0 flex-1 overflow-auto bg-muted p-3 outline-none sm:p-5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
          {ready ? <ReportDocument receipt={r} supplier={supplierOf(r, suppliers)} /> : <Preparing label={t("rp.preparing")} />}
        </div>
        <div className="flex justify-end border-t px-5 py-3"><Button type="button" className="h-10 rounded-full px-5" onClick={() => toast(t("rp.printSim"), { id: "print" })}><Printer aria-hidden />{t("rp.print")}</Button></div>
      </DialogContent>
    </Dialog>
  );
}
