import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildQueues } from "../../src/domain/queues";
import { evaluate } from "../../src/domain/rules";
import type { Material, Notice, Receipt } from "../../src/domain/types";
import { start } from "./harness";

let lab: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { lab = await start(); });
beforeEach(() => lab.reset());
afterAll(() => lab.stop());

const list = async (username: string) => (await (await lab.as(username)).get<Receipt[]>("/api/receipts")).body;
const OUTSIDE = ["ksow", "mndiaye", "rgueye"];

describe("what leaves the server", () => {
  it("sends the lab everything", async () => {
    for (const who of ["adiop", "omansour", "fhaddad"]) {
      const r = (await list(who)).find((x) => x.id === "R-0411")!;
      expect(r.shown).toBeUndefined();
      expect(r.tests).toHaveLength(4);
      expect(r.results.hum.lab).toBe("0.8");
      expect(evaluate(r).state).toBe("decision");
      expect(r.log.some((l) => l.key === "log.fail")).toBe(true);
    }
  });

  it("sends nobody outside the lab a test, a result, a failure, a trial or a round", async () => {
    await (await lab.as("fhaddad")).post("/api/receipts/R-0411/decision", { kind: "retest", why: "Refaire l'humidité." });
    for (const who of OUTSIDE) {
      const all = await list(who);
      expect(all).toHaveLength(50);
      for (const r of all) {
        expect(r.tests).toEqual([]);
        expect(r.results).toEqual({});
        expect(r.extras).toBeNull();
        expect(r.rounds).toEqual([]);
        expect(r.trials).toBeUndefined();
        expect(r.shown).toBeTruthy();
        expect(r).not.toHaveProperty("ids");
      }
      const text = JSON.stringify(all);
      for (const secret of ["log.fail", "log.corrected", "log.entered", "log.trials", "log.decision.retest", "Refaire", "Humidité", "99.7", "Atelier poudres"]) expect(text).not.toContain(secret);
    }
  });

  it("keeps the standards and the production departments inside the lab: outside it, a material says only how many tests it has", async () => {
    for (const who of OUTSIDE) {
      const as = await lab.as(who), materials = (await as.get<Material[]>("/api/materials")).body;
      const sles = materials.find((m) => m.id === "sles")!;
      expect(sles.tests).toEqual([]);
      expect(sles.testCount).toBeGreaterThan(0);
      expect(materials.every((m) => !m.prod && !m.stab)).toBe(true);
      expect(JSON.stringify(materials)).not.toContain("Humidité");
      expect((await as.get<{ departments: string[] }>("/api/lookups")).body.departments).toEqual([]);
    }
    const inside = (await (await lab.as("adiop")).get<Material[]>("/api/materials")).body.find((m) => m.id === "sles")!;
    expect(inside.tests.length).toBeGreaterThan(0);
    expect(inside.testCount).toBeUndefined();
  });

  it("shows a failure, a trial or a result that can still be undone as 'in the lab'", async () => {
    await (await lab.as("fhaddad")).post("/api/receipts/R-0411/decision", { kind: "reject", why: "Hors norme." });
    for (const who of OUTSIDE) {
      const all = await list(who);
      const shown = (id: string) => all.find((r) => r.id === id)!;
      expect(shown("R-0409")).toMatchObject({ shown: "testing" }); // trials
      expect(shown("R-0411")).toMatchObject({ shown: "testing", decision: null, release: null, doneAt: null }); // rejected, not passed on yet
      expect(shown("R-0411").log.some((l) => l.key.startsWith("log.decision"))).toBe(false);
      expect(shown("R-0415").shown).toBe("check");
      expect(shown("R-0414")).toMatchObject({ shown: "distribute", qc: { result: "remarks" } });
      expect(shown("R-0413")).toMatchObject({ shown: "take", assigned: { to: ["A. Diop", "S. Fall"] } });
      // the screens' own rules read the answer as it is: nothing waits for a decision, as far as they know
      expect(evaluate(shown("R-0411")).state).toBe("testing");
    }
  });

  it("tells the decision once passed on: to the warehouse without its reason, to Purchasing with it", async () => {
    await (await lab.as("fhaddad")).post("/api/receipts/R-0411/decision", { kind: "concession", why: "Écart faible, lot nécessaire." });
    await lab.release();
    for (const who of ["ksow", "mndiaye"]) {
      const r = (await list(who)).find((x) => x.id === "R-0411")!;
      expect(r).toMatchObject({ shown: "concession", decision: { kind: "concession", why: "", by: "F. Haddad" }, release: { sent: true } });
      expect(JSON.stringify(r)).not.toContain("Écart faible");
      expect(r.log.find((l) => l.key === "log.decision.concession")!.args).toEqual({});
      // how far the result was outside the standard is a result: it stays inside the lab
      expect(r.decision).not.toHaveProperty("deviations");
    }
    const pur = (await list("rgueye")).find((x) => x.id === "R-0411")!;
    expect(pur).toMatchObject({ shown: "concession", decision: { kind: "concession", why: "Écart faible, lot nécessaire." } });
    expect(pur.log.find((l) => l.key === "log.decision.concession")!.args).toEqual({ why: "Écart faible, lot nécessaire." });
    expect(pur.results).toEqual({});
    expect(pur.decision).not.toHaveProperty("deviations");
    expect(JSON.stringify(pur)).not.toContain("Humidité");
    // the lab reads the decision with the size of what it accepted
    expect((await list("adiop")).find((x) => x.id === "R-0411")!.decision!.deviations).toEqual([{ test: "Humidité", unit: "%", value: "0.8", side: "max", limit: "0.5", by: 0.3, pct: 60 }]);
    // history: Purchasing reads the reason of every rejection and concession already passed on
    const closed = (await list("rgueye")).filter((r) => r.decision);
    expect(closed.length).toBeGreaterThan(3);
    expect(closed.every((r) => r.decision!.why.length > 0)).toBe(true);
  });

  it("gives each role the work lists the screens build from it", async () => {
    const qc = buildQueues(await list("mndiaye"), "qc", "M. Ndiaye");
    expect(qc.todo.map((r) => r.id)).toEqual(["R-0415"]);
    const wh = buildQueues(await list("ksow"), "wh", "K. Sow");
    expect(wh.other.map((r) => r.id).sort()).toEqual(["R-0409", "R-0410", "R-0411", "R-0412", "R-0413", "R-0414", "R-0415"]);
    expect(wh.done).toHaveLength(8);
    const chem = buildQueues(await list("sfall"), "chem", "S. Fall");
    expect(chem.todo.map((r) => r.id)).toEqual(["R-0413"]);
    const mgr = buildQueues(await list("fhaddad"), "mgr", "F. Haddad");
    // the manager decides, and distributes too (V3, p. 3)
    expect(mgr.todo.map((r) => r.id)).toEqual(["R-0414", "R-0411"]);
    const pur = buildQueues(await list("rgueye"), "pur", "R. Gueye");
    expect(pur.todo).toEqual([]);
    expect(pur.done).toHaveLength(43);
  });

  it("follows a renamed chemist: the sample is still theirs", async () => {
    const admin = await lab.as("fhaddad"), diop = await lab.as("adiop");
    const uid = (await diop.get("/api/auth/me")).body.user.uid;
    await admin.patch(`/api/accounts/${uid}`, { name: "Awa Diop" });
    const r = await diop.receipt("R-0412");
    expect(r.chemist).toBe("Awa Diop");
    expect((await diop.put("/api/receipts/R-0412/results/ss", { field: "lab", value: "0.4" })).status).toBe(200);
    expect((await diop.receipt("R-0413")).assigned!.to).toEqual(["Awa Diop", "S. Fall"]);
  });

  it("keeps formulas and new-product files inside the lab", async () => {
    for (const who of OUTSIDE) {
      const u = await lab.as(who);
      expect((await u.get("/api/developments")).body).toEqual([]);
      expect((await u.get("/api/projects")).body).toEqual([]);
      expect((await u.post("/api/projects", { name: "x", requester: "y", brief: "z" })).status).toBe(403);
    }
    expect((await (await lab.as("sfall")).get("/api/developments")).body).toHaveLength(2);
  });

  it("delivers each alert to its role or its person, and remembers who has read it", async () => {
    const mgr = await lab.as("fhaddad");
    const mine = (await mgr.get<Notice[]>("/api/notices")).body;
    expect(mine).toMatchObject([{ kind: "fail", rid: "R-0411", read: false, args: { test: "Humidité", value: "0.8" } }]);
    expect((await (await lab.as("ksow")).get<Notice[]>("/api/notices")).body).toEqual([]);
    // someone else cannot mark it read for the manager
    await (await lab.as("ksow")).post(`/api/notices/${mine[0].id}/read`);
    expect((await mgr.get<Notice[]>("/api/notices")).body[0].read).toBe(false);
    await mgr.post(`/api/notices/${mine[0].id}/read`);
    expect((await mgr.get<Notice[]>("/api/notices")).body[0].read).toBe(true);
    // the sample given to two chemists alerts both, and not the third
    expect((await (await lab.as("sfall")).get<Notice[]>("/api/notices")).body.map((n) => n.rid)).toEqual(["R-0413"]);
    expect((await (await lab.as("nkane")).get<Notice[]>("/api/notices")).body).toEqual([]);
  });
});
