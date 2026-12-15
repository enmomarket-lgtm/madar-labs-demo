/* The label stuck on a finished-product bag: what it holds, how a new one starts, and what is kept between visits.
   Pure: no UI, no server. The fields and their order are those of the client's own paper form (SER-PET line). */
import { parseValue } from "@/domain/rules";

export type Shift = "am" | "pm" | "";
export type Grade = "A+" | "A" | "B" | "C" | "";
export type Washing = "hot" | "cold" | "";
/** A4: two labels side by side on a landscape sheet, to cut in half. A5: one label per sheet. */
export type Sheet = "a4" | "a5";

/** Everything as typed. An empty field prints blank, to be written by hand; an empty choice prints its circles empty. */
export interface BagLabel {
  line: string;
  product: string;
  /** yyyy-mm-dd, as a date field gives it */
  date: string;
  shift: Shift;
  batch: string;
  bag: string;
  grade: Grade;
  color: string;
  /** kilograms */
  weight: string;
  /** percent */
  moisture: string;
  flex: string;
  washing: Washing;
}

export const GRADES = ["A+", "A", "B", "C"] as const;

const two = (n: number) => String(n).padStart(2, "0");
/** Today on this computer's clock, as a date field wants it. */
export const today = (now = new Date()) => `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;

/** A new label: what the paper form already has printed on it. The date is today's; the rest is chosen or measured. */
export const blankLabel = (now = new Date()): BagLabel => ({
  line: "SER-PET LINE", product: "Pet Flex", date: today(now), shift: "", batch: "", bag: "", grade: "",
  color: "Clear", weight: "", moisture: "", flex: "13 M.L", washing: "",
});

/** Digits typed on an Arabic keyboard (٠١٢ or ۰۱۲) as 0 1 2, so the label reads the same whatever keyboard was used. */
const latin = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0xf));

/** A quantity as people type it here: "520", "12,5", Arabic digits or decimal sign. null when it is not one. */
export function readNumber(raw: string): number | null {
  const v = parseValue(raw);
  return v && v.op === "" ? v.n : null;
}

/** The bag's number when it is a whole number above zero, the only kind that has a next one. */
export function bagNumber(raw: string): number | null {
  const n = readNumber(raw);
  return n != null && Number.isInteger(n) && n > 0 ? n : null;
}

/** The fields that hold something the label cannot print as it is. An empty field is never one of them. */
export function invalid(l: BagLabel): { weight?: true; moisture?: true; bag?: true } {
  const out: { weight?: true; moisture?: true; bag?: true } = {};
  if (l.weight.trim()) { const n = readNumber(l.weight); if (n == null || n <= 0) out.weight = true; }
  if (l.moisture.trim()) { const n = readNumber(l.moisture); if (n == null || n < 0 || n > 100) out.moisture = true; }
  if (l.bag.trim() && bagNumber(l.bag) == null) out.bag = true;
  return out;
}

/** The next bag of the same batch: its number one higher, and what is graded and measured bag by bag left to fill in again. */
export function nextBag(l: BagLabel): BagLabel {
  const n = bagNumber(l.bag);
  return { ...l, bag: n == null ? l.bag : String(n + 1), grade: "", weight: "", moisture: "" };
}

/** "2026-12-14" -> "14/12/2026", day first as the paper form writes it. */
export const dateShown = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};

/** The words the label prints: trimmed, Latin digits, quantities written the one way ("12,5" prints 12.5). */
export function printed(l: BagLabel) {
  const amount = (raw: string) => { const n = readNumber(raw); return n == null ? latin(raw.trim()) : String(n); };
  return {
    line: l.line.trim(), product: l.product.trim(), date: dateShown(l.date), shift: l.shift,
    batch: latin(l.batch.trim()), bag: amount(l.bag), grade: l.grade, color: l.color.trim(),
    weight: amount(l.weight), moisture: amount(l.moisture), flex: latin(l.flex.trim()), washing: l.washing,
  };
}

const SHIFT_WORD: Record<Shift, string> = { am: "AM", pm: "PM", "": "" };
const WASHING_WORD: Record<Washing, string> = { hot: "Hot", cold: "Cold", "": "" };

/**
 * What the QR code on the label reads out: the fields it prints, one per line, so any phone camera shows them.
 * None until the bag is known by its batch and its number: a code that names no bag would only mislead.
 */
export function qrText(l: BagLabel): string | null {
  const p = printed(l);
  if (!p.batch || !p.bag) return null;
  const rows: [string, string][] = [
    ["Line", p.line], ["Product", p.product], ["Date", p.date], ["Shift", SHIFT_WORD[p.shift]], ["Batch No.", p.batch], ["Bag No.", p.bag],
    ["Quality Grade", p.grade], ["Color", p.color], ["Gross Weight", p.weight && `${p.weight} kg`], ["Moisture", p.moisture && `${p.moisture} %`],
    ["Flex Size", p.flex], ["Washing Type", WASHING_WORD[p.washing]],
  ];
  return rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("\n");
}

const KEY = "madar-labs-bag-label-v1";
/**
 * Kept on this computer between visits: what stays the same from one bag to the next, and the last bag's number.
 * The date and the shift start from the day itself, and the grade and what is measured start blank, so a label is
 * never printed with yesterday's shift or another bag's weight.
 */
const KEPT = ["line", "product", "batch", "bag", "color", "flex"] as const;

export function loadLabel(now = new Date()): { label: BagLabel; sheet: Sheet } {
  const label = blankLabel(now);
  let saved: Record<string, unknown> | null = null;
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null; } catch { saved = null; }
  if (!saved || typeof saved !== "object") return { label, sheet: "a4" };
  for (const k of KEPT) if (typeof saved[k] === "string") label[k] = saved[k];
  if (saved.washing === "hot" || saved.washing === "cold") label.washing = saved.washing;
  return { label, sheet: saved.sheet === "a5" ? "a5" : "a4" };
}

export function storeLabel(label: BagLabel, sheet: Sheet) {
  const kept: Record<string, string> = { washing: label.washing, sheet };
  for (const k of KEPT) kept[k] = label[k];
  try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* a browser that keeps nothing: the page still works, from a new label */ }
}
