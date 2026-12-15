import { createHash, randomBytes, scryptSync } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { networkOf } from "../src/auth";
import { passwordCode } from "../src/passwords";
import { codeAt, fromBase32, STEP_MS } from "../src/totp";
import { PASSWORD, START, start } from "./harness";

/** A browser of its own: it keeps the cookies the server sets, as a real one does, and can come from a given address. */
function browser(lab: Awaited<ReturnType<typeof start>>, remoteAddress = "203.0.113.10") {
  const jar = new Map<string, string>();
  const send = async (method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await lab.app.inject({ method, url, payload: payload as never, remoteAddress, headers: { "x-requested-with": "madar", ...(cookie ? { cookie } : {}) } });
    for (const c of ([] as string[]).concat((res.headers["set-cookie"] as string | string[] | undefined) ?? [])) {
      const [pair, ...attrs] = c.split(";"), at = pair.indexOf("=");
      const name = pair.slice(0, at), value = pair.slice(at + 1);
      if (!value || attrs.some((a) => /expires=thu, 01 jan 1970/i.test(a))) jar.delete(name); else jar.set(name, value);
    }
    return { status: res.statusCode, body: res.body ? res.json() : undefined };
  };
  return { send, jar, login: (username: string, password = PASSWORD) => send("POST", "/api/auth/login", { username, password }) };
}
const code = (key: string, now: number, shift = 0) => codeAt(fromBase32(key), Math.floor(now / STEP_MS) + shift);

