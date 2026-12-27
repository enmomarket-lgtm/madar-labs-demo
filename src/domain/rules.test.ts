import { testsToCopy } from "./test-lines";
import { describe, expect, it } from "vitest";
import { evaluate, failedTrials, formulaTotal, hasLimits, isLocked, isQuantity, judge, latinDigits, looksLikeSlip, margin, markDuplicates, matchExpected, parseDate, parseTestLine, parseValue, ruler, trialsMissing } from "./rules";
import type { ParsedLine } from "./rules";
import type { Expected, Receipt, TestSpec } from "./types";

const spec = (over: Partial<TestSpec>): TestSpec => ({ id: "t", name: "T", unit: "", type: "max", min: null, max: null, text: "", ...over });
const max = spec({ type: "max", max: 1.5, unit: "%" });
const min = spec({ type: "min", min: 99.5, unit: "%" });
const range = spec({ type: "range", min: 6.5, max: 9.5 });
const text = spec({ type: "text" });

describe("typed results", () => {
  it("accepts a comma or a point, and below/above marks", () => {
    expect(parseValue("1,5")?.n).toBe(1.5);
    expect(parseValue(" 20 000 ")?.n).toBe(20000);
    expect(parseValue("<0.1")).toMatchObject({ op: "<", n: 0.1 });
    for (const bad of ["abc", "", "1.2.3", "5%", "<"]) expect(parseValue(bad), bad).toBeNull();
  });

  it("treats limits as inclusive", () => {
    expect(judge(max, "1.5")).toBe(true);
    expect(judge(max, "1.51")).toBe(false);
    expect(judge(min, "99.5")).toBe(true);
    expect(judge(min, "99.49")).toBe(false);
    expect(judge(range, "6.5")).toBe(true);
    expect(judge(range, "9.6")).toBe(false);
  });

  it("judges 'less than' and 'more than' only when certain", () => {
    expect(judge(max, "<0.1")).toBe(true);
    expect(judge(max, "<5")).toBeNull();
    expect(judge(max, ">2")).toBe(false);
    expect(judge(min, "<99")).toBe(false);
    expect(judge(min, ">99.8")).toBe(true);
    expect(judge(range, "<7")).toBeNull();
  });

  it("never judges empty or invalid entries", () => {
    expect(judge(max, "")).toBeNull();
    expect(judge(max, "abc")).toBeNull();
    expect(judge(text, "")).toBeNull();
    expect(judge(text, "nok")).toBe(false);
  });

  it("names the nearest limit without floating-point noise", () => {
    expect(margin(max, "1.8")).toEqual({ kind: "out", side: "max", by: 0.3, tight: false });
    expect(margin(range, "6.4")).toEqual({ kind: "out", side: "min", by: 0.1, tight: false });
    expect(margin(max, "1.45")?.tight).toBe(true);
  });

  it("keeps ruler positions on the track", () => {
    for (const [t, v] of [[max, "900"], [min, "10"], [range, "-3"], [range, "8"]] as const) {
      const g = ruler(t, v, "")!;
      expect(g.lab).toBeGreaterThanOrEqual(0);
      expect(g.lab).toBeLessThanOrEqual(100);
      expect(g.from).toBeLessThan(g.to);
    }
  });

  it("flags a far-off value as a likely slip, not a small excess", () => {
    expect(looksLikeSlip(max, "18")).toBe(true);
    expect(looksLikeSlip(max, "1.8")).toBe(false);
  });
});

