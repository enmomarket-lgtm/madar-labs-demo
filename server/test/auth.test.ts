import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PRIVATE_NETWORKS } from "../src/config";
import { PASSWORD, start } from "./harness";

let lab: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { lab = await start(); });
beforeEach(() => lab.reset());
afterAll(() => lab.stop());

describe("signing in", () => {
  it("answers nothing about the lab to someone who has not signed in", async () => {
    expect((await lab.anon("GET", "/api/auth/me")).body).toEqual({ user: null });
    for (const url of ["/api/receipts", "/api/materials", "/api/notices", "/api/accounts", "/api/projects"]) expect((await lab.anon("GET", url)).status).toBe(401);
    expect((await lab.anon("POST", "/api/receipts", {})).status).toBe(401);
  });

  it("refuses a wrong password and an unknown name with the same answer", async () => {
    const wrong = await lab.anon("POST", "/api/auth/login", { username: "adiop", password: "not-this-one" });
    const nobody = await lab.anon("POST", "/api/auth/login", { username: "nobody", password: "not-this-one" });
    expect(wrong.status).toBe(401);
    expect(nobody).toEqual(wrong);
  });

  it("signs a person in with a cookie scripts cannot read, and says who they are", async () => {
    const res = await lab.app.inject({ method: "POST", url: "/api/auth/login", payload: { username: "ADiop", password: PASSWORD }, headers: { "x-requested-with": "madar" } });
    expect(res.statusCode).toBe(200);
    // the session for every page; and, only for the sign-in pages, a mark of this browser (see "two-step sign-in")
    const set = ([] as string[]).concat(res.headers["set-cookie"] as string[]);
    expect(set[0]).toMatch(/^madar_session=.+; Path=\/; HttpOnly; SameSite=Lax$/);
    expect(set[1]).toMatch(/^madar_device=.+; Max-Age=15552000; Path=\/api\/auth; HttpOnly; SameSite=Strict$/);
    expect(res.json().user).toMatchObject({ id: "chem", role: "chemist", name: "A. Diop", initials: "AD", username: "adiop", admin: false });
    const me = await (await lab.as("adiop")).get("/api/auth/me");
    expect(me.body.user.name).toBe("A. Diop");
  });

  it("never stores the password itself", async () => {
    const { rows } = await lab.db.query("select password_hash from users");
    for (const u of rows) { expect(u.password_hash).toMatch(/^scrypt\$/); expect(u.password_hash).not.toContain(PASSWORD); }
    const { rows: sessions } = await lab.db.query("select token_hash from sessions");
    for (const s of sessions) expect(s.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses a change that does not come from our own pages", async () => {
    await lab.as("adiop");
    // another site can make the browser send the cookie, but it cannot add our header
    const foreign = lab.raw(lab.cookieOf("adiop"), {});
    expect((await foreign("POST", "/api/receipts/R-0413/take", { code: "" })).status).toBe(403);
    expect((await (await lab.as("adiop")).receipt("R-0413")).taken).toBeNull();
    expect((await foreign("GET", "/api/receipts")).status).toBe(200);
  });

  it("stops guessing after eight wrong passwords, and lets the person in again after a reset", async () => {
    for (let i = 0; i < 8; i++) expect((await lab.anon("POST", "/api/auth/login", { username: "sfall", password: "guess-" + i })).status).toBe(401);
    expect((await lab.anon("POST", "/api/auth/login", { username: "sfall", password: PASSWORD })).status).toBe(429);
    lab.tick(16 * 60_000);
    expect((await lab.anon("POST", "/api/auth/login", { username: "sfall", password: PASSWORD })).status).toBe(200);
  });

  it("counts wrong passwords sent all at once one at a time: a burst never guesses more than the limit", async () => {
    const burst = await Promise.all(Array.from({ length: 30 }, (_, i) => lab.anon("POST", "/api/auth/login", { username: "sfall", password: "burst-" + i })));
    expect(burst.every((r) => r.status === 401 || r.status === 429)).toBe(true);
    expect(burst.filter((r) => r.status === 401).length).toBeLessThanOrEqual(8);
    const { rows: [{ n }] } = await lab.db.query("select count(*)::int as n from login_attempts where username = 'sfall'");
    expect(n).toBeLessThanOrEqual(8);
  });

  it("locks a name for the address that guessed it, not for the person at their own computer; and stops an address guessing many names", async () => {
    const from = (remoteAddress: string, username: string, password: string) =>
      lab.app.inject({ method: "POST", url: "/api/auth/login", payload: { username, password }, headers: { "x-requested-with": "madar" }, remoteAddress }).then((r) => r.statusCode);
    for (let i = 0; i < 8; i++) expect(await from("203.0.113.7", "sfall", "guess-" + i)).toBe(401);
    expect(await from("203.0.113.7", "sfall", PASSWORD)).toBe(429);
    expect(await from("198.51.100.20", "sfall", PASSWORD)).toBe(200);
    // one address trying name after name
    for (let i = 0; i < 30; i++) await from("203.0.113.99", "name" + i, "guess");
    expect(await from("203.0.113.99", "adiop", PASSWORD)).toBe(429);
  });

  it("guards an address however it is written", async () => {
    expect((await lab.anon("GET", "/%61pi/receipts")).status).toBe(401);
    await lab.as("adiop");
    // without our header, not even the sign-out goes through a spelling of /api the router reads the same way
    expect((await lab.raw(lab.cookieOf("adiop"), {})("POST", "/%61pi/auth/logout")).status).toBe(403);
    expect((await (await lab.as("adiop")).get("/api/receipts")).status).toBe(200);
  });

  it("keeps a session alive while someone works, not while a screen left open asks again by itself", async () => {
    await lab.as("adiop");
    const leftOpen = lab.raw(lab.cookieOf("adiop"), { "x-requested-with": "madar", "x-idle": "7200" });
    lab.tick(11 * 36e5);
    expect((await leftOpen("GET", "/api/receipts")).status).toBe(200);
    lab.tick(2 * 36e5);
    expect((await leftOpen("GET", "/api/receipts")).status).toBe(401);
    await lab.as("mndiaye");
    const qc = lab.raw(lab.cookieOf("mndiaye"), { "x-requested-with": "madar", "x-idle": "30" });
    lab.tick(11 * 36e5);
    expect((await qc("GET", "/api/receipts")).status).toBe(200);
    lab.tick(2 * 36e5);
    expect((await qc("GET", "/api/receipts")).status).toBe(200);
  });

  it("ends the session on sign-out, and after a long silence", async () => {
    const chem = await lab.as("adiop");
    expect((await chem.get("/api/receipts")).status).toBe(200);
    lab.tick(13 * 36e5);
    expect((await chem.get("/api/receipts")).status).toBe(401);

    const qc = await lab.as("mndiaye");
    await qc.post("/api/auth/logout");
    expect((await qc.get("/api/receipts")).status).toBe(401);
  });
});

describe("accounts", () => {
  const fresh = { username: "bsarr", name: "B. Sarr", role: "chem", password: "first-password" };

  it("lets only an administrator see or create accounts", async () => {
    const chem = await lab.as("adiop"), admin = await lab.as("fhaddad");
    expect((await chem.get("/api/accounts")).status).toBe(403);
    expect((await chem.post("/api/accounts", fresh)).status).toBe(403);
    const list = await admin.get("/api/accounts");
    expect(list.body).toHaveLength(8);
    expect(JSON.stringify(list.body)).not.toContain("scrypt");
  });

  it("creates an account whose first password must be replaced before anything else opens", async () => {
    const admin = await lab.as("fhaddad");
    const made = await admin.post("/api/accounts", fresh);
    expect(made.body).toMatchObject({ username: "bsarr", role: "chem", active: true, mustChangePassword: true });

    const sarr = await lab.as("bsarr", fresh.password);
    expect((await sarr.get("/api/auth/me")).body.user.mustChangePassword).toBe(true);
    expect((await sarr.get("/api/receipts")).status).toBe(403);
    expect((await sarr.post("/api/auth/password", { current: "wrong", next: "a-better-password" })).status).toBe(400);
    expect((await sarr.post("/api/auth/password", { current: fresh.password, next: "short" })).status).toBe(400);
    expect((await sarr.post("/api/auth/password", { current: fresh.password, next: "a-better-password" })).status).toBe(200);
    expect((await sarr.get("/api/receipts")).status).toBe(200);
    // the new chemist can be given samples
    expect((await sarr.get("/api/lookups")).body.chemists).toEqual(["A. Diop", "B. Sarr", "N. Kane", "S. Fall"]);
  });

  it("refuses a username or a name that is already used", async () => {
    const admin = await lab.as("fhaddad");
    expect((await admin.post("/api/accounts", { ...fresh, username: "ADIOP" })).body.error).toEqual({ code: "conflict", message: "username_taken" });
    expect((await admin.post("/api/accounts", { ...fresh, name: "a. diop" })).body.error).toEqual({ code: "conflict", message: "name_taken" });
    expect((await admin.post("/api/accounts", { ...fresh, username: "x" })).status).toBe(400);
    expect((await admin.post("/api/accounts", { ...fresh, role: "boss" })).status).toBe(400);
  });

  it("switches an account off: the person is signed out at once and cannot come back", async () => {
    const admin = await lab.as("fhaddad"), fall = await lab.as("sfall");
    const uid = (await fall.get("/api/auth/me")).body.user.uid;
    expect((await admin.patch(`/api/accounts/${uid}`, { active: false })).body.active).toBe(false);
    expect((await fall.get("/api/receipts")).status).toBe(401);
    expect((await lab.anon("POST", "/api/auth/login", { username: "sfall", password: PASSWORD })).status).toBe(401);
    expect((await admin.get("/api/lookups")).body.chemists).toEqual(["A. Diop", "N. Kane"]);
  });

  it("always keeps one administrator", async () => {
    const admin = await lab.as("fhaddad");
    const me = (await admin.get("/api/auth/me")).body.user.uid;
    expect((await admin.patch(`/api/accounts/${me}`, { admin: false })).status).toBe(400);
    const second = (await admin.post("/api/accounts", { ...fresh, role: "mgr", admin: true })).body;
    expect((await admin.patch(`/api/accounts/${second.uid}`, { admin: false })).body.admin).toBe(false);
  });

  it("resets a forgotten password: old sessions end and the new password must be replaced", async () => {
    const admin = await lab.as("fhaddad"), kane = await lab.as("nkane");
    const uid = (await kane.get("/api/auth/me")).body.user.uid;
    expect((await admin.post(`/api/accounts/${uid}/password`, { password: "given-by-admin" })).body.mustChangePassword).toBe(true);
    expect((await kane.get("/api/receipts")).status).toBe(401);
    expect((await lab.anon("POST", "/api/auth/login", { username: "nkane", password: "given-by-admin" })).body.user.mustChangePassword).toBe(true);
  });

  it("writes every account change in the trail, which cannot be altered", async () => {
    const admin = await lab.as("fhaddad");
    await admin.post("/api/accounts", fresh);
    const { rows } = await lab.db.query("select actor, action, target from audit_log where action = 'account.create'");
    expect(rows).toEqual([{ actor: "F. Haddad", action: "account.create", target: "bsarr" }]);
    await expect(lab.db.query("update audit_log set actor = 'someone else'")).rejects.toThrow(/append-only/);
    await expect(lab.db.query("delete from audit_log")).rejects.toThrow(/append-only/);
    // nor emptied at once, even along with other tables
    await expect(lab.db.query("truncate audit_log")).rejects.toThrow(/append-only/);
    await expect(lab.db.query("truncate sessions, audit_log")).rejects.toThrow(/append-only/);
    expect((await lab.db.query("select count(*)::int as n from audit_log")).rows[0].n).toBeGreaterThan(0);
  });
});

describe("behind a proxy", () => {
  it("reads the visitor's address from a proxy on the private network, and never from the visitor", async () => {
    const behind = await start({ trustProxy: PRIVATE_NETWORKS });
    try {
      const login = (remoteAddress: string, forwarded: string) => behind.app.inject({
        method: "POST", url: "/api/auth/login", payload: { username: "nobody", password: "not-this-one" }, remoteAddress,
        headers: { "x-requested-with": "madar", "x-forwarded-for": forwarded },
      });
      // through the tunnel: the address the proxies added last is the visitor's; what the visitor wrote before it is not believed
      await login("172.18.0.1", "6.6.6.6, 203.0.113.9");
      // straight from the internet: whatever it says, its own address is the one kept
      await login("203.0.113.50", "6.6.6.6");
      const { rows } = await behind.db.query("select ip from login_attempts where username = 'nobody' order by id");
      expect(rows.map((r) => r.ip)).toEqual(["203.0.113.9", "203.0.113.50"]);
    } finally { await behind.stop(); }
  });
});
