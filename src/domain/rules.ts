/** Pure lab rules: parsing a typed result, judging it against a standard, and deriving a receipt's state. No UI, no storage. */
import type { Evaluation, FormulaVersion, Receipt, ReceiptState, TestSpec } from "./types";

type Limits = Pick<TestSpec, "type" | "min" | "max">;

export interface ParsedValue {
  op: "" | "<" | ">";
  n: number;
  decimals: number;
}

/** "1,5" -> 1.5. Accepts a leading < or >. Returns null when the text is not a measurement. */
export function parseValue(raw: string | null | undefined): ParsedValue | null {
  const s = String(raw ?? "")
    .trim()
    .replace(/\s+/g, "")
    .replace(",", ".");
  const m = /^([<>])?(-?\d+(?:\.\d+)?|-?\.\d+)$/.exec(s);
  if (!m) return null;
  return { op: (m[1] ?? "") as ParsedValue["op"], n: Number(m[2]), decimals: (m[2].split(".")[1] ?? "").length };
}

/** true = conforms, false = does not conform, null = not entered or cannot be judged. Limits are inclusive. */
export function judge(test: Limits, raw: string | null | undefined): boolean | null {
  if (raw === "" || raw == null) return null;
  if (test.type === "text") return raw === "ok" ? true : raw === "nok" ? false : null;
  const v = parseValue(raw);
  if (!v) return null;
  const lo = test.type === "min" || test.type === "range" ? test.min : null;
  const hi = test.type === "max" || test.type === "range" ? test.max : null;
  if (v.op === "<") {
    // "< n": the true value lies below n
    if (hi != null && v.n > hi) return null;
    if (lo != null) return v.n <= lo ? false : null;
    return true;
  }
  if (v.op === ">") {
    if (lo != null && v.n < lo) return null;
    if (hi != null) return v.n >= hi ? false : null;
    return true;
  }
  if (lo != null && v.n < lo) return false;
  if (hi != null && v.n > hi) return false;
  return true;
}

const round = (x: number, d: number) => Number(x.toFixed(Math.min(6, Math.max(0, d))));
const decimalsOf = (x: number) => (String(x).split(".")[1] ?? "").length;

export interface Margin {
  kind: "inside" | "out";
  side: "min" | "max";
  by: number;
  /** Conforms, but within 5 % of the limit. */
  tight: boolean;
}

/** How far a result is from the nearest limit. */
export function margin(test: Limits, raw: string): Margin | null {
  if (test.type === "text") return null;
  const v = parseValue(raw);
  if (!v || v.op) return null;
  const pass = judge(test, raw);
  const sides: { side: "min" | "max"; limit: number; d: number }[] = [];
  if ((test.type === "min" || test.type === "range") && test.min != null) sides.push({ side: "min", limit: test.min, d: v.n - test.min });
  if ((test.type === "max" || test.type === "range") && test.max != null) sides.push({ side: "max", limit: test.max, d: test.max - v.n });
  sides.sort((a, b) => a.d - b.d);
  const s = sides[0];
  if (!s) return null;
  const dec = Math.max(v.decimals, decimalsOf(s.limit));
  const span = test.type === "range" ? (test.max ?? 0) - (test.min ?? 0) : Math.abs(s.limit) || 1;
  return { kind: pass ? "inside" : "out", side: s.side, by: round(Math.abs(s.d), dec), tight: !!pass && Math.abs(s.d) <= span * 0.05 };
}

export interface RulerGeometry {
  from: number;
  to: number;
  lab: number | null;
  sup: number | null;
}

/** Positions (0..100) for the limit ruler: the allowed zone, the lab value and the supplier's value. */
export function ruler(test: Limits, labRaw: string, supRaw: string): RulerGeometry | null {
  if (test.type === "text") return null;
  const vals = [labRaw, supRaw].map((r) => parseValue(r)).filter((v): v is ParsedValue => !!v).map((v) => v.n);
  let lo: number, hi: number, zoneFrom: number, zoneTo: number;
  if (test.type === "range") {
    const min = test.min ?? 0, max = test.max ?? 0;
    const w = max - min || Math.abs(max) || 1;
    lo = min - w * 0.4; hi = max + w * 0.4; zoneFrom = min; zoneTo = max;
  } else if (test.type === "max") {
    const m = test.max || 1;
    lo = 0; hi = m * 1.45; zoneFrom = 0; zoneTo = test.max ?? 0;
  } else {
    const m = test.min ?? 0;
    const reach = Math.max(Math.abs(m) * 0.012, ...vals.map((x) => Math.abs(x - m) * 1.5));
    lo = m - reach; hi = m + reach * 1.6; zoneFrom = m; zoneTo = hi;
  }
  const at = (x: number) => Math.max(0, Math.min(100, ((x - lo) / (hi - lo || 1)) * 100));
  const pos = (r: string) => { const v = parseValue(r); return v ? at(v.n) : null; };
  return { from: at(zoneFrom), to: at(zoneTo), lab: pos(labRaw), sup: pos(supRaw) };
}

