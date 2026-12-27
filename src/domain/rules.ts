/** Pure lab rules: parsing a typed result, judging it against a standard, and deriving a receipt's state. No UI, no storage. */
import type { Evaluation, Expected, ExtraTrials, FormulaVersion, Receipt, ReceiptState, StabilityRow, Supplier, TestSpec } from "./types";

type Limits = Pick<TestSpec, "type" | "min" | "max">;

export interface ParsedValue {
  op: "" | "<" | ">";
  n: number;
  decimals: number;
}

/**
 * A phone's Arabic keyboard gives ٠ to ٩ (or ۰ to ۹) and the decimal sign "٫": they are the same figures.
 * Its comma key gives "،": between two figures it is the decimal comma, anywhere else it stays the comma of a sentence.
 */
export const latinDigits = (text: string) =>
  text.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) & 0xf)).replace(/\u066b/g, ".").replace(/\u066c/g, " ").replace(/(\d)\u060c(?=\d)/g, "$1,");
/** "250", "7 500" or "1,5": a quantity starts with a figure. */
export const isQuantity = (text: string) => /^\d[\d\s.,]*$/.test(latinDigits(text).trim());

/** "1,5" -> 1.5. Accepts a leading < or >. Returns null when the text is not a measurement. */
export function parseValue(raw: string | null | undefined): ParsedValue | null {
  const s = latinDigits(String(raw ?? ""))
    .trim()
    .replace(/\s+/g, "")
    .replace(",", ".");
  const m = /^([<>])?(-?\d+(?:\.\d+)?|-?\.\d+)$/.exec(s);
  if (!m) return null;
  return { op: (m[1] ?? "") as ParsedValue["op"], n: Number(m[2]), decimals: (m[2].split(".")[1] ?? "").length };
}

/** False while a limit the standard needs is still empty, or the two are the wrong way round: nothing can be judged against it. */
export const hasLimits = (x: Limits & Pick<TestSpec, "text">) =>
  x.type === "text" ? !!x.text.trim() : x.type === "max" ? x.max != null : x.type === "min" ? x.min != null : x.min != null && x.max != null && x.min < x.max;
/** A material can be received by its code once each of its tests has a name and its limits. */
export const testsReady = (tests: TestSpec[]) => tests.length > 0 && tests.every((x) => !!x.name.trim() && hasLimits(x));