describe("quick entry of standards", () => {
  const p = (s: string) => parseTestLine(s) as Extract<ParsedLine, { ok: true }>;

  it("understands the lab's ways of writing a standard", () => {
    expect(p("Fer max 5 ppm")).toMatchObject({ name: "Fer", type: "max", max: 5, unit: "ppm" });
    expect(p("Matière active ≥ 96 %")).toMatchObject({ type: "min", min: 96 });
    expect(p("pH 6,5 - 9,5")).toMatchObject({ type: "range", min: 6.5, max: 9.5 });
    expect(p("Matière active 68 à 72 %")).toMatchObject({ min: 68, max: 72 });
    expect(p("1,4-Dioxane max 20 ppm")).toMatchObject({ name: "1,4-Dioxane", max: 20 });
    expect(p("Densité (g/cm³) 1,26 - 1,264")).toMatchObject({ unit: "g/cm³", name: "Densité" });
    expect(p("Aspect: poudre blanche")).toMatchObject({ type: "text", text: "poudre blanche" });
    expect(p("Pureté min. 99,5 %").min).toBe(99.5);
    expect(p("Fer\tmax 5\tppm").max).toBe(5);
    expect(parseTestLine("ligne sans limite")).toMatchObject({ ok: false, why: "limit" });
    expect(parseTestLine("pH 9 - 6")).toMatchObject({ ok: false, why: "order" });
  });

  it("refuses a test the material already has", () => {
    const lines = ["Pureté min 99 %", "Fer max 5 ppm", "fer max 4 ppm"].map((s) => parseTestLine(s)!);
    const out = markDuplicates(lines, ["Aspect", "PURETE"]);
    expect(out.map((x) => x.ok)).toEqual([false, true, false]);
    expect(out[0]).toMatchObject({ why: "dup", line: "Pureté min 99 %" });
  });
});

describe("dates and formulas", () => {
  it("accepts day or month precision and rejects impossible dates", () => {
    expect(parseDate("19102026")?.text).toBe("19/10/2026");
    expect(parseDate("9/2026")?.text).toBe("09/2026");
    expect(parseDate("31/02/2026")).toBeNull();
    expect(parseDate("10/19/2026")).toBeNull();
    expect(parseDate("09/2026")!.sort > parseDate("29/09/2026")!.sort).toBe(true);
  });

  it("adds a formula up without rounding noise", () => {
    expect(formulaTotal({ parts: { a: 74.9, b: 9, c: 11, d: 4.3, e: 0.5, f: 0.3 } })).toBe(100);
  });
});

describe("the state of a receipt follows its data", () => {
  type R = Pick<Receipt, "tests" | "results" | "extras" | "decision"> & Partial<Pick<Receipt, "qc" | "assigned" | "taken" | "approved" | "kind" | "triage" | "materialId">>;
  const cell = (lab = "") => ({ lab, sup: "", corrected: [] });

  it("moves from testing to a decision or acceptance", () => {
    const r: R = { tests: [{ ...max, id: "a" }, { ...min, id: "b" }], results: { a: cell(), b: cell() }, extras: null, decision: null };
    expect(evaluate(r).state).toBe("testing");
    r.results.a.lab = "2";
    expect(evaluate(r).state, "a failure does not stop entry").toBe("testing");
    r.results.b.lab = "99.9";
    expect(evaluate(r).state).toBe("decision");
    r.results.a.lab = "1";
    expect(evaluate(r).state).toBe("accepted");
    r.extras = { prod: { dept: "", qty: "", obs: "", verdict: "" }, stab: null, done: false };
    expect(evaluate(r).state).toBe("trials");
    expect(trialsMissing(r)).toEqual(["dept", "qty", "prodVerdict"]);
    r.extras = { prod: { dept: "x", qty: "1", obs: "", verdict: "nok" }, stab: null, done: true };
    expect(evaluate(r).state).toBe("decision");
    r.decision = { kind: "concession", why: "", by: "", at: 0 };
    expect(evaluate(r).state).toBe("concession");
    r.decision = { kind: "reject", why: "", by: "", at: 0 };
    expect(evaluate(r).state).toBe("rejected");
  });

  it("passes quality check, distribution and sample receipt before testing", () => {
    const r: R = { tests: [{ ...max, id: "a" }], results: { a: cell() }, extras: null, decision: null, qc: null, assigned: null, taken: null };
    expect(evaluate(r).state).toBe("check");
    r.qc = { result: "ok", quantity: true, packaging: true, prodDates: true, expDates: true, notes: "", by: "x", at: 0 };
    expect(evaluate(r).state).toBe("distribute");
    r.assigned = { to: ["x"], by: "y", at: 0 };
    expect(evaluate(r).state).toBe("take");
    r.taken = { by: "x", at: 0, code: "" };
    expect(evaluate(r).state).toBe("testing");
    r.results.a.lab = "1";
    // conforming results are not enough: the certificate waits for the manager or the deputy
    r.approved = null;
    expect(evaluate(r).state).toBe("approval");
    expect(isLocked({ decision: null, approved: null })).toBe(false);
    r.approved = { by: "x", at: 0 };
    expect(evaluate(r).state).toBe("accepted");
    expect(isLocked({ decision: null, approved: r.approved })).toBe(true);
  });

  it("starts a lab sample with the manager's choice, and holds a delivery that has no code", () => {
    const r: R = { kind: "sample", materialId: "", triage: null, tests: [], results: {}, extras: null, decision: null, qc: null, assigned: null, taken: null, approved: null };
    expect(evaluate(r).state).toBe("triage");
    r.triage = { way: "library", by: "x", at: 0 };
    expect(evaluate(r).state).toBe("library");
    r.triage = { way: "test", by: "x", at: 0 };
    expect(evaluate(r).state).toBe("distribute");

    const d: R = { ...r, kind: "delivery", triage: null };
    expect(evaluate(d).state).toBe("check");
    d.qc = { result: "ok", quantity: true, packaging: true, prodDates: true, expDates: true, notes: "", by: "x", at: 0 };
    expect(evaluate(d).state).toBe("coding");
    d.materialId = "m";
    expect(evaluate(d).state).toBe("distribute");
  });
});

