import { describe, expect, it } from "vitest";
import { blankLabel, invalid, loadLabel, nextBag, printed, qrText, storeLabel, type BagLabel } from "./model";

const day = new Date(2026, 11, 14, 9, 30);
const full = (): BagLabel => ({ ...blankLabel(day), shift: "am", batch: "263", bag: "12", grade: "A+", weight: "520", washing: "hot" });

describe("bag label", () => {
  it("starts from what the paper form has printed on it, dated today", () => {
    expect(blankLabel(day)).toMatchObject({ line: "SER-PET LINE", product: "Pet Flex", color: "Clear", flex: "13 M.L", date: "2026-12-14", shift: "", grade: "", washing: "" });
  });

  it("moves to the next bag of the batch, with its grade and measures to fill in again", () => {
    expect(nextBag({ ...full(), moisture: "0.4" })).toMatchObject({ batch: "263", bag: "13", grade: "", weight: "", moisture: "", shift: "am", washing: "hot" });
    expect(nextBag({ ...full(), bag: "١٢" }).bag).toBe("13");
    expect(nextBag({ ...full(), bag: "" }).bag).toBe("");
  });

  it("refuses only what cannot be printed as it is: an empty field is written by hand", () => {
    expect(invalid(blankLabel(day))).toEqual({});
    expect(invalid({ ...full(), weight: "12,5", moisture: "٠٫٤" })).toEqual({});
    expect(invalid({ ...full(), weight: "abc", moisture: "120", bag: "1.5" })).toEqual({ weight: true, moisture: true, bag: true });
    expect(invalid({ ...full(), weight: "0" })).toEqual({ weight: true });
  });

  it("prints the day first, Latin digits, and a quantity written one way", () => {
    expect(printed({ ...full(), weight: "٥٢٠", moisture: "0,40", batch: " ٢٦٣ " })).toMatchObject({ date: "14/12/2026", weight: "520", moisture: "0.4", batch: "263" });
  });

  it("puts a QR code only on a label that names its bag, reading out what is printed", () => {
    expect(qrText({ ...full(), bag: "" })).toBeNull();
    const text = qrText(full()) ?? "";
    for (const line of ["Batch No.: 263", "Bag No.: 12", "Gross Weight: 520 kg", "Shift: AM", "Quality Grade: A+", "Washing Type: Hot"]) expect(text).toContain(line);
    expect(text).not.toContain("Moisture");
  });

  it("keeps on this computer what stays from bag to bag, never the day's shift or a bag's grade and measures", () => {
    storeLabel({ ...full(), moisture: "0.4", line: "LINE 2" }, "a5");
    const { label, sheet } = loadLabel(new Date(2026, 11, 15));
    expect(sheet).toBe("a5");
    expect(label).toMatchObject({ line: "LINE 2", batch: "263", bag: "12", washing: "hot", date: "2026-12-15", shift: "", grade: "", weight: "", moisture: "" });
  });

  it("starts afresh from anything it cannot read", () => {
    localStorage.setItem("madar-labs-bag-label-v1", "{not json");
    expect(loadLabel(day)).toEqual({ label: blankLabel(day), sheet: "a4" });
    localStorage.setItem("madar-labs-bag-label-v1", JSON.stringify({ washing: "warm", sheet: "letter", bag: 7 }));
    expect(loadLabel(day)).toEqual({ label: blankLabel(day), sheet: "a4" });
  });
});
