/**
 * A random key of 32 hexadecimal characters. Made with getRandomValues, which a page served over plain http
 * inside the lab also has (crypto.randomUUID needs https).
 */
export function oneTimeKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}
