/** Passwords are never stored: only a slow, salted hash (scrypt, built into Node). */
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/** The cost OWASP asks of scrypt (N = 2^17, 128 MB for each check): about half a second here, per guess. */
const N = 2 ** Math.max(14, Number(process.env.SCRYPT_LOG_N) || 17), R = 8, P = 1, KEY = 32;
const derive = (password: string, salt: Buffer, n = N, r = R, p = P) =>
  new Promise<Buffer>((resolve, reject) => scrypt(password.normalize("NFKC"), salt, KEY, { N: n, r, p, maxmem: 256 * n * r }, (e, key) => (e ? reject(e) : resolve(key))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return ["scrypt", N, R, P, salt.toString("base64"), key.toString("base64")].join("$");
}

/** A hash made with a lower cost than today's: it is made again at the next good sign-in. */
export const weakerHash = (stored: string) => { const [kind, n, r, p] = stored.split("$"); return kind !== "scrypt" || Number(n) < N || Number(r) < R || Number(p) < P; };

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [kind, n, r, p, salt, key] = stored.split("$");
  if (kind !== "scrypt" || !salt || !key) return false;
  const want = Buffer.from(key, "base64");
  const got = await derive(password, Buffer.from(salt, "base64"), Number(n), Number(r), Number(p));
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Long enough to resist guessing, without rules people work around (NIST SP 800-63B): a length, and no password that
 *  everyone tries first. */
export const PASSWORD_MIN = 12;

/** Words tried first by anyone guessing, in the lab's three languages; a password that is one of them with digits or signs
 *  around it ("Password2026!", "azerty123456") is refused. */
const COMMON = new Set(`password passw0rd motdepasse motdepass mdp azerty azertyuiop qwerty qwertyuiop qwertz admin administrator administrateur
  root user utilisateur test testing welcome bienvenue bonjour salut soleil iloveyou jetaime letmein monkey dragon football princess sunshine
  master shadow superman batman michael secret changeme change default abc abcdef abcdefgh abcdefghijkl abcd azertyui
  madar madarlabs madarlab labo laboratoire laboratory lab chimie chemistry senegal dakar marhaba salam salamalaikum bismillah allah
  marocco maroc tunisie algerie france paris`.split(/\s+/));

const isRun = (p: string) => {
  // 111111111111, 123456789012, 987654321098, abcabcabcabc
  if (/^(.{1,4})\1+$/.test(p)) return true;
  const steps = new Set<number>();
  for (let i = 1; i < p.length; i++) steps.add((p.charCodeAt(i) - p.charCodeAt(i - 1) + 10) % 10);
  return /^\d+$/.test(p) && steps.size === 1;
};

/** A code the screens translate. `personal`: the person's username and name, which a password must not simply be. */
export function passwordCode(password: unknown, personal: string[] = []): "password_short" | "password_long" | "password_common" | null {
  // counted as the hash will see it: "e" and an accent are one letter
  if (typeof password !== "string" || [...password.normalize("NFKC")].length < PASSWORD_MIN) return "password_short";
  if (password.length > 200) return "password_long";
  const p = password.normalize("NFKC").toLowerCase();
  const core = p.replace(/[\s\p{P}\p{S}]/gu, "").replace(/^\d+|\d+$/g, "");
  if (isRun(p.replace(/\s/g, "")) || !core || COMMON.has(core) || isRun(core)) return "password_common";
  // the username or a part of the name, with only digits or signs added
  const words = personal.flatMap((w) => w.toLowerCase().split(/[\s.\-_]+/)).filter((w) => w.length >= 3);
  if (words.some((w) => core === w || core.replace(w, "") === "" || core === [...w].reverse().join(""))) return "password_common";
  return null;
}

/** The same rule in a sentence, for the command line and the start-up log. */
export function passwordProblem(password: unknown, personal: string[] = []): string | null {
  const code = passwordCode(password, personal);
  return code === "password_short" ? `A password needs at least ${PASSWORD_MIN} characters`
    : code === "password_common" ? "This password is among the first ones anyone would try"
    : code ? "This password is too long" : null;
}
