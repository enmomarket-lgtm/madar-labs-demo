import { describe, expect, it } from "vitest";
import type { Material } from "@/domain/types";
import { importInto, linesByMaterial, readImport } from "./model";

const material = (id: string, code: string, name: string, tests: string[] = []): Material =>
  ({ id, code, name, kind: "single", unit: "kg", suppliers: [], tests: tests.map((t, i) => ({ id: `${id}${i}`, name: t, unit: "", type: "max", min: null, max: 1, text: "" })) }) as unknown as Material;
const materials = [material("citric", "MP-0012", "Acide citrique monohydraté", ["Humidité"]), material("nacl", "MP-0007", "Chlorure de sodium")];

describe("reading a sheet of standards", () => {
  const sheet = [
    ["Matière", "Test", "Norme"],
    ["Acide citrique monohydraté", "Densité apparente", "min 0,80"],
    ["acide citrique monohydrate", "Métaux lourds", "max 10 ppm"],
    ["MP-0007", "pH (solution 10 %)", "6,0 - 8,0"],
    [null, null, null],
    ["Chlorure de sodium", "Aspect", "Poudre blanche, sans grumeaux"],
    ["Chlorure de sodium", "Insolubles", null],
    ["Carbonate de calcium", "Fer", "max 5 ppm"],
    ["Acide citrique monohydraté", "humidite", "max 0,5 %"],
    ["Chlorure de sodium", "ASPECT", "Cristaux"],
    ["Chlorure de sodium", "Fer", 5],
  ];
  const rows = readImport(sheet, materials);

  it("understands a material by its name or its code, without accents or capitals, and keeps Excel's row numbers", () => {
    expect(rows.map((r) => [r.row, r.check])).toEqual([[2, "ok"], [3, "ok"], [4, "ok"], [6, "ok"], [7, "standard"], [8, "material"], [9, "dup"], [10, "dup"], [11, "standard"]]);
    expect(rows[0]).toMatchObject({ materialId: "citric", line: "Densité apparente min 0,80" });
    expect(rows[2]).toMatchObject({ materialId: "nacl", material: "MP-0007" });
    // words instead of a limit: a test judged by eye
    expect(rows[3]).toMatchObject({ materialId: "nacl", line: "Aspect: Poudre blanche, sans grumeaux" });
  });

  it("adds to each material the tests it does not have yet, with the limits as they were written", () => {
    const lines = linesByMaterial(rows);
    expect([...lines.keys()]).toEqual(["citric", "nacl"]);
    const citric = importInto(materials[0], lines.get("citric")!), nacl = importInto(materials[1], lines.get("nacl")!);
    expect(citric.tests.map((t) => t.name)).toEqual(["Humidité", "Densité apparente", "Métaux lourds"]);
    expect(citric.tests[1]).toMatchObject({ type: "min", min: 0.8 });
    expect(citric.tests[2]).toMatchObject({ type: "max", max: 10, unit: "ppm" });
    expect(nacl.tests.map((t) => [t.name, t.type])).toEqual([["pH", "range"], ["Aspect", "text"]]);
    expect(nacl.tests[0]).toMatchObject({ min: 6, max: 8, unit: "solution 10 %" });
    expect(nacl.tests[1].text).toBe("Poudre blanche, sans grumeaux");
    // importing the same file again changes nothing
    expect(readImport(sheet, [citric, nacl]).filter((r) => r.check === "ok")).toEqual([]);
  });

  it("reads an empty sheet, or one with only its headings, as nothing", () => {
    expect(readImport([], materials)).toEqual([]);
    expect(readImport([["Matière", "Test", "Norme"]], materials)).toEqual([]);
  });
});
