import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { evaluate } from "../../src/domain/rules";
import type { Notice, Receipt } from "../../src/domain/types";
import { start } from "./harness";

let lab: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { lab = await start(); });
beforeEach(() => lab.reset());
afterAll(() => lab.stop());

const state = (r: Receipt) => evaluate(r).state;
const delivery = { materialId: "nacl", supplierId: "teranga", qty: "30", unit: "t", lot: "TD-2612-01", order: "BC-1201", prodDate: "01/12/2026", expDate: "12/2029", obs: "", coa: "", kind: "delivery", application: "Usine du Mali" };
const notices = async (username: string) => (await (await lab.as(username)).get<Notice[]>("/api/notices")).body;

describe("stage 1: registering", () => {
  it("lets the warehouse and the lab manager register, and nobody else", async () => {
    const made = await (await lab.as("ksow")).post<Receipt>("/api/receipts", delivery);
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ id: "R-0416", name: "Chlorure de sodium", registeredBy: "K. Sow", kind: "delivery", application: "Usine du Mali", lot: "TD-2612-01" });
    expect(state(made.body)).toBe("check");
    const sample = await (await lab.as("fhaddad")).post<Receipt>("/api/receipts", { ...delivery, lot: "S-1", kind: "sample" });
    expect(sample.body).toMatchObject({ id: "R-0417", kind: "sample", registeredBy: "F. Haddad" });
    for (const who of ["mndiaye", "omansour", "adiop", "rgueye"]) expect((await (await lab.as(who)).post("/api/receipts", delivery)).status).toBe(403);
    expect((await notices("mndiaye")).some((n) => n.kind === "check" && n.rid === "R-0416")).toBe(true);
  });

  it("copies the standards of the day, takes its name from the session, and refuses what is incomplete", async () => {
    const wh = await lab.as("ksow"), mgr = await lab.as("fhaddad");
    // a browser cannot register in someone else's name
    await wh.post("/api/receipts", { ...delivery, registeredBy: "F. Haddad", id: "R-9999" });
    const r = await mgr.receipt("R-0416");
    expect(r.registeredBy).toBe("K. Sow");
    expect(r.tests.map((t) => t.name)).toEqual(["Pureté", "Humidité"]);
    expect(r.trials).toEqual({ prod: false, stab: false });
    expect((await wh.post("/api/receipts", { ...delivery, lot: " " })).status).toBe(400);
    expect((await wh.post("/api/receipts", { ...delivery, supplierId: "atlas" })).status).toBe(400); // not an approved supplier of this material
    expect((await wh.post("/api/receipts", { ...delivery, expDate: "31/02/2027" })).status).toBe(400);
  });
});

