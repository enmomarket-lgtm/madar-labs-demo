import { describe, expect, it } from "vitest";
import { evaluate, formulaTotal, judge, looksLikeSlip, margin, markDuplicates, parseDate, parseTestLine, parseValue, ruler, trialsMissing } from "./rules";
import type { ParsedLine } from "./rules";
import type { Receipt, TestSpec } from "./types";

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
  type R = Pick<Receipt, "tests" | "results" | "extras" | "decision"> & Partial<Pick<Receipt, "qc" | "assigned" | "taken">>;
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
    r.qc = { result: "ok", notes: "", by: "x", at: 0 };
    expect(evaluate(r).state).toBe("distribute");
    r.assigned = { to: ["x"], by: "y", at: 0 };
    expect(evaluate(r).state).toBe("take");
    r.taken = { by: "x", at: 0, code: "" };
    expect(evaluate(r).state).toBe("testing");
    r.results.a.lab = "1";
    expect(evaluate(r).state).toBe("accepted");
  });
});