describe("two-step sign-in, required for administrators", () => {
  let lab: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => { lab = await start({ twoFactor: "admins", secret: createHash("sha256").update("test secret").digest() }); });
  beforeEach(() => lab.reset());
  afterAll(() => lab.stop());
  const now = () => START;

  /** F. Haddad sets up the app: the key, the first code, the ten recovery codes. */
  async function setUp(b = browser(lab)) {
    expect((await b.login("fhaddad")).status).toBe(200);
    const start = await b.send("POST", "/api/auth/two-factor/start", { password: PASSWORD });
    expect(start.status).toBe(200);
    const confirm = await b.send("POST", "/api/auth/two-factor/confirm", { code: code(start.body.key, now()) });
    expect(confirm.status).toBe(200);
    return { b, key: start.body.key as string, recovery: confirm.body.recovery as string[] };
  }

  it("opens nothing for an administrator until the authenticator app is set up", async () => {
    const b = browser(lab);
    const me = await b.login("fhaddad");
    expect(me.body.user).toMatchObject({ admin: true, twoFactor: false, mustSetUpTwoFactor: true });
    expect(await b.send("GET", "/api/receipts")).toMatchObject({ status: 403, body: { error: { message: "two_factor_required" } } });
    expect((await b.send("GET", "/api/accounts")).status).toBe(403);
    // the password again before a key is shown: a session left open is not enough
    expect((await b.send("POST", "/api/auth/two-factor/start", { password: "not-the-password" })).status).toBe(400);
    const started = await b.send("POST", "/api/auth/two-factor/start", { password: PASSWORD });
    expect(started.body.uri).toMatch(/^otpauth:\/\/totp\/Madar%20Labs:fhaddad\?secret=[A-Z2-7]{32}&issuer=Madar%20Labs/);
    expect(started.body.key).toMatch(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/);
    // a wrong first code changes nothing
    expect((await b.send("POST", "/api/auth/two-factor/confirm", { code: "000000" === code(started.body.key, now()) ? "111111" : "000000" })).status).toBe(400);
    const done = await b.send("POST", "/api/auth/two-factor/confirm", { code: code(started.body.key, now()) });
    expect(done.body.user).toMatchObject({ twoFactor: true, mustSetUpTwoFactor: false });
    expect(done.body.recovery).toHaveLength(10);
    expect(new Set(done.body.recovery).size).toBe(10);
    expect((await b.send("GET", "/api/receipts")).status).toBe(200);
    // others outside the rule are not asked
    expect((await lab.as("adiop").then((a) => a.get("/api/receipts"))).status).toBe(200);
  });

  it("keeps the key sealed in the database, and the recovery codes only as hashes", async () => {
    const { recovery } = await setUp();
    const { rows: [u] } = await lab.db.query("select totp_key from users where username = 'fhaddad'");
    expect(u.totp_key).toMatch(/^v1:/);
    const { rows } = await lab.db.query("select code_hash from recovery_codes");
    expect(rows).toHaveLength(10);
    expect(rows.map((r) => r.code_hash)).not.toContain(recovery[0]);
  });

  it("asks for the code after the password, and gives no session before it", async () => {
    const { key } = await setUp();
    const b = browser(lab, "203.0.113.20");
    const first = await b.login("fhaddad");
    expect(first).toMatchObject({ status: 200, body: { user: null, needCode: true } });
    expect([...b.jar.keys()]).toEqual(["madar_code"]);
    expect((await b.send("GET", "/api/auth/me")).body).toEqual({ user: null });
    expect((await b.send("GET", "/api/receipts")).status).toBe(401);
    // the password alone cannot replace itself either: there is no session to do it with
    expect((await b.send("POST", "/api/auth/password", { current: PASSWORD, next: "a-better-password" })).status).toBe(401);
    lab.tick(STEP_MS);
    const second = await b.send("POST", "/api/auth/login/code", { code: code(key, now() + STEP_MS) });
    expect(second.body.user).toMatchObject({ username: "fhaddad", twoFactor: true });
    expect((await b.send("GET", "/api/receipts")).status).toBe(200);
  });

  it("takes a code once, allows three wrong ones per password, and five a day", async () => {
    const { key } = await setUp();
    const b = browser(lab, "203.0.113.30");
    await b.login("fhaddad");
    // the code that set the app up was used: the same one does not open a second time
    expect(await b.send("POST", "/api/auth/login/code", { code: code(key, now()) })).toMatchObject({ status: 400, body: { error: { message: "wrong_code" } } });
    await b.send("POST", "/api/auth/login/code", { code: "123456" });
    await b.send("POST", "/api/auth/login/code", { code: "654321" });
    // three wrong: the password must be typed again
    expect(await b.send("POST", "/api/auth/login/code", { code: code(key, now(), 1) })).toMatchObject({ status: 401, body: { error: { message: "code_expired" } } });
    await b.login("fhaddad");
    await b.send("POST", "/api/auth/login/code", { code: "000001" });
    await b.send("POST", "/api/auth/login/code", { code: "000002" });
    // five wrong today: even the right code is refused until tomorrow (or an administrator resets it)
    expect(await b.send("POST", "/api/auth/login/code", { code: code(key, now(), 1) })).toMatchObject({ status: 429, body: { error: { message: "code_locked" } } });
    lab.tick(864e5 + 60_000);
    await b.login("fhaddad");
    expect((await b.send("POST", "/api/auth/login/code", { code: code(key, now() + 864e5 + 60_000) })).status).toBe(200);
  });

  it("checks codes sent together one at a time: a burst cannot pass the limit", async () => {
    await setUp();
    const b = browser(lab, "203.0.113.40");
    await b.login("fhaddad");
    await Promise.all(Array.from({ length: 30 }, (_, i) => b.send("POST", "/api/auth/login/code", { code: String(100000 + i) })));
    const { rows: [{ n }] } = await lab.db.query("select count(*)::int as n from login_attempts where kind = 'code' and not ok");
    expect(n).toBeLessThanOrEqual(3);
  });

  it("opens with a recovery code, once", async () => {
    const { recovery } = await setUp();
    const b = browser(lab, "203.0.113.50");
    await b.login("fhaddad");
    expect((await b.send("POST", "/api/auth/login/code", { code: recovery[0].toUpperCase() })).status).toBe(200);
    await b.send("POST", "/api/auth/logout", {});
    await b.login("fhaddad");
    expect((await b.send("POST", "/api/auth/login/code", { code: recovery[0] })).status).toBe(400);
    const { rows } = await lab.db.query("select action from audit_log where action = 'auth.recoveryUsed'");
    expect(rows).toHaveLength(1);
  });

  it("cannot be switched off by an administrator the rule covers; another administrator resets it for a lost phone", async () => {
    const { b, key } = await setUp();
    expect((await b.send("POST", "/api/auth/two-factor/off", { password: PASSWORD, code: code(key, now(), 1) })).body.error.message).toBe("two_factor_required");
    // a second administrator, set up too
    const fh = await b.send("GET", "/api/accounts");
    const dep = fh.body.find((x: { username: string }) => x.username === "omansour");
    expect((await b.send("PATCH", `/api/accounts/${dep.uid}`, { admin: true })).status).toBe(200);
    const second = browser(lab, "203.0.113.60");
    await second.login("omansour");
    const k2 = (await second.send("POST", "/api/auth/two-factor/start", { password: PASSWORD })).body.key;
    await second.send("POST", "/api/auth/two-factor/confirm", { code: code(k2, now()) });
    const fhUid = fh.body.find((x: { username: string }) => x.username === "fhaddad").uid;
    // nobody resets their own
    expect((await b.send("POST", `/api/accounts/${fhUid}/two-factor/reset`, {})).body.error.message).toBe("own_account");
    expect((await second.send("POST", `/api/accounts/${fhUid}/two-factor/reset`, {})).status).toBe(200);
    // F. Haddad is signed out, and sets the app up again at the next sign-in
    expect((await b.send("GET", "/api/auth/me")).body.user).toBeNull();
    expect((await browser(lab, "203.0.113.61").login("fhaddad")).body.user).toMatchObject({ mustSetUpTwoFactor: true });
  });

  it("asks the code again to change the password, to replace the phone, and for new recovery codes", async () => {
    const { b, key } = await setUp();
    lab.tick(STEP_MS);
    expect((await b.send("POST", "/api/auth/password", { current: PASSWORD, next: "a-better-password" })).status).toBe(400);
    expect((await b.send("POST", "/api/auth/two-factor/recovery", { password: PASSWORD })).status).toBe(400);
    const renewed = await b.send("POST", "/api/auth/two-factor/recovery", { password: PASSWORD, code: code(key, now() + STEP_MS) });
    expect(renewed.body.recovery).toHaveLength(10);
    lab.tick(STEP_MS);
    expect((await b.send("POST", "/api/auth/two-factor/start", { password: PASSWORD })).status).toBe(400);
    expect((await b.send("POST", "/api/auth/two-factor/start", { password: PASSWORD, code: code(key, now() + 2 * STEP_MS) })).status).toBe(200);
  });
});

