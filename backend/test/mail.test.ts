/** Alerts by e-mail: a real mail server on this machine takes the letters, and the test reads what arrived. */
import type { AddressInfo } from "node:net";
import { simpleParser, type ParsedMail } from "mailparser";
import { SMTPServer } from "smtp-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Account, MailStatus, MailTest } from "../../src/api/lab-api";
import type { Person } from "../../src/domain/types";
import { encryption } from "../src/mail";
import { PASSWORD, start } from "./harness";

const DELAY = 60_000;
// invented, for the mail server of this test only
const LOGIN = "lab:letter-box";

const inbox: ParsedMail[] = [];
const logins: string[] = [];
/** When set, the mail server refuses every letter with this answer. */
let refuse = "";
const smtp = new SMTPServer({
  hideSTARTTLS: true, disableReverseLookup: true,
  onAuth(auth, _session, done) { logins.push(`${auth.username}:${auth.password}`); if (`${auth.username}:${auth.password}` === LOGIN) done(null, { user: auth.username }); else done(new Error("Invalid login")); },
  onData(stream, _session, done) {
    if (refuse) { stream.resume(); stream.on("end", () => done(new Error(refuse))); return; }
    simpleParser(stream).then((m) => { inbox.push(m); done(); }, done);
  },
});

let lab: Awaited<ReturnType<typeof start>>;
beforeAll(async () => {
  await new Promise<void>((ready) => smtp.listen(0, "127.0.0.1", ready));
  const port = (smtp.server.address() as AddressInfo).port;
  lab = await start({ mail: { url: `smtp://${LOGIN}@127.0.0.1:${port}`, from: "Madar Labs <lab@madar.test>", delay: DELAY, lang: "ar", publicUrl: "https://lab.madar.test" } });
});
beforeEach(async () => { await lab.reset(); inbox.length = 0; logins.length = 0; refuse = ""; });
afterAll(async () => { await lab.stop(); await new Promise<void>((done) => smtp.close(() => done())); });

const admin = () => lab.as("fhaddad");
async function uidOf(username: string) {
  const all = (await (await admin()).get<Account[]>("/api/accounts")).body;
  return all.find((a) => a.username === username)!.uid;
}
/** The administrator gives an account its address. */
async function address(username: string, email: string) {
  const res = await (await admin()).patch<Account>(`/api/accounts/${await uidOf(username)}`, { email });
  expect(res.status).toBe(200);
  return res.body;
}
const send = () => lab.mailer!.sendDue();
const to = (m: ParsedMail) => (Array.isArray(m.to) ? m.to : [m.to!]).flatMap((a) => a.value.map((v) => v.address));
/** A letter's words without the invisible marks that keep a name's own reading direction. */
const plain = (s: string | false | undefined) => (s || "").replace(/[\u2068\u2069]/g, "");
const waiting = async () => (await lab.db.query("select * from mail_outbox where sent_at is null and gave_up_at is null")).rows;

