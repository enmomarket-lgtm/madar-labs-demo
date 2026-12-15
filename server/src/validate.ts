/** Small checks on what a browser sends. Anything unexpected is refused, never guessed. */
import { fail } from "./errors";

export type Body = Record<string, unknown>;

export function body(x: unknown): Body {
  if (!x || typeof x !== "object" || Array.isArray(x)) return fail("invalid", "A JSON object is expected");
  return x as Body;
}
export function text(x: unknown, field: string, max = 200): string {
  if (x == null) return "";
  if (typeof x !== "string") return fail("invalid", `${field} must be text`);
  if (x.length > max) return fail("invalid", `${field} is too long`);
  return x;
}
export function need(x: unknown, field: string, max = 200): string {
  const s = text(x, field, max).trim();
  return s || fail("invalid", `${field} is required`);
}
export function oneOf<T extends string>(x: unknown, field: string, values: readonly T[]): T {
  return values.includes(x as T) ? (x as T) : fail("invalid", `${field} must be one of: ${values.join(", ")}`);
}
export function bool(x: unknown, field: string): boolean {
  return typeof x === "boolean" ? x : fail("invalid", `${field} must be true or false`);
}
export function numOrNull(x: unknown, field: string): number | null {
  if (x == null) return null;
  return typeof x === "number" && Number.isFinite(x) ? x : fail("invalid", `${field} must be a number`);
}
export function list(x: unknown, field: string, max = 200): unknown[] {
  if (!Array.isArray(x)) return fail("invalid", `${field} must be a list`);
  return x.length > max ? fail("invalid", `${field} is too long`) : x;
}