describe("a delivery sent twice", () => {
  const count = async () => Number((await lab.db.query("select count(*) from receipts")).rows[0].count);
  const KEY = "a1b2c3d4e5f60718293a4b5c6d7e8f90";

  it("is registered once when the form sends it again with its key, and the next one takes the next number", async () => {
    const wh = await lab.as("ksow"), before = await count();
    const first = await wh.post<Receipt>("/api/receipts", { ...delivery, key: KEY });
    const again = await wh.post<Receipt>("/api/receipts", { ...delivery, key: KEY });
    expect(first.status).toBe(200);
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    expect(await count()).toBe(before + 1);
    // one alert for the quality officer and one line in the trail, not two
    expect((await notices("mndiaye")).filter((n) => n.rid === first.body.id)).toHaveLength(1);
    expect((await lab.db.query("select 1 from audit_log where action = 'receipt.register' and target = $1", [first.body.id])).rowCount).toBe(1);
    // no number was used up by the repeat
    const next = await wh.post<Receipt>("/api/receipts", { ...delivery, key: "ffffeeeeddddccccbbbbaaaa99998888" });
    expect(Number(next.body.id.slice(2))).toBe(Number(first.body.id.slice(2)) + 1);
  });

  it("is registered once when both sends arrive at the same moment", async () => {
    const wh = await lab.as("ksow"), before = await count();
    const answers = await Promise.all([0, 1, 2].map(() => wh.post<Receipt>("/api/receipts", { ...delivery, key: KEY })));
    expect(answers.map((x) => x.status)).toEqual([200, 200, 200]);
    expect(new Set(answers.map((x) => x.body.id)).size).toBe(1);
    expect(await count()).toBe(before + 1);
  });

  it("still lets the same lot be delivered again: a new form is a new delivery", async () => {
    const wh = await lab.as("ksow"), before = await count();
    const a = await wh.post<Receipt>("/api/receipts", { ...delivery, key: KEY });
    const b = await wh.post<Receipt>("/api/receipts", { ...delivery, key: "0123456789abcdef0123456789abcdef" });
    expect(b.body.id).not.toBe(a.body.id);
    expect(await count()).toBe(before + 2);
    // and without any key, as before: two sends at once still get two different numbers
    const both = await Promise.all([0, 1].map(() => wh.post<Receipt>("/api/receipts", delivery)));
    expect(new Set(both.map((x) => x.body.id)).size).toBe(2);
  });

  it("gives a key's receipt only to the person who sent it, and refuses what is not a key", async () => {
    await (await lab.as("ksow")).post("/api/receipts", { ...delivery, key: KEY });
    expect((await (await lab.as("fhaddad")).post("/api/receipts", { ...delivery, key: KEY })).status).toBe(400);
    expect((await (await lab.as("ksow")).post("/api/receipts", { ...delivery, key: "short" })).status).toBe(400);
    expect((await (await lab.as("ksow")).post("/api/receipts", { ...delivery, key: "has spaces in it, not a key at all" })).status).toBe(400);
  });

  it("forgets keys after two days", async () => {
    await (await lab.as("ksow")).post("/api/receipts", { ...delivery, key: KEY });
    await lab.tidy();
    expect((await lab.db.query("select 1 from register_keys")).rowCount).toBe(1);
    await lab.db.query("update register_keys set created_at = created_at - interval '3 days'");
    await lab.tidy();
    expect((await lab.db.query("select 1 from register_keys")).rowCount).toBe(0);
  });
});

describe("stages 2 to 4: check, distribution, sample receipt", () => {
  it("has the quality officer check, with written remarks when there are any, and lets them take the step back", async () => {
    const qc = await lab.as("mndiaye");
    expect((await (await lab.as("ksow")).post("/api/receipts/R-0415/check", { result: "ok", notes: "", samples: 2 })).status).toBe(403);
    expect((await qc.post("/api/receipts/R-0415/check", { result: "remarks", notes: "  ", samples: 2 })).status).toBe(400);
    const done = await qc.post<Receipt>("/api/receipts/R-0415/check", { result: "remarks", notes: "Un fût ouvert.", samples: 3 });
    expect(state(done.body)).toBe("distribute");
    expect(done.body).toMatchObject({ samples: 3, sampler: "M. Ndiaye", qc: { result: "remarks", notes: "Un fût ouvert.", by: "M. Ndiaye" } });
    expect((await notices("omansour")).some((n) => n.kind === "distribute" && n.rid === "R-0415")).toBe(true);
    expect((await notices("fhaddad")).some((n) => n.kind === "remarks" && n.rid === "R-0415")).toBe(true);
    // the manager distributes too, so is told as the deputy is
    expect((await notices("fhaddad")).some((n) => n.kind === "distribute" && n.rid === "R-0415")).toBe(true);
    expect((await qc.post("/api/receipts/R-0415/check", { result: "ok", notes: "", samples: 1 })).status).toBe(400); // already checked

    // not their step: the same answer as when there is nothing to take back, so it says nothing about the record
    expect((await (await lab.as("omansour")).post("/api/receipts/R-0415/undo")).status).toBe(409);
    expect((await qc.get("/api/receipts/R-0415/can-undo")).body).toEqual({ can: true });
    const back = await qc.post<Receipt>("/api/receipts/R-0415/undo");
    expect(state(back.body)).toBe("check");
    expect(back.body.qc).toBeNull();
    expect((await notices("mndiaye")).some((n) => n.kind === "check" && n.rid === "R-0415")).toBe(true);
    expect((await notices("omansour")).some((n) => n.rid === "R-0415")).toBe(false);
  });

  it("gives a sample to one chemist or several, and any chemist of the team can take it", async () => {
    const dep = await lab.as("omansour");
    expect((await (await lab.as("adiop")).post("/api/receipts/R-0414/assign", { chemists: ["A. Diop"] })).status).toBe(403);
    expect((await dep.post("/api/receipts/R-0414/assign", { chemists: ["K. Sow", "Nobody"] })).status).toBe(400); // not chemists
    const given = await dep.post<Receipt>("/api/receipts/R-0414/assign", { chemists: ["S. Fall", "N. Kane"] });
    expect(given.body.assigned).toMatchObject({ to: ["N. Kane", "S. Fall"], by: "O. Mansour" });
    expect(state(given.body)).toBe("take");
    expect((await notices("sfall")).some((n) => n.kind === "assigned" && n.rid === "R-0414")).toBe(true);
    expect((await notices("adiop")).some((n) => n.rid === "R-0414")).toBe(false);

    // A. Diop was not given it, and takes it for the colleagues
    const taken = await (await lab.as("adiop")).post<Receipt>("/api/receipts/R-0414/take", { code: "LAB-77" });
    expect(taken.body).toMatchObject({ chemist: "A. Diop", taken: { by: "A. Diop", code: "LAB-77" } });
    expect(taken.body.log.at(-1)).toMatchObject({ key: "log.takenFor", who: "A. Diop", args: { to: "N. Kane, S. Fall", why: "LAB-77" } });
    expect((await notices("sfall")).some((n) => n.rid === "R-0414")).toBe(false);
    // the sample has moved on: the deputy can no longer take the distribution back
    expect((await dep.post("/api/receipts/R-0414/undo")).status).toBe(409);
    expect((await (await lab.as("sfall")).post("/api/receipts/R-0414/take", { code: "" })).status).toBe(400);
  });
});