describe("a line of Purchasing's list", () => {
  const line = (d: Partial<Expected>): Expected => ({ id: "a", order: "BC-1", name: "Talc", materialId: "talc", supplierId: "s", supplier: "S", maker: "", origin: "", qty: "1", unit: "kg", due: 1, arrived: null, ...d });

  it("is matched by its order and material, else by material and supplier, oldest first", () => {
    const list = [line({ id: "late", order: "BC-2", due: 9 }), line({ id: "early" }), line({ id: "other", materialId: "salt", name: "Sel", order: "BC-3" })];
    const talc = { materialId: "talc", supplierId: "s", supplier: "S", name: "Talc" };
    expect(matchExpected(list, { ...talc, order: "bc-2" })?.id).toBe("late");
    expect(matchExpected(list, { ...talc, order: "" })?.id).toBe("early");
    expect(matchExpected(list, { ...talc, order: "", supplierId: "z", supplier: "Z" })).toBeUndefined();
    expect(matchExpected([line({ arrived: { delivery: "R", at: 0 } })], { ...talc, order: "BC-1" })).toBeUndefined();
  });

  it("is never matched by another order number, or by another supplier", () => {
    const list = [line({})], talc = { materialId: "talc", supplierId: "s", supplier: "S", name: "Talc" };
    expect(matchExpected(list, { ...talc, order: "BC-9999" })).toBeUndefined();
    expect(matchExpected(list, { ...talc, order: "BC-1", supplierId: "z", supplier: "Z" })).toBeUndefined();
    // a line without an order number can only be matched by what it says
    expect(matchExpected([line({ order: "" })], { ...talc, order: "BC-9999" })?.id).toBe("a");
  });

  it("is matched by name while one of the two has no code or no known supplier yet", () => {
    const list = [line({ materialId: "", supplierId: "" })];
    expect(matchExpected(list, { order: "BC-1", materialId: "talc", supplierId: "s", supplier: "S", name: "Talc" })?.id).toBe("a");
    expect(matchExpected(list, { order: "BC-1", materialId: "", supplierId: "", supplier: "s", name: "talc" })?.id).toBe("a");
    expect(matchExpected(list, { order: "BC-1", materialId: "", supplierId: "", supplier: "T", name: "talc" })).toBeUndefined();
  });
});

