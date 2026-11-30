/** The figures of the materials summary (REP-01, REP-02), counted from the receipts. Pure functions, no React. */
import { evaluate, judge } from "@/domain/rules";
import type { Receipt, ReceiptState } from "@/domain/types";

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

export interface Summary {
  rows: Receipt[];
  received: number;
  inspected: number;
  ok: number;
  nc: number;
  open: number;
}

export function summarise(receipts: Receipt[], since: number): Summary {
  const rows = receipts.filter((r) => r.createdAt >= since);
  const n: Record<Outcome, number> = { ok: 0, nc: 0, open: 0 };
  rows.forEach((r) => { n[outcomeOf(evaluate(r).state)]++; });
  return { rows, received: rows.length, inspected: n.ok + n.nc, ...n };
}

export interface WeekCount extends Record<Outcome, number> {
  /** Monday, 00:00. */
  from: number;
  total: number;
}

/** The last eight calendar weeks, oldest first; the last one is the week we are in. */
export function weekCounts(receipts: Receipt[], now = Date.now()): WeekCount[] {
  const monday = new Date(now);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  return Array.from({ length: 8 }, (_, i) => {
    const from = new Date(monday);
    from.setDate(from.getDate() - 7 * (7 - i));
    const to = new Date(from);
    to.setDate(to.getDate() + 7);
    const week: WeekCount = { from: from.getTime(), ok: 0, nc: 0, open: 0, total: 0 };
    receipts.filter((r) => r.createdAt >= from.getTime() && r.createdAt < to.getTime()).forEach((r) => { week[outcomeOf(evaluate(r).state)]++; week.total++; });
    return week;
  });
}

/** The top of the chart's scale: a multiple of four, so the four grid lines fall on whole numbers. */
export const scaleTop = (weeks: WeekCount[]) => Math.max(4, Math.ceil(Math.max(0, ...weeks.map((w) => w.total)) / 4) * 4);

/** Names of the tests that were outside the standard, in the current results or in an earlier round. */
export function failedTests(r: Receipt): string[] {
  const sets = [r.results, ...r.rounds.map((x) => x.results)];
  return [...new Set(sets.flatMap((results) => r.tests.filter((t) => judge(t, results[t.id]?.lab) === false).map((t) => t.name)))];
}

/** Receipts with at least one result outside the standard, newest first. */
export const nonConformities = (rows: Receipt[]) => rows.filter((r) => failedTests(r).length > 0).sort((a, b) => b.createdAt - a.createdAt);
