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
