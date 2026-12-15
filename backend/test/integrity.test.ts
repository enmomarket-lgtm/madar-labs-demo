/** What one person alone cannot do to the record: clear a failure, shorten a trial, take back a step in a role they left, overwrite a formula. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Development, Receipt } from "../../src/domain/types";
import { evaluate } from "../../src/domain/rules";
import { start } from "./harness";

let lab: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { lab = await start(); });
beforeEach(() => lab.reset());
afterAll(() => lab.stop());
const state = (r: Receipt) => evaluate(r).state;
const uidOf = async (username: string) => (await (await lab.as("fhaddad")).get<{ uid: string; username: string }[]>("/api/accounts")).body.find((x) => x.username === username)!.uid;

/** N. Kane takes R-0413, enters a passing purity and a humidity outside the standard, then corrects the humidity to a passing value. */
async function failThenCorrect() {
  const kane = await lab.as("nkane");
  await kane.post("/api/receipts/R-0413/take", { code: "" });
  await kane.put("/api/receipts/R-0413/results/pur", { field: "lab", value: "99.4" });
  expect((await kane.put("/api/receipts/R-0413/results/hum", { field: "lab", value: "0.8" })).body).toMatchObject({ after: "decision", becameFail: true });
  return { kane, fixed: await kane.put("/api/receipts/R-0413/results/hum", { field: "lab", value: "0.2" }) };
}

describe("a failure corrected to a pass", () => {
  it("waits for the lab manager: it is never accepted, nor passed on, on the chemist's word alone", async () => {
    const { kane, fixed } = await failThenCorrect();
    expect(fixed.body).toMatchObject({ after: "decision", corrected: true });
    expect(fixed.body.receipt.release).toBeNull();
    lab.tick(60_000);
    await lab.receipts.releaseDue();
    expect(await (await lab.as("ksow")).receipt("R-0413")).toMatchObject({ shown: "testing", release: null });
    // only the manager confirms
    expect((await kane.post("/api/receipts/R-0413/correction/confirm")).status).toBe(403);
    expect((await (await lab.as("omansour")).post("/api/receipts/R-0413/correction/confirm")).status).toBe(403);
    const mgr = await lab.as("fhaddad");
    const ok = await mgr.post<Receipt>("/api/receipts/R-0413/correction/confirm");
    expect(state(ok.body)).toBe("accepted");
    expect(ok.body.release).toMatchObject({ sent: false });
    // both values stay, with who confirmed
    expect(ok.body.results.hum).toMatchObject({ lab: "0.2", corrected: [{ from: "0.8", by: "N. Kane", ok: { by: "F. Haddad" } }] });
    expect(ok.body.log.map((l) => l.key)).toEqual(expect.arrayContaining(["log.fail", "log.corrected", "log.correctionOk"]));
    expect((await mgr.post("/api/receipts/R-0413/correction/confirm")).status).toBe(400);
    // the manager can take the confirmation back until it is passed on
    expect(state((await mgr.post<Receipt>("/api/receipts/R-0413/undo")).body)).toBe("decision");
  });

  it("stays among the failures of the round when the manager has the sample tested again", async () => {
    await failThenCorrect();
    const mgr = await lab.as("fhaddad");
    const back = await mgr.post<Receipt>("/api/receipts/R-0413/decision", { kind: "retest", why: "" });
    const hum = back.body.tests.find((t) => t.id === "hum")!.name;
    expect(back.body.rounds.at(-1)!.failed).toContain(hum);
  });
});

describe("taking a step back", () => {
  it("is refused to someone moved to another role since, with the same answer as when there is nothing to take back", async () => {
    const qc = await lab.as("mndiaye");
    expect((await qc.post("/api/receipts/R-0415/check", { result: "ok", notes: "", samples: 2 })).status).toBe(200);
    expect((await qc.get("/api/receipts/R-0415/can-undo")).body).toEqual({ can: true });
    await (await lab.as("fhaddad")).patch(`/api/accounts/${await uidOf("mndiaye")}`, { role: "wh" });
    lab.forget("mndiaye");
    const moved = await lab.as("mndiaye");
    expect((await moved.get("/api/receipts/R-0415/can-undo")).body).toEqual({ can: false });
    expect(await moved.post("/api/receipts/R-0415/undo")).toMatchObject({ status: 409, body: { error: { code: "nothing_to_undo" } } });
  });

  it("keeps a chemist in the lab while a decision on their sample can still come back to them", async () => {
    const kane = await lab.as("nkane");
    await kane.post("/api/receipts/R-0413/take", { code: "" });
    await kane.put("/api/receipts/R-0413/results/pur", { field: "lab", value: "99.4" });
    expect((await kane.put("/api/receipts/R-0413/results/hum", { field: "lab", value: "0.2" })).body).toMatchObject({ after: "accepted" });
    const move = await (await lab.as("fhaddad")).patch(`/api/accounts/${await uidOf("nkane")}`, { role: "pur" });
    expect(move).toMatchObject({ status: 409, body: { error: { message: "holds_samples" } } });
  });
});

describe("extra trials", () => {
  it("keep the length of the stability test once it runs, and the rows added on the bench", async () => {
    const diop = await lab.as("adiop");
    const before = await diop.receipt("R-0409");
    const rows = [...before.extras!.stab!.rows, { kind: "light", cond: "Lumière du jour", prop: "Couleur", before: "Blanc", after: "", verdict: "" }];
    const saved = await diop.put<Receipt>("/api/receipts/R-0409/trials", { prod: null, stab: { days: 1, rows } });
    expect(saved.body.extras!.stab!.days).toBe(before.extras!.stab!.days);
    expect(saved.body.extras!.stab!.rows).toHaveLength(before.extras!.stab!.rows.length + 1);
    expect(saved.body.extras!.stab!.rows.at(-1)).toMatchObject({ kind: "light", cond: "Lumière du jour" });
  });
});

describe("formula files", () => {
  it("refuse a save that does not say which version it was built on, and shares outside 0 to 100; the server dates each version", async () => {
    const chem = await lab.as("adiop");
    const file = (await chem.get<Development[]>("/api/developments")).body.find((d) => d.id === "DEV-014")!;
    const unversioned: Partial<Development> = { ...file };
    delete unversioned.version;
    expect((await chem.put("/api/developments/DEV-014", { ...unversioned, note: "x" })).status).toBe(400);
    const tooMuch = { code: "V09", note: "", parts: { "Eau déminéralisée": 150 }, results: {}, createdAt: 0 };
    expect((await chem.put("/api/developments/DEV-014", { ...file, versions: [...file.versions, tooMuch] })).status).toBe(400);
    const below = { ...tooMuch, parts: { "Eau déminéralisée": -20 } };
    expect((await chem.put("/api/developments/DEV-014", { ...file, versions: [...file.versions, below] })).status).toBe(400);
    const backdated = { ...tooMuch, parts: { "Eau déminéralisée": 75 }, createdAt: 1 };
    const saved = await chem.put<Development>("/api/developments/DEV-014", { ...file, versions: [...file.versions.map((v) => ({ ...v, createdAt: 2 })), backdated] });
    expect(saved.status).toBe(200);
    expect(saved.body.versions.at(-1)!.createdAt).toBe(lab.now());
    expect(saved.body.versions.slice(0, -1).map((v) => v.createdAt)).toEqual(file.versions.map((v) => v.createdAt));
  });
});