describe("stage 5: results", () => {
  it("accepts results only from the chemist who took the sample, and judges them itself", async () => {
    const kane = await lab.as("nkane"), diop = await lab.as("adiop");
    await kane.post("/api/receipts/R-0413/take", { code: "" });
    expect((await diop.put("/api/receipts/R-0413/results/pur", { field: "lab", value: "99.4" })).status).toBe(403);
    expect((await (await lab.as("fhaddad")).put("/api/receipts/R-0413/results/pur", { field: "lab", value: "99.4" })).status).toBe(403);
    expect((await kane.put("/api/receipts/R-0413/results/nope", { field: "lab", value: "1" })).status).toBe(404);

    // a verdict sent by the browser is ignored: the stored standard decides
    const first = await kane.put("/api/receipts/R-0413/results/pur", { field: "lab", value: "98,2", verdict: true, becameFail: false });
    expect(first.body).toMatchObject({ before: "testing", after: "testing", becameFail: true, corrected: false });
    expect((await notices("fhaddad")).find((n) => n.rid === "R-0413")).toMatchObject({ kind: "fail", args: { test: "Pureté", value: "98,2" } });
  });

  it("keeps both values of a correction and tells the manager", async () => {
    const diop = await lab.as("adiop");
    await diop.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "15" });
    const fixed = await diop.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "1.5" });
    expect(fixed.body).toMatchObject({ becameFail: false, corrected: true });
    expect(fixed.body.receipt.results.ss).toMatchObject({ lab: "1.5", corrected: [{ from: "15", by: "A. Diop" }] });
    const alerts = (await notices("fhaddad")).filter((n) => n.rid === "R-0412");
    expect(alerts.map((n) => n.kind)).toEqual(["corrected"]);
    expect(fixed.body.receipt.log.map((l: { key: string }) => l.key)).toEqual(expect.arrayContaining(["log.fail", "log.corrected"]));
  });

  it("accepts a material once every test conforms, waits, then tells the warehouse and Purchasing", async () => {
    const kane = await lab.as("nkane"), wh = await lab.as("ksow");
    await kane.post("/api/receipts/R-0413/take", { code: "" });
    await kane.put("/api/receipts/R-0413/results/pur", { field: "lab", value: "99.4" });
    const last = await kane.put("/api/receipts/R-0413/results/hum", { field: "lab", value: "0.2" });
    expect(last.body).toMatchObject({ before: "testing", after: "accepted" });
    expect(last.body.receipt.release).toMatchObject({ sent: false });
    expect(last.body.receipt.doneAt).toBeNull();
    // nobody outside the lab knows yet: it can still be taken back
    expect(await wh.receipt("R-0413")).toMatchObject({ shown: "testing", release: null, doneAt: null });
    expect((await notices("ksow")).some((n) => n.rid === "R-0413")).toBe(false);
    expect((await (await lab.as("adiop")).get("/api/receipts/R-0413/can-undo")).body.can).toBe(false);

    const back = await kane.post<Receipt>("/api/receipts/R-0413/undo");
    expect(state(back.body)).toBe("testing");
    expect(back.body.results.hum.lab).toBe("");
    await kane.put("/api/receipts/R-0413/results/hum", { field: "lab", value: "0.3" });

    expect(await lab.release()).toBe(1);
    expect(await lab.release()).toBe(0);
    const told = await wh.receipt("R-0413");
    expect(told).toMatchObject({ shown: "accepted", decision: null, release: { sent: true } });
    expect(told.doneAt).toBeGreaterThan(0);
    expect(told.log.at(-1)?.key).toBe("log.informed");
    for (const who of ["ksow", "rgueye"]) expect((await notices(who)).find((n) => n.rid === "R-0413")).toMatchObject({ kind: "informed", args: { value: "accepted" } });
    // passed on: nothing can be undone or changed any more
    expect((await kane.post("/api/receipts/R-0413/undo")).status).toBe(409);
    expect((await kane.put("/api/receipts/R-0413/results/hum", { field: "lab", value: "0.9" })).status).toBe(400);
  });

  it("blocks acceptance until the extra trials are complete, and fixes which trials exist at registration", async () => {
    const diop = await lab.as("adiop");
    const before = await diop.receipt("R-0409");
    expect(state(before)).toBe("trials");
    expect((await diop.post("/api/receipts/R-0409/trials/finish")).status).toBe(400);
    // a browser that leaves the stability test out does not make it go away
    const without = await diop.put<Receipt>("/api/receipts/R-0409/trials", { prod: { dept: "Atelier poudres", qty: "50 kg", obs: "", verdict: "ok" }, stab: null, done: true });
    expect(without.body.extras).toMatchObject({ done: false, prod: { verdict: "ok" } });
    expect(without.body.extras!.stab!.rows).toHaveLength(2);
    expect((await diop.post("/api/receipts/R-0409/trials/finish")).status).toBe(400);

    const rows = before.extras!.stab!.rows.map((x) => ({ ...x, after: "Inchangé", verdict: "ok" }));
    await diop.put("/api/receipts/R-0409/trials", { prod: { dept: "Atelier poudres", qty: "50 kg", obs: "", verdict: "ok" }, stab: { days: 15, rows } });
    // the stability test runs its fifteen days first
    const early = await diop.post<{ error: { message: string } }>("/api/receipts/R-0409/trials/finish");
    expect(early.status).toBe(400);
    expect(early.body.error.message).toBe("trials_running");
    lab.daysLater(12);
    const done = await (await lab.as("adiop")).post<Receipt>("/api/receipts/R-0409/trials/finish");
    expect(state(done.body)).toBe("accepted");
  });

  it("remembers a department typed for the first time, and keeps its first spelling when it is typed again", async () => {
    lab.daysLater(12); // the stability test has run its course
    const diop = await lab.as("adiop");
    const rows = (await diop.receipt("R-0409")).extras!.stab!.rows.map((x) => ({ ...x, after: "Inchangé", verdict: "ok" }));
    // typing is saved as it goes: a half-typed name is not a department yet
    await diop.put("/api/receipts/R-0409/trials", { prod: { dept: "Atel", qty: "50 kg", obs: "", verdict: "ok" }, stab: { days: 15, rows } });
    await diop.put("/api/receipts/R-0409/trials", { prod: { dept: " Atelier savons ", qty: "50 kg", obs: "", verdict: "ok" }, stab: { days: 15, rows } });
    expect((await diop.get("/api/lookups")).body.departments).not.toContain("Atel");
    const done = await diop.post<Receipt>("/api/receipts/R-0409/trials/finish");
    expect(done.body.extras!.prod!.dept).toBe("Atelier savons");
    expect((await diop.get("/api/lookups")).body.departments.at(-1)).toBe("Atelier savons");

    await diop.post("/api/receipts/R-0409/undo");
    await diop.put("/api/receipts/R-0409/trials", { prod: { dept: "ATELIER POUDRES", qty: "50 kg", obs: "", verdict: "ok" }, stab: { days: 15, rows } });
    const again = await diop.post<Receipt>("/api/receipts/R-0409/trials/finish");
    expect(again.body.extras!.prod!.dept).toBe("Atelier poudres");
    expect((await diop.get<{ departments: string[] }>("/api/lookups")).body.departments.filter((d) => d.toLowerCase() === "atelier poudres")).toHaveLength(1);
  });

  it("sends a failed trial to the manager", async () => {
    const diop = await lab.as("adiop");
    const rows = (await diop.receipt("R-0409")).extras!.stab!.rows.map((x) => ({ ...x, after: "Jauni", verdict: "nok" }));
    await diop.put("/api/receipts/R-0409/trials", { prod: { dept: "Atelier poudres", qty: "50 kg", obs: "", verdict: "ok" }, stab: { days: 15, rows } });
    expect(state((await diop.post<Receipt>("/api/receipts/R-0409/trials/finish")).body)).toBe("decision");
    expect((await notices("fhaddad")).find((n) => n.rid === "R-0409")).toMatchObject({ kind: "fail", args: { test: "trials" } });
  });
});