describe("two-step sign-in, by choice", () => {
  let lab: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => { lab = await start({ twoFactor: "none", secret: null }); });
  beforeEach(() => lab.reset());
  afterAll(() => lab.stop());

  it("can be set up and switched off by anyone; without SECRET_KEY the key is stored readable, and sealed at the next start with one", async () => {
    const b = browser(lab);
    await b.login("adiop");
    const key = (await b.send("POST", "/api/auth/two-factor/start", { password: PASSWORD })).body.key;
    await b.send("POST", "/api/auth/two-factor/confirm", { code: code(key, START) });
    const { rows: [u] } = await lab.db.query("select totp_key from users where username = 'adiop'");
    expect(u.totp_key).toMatch(/^plain:/);
    lab.tick(STEP_MS);
    expect((await b.send("POST", "/api/auth/two-factor/off", { password: PASSWORD, code: code(key, START + STEP_MS) })).body.user).toMatchObject({ twoFactor: false });
  });
});

describe("guessing passwords", () => {
  let lab: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => { lab = await start(); });
  beforeEach(() => lab.reset());
  afterAll(() => lab.stop());

  it("cannot lock a person out of a browser where they signed in before, whatever comes from elsewhere", async () => {
    const own = browser(lab, "198.51.100.5");
    expect((await own.login("sfall")).status).toBe(200);
    await own.send("POST", "/api/auth/logout", {});
    // guesses from twenty-five networks: the name is locked for everyone else
    for (let i = 0; i < 25; i++) await browser(lab, `203.0.113.${i + 1}`).login("sfall", "guess-" + i);
    expect((await browser(lab, "192.0.2.77").login("sfall")).status).toBe(429);
    // not for the browser S. Fall signed in with before
    expect((await own.login("sfall")).status).toBe(200);
  });

  it("counts an IPv6 visitor by their whole network, not by each of its addresses", async () => {
    expect(networkOf("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64");
    expect(networkOf("2001:0db8:0001:0002:ffff:ffff:ffff:ffff")).toBe("2001:db8:1:2::/64");
    expect(networkOf("::ffff:203.0.113.9")).toBe("203.0.113.9");
    for (let i = 0; i < 8; i++) await browser(lab, `2001:db8:1:2::${i + 1}`).login("sfall", "guess-" + i);
    expect((await browser(lab, "2001:db8:1:2::999").login("sfall")).status).toBe(429);
  });

  it("answers a wrong password no faster for a name whose password was stored at an older, cheaper cost than for a name that does not exist", async () => {
    // N. Kane's password as an installation of long ago stored it: scrypt at 2^11
    const salt = randomBytes(16), key = scryptSync(PASSWORD, salt, 32, { N: 2 ** 11, r: 8, p: 1 });
    await lab.db.query("update users set password_hash = $1 where username = 'nkane'", [["scrypt", 2 ** 11, 8, 1, salt.toString("base64"), key.toString("base64")].join("$")]);
    const time = async (username: string) => { const t0 = performance.now(); expect((await browser(lab, "192.0.2.10").login(username, "not-the-password")).status).toBe(401); return performance.now() - t0; };
    await time("warm-up-name");
    const unknown: number[] = [], old: number[] = [];
    for (let i = 0; i < 5; i++) { unknown.push(await time(`nobody-${i}`)); old.push(await time("nkane")); }
    const median = (x: number[]) => [...x].sort((a, b) => a - b)[2];
    // without the floor the old hash answers in a fifth of the time; with it, the same
    expect(median(old)).toBeGreaterThan(median(unknown) * 0.8);
    // and the right password still opens, and is stored again at today's cost
    expect((await browser(lab, "192.0.2.11").login("nkane")).status).toBe(200);
    const { rows: [u] } = await lab.db.query("select password_hash from users where username = 'nkane'");
    expect(u.password_hash.split("$")[1]).toBe(String(2 ** 14));
  });

  it("refuses passwords anyone would try first, or that are only the person's name", () => {
    for (const weak of ["short", "elevenchars", "password2026!", "Azerty123456", "123456789012", "111111111111", "abcabcabcabc", "MadarLabs2026", "fhaddad12345"])
      expect([weak, passwordCode(weak, ["fhaddad", "F. Haddad"])]).not.toEqual([weak, null]);
    for (const fine of ["correct horse battery", "tamarind-kettle-49", "a-better-password"]) expect(passwordCode(fine, ["fhaddad", "F. Haddad"])).toBeNull();
  });
});

