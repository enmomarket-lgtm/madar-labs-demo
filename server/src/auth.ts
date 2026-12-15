/** Sign-in. A person is who their session says they are; nothing a browser sends about identity is believed. */
import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Person, Role, RoleId } from "../../src/domain/types";
import type { Config } from "./config";
import { audit, type Db, type Row } from "./db";
import { fail } from "./errors";
import { isLang, LANGS, type Lang } from "./mail";
import { hashPassword, passwordCode, passwordProblem, verifyPassword, weakerHash } from "./passwords";
import { checkCode, cleanCode, hashRecovery, keyUri, newKey, newRecoveryCodes, openKey, sealKey, toBase32 } from "./totp";
import { body, bool, need, oneOf, text } from "./validate";

export interface Actor {
  uid: string;
  username: string;
  name: string;
  role: RoleId;
  admin: boolean;
  mustChangePassword: boolean;
  /** Signs in with a code from an authenticator app as well. */
  twoFactor: boolean;
  /** Must set that up before anything opens (administrators, or everyone, as the server is set). */
  mustSetUpTwoFactor: boolean;
  /** The server's rule obliges this person to sign in with a code: they cannot switch it off. */
  twoFactorRequired: boolean;
  /** When this session last proved who it is (password, and code): milliseconds. */
  confirmedAt: number;
  /** Where this person's alerts are also sent, when they have an address and left it switched on. */
  email: string | null;
  emailAlerts: boolean;
  /** The language their browser last showed the product in. */
  lang: Lang | null;
}

declare module "fastify" {
  interface FastifyRequest {
    actor: Actor | null;
  }
}

export interface Deps {
  db: Db;
  config: Config;
}

export const ROLE_NAME: Record<RoleId, Role> = { wh: "warehouse", qc: "qc", dep: "deputy", chem: "chemist", mgr: "manager", pur: "purchasing" };
export const ROLES = Object.keys(ROLE_NAME) as RoleId[];

const initialsOf = (name: string) => name.replace(/[^A-Z]/g, "").slice(0, 2) || name.slice(0, 2).toUpperCase();
export const toPerson = (a: Actor): Person => ({
  id: a.role, name: a.name, initials: initialsOf(a.name), role: ROLE_NAME[a.role], uid: a.uid, username: a.username, admin: a.admin, mustChangePassword: a.mustChangePassword,
  twoFactor: a.twoFactor, mustSetUpTwoFactor: a.mustSetUpTwoFactor, twoFactorRequired: a.twoFactorRequired, email: a.email, emailAlerts: a.emailAlerts, lang: a.lang,
});
/** Whether the server's setting obliges this person to sign in with a code. */
export const codeRequired = (rule: Config["twoFactor"], admin: boolean) => rule === "all" || (rule === "admins" && admin);
export const actorOf = (u: Row, rule: Config["twoFactor"], confirmedAt = 0): Actor => ({
  uid: u.id, username: u.username, name: u.name, role: u.role, admin: u.admin, mustChangePassword: u.must_change_password,
  twoFactor: !!u.totp_key, mustSetUpTwoFactor: !u.totp_key && codeRequired(rule, u.admin), twoFactorRequired: codeRequired(rule, u.admin), confirmedAt,
  email: u.email ?? null, emailAlerts: u.email_alerts, lang: isLang(u.lang) ? u.lang : null,
});

/** Over https the cookies carry the browser's own guarantees: "__Host-" cannot be set by another site of the same domain,
 *  nor for a narrower path, so nobody can slip their own session under a person's. */
export const cookieNames = (secure: boolean) => ({
  session: secure ? "__Host-madar_session" : "madar_session",
  /** a right password on its way to the page that asks for its code; only sent to the sign-in routes */
  code: secure ? "__Secure-madar_code" : "madar_code",
  /** a browser this person signed in on before */
  device: secure ? "__Secure-madar_device" : "madar_device",
});
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Wrong passwords within the window: for one name from one network, for one name from anywhere, and from one network for any name;
 *  and over a day, for one name. A browser where the person signed in before is not held by the last three: guessing from
 *  elsewhere cannot lock someone out of their own computer. */