describe("the manager's decision", () => {
  it("needs the manager, and a written reason for a concession or a rejection", async () => {
    expect((await (await lab.as("adiop")).post("/api/receipts/R-0411/decision", { kind: "reject", why: "x" })).status).toBe(403);
    expect((await (await lab.as("omansour")).post("/api/receipts/R-0411/decision", { kind: "reject", why: "x" })).status).toBe(403);
    const mgr = await lab.as("fhaddad");
    expect((await mgr.post("/api/receipts/R-0411/decision", { kind: "concession", why: " " })).status).toBe(400);
    expect((await mgr.post("/api/receipts/R-0412/decision", { kind: "reject", why: "x" })).status).toBe(400); // nothing failed there
    const out = await mgr.post<Receipt>("/api/receipts/R-0411/decision", { kind: "reject", why: "Humidité hors norme." });
    expect(state(out.body)).toBe("rejected");
    expect(out.body.decision).toMatchObject({ kind: "reject", why: "Humidité hors norme.", by: "F. Haddad" });
    // kept with the decision: what was outside the standard, and by how much
    expect(out.body.decision!.deviations).toEqual([{ test: "Humidité", unit: "%", value: "0.8", side: "max", limit: "0.5", by: 0.3, pct: 60 }]);
    expect((await notices("fhaddad")).some((n) => n.rid === "R-0411")).toBe(false);
  });

  it("can be taken back by the manager until it is passed on", async () => {
    const mgr = await lab.as("fhaddad");
    await mgr.post("/api/receipts/R-0411/decision", { kind: "reject", why: "Trop humide." });
    const back = await mgr.post<Receipt>("/api/receipts/R-0411/undo");
    expect(state(back.body)).toBe("decision");
    expect(back.body.log.some((l) => l.key === "log.decision.reject")).toBe(false);
    expect((await notices("fhaddad")).find((n) => n.rid === "R-0411")).toMatchObject({ kind: "fail" });
    // the trail still says that it happened
    const { rows } = await lab.db.query("select action from audit_log where target = 'R-0411' order by id");
    expect(rows.map((x) => x.action)).toEqual(["receipt.decide", "receipt.undo"]);
  });

  it("is not taken back over work saved after it", async () => {
    const mgr = await lab.as("fhaddad"), diop = await lab.as("adiop");
    await mgr.post("/api/receipts/R-0411/decision", { kind: "retest", why: "" });
    expect((await mgr.get("/api/receipts/R-0411/can-undo")).body).toEqual({ can: true });
    await diop.put("/api/receipts/R-0411/results/hum", { field: "lab", value: "0.3" });
    expect((await mgr.get("/api/receipts/R-0411/can-undo")).body).toEqual({ can: false });
    expect((await mgr.post("/api/receipts/R-0411/undo")).status).toBe(409);
    expect((await diop.receipt("R-0411")).results.hum.lab).toBe("0.3");
  });

  it("keeps a failed extra trial with its round, starts the stability test again, and lists it with the lab's non-conformities", async () => {
    const diop = await lab.as("adiop"), mgr = await lab.as("fhaddad");
    const rows = (await diop.receipt("R-0409")).extras!.stab!.rows.map((x) => ({ ...x, after: "Jauni", verdict: "nok" }));
    await diop.put("/api/receipts/R-0409/trials", { prod: { dept: "Atelier poudres", qty: "50 kg", obs: "", verdict: "ok" }, stab: { days: 15, rows } });
    await diop.post("/api/receipts/R-0409/trials/finish");
    lab.tick(36e5);
    const out = (await mgr.post<Receipt>("/api/receipts/R-0409/decision", { kind: "retest", why: "" })).body;
    expect(out.rounds[0].failed).toEqual(["trials.stab"]);
    expect(out.rounds[0].extras!.stab!.rows[0]).toMatchObject({ after: "Jauni", verdict: "nok" });
    expect(out.extras!.stab!.rows[0]).toMatchObject({ after: "", verdict: "" });
    expect(out.extras!.stab!.start).toBe(out.rounds[0].at);
    const report = (await mgr.post<{ ncRows: { id: string; failed: string[] }[] }>("/api/reports/summary", { since: 0, weeks: Array.from({ length: 9 }, (_, i) => i + 1), limit: 50 })).body;
    expect(report.ncRows.find((x) => x.id === "R-0409")?.failed).toEqual(["trials.stab"]);
  });

  it("starts the bench again for a new sample, keeping the round that failed", async () => {
    const out = await (await lab.as("fhaddad")).post<Receipt>("/api/receipts/R-0411/decision", { kind: "resample", why: "" });
    expect(state(out.body)).toBe("testing");
    expect(out.body.rounds).toHaveLength(1);
    expect(out.body.rounds[0]).toMatchObject({ kind: "resample", by: "F. Haddad", failed: ["Humidité"] });
    expect(out.body.rounds[0].results.hum.lab).toBe("0.8");
    expect(Object.values(out.body.results).every((c) => c.lab === "")).toBe(true);
    expect((await notices("adiop")).find((n) => n.rid === "R-0411")).toMatchObject({ kind: "resample" });
  });
});