describe("alerts by e-mail", () => {
  it("writes to the lab manager about a failing result: after the delay, in their language, with a link, and not to the chemist who typed it", async () => {
    await address("fhaddad", "f.haddad@madar.test");
    await address("adiop", "a.diop@madar.test");
    await (await admin()).post("/api/auth/prefs", { lang: "fr" });
    const diop = await lab.as("adiop");
    const saved = await diop.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "15" });
    const test = saved.body.receipt.tests.find((t: { id: string }) => t.id === "ss").name as string;

    // not yet: a value typed wrongly can still be put right
    expect(await send()).toEqual({ sent: 0, failed: 0, dropped: 0 });
    lab.tick(DELAY);
    expect(await send()).toEqual({ sent: 1, failed: 0, dropped: 0 });

    expect(inbox).toHaveLength(1);
    const m = inbox[0];
    expect(to(m)).toEqual(["f.haddad@madar.test"]);
    expect(m.from!.value[0]).toMatchObject({ name: "Madar Labs", address: "lab@madar.test" });
    expect(m.subject).toBe(`R-0412 · ${saved.body.receipt.name}: ${test} : 15 non conforme`);
    expect(plain(m.text)).toContain(`${test} : 15 non conforme`);
    // the name and the value keep their own reading direction inside the sentence, whatever the letter's language
    expect(m.text).toContain(`\u2068${test}\u2069 : \u206815\u2069 non conforme`);
    expect(m.text).toContain(`\u2068${saved.body.receipt.name}\u2069\n`);
    expect(m.subject).not.toMatch(/[\u2068\u2069]/);
    expect(m.text).toContain("Ouvrir la fiche: https://lab.madar.test/raw/work/R-0412");
    expect(m.html).toContain('<html lang="fr" dir="ltr">');
    expect(m.html).toContain('href="https://lab.madar.test/raw/work/R-0412"');
    expect(m.headers.get("auto-submitted")).toBe("auto-generated");
    // the mail server was given the name and password of the settings
    expect(logins).toEqual([LOGIN]);

    // sent once
    lab.tick(DELAY);
    expect(await send()).toEqual({ sent: 0, failed: 0, dropped: 0 });
    expect(inbox).toHaveLength(1);
  });

  it("never sends a failure that was corrected before its letter left, nor the correction", async () => {
    await address("fhaddad", "f.haddad@madar.test");
    const diop = await lab.as("adiop");
    await diop.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "15" });
    lab.tick(20_000);
    await diop.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "1.5" });
    lab.tick(DELAY);
    const out = await send();
    expect(out.dropped).toBe(1);
    expect(inbox.filter((m) => /15|1\.5/.test(m.subject ?? ""))).toEqual([]);
  });

  it("sends the correction to someone who was written to about the failure", async () => {
    await address("fhaddad", "f.haddad@madar.test");
    await (await admin()).post("/api/auth/prefs", { lang: "en" });
    const diop = await lab.as("adiop");
    await diop.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "15" });
    lab.tick(DELAY);
    await send();
    await diop.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "1.5" });
    lab.tick(DELAY);
    await send();
    expect(inbox.map((m) => m.subject).filter((s) => /does not conform|was corrected/.test(s ?? ""))).toEqual([
      expect.stringMatching(/: 15 does not conform$/), expect.stringMatching(/was corrected to 1\.5$/),
    ]);
  });

  it("writes to the chemists a sample is given to, each in their own language, and to nobody who switched it off or has no address", async () => {
    await address("sfall", "s.fall@madar.test");
    await address("nkane", "n.kane@madar.test");
    await address("adiop", "a.diop@madar.test");
    await address("omansour", "o.mansour@madar.test");
    // N. Kane does not want them
    expect((await (await lab.as("nkane")).post<{ user: Person }>("/api/auth/prefs", { emailAlerts: false })).body.user.emailAlerts).toBe(false);
    const given = await (await lab.as("omansour")).post("/api/receipts/R-0414/assign", { chemists: ["S. Fall", "N. Kane"] });
    expect(given.status).toBe(200);
    lab.tick(DELAY);
    await send();
    expect(inbox.map(to)).toEqual([["s.fall@madar.test"]]);
    // S. Fall never said which language: the installation's own, Arabic, written right to left
    expect(inbox[0].subject).toContain("وُزّعت عليك عينة جديدة");
    expect(inbox[0].html).toContain('<html lang="ar" dir="rtl">');
    // a phone's own system font drew Arabic as empty boxes in a browser: the letter names its fonts
    expect(inbox[0].html).not.toMatch(/-apple-system|system-ui/);
    expect(inbox[0].text).toContain("فتح السجل: https://lab.madar.test/raw/work/R-0414");
  });

  it("tells the warehouse and Purchasing the decision once it is passed on: nothing of the results, and the reason to Purchasing alone", async () => {
    await address("ksow", "k.sow@madar.test");
    await address("rgueye", "r.gueye@madar.test");
    await address("fhaddad", "f.haddad@madar.test");
    for (const who of ["ksow", "rgueye"]) await (await lab.as(who)).post("/api/auth/prefs", { lang: "en" });
    const mgr = await admin();
    expect((await mgr.post("/api/receipts/R-0411/decision", { kind: "reject", why: "Humidité hors norme." })).status).toBe(200);
    lab.tick(DELAY);
    // the decision can still be taken back: nobody outside the lab is told
    expect(await send()).toMatchObject({ sent: 0 });
    expect(await lab.release()).toBe(1);
    lab.tick(DELAY);
    expect(await send()).toMatchObject({ sent: 2, failed: 0 });
    expect(inbox.map(to).flat().sort()).toEqual(["k.sow@madar.test", "r.gueye@madar.test"]);
    for (const m of inbox) {
      expect(m.subject).toMatch(/^R-0411 · .+: Decision: rejected$/);
      expect(m.subject).not.toMatch(/Humidité|hors norme/);
    }
    const toWh = inbox.find((m) => to(m).includes("k.sow@madar.test"))!, toPur = inbox.find((m) => to(m).includes("r.gueye@madar.test"))!;
    expect(`${toWh.text}\n${toWh.html}`).not.toMatch(/Humidité|hors norme|Reason/);
    expect(plain(toPur.text)).toContain("Reason: Humidité hors norme.");
  });

  it("keeps a letter the mail server refused and tries again later; after the last try it gives it up", async () => {
    await address("fhaddad", "f.haddad@madar.test");
    await (await lab.as("adiop")).put("/api/receipts/R-0412/results/ss", { field: "lab", value: "15" });
    lab.tick(DELAY);
    refuse = "Mailbox unavailable";
    expect(await send()).toEqual({ sent: 0, failed: 1, dropped: 0 });
    let [row] = await waiting();
    expect(row).toMatchObject({ attempts: 1 });
    expect(row.last_error).toContain("Mailbox unavailable");
    // a minute must pass before the next try
    expect(await send()).toEqual({ sent: 0, failed: 0, dropped: 0 });
    refuse = "";
    lab.tick(61_000);
    expect(await send()).toEqual({ sent: 1, failed: 0, dropped: 0 });
    expect(inbox).toHaveLength(1);

    // another failure, and this time the mail server never takes it
    await (await lab.as("adiop")).put("/api/receipts/R-0412/results/ss", { field: "lab", value: "16" });
    lab.tick(DELAY);
    refuse = "Mailbox unavailable";
    let tries = 0;
    for (; tries < 20 && (await waiting()).length; tries += 1) { await send(); lab.tick(721 * 60_000); }
    expect(tries).toBe(8);
    [row] = (await lab.db.query("select * from mail_outbox where gave_up_at is not null")).rows;
    expect(row).toMatchObject({ attempts: 8, sent_at: null });
    refuse = "";
    expect(await send()).toEqual({ sent: 0, failed: 0, dropped: 0 });
    expect(inbox).toHaveLength(1);
  });

  it("does not write to someone whose account was switched off, or whose address was taken away, while the letter waited", async () => {
    await address("fhaddad", "f.haddad@madar.test");
    await address("sfall", "s.fall@madar.test");
    await address("nkane", "n.kane@madar.test");
    await (await lab.as("omansour")).post("/api/receipts/R-0414/assign", { chemists: ["S. Fall", "N. Kane"] });
    const mgr = await admin();
    await mgr.patch(`/api/accounts/${await uidOf("sfall")}`, { active: false });
    await mgr.patch(`/api/accounts/${await uidOf("nkane")}`, { email: "" });
    lab.tick(DELAY);
    expect(await send()).toEqual({ sent: 0, failed: 0, dropped: 2 });
    expect(inbox).toEqual([]);
  });

  it("does not write to someone moved out of the role an alert is for while its letter waited", async () => {
    await address("fhaddad", "f.haddad@madar.test");
    await (await lab.as("adiop")).put("/api/receipts/R-0412/results/ss", { field: "lab", value: "15" });
    // an administrator does not change their own role: a second one does it
    await (await admin()).patch(`/api/accounts/${await uidOf("omansour")}`, { admin: true });
    await (await lab.as("omansour")).patch(`/api/accounts/${await uidOf("fhaddad")}`, { role: "wh" });
    lab.tick(DELAY);
    expect(await send()).toEqual({ sent: 0, failed: 0, dropped: 1 });
    expect(inbox).toEqual([]);
  });
});

