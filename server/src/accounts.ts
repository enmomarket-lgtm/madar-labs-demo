/** Accounts, for administrators: who can sign in, and as what. Nobody is ever deleted, only switched off, so old records keep their names. */
import type { FastifyInstance } from "fastify";
import type { Account } from "../../src/api/lab-api";
import { reindexPerson } from "./archive";
import { actor, confirmed, ROLES, TEMPORARY_MS, type Actor, type Deps } from "./auth";
import { audit, type Row } from "./db";
import { fail } from "./errors";
import { announce } from "./events";
import { EMAIL, type Mailer } from "./mail";
import { hashPassword, passwordCode } from "./passwords";
import { body, bool, need, oneOf, text } from "./validate";

const toAccount = (u: Row): Account => ({
  uid: u.id, username: u.username, name: u.name, role: u.role, admin: u.admin, active: u.active, mustChangePassword: u.must_change_password,
  createdAt: new Date(u.created_at).getTime(), lastSeenAt: u.last_seen_at ? new Date(u.last_seen_at).getTime() : null,
  email: u.email ?? null, emailAlerts: u.email_alerts, twoFactor: !!u.totp_key,
});
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function registerAccounts(app: FastifyInstance, { db, config }: Deps, mailer: Mailer | null) {
  const admin = (req: { actor: Actor | null }) => { const a = actor(req); return a.admin ? a : fail("forbidden", "Only an administrator manages accounts"); };
  const password = (x: unknown, personal: string[] = []) => { const p = text(x, "password", 200), problem = passwordCode(p, personal); return problem ? fail("invalid", problem) : p; };
  /** Until when a password chosen by an administrator works. */
  const temporary = () => new Date(config.now() + TEMPORARY_MS);
  /** An address, or none. */
  const email = (x: unknown): string | null => { const v = text(x, "email", 254).trim().toLowerCase(); return !v ? null : EMAIL.test(v) ? v : fail("invalid", "email_format"); };

  app.get("/api/accounts", async (req) => {
    admin(req);
    return (await db.query("select * from users order by active desc, lower(name)")).rows.map(toAccount);
  });

  app.post("/api/accounts", async (req) => {
    const me = admin(req), b = body(req.body);
    const username = need(b.username, "username", 32).toLowerCase();
    if (!USERNAME.test(username)) fail("invalid", "username_format");
    const name = need(b.name, "name", 60), role = oneOf(b.role, "role", ROLES), isAdmin = b.admin == null ? false : bool(b.admin, "admin"), address = email(b.email);
    // a new administrator is a new key to everything: the one handing it out proves who they are first
    if (isAdmin) confirmed(me, config.now());
    // the administrator chose this password, so the person replaces it at the first sign-in, within three days
    const { rows: [user] } = await db.query(
      "insert into users (username, name, role, admin, password_hash, must_change_password, password_until, email) values ($1, $2, $3, $4, $5, true, $6, $7) returning *",
      [username, name, role, isAdmin, await hashPassword(password(b.password, [username, name])), temporary(), address]);
    await audit(db, me, "account.create", username, { name, role, admin: isAdmin, email: address });
    // a new chemist can be given samples at once, on every open screen
    await announce(db, "catalog");
    return toAccount(user);
  });

  app.patch<{ Params: { uid: string } }>("/api/accounts/:uid", async (req) => {
    const me = admin(req), b = body(req.body);
    return db.tx(async (c) => {
      // one change at a time, so two administrators cannot remove each other in the same second
      await c.query("select pg_advisory_xact_lock(7203115)");
      const { rows: [old] } = await c.query("select * from users where id::text = $1", [req.params.uid]);
      if (!old) return fail("not_found");
      const next = {
        name: b.name == null ? old.name : need(b.name, "name", 60),
        role: b.role == null ? old.role : oneOf(b.role, "role", ROLES),
        admin: b.admin == null ? old.admin : bool(b.admin, "admin"),
        active: b.active == null ? old.active : bool(b.active, "active"),
        // an empty address takes it away; a missing one leaves it as it is
        email: b.email === undefined ? (old.email as string | null) : email(b.email),
        emailAlerts: b.emailAlerts == null ? (old.email_alerts as boolean) : bool(b.emailAlerts, "emailAlerts"),
      };
      // a chemist who holds samples keeps them until the manager or the deputy hands them over: nobody else could enter
      // their results, and a decision not yet passed on can still be taken back to them
      if (old.role === "chem" && old.active && (!next.active || next.role !== "chem")) {
        const { rows: [{ n }] } = await c.query<{ n: number }>("select count(*)::int as n from receipts where chemist_id = $1 and (state in ('testing', 'trials', 'decision') or (state in ('accepted', 'concession', 'rejected') and not coalesce((doc->'release'->>'sent')::boolean, false)))", [old.id]);
        if (n) fail("conflict", "holds_samples");
      }
      const loses = old.admin && old.active && !(next.admin && next.active);
      if (loses && old.id === me.uid) fail("invalid", "own_account");
      // an administrator does not change their own role: what they may see is decided by someone else
      if (old.id === me.uid && next.role !== old.role) fail("invalid", "own_account");
      // giving administrator rights, or opening an account that was switched off, hands out access: proved a moment ago
      if ((next.admin && !old.admin) || (next.active && !old.active)) confirmed(me, config.now());
      if (loses) {
        const { rows: [{ n }] } = await c.query<{ n: number }>("select count(*)::int as n from users where admin and active and id <> $1", [old.id]);
        if (!n) fail("conflict", "last_admin");
      }
      const { rows: [user] } = await c.query("update users set name = $2, role = $3, admin = $4, active = $5, email = $6, email_alerts = $7 where id = $1 returning *",
        [old.id, next.name, next.role, next.admin, next.active, next.email, next.emailAlerts]);
      // switched off, or what they may see changed: their open sessions end and they sign in again
      if (!next.active || next.role !== old.role || next.admin !== old.admin) await c.query("delete from sessions where user_id = $1", [old.id]);
      if (next.name !== old.name && (await reindexPerson(c, old.id))) await announce(c, "receipts");
      await announce(c, "catalog");
      await audit(c, me, "account.update", old.username, next);
      return toAccount(user);
    });
  });

  /** Whether this server sends e-mail at all, and from which address. */
  app.get("/api/accounts/mail", async (req) => { admin(req); return { on: !!mailer, from: config.mail?.from ?? null }; });

  /** One letter to the address of an account, at once: the administrator sees whether the mail server takes it. */
  app.post<{ Params: { uid: string } }>("/api/accounts/:uid/mail-test", async (req) => {
    const me = admin(req);
    const { rows: [user] } = await db.query("select username, email, lang from users where id::text = $1", [req.params.uid]);
    if (!user) return fail("not_found");
    if (!mailer) return fail("invalid", "mail_off");
    if (!user.email) return fail("invalid", "mail_no_address");
    try { await mailer.sendTest(user.email, user.lang); }
    catch (e) {
      // what the mail server said is what the administrator needs to put it right
      return { ok: false, to: user.email as string, why: (e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ").slice(0, 300) };
    }
    await audit(db, me, "account.mailTest", user.username);
    return { ok: true, to: user.email as string, why: "" };
  });

  /** A forgotten password: the administrator gives a new one, and the person replaces it at the next sign-in. Their code from
   *  the authenticator app is still asked: an administrator alone cannot sign in as someone else. */
  app.post<{ Params: { uid: string } }>("/api/accounts/:uid/password", async (req) => {
    const me = admin(req), b = body(req.body);
    // their own password is changed with the current one, from their menu
    if (req.params.uid === me.uid) fail("invalid", "own_account");
    confirmed(me, config.now());
    const { rows: [old] } = await db.query("select username, name from users where id::text = $1", [req.params.uid]);
    if (!old) return fail("not_found");
    const { rows: [user] } = await db.query("update users set password_hash = $2, must_change_password = true, password_until = $3 where id::text = $1 returning *",
      [req.params.uid, await hashPassword(password(b.password, [old.username, old.name])), temporary()]);
    await db.query("delete from sessions where user_id = $1", [user.id]);
    await db.query("delete from login_attempts where lower(username) = lower($1)", [user.username]);
    await audit(db, me, "account.password", user.username);
    return toAccount(user);
  });

  /** A lost phone: the person signs in with their password alone, and sets up the app again (when the server obliges them to). */
  app.post<{ Params: { uid: string } }>("/api/accounts/:uid/two-factor/reset", async (req) => {
    const me = admin(req);
    if (req.params.uid === me.uid) fail("invalid", "own_account");
    confirmed(me, config.now());
    const { rows: [user] } = await db.query("update users set totp_key = null, totp_pending = null, totp_on_at = null, totp_step = null where id::text = $1 and totp_key is not null returning *", [req.params.uid]);
    if (!user) return fail("not_found");
    await db.query("delete from recovery_codes where user_id = $1", [user.id]);
    await db.query("delete from sessions where user_id = $1", [user.id]);
    await db.query("delete from login_attempts where lower(username) = lower($1) and kind = 'code'", [user.username]);
    await audit(db, me, "account.twoFactorReset", user.username);
    return toAccount(user);
  });
}
