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
    const r = await api.registerReceipt(wh, { materialId: "citric", supplierId: "sahel", qty: "7 500", unit: "kg", lot: "SI-2611-01", order: "", prodDate: "", expDate: "", obs: "", coa: "" });
    expect(r.id).toBe("R-0416");
    expect(r.tests).toHaveLength(4);
    expect(evaluate(r).state).toBe("check");
    expect((await api.listNotices("qc")).some((n) => n.rid === r.id && n.kind === "check")).toBe(true);

    await api.checkQuality(qc, r.id, { result: "remarks", notes: "Un sac déchiré", samples: 3 });
    expect(await state(api, r.id)).toBe("distribute");
    expect((await api.listNotices("mgr")).some((n) => n.rid === r.id && n.kind === "remarks")).toBe(true);

    await api.assignSample(dep, r.id, chem.name);
    expect(await state(api, r.id)).toBe("take");
    expect((await api.listNotices("chem")).some((n) => n.rid === r.id && n.kind === "assigned")).toBe(true);

    const taken = await api.takeSample(chem, r.id, "5A");
    expect(evaluate(taken).state).toBe("testing");
    expect(taken.log.map((l) => l.key)).toEqual(["log.registered", "log.checkedRemarks", "log.assigned", "log.taken"]);
  });

  it("lets only the right role act at each stage", async () => {
    const { api } = setup();
    const input = { materialId: "citric", supplierId: "sahel", qty: "1", unit: "kg", lot: "X", order: "", prodDate: "", expDate: "", obs: "", coa: "" };
    await expect(api.registerReceipt(chem, input)).rejects.toBeInstanceOf(ApiError);
    await expect(api.checkQuality(wh, "R-0415", { result: "ok", notes: "", samples: 2 })).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.assignSample(chem, "R-0414", chem.name)).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.decide(chem, "R-0411", "reject", "x")).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.checkQuality(qc, "R-0415", { result: "remarks", notes: " ", samples: 2 })).rejects.toMatchObject({ code: "invalid" });
  });

  it("gives each role its own list", async () => {
    const { api } = setup();
    const all = await api.listReceipts();
    expect(buildQueues(all, "qc", qc.name).todo.map((r) => r.id)).toEqual(["R-0415"]);
    expect(buildQueues(all, "dep", dep.name).todo.map((r) => r.id)).toEqual(["R-0414"]);
    expect(buildQueues(all, "chem", chem.name).todo.map((r) => r.id).sort()).toEqual(["R-0410", "R-0412", "R-0413"]);
    expect(buildQueues(all, "mgr", mgr.name).todo.map((r) => r.id)).toEqual(["R-0411"]);
    expect(buildQueues(all, "wh", wh.name).todo).toEqual([]);
    expect(waitingCounts("chem", chem.name, all, await api.listDevelopments(), await api.listProjects())).toEqual({ raw: 3, existing: 1, new: 1 });
  });
});

describe("results and decisions", () => {
  it("accepts when every test conforms, tells the warehouse after a delay, and allows undo before that", async () => {
    const { api, tick } = setup();
    for (const [id, v] of [["asp", "ok"], ["pur", "99,7"], ["dens", "1.2620"]] as const) await api.setResult(chem, "R-0410", id, "lab", v);
    const out = await api.setResult(chem, "R-0410", "ph", "lab", "6.1");
    expect(out).toMatchObject({ before: "testing", after: "accepted" });
    expect(await api.canUndo(chem, "R-0410")).toBe(true);
    // only the person who did the step can take it back
    expect(await api.canUndo(mgr, "R-0410")).toBe(false);
    await expect(api.undo(dep, "R-0410")).rejects.toMatchObject({ code: "forbidden" });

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
    await expect(api.undo(dep, "R-0411")).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.undo(chem, "R-0411")).rejects.toMatchObject({ code: "forbidden" });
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
    const r = await api.registerReceipt(wh, { materialId: "lime", supplierId: "lumen", qty: "100", unit: "kg", lot: "LA-NEW", order: "", prodDate: "", expDate: "", obs: "", coa: "" });
    const lime = (await api.listMaterials()).find((m) => m.id === "lime")!;
    await api.saveMaterial(mgr, { ...lime, stab: false });
    await api.checkQuality(qc, r.id, { result: "ok", notes: "", samples: 1 });
    await api.assignSample(dep, r.id, chem.name);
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
    await expect(api.takeSample(other, "R-0413", "")).rejects.toMatchObject({ code: "forbidden" });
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
});
