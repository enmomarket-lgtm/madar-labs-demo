/** A real server on a real PostgreSQL, filled with the demo lab, and a clock the test moves by hand. */
import { buildApp } from "../src/app";
import { loadConfig, type Config } from "../src/config";
import { createDb, migrate } from "../src/db";
import { seedDemo } from "../src/demo";
import type { Receipt } from "../../src/domain/types";

// invented, for the test database only
export const PASSWORD = "test-password-1";
const URL = process.env.TEST_DATABASE_URL ?? "postgres://madar@127.0.0.1:54329/madar_test";
// an afternoon, so the demo's "this morning" deliveries are today's
export const START = new Date(2026, 11, 14, 14, 0, 0).getTime();

export interface Answer<T = any> { status: number; body: T } // eslint-disable-line @typescript-eslint/no-explicit-any
export type As = Awaited<ReturnType<Awaited<ReturnType<typeof start>>["as"]>>;

/** The session cookie among those an answer sets ("name=value"), when there is one. */
export function sessionCookie(set: string | string[] | number | undefined): string | undefined {
  return ([] as string[]).concat(set == null ? [] : (set as string | string[])).map((c) => String(c).split(";")[0]).find((c) => /^(__Host-)?madar_session=./.test(c));
}

export async function start(overrides: Partial<Config> = {}) {
  let clock = START;
  const config = loadConfig({ databaseUrl: URL, logger: false, releaseDelay: 10_000, sessionIdle: 12 * 36e5, cookieSecure: false, webRoot: "/nowhere", mail: null,
    // two-step sign-in is tested on its own (two-factor.test.ts); everywhere else a password is enough
    twoFactor: "none", secret: null, now: () => clock, ...overrides });
  const db = createDb(URL);
  await migrate(db);
  const { app, receipts, events, mailer, tidy } = await buildApp({ db, config });
  const cookies = new Map<string, string>();

  const call = (cookie: string | undefined, headers: Record<string, string> = { "x-requested-with": "madar" }) => async <T = any>(method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown): Promise<Answer<T>> => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const res = await app.inject({ method, url, payload: payload as never, headers: { ...headers, ...(cookie ? { cookie } : {}) } });
    return { status: res.statusCode, body: (res.body ? res.json() : undefined) as T };
  };

  /** Signs in once per person and keeps the cookie. */
  async function as(username: string, password = PASSWORD) {
    if (!cookies.has(username)) {
      const res = await app.inject({ method: "POST", url: "/api/auth/login", payload: { username, password }, headers: { "x-requested-with": "madar" } });
      if (res.statusCode !== 200) throw new Error(`sign-in of ${username} failed: ${res.statusCode} ${res.body}`);
      cookies.set(username, sessionCookie(res.headers["set-cookie"])!);
    }
    // as a browser does: a new session cookie in an answer (after a password change) replaces the one kept
    const send = async <T = any>(method: "GET" | "POST" | "PUT" | "PATCH", url: string, payload?: unknown): Promise<Answer<T>> => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const res = await app.inject({ method, url, payload: payload as never, headers: { "x-requested-with": "madar", cookie: cookies.get(username)! } });
      const renewed = sessionCookie(res.headers["set-cookie"]);
      if (renewed) cookies.set(username, renewed);
      return { status: res.statusCode, body: (res.body ? res.json() : undefined) as T };
    };
    return {
      get: <T = any>(url: string) => send<T>("GET", url), // eslint-disable-line @typescript-eslint/no-explicit-any
      post: <T = any>(url: string, payload: unknown = {}) => send<T>("POST", url, payload), // eslint-disable-line @typescript-eslint/no-explicit-any
      put: <T = any>(url: string, payload: unknown = {}) => send<T>("PUT", url, payload), // eslint-disable-line @typescript-eslint/no-explicit-any
      patch: <T = any>(url: string, payload: unknown = {}) => send<T>("PATCH", url, payload), // eslint-disable-line @typescript-eslint/no-explicit-any
      /** One receipt, as this person is sent it. */
      receipt: async (id: string) => (await send<Receipt>("GET", `/api/receipts/${id}`)).body,
      /** Sends a file as the browser does: the bytes are the body. */
      upload: async (data: Buffer, type: string, name: string): Promise<Answer> => {
        const res = await app.inject({ method: "POST", url: "/api/files", payload: data, headers: { "x-requested-with": "madar", "content-type": type, "x-file-name": encodeURIComponent(name), cookie: cookies.get(username)! } });
        return { status: res.statusCode, body: res.json() };
      },
      /** A file as it is served: its headers and its bytes. */
      download: (id: string) => app.inject({ method: "GET", url: `/api/files/${id}`, headers: { cookie: cookies.get(username)! } }),
    };
  }

  return {
    app, db, receipts, events, mailer, tidy, as,
    /** Without a session. */
    anon: call(undefined),
    raw: call,
    cookieOf: (username: string) => cookies.get(username),
    /** Back to the first data, everyone signed out. */
    async reset() { clock = START; cookies.clear(); await seedDemo(db, { now: clock, password: PASSWORD }); },
    tick(ms: number) { clock += ms; },
    now: () => clock,
    /** This person signs in again at their next request (their sessions were ended on the server). */
    forget(username: string) { cookies.delete(username); },
    /** Some days later: everyone signs in again, as their sessions ran out meanwhile. */
    daysLater(days: number) { clock += days * 864e5; cookies.clear(); },
    /** The delay is over: the decision is passed on. */
    async release() { clock += 10_001; return receipts.releaseDue(); },
    async stop() { await app.close(); await db.close(); },
  };
}
