/* What this screen works out for itself: readiness, new tests from typed lines, copies, and the simulated Excel file. No React. */
import { markDuplicates, parseTestLine, type ParsedLine } from "@/domain/rules";
import type { Material, TestSpec } from "@/domain/types";

/** A material can be received once it has a supplier and a test. */
export const isReady = (m: Material) => m.tests.length > 0 && m.suppliers.length > 0;

export type GoodLine = Extract<ParsedLine, { ok: true }>;
export const isGood = (p: ParsedLine): p is GoodLine => p.ok;

let seq = 0;
const newId = (prefix: string) => prefix + Date.now().toString(36) + (seq++).toString(36);

export const testFromLine = (p: GoodLine): TestSpec => ({ id: newId("t"), name: p.name, unit: p.unit, type: p.type, min: p.min, max: p.max, text: p.text });

/** The typed lines, each understood or refused; a test the material already has is refused. */
export function parseQuick(text: string, existing: TestSpec[]): ParsedLine[] {
  const lines = text.split("\n").map(parseTestLine).filter((p): p is ParsedLine => p !== null);
  return markDuplicates(lines, existing.map((x) => x.name));
}

/** The tests of another material that this one does not have yet, as new tests. */
export const testsToCopy = (from: Material, into: Material): TestSpec[] =>
  from.tests.filter((x) => !into.tests.some((y) => y.name === x.name)).map((x) => ({ ...x, id: newId("c") }));

/** False while a limit the standard needs is still empty, so the row shows a dash instead of "max null". */
export const hasLimits = (x: TestSpec) =>
  x.type === "text" ? !!x.text : (x.type === "max" || x.min != null) && (x.type === "min" || x.max != null);

/* The Excel import is simulated: these rows stand for a file the product will read. */
export const IMPORT_FILE = "standards-matieres.xlsx";
export const IMPORT_PREVIEW: { row: number; material: string; test: string; standard: string; ok: boolean }[] = [
  { row: 2, material: "Acide citrique monohydraté", test: "Densité apparente", standard: "min 0,80", ok: true },
  { row: 3, material: "Acide citrique monohydraté", test: "Métaux lourds", standard: "max 10 ppm", ok: true },
  { row: 4, material: "Acide citrique monohydraté", test: "Chlorures", standard: "max 50 ppm", ok: true },
  { row: 5, material: "Chlorure de sodium", test: "Insolubles dans l’eau", standard: "max 0,2 %", ok: true },
  { row: 6, material: "Chlorure de sodium", test: "pH (solution 10 %)", standard: "6,0 - 8,0", ok: true },
  { row: 7, material: "Chlorure de sodium", test: "Aspect", standard: "", ok: false },
];
/** Material id -> the valid rows of the file, written as quick-entry lines. */
export const IMPORT_ROWS: Record<string, string[]> = {
  citric: ["Densité apparente min 0,80", "Métaux lourds max 10 ppm", "Chlorures max 50 ppm"],
  nacl: ["Insolubles dans l'eau max 0,2 %", "pH (solution 10 %) 6,0 - 8,0"],
};

/** Adds the rows the material does not have yet. Returns the same object when there is nothing to add. */
export function importInto(m: Material, lines: string[]): Material {
  const add = lines.map(parseTestLine).filter((p): p is GoodLine => !!p && p.ok).filter((p) => !m.tests.some((x) => x.name === p.name));
  return add.length ? { ...m, tests: [...m.tests, ...add.map(testFromLine)] } : m;
}

/* ---------- the real Excel import (with a server) ---------- */

export type ImportCheck = "ok" | "material" | "standard" | "dup";
export interface ImportRow {
  /** The row's number in the sheet, as Excel shows it. */
  row: number;
  material: string;
  test: string;
  standard: string;
  check: ImportCheck;
  /** For a row that is ready: the material it goes to, and the standard as a quick-entry line. */
  materialId?: string;
  line?: string;
}
/** The most rows one file may bring. */
export const IMPORT_MAX = 2000;

const cellText = (v: unknown) => (v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).trim();
const key = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Reads a sheet of standards: material (name or code), test, standard. The first row is the headings; empty rows are skipped.
 * Each row is understood or refused here, before anything is saved, with the same reading as a line typed on the screen.
 */
export function readImport(sheet: unknown[][], materials: Material[]): ImportRow[] {
  const known = new Map(materials.flatMap((m) => [[key(m.name), m], [key(m.code), m]] as [string, Material][]).filter(([k]) => k));
  const taken = new Map(materials.map((m) => [m.id, new Set(m.tests.map((t) => key(t.name)))]));
  return sheet.slice(1).map((cells, i) => ({ cells, row: i + 2 })).filter(({ cells }) => cells.some((c) => cellText(c))).map(({ cells, row }): ImportRow => {
    const [material, test, standard] = [cellText(cells[0]), cellText(cells[1]), cellText(cells[2])];
    const base = { row, material, test, standard };
    const m = known.get(key(material));
    if (!m) return { ...base, check: "material" };
    if (!test || !standard) return { ...base, check: "standard" };
    // "max 5 ppm" and "6,5 - 9,5" are limits; anything else is what a test judged by eye must look like
    const line = [`${test} ${standard}`, `${test}: ${standard}`].find((typed) => parseTestLine(typed)?.ok);
    const parsed = line ? parseTestLine(line) : null;
    if (!line || !parsed?.ok) return { ...base, check: "standard" };
    const names = taken.get(m.id)!;
    if (names.has(key(parsed.name))) return { ...base, check: "dup" };
    names.add(key(parsed.name));
    return { ...base, check: "ok", materialId: m.id, line };
  });
}

/** The ready rows, as quick-entry lines for each material. */
export function linesByMaterial(rows: ImportRow[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  rows.forEach((r) => { if (r.check === "ok" && r.materialId && r.line) out.set(r.materialId, [...(out.get(r.materialId) ?? []), r.line]); });
  return out;
}
