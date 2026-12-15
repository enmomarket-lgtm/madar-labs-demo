/* The result report of one receipt, written by the system in the layout of the lab's own form (RD.ENR02). Always French, like the form. */
import { Printer, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { LIVE } from "@/api/client";
import { useSuppliers } from "@/api/hooks";
import { usePrinter } from "@/components/print-out";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { deviationsOf, evaluate, judge, ruleText, TRIAL_PROD, TRIAL_STAB } from "@/domain/rules";
import type { Deviation, Receipt, TestSpec } from "@/domain/types";
import { formatDate } from "@/lib/format";

const frVerdict = (v: boolean | null) => (v === true ? "✓ Conforme" : v === false ? "✕ Non conforme" : "");
const frChoice = (v: string) => (v === "ok" ? "✓ Conforme" : v === "nok" ? "✕ Non conforme" : "");
const frValue = (test: TestSpec, v: string) => (test.type === "text" ? (v === "ok" ? "Conforme" : v === "nok" ? "Non conforme" : "") : v);
const frRule = (test: TestSpec) => ruleText(test, { min: "min", max: "max" });
const frCond: Record<string, string> = { oven: "Étuve", fridge: "Réfrigérateur", sun: "Soleil", sunlight: "Lumière du jour", uv: "UV" };
const frNum = (x: number | string) => String(x).replace(".", ",");
/** "Densité à 20 °C = 1,49 g/cm³ pour un maximum de 1,264 g/cm³, soit +0,226 g/cm³ (+17,9 %)" */
const frDeviation = (d: Deviation) => {
  if (d.side === "text") return `${d.test} : non conforme (attendu : ${d.limit || "—"})`;
  const u = d.unit ? " " + d.unit : "", sign = d.side === "max" ? "+" : "−";
  return `${d.test} = ${frNum(d.value)}${u} pour un ${d.side === "max" ? "maximum" : "minimum"} de ${frNum(d.limit)}${u}, soit ${sign}${frNum(d.by ?? 0)}${u}${d.pct == null ? "" : ` (${sign}${frNum(d.pct)} %)`}`;
};
// the printed report is in French, as the lab's paper forms are; a failed extra trial is named as on them
const frFailed = (name: string) => (name === TRIAL_PROD ? "Essai en production" : name === TRIAL_STAB ? "Test de stabilité" : name);
const frDecision: Record<string, string> = { reject: "Livraison refusée", concession: "Acceptée avec dérogation", resample: "Nouvel échantillon demandé", retest: "Nouvelle analyse demandée" };

const cell = "border border-[#9aa1b0] px-2 py-1 text-start align-top";
const head = cell + " bg-[#eef0f5] font-semibold";

/** What the report shows. If the current round is still empty, it is the round that failed. */
function read(r: Receipt) {
  const ev = evaluate(r);
  const source = !ev.filled && r.rounds.length ? r.rounds[r.rounds.length - 1].results : r.results;
  return { ev, source, nc: r.tests.some((x) => judge(x, source[x.id]?.lab) === false) };
}

/** The paper itself. It keeps its own black-on-white look in both themes, because it is a printed form. */
function ReportDocument({ receipt: r, supplier }: { receipt: Receipt; supplier: string }) {
  const { ev, source, nc } = read(r);
  const general = r.decision ? frDecision[r.decision.kind] : ev.state === "accepted" ? "✓ Conforme. Matière acceptée." : nc ? "✕ Non conforme. En attente de décision." : ev.state === "trials" ? "Analyses conformes. Essais complémentaires en cours." : "Analyse en cours.";
  const p = r.extras?.prod, st = r.extras?.stab;
  // until the result is passed on, the analysis "left" when the last thing was written on the record
  const analysed = r.doneAt ?? Math.max(r.createdAt, ...r.log.map((l) => l.t));
  return (
    <article lang="fr" dir="ltr" className="mx-auto flex w-full max-w-[760px] min-w-[640px] flex-col gap-3.5 bg-white p-7 text-[12.5px] leading-snug text-[#12151d] shadow-panel print:max-w-none print:min-w-0 print:p-0 print:shadow-none">
      <div className="grid grid-cols-[1fr_2fr_1fr] border border-[#9aa1b0] text-center [&>div]:grid [&>div]:place-items-center [&>div]:p-2 [&>div+div]:border-s [&>div+div]:border-[#9aa1b0]">
        <div><b>R&amp;D</b></div><div><b>{nc ? "RAPPORT DE NON-CONFORMITÉ" : "RAPPORT DES MATIÈRES PREMIÈRES"}</b></div><div><span>Réf. RD.ENR02<br />{r.id}</span></div>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-1">
        <span>Date de réception : <b>{formatDate(r.createdAt)}</b></span><span>Fournisseur : <b>{supplier}</b></span>
        <span>Nom de la matière première : <b>{r.name}</b></span><span>Numéro de commande : <b>{r.order || "—"}</b></span>
        <span>Lot N° : <b>{r.lot}</b></span><span>Date sortie analyse : <b>{ev.filled === ev.total ? formatDate(analysed) : "—"}</b></span>
        <span>Prod : <b>{r.prodDate || "—"}</b> · Exp : <b>{r.expDate || "—"}</b></span><span>Société : ________________</span>
      </div>
      <table className="w-full border-collapse">
        <thead><tr><th className={head}>TESTS</th><th className={head}>RÉSULTATS FOURNISSEUR</th><th className={head}>RÉSULTATS LABO</th><th className={head}>NORMES</th><th className={head}>OBSERVATIONS</th></tr></thead>
        <tbody>{r.tests.map((x) => { const c = source[x.id]; return (
          <tr key={x.id}><td className={cell}>{x.name}{x.unit ? ` (${x.unit})` : ""}</td><td className={cell}>{frValue(x, c.sup)}</td><td className={cell}><b>{frValue(x, c.lab)}</b></td><td className={cell}>{frRule(x)}</td>
            <td className={cell}>{frVerdict(judge(x, c.lab))}{c.corrected.length ? ` (corrigé, avant : ${c.corrected.map((k) => k.from).join(", ")})` : ""}</td></tr>
        ); })}</tbody>
      </table>
      <table className="w-full border-collapse">
        <thead><tr><th colSpan={2} className={head}>TEST PRODUCTION</th></tr></thead>
        <tbody>{p ? (
          <><tr><td className={cell + " w-[30%]"}>Département</td><td className={cell}>{p.dept || "—"}</td></tr><tr><td className={cell}>Quantité envoyée</td><td className={cell}>{p.qty || "—"}</td></tr><tr><td className={cell}>Observations</td><td className={cell}>{p.obs || "—"} {frChoice(p.verdict)}</td></tr></>
        ) : <tr><td colSpan={2} className={cell}>Non demandé pour cette matière</td></tr>}</tbody>
      </table>
      {st ? (
        <table className="w-full border-collapse">
          <thead><tr><th colSpan={5} className={head}>TEST DE STABILITÉ · {st.days} jours à partir du {formatDate(st.start)}</th></tr><tr><th className={head}>TYPE</th><th className={head}>CONDITION</th><th className={head}>AVANT</th><th className={head}>APRÈS</th><th className={head}>CONFORMITÉ</th></tr></thead>
          <tbody>{st.rows.map((x, i) => <tr key={i}><td className={cell}>{x.kind === "thermal" ? "Thermique" : "Lumière"} · {x.prop}</td><td className={cell}>{frCond[x.cond] ?? x.cond}</td><td className={cell}>{x.before}</td><td className={cell}>{x.after || "—"}</td><td className={cell}>{frChoice(x.verdict) || "En cours"}</td></tr>)}</tbody>
        </table>
      ) : null}
      <div>Observation générale : <b>{general}</b>
        {r.decision ? <><br />Décision de {r.decision.by}, le {formatDate(r.decision.at)} : {r.decision.why}</> : null}
        {/* the reason is printed beside the size of what it accepted or refused, worked out by the system */}
        {r.decision && deviationsOf(r).length ? <><br />Écart à la norme : {deviationsOf(r).map(frDeviation).join(" ; ")}</> : null}
        {r.rounds.length ? <><br />Séries précédentes : {r.rounds.map((x, i) => `${i + 1}. ${frDecision[x.kind]} (${x.failed.map(frFailed).join(", ")})`).join(" ; ")}</> : null}
      </div>
      <div className="grid grid-cols-2 gap-6 pt-6"><div>Chimiste : <b>{r.chemist}</b></div><div>Responsable R&amp;D : {r.decision ? <b>{r.decision.by}</b> : null}</div></div>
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
  // in the demo a short wait stands in for the server building the document
  const [ready, setReady] = useState(LIVE);
  const title = t(read(r).nc ? "rp.ncTitle" : "rp.title");
  useEffect(() => { const id = window.setTimeout(() => setReady(true), 420); return () => window.clearTimeout(id); }, []);
  const [paper, print] = usePrinter();
  const supplier = suppliers.find((x) => x.id === r.supplierId)?.name ?? "";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="flex max-h-[calc(100dvh-3rem)] flex-col gap-0 overflow-hidden p-0 max-sm:max-h-[calc(100dvh-1rem)] max-sm:max-w-[calc(100%-1rem)] sm:max-w-[860px]">
        <div className="flex items-start gap-3 border-b px-5 py-4">
          <div className="min-w-0 flex-1"><DialogTitle className="text-base font-bold">{title}</DialogTitle><DialogDescription>{t("rp.sub")}</DialogDescription></div>
          <DialogClose asChild><Button variant="ghost" size="icon-sm" aria-label={t("dlg.close")} id="report-close"><X aria-hidden /></Button></DialogClose>
        </div>
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling region must be reachable by keyboard */}
        <div tabIndex={0} role="region" aria-label={title} className="min-h-0 flex-1 overflow-auto bg-muted p-3 outline-none sm:p-5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset">
          {ready ? <ReportDocument receipt={r} supplier={supplier} /> : <Preparing label={t("rp.preparing")} />}
        </div>
        <div className="flex justify-end border-t px-5 py-3"><Button type="button" className="h-10 rounded-full px-5" disabled={!ready} onClick={() => (LIVE ? print(<ReportDocument receipt={r} supplier={supplier} />) : toast(t("rp.printSim"), { id: "print" }))}><Printer aria-hidden />{t("rp.print")}</Button></div>
        {paper}
      </DialogContent>
    </Dialog>
  );
}
