/* What this screen works out for itself: late lines, and the simulated Excel file. No React. */
import type { ExpectedRow } from "@/api/lab-api";
import type { Expected } from "@/domain/types";

/** Due before today and not arrived. */
export const isLate = (x: Pick<Expected, "due" | "arrived">, now = Date.now()) => !x.arrived && x.due < new Date(now).setHours(0, 0, 0, 0);

/* The Excel import is simulated: these rows stand for the weekly file from Purchasing. We have not seen a real one yet. */
export const IMPORT_FILE = "livraisons-prevues-semaine.xlsx";
export function importRows(now: number): ExpectedRow[] {
  const due = (days: number) => { const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d.getTime(); };
  return [
    { order: "BC-1201", name: "Sodium lauryl éther sulfate 70 %", supplier: "Boreal Chemicals", maker: "Gulf Surfactants", origin: "Émirats", qty: "15 000", unit: "kg", due: due(3) },
    { order: "BC-1203", name: "Acide sulfonique (LABS)", supplier: "Teranga Distribution", maker: "Cap-Vert Chimie", origin: "Sénégal", qty: "40", unit: "t", due: due(5) },
    { order: "BC-1204", name: "Parfum fleur d'oranger", supplier: "Lumen Arômes", maker: "Lumen Arômes", origin: "France", qty: "50 000", unit: "g", due: due(6) },
    { order: "BC-1205", name: "Flacon PET 500 ml", supplier: "Atlas Chimie", maker: "Plastiques du Détroit", origin: "Maroc", qty: "20 000", unit: "pcs", due: due(7) },
  ];
}
