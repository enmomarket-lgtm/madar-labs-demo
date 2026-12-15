import { describe, expect, it } from "vitest";
import { buildQueues, waitingCounts } from "@/domain/queues";
import { evaluate } from "@/domain/rules";
import { ApiError } from "./lab-api";
import { createMockApi } from "./mock-api";
import { PEOPLE } from "./seed";

const { wh, qc, dep, chem, mgr } = PEOPLE;

/** A fixed afternoon, so the seeded "morning" deliveries are in the past. */
function setup() {
  let clock = new Date(2026, 10, 30, 15, 0, 0).getTime();
  const api = createMockApi({ now: () => clock, releaseDelay: 10_000 });
  return { api, tick: (ms: number) => { clock += ms; } };
}
const state = async (api: ReturnType<typeof setup>["api"], id: string) => evaluate((await api.listReceipts()).find((r) => r.id === id)!).state;

describe("the six stages", () => {
  it("takes a delivery from the warehouse to the bench, one role at a time", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(wh, { materialId: "citric", supplierId: "sahel", qty: "7 500", unit: "kg", lot: "SI-2611-01", order: "", prodDate: "", expDate: "", obs: "", coa: "", kind: "delivery" as const, application: "" });
    expect(r.id).toBe("R-0416");
    expect(r.tests).toHaveLength(4);
    expect(evaluate(r).state).toBe("check");
    expect((await api.listNotices("qc")).some((n) => n.rid === r.id && n.kind === "check")).toBe(true);

    await api.checkQuality(qc, r.id, { result: "remarks", notes: "Un sac déchiré", samples: 3 });
    expect(await state(api, r.id)).toBe("distribute");
    expect((await api.listNotices("mgr")).some((n) => n.rid === r.id && n.kind === "remarks")).toBe(true);

    await api.assignSample(dep, r.id, [chem.name]);
    expect(await state(api, r.id)).toBe("take");
    expect((await api.listNotices("chem")).some((n) => n.rid === r.id && n.kind === "assigned")).toBe(true);

    const taken = await api.takeSample(chem, r.id, "5A");
    expect(evaluate(taken).state).toBe("testing");
    expect(taken.log.map((l) => l.key)).toEqual(["log.registered", "log.checkedRemarks", "log.assigned", "log.taken"]);
  });

  it("lets only the right role act at each stage", async () => {
    const { api } = setup();
    const input = { materialId: "citric", supplierId: "sahel", qty: "1", unit: "kg", lot: "X", order: "", prodDate: "", expDate: "", obs: "", coa: "", kind: "delivery" as const, application: "" };
    await expect(api.registerReceipt(chem, input)).rejects.toBeInstanceOf(ApiError);
    await expect(api.checkQuality(wh, "R-0415", { result: "ok", notes: "", samples: 2 })).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.assignSample(chem, "R-0414", [chem.name])).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.decide(chem, "R-0411", "reject", "x")).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.checkQuality(qc, "R-0415", { result: "remarks", notes: " ", samples: 2 })).rejects.toMatchObject({ code: "invalid" });
  });

  it("gives each role its own list", async () => {
    const { api } = setup();
    const all = await api.listReceipts();
    expect(buildQueues(all, "qc", qc.name).todo.map((r) => r.id)).toEqual(["R-0415"]);
    expect(buildQueues(all, "dep", dep.name).todo.map((r) => r.id)).toEqual(["R-0414"]);
    expect(buildQueues(all, "chem", chem.name).todo.map((r) => r.id).sort()).toEqual(["R-0410", "R-0412", "R-0413"]);
    // the manager decides, and distributes too (V3, p. 3)
    expect(buildQueues(all, "mgr", mgr.name).todo.map((r) => r.id)).toEqual(["R-0414", "R-0411"]);
    expect(buildQueues(all, "wh", wh.name).todo).toEqual([]);
    expect(waitingCounts("chem", chem.name, all, await api.listDevelopments(), await api.listProjects())).toEqual({ raw: 3, existing: 1, new: 1 });
  });
});