/** A value an order of magnitude beyond the limit is more often a typing slip than a real result. */
export function looksLikeSlip(test: Limits, raw: string): boolean {
  const v = parseValue(raw);
  if (!v || test.type === "text" || judge(test, raw) !== false) return false;
  const ref = test.type === "min" ? test.min : test.max;
  if (!ref) return false;
  return v.n >= ref * 5 || (test.type !== "max" && !!test.min && v.n <= test.min / 5);
}

/** The standard in words: "max 1.5 %", "6.5 – 9.5", or the expected description. */
export function ruleText(test: Pick<TestSpec, "type" | "min" | "max" | "unit" | "text">, words: { min: string; max: string }): string {
  if (test.type === "text") return test.text || "";
  const u = test.unit ? " " + test.unit : "";
  if (test.type === "range") return `${test.min} – ${test.max}${u}`;
  if (test.type === "min") return `${words.min} ${test.min}${u}`;
  return `${words.max} ${test.max}${u}`;
}

export type ParsedLine =
  | { ok: true; line: string; name: string; unit: string; type: TestSpec["type"]; min: number | null; max: number | null; text: string }
  | { ok: false; line: string; why: "name" | "order" | "limit" | "dup" };

/** One typed line such as "Fer max 5 ppm", "pH 6,5 - 9,5" or "Aspect: poudre blanche". */
export function parseTestLine(line: string): ParsedLine | null {
  const s = String(line || "").trim().replace(/\t+/g, " ").replace(/\s+/g, " ");
  if (!s) return null;
  const num = "(\\d+(?:[.,]\\d+)?)";
  const f = (x: string) => Number(x.replace(",", "."));
  const clean = (name: string, unit: string) => {
    let n = name.replace(/[:;,\-–]+$/, "").trim(), u = (unit || "").trim();
    const par = /\(([^)]+)\)$/.exec(n);
    if (par && !u) { u = par[1]; n = n.slice(0, par.index).trim(); }
    return { name: n, unit: u.replace(/^\(|\)$/g, "") };
  };
  const done = (name: string, unit: string, rest: { type: TestSpec["type"]; min?: number; max?: number; text?: string }): ParsedLine => {
    const c = clean(name, unit);
    if (!c.name) return { ok: false, line: s, why: "name" };
    return { ok: true, line: s, name: c.name, unit: c.unit, type: rest.type, min: rest.min ?? null, max: rest.max ?? null, text: rest.text ?? "" };
  };
  let m = new RegExp(`^(.*?)\\s*(?:≤|<=|\\bmax(?:imum|\\.)?(?=\\s|$|\\d))\\s*:?\\s*${num}\\s*(.*)$`, "i").exec(s);
  if (m) return done(m[1], m[3], { type: "max", max: f(m[2]) });
  m = new RegExp(`^(.*?)\\s*(?:≥|>=|\\bmin(?:imum|\\.)?(?=\\s|$|\\d))\\s*:?\\s*${num}\\s*(.*)$`, "i").exec(s);
  if (m) return done(m[1], m[3], { type: "min", min: f(m[2]) });
  m = new RegExp(`^(.*?[^\\d.,\\s])\\s*:?\\s+${num}\\s*(?:-|–|—|to|à)\\s*${num}\\s*(\\D*)$`, "i").exec(s);
  if (m) {
    const a = f(m[2]), b = f(m[3]);
    if (a >= b) return { ok: false, line: s, why: "order" };
    return done(m[1], m[4], { type: "range", min: a, max: b });
  }
  m = /^([^:]+):\s*(.+)$/.exec(s);
  if (m && !/\d\s*$/.test(m[2])) return done(m[1], "", { type: "text", text: m[2].trim() });
  return { ok: false, line: s, why: "limit" };
}

const nameKey = (n: string) => n.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** A test the material already has, or one typed twice, is refused rather than added again. */
export function markDuplicates(parsed: ParsedLine[], existingNames: string[]): ParsedLine[] {
  const seen = new Set(existingNames.map(nameKey));
  return parsed.map((p) => {
    if (!p.ok) return p;
    if (seen.has(nameKey(p.name))) return { ok: false, line: p.line, why: "dup" };
    seen.add(nameKey(p.name));
    return p;
  });
}