describe("a chemist who is away", () => {
  it("has their sample handed over by the manager or the deputy, results kept, to a chemist who can go on with it", async () => {
    const dep = await lab.as("omansour"), diop = await lab.as("adiop"), fall = await lab.as("sfall");
    await diop.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "5" });
    expect((await diop.post("/api/receipts/R-0412/hand-over", { chemist: "S. Fall" })).status).toBe(403);
    expect((await dep.post("/api/receipts/R-0412/hand-over", { chemist: "Nobody" })).status).toBe(400);
    expect((await dep.post("/api/receipts/R-0411/hand-over", { chemist: "S. Fall" })).status).toBe(400); // with the manager, not at the bench
    const out = await dep.post<Receipt>("/api/receipts/R-0412/hand-over", { chemist: "S. Fall" });
    expect(out.status).toBe(200);
    expect(out.body.chemist).toBe("S. Fall");
    expect(out.body.results.ss.lab).toBe("5");
    expect(out.body.log.at(-1)).toMatchObject({ key: "log.handedOver", who: "O. Mansour", args: { from: "A. Diop", to: "S. Fall" } });
    expect((await diop.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "6" })).status).toBe(403);
    expect((await fall.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "6" })).status).toBe(200);
    expect((await notices("sfall")).find((n) => n.rid === "R-0412")).toMatchObject({ kind: "assigned" });
  });

  it("cannot be switched off, nor moved to another role, while they hold samples being tested", async () => {
    const mgr = await lab.as("fhaddad");
    const accounts = (await mgr.get<{ uid: string; username: string }[]>("/api/accounts")).body, uid = accounts.find((x) => x.username === "adiop")!.uid;
    const off = await mgr.patch<{ error: { message: string } }>(`/api/accounts/${uid}`, { active: false });
    expect(off.status).toBe(409);
    expect(off.body.error.message).toBe("holds_samples");
    expect((await mgr.patch(`/api/accounts/${uid}`, { role: "qc" })).status).toBe(409);
    // the name can still be put right
    expect((await mgr.patch(`/api/accounts/${uid}`, { name: "A. Diop" })).status).toBe(200);
  });
});

describe("receipt numbers", () => {
  it("are not used up by a registration refused for its file", async () => {
    const wh = await lab.as("ksow");
    const next = async () => (await wh.post<{ nextId: string }>("/api/receipts/hints", { materialId: "nacl", supplierId: "teranga", lot: "" })).body.nextId;
    const before = await next();
    expect((await wh.post("/api/receipts", { ...delivery, coaFile: "00000000-0000-4000-8000-000000000000" })).status).toBe(400);
    expect(await next()).toBe(before);
    expect((await wh.post<Receipt>("/api/receipts", delivery)).body.id).toBe(before);
  });
});