describe("found by the audit: a standard that was misread or never written", () => {
  const read = (line: string) => parseTestLine(line);

  it("reads a limit written with a space between the thousands", () => {
    expect(read("Chlorures max 1 000 ppm")).toMatchObject({ ok: true, name: "Chlorures", type: "max", max: 1000, unit: "ppm" });
    expect(read("Viscosité min 10 000 cP")).toMatchObject({ ok: true, type: "min", min: 10000, unit: "cP" });
    expect(read("Viscosité 10 000 - 12 500 cP")).toMatchObject({ ok: true, name: "Viscosité", type: "range", min: 10000, max: 12500, unit: "cP" });
    expect(read("Cendres max 1\u202f250,5 ppm")).toMatchObject({ ok: true, max: 1250.5, unit: "ppm" });
  });

  it("keeps both limits when a line gives a minimum and a maximum", () => {
    expect(read("LES min 68 max 72 %")).toMatchObject({ ok: true, name: "LES", type: "range", min: 68, max: 72, unit: "%" });
    expect(read("LES min 68 %, max 72 %")).toMatchObject({ ok: true, name: "LES", type: "range", min: 68, max: 72, unit: "%" });
    expect(read("LES max 72 min 68 %")).toMatchObject({ ok: true, name: "LES", type: "range", min: 68, max: 72, unit: "%" });
    expect(read("LES min 72 max 68 %")).toMatchObject({ ok: false, why: "order" });
  });

  it("refuses a number it cannot read whole, instead of keeping its first digits", () => {
    for (const line of ["Germes max 1 5000 UFC/g", "Germes max 10^3 UFC/g", "Germes max 10³ UFC/g", "Fer max 1.2.3 ppm", "Viscosité min 10 00 cP"]) expect(read(line), line).toMatchObject({ ok: false, why: "number" });
    // a unit that has a figure in it is still a unit
    expect(read("Densité max 1,2 g/cm³")).toMatchObject({ ok: true, max: 1.2, unit: "g/cm³" });
    expect(read("1,4-Dioxane max 20 ppm")).toMatchObject({ ok: true, name: "1,4-Dioxane", max: 20 });
    expect(read("pH (solution 10 %) 6,0 - 8,0")).toMatchObject({ ok: true, type: "range", min: 6, max: 8 });
  });

  it("never passes a result against a limit that is not written", () => {
    expect(judge(spec({ type: "max", max: null }), "999")).toBeNull();
    expect(judge(spec({ type: "min", min: null }), "0")).toBeNull();
    expect(judge(spec({ type: "range", min: 6, max: null }), "99")).toBeNull();
    expect([hasLimits(spec({ type: "max", max: 0 })), hasLimits(spec({ type: "max" })), hasLimits(spec({ type: "range", min: 9, max: 6 })), hasLimits(spec({ type: "text" }))]).toEqual([true, false, false, false]);
  });

  it("names the trials that failed", () => {
    const row = { kind: "light" as const, cond: "uv", prop: "Couleur", before: "Blanc", after: "Jaune", verdict: "nok" as const };
    const out = failedTrials({ prod: { dept: "A", qty: "1", obs: "", verdict: "nok" }, stab: { days: 15, start: 0, rows: [{ ...row, verdict: "ok" }, row] }, done: true });
    expect(out.prod).toBe(true);
    expect(out.rows).toEqual([row]);
    expect(failedTrials(null)).toEqual({ prod: false, rows: [] });
  });
});

describe("found by the review: lines read with the wrong limits", () => {
  const read = (line: string) => { const p = parseTestLine(line); return p?.ok ? { name: p.name, unit: p.unit, type: p.type, min: p.min, max: p.max } : p?.why; };
  it("reads them as they were meant", () => {
    expect(read("pH 6,5 - 9,5 à 20 °C")).toEqual({ name: "pH", unit: "à 20 °C", type: "range", min: 6.5, max: 9.5 });
    expect(read("Fer max: 5 ppm")).toEqual({ name: "Fer", unit: "ppm", type: "max", min: null, max: 5 });
    expect(read("Pureté min: 99,5 %")).toEqual({ name: "Pureté", unit: "%", type: "min", min: 99.5, max: null });
    expect(read("Température min -5 max 10 °C")).toEqual({ name: "Température", unit: "°C", type: "range", min: -5, max: 10 });
    expect(read("Viscosité 1 000 - 5 000 mPa·s")).toEqual({ name: "Viscosité", unit: "mPa·s", type: "range", min: 1000, max: 5000 });
    expect(read("Séchage max 30 min")).toEqual({ name: "Séchage", unit: "min", type: "max", min: null, max: 30 });
  });
  it.each(["pH min 6 - 8", "pH min 6,5 à 9,5", "Fer max 5 - 7 ppm", "Germes max 1e3 UFC/g", "Fer max 1'000 ppm", "Fer max 1, 5 ppm", "Omega 3 100 - 5000 mg", "Fer max 5 max 7"])("refuses %s, which can be read in two ways", (line) => {
    expect(read(line)).toBe("number");
  });
  it("does not copy a test that is there under another spelling", () => {
    const t = (name: string) => ({ id: name, name, unit: "", type: "range" as const, min: 5, max: 8, text: "" });
    expect(testsToCopy({ tests: [t("PH"), t("Densité")] }, { tests: [t("pH"), t("densite")] })).toEqual([]);
  });
});