const MAX_FAILS = 8, MAX_FAILS_NAME = 20, MAX_FAILS_ADDRESS = 30, MAX_FAILS_DAY = 100, FAIL_WINDOW = 15 * 60_000, DAY = 864e5, TOUCH_EVERY = 5 * 60_000;
/** Wrong codes in a day for one person: whoever types them already knows the password, so very few. */
const MAX_CODE_FAILS = 5;
/** A right password waits this long for its code, and allows this many wrong ones. */
const CHALLENGE_MS = 5 * 60_000, CHALLENGE_TRIES = 3;
/** A browser is remembered this long after its last good sign-in; a person keeps their most recent ones. */
const DEVICE_MS = 180 * DAY, DEVICES_KEPT = 10;
/** Steps that hand out or take back access (a password set by an administrator, administrator rights, a code reset) need the
 *  session to have proved who it is this recently; otherwise the password (and code) are asked again. */
export const CONFIRM_MS = 10 * 60_000;
/** A password given by an administrator works this long. */
export const TEMPORARY_MS = 3 * DAY;
/** Checking a password is slow on purpose. So many are checked at once, so many wait; beyond that a flood of sign-ins is turned away. */
const CHECKS_AT_ONCE = 4, CHECKS_WAITING = 32, CHECKS_PER_ADDRESS = 4;
/** Seconds without a key pressed or a click after which a screen's own requests no longer keep its session alive. */
const IDLE_SCREEN = 15 * 60;
/** Reachable without a session. */
const OPEN = new Set(["/api/health", "/api/auth/login", "/api/auth/login/code", "/api/auth/me", "/api/auth/logout"]);
const TOO_MANY = "Too many attempts. Try again in a few minutes.";

/** The person a request acts for. Routes that reach their handler always have one. */
export const actor = (req: { actor: Actor | null }): Actor => req.actor ?? fail("unauthorized");
export function only(a: Actor, ...roles: RoleId[]) {
  if (!roles.includes(a.role)) fail("forbidden", `${ROLE_NAME[a.role]} may not do this`);
}
/** A step that hands out or takes back access: this session must have proved who it is a moment ago. */
export function confirmed(a: Actor, now: number) {
  if (now - a.confirmedAt > CONFIRM_MS) fail("forbidden", "confirm_needed");
}

const safeDecode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** The network an address belongs to, for counting attempts: an IPv6 visitor holds a whole /64 and could change address at every try. */
export function networkOf(ip: string): string {
  const bare = ip.replace(/%.*$/, "").toLowerCase();
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(bare);
  if (v4) return v4[1];
  if (!bare.includes(":")) return bare;
  const [head, tail] = bare.split("::");
  const h = head ? head.split(":") : [], t = tail ? tail.split(":") : [];
  const groups = tail === undefined ? h : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "") || "0").join(":") + "::/64";
}

/** Runs at most `at` jobs at once and lets `waiting` more wait their turn; any more are refused. */
function gate(at: number, waiting: number) {
  let busy = 0;
  const queue: (() => void)[] = [];
  return async <T>(run: () => Promise<T>): Promise<T> => {
    if (busy < at) busy++;
    else if (queue.length >= waiting) fail("too_many", TOO_MANY);
    else await new Promise<void>((go) => queue.push(go));
    try { return await run(); } finally { const next = queue.shift(); if (next) next(); else busy--; }
  };
}

/** Jobs with the same key run one after the other: an attempt waits for the one before it, so it is always counted against
 *  what that one wrote. Waiting, not refusing: a stream of attempts for a name cannot keep its owner out. */
function oneAtATime() {
  const tails = new Map<string, Promise<void>>();
  return async <T>(key: string, run: () => Promise<T>): Promise<T> => {
    const before = tails.get(key) ?? Promise.resolve();
    let done!: () => void;
    const mine = before.then(() => new Promise<void>((go) => { done = go; }));
    tails.set(key, mine);
    await before;
    try { return await run(); } finally { done(); if (tails.get(key) === mine) tails.delete(key); }
  };
}

