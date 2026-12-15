/**
 * The figures of the materials summary (REP-01, REP-02), counted from the receipts. Pure functions, no React.
 * The demo counts in the browser; the server counts in its database and uses the same definitions.
 */
import { evaluate, everFailed, judge } from "./rules";
import type { Receipt, ReceiptState } from "./types";

const DAY = 864e5;

export type ReportPeriod = "day" | "week" | "month" | "year";
export const REPORT_PERIODS: ReportPeriod[] = ["day", "week", "month", "year"];
const DAYS_BACK: Record<Exclude<ReportPeriod, "day">, number> = { week: 7, month: 30, year: 365 };

/** Where a period starts: midnight for today, otherwise a number of days before now. */
export const periodStart = (period: ReportPeriod, now = Date.now()) => (period === "day" ? new Date(now).setHours(0, 0, 0, 0) : now - DAYS_BACK[period] * DAY);

export type Outcome = "ok" | "nc" | "open";
export const OUTCOMES: Outcome[] = ["ok", "nc", "open"];
/** Accepted is conforming. A failure counts as non-conforming whatever was decided afterwards. The rest is still on its way. */
export const outcomeOf = (state: ReceiptState): Outcome => (state === "accepted" ? "ok" : state === "rejected" || state === "concession" || state === "decision" ? "nc" : "open");

export interface Counts extends Record<Outcome, number> {
  received: number;
  inspected: number;
}
/** Received, inspected, conforming, non-conforming and still open, from the states of a set of receipts. */
export function countStates(states: ReceiptState[]): Counts {
  const n: Record<Outcome, number> = { ok: 0, nc: 0, open: 0 };
  states.forEach((s) => { n[outcomeOf(s)]++; });
  return { received: states.length, inspected: n.ok + n.nc, ...n };
}

export interface Summary extends Counts {
  rows: Receipt[];
}
export function summarise(receipts: Receipt[], since: number): Summary {
  const rows = receipts.filter((r) => r.createdAt >= since);
  return { rows, ...countStates(rows.map((r) => evaluate(r).state)) };
}

export interface WeekCount extends Record<Outcome, number> {
  /** Monday, 00:00. */
  from: number;
  total: number;
}

/** Monday 00:00 of the last eight calendar weeks, oldest first, and of the week after this one: nine instants on the reader's clock. */
export function weekStarts(now = Date.now()): number[] {
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return Array.from({ length: 9 }, (_, i) => { const from = new Date(monday); from.setDate(from.getDate() - 7 * (7 - i)); return from.getTime(); });
}

/** Sorts receipts into the weeks between the given starts. */
export function countWeeks(points: { at: number; state: ReceiptState }[], starts: number[]): WeekCount[] {
  return starts.slice(0, -1).map((from, i) => {
    const week: WeekCount = { from, ok: 0, nc: 0, open: 0, total: 0 };
    points.filter((p) => p.at >= from && p.at < starts[i + 1]).forEach((p) => { week[outcomeOf(p.state)]++; week.total++; });
    return week;
  });
}

/** The last eight calendar weeks, oldest first; the last one is the week we are in. */
export const weekCounts = (receipts: Receipt[], now = Date.now()): WeekCount[] => countWeeks(receipts.map((r) => ({ at: r.createdAt, state: evaluate(r).state })), weekStarts(now));

/** The top of the chart's scale: a multiple of four, so the four grid lines fall on whole numbers. */
export const scaleTop = (weeks: WeekCount[]) => Math.max(4, Math.ceil(Math.max(0, ...weeks.map((w) => w.total)) / 4) * 4);

/** Names of the tests and extra trials that were outside the standard, in the current results or in an earlier round. */
export function failedTests(r: Receipt): string[] {
  const sets = [r.results, ...r.rounds.map((x) => x.results)];
  return [...new Set([...sets.flatMap((results) => r.tests.filter((t) => judge(t, results[t.id]?.lab) === false).map((t) => t.name)), ...everFailed(r)])];
}

/** Receipts with at least one result outside the standard, newest first. */
export const nonConformities = (rows: Receipt[]) => rows.filter((r) => failedTests(r).length > 0).sort((a, b) => b.createdAt - a.createdAt);

/* ---------- asking for the summary ---------- */

/** The most non-conformities one request may ask for. */
export const NC_MAX = 2000;

export interface ReportQuery {
  /** The start of the period, as an instant. */
  since: number;
  /** `weekStarts()` of the reader's clock. */
  weeks: number[];
  /** How many non-conformities, from the newest. "Show more" asks again for a longer list. */
  limit: number;
}

/** One non-conformity of the list. The names of the failed tests are for the lab only. */
export interface NcRow {
  id: string;
  name: string;
  createdAt: number;
  supplierId: string;
  state: ReceiptState;
  failed: string[];
}

export interface Report extends Counts {
  weeks: WeekCount[];
  ncRows: NcRow[];
  ncTotal: number;
}

/** The whole summary from the receipts themselves: what the demo does. */
export function buildReport(receipts: Receipt[], q: ReportQuery): Report {
  const { rows, ...counts } = summarise(receipts, q.since);
  const nc = nonConformities(rows);
  return {
    ...counts,
    weeks: countWeeks(receipts.map((r) => ({ at: r.createdAt, state: evaluate(r).state })), q.weeks),
    ncTotal: nc.length,
    ncRows: nc.slice(0, Math.min(Math.max(1, q.limit), NC_MAX)).map((r) => ({ id: r.id, name: r.name, createdAt: r.createdAt, supplierId: r.supplierId, state: evaluate(r).state, failed: failedTests(r) })),
  };
}
