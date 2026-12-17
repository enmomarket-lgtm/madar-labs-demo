/* What this screen works out for itself: readiness and the simulated Excel file. No React. */
import { nameKey, parseTestLine, testsReady } from "@/domain/rules";
import { testFromLine, type GoodLine } from "@/domain/test-lines";
import type { Material } from "@/domain/types";

/** What a material still lacks, most important first. Without its tests it cannot be received by its code; without a supplier it can, and the manager is asked. */
export const lacks = (m: Material): "" | "tests" | "limits" | "supplier" => (!m.tests.length ? "tests" : !testsReady(m.tests) ? "limits" : !m.suppliers.length ? "supplier" : "");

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
  const add = lines.map(parseTestLine).filter((p): p is GoodLine => !!p && p.ok).filter((p) => !m.tests.some((x) => nameKey(x.name) === nameKey(p.name)));
  return add.length ? { ...m, tests: [...m.tests, ...add.map(testFromLine)] } : m;
}