export function registerAuth(app: FastifyInstance, { db, config }: Deps) {
  const names = cookieNames(config.cookieSecure);
  const cookie = { path: "/", httpOnly: true, sameSite: "lax" as const, secure: config.cookieSecure };
  const authCookie = { ...cookie, path: "/api/auth", sameSite: "strict" as const };
  // checking an unknown username takes as long as a known one, so the answer does not say which names exist
  let decoy: Promise<string> | null = null;
  // How long one check takes at today's cost, learnt from the checks made at that cost. A refusal is never answered
  // faster: a name whose password was stored at an older, cheaper cost would otherwise answer sooner than a name
  // that does not exist, and tell a guesser which names are real.
  let fullCheckMs = 0;
  const checks = gate(CHECKS_AT_ONCE, CHECKS_WAITING), inTurn = oneAtATime();
  // a few attempts at a time from one network; more are turned away at once
  const fromNetwork = new Map<string, number>();
  const tokenOf = (req: FastifyRequest) => req.cookies[names.session];

  /** The person of a session. `touch`: this request counts as activity and keeps the session alive. */
  async function readSession(token: string, touch = true): Promise<Actor | null> {
    const now = config.now(), hash = hashToken(token);
    // however active, a session ends after sessionMax: a stolen cookie cannot be kept alive for ever
    const { rows } = await db.query(
      `select s.seen_at, s.confirmed_at, u.id, u.username, u.name, u.role, u.admin, u.must_change_password, u.totp_key, u.email, u.email_alerts, u.lang
       from sessions s join users u on u.id = s.user_id
       where s.token_hash = $1 and s.expires_at > $2 and s.created_at > $3 and u.active`, [hash, new Date(now), new Date(now - config.sessionMax)]);
    const row = rows[0];
    if (!row) return null;
    // activity keeps the session alive; written at most every few minutes
    if (touch && now - new Date(row.seen_at).getTime() > TOUCH_EVERY) {
      await db.query("update sessions set seen_at = $2, expires_at = $3 where token_hash = $1", [hash, new Date(now), new Date(now + config.sessionIdle)]);
      await db.query("update users set last_seen_at = $2 where id = $1", [row.id, new Date(now)]);
    }
    return actorOf(row, config.twoFactor, row.confirmed_at ? new Date(row.confirmed_at).getTime() : 0);
  }

  /** Refused once a limit of wrong passwords and codes is reached. `device`: a browser where this person signed in before. */
  async function guard(username: string, net: string, now: number, device: string | null) {
    if (device) {
      // their own browser: only its own wrong attempts count
      const { rows: [f] } = await db.query<{ n: number }>("select count(*)::int as n from login_attempts where device = $1 and not ok and at > $2", [device, new Date(now - FAIL_WINDOW)]);
      if (f.n >= MAX_FAILS) fail("too_many", TOO_MANY);
      return;
    }
    // For this name from this network (since its last good sign-in from there), for this name from anywhere and over a day
    // (a good sign-in elsewhere does not wipe these: it would tell a guesser the name exists), and from this network for any name.
    const { rows: [f] } = await db.query<{ here: number; name: number; day: number; network: number }>(
      `with good as (select coalesce(max(at), '-infinity') as at from login_attempts where lower(username) = $1 and ip = $2 and ok)
       select count(*) filter (where lower(a.username) = $1 and a.ip = $2 and a.at > good.at and a.at > $3)::int as here,
              count(*) filter (where lower(a.username) = $1 and a.at > $3)::int as name,
              count(*) filter (where lower(a.username) = $1)::int as day,
              count(*) filter (where a.ip = $2 and a.at > $3)::int as network
       from login_attempts a, good where not a.ok and a.at > $4`, [username, net, new Date(now - FAIL_WINDOW), new Date(now - DAY)]);
    if (f.here >= MAX_FAILS || f.name >= MAX_FAILS_NAME || f.day >= MAX_FAILS_DAY || f.network >= MAX_FAILS_ADDRESS) fail("too_many", TOO_MANY);
  }
  const record = (username: string, net: string, ok: boolean, now: number, kind: "password" | "code" = "password", device: string | null = null) =>
    db.query("insert into login_attempts (username, ip, ok, at, kind, device) values ($1, $2, $3, $4, $5, $6)", [username.toLowerCase(), net, ok, new Date(now), kind, device]);

  /** This browser, when the person signed in on it before. */
  async function knownDevice(req: FastifyRequest, uid: string | undefined): Promise<string | null> {
    const token = req.cookies[names.device];
    if (!token || !uid) return null;
    const hash = hashToken(token);
    const { rows } = await db.query("select 1 from known_devices where token_hash = $1 and user_id = $2 and seen_at > $3", [hash, uid, new Date(config.now() - DEVICE_MS)]);
    return rows.length ? hash : null;
  }

  /** A signed-in person types their password again (and their code, when they have one). Wrong ones count like wrong sign-ins. */
  async function prove(req: FastifyRequest, me: Actor, b: Record<string, unknown>, field = "password") {
    const net = networkOf(req.ip), typed = text(b[field], field, 200);
    await inTurn(me.username.toLowerCase(), async () => {
      const now = config.now();
      await guard(me.username.toLowerCase(), net, now, null);
      const { rows: [u] } = await db.query("select password_hash from users where id = $1", [me.uid]);
      if (!u || !(await checks(() => verifyPassword(typed, u.password_hash)))) {
        await record(me.username, net, false, now);
        await audit(db, me, "auth.wrongPassword", me.username, { ip: req.ip });
        fail("invalid", "wrong_password");
      }
    });
    if (me.twoFactor) await secondFactor(me.uid, need(b.code, "code", 40), req.ip);
  }

  /** Checks a code from the app, or one of the recovery codes, and counts a wrong one. One check at a time per person:
   *  the person's row is locked, so codes sent together cannot all be tried before the first wrong one is counted. */
  async function secondFactor(uid: string, typed: string, ip: string, pending = false): Promise<"app" | "recovery"> {
    const now = config.now(), code = cleanCode(typed);
    const how = await db.tx(async (c) => {
      const { rows: [u] } = await c.query("select * from users where id = $1 for update", [uid]);
      if (!u) return "wrong" as const;
      const { rows: [f] } = await c.query<{ n: number }>("select count(*)::int as n from login_attempts where lower(username) = lower($1) and kind = 'code' and not ok and at > $2", [u.username, new Date(now - DAY)]);
      if (f.n >= MAX_CODE_FAILS) return "locked" as const;
      const stored: string | null = pending ? u.totp_pending : u.totp_key;
      let ok: "app" | "recovery" | null = null;
      if (stored && /^\d{6}$/.test(code)) {
        const step = checkCode(openKey(config.secret, stored, u.id), code, now, pending || u.totp_step == null ? null : Number(u.totp_step));
        if (step != null) { await c.query("update users set totp_step = $2 where id = $1", [u.id, step]); ok = "app"; }
      } else if (!pending && u.totp_key && code.length >= 8) {
        const used = await c.query("update recovery_codes set used_at = $3 where user_id = $1 and code_hash = $2 and used_at is null", [u.id, hashRecovery(code), new Date(now)]);
        if (used.rowCount) ok = "recovery";
      }
      if (!ok) await c.query("insert into login_attempts (username, ip, ok, at, kind) values ($1, $2, false, $3, 'code')", [u.username.toLowerCase(), networkOf(ip), new Date(now)]);
      return ok ?? ("wrong" as const);
    });
    if (how === "locked") return fail("too_many", "code_locked");
    if (how === "wrong") {
      const { rows: [u] } = await db.query("select username from users where id = $1", [uid]);
      await audit(db, null, "auth.codeFailed", u?.username ?? uid, { ip });
      return fail("invalid", "wrong_code");
    }
    return how;
  }

  /** A new session token in the browser, the session proved now. */
  async function issue(reply: FastifyReply, uid: string) {
    const now = config.now(), token = randomBytes(32).toString("base64url");
    await db.query("insert into sessions (token_hash, user_id, created_at, seen_at, expires_at, confirmed_at) values ($1, $2, $3, $3, $4, $3)", [hashToken(token), uid, new Date(now), new Date(now + config.sessionIdle)]);
    reply.setCookie(names.session, token, cookie);
    return now;
  }

  /** A new session for someone who proved who they are; this browser is remembered as theirs. */
  async function openSession(req: FastifyRequest, reply: FastifyReply, user: Row, lang: unknown, how: Record<string, unknown> = {}) {
    // the language of the screen they signed in on: their letters are written in it
    if (isLang(lang) && lang !== user.lang) { await db.query("update users set lang = $2 where id = $1", [user.id, lang]); user.lang = lang; }
    const now = await issue(reply, user.id), who = actorOf(user, config.twoFactor, now);
    await db.query("update users set last_seen_at = $2 where id = $1", [user.id, new Date(now)]);
    const device = await knownDevice(req, user.id);
    if (device) await db.query("update known_devices set seen_at = $2 where token_hash = $1", [device, new Date(now)]);
    else {
      const token = randomBytes(32).toString("base64url");
      await db.query("insert into known_devices (token_hash, user_id, created_at, seen_at) values ($1, $2, $3, $3)", [hashToken(token), user.id, new Date(now)]);
      await db.query("delete from known_devices where user_id = $1 and token_hash not in (select token_hash from known_devices where user_id = $1 order by seen_at desc limit $2)", [user.id, DEVICES_KEPT]);
      reply.setCookie(names.device, token, { ...authCookie, maxAge: DEVICE_MS / 1000 });
    }
    await audit(db, who, "auth.login", who.username, { ip: req.ip, ...how });
    return { user: toPerson(who) };
  }

  app.decorateRequest("actor", null);
  app.addHook("onRequest", async (req) => {
    // read as the router reads it: "/%61pi/receipts" reaches the same handler as "/api/receipts", so it is guarded the same way
    const path = safeDecode(req.url.split("?")[0]);
    if (!path.startsWith("/api/") && !req.routeOptions.url?.startsWith("/api/")) return;
    // a page on another site cannot add this header, so it cannot act for a signed-in person
    if (req.method !== "GET" && req.method !== "HEAD" && req.headers["x-requested-with"] !== "madar") fail("forbidden", "Missing request header");
    const token = tokenOf(req);
    // A screen left open asks again by itself; that is not someone at the computer. It says how long nobody has touched it,
    // and only a person's activity keeps the session alive. The live stream reconnects by itself every hour: never activity.
    const idle = Number(req.headers["x-idle"]);
    const touch = path !== "/api/events" && !(Number.isFinite(idle) && idle > IDLE_SCREEN);
    if (token) req.actor = await readSession(token, touch);
    if (OPEN.has(path)) return;
    if (!req.actor) fail("unauthorized");
    // a password given by an administrator opens nothing but the page that replaces it
    if (req.actor?.mustChangePassword && !path.startsWith("/api/auth/")) fail("forbidden", "password_change_required");
    // an administrator (or everyone, as the server is set) opens nothing until a code from an authenticator app is set up
    if (req.actor?.mustSetUpTwoFactor && !path.startsWith("/api/auth/")) fail("forbidden", "two_factor_required");
  });

  app.get("/api/auth/me", async (req) => ({ user: req.actor ? toPerson(req.actor) : null }));

  app.post("/api/auth/login", async (req, reply) => {
    const b = body(req.body), username = need(b.username, "username", 64).toLowerCase(), password = text(b.password, "password", 200);
    const net = networkOf(req.ip);
    // a few attempts at a time from one network: a flood from one place is turned away before it queues behind anyone
    if ((fromNetwork.get(net) ?? 0) >= CHECKS_PER_ADDRESS) fail("too_many", TOO_MANY);
    fromNetwork.set(net, (fromNetwork.get(net) ?? 0) + 1);
    let ok = false, user: Row | undefined, device: string | null = null, spent = 0;
    try {
      // one attempt at a time for a name: a burst of guesses is counted one by one and cannot pass the limit
      await inTurn(username, async () => {
        const now = config.now();
        ({ rows: [user] } = await db.query("select * from users where lower(username) = $1", [username]));
        device = await knownDevice(req, user?.id);
        await guard(username, net, now, device);
        // made once, at today's cost; its making also tells how long a full check takes, before any check has been made
        decoy ??= (async () => { const t0 = performance.now(), h = await hashPassword(randomBytes(12).toString("hex")); fullCheckMs ||= performance.now() - t0; return h; })();
        const stand = await decoy, stored = user?.password_hash ?? stand;
        ok = (await checks(async () => {
          const t0 = performance.now(), right = await verifyPassword(password, stored);
          spent = performance.now() - t0;
          if (!weakerHash(stored)) fullCheckMs = fullCheckMs ? fullCheckMs * 0.8 + spent * 0.2 : spent;
          return right;
        })) && !!user?.active;
        // a right password that still needs its code is not a good sign-in yet: it does not wipe the count of wrong ones
        if (!ok || !user?.totp_key) await record(username, net, ok, now, "password", device);
      });
    } finally {
      const n = (fromNetwork.get(net) ?? 1) - 1;
      if (n > 0) fromNetwork.set(net, n); else fromNetwork.delete(net);
    }
    // only for an account that exists: names made up by a guesser do not fill the permanent trail
    if (!ok || !user) {
      if (user) await audit(db, null, "auth.failed", username, { ip: req.ip });
      if (fullCheckMs > spent) await new Promise((r) => setTimeout(r, fullCheckMs - spent));
      return fail("unauthorized", "Wrong username or password");
    }
    const now = config.now();
    // a password an administrator gave works three days; after that a new one must be asked for
    if (user.must_change_password && user.password_until && new Date(user.password_until).getTime() < now) {
      await audit(db, null, "auth.expiredPassword", username, { ip: req.ip });
      return fail("unauthorized", "password_expired");
    }
    // a hash made with an older, cheaper setting is made again now that the password is at hand
    if (weakerHash(user.password_hash)) await db.query("update users set password_hash = $2 where id = $1", [user.id, await hashPassword(password)]);
    if (!user.totp_key) return openSession(req, reply, user, b.lang);
    // The password was right; nothing opens before the code. The page that asks for it holds only this short-lived ticket,
    // never a session; a new right password replaces any ticket still waiting.
    const ticket = randomBytes(32).toString("base64url");
    await db.query("delete from login_challenges where user_id = $1 or expires_at < $2", [user.id, new Date(now)]);
    await db.query("insert into login_challenges (token_hash, user_id, ip, lang, expires_at) values ($1, $2, $3, $4, $5)",
      [hashToken(ticket), user.id, req.ip, isLang(b.lang) ? b.lang : null, new Date(now + CHALLENGE_MS)]);
    reply.setCookie(names.code, ticket, { ...authCookie, maxAge: CHALLENGE_MS / 1000 });
    return { user: null, needCode: true };
  });

  /** The second step: the code of the authenticator app, or a recovery code. */
  app.post("/api/auth/login/code", async (req, reply) => {
    const b = body(req.body), typed = need(b.code, "code", 40), ticket = req.cookies[names.code];
    // a try is taken from the ticket before the code is looked at: codes sent together cannot share one try
    const { rows: [ch] } = ticket
      ? await db.query(`update login_challenges c set tries = c.tries + 1 from users u
          where c.token_hash = $1 and c.expires_at > $2 and c.tries < $3 and u.id = c.user_id and u.active and u.totp_key is not null returning c.*`,
        [hashToken(ticket), new Date(config.now()), CHALLENGE_TRIES])
      : { rows: [] as Row[] };
    if (!ch) { reply.clearCookie(names.code, { path: "/api/auth" }); return fail("unauthorized", "code_expired"); }
    let how: "app" | "recovery";
    try {
      how = await secondFactor(ch.user_id, typed, req.ip);
    } catch (e) {
      // the last try is spent: the password must be typed again
      if (ch.tries >= CHALLENGE_TRIES) { await db.query("delete from login_challenges where token_hash = $1", [ch.token_hash]); reply.clearCookie(names.code, { path: "/api/auth" }); }
      throw e;
    }
    await db.query("delete from login_challenges where user_id = $1", [ch.user_id]);
    reply.clearCookie(names.code, { path: "/api/auth" });
    const { rows: [user] } = await db.query("select * from users where id = $1", [ch.user_id]);
    await record(user.username, networkOf(req.ip), true, config.now(), "password", await knownDevice(req, user.id));
    if (how === "recovery") await audit(db, actorOf(user, config.twoFactor), "auth.recoveryUsed", user.username, { ip: req.ip });
    return openSession(req, reply, user, ch.lang, { code: how });
  });

  app.post("/api/auth/logout", async (req, reply) => {
    const token = tokenOf(req), ticket = req.cookies[names.code];
    if (token) await db.query("delete from sessions where token_hash = $1", [hashToken(token)]);
    // "not me" on the code page: the waiting password is forgotten too
    if (ticket) await db.query("delete from login_challenges where token_hash = $1", [hashToken(ticket)]);
    if (req.actor) await audit(db, req.actor, "auth.logout", req.actor.username);
    reply.clearCookie(names.session, { path: "/" });
    reply.clearCookie(names.code, { path: "/api/auth" });
    return { ok: true };
  });

  /** The password (and code) once more, before a step that hands out or takes back access. */
  app.post("/api/auth/confirm", async (req) => {
    const me = actor(req), b = body(req.body);
    await prove(req, me, b);
    await db.query("update sessions set confirmed_at = $2 where token_hash = $1", [hashToken(tokenOf(req) ?? ""), new Date(config.now())]);
    return { ok: true };
  });

  /** What a person sets for themselves: the language of their letters, and whether their alerts are also sent by e-mail. */
  app.post("/api/auth/prefs", async (req) => {
    const me = actor(req), b = body(req.body);
    const lang = b.lang == null ? me.lang : oneOf(b.lang, "lang", LANGS);
    const emailAlerts = b.emailAlerts == null ? me.emailAlerts : bool(b.emailAlerts, "emailAlerts");
    const { rows: [user] } = await db.query("update users set lang = $2, email_alerts = $3 where id = $1 returning *", [me.uid, lang, emailAlerts]);
    if (emailAlerts !== me.emailAlerts) await audit(db, me, "account.mailAlerts", me.username, { on: emailAlerts });
    return { user: toPerson(actorOf(user, config.twoFactor, me.confirmedAt)) };
  });

  /** A person replaces their own password (with their code, when they have one). Every session of theirs ends, this one too:
   *  this browser gets a new one, so a copy of the old cookie anywhere else stops working. */
  app.post("/api/auth/password", async (req, reply) => {
    const me = actor(req), b = body(req.body);
    const next = text(b.next, "next", 200), problem = passwordCode(next, [me.username, me.name]);
    if (problem) fail("invalid", problem);
    // someone at a computer left signed in cannot try passwords here without limit
    await prove(req, me, b, "current");
    if (next === b.current) fail("invalid", "same_password");
    const { rows: [user] } = await db.query("update users set password_hash = $2, must_change_password = false, password_until = null where id = $1 returning *", [me.uid, await hashPassword(next)]);
    await db.query("delete from sessions where user_id = $1", [me.uid]);
    const now = await issue(reply, me.uid);
    await audit(db, me, "auth.password", me.username);
    return { user: toPerson(actorOf(user, config.twoFactor, now)) };
  });

  /** Setting up the authenticator app: a new key, shown once. It replaces nothing until a code from it is confirmed. */
  app.post("/api/auth/two-factor/start", async (req) => {
    const me = actor(req), b = body(req.body);
    // the password an administrator gave is replaced first: whoever else knows it must not be the one to set up the code
    if (me.mustChangePassword) fail("forbidden", "password_change_required");
    // a person who already has one proves it with a code before a new phone replaces the old one
    await prove(req, me, b);
    const key = newKey();
    await db.query("update users set totp_pending = $2 where id = $1", [me.uid, sealKey(config.secret, key, me.uid)]);
    return { key: toBase32(key).replace(/(.{4})(?=.)/g, "$1 "), uri: keyUri(key, me.username) };
  });

  /** The first code from the app: it is set up. Ten recovery codes are shown, this once; every other session ends. */
  app.post("/api/auth/two-factor/confirm", async (req, reply) => {
    const me = actor(req), b = body(req.body);
    const { rows: [u] } = await db.query("select totp_pending from users where id = $1", [me.uid]);
    if (!u?.totp_pending) fail("conflict", "no_pending_key");
    await secondFactor(me.uid, need(b.code, "code", 40), req.ip, true);
    const codes = newRecoveryCodes();
    const user = await db.tx(async (c) => {
      const { rows: [user] } = await c.query("update users set totp_key = totp_pending, totp_pending = null, totp_on_at = $2 where id = $1 returning *", [me.uid, new Date(config.now())]);
      await c.query("delete from recovery_codes where user_id = $1", [me.uid]);
      for (const code of codes) await c.query("insert into recovery_codes (user_id, code_hash) values ($1, $2)", [me.uid, hashRecovery(code)]);
      await c.query("delete from sessions where user_id = $1", [me.uid]);
      await c.query("delete from login_challenges where user_id = $1", [me.uid]);
      return user;
    });
    const now = await issue(reply, me.uid);
    await audit(db, me, me.twoFactor ? "auth.twoFactorReplaced" : "auth.twoFactorOn", me.username, { ip: req.ip });
    return { user: toPerson(actorOf(user, config.twoFactor, now)), recovery: codes };
  });

  /** Ten new recovery codes; the old ones stop working. */
  app.post("/api/auth/two-factor/recovery", async (req) => {
    const me = actor(req), b = body(req.body);
    if (!me.twoFactor) fail("conflict", "two_factor_off");
    await prove(req, me, b);
    const codes = newRecoveryCodes();
    await db.tx(async (c) => {
      await c.query("delete from recovery_codes where user_id = $1", [me.uid]);
      for (const code of codes) await c.query("insert into recovery_codes (user_id, code_hash) values ($1, $2)", [me.uid, hashRecovery(code)]);
    });
    await audit(db, me, "auth.recoveryRenewed", me.username, { ip: req.ip });
    return { recovery: codes };
  });

  /** Back to the password alone: only for someone the server does not oblige to use a code. */
  app.post("/api/auth/two-factor/off", async (req) => {
    const me = actor(req), b = body(req.body);
    if (!me.twoFactor) fail("conflict", "two_factor_off");
    if (codeRequired(config.twoFactor, me.admin)) fail("forbidden", "two_factor_required");
    await prove(req, me, b);
    const { rows: [user] } = await db.query("update users set totp_key = null, totp_pending = null, totp_on_at = null, totp_step = null where id = $1 returning *", [me.uid]);
    await db.query("delete from recovery_codes where user_id = $1", [me.uid]);
    await audit(db, me, "auth.twoFactorOff", me.username, { ip: req.ip });
    return { user: toPerson(actorOf(user, config.twoFactor, me.confirmedAt)) };
  });

  return {
    /** Sessions that ran out are of no use to anyone, nor are sign-in attempts once their window is over (the audit log keeps them). */
    async purge() {
      const now = config.now();
      await db.query("delete from sessions where expires_at < $1 or created_at < $2", [new Date(now), new Date(now - config.sessionMax)]);
      await db.query("delete from login_challenges where expires_at < $1", [new Date(now)]);
      await db.query("delete from known_devices where seen_at < $1", [new Date(now - DEVICE_MS)]);
      await db.query("delete from login_attempts where at < $1", [new Date(now - DAY)]);
    },
    /** Whether a session still opens the product, without counting as activity: an open live stream asks it now and then. */
    async stillOpen(token: string | undefined): Promise<boolean> {
      return !!token && !!(await readSession(token, false));
    },
    tokenOf,
  };
}

