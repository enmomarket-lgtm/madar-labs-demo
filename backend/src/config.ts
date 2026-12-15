/** Settings come from the environment (and from backend/.env when it exists). */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { secretFrom } from "./totp";

const envFile = fileURLToPath(new URL("../.env", import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const flag = (v: string | undefined, fallback: boolean) => (v == null || v === "" ? fallback : /^(1|true|yes|on)$/i.test(v));
/** A proxy on this machine or on the private network (a tunnel, nginx, Caddy, a host's load balancer). */
export const PRIVATE_NETWORKS = ["127.0.0.0/8", "::1/128", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "fc00::/7", "fe80::/10"];
/** TRUST_PROXY=true: a proxy on this machine or the private network. Or a list of the proxies' addresses: 10.0.0.5,10.0.0.6/31. */
const proxies = (v: string | undefined): false | string[] =>
  v == null || v === "" || /^(0|false|no|off)$/i.test(v) ? false : /^(1|true|yes|on)$/i.test(v) ? PRIVATE_NETWORKS : v.split(",").map((x) => x.trim()).filter(Boolean);
const num = (v: string | undefined, fallback: number) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);

/** Alerts by e-mail. Without it the product works as before and nothing is sent. */
export interface MailConfig {
  /** The mail server: smtp://user:password@host:587, or smtps://… for port 465. */
  url: string;
  /** The sender as people see it: Madar Labs <lab@example.com>. */
  from: string;
  /** Milliseconds a letter waits before it leaves, so an alert that is taken back at once is never sent. */
  delay: number;
  /** The language of a letter to someone whose language is not known yet. */
  lang: "ar" | "fr" | "en";
  /** The address people open the product at. Letters link to the record under it; empty, they carry no link. */
  publicUrl: string;
}

export interface Config {
  databaseUrl: string;
  host: string;
  port: number;
  cookieSecure: boolean;
  /** The proxies whose X-Forwarded-For is believed: none, or these addresses. Never everyone: a visitor could then write any address into the sign-in log. */
  trustProxy: false | string[];
  /** Milliseconds between a final result and telling the warehouse and Purchasing. */
  releaseDelay: number;
  /** Milliseconds without activity before a session ends. */
  sessionIdle: number;
  /** Milliseconds after which a session ends however active it is: the password (and code) are asked again. */
  sessionMax: number;
  /** Who must sign in with a code from an authenticator app as well: administrators (the default), everyone, or nobody (it stays possible for anyone). */
  twoFactor: "admins" | "all" | "none";
  /** Seals the authenticator keys in the database (SECRET_KEY). Without it they are stored readable. */
  secret: Buffer | null;
  /** Days a finished receipt stays in the working list every screen loads. Older ones are reached through the archive and the reports. */
  recentDays: number;
  /** The built screens (`npm run build:live` at the root). Served when the folder exists. */
  webRoot: string;
  mail: MailConfig | null;
  /** Milliseconds between two signs of life on a live-update stream; each one also checks that its session still holds. */
  liveBeat: number;
  logger: boolean;
  now: () => number;
}

export function loadConfig(over: Partial<Config> = {}): Config {
  const env = process.env;
  return {
    databaseUrl: env.DATABASE_URL ?? "postgres://madar:madar@localhost:5432/madar",
    host: env.HOST ?? "127.0.0.1",
    port: num(env.PORT, 8787),
    cookieSecure: flag(env.COOKIE_SECURE, env.NODE_ENV === "production"),
    trustProxy: proxies(env.TRUST_PROXY),
    releaseDelay: num(env.RELEASE_DELAY_SECONDS, 10) * 1000,
    sessionIdle: num(env.SESSION_IDLE_HOURS, 12) * 36e5,
    sessionMax: Math.max(1, num(env.SESSION_MAX_DAYS, 7)) * 864e5,
    twoFactor: env.TWO_FACTOR === "all" || env.TWO_FACTOR === "none" ? env.TWO_FACTOR : "admins",
    secret: secretFrom(env.SECRET_KEY),
    recentDays: Math.max(1, num(env.RECENT_DAYS, 30)),
    webRoot: env.WEB_ROOT ?? fileURLToPath(new URL("../public", import.meta.url)),
    mail: env.SMTP_URL && env.MAIL_FROM ? {
      url: env.SMTP_URL, from: env.MAIL_FROM,
      delay: Math.max(0, num(env.MAIL_DELAY_SECONDS, 60)) * 1000,
      lang: env.MAIL_LANG === "fr" || env.MAIL_LANG === "en" ? env.MAIL_LANG : "ar",
      publicUrl: (env.PUBLIC_URL ?? "").replace(/\/+$/, ""),
    } : null,
    liveBeat: 25_000,
    logger: flag(env.LOG, true),
    now: () => Date.now(),
    ...over,
  };
}