describe("found by the second review: lines a chemist writes", () => {
  const read = (line: string) => { const p = parseTestLine(line); return p?.ok ? [p.name, p.unit, p.type, p.min, p.max] : p?.why; };
  it.each<[string, unknown[]]>([
    ["Germes totaux max 100 UFC/g (ISO 21149-2017)", ["Germes totaux", "UFC/g (ISO 21149-2017)", "max", null, 100]],
    ["Perte à la dessiccation max 0,5 % (105 °C, 2-3 h)", ["Perte à la dessiccation", "% (105 °C, 2-3 h)", "max", null, 0.5]],
    ["Viscosité 1 000 - 5000 mPa.s", ["Viscosité", "mPa.s", "range", 1000, 5000]],
    ["Viscosité max 2 000 cP 20 tr/min 25 °C", ["Viscosité", "cP 20 tr/min 25 °C", "max", null, 2000]],
    ["Viscosité max 500 mPa.s à 20 °C", ["Viscosité", "mPa.s à 20 °C", "max", null, 500]],
    ["Temp min −5 max 10 °C", ["Temp", "°C", "range", -5, 10]],
    ["C12-C14 65 - 75 %", ["C12-C14", "%", "range", 65, 75]],
    ["Vitamine B5 98 - 102 %", ["Vitamine B5", "%", "range", 98, 102]],
    ["Densité 0,98 - 1,02 g/cm3", ["Densité", "g/cm3", "range", 0.98, 1.02]],
  ])("reads %s", (line, out) => { expect(read(line)).toEqual(out); });
  it.each(["LES min 68 % à 72 %", "Fer max 5 ppm à 10 ppm", "Point de fusion min 32 à 45 °C", "Point min 5 à -5 °C", "Fer max 1/2 %", "Germes max 10 puissance 3", "Fer max 5 (min 2) ppm", "Point de fusion min 32 °C à 45 °C", "Point d'ébullition max 100 °C à 110 °C", "Fer max 5 ppm - 10 ppm", "Fer max 5 ppm ou 7 ppm", "pH max 9,5 ou 10"])("refuses %s, rather than keep half of it", (line) => { expect(read(line)).toBe("number"); });
  it.each(["Fer: 5 ppm", "Fer: < 5 ppm", "Fer: 5 ppm max"])("refuses %s: a figure is a limit, not a description", (line) => { expect(read(line)).toBe("limit"); });
});

describe("figures typed on an Arabic keypad", () => {
  it.each([["١٢٫٥", 12.5, 1], ["۷٫۰۵", 7.05, 2], ["<٠٫١", 0.1, 1], ["١٢,٥", 12.5, 1], ["٩٦", 96, 0]])("reads %s as a measurement", (typed, n, decimals) => {
    expect(parseValue(typed)).toMatchObject({ n, decimals });
  });
  it("judges such a result like the same figure in Latin", () => {
    const test: TestSpec = { id: "ph", name: "pH", unit: "", type: "range", min: 6.5, max: 9.5, text: "" };
    expect(judge(test, "٧٫٢")).toBe(true);
    expect(judge(test, "١٠")).toBe(false);
  });
  it("reads a date and a quantity too, and still refuses words", () => {
    expect(parseDate("١٩/١٠/٢٠٢٦")?.text).toBe("19/10/2026");
    expect(parseDate("٠٩/٢٠٢٦")?.text).toBe("09/2026");
    expect(isQuantity("٢٥٠")).toBe(true);
    expect(isQuantity("٧ ٥٠٠")).toBe(true);
    expect(isQuantity("كثير")).toBe(false);
    expect(parseValue("اثنان")).toBeNull();
  });
  it("reads the comma of an Arabic keyboard between two figures as the decimal sign, and leaves it alone in a sentence", () => {
    expect(parseValue("١٢،٥")).toMatchObject({ n: 12.5, decimals: 1 });
    expect(isQuantity("١٢،٥")).toBe(true);
    expect(latinDigits("Lot ١٢٣ reçu، ok")).toBe("Lot 123 reçu، ok");
  });
  it("reads the limits of a test typed with such figures", () => {
    expect(parseTestLine("pH ٦٫٥ - ٩٫٥")).toMatchObject({ ok: true, name: "pH", type: "range", min: 6.5, max: 9.5 });
    expect(parseTestLine("Fer max ٥ ppm")).toMatchObject({ ok: true, name: "Fer", type: "max", max: 5, unit: "ppm" });
  });
});