/** First start: with no account at all, nobody could sign in to create one. */
export async function ensureFirstAdmin(db: Db, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
  const { rows: [{ n }] } = await db.query<{ n: number }>("select count(*)::int as n from users");
  if (n > 0 || !env.ADMIN_USERNAME || !env.ADMIN_PASSWORD) return null;
  const username = env.ADMIN_USERNAME.toLowerCase();
  const problem = passwordProblem(env.ADMIN_PASSWORD, [username, env.ADMIN_NAME ?? ""]);
  if (problem) throw new Error(`ADMIN_PASSWORD: ${problem}`);
  // a password written in a settings file is good for a first sign-in within three days, not for ever
  await db.query("insert into users (username, name, role, admin, password_hash, must_change_password, password_until) values ($1, $2, 'mgr', true, $3, true, $4)",
    [username, env.ADMIN_NAME || "Administrator", await hashPassword(env.ADMIN_PASSWORD), new Date(Date.now() + TEMPORARY_MS)]);
  await audit(db, null, "account.bootstrap", username);
  return username;
}

/** At start: keys stored readable before SECRET_KEY was set are sealed with it. Without the key, sealed ones cannot be read, so the server does not start. */
export async function sealTwoFactorKeys(db: Db, secret: Buffer | null): Promise<number> {
  const { rows } = await db.query("select id, totp_key, totp_pending from users where totp_key is not null or totp_pending is not null");
  if (!secret) {
    if (rows.some((u) => String(u.totp_key ?? u.totp_pending).startsWith("v1:"))) throw new Error("SECRET_KEY is not set, and the authenticator keys in the database were sealed with one: set it again (it is in the server's .env)");
    return 0;
  }
  let n = 0;
  for (const u of rows) {
    const reseal = (v: string | null) => (v && v.startsWith("plain:") ? sealKey(secret, openKey(null, v, u.id), u.id) : v);
    const key = reseal(u.totp_key), pending = reseal(u.totp_pending);
    if (key !== u.totp_key || pending !== u.totp_pending) { await db.query("update users set totp_key = $2, totp_pending = $3 where id = $1", [u.id, key, pending]); n++; }
  }
  return n;
}
