/** Building a material's tests from typed lines or from another material. Used for the standards and for a lab sample's tests. */
import { markDuplicates, nameKey, parseTestLine, type ParsedLine } from "./rules";
import type { Material, TestSpec } from "./types";

export type GoodLine = Extract<ParsedLine, { ok: true }>;
export const isGood = (p: ParsedLine): p is GoodLine => p.ok;

let seq = 0;
const newId = (prefix: string) => prefix + Date.now().toString(36) + (seq++).toString(36);

export const testFromLine = (p: GoodLine): TestSpec => ({ id: newId("t"), name: p.name, unit: p.unit, type: p.type, min: p.min, max: p.max, text: p.text });

/** The typed lines, each understood or refused; a test that is already there is refused. */
export function parseQuick(text: string, existing: TestSpec[]): ParsedLine[] {
  const lines = text.split("\n").map(parseTestLine).filter((p): p is ParsedLine => p !== null);
  return markDuplicates(lines, existing.map((x) => x.name));
}

/** The tests of another material that are not there yet, as new tests. */
export const testsToCopy = (from: Pick<Material, "tests">, into: Pick<Material, "tests">): TestSpec[] =>
  from.tests.filter((x) => !into.tests.some((y) => nameKey(y.name) === nameKey(x.name))).map((x) => ({ ...x, id: newId("c") }));
