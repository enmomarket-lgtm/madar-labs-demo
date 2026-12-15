/* The decision report of a development file. A specimen laid out like the lab's own forms: always French, always black on white paper. */
import { FileText, Printer } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { LIVE } from "@/api/client";
import { usePrinter } from "@/components/print-out";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import type { Development, FormulaVersion } from "@/domain/types";
import { formatDate } from "@/lib/format";
import { btn, Modal } from "./parts";

// paper colours on purpose: the document looks the same in light and dark, like a printed form
const cell = "border border-[#222] px-2 py-1 text-start align-top";
const head = `${cell} bg-[#eceef2] text-[11px] tracking-[0.02em]`;
const DECISION: Record<string, string> = { approve: "Approuvé", reject: "Refusé" };

function Paper({ file }: { file: Development }) {
  const [today] = useState(() => formatDate(Date.now()));
  const base = file.versions[0], d = file.decision;
  const rows = (group: "parts" | "results", title: string): ReactNode => (
    <>
      <tr><th colSpan={file.versions.length + 1} className={head}>{title}</th></tr>
      {Object.keys(base[group]).map((k) => (
        <tr key={k}><td className={cell}>{k}</td>{file.versions.map((v: FormulaVersion) => <td key={v.code} className={cell}>{String(v[group][k] ?? "") === "" ? "—" : v[group][k]}</td>)}</tr>
      ))}
    </>
  );
  return (
    <article lang="fr" dir="ltr" className="relative mx-auto flex w-full max-w-[760px] min-w-[640px] flex-col gap-3 overflow-hidden bg-white px-9 py-8 text-start text-[13px] leading-normal text-[#111] shadow-panel print:max-w-none print:min-w-0 print:p-0 print:shadow-none">
      {/* in the demo the paper says what it is; with a server it is the lab's own document */}
      {LIVE ? null : <span aria-hidden className="pointer-events-none absolute start-1/2 top-[46%] -translate-x-1/2 -translate-y-1/2 -rotate-[24deg] text-[34px] font-bold tracking-[0.08em] whitespace-nowrap text-[#141821]/[0.07]">SPÉCIMEN · DÉMONSTRATION</span>}
      <div className="grid grid-cols-[auto_1fr_auto] border border-[#222] text-center [&>div]:grid [&>div]:place-items-center [&>div]:px-3 [&>div]:py-1.5 [&>div+div]:border-s [&>div+div]:border-[#222]">
        <div><b className="text-sm">R&amp;D</b></div><div><b className="text-sm">RAPPORT DE DÉCISION</b></div><div>{file.id}</div>
      </div>
      <div className="grid grid-cols-2 gap-x-6 gap-y-0.5">
        <span>Produit : <b>{file.name}</b></span><span>Base : <b>{file.base}</b></span>
        <span>Responsable du dossier : <b>{file.owner}</b></span><span>Date : <b>{today}</b></span>
      </div>
      <table className="w-full border-collapse">
        <thead><tr><td className={head} />{file.versions.map((v) => <th key={v.code} scope="col" className={head}>{v.code}</th>)}</tr></thead>
        <tbody>{rows("parts", "COMPOSITION (%)")}{rows("results", "RÉSULTATS")}</tbody>
      </table>
      <div>{file.versions.map((v) => <div key={v.code}><b>{v.code}</b> : {v.note}</div>)}</div>
      <div>Décision : <b>{d ? DECISION[d.kind] ?? "—" : "en attente"}</b>{d ? ` · ${d.why}` : ""}</div>
      <div>Coûts : traités dans le système comptable.</div>
      <div className="mt-9 flex justify-between gap-6 [&>div]:flex-1 [&>div]:border-t [&>div]:border-[#222] [&>div]:pt-1">
        <div>Chimiste : <b>{file.owner}</b></div><div>Responsable : {d ? <b>{d.by}</b> : null}</div>
      </div>
    </article>
  );
}

/** The button that opens the report, and the report. */
export function DecisionReport({ file }: { file: Development }) {
  const { t } = useTranslation();
  const [paper, print] = usePrinter();
  return (
    <Dialog>
      <DialogTrigger asChild><Button type="button" variant="outline" size="sm" className={btn.small}><FileText aria-hidden />{t("dv.report")}</Button></DialogTrigger>
      <Modal title={t("dv.report")} text={t("rp.sub")} className="flex max-h-[calc(100dvh-3rem)] flex-col overflow-hidden max-sm:max-h-[calc(100dvh-1rem)] max-sm:max-w-[calc(100%-1rem)] sm:max-w-[840px]">
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a region that scrolls must be reachable from the keyboard */}
        <div tabIndex={0} role="region" aria-label={t("dv.report")} className="min-h-0 flex-1 overflow-auto bg-muted p-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"><Paper file={file} /></div>
        <div className="flex flex-none justify-end px-5 py-3"><Button type="button" className={btn.primary} onClick={() => (LIVE ? print(<Paper file={file} />) : toast(t("rp.printSim"), { id: "print" }))}><Printer aria-hidden />{t("rp.print")}</Button></div>
        {paper}
      </Modal>
    </Dialog>
  );
}