type Evaluable = Pick<Receipt, "tests" | "results" | "extras" | "decision"> & Partial<Pick<Receipt, "qc" | "assigned" | "taken">>;

export function trialsFailed(r: Pick<Receipt, "extras">): boolean {
  const x = r.extras;
  if (!x) return false;
  return (x.stab ? x.stab.rows.some((row) => row.verdict === "nok") : false) || (x.prod ? x.prod.verdict === "nok" : false);
}

/** Which fields still block "finish the trials". */
export function trialsMissing(r: Pick<Receipt, "extras">): string[] {
  const x = r.extras, missing: string[] = [];
  if (!x) return missing;
  if (x.prod) {
    if (!x.prod.dept) missing.push("dept");
    if (!x.prod.qty) missing.push("qty");
    if (!x.prod.verdict) missing.push("prodVerdict");
  }
  if (x.stab) x.stab.rows.forEach((row, i) => { if (!row.after || !row.verdict) missing.push("stab" + i); });
  return missing;
}

/** The state of a receipt is always derived from its data, never stored. */
export function evaluate(r: Evaluable): Evaluation {
  const verdicts = r.tests.map((t) => judge(t, r.results[t.id]?.lab));
  const total = r.tests.length;
  const filled = verdicts.filter((v) => v !== null).length;
  const fails = verdicts.filter((v) => v === false).length;
  const needsTrials = !!(r.extras && (r.extras.prod || r.extras.stab));
  let state: ReceiptState;
  if (r.decision) state = r.decision.kind === "reject" ? "rejected" : "concession";
  // the three stages before the bench: quality check, distribution, sample receipt (null = waiting)
  else if (r.qc === null) state = "check";
  else if (r.assigned === null) state = "distribute";
  else if (r.taken === null) state = "take";
  else if (!total || filled < total) state = "testing";
  else if (fails) state = "decision";
  else if (needsTrials && !r.extras!.done) state = "trials";
  else if (needsTrials && trialsFailed(r)) state = "decision";
  else state = "accepted";
  return { verdicts, total, filled, fails, needsTrials, state };
}

/** A closed record can no longer be changed: a decision was taken, or the result was passed on. */
export const isLocked = (r: Pick<Receipt, "decision" | "release">) => !!r.decision || !!r.release?.sent;
/** The tests whose lab result is outside the standard. */
export const failedTests = (r: Pick<Receipt, "tests" | "results">) => r.tests.filter((t) => judge(t, r.results[t.id]?.lab) === false);

export const OPEN_STATES: ReceiptState[] = ["check", "distribute", "take", "testing", "decision", "trials"];
export const isOpen = (state: ReceiptState) => OPEN_STATES.includes(state);
/** A final result that has not been passed on yet: it can still be undone, and people outside the lab do not see it. */
export const awaitsRelease = (r: Evaluable & Pick<Receipt, "release">) => !!r.release && !r.release.sent && !isOpen(evaluate(r).state);
/** True while any final result waits to be passed on; screens look again every second during that time. */
export const hasPendingRelease = (receipts: Receipt[]) => receipts.some(awaitsRelease);

export interface ParsedDate {
  text: string;
  /** ISO day, used for ordering. A month-only date sorts as its last day. */
  sort: string;
}

/** "19/10/2026", "19102026", "09/2026" or "092026". */
export function parseDate(raw: string | null | undefined): ParsedDate | null {
  const s = String(raw ?? "").trim().replace(/[.\-\s]/g, "/");
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  let day: number | null = null, month: number, year: number;
  if (m) { day = +m[1]; month = +m[2]; year = +m[3]; }
  else {
    m = /^(\d{1,2})\/(\d{4})$/.exec(s) ?? /^(\d{2})(\d{4})$/.exec(s);
    if (!m) return null;
    month = +m[1]; year = +m[2];
  }
  if (month < 1 || month > 12 || year < 2000 || year > 2100) return null;
  const last = new Date(year, month, 0).getDate();
  if (day != null && (day < 1 || day > last)) return null;
  const two = (n: number) => String(n).padStart(2, "0");
  return { text: (day != null ? two(day) + "/" : "") + two(month) + "/" + year, sort: `${year}-${two(month)}-${two(day ?? last)}` };
}

/** A formula's components must add up to 100 %. */
export const formulaTotal = (v: Pick<FormulaVersion, "parts">) => round(Object.values(v.parts).reduce((a, b) => a + (Number(b) || 0), 0), 2);
