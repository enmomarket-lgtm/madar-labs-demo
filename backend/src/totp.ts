/** Two-step sign-in: the six-digit codes of an authenticator app (RFC 6238, the kind every such app reads), and the
 *  one-time recovery codes for a lost phone. Built on Node's own crypto. */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** The app's code changes every 30 seconds. */
export const STEP_MS = 30_000;
/** A phone's clock may be a little off: the code before and after the current one are accepted too. */
const DRIFT = 1;

export function toBase32(bytes: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) {
    value = ((value << 8) | byte) & 0xffff; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function fromBase32(text: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of text.toUpperCase().replace(/[\s=-]/g, "")) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) throw new Error("not base32");
    value = ((value << 5) | i) & 0xffff; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** The code for one step (RFC 4226). */
export function codeAt(key: Buffer, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", key).update(counter).digest();
  const at = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** The step a typed code belongs to, or null when it is wrong. A step at or before `usedStep` is refused: a code works once. */
export function checkCode(key: Buffer, code: string, now: number, usedStep: number | null): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(now / STEP_MS);
  for (let d = -DRIFT; d <= DRIFT; d++) {
    const s = step + d;
    if (usedStep != null && s <= usedStep) continue;
    if (timingSafeEqual(Buffer.from(codeAt(key, s)), Buffer.from(code))) return s;
  }
  return null;
}

/** A new key for an authenticator app: 160 random bits, the size RFC 4226 recommends. */
export const newKey = () => randomBytes(20);

/** The link an authenticator app understands (also the content of a QR code). */
export const keyUri = (key: Buffer, username: string, issuer = "Madar Labs") =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(username)}?secret=${toBase32(key)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

/** What is typed, without spaces or dashes, in small letters. */
export const cleanCode = (typed: string) => typed.replace(/[\s-]/g, "").toLowerCase();
/** Ten codes of ten letters and digits (50 bits each), shown once as "xxxxx-xxxxx". Only their hashes are kept. */
export function newRecoveryCodes(n = 10): string[] {
  return Array.from({ length: n }, () => {
    const c = toBase32(randomBytes(7)).slice(0, 10).toLowerCase();
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });
}
export const hashRecovery = (code: string) => createHash("sha256").update(cleanCode(code)).digest("hex");

/** The app key as stored: sealed with the server's SECRET_KEY (AES-256-GCM, bound to the account), so a copy of the
 *  database alone does not give anyone the codes. Without a key it is stored readable, marked so, and sealed at the next start with one. */
export function sealKey(secret: Buffer | null, key: Buffer, uid: string): string {
  if (!secret) return "plain:" + key.toString("base64");
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", secret, iv);
  c.setAAD(Buffer.from(uid));
  const body = Buffer.concat([c.update(key), c.final()]);
  return "v1:" + Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}

export function openKey(secret: Buffer | null, stored: string, uid: string): Buffer {
  if (stored.startsWith("plain:")) return Buffer.from(stored.slice(6), "base64");
  if (!stored.startsWith("v1:")) throw new Error("unknown two-step key format");
  if (!secret) throw new Error("SECRET_KEY is not set: two-step keys cannot be read");
  const raw = Buffer.from(stored.slice(3), "base64");
  const d = createDecipheriv("aes-256-gcm", secret, raw.subarray(0, 12));
  d.setAAD(Buffer.from(uid));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]);
}

/** The server's secret from its setting: 64 hex characters as they are, anything else (at least 32 characters) hashed to 32 bytes. */
export function secretFrom(text: string | undefined): Buffer | null {
  const s = (text ?? "").trim();
  if (!s) return null;
  if (/^[0-9a-f]{64}$/i.test(s)) return Buffer.from(s, "hex");
  if (s.length < 32) throw new Error("SECRET_KEY must have at least 32 characters (openssl rand -hex 32)");
  return createHash("sha256").update(s).digest();
}