describe("client review of 1 December", () => {
  const fall = { ...chem, name: "S. Fall" }, kane = { ...chem, name: "N. Kane" };

  it("lets the lab manager register a sample, and keeps where it will be used", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(mgr, { materialId: "glyc", supplierId: "sahel", qty: "0,5", unit: "kg", lot: "ECH-01", order: "", prodDate: "", expDate: "", obs: "", coa: "", kind: "sample", application: "  Usine du Mali " });
    expect(r).toMatchObject({ kind: "sample", application: "Usine du Mali", registeredBy: mgr.name });
    expect(evaluate(r).state).toBe("check");
    // the warehouse still registers deliveries; the other roles do not register
    const input = { materialId: "glyc", supplierId: "sahel", qty: "1", unit: "kg", lot: "X", order: "", prodDate: "", expDate: "", obs: "", coa: "", kind: "delivery" as const, application: "" };
    expect((await api.registerReceipt(wh, input)).kind).toBe("delivery");
    for (const who of [qc, dep, chem]) await expect(api.registerReceipt(who, input)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("gives a sample to several chemists, by the manager or the deputy", async () => {
    const { api } = setup();
    await expect(api.assignSample(mgr, "R-0414", [])).rejects.toMatchObject({ code: "invalid" });
    const r = await api.assignSample(mgr, "R-0414", ["S. Fall", "A. Diop", "S. Fall", "Nobody"]);
    expect(r.assigned?.to).toEqual(["S. Fall", "A. Diop"]);
    expect(r.chemist).toBe("");
    expect((await api.listNotices("chem")).some((n) => n.rid === "R-0414" && n.kind === "assigned")).toBe(true);
    expect(buildQueues(await api.listReceipts(), "chem", chem.name).todo.map((x) => x.id)).toContain("R-0414");
  });

  it("shows a colleague's sample to the whole team; whoever takes it enters its results", async () => {
    const { api } = setup();
    await api.assignSample(dep, "R-0414", ["S. Fall"]);
    const queues = buildQueues(await api.listReceipts(), "chem", chem.name);
    expect(queues.todo.map((x) => x.id)).not.toContain("R-0414");
    expect(queues.other.map((x) => x.id)).toContain("R-0414");

    const taken = await api.takeSample(chem, "R-0414", "");
    expect(taken.chemist).toBe(chem.name);
    expect(taken.log.at(-1)).toMatchObject({ key: "log.takenFor", who: chem.name, args: { to: "S. Fall" } });
    expect(buildQueues(await api.listReceipts(), "chem", chem.name).todo.map((x) => x.id)).toContain("R-0414");
    // it is now his: the colleague it was first given to cannot write on it, and nobody takes it twice
    await expect(api.setResult(fall, "R-0414", "klett", "lab", "30")).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.takeSample(kane, "R-0414", "")).rejects.toMatchObject({ code: "invalid" });
    expect((await api.setResult(chem, "R-0414", "klett", "lab", "30")).receipt.results.klett.lab).toBe("30");
  });

  it("does not let whoever gave a sample out take that back once a chemist has taken it", async () => {
    const { api } = setup();
    await api.assignSample(dep, "R-0414", ["S. Fall"]);
    expect(await api.canUndo(dep, "R-0414")).toBe(true);
    await api.takeSample(chem, "R-0414", "");
    expect(await api.canUndo(dep, "R-0414")).toBe(false);
    await expect(api.undo(dep, "R-0414")).rejects.toMatchObject({ code: "nothing_to_undo" });
    expect((await api.listReceipts()).find((r) => r.id === "R-0414")!.chemist).toBe(chem.name);
  });

  it("tells Purchasing the reason of a rejection or a concession", async () => {
    const { api, tick } = setup();
    await api.decide(mgr, "R-0411", "concession", "Écart faible");
    tick(10_001);
    const sent = (await api.listReceipts()).find((r) => r.id === "R-0411")!;
    expect(sent.release?.sent).toBe(true);
    expect(sent.log.at(-1)?.key).toBe("log.informedWhy");
  });
});

describe("results and decisions", () => {
  it("does not let a chemist clear a failure by correcting it: the lab manager confirms the correction", async () => {
    const { api } = setup();
    for (const [id, v] of [["asp", "ok"], ["pur", "99,7"], ["dens", "1.2620"]] as const) await api.setResult(chem, "R-0410", id, "lab", v);
    expect(await api.setResult(chem, "R-0410", "ph", "lab", "14")).toMatchObject({ after: "decision", becameFail: true });
    expect(await api.setResult(chem, "R-0410", "ph", "lab", "6.1")).toMatchObject({ after: "decision", corrected: true });
    await expect(api.confirmCorrection(chem, "R-0410")).rejects.toMatchObject({ code: "forbidden" });
    const ok = await api.confirmCorrection(mgr, "R-0410");
    expect(evaluate(ok).state).toBe("accepted");
    expect(ok.results.ph.corrected).toMatchObject([{ from: "14", ok: { by: mgr.name } }]);
    expect(ok.log.map((l) => l.key)).toContain("log.correctionOk");
    expect(await api.canUndo(mgr, "R-0410")).toBe(true);
  });

  it("accepts when every test conforms, tells the warehouse after a delay, and allows undo before that", async () => {
    const { api, tick } = setup();
    for (const [id, v] of [["asp", "ok"], ["pur", "99,7"], ["dens", "1.2620"]] as const) await api.setResult(chem, "R-0410", id, "lab", v);
    const out = await api.setResult(chem, "R-0410", "ph", "lab", "6.1");
    expect(out).toMatchObject({ before: "testing", after: "accepted" });
    expect(await api.canUndo(chem, "R-0410")).toBe(true);
    // only the person who did the step can take it back
    expect(await api.canUndo(mgr, "R-0410")).toBe(false);
    await expect(api.undo(dep, "R-0410")).rejects.toMatchObject({ code: "nothing_to_undo" });

    const undone = await api.undo(chem, "R-0410");
    expect(evaluate(undone).state).toBe("testing");

    await api.setResult(chem, "R-0410", "ph", "lab", "6.1");
    tick(10_001);
    const sent = (await api.listReceipts()).find((r) => r.id === "R-0410")!;
    expect(sent.release?.sent).toBe(true);
    expect(sent.log.at(-1)?.key).toBe("log.informed");
    await expect(api.setResult(chem, "R-0410", "ph", "lab", "6.2")).rejects.toMatchObject({ code: "invalid" });
    await expect(api.undo(chem, "R-0410")).rejects.toMatchObject({ code: "nothing_to_undo" });
  });

  it("keeps entry open after a failure, alerts the manager, and keeps both values of a correction", async () => {
    const { api } = setup();
    const fail = await api.setResult(chem, "R-0412", "ss", "lab", "1.8");
    expect(fail).toMatchObject({ after: "testing", becameFail: true });
    expect((await api.listNotices("mgr")).some((n) => n.rid === "R-0412" && n.kind === "fail")).toBe(true);

    const fixed = await api.setResult(chem, "R-0412", "ss", "lab", "1.2");
    expect(fixed.corrected).toBe(true);
    expect(fixed.receipt.results.ss.corrected[0].from).toBe("1.8");
    const notices = await api.listNotices("mgr");
    expect(notices.some((n) => n.rid === "R-0412" && n.kind === "corrected")).toBe(true);
    expect(notices.some((n) => n.rid === "R-0412" && n.kind === "fail")).toBe(false);
  });

  it("asks the manager for a reason, keeps earlier rounds, and tells the chemist to test again", async () => {
    const { api } = setup();
    await expect(api.decide(mgr, "R-0411", "concession", "  ")).rejects.toMatchObject({ code: "invalid" });
    const again = await api.decide(mgr, "R-0411", "retest", "");
    expect(evaluate(again).state).toBe("testing");
    expect(again.rounds[0].results.hum.lab).toBe("0.8");
    expect((await api.listNotices("chem")).some((n) => n.rid === "R-0411" && n.kind === "retest")).toBe(true);
  });

  it("does not accept a material with extra trials before they finish", async () => {
    const { api } = setup();
    const r = (await api.listReceipts()).find((x) => x.id === "R-0409")!;
    expect(evaluate(r).state).toBe("trials");
    const extras = { ...r.extras!, prod: { dept: "Atelier poudres", qty: "50 kg", obs: "", verdict: "ok" as const }, stab: { ...r.extras!.stab!, rows: r.extras!.stab!.rows.map((x) => ({ ...x, after: "Inchangé", verdict: "ok" as const })) } };
    await api.saveTrials(chem, r.id, extras);
    expect(evaluate(await api.finishTrials(chem, r.id)).state).toBe("accepted");
  });
});

describe("undo", () => {
  it("lets only the manager who decided take a rejection back, and not after the deadline", async () => {
    const { api, tick } = setup();
    await api.decide(mgr, "R-0411", "reject", "Humidité trop élevée");
    await expect(api.undo(dep, "R-0411")).rejects.toMatchObject({ code: "nothing_to_undo" });
    await expect(api.undo(chem, "R-0411")).rejects.toMatchObject({ code: "nothing_to_undo" });
    expect(evaluate(await api.undo(mgr, "R-0411")).state).toBe("decision");

    await api.decide(mgr, "R-0411", "reject", "Humidité trop élevée");
    tick(10_001); // nobody has looked at the list since: the deadline still holds
    await expect(api.undo(mgr, "R-0411")).rejects.toMatchObject({ code: "nothing_to_undo" });
  });

  it("puts back only the alerts of that receipt", async () => {
    const { api } = setup();
    await api.checkQuality(qc, "R-0415", { result: "ok", notes: "", samples: 2 });
    await api.setResult(chem, "R-0412", "ss", "lab", "1.8"); // an alert about another receipt, raised in between
    await api.undo(qc, "R-0415");
    expect((await api.listNotices("mgr")).some((n) => n.rid === "R-0412" && n.kind === "fail")).toBe(true);
    expect((await api.listNotices("dep")).some((n) => n.rid === "R-0415")).toBe(false);
    expect((await api.listNotices("qc")).some((n) => n.rid === "R-0415" && n.kind === "check")).toBe(true);
  });
});

describe("standards", () => {
  it("keeps the extra trials a material needed when the delivery was registered", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(wh, { materialId: "lime", supplierId: "lumen", qty: "100", unit: "kg", lot: "LA-NEW", order: "", prodDate: "", expDate: "", obs: "", coa: "", kind: "delivery" as const, application: "" });
    const lime = (await api.listMaterials()).find((m) => m.id === "lime")!;
    await api.saveMaterial(mgr, { ...lime, stab: false });
    await api.checkQuality(qc, r.id, { result: "ok", notes: "", samples: 1 });
    await api.assignSample(dep, r.id, [chem.name]);
    await api.takeSample(chem, r.id, "");
    await api.setResult(chem, r.id, "asp", "lab", "ok");
    await api.setResult(chem, r.id, "dens", "lab", "0.88");
    const out = await api.setResult(chem, r.id, "ri", "lab", "1.470");
    expect(out.after).toBe("trials");
  });

  it("refuses another chemist's sample", async () => {
    const { api } = setup();
    const other = { ...chem, name: "S. Fall" };
    await expect(api.setResult(other, "R-0412", "ss", "lab", "1.1")).rejects.toMatchObject({ code: "forbidden" });
    // only chemists receive samples
    await expect(api.takeSample(dep, "R-0413", "")).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.finishTrials(mgr, "R-0409")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("copies the standard into each receipt, so later edits do not change old receipts", async () => {
    const { api } = setup();
    const citric = (await api.listMaterials()).find((m) => m.id === "citric")!;
    citric.tests.find((t) => t.id === "hum")!.max = 1;
    await expect(api.saveMaterial(chem, citric)).rejects.toMatchObject({ code: "forbidden" });
    await api.saveMaterial(mgr, citric);
    const old = (await api.listReceipts()).find((r) => r.id === "R-0411")!;
    expect(old.tests.find((t) => t.id === "hum")!.max).toBe(0.5);
  });

  it("keeps data between visits on the same day", async () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const now = () => new Date(2026, 10, 30, 15, 0, 0).getTime();
    await createMockApi({ storage, now }).setResult(chem, "R-0412", "ss", "lab", "1.1");
    const second = createMockApi({ storage, now });
    expect((await second.listReceipts()).find((r) => r.id === "R-0412")!.results.ss.lab).toBe("1.1");
  });

  it("ignores data kept by the version before the review, where a sample had one chemist only", async () => {
    const now = () => new Date(2026, 10, 30, 15, 0, 0).getTime();
    const old = { day: new Date(now()).toDateString(), db: { receipts: [{ id: "R-0413", assigned: { to: "A. Diop", by: "O. Mansour", at: 0 } }], materials: [], suppliers: [], notifications: [], developments: [], projects: [] } };
    const mem = new Map<string, string>([["madar-labs-db-v1", JSON.stringify(old)]]);
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const receipts = await createMockApi({ storage, now }).listReceipts();
    expect(receipts.length).toBeGreaterThan(1);
    expect(receipts.find((r) => r.id === "R-0413")!.assigned!.to).toEqual(["A. Diop", "S. Fall"]);
  });
});

describe("opening a file for an existing product", () => {
  const opening = {
    name: "Lessive liquide lavande", base: "Lessive liquide lavande, formule en production", owner: "N. Kane", note: "Objectif : coût matière −5 %.",
    parts: { "Eau déminéralisée": 70, "LABS": 12, "Savon": 8, "Enzymes": 2.5, "Parfum": 0.5, "Divers": 7 }, results: { "pH": "8.2", "Aspect": "" },
  };

  it("lets the lab manager or the deputy open one for a chemist, from the formula in production, and puts it on that chemist's home", async () => {
    const { api } = setup();
    const d = await api.createDevelopment(mgr, opening);
    expect(d).toMatchObject({ id: "DEV-015", owner: "N. Kane", status: "testing", versions: [{ code: "V00", parts: opening.parts, results: opening.results }] });
    expect((await api.createDevelopment(dep, { ...opening, owner: "S. Fall" })).id).toBe("DEV-016");
    const files = await api.listDevelopments();
    expect(files.map((x) => x.id).slice(0, 2)).toEqual(["DEV-016", "DEV-015"]);
    expect(waitingCounts("chem", "N. Kane", [], files, []).existing).toBe(1);
  });

  it("refuses anyone else, a name outside the team, and a formula that does not add up to 100 %", async () => {
    const { api } = setup();
    for (const who of [chem, wh, qc, PEOPLE.pur]) await expect(api.createDevelopment(who, opening)).rejects.toMatchObject({ code: "forbidden" });
    for (const wrong of [{ owner: "F. Haddad" }, { parts: { ...opening.parts, Divers: 6 } }, { parts: {} }, { results: {} }, { name: " " }])
      await expect(api.createDevelopment(mgr, { ...opening, ...wrong })).rejects.toBeInstanceOf(ApiError);
    expect((await api.listDevelopments()).map((x) => x.id)).toEqual(["DEV-014", "DEV-013"]);
  });
});
