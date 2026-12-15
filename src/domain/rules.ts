/** Pure lab rules: parsing a typed result, judging it against a standard, and deriving a receipt's state. No UI, no storage. */
import type { Deviation, Evaluation, FormulaVersion, Receipt, ReceiptState, TestSpec } from "./types";

type Limits = Pick<TestSpec, "type" | "min" | "max">;

export interface ParsedValue {
  op: "" | "<" | ">";
  n: number;
  decimals: number;
}

/** "1,5" -> 1.5. Accepts a leading < or >. Returns null when the text is not a measurement. */
export function parseValue(raw: string | null | undefined): ParsedValue | null {
  // a value typed on an Arabic keyboard: its digits (٠١٢ or ۰۱۲) and its decimal separator (٫) read as 0 1 2 and .
  const typed = String(raw ?? "").trim().replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) & 0xf));
  // a space between digits only as a thousands separator ("1 250" in French): "5 6" is two numbers, not 56
  if (/\d\s+\d/.test(typed) && !/^[<>]?\s*-?\d{1,3}(?:[\s\u00a0\u202f]\d{3})+(?:[.,\u066b]\d+)?$/.test(typed)) return null;
  const s = typed
    .replace(/\s+/g, "")
    .replace(/[,\u066b]/, ".");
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

type Evaluable = Pick<Receipt, "tests" | "results" | "extras" | "decision"> & Partial<Pick<Receipt, "qc" | "assigned" | "taken" | "shown">>;

export function trialsFailed(r: Pick<Receipt, "extras">): boolean {
  const x = r.extras;
  if (!x) return false;
  return (x.stab ? x.stab.rows.some((row) => row.verdict === "nok") : false) || (x.prod ? x.prod.verdict === "nok" : false);
}

/** The extra trials that failed, by a fixed name the screens translate: "trials.prod", "trials.stab". */
export function failedTrials(x: Receipt["extras"] | null | undefined): string[] {
  if (!x) return [];
  return [...(x.prod?.verdict === "nok" ? [TRIAL_PROD] : []), ...(x.stab?.rows.some((row) => row.verdict === "nok") ? [TRIAL_STAB] : [])];
}
export const TRIAL_PROD = "trials.prod", TRIAL_STAB = "trials.stab";

/** How many tests a material has, whether its standards were sent (inside the lab) or only their number (outside it). */
export const testCountOf = (m: { tests: unknown[]; testCount?: number }) => m.testCount ?? m.tests.length;

/** When the stability test has run its course. */
export const stabilityEnd = (x: Receipt["extras"]) => (x?.stab ? x.stab.start + x.stab.days * 864e5 : null);
/**
 * Whether the trials would be finished before the stability test has run its course. A stability test that has
 * already failed needs no more days. The demo lets the trials be finished early; the real system does not.
 */
export function trialsTooEarly(x: Receipt["extras"], now: number): boolean {
  const end = stabilityEnd(x);
  return end != null && now < end && !x!.stab!.rows.some((row) => row.verdict === "nok");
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
  // outside the lab the server sends no tests and no results, and says the state itself
  if (r.shown) state = r.shown;
  else if (r.decision) state = r.decision.kind === "reject" ? "rejected" : "concession";
  // the three stages before the bench: quality check, distribution, sample receipt (null = waiting)
  else if (r.qc === null) state = "check";
  else if (r.assigned === null) state = "distribute";
  else if (r.taken === null) state = "take";
  else if (!total || filled < total) state = "testing";
  // a failure corrected to a pass waits for the lab manager too: the person who typed it does not clear it alone
  else if (fails || correctedFailures(r).length) state = "decision";
  else if (needsTrials && !r.extras!.done) state = "trials";
  else if (needsTrials && trialsFailed(r)) state = "decision";
  else state = "accepted";
  return { verdicts, total, filled, fails, needsTrials, state };
}

/** A closed record can no longer be changed: a decision was taken, or the result was passed on. */
export const isLocked = (r: Pick<Receipt, "decision" | "release">) => !!r.decision || !!r.release?.sent;
/** Tests whose result was corrected from a value outside the standard to one inside it, and the lab manager has not confirmed it yet. */
export const correctedFailures = (r: Pick<Receipt, "tests" | "results">) =>
  r.tests.filter((t) => { const c = r.results[t.id]; return !!c && judge(t, c.lab) !== false && (c.corrected ?? []).some((x) => !x.ok && judge(t, x.from) === false); });