describe("the way letters leave", () => {
  it("are encrypted, unless the mail server is on this machine or its address says otherwise on purpose", () => {
    expect(encryption("smtp://u:p@smtp.example.com:587")).toMatchObject({ requireTLS: true, tls: { minVersion: "TLSv1.2" } });
    expect(encryption("smtps://u:p@smtp.example.com:465").requireTLS).toBeUndefined();
    expect(encryption("smtp://127.0.0.1:1025").requireTLS).toBeUndefined();
    expect(encryption("smtp://[::1]:1025").requireTLS).toBeUndefined();
    expect(encryption("smtp://host.docker.internal:1025?requireTLS=false").requireTLS).toBeUndefined();
  });
});

describe("addresses and settings", () => {
  it("lets an administrator give, change and take away an address, and refuses what is not one", async () => {
    const mgr = await admin(), uid = await uidOf("adiop");
    expect((await mgr.get<Account[]>("/api/accounts")).body.find((a) => a.uid === uid)).toMatchObject({ email: null, emailAlerts: true });
    for (const bad of ["a.diop", "a diop@madar.test", "a.diop@madar", "@madar.test", "a.diop@madar.test, x@y.zz"]) {
      const res = await mgr.patch(`/api/accounts/${uid}`, { email: bad });
      expect([bad, res.status, res.body.error.message]).toEqual([bad, 400, "email_format"]);
    }
    expect((await mgr.patch<Account>(`/api/accounts/${uid}`, { email: "  A.Diop@Madar.TEST " })).body.email).toBe("a.diop@madar.test");
    // another change leaves the address alone
    expect((await mgr.patch<Account>(`/api/accounts/${uid}`, { name: "A. Diop" })).body.email).toBe("a.diop@madar.test");
    expect((await mgr.patch<Account>(`/api/accounts/${uid}`, { emailAlerts: false })).body).toMatchObject({ email: "a.diop@madar.test", emailAlerts: false });
    expect((await mgr.patch<Account>(`/api/accounts/${uid}`, { email: "" })).body.email).toBeNull();
    // a new account can have one from the start
    const made = await mgr.post<Account>("/api/accounts", { username: "bndour", name: "B. Ndour", role: "chem", password: "a-long-enough-password", email: "b.ndour@madar.test" });
    expect(made.body).toMatchObject({ email: "b.ndour@madar.test", emailAlerts: true });
    // only administrators
    expect((await (await lab.as("adiop")).patch(`/api/accounts/${uid}`, { email: "x@madar.test" })).status).toBe(403);
  });

  it("says whether e-mail is set up, and sends a test letter that shows what the mail server answers", async () => {
    const mgr = await admin(), uid = await uidOf("adiop");
    expect((await mgr.get<MailStatus>("/api/accounts/mail")).body).toEqual({ on: true, from: "Madar Labs <lab@madar.test>" });
    expect((await (await lab.as("adiop")).get("/api/accounts/mail")).status).toBe(403);
    // no address yet
    expect((await mgr.post(`/api/accounts/${uid}/mail-test`)).body.error.message).toBe("mail_no_address");
    await address("adiop", "a.diop@madar.test");
    expect((await mgr.post<MailTest>(`/api/accounts/${uid}/mail-test`)).body).toEqual({ ok: true, to: "a.diop@madar.test", why: "" });
    expect(inbox.map(to)).toEqual([["a.diop@madar.test"]]);
    expect(inbox[0].subject).toBe("Madar Labs: رسالة تجريبية");
    refuse = "Relay access denied";
    const refused = (await mgr.post<MailTest>(`/api/accounts/${uid}/mail-test`)).body;
    expect(refused).toMatchObject({ ok: false, to: "a.diop@madar.test" });
    expect(refused.why).toContain("Relay access denied");
    expect((await (await lab.as("adiop")).post(`/api/accounts/${uid}/mail-test`)).status).toBe(403);
  });

  it("remembers the language a person signs in with, and lets them switch their own e-mail alerts off", async () => {
    await address("adiop", "a.diop@madar.test");
    const signIn = await lab.app.inject({ method: "POST", url: "/api/auth/login", payload: { username: "adiop", password: PASSWORD, lang: "fr" }, headers: { "x-requested-with": "madar" } });
    expect(signIn.json().user).toMatchObject({ lang: "fr", email: "a.diop@madar.test", emailAlerts: true });
    // a language the product does not have changes nothing, and does not stop the sign-in
    const odd = await lab.app.inject({ method: "POST", url: "/api/auth/login", payload: { username: "adiop", password: PASSWORD, lang: "xx" }, headers: { "x-requested-with": "madar" } });
    expect(odd.json().user.lang).toBe("fr");
    const diop = await lab.as("adiop");
    expect((await diop.post<{ user: Person }>("/api/auth/prefs", { emailAlerts: false, lang: "en" })).body.user).toMatchObject({ lang: "en", emailAlerts: false });
    expect((await diop.post("/api/auth/prefs", { lang: "de" })).status).toBe(400);
    expect((await diop.get<{ user: Person }>("/api/auth/me")).body.user).toMatchObject({ lang: "en", emailAlerts: false });
  });

  it("without a mail server nothing is written down and nothing is sent: the product works as before", async () => {
    const plain = await start();
    try {
      expect(plain.mailer).toBeNull();
      await plain.reset();
      const mgr = await plain.as("fhaddad");
      const uid = (await mgr.get<Account[]>("/api/accounts")).body.find((a) => a.username === "fhaddad")!.uid;
      // the address is kept all the same, for the day e-mail is set up
      expect((await mgr.patch<Account>(`/api/accounts/${uid}`, { email: "f.haddad@madar.test" })).body.email).toBe("f.haddad@madar.test");
      expect((await mgr.get<MailStatus>("/api/accounts/mail")).body).toEqual({ on: false, from: null });
      expect((await mgr.post(`/api/accounts/${uid}/mail-test`)).body.error.message).toBe("mail_off");
      expect((await (await plain.as("adiop")).put("/api/receipts/R-0412/results/ss", { field: "lab", value: "15" })).status).toBe(200);
      expect((await plain.db.query("select 1 from mail_outbox")).rows).toEqual([]);
    } finally { await plain.stop(); }
  });
});