/** true = conforms, false = does not conform, null = not entered or cannot be judged. Limits are inclusive. */
export function judge(test: Limits, raw: string | null | undefined): boolean | null {
  if (raw === "" || raw == null) return null;
  if (test.type === "text") return raw === "ok" ? true : raw === "nok" ? false : null;
  const v = parseValue(raw);
  if (!v) return null;
  const lo = test.type === "min" || test.type === "range" ? test.min : null;
  const hi = test.type === "max" || test.type === "range" ? test.max : null;
  // a limit that was never written cannot be met
  if ((test.type !== "max" && lo == null) || (test.type !== "min" && hi == null)) return null;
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
  | { ok: false; line: string; why: "name" | "order" | "limit" | "number" | "dup" };

/** One typed line such as "Fer max 5 ppm", "pH 6,5 - 9,5" or "Aspect: poudre blanche". */
export function parseTestLine(line: string): ParsedLine | null {
  const s = latinDigits(String(line || "")).trim().replace(/\s+/g, " ").replace(/−/g, "-"); // the long minus of Word and PDF files
  if (!s) return null;
  // "1 000" is one number: a space may stand between groups of three figures
  const num = "(\\d{1,3}(?: \\d{3})+(?!\\d)(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?)", signed = num.replace("(", "(-?(?:") + ")";
  const f = (x: string) => Number(x.replace(/ /g, "").replace(",", "."));
  /**
   * The line was not read whole, so it is refused rather than cut short: figures left over right after a number ("1 5000", "10^3", "1/2"),
   * or a second limit further on ("max 5 ppm à 10 ppm"). A method or a condition in brackets is left alone, and so is "tr/min 25 °C".
   * "à 20 °C" is a condition after a range or a unit; right after a single limit it can also be the other limit.
   */
  const cut = (rest: string, range = false) => {
    const open = rest.replace(/\([^)]*\)/g, " ");
    return /^(?:[.,'’]?\s?\d|\^|[⁰¹²³⁴-⁹]|e[+-]?\d|[x×*/]\s*\d|[-–—]\s*\d|puissance\b|exp\b)/i.test(rest)
      || /[≤≥<>]|(?:^|[^/\w])(?:max|min)(?:imum|\.)?\s*:?\s*-?\d/i.test(rest)
      || /\d\s*[-–—]\s*\d|(?:^|[\s%])(?:à|to)\s*-?\d+(?:[.,]\d+)?(?!\s*°|[\d.,])/i.test(open)
      || /(?:^|\s)(?:[-–—]|ou|or)\s*\d|^°\s*[CF]?\s*(?:à|to)\s*-?\d/i.test(open)
      || /[()]/.test(open) // a bracket that only opens or only closes
      || (!range && /^(?:à|to)\s*-?\d/i.test(open));
  };
  const clean = (name: string, unit: string) => {
    let n = name.replace(/[:;,\-–]+$/, "").trim(), u = (unit || "").trim();
    const par = /\(([^)]+)\)$/.exec(n);
    if (par && !u) { u = par[1]; n = n.slice(0, par.index).trim(); }
    return { name: n, unit: u.replace(/^\(([^()]*)\)$/, "$1") };
  };
  const done = (name: string, unit: string, rest: { type: TestSpec["type"]; min?: number; max?: number; text?: string }): ParsedLine => {
    const c = clean(name, unit);
    if (!c.name) return { ok: false, line: s, why: "name" };
    return { ok: true, line: s, name: c.name, unit: c.unit, type: rest.type, min: rest.min ?? null, max: rest.max ?? null, text: rest.text ?? "" };
  };
  const upper = "(?:≤|<=|\\bmax(?:imum|\\.)?(?=\\s|$|\\d|:))\\s*:?", lower = "(?:≥|>=|(?<!/)\\bmin(?:imum|\\.)?(?=\\s|$|\\d|:))\\s*:?";
  let m: RegExpExecArray | null;
  // both limits on one line, in either order: "min 68 max 72 %"
  for (const [first, second] of [[lower, upper], [upper, lower]]) {
    m = new RegExp(`^(.*?)\\s*${first}\\s*${signed}\\s*(.*?)\\s*${second}\\s*${signed}\\s*(.*)$`, "i").exec(s);
    if (!m) continue;
    if (cut(m[3]) || cut(m[5], true)) return { ok: false, line: s, why: "number" };
    const [min, max] = first === lower ? [f(m[2]), f(m[4])] : [f(m[4]), f(m[2])];
    if (min >= max) return { ok: false, line: s, why: "order" };
    return done(m[1], m[5] || m[3].replace(/(?:^|\s*)(?:[,;/&]|\bet|\band|و)\s*$/i, ""), { type: "range", min, max });
  }
  m = new RegExp(`^(.*?)\\s*${upper}\\s*${signed}\\s*(.*)$`, "i").exec(s);
  if (m) return cut(m[3]) ? { ok: false, line: s, why: "number" } : done(m[1], m[3], { type: "max", max: f(m[2]) });
  m = new RegExp(`^(.*?)\\s*${lower}\\s*${signed}\\s*(.*)$`, "i").exec(s);
  if (m) return cut(m[3]) ? { ok: false, line: s, why: "number" } : done(m[1], m[3], { type: "min", min: f(m[2]) });
  m = new RegExp(`^(.*?(?:[^\\d.,\\s]|[a-z]\\d+))\\s*:?\\s+${num}\\s*(?:-|–|—|to|à)\\s*${num}\\s*(.*)$`, "i").exec(s);
  if (m) {
    const a = f(m[2]), b = f(m[3]);
    // "Omega 3 100 - 5000": the first figure may belong to the name
    if (cut(m[4], true) || (/^\d+ [1-9]/.test(m[2]) && b >= 1000 && !m[3].includes(" "))) return { ok: false, line: s, why: "number" };
    if (a >= b) return { ok: false, line: s, why: "order" };
    return done(m[1], m[4], { type: "range", min: a, max: b });
  }
  m = /^([^:]+):\s*(.+)$/.exec(s);
  // a figure after the colon is a limit that does not say which one
  if (m && !/\d\s*$|^[<>≤≥~±]?\s*-?\d/.test(m[2])) return done(m[1], "", { type: "text", text: m[2].trim() });
  return { ok: false, line: s, why: "limit" };
}

export const nameKey = (n: string) => n.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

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

type Evaluable = Pick<Receipt, "tests" | "results" | "extras" | "decision"> & Partial<Pick<Receipt, "kind" | "materialId" | "triage" | "qc" | "assigned" | "taken" | "approved">>;

/** The trials that do not conform: the production trial, and the lines of the stability test. */
export const failedTrials = (x: ExtraTrials | null | undefined): { prod: boolean; rows: StabilityRow[] } => ({ prod: x?.prod?.verdict === "nok", rows: x?.stab?.rows.filter((row) => row.verdict === "nok") ?? [] });
export function trialsFailed(r: Pick<Receipt, "extras">): boolean {
  const x = failedTrials(r.extras);
  return x.prod || x.rows.length > 0;
}
/** The trials this record needs and does not have yet. Accepting it now would be without them. */
export function trialsPending(r: Pick<Receipt, "extras" | "trials">): ("prod" | "stab")[] {
  if (r.extras?.done) return [];
  return (["prod", "stab"] as const).filter((k) => (r.extras ? !!r.extras[k] : !!r.trials?.[k]));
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
  if (x.stab) x.stab.rows.forEach((row, i) => { if (!row.prop.trim() || !row.after || !row.verdict) missing.push("stab" + i); });
  return missing;
}

/** The state of a receipt is always derived from its data, never stored. In the stages, null = still waiting. */
export function evaluate(r: Evaluable): Evaluation {
  const verdicts = r.tests.map((t) => judge(t, r.results[t.id]?.lab));
  const total = r.tests.length;
  const filled = verdicts.filter((v) => v !== null).length;
  const fails = verdicts.filter((v) => v === false).length;
  const needsTrials = !!(r.extras && (r.extras.prod || r.extras.stab));
  let state: ReceiptState;
  if (r.decision) state = r.decision.kind === "reject" ? "rejected" : "concession";
  // a sample starts with the lab manager's choice; a delivery with the quality check, then a code if it has none
  else if (r.kind === "sample" && r.triage === null) state = "triage";
  else if (r.kind === "sample" && r.triage?.way === "library") state = "library";
  else if (r.kind !== "sample" && r.qc === null) state = "check";
  else if (r.kind !== "sample" && r.materialId === "") state = "coding";
  else if (r.assigned === null) state = "distribute";
  else if (r.taken === null) state = "take";
  else if (!total || filled < total) state = "testing";
  else if (fails) state = "decision";
  else if (needsTrials && !r.extras!.done) state = "trials";
  else if (needsTrials && trialsFailed(r)) state = "decision";
  // every result conforms: nothing is accepted until the certificate is approved
  else if (r.approved === null) state = "approval";
  else state = "accepted";
  return { verdicts, total, filled, fails, needsTrials, state };
}

/** A closed record can no longer be changed: a decision was taken, or the certificate was approved. */
export const isLocked = (r: Pick<Receipt, "decision" | "approved">) => !!r.decision || !!r.approved;
/** The tests whose lab result is outside the standard. */
export const failedTests = (r: Pick<Receipt, "tests" | "results">) => r.tests.filter((t) => judge(t, r.results[t.id]?.lab) === false);

export const OPEN_STATES: ReceiptState[] = ["triage", "check", "coding", "distribute", "take", "testing", "decision", "trials", "approval"];
export const isOpen = (state: ReceiptState) => OPEN_STATES.includes(state);
/** A final result that has not been passed on yet: it can still be undone, and people outside the lab do not see it. */
export const awaitsRelease = (r: Evaluable & Pick<Receipt, "release">) => !!r.release && !r.release.sent && !isOpen(evaluate(r).state);
/** A delivery whose material the lab has not coded yet. The lab manager is asked for the code from the first day. */
export const isUncoded = (r: Pick<Receipt, "kind" | "materialId">) => r.kind === "delivery" && !r.materialId;
/** The lab manager asked for a new sample of a delivery, and the quality officer has not taken it yet. */
export const wantsNewSample = (r: Receipt) => {
  const last = r.rounds.at(-1), ev = evaluate(r);
  return r.kind === "delivery" && last?.kind === "resample" && !last.taken && ev.state === "testing" && !ev.filled;
};
/** Everyone who worked on the results: first the chemist who received the sample, then whoever else entered a value. */
export const analysts = (r: Pick<Receipt, "chemist" | "results" | "rounds">) =>
  [...new Set([r.chemist, ...[...r.rounds.map((x) => x.results), r.results].flatMap((set) => Object.values(set).map((c) => c.by ?? ""))])].filter(Boolean);
/** The day a set of results was entered: its latest value. Null while it is empty. */
export const enteredOn = (results: Receipt["results"]) => Math.max(0, ...Object.values(results).map((c) => (c.lab ? c.at ?? 0 : 0))) || null;
/** Who supplied it: an approved supplier by name, or the source of a sample as it was typed. */
export const supplierOf = (r: Pick<Receipt, "supplierId" | "source">, suppliers: Supplier[]) => suppliers.find((s) => s.id === r.supplierId)?.name ?? r.source;

const textKey = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
export interface Arrival { order: string; materialId: string; supplierId: string; supplier: string; name: string }
/** True when a delivery can be the one a line announces: the same material from the same supplier, and no other order number. */
export function answers(x: Expected, d: Arrival): boolean {
  // by code where both have one; a line or a delivery that has none yet is compared by name
  const material = x.materialId && d.materialId ? x.materialId === d.materialId : textKey(x.name) === textKey(d.name);
  const supplier = x.supplierId && d.supplierId ? x.supplierId === d.supplierId : !!d.supplier.trim() && textKey(x.supplier) === textKey(d.supplier);
  return material && supplier && (!x.order.trim() || !d.order.trim() || textKey(x.order) === textKey(d.order));
}
/** The line of Purchasing's list that this arrival answers: the one with its order number, or else the earliest. */
export function matchExpected(list: Expected[], d: Arrival): Expected | undefined {
  const open = list.filter((x) => !x.arrived && answers(x, d)).sort((a, b) => a.due - b.due);
  return open.find((x) => !!d.order.trim() && textKey(x.order) === textKey(d.order)) ?? open[0];
}

/** True while any final result waits to be passed on; screens look again every second during that time. */
export const hasPendingRelease = (receipts: Receipt[]) => receipts.some(awaitsRelease);

export interface ParsedDate {
  text: string;
  /** ISO day, used for ordering. A month-only date sorts as its last day. */
  sort: string;
}

/** "19/10/2026", "19102026", "09/2026" or "092026". */
export function parseDate(raw: string | null | undefined): ParsedDate | null {
  const s = latinDigits(String(raw ?? "")).trim().replace(/[.\-\s]/g, "/");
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

/** One set of results: which sample, and which test of it. */
export interface Series {
  sample: number;
  test: number;
  /** The day its results were entered; 0 while there are none. */
  at: number;
  results: Receipt["results"];
  /** What the chemist wrote about this set as a whole. */
  note: string;
  current: boolean;
}
/** Every set of results, oldest first; the last one is the set in use now. A new sample gets the next number; testing the same sample again does not. */
export function seriesOf(r: Pick<Receipt, "rounds" | "results" | "note">): Series[] {
  let sample = 1, test = 1;
  const earlier = r.rounds.map((x): Series => {
    const set = { sample, test, at: enteredOn(x.results) ?? x.at, results: x.results, note: x.note ?? "", current: false };
    if (x.kind === "resample") { sample++; test = 1; } else test++;
    return set;
  });
  return [...earlier, { sample, test, at: enteredOn(r.results) ?? 0, results: r.results, note: r.note ?? "", current: true }];
}