/** The tests whose lab result is outside the standard. */
export const failedTests = (r: Pick<Receipt, "tests" | "results">) => r.tests.filter((t) => judge(t, r.results[t.id]?.lab) === false);
/**
 * Everything that was ever outside the standard on this receipt: the tests and trials that fail now, and those of the
 * rounds before a new sample or a new test. A retest that passes does not erase the first result from the lab's list.
 */
export const everFailed = (r: Pick<Receipt, "tests" | "results" | "extras" | "rounds">): string[] =>
  [...new Set([...r.rounds.flatMap((x) => x.failed), ...failedTests(r).map((t) => t.name), ...failedTrials(r.extras)])];

/** A result outside its standard: which limit it crossed and by how much, in the test's unit and as a share of the limit. */
export function deviation(test: TestSpec, raw: string): Deviation | null {
  if (judge(test, raw) !== false) return null;
  const base = { test: test.name, unit: test.unit, value: raw };
  if (test.type === "text") return { ...base, side: "text", limit: test.text, by: null, pct: null };
  const v = parseValue(raw);
  if (!v) return null;
  const hi = test.type === "max" || test.type === "range" ? test.max : null;
  const lo = test.type === "min" || test.type === "range" ? test.min : null;
  const side = hi != null && v.n >= hi ? "max" : "min";
  const limit = (side === "max" ? hi : lo) ?? 0;
  const by = round(Math.abs(v.n - limit), Math.max(v.decimals, decimalsOf(limit)));
  return { ...base, side, limit: String(limit), by, pct: limit ? round((by / Math.abs(limit)) * 100, 1) : null };
}

/** Every result of the receipt that is outside its standard, as a decision keeps them. */
export const deviations = (r: Pick<Receipt, "tests" | "results">): Deviation[] =>
  r.tests.flatMap((t) => { const d = deviation(t, r.results[t.id]?.lab ?? ""); return d ? [d] : []; });

/** What a decision accepted or refused: as kept with it, or for an older one, worked out from its results. */
export const deviationsOf = (r: Pick<Receipt, "tests" | "results" | "decision">): Deviation[] => r.decision?.deviations ?? deviations(r);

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

export interface FormulaLines<T> {
  rows: { name: string; value: T }[];
  /** Lines that could not be read, and names given twice. */
  bad: string[];
}

const readLines = <T,>(text: string, read: (line: string) => { name: string; value: T } | null): FormulaLines<T> => {
  const rows: { name: string; value: T }[] = [], bad: string[] = [], seen = new Set<string>();
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.trim().replace(/[ \u00a0]+/g, " ");
    if (!line) continue;
    const row = read(line);
    const key = row ? row.name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() : "";
    if (!row || !row.name || seen.has(key)) { bad.push(line); continue; }
    seen.add(key);
    rows.push(row);
  }
  return { rows, bad };
};

/** "Name<tab>value" or "Name; value" as pasted from a spreadsheet, else the line's last word as the value. */
const splitLine = (line: string): [string, string] | null => {
  const at = line.search(/[\t;]/);
  if (at >= 0) return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  const m = /^(.*\S)\s+(-?\d+(?:[.,]\d+)?)$/.exec(line);
  return m ? [m[1], m[2]] : null;
};

/**
 * The formula in production, one component a line, as typed or pasted from a spreadsheet:
 * "Eau déminéralisée 76,4", "SLES 70 %<tab>8", "Parfum; 0.5 %". A share is a number from 0 to 100.
 */
export function parseFormulaLines(text: string): FormulaLines<number> {
  return readLines(text, (line) => {
    const parts = splitLine(line.replace(/\s*%$/, ""));
    if (!parts) return null;
    const [name, value] = parts, share = Number(value.replace(/\s*%$/, "").replace(",", "."));
    return value && Number.isFinite(share) && share >= 0 && share <= 100 ? { name: name.replace(/[:;,\-–]+$/, "").trim(), value: share } : null;
  });
}

/** The properties the versions are compared on, with the value the formula in production gives: "pH 7,4", "Aspect: limpide", or a name alone. */
export function parsePropertyLines(text: string): FormulaLines<string> {
  return readLines(text, (line) => {
    const at = line.search(/[\t;:]/);
    if (at >= 0) return { name: line.slice(0, at).trim(), value: line.slice(at + 1).trim() };
    const parts = splitLine(line);
    return parts ? { name: parts[0], value: parts[1] } : { name: line, value: "" };
  });
}