describe("sessions", () => {
  let lab: Awaited<ReturnType<typeof start>>;
  beforeAll(async () => { lab = await start(); });
  beforeEach(() => lab.reset());
  afterAll(() => lab.stop());

  it("end after seven days however active they are", async () => {
    const b = browser(lab);
    await b.login("adiop");
    // in use every eleven hours for almost a week: still open
    for (let i = 0; i < 15; i++) { lab.tick(11 * 36e5); expect((await b.send("GET", "/api/receipts")).status).toBe(200); }
    lab.tick(4 * 36e5);
    expect((await b.send("GET", "/api/receipts")).status).toBe(401);
  });

  it("change their cookie with the password: a copy of the old one stops working", async () => {
    const b = browser(lab);
    await b.login("adiop");
    const copy = b.jar.get("madar_session");
    expect((await b.send("POST", "/api/auth/password", { current: PASSWORD, next: "tamarind-kettle-49" })).status).toBe(200);
    expect(b.jar.get("madar_session")).not.toBe(copy);
    expect((await b.send("GET", "/api/receipts")).status).toBe(200);
    const stolen = await lab.app.inject({ method: "GET", url: "/api/receipts", headers: { cookie: `madar_session=${copy}` } });
    expect(stolen.statusCode).toBe(401);
  });

  it("let nobody try current passwords without limit from a session left open", async () => {
    const b = browser(lab);
    await b.login("adiop");
    lab.tick(1000); // the guesses come after the good sign-in
    for (let i = 0; i < 8; i++) expect((await b.send("POST", "/api/auth/password", { current: "guess-" + i, next: "tamarind-kettle-49" })).status).toBe(400);
    expect((await b.send("POST", "/api/auth/password", { current: PASSWORD, next: "tamarind-kettle-49" })).status).toBe(429);
  });

  it("ask an administrator to prove who they are again before handing out access", async () => {
    const b = browser(lab);
    await b.login("fhaddad");
    const accounts = (await b.send("GET", "/api/accounts")).body as { uid: string; username: string }[];
    const kane = accounts.find((x) => x.username === "nkane")!.uid, own = accounts.find((x) => x.username === "fhaddad")!.uid;
    // their own password goes through their menu, with the current one
    expect((await b.send("POST", `/api/accounts/${own}/password`, { password: "tamarind-kettle-49" })).body.error.message).toBe("own_account");
    // signed in a moment ago: fine
    expect((await b.send("POST", `/api/accounts/${kane}/password`, { password: "given-by-admin-1" })).status).toBe(200);
    lab.tick(11 * 60_000);
    expect((await b.send("POST", `/api/accounts/${kane}/password`, { password: "given-by-admin-2" })).body.error.message).toBe("confirm_needed");
    expect((await b.send("PATCH", `/api/accounts/${kane}`, { admin: true })).body.error.message).toBe("confirm_needed");
    // what an administrator may do without handing out access still works
    expect((await b.send("PATCH", `/api/accounts/${kane}`, { email: "n.kane@madar.test" })).status).toBe(200);
    expect((await b.send("POST", "/api/auth/confirm", { password: "wrong" })).status).toBe(400);
    expect((await b.send("POST", "/api/auth/confirm", { password: PASSWORD })).status).toBe(200);
    expect((await b.send("POST", `/api/accounts/${kane}/password`, { password: "given-by-admin-2" })).status).toBe(200);
  });

  it("let a password given by an administrator work three days", async () => {
    const admin = await lab.as("fhaddad");
    const uid = (await admin.get<{ uid: string; username: string }[]>("/api/accounts")).body.find((x) => x.username === "nkane")!.uid;
    await admin.post(`/api/accounts/${uid}/password`, { password: "given-by-admin-1" });
    lab.tick(3 * 864e5 + 60_000);
    expect(await browser(lab).login("nkane", "given-by-admin-1")).toMatchObject({ status: 401, body: { error: { message: "password_expired" } } });
  });
});
