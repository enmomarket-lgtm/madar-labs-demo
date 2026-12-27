import { describe, expect, it } from "vitest";
import { buildQueues, sortQueue, waitingCounts } from "@/domain/queues";
import { analysts, evaluate, seriesOf } from "@/domain/rules";
import type { TestSpec } from "@/domain/types";
import { ApiError, type QcInput, type RegisterInput, type SampleInput } from "./lab-api";
import { createMockApi } from "./mock-api";
import { PEOPLE } from "./seed";

const { wh, qc, dep, chem, mgr } = PEOPLE;

/** A fixed afternoon, so the seeded "morning" deliveries are in the past. */
function setup() {
  let clock = new Date(2026, 10, 30, 15, 0, 0).getTime();
  const api = createMockApi({ now: () => clock, releaseDelay: 10_000 });
  return { api, tick: (ms: number) => { clock += ms; } };
}
/** A delivery of citric acid from a known supplier; a test changes what it is about. */
const delivery = (d: Partial<RegisterInput> = {}): RegisterInput => ({
  materialId: "citric", supplierId: "sahel", name: "", details: "", supplier: "", trade: "", maker: "", origin: "", qty: "1", unit: "kg", order: "", prodDate: "", expDate: "", obs: "", coa: "", application: "", ...d,
});
/** A quality check where everything is in order, with these lots. */
const inOrder = (lots: string[] = ["L-1"], d: Partial<QcInput> = {}): QcInput => ({ quantity: true, packaging: true, prodDates: true, expDates: true, notes: "", samples: 2, lots: lots.map((lot) => ({ lot, prodDate: "", expDate: "" })), ...d });
const state = async (api: ReturnType<typeof setup>["api"], id: string) => evaluate((await api.listReceipts(mgr)).find((r) => r.id === id)!).state;

describe("the six stages", () => {
  it("takes a delivery from the warehouse to the bench, one role at a time", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(wh, delivery({ qty: "7 500" }));
    expect(r.id).toBe("R-0418");
    expect(r.tests).toHaveLength(4);
    expect(evaluate(r).state).toBe("check");
    expect((await api.listNotices("qc")).some((n) => n.rid === r.id && n.kind === "check")).toBe(true);

    await api.checkQuality(qc, r.id, inOrder(["SI-2611-01"], { packaging: false, notes: "Un sac déchiré", samples: 3 }));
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
    await expect(api.registerReceipt(chem, delivery())).rejects.toBeInstanceOf(ApiError);
    await expect(api.checkQuality(wh, "R-0415", inOrder())).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.assignSample(chem, "R-0414", [chem.name])).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.decide(chem, "R-0411", "reject", "x")).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.checkQuality(qc, "R-0415", inOrder(["X"], { expDates: false, notes: " " }))).rejects.toMatchObject({ code: "invalid" });
  });

  it("gives each role its own list", async () => {
    const { api } = setup();
    const all = await api.listReceipts(mgr);
    expect(buildQueues(all, "qc", qc.name).todo.map((r) => r.id).sort()).toEqual(["R-0415", "R-0416"]);
    expect(buildQueues(all, "dep", dep.name).todo.map((r) => r.id).sort()).toEqual(["R-0414", "R-0417-1"]);
    expect(buildQueues(all, "chem", chem.name).todo.map((r) => r.id).sort()).toEqual(["R-0409", "R-0410", "R-0412", "R-0413"]);
    expect(buildQueues(all, "mgr", mgr.name).todo.map((r) => r.id).sort()).toEqual(["ECH-013", "R-0411", "R-0416", "R-0417-1"]);
    expect(buildQueues(all, "wh", wh.name).todo).toEqual([]);
    expect(waitingCounts("chem", chem.name, all, await api.listDevelopments(), await api.listProjects())).toEqual({ raw: 4, existing: 1, new: 1 });
  });
});

describe("client review of 1 December", () => {
  const kane = { ...chem, name: "N. Kane" };

  it("lets the lab manager register a delivery, and keeps where it will be used", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(mgr, delivery({ materialId: "glyc", qty: "0,5", application: "  Usine du Mali " }));
    expect(r).toMatchObject({ application: "Usine du Mali", registeredBy: mgr.name });
    expect(evaluate(r).state).toBe("check");
    // the warehouse still registers deliveries; the other roles do not register
    const input = delivery({ materialId: "glyc" });
    expect((await api.registerReceipt(wh, input)).registeredBy).toBe(wh.name);
    for (const who of [qc, dep, chem]) await expect(api.registerReceipt(who, input)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("gives a sample to several chemists, by the manager or the deputy", async () => {
    const { api } = setup();
    await expect(api.assignSample(mgr, "R-0414", [])).rejects.toMatchObject({ code: "invalid" });
    const r = await api.assignSample(mgr, "R-0414", ["S. Fall", "A. Diop", "S. Fall", "Nobody"]);
    expect(r.assigned?.to).toEqual(["S. Fall", "A. Diop"]);
    expect(r.chemist).toBe("");
    expect((await api.listNotices("chem")).some((n) => n.rid === "R-0414" && n.kind === "assigned")).toBe(true);
    expect(buildQueues(await api.listReceipts(mgr), "chem", chem.name).todo.map((x) => x.id)).toContain("R-0414");
  });

  it("shows a colleague's sample to the whole team, and any chemist can take it", async () => {
    const { api } = setup();
    await api.assignSample(dep, "R-0414", ["S. Fall"]);
    const queues = buildQueues(await api.listReceipts(mgr), "chem", chem.name);
    expect(queues.todo.map((x) => x.id)).not.toContain("R-0414");
    expect(queues.other.map((x) => x.id)).toContain("R-0414");

    const taken = await api.takeSample(chem, "R-0414", "");
    expect(taken.chemist).toBe(chem.name);
    expect(taken.log.at(-1)).toMatchObject({ key: "log.takenFor", who: chem.name, args: { to: "S. Fall" } });
    expect(buildQueues(await api.listReceipts(mgr), "chem", chem.name).todo.map((x) => x.id)).toContain("R-0414");
    // nobody takes it twice
    await expect(api.takeSample(kane, "R-0414", "")).rejects.toMatchObject({ code: "invalid" });
    expect((await api.setResult(chem, "R-0414", "klett", "lab", "30")).receipt.results.klett.lab).toBe("30");
  });

  it("does not let whoever gave a sample out take that back once a chemist has taken it", async () => {
    const { api } = setup();
    await api.assignSample(dep, "R-0414", ["S. Fall"]);
    expect(await api.canUndo(dep, "R-0414")).toBe(true);
    await api.takeSample(chem, "R-0414", "");
    expect(await api.canUndo(dep, "R-0414")).toBe(false);
    // the last step is now the chemist's, and only his to take back
    await expect(api.undo(dep, "R-0414")).rejects.toMatchObject({ code: "forbidden" });
    expect((await api.listReceipts(mgr)).find((r) => r.id === "R-0414")!.chemist).toBe(chem.name);
  });

  it("tells Purchasing the reason of a rejection or a concession", async () => {
    const { api, tick } = setup();
    await api.decide(mgr, "R-0411", "concession", "Écart faible");
    tick(10_001);
    const sent = (await api.listReceipts(mgr)).find((r) => r.id === "R-0411")!;
    expect(sent.release?.sent).toBe(true);
    expect(sent.log.at(-1)?.key).toBe("log.informedWhy");
  });
});

describe("results and decisions", () => {
  it("accepts only once the certificate is approved, tells the warehouse after a delay, and allows undo before that", async () => {
    const { api, tick } = setup();
    for (const [id, v] of [["asp", "ok"], ["pur", "99,7"], ["dens", "1.2620"]] as const) await api.setResult(chem, "R-0410", id, "lab", v);
    const out = await api.setResult(chem, "R-0410", "ph", "lab", "6.1");
    expect(out).toMatchObject({ before: "testing", after: "approval" });
    for (const id of ["mgr", "dep"] as const) expect((await api.listNotices(id)).some((n) => n.rid === "R-0410" && n.kind === "approval")).toBe(true);
    tick(60_000); // however long it waits, nobody is told before the approval
    expect((await api.listReceipts(mgr)).find((r) => r.id === "R-0410")!.release).toBeNull();
    expect((await api.listNotices("wh")).some((n) => n.rid === "R-0410")).toBe(false);

    for (const who of [chem, qc, wh]) await expect(api.approve(who, "R-0410")).rejects.toMatchObject({ code: "forbidden" });
    expect(evaluate(await api.approve(dep, "R-0410"))).toMatchObject({ state: "accepted" });
    expect(await api.canUndo(dep, "R-0410")).toBe(true);
    // only the person who did the step can take it back
    expect(await api.canUndo(mgr, "R-0410")).toBe(false);
    await expect(api.undo(chem, "R-0410")).rejects.toMatchObject({ code: "forbidden" });

    expect(evaluate(await api.undo(dep, "R-0410")).state).toBe("approval");
    // until it is approved, the chemist can still correct a value
    expect((await api.setResult(chem, "R-0410", "ph", "lab", "6.2")).after).toBe("approval");

    expect((await api.approve(mgr, "R-0410")).approved?.by).toBe(mgr.name);
    tick(10_001);
    const sent = (await api.listReceipts(mgr)).find((r) => r.id === "R-0410")!;
    expect(sent.release?.sent).toBe(true);
    expect(sent.log.at(-1)?.key).toBe("log.informed");
    expect((await api.listNotices("wh")).some((n) => n.rid === "R-0410" && n.kind === "whAccepted")).toBe(true);
    await expect(api.setResult(chem, "R-0410", "ph", "lab", "6.3")).rejects.toMatchObject({ code: "invalid" });
    await expect(api.undo(mgr, "R-0410")).rejects.toMatchObject({ code: "nothing_to_undo" });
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
    const r = (await api.listReceipts(mgr)).find((x) => x.id === "R-0409")!;
    expect(evaluate(r).state).toBe("trials");
    const extras = { ...r.extras!, prod: { dept: "Atelier poudres", qty: "50 kg", obs: "", verdict: "ok" as const }, stab: { ...r.extras!.stab!, rows: r.extras!.stab!.rows.map((x) => ({ ...x, after: "Inchangé", verdict: "ok" as const })) } };
    await api.saveTrials(chem, r.id, extras);
    expect(evaluate(await api.finishTrials(chem, r.id)).state).toBe("approval");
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
    await api.checkQuality(qc, "R-0415", inOrder());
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
    const r = await api.registerReceipt(wh, delivery({ materialId: "lime", supplierId: "lumen", qty: "100" }));
    const lime = (await api.listMaterials()).find((m) => m.id === "lime")!;
    await api.saveMaterial(mgr, { ...lime, stab: false });
    await api.checkQuality(qc, r.id, inOrder(["LA-NEW"]));
    await api.assignSample(dep, r.id, [chem.name]);
    await api.takeSample(chem, r.id, "");
    await api.setResult(chem, r.id, "asp", "lab", "ok");
    await api.setResult(chem, r.id, "dens", "lab", "0.88");
    const out = await api.setResult(chem, r.id, "ri", "lab", "1.470");
    expect(out.after).toBe("trials");
  });

  it("leaves the bench to the chemists", async () => {
    const { api } = setup();
    for (const who of [mgr, dep, qc, wh]) await expect(api.setResult(who, "R-0412", "ss", "lab", "1.1")).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.takeSample(dep, "R-0413", "")).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.finishTrials(mgr, "R-0409")).rejects.toMatchObject({ code: "forbidden" });
  });

  it("copies the standard into each receipt, so later edits do not change old receipts", async () => {
    const { api } = setup();
    const citric = (await api.listMaterials()).find((m) => m.id === "citric")!;
    citric.tests.find((t) => t.id === "hum")!.max = 1;
    await expect(api.saveMaterial(chem, citric)).rejects.toMatchObject({ code: "forbidden" });
    await api.saveMaterial(mgr, citric);
    const old = (await api.listReceipts(mgr)).find((r) => r.id === "R-0411")!;
    expect(old.tests.find((t) => t.id === "hum")!.max).toBe(0.5);
  });

  it("keeps data between visits on the same day", async () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const now = () => new Date(2026, 10, 30, 15, 0, 0).getTime();
    await createMockApi({ storage, now }).setResult(chem, "R-0412", "ss", "lab", "1.1");
    const second = createMockApi({ storage, now });
    expect((await second.listReceipts(mgr)).find((r) => r.id === "R-0412")!.results.ss.lab).toBe("1.1");
  });
});

describe("review of 15 December: the delivery", () => {
  const find = async (api: ReturnType<typeof setup>["api"], id: string) => (await api.listReceipts(mgr)).find((r) => r.id === id)!;

  it("tells the warehouse about a rejection, without the reason", async () => {
    const { api, tick } = setup();
    await api.decide(mgr, "R-0411", "reject", "Humidité trop élevée");
    expect((await api.listNotices("wh")).some((n) => n.rid === "R-0411")).toBe(false);
    tick(10_001);
    await api.listReceipts(wh);
    const told = (await api.listNotices("wh")).filter((n) => n.rid === "R-0411");
    expect(told.map((n) => n.kind)).toEqual(["whRejected"]);
    expect(JSON.stringify(told)).not.toContain("Humidité");
  });

  it("makes one record per lot, each with its own results, and puts the delivery back together on undo", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(wh, delivery({ maker: "Jungbunzlauer", origin: "Autriche", prodDate: "01/2026" }));
    expect(r).toMatchObject({ lot: "", maker: "Jungbunzlauer", origin: "Autriche" });
    const first = await api.checkQuality(qc, r.id, inOrder(["A-1", "A-2", "A-3"], { samples: 1 }));
    expect(first).toMatchObject({ id: `${r.id}-1`, delivery: r.id, lot: "A-1", lotNo: 1, lotCount: 3, samples: 3 });
    expect((await api.listReceipts(mgr)).filter((x) => x.delivery === r.id).map((x) => x.id)).toEqual([1, 2, 3].map((n) => `${r.id}-${n}`));

    await api.undo(qc, first.id);
    expect(await find(api, r.id)).toMatchObject({ lot: "", qc: null, lotCount: 1 });
    expect((await api.listReceipts(mgr)).filter((x) => x.delivery === r.id)).toHaveLength(1);

    await api.checkQuality(qc, r.id, inOrder(["A-1", "A-2"]));
    await api.assignSample(dep, `${r.id}-1`, [chem.name], true);
    expect(await state(api, `${r.id}-2`)).toBe("take");
    await api.takeSample(chem, `${r.id}-1`, "");
    await api.setResult(chem, `${r.id}-1`, "asp", "lab", "ok");
    expect((await find(api, `${r.id}-2`)).results.asp.lab).toBe("");
    expect(await state(api, `${r.id}-2`)).toBe("take");
  });

  it("needs a number for every lot, and not the same one twice", async () => {
    const { api } = setup();
    for (const lots of [[], [" "], ["A", "a"]]) await expect(api.checkQuality(qc, "R-0415", inOrder(lots))).rejects.toMatchObject({ code: "invalid" });
  });

  it("registers a material without a code, alerts the lab manager, and waits for the code before the distribution", async () => {
    const { api } = setup();
    await expect(api.registerReceipt(wh, delivery({ materialId: "", supplierId: "", name: "Bentonite" }))).rejects.toMatchObject({ code: "invalid" });
    const r = await api.registerReceipt(wh, delivery({ materialId: "", supplierId: "", name: " Bentonite ", details: "Sacs de 25 kg", supplier: "Nouveau Négoce", maker: "Argiles SA" }));
    expect(r).toMatchObject({ name: "Bentonite", materialId: "", details: "Sacs de 25 kg", newSupplier: true });
    expect((await api.listNotices("mgr")).filter((n) => n.rid === r.id).map((n) => n.kind).sort()).toEqual(["newSupplier", "uncoded"]);

    await api.checkQuality(qc, r.id, inOrder(["B-1", "B-2"]));
    expect(await state(api, `${r.id}-1`)).toBe("coding");
    await expect(api.assignSample(dep, `${r.id}-1`, [chem.name])).rejects.toMatchObject({ code: "invalid" });
    for (const who of [dep, chem, wh]) await expect(api.codeMaterial(who, `${r.id}-1`, "citric")).rejects.toMatchObject({ code: "forbidden" });

    const made = await api.createMaterial(mgr, { name: r.name, fromRecord: r.id, supplierId: r.supplierId, maker: r.maker });
    await expect(api.codeMaterial(mgr, `${r.id}-1`, made.id)).rejects.toMatchObject({ code: "invalid" }); // no tests yet
    await api.codeMaterial(mgr, `${r.id}-1`, "citric");
    // every lot of the delivery gets the code and its tests
    for (const n of [1, 2]) expect(await find(api, `${r.id}-${n}`)).toMatchObject({ materialId: "citric", tests: { length: 4 } });
    expect(await state(api, `${r.id}-2`)).toBe("distribute");
  });

  it("marks the first delivery of a supplier, and not the second", async () => {
    const { api } = setup();
    const uncoded = delivery({ materialId: "", supplierId: "", name: "Talc", supplier: "Nouveau Négoce" });
    expect((await api.registerReceipt(wh, uncoded)).newSupplier).toBe(true);
    expect((await api.registerReceipt(wh, { ...uncoded, supplier: " nouveau négoce " })).newSupplier).toBe(false);
  });

  it("ticks an arrival off Purchasing's list by itself, and leaves the rest", async () => {
    const { api } = setup();
    const open = async () => (await api.listExpected(wh)).filter((x) => !x.arrived).map((x) => x.order);
    const before = await open(), line = (await api.listExpected(wh)).find((x) => x.order === "BC-1199")!;
    expect(before).toContain("BC-1199");
    const r = await api.registerReceipt(wh, delivery({ materialId: line.materialId, supplierId: line.supplierId, order: "BC-1199" }));
    expect(await open()).toEqual(before.filter((x) => x !== "BC-1199"));
    expect((await api.listExpected(mgr)).find((x) => x.id === line.id)!.arrived?.delivery).toBe(r.id);
    for (const who of [qc, dep, chem]) await expect(api.listExpected(who)).rejects.toMatchObject({ code: "forbidden" });
    // the same weekly list loaded twice adds nothing the second time
    const row = { order: "BC-1300", name: "Talc", supplier: "Nouveau Négoce", maker: "", origin: "", qty: "2", unit: "t", due: 0 };
    expect(await api.importExpected(wh, [row])).toBe(1);
    expect(await api.importExpected(wh, [row])).toBe(0);
  });

  it("lets any chemist finish a colleague's sample, and keeps both names", async () => {
    const { api } = setup();
    const fall = { ...chem, name: "S. Fall" };
    const { receipt } = await api.setResult(fall, "R-0412", "ss", "lab", "1.1");
    expect(receipt.chemist).toBe(chem.name);
    expect(receipt.results.ss.by).toBe("S. Fall");
    expect(receipt.log.filter((l) => l.key === "log.continued")).toMatchObject([{ who: "S. Fall", args: { name: chem.name } }]);
    expect(analysts(receipt)).toContain("S. Fall");
  });

  it("tells the quality officer when the manager asks for a new sample, and keeps the first results", async () => {
    const { api } = setup();
    const r = await api.decide(mgr, "R-0411", "resample", "");
    for (const id of ["qc", "chem"] as const) expect((await api.listNotices(id)).some((n) => n.rid === "R-0411" && n.kind === "resample")).toBe(true);
    const [first, second] = seriesOf(r);
    expect(first).toMatchObject({ sample: 1, current: false });
    expect(first.at).toBeGreaterThan(0);
    expect(first.results.hum.lab).toBe("0.8");
    expect(second).toMatchObject({ sample: 2, test: 1, current: true, at: 0 });
  });

  it("takes a certificate at any stage, and an undo does not lose it", async () => {
    const { api } = setup();
    for (const id of ["R-0415", "R-0412", "R-0411"]) expect((await api.attachCoa(wh, id, "certificat.pdf")).coa).toBe("certificat.pdf");
    await api.assignSample(dep, "R-0414", [chem.name]);
    await api.attachCoa(qc, "R-0414", "certificat.pdf");
    expect(await api.undo(dep, "R-0414")).toMatchObject({ coa: "certificat.pdf", assigned: null });
  });

  it("takes remarks from production on an accepted delivery only", async () => {
    const { api } = setup();
    await expect(api.addRemark(mgr, "R-0412", "Mousse")).rejects.toMatchObject({ code: "invalid" });
    const r = await api.addRemark(mgr, "R-0408", " Mousse à froid ");
    expect(r.remarks.at(-1)).toMatchObject({ text: "Mousse à froid", by: mgr.name });
    await expect(api.addRemark(wh, "R-0408", "x")).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("review of 15 December: lab samples", () => {
  const sample: SampleInput = { kind: "raw" as const, name: "  Huile de baobab ", trade: "Baobab Or", source: " Salon de Dakar ", maker: "", origin: "Sénégal", qty: "0,5", unit: "L", coa: "", purpose: "new", note: " Pressée à froid. " };
  const ph: TestSpec = { id: "ph1", name: "pH", unit: "", type: "range", min: 5, max: 7, text: "" };
  const test = { way: "test" as const, tests: [ph], prod: false, stab: false };

  it("goes from the lab to the manager, through the bench, to the materials list, without the warehouse", async () => {
    const { api, tick } = setup();
    const wh0 = await api.listNotices("wh"), qc0 = await api.listNotices("qc");
    const s = await api.registerSample(chem, sample);
    expect(s).toMatchObject({ id: "ECH-014", kind: "sample", name: "Huile de baobab", source: "Salon de Dakar", obs: "Pressée à froid.", registeredBy: chem.name });
    expect(evaluate(s).state).toBe("triage");
    expect((await api.listNotices("mgr")).some((n) => n.rid === s.id && n.kind === "triage")).toBe(true);

    await expect(api.triageSample(dep, s.id, test)).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.triageSample(mgr, s.id, { ...test, tests: [] })).rejects.toMatchObject({ code: "invalid" });
    expect(evaluate(await api.triageSample(mgr, s.id, test)).state).toBe("distribute");
    await api.assignSample(dep, s.id, [chem.name]);
    await api.takeSample(chem, s.id, "");
    expect((await api.setResult(chem, s.id, "ph1", "lab", "6")).after).toBe("approval");
    await api.approve(dep, s.id);
    expect((await api.listMaterials()).some((m) => m.fromRecord === s.id)).toBe(false);
    tick(10_001);
    await api.listReceipts(mgr);
    const joined = (await api.listMaterials()).find((m) => m.fromRecord === s.id)!;
    expect(joined).toMatchObject({ name: "Huile de baobab", tests: [{ name: "pH" }] });
    expect(joined.sources[joined.suppliers[0]]).toEqual({ trade: "Baobab Or", maker: "", origin: "Sénégal" });
    expect(await api.listNotices("wh")).toEqual(wh0);
    expect(await api.listNotices("qc")).toEqual(qc0);
  });

  it("does not join the materials list when it is rejected", async () => {
    const { api, tick } = setup();
    const s = await api.registerSample(mgr, sample), before = (await api.listMaterials()).length;
    await api.triageSample(mgr, s.id, test);
    await api.assignSample(mgr, s.id, [chem.name]);
    await api.takeSample(chem, s.id, "");
    expect((await api.setResult(chem, s.id, "ph1", "lab", "9")).after).toBe("decision");
    await api.decide(mgr, s.id, "reject", "pH trop élevé");
    tick(10_001);
    expect((await api.listReceipts(mgr)).find((r) => r.id === s.id)!.log.at(-1)?.key).toBe("log.keptInLab");
    expect(await api.listMaterials()).toHaveLength(before);
  });

  it("can be kept in the library, and tested later", async () => {
    const { api } = setup();
    expect(evaluate(await api.triageSample(mgr, "ECH-013", { way: "library" })).state).toBe("library");
    expect(buildQueues(await api.listReceipts(mgr), "mgr", mgr.name).todo.map((r) => r.id)).not.toContain("ECH-013");
    expect(evaluate(await api.triageSample(mgr, "ECH-013", test)).state).toBe("distribute");
  });

  it("is the lab's own: the warehouse and the quality officer cannot read or change a sample", async () => {
    const { api } = setup();
    for (const who of [mgr, dep, chem]) {
      expect((await api.listReceipts(who)).filter((r) => r.kind === "sample")).toHaveLength(4);
      expect((await api.registerSample(who, sample)).registeredBy).toBe(who.name);
      await api.reset();
    }
    for (const who of [wh, qc]) {
      expect((await api.listReceipts(who)).filter((r) => r.kind === "sample")).toEqual([]);
      await expect(api.saveSample(who, "ECH-012", { note: "" })).rejects.toMatchObject({ code: "forbidden" });
      await expect(api.attachCoa(who, "ECH-012", "x.pdf")).rejects.toMatchObject({ code: "forbidden" });
    }
  });

  it("needs a name and a quantity, and nothing else", async () => {
    const { api } = setup();
    await expect(api.registerSample(chem, { ...sample, name: "  " })).rejects.toMatchObject({ code: "invalid" });
    await expect(api.registerSample(chem, { ...sample, qty: "a little" })).rejects.toMatchObject({ code: "invalid" });
    expect(await api.registerSample(chem, { name: "Argile blanche", kind: "raw", trade: "", source: "", maker: "", origin: "", qty: "200", unit: "g", coa: "", purpose: "later", note: "" })).toMatchObject({ source: "", obs: "" });
  });

  it("lets the lab change what a sample is for and its note, one at a time", async () => {
    const { api } = setup();
    expect(await api.saveSample(dep, "ECH-010", { purpose: "existing", note: " Pour le liquide vaisselle. " })).toMatchObject({ purpose: "existing", obs: "Pour le liquide vaisselle." });
    expect(await api.saveSample(chem, "ECH-010", { note: "Reste 0,5 L." })).toMatchObject({ purpose: "existing", obs: "Reste 0,5 L." });
    expect(await api.saveSample(chem, "ECH-010", { purpose: "new" })).toMatchObject({ purpose: "new", obs: "Reste 0,5 L." });
    await expect(api.saveSample(dep, "ECH-999", { purpose: "new" })).rejects.toMatchObject({ code: "not_found" });
    await expect(api.saveSample(dep, "R-0412", { purpose: "new" })).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("found by the review of these changes", () => {
  const sample = (d: Partial<SampleInput> = {}): SampleInput => ({ name: "Huile de baobab", kind: "raw", trade: "", source: "", maker: "", origin: "", qty: "1", unit: "mL", coa: "", purpose: "new", note: "", ...d });
  const spec: TestSpec = { id: "t1", name: "pH", type: "range", min: 5, max: 7, unit: "" } as TestSpec;
  const approveSample = async (api: ReturnType<typeof setup>["api"], d: Partial<SampleInput>) => {
    const r = await api.registerSample(mgr, sample(d));
    await api.triageSample(mgr, r.id, { way: "test", tests: [spec], prod: false, stab: false });
    await api.assignSample(dep, r.id, [chem.name]);
    await api.takeSample(chem, r.id, "");
    await api.setResult(chem, r.id, "t1", "lab", "6");
    await api.approve(mgr, r.id);
    return r.id;
  };

  it("has the alert and the new material ready even when nobody asked for the receipts first", async () => {
    const { api, tick } = setup();
    await api.decide(mgr, "R-0411", "reject", "Humidité");
    const id = await approveSample(api, { source: "Lumen Arômes" });
    tick(10_001);
    expect((await api.listNotices("wh")).some((n) => n.kind === "whRejected" && n.rid === "R-0411")).toBe(true);
    const other = setup(), sid = await approveSample(other.api, { source: "Lumen Arômes" });
    other.tick(10_001);
    expect((await other.api.listMaterials()).some((m) => m.fromRecord === sid)).toBe(true);
    expect(id).toBe(sid);
  });

  it("keeps the type of an approved sample", async () => {
    const { api, tick } = setup();
    const id = await approveSample(api, { kind: "perfume", source: "Lumen Arômes" });
    tick(10_001);
    expect((await api.listMaterials()).find((m) => m.fromRecord === id)).toMatchObject({ kind: "perfume", unit: "mL" });
  });

  it("lets the warehouse register a sample, which then belongs to the lab", async () => {
    const { api } = setup();
    const r = await api.registerSample(wh, sample());
    expect((await api.listNotices("mgr")).some((n) => n.rid === r.id && n.kind === "triage")).toBe(true);
    expect((await api.listReceipts(wh)).some((x) => x.id === r.id)).toBe(false);
    await expect(api.registerSample(qc, sample())).rejects.toMatchObject({ code: "forbidden" });
  });

  it("does not tick a line of the list for another order or another supplier", async () => {
    const { api } = setup();
    const open = async () => (await api.listExpected(wh)).filter((x) => !x.arrived).map((x) => x.order);
    const before = await open(), line = (await api.listExpected(wh)).find((x) => x.order === "BC-1201")!;
    await api.registerReceipt(wh, delivery({ materialId: "nacl", supplierId: "teranga", order: "BC-9999" }));
    await api.registerReceipt(wh, delivery({ materialId: "sles", supplierId: "atlas", order: "BC-1201", expectedId: line.id }));
    expect(await open()).toEqual(before);
  });

  it("ticks a line that is loaded after its delivery was registered", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(wh, delivery({ order: "BC-1300" }));
    await api.importExpected(wh, [{ order: "BC-1300", name: "Acide citrique monohydraté", supplier: "Sahel Ingrédients", maker: "", origin: "", qty: "1", unit: "kg", due: 0 }]);
    expect((await api.listExpected(wh)).find((x) => x.order === "BC-1300")!.arrived?.delivery).toBe(r.id);
  });

  it("gives the waiting lines of the list their code, and takes it back with the approved supplier on undo", async () => {
    const { api } = setup();
    await api.importExpected(wh, [{ order: "BC-1301", name: "Gomme xanthane", supplier: "Delta Nil Négoce", maker: "", origin: "", qty: "1", unit: "kg", due: 0 }]);
    const line = async () => (await api.listExpected(wh)).find((x) => x.order === "BC-1301")!;
    const citric = async () => (await api.listMaterials()).find((m) => m.id === "citric")!;
    const before = await citric();
    expect((await line()).materialId).toBe("");
    await api.codeMaterial(mgr, "R-0416", "citric");
    expect((await line()).materialId).toBe("citric");
    expect((await citric()).suppliers).toHaveLength(before.suppliers.length + 1);
    await api.undo(mgr, "R-0416");
    expect((await line()).materialId).toBe("");
    expect(await citric()).toMatchObject({ suppliers: before.suppliers, sources: before.sources });
  });
});

describe("data kept in the browser", () => {
  it("ignores data kept by the version before the review, where a sample had one chemist only", async () => {
    const now = () => new Date(2026, 10, 30, 15, 0, 0).getTime();
    const old = { day: new Date(now()).toDateString(), db: { receipts: [{ id: "R-0413", assigned: { to: "A. Diop", by: "O. Mansour", at: 0 } }], materials: [], suppliers: [], notifications: [], developments: [], projects: [] } };
    const mem = new Map<string, string>([["madar-labs-db-v1", JSON.stringify(old)]]);
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const receipts = await createMockApi({ storage, now }).listReceipts(mgr);
    expect(receipts.length).toBeGreaterThan(1);
    expect(receipts.find((r) => r.id === "R-0413")!.assigned!.to).toEqual(["A. Diop", "S. Fall"]);
  });
});

describe("found by the audit of 17 December", () => {
  type Api = ReturnType<typeof setup>["api"];
  const get = async (api: Api, id: string) => (await api.listReceipts(mgr)).find((r) => r.id === id)!;
  const kinds = async (api: Api, who: "mgr" | "qc" | "chem" | "dep", rid: string) => (await api.listNotices(who)).filter((n) => n.rid === rid).map((n) => n.kind);
  const sample = (d: Partial<SampleInput> = {}): SampleInput => ({ name: "Lauryl glucoside", kind: "raw", trade: "", source: "", maker: "", origin: "", qty: "1", unit: "kg", coa: "", purpose: "new", note: "", ...d });
  const tests: TestSpec[] = [{ id: "ph", name: "pH", unit: "", type: "range", min: 5, max: 8, text: "" }];
  /** The soda delivery of the demo, with its trials filled in and this verdict for the production trial. */
  const finishSoda = async (api: Api, verdict: "ok" | "nok") => {
    const x = structuredClone((await get(api, "R-0409")).extras!);
    Object.assign(x.prod!, { obs: "Mousse trop tôt", verdict });
    x.stab!.rows.forEach((row) => Object.assign(row, { after: "Inchangé", verdict: "ok" }));
    await api.saveTrials(chem, "R-0409", x);
    return api.finishTrials(chem, "R-0409");
  };
  /** A lab sample taken through the bench, up to the approval. */
  const approveSample = async (api: Api, d: Partial<SampleInput>, tick: (ms: number) => void, own = tests) => {
    const s = await api.registerSample(chem, sample(d));
    await api.triageSample(mgr, s.id, { way: "test", tests: own, prod: false, stab: false });
    await api.assignSample(mgr, s.id, [chem.name]);
    await api.takeSample(chem, s.id, "");
    for (const x of own) await api.setResult(chem, s.id, x.id, "lab", x.type === "text" ? "ok" : "6");
    await api.approve(dep, s.id);
    tick(11_000);
    return get(api, s.id);
  };

  it("keeps a failed trial when a new sample or a new test is asked for", async () => {
    for (const kind of ["resample", "retest"] as const) {
      const { api, tick } = setup();
      expect(evaluate(await finishSoda(api, "nok")).state).toBe("decision");
      tick(60_000);
      const asked = await api.decide(mgr, "R-0409", kind, "");
      expect(asked.rounds.at(-1)!.extras?.prod, kind).toMatchObject({ verdict: "nok", obs: "Mousse trop tôt" });
      expect(asked.rounds.at(-1)!.extras?.stab?.rows[0].after).toBe("Inchangé");
      // the second round starts its own trials, with nothing in them and their own first day
      for (const [id, v] of [["asp", "ok"], ["alk", "99.4"], ["nacl", "0.5"], ["fe", "0.002"], ["ins", "0.02"]]) await api.setResult(chem, "R-0409", id, "lab", v);
      const now = await get(api, "R-0409");
      expect(evaluate(now).state).toBe("trials");
      expect(now.extras!.prod).toMatchObject({ dept: "Atelier poudres", qty: "50 kg", obs: "", verdict: "" });
      expect(now.extras!.stab!.rows.map((x) => [x.after, x.verdict])).toEqual([["", ""], ["", ""]]);
      expect(now.extras!.stab!.start).toBeGreaterThan(now.rounds[0].extras!.stab!.start);
    }
  });

  it("does not restart a stability test that is still running when only a result is tested again", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(wh, delivery({ materialId: "soda", supplierId: "oceane", unit: "t" }));
    await api.checkQuality(qc, r.id, inOrder());
    await api.assignSample(dep, r.id, [chem.name]);
    await api.takeSample(chem, r.id, "");
    for (const [id, v] of [["asp", "ok"], ["alk", "99.4"], ["nacl", "0.9"], ["fe", "0.002"], ["ins", "0.02"]]) await api.setResult(chem, r.id, id, "lab", v);
    const start = (await get(api, r.id)).extras!.stab!.start;
    const again = await api.decide(mgr, r.id, "retest", "");
    expect(again.extras?.stab?.start).toBe(start);
    expect(again.rounds[0].extras).toBeUndefined();
  });

  it("writes on the record that a concession did not wait for the trials", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(wh, delivery({ materialId: "soda", supplierId: "oceane", unit: "t" }));
    await api.checkQuality(qc, r.id, inOrder());
    await api.assignSample(dep, r.id, [chem.name]);
    await api.takeSample(chem, r.id, "");
    for (const [id, v] of [["asp", "ok"], ["alk", "99.4"], ["nacl", "0.9"], ["fe", "0.002"], ["ins", "0.02"]]) await api.setResult(chem, r.id, id, "lab", v);
    expect((await api.decide(mgr, r.id, "concession", "Écart faible")).decision?.withoutTrials).toEqual(["prod", "stab"]);
    // where the trials were finished there is nothing to say
    expect((await finishSoda(api, "nok")).decision).toBeNull();
    expect((await api.decide(mgr, "R-0409", "concession", "Écart faible")).decision?.withoutTrials).toBeUndefined();
  });

  it("does not let a sample change a material that has the same name", async () => {
    const { api, tick } = setup();
    const before = (await api.listMaterials()).find((m) => m.id === "citric")!;
    const s = await approveSample(api, { name: "acide citrique MONOHYDRATÉ", source: "Nouveau Labo" }, tick);
    const after = (await api.listMaterials()).find((m) => m.id === "citric")!;
    expect(after.suppliers).toEqual(before.suppliers);
    expect(after.tests).toEqual(before.tests);
    // it is tied to that material, and the lab manager is asked about the supplier
    expect(s.materialId).toBe("citric");
    expect(s.log.map((l) => l.key)).toContain("log.linked");
    expect(await kinds(api, "mgr", s.id)).toContain("otherSupplier");
    await api.approveSupplier(mgr, s.id);
    const added = (await api.listSuppliers()).find((x) => x.name === "Nouveau Labo")!;
    expect((await api.listMaterials()).find((m) => m.id === "citric")!.suppliers).toContain(added.id);
  });

  it("registers a known material from a supplier it has not been approved for, and asks the lab manager", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(wh, delivery({ supplierId: "", supplier: "Delta Nil Négoce" }));
    expect(r).toMatchObject({ materialId: "citric", supplierId: "delta", otherSupplier: true });
    expect(r.tests).toHaveLength(4);
    expect(await kinds(api, "mgr", r.id)).toContain("otherSupplier");
    expect((await api.listMaterials()).find((m) => m.id === "citric")!.suppliers).not.toContain("delta");
    await expect(api.approveSupplier(wh, r.id)).rejects.toMatchObject({ code: "forbidden" });
    await api.approveSupplier(mgr, r.id);
    expect((await api.listMaterials()).find((m) => m.id === "citric")!.suppliers).toContain("delta");
    expect((await get(api, r.id)).otherSupplier).toBe(false);
    expect(await kinds(api, "mgr", r.id)).not.toContain("otherSupplier");
    // the name of an approved supplier, typed, is that supplier
    expect(await api.registerReceipt(wh, delivery({ supplierId: "", supplier: " sahel ingrédients " }))).toMatchObject({ supplierId: "sahel", otherSupplier: false });
    await expect(api.registerReceipt(wh, delivery({ supplierId: "", supplier: " " }))).rejects.toMatchObject({ code: "invalid" });
  });

  it("makes an approved sample without a supplier ready for its first delivery", async () => {
    const { api, tick } = setup();
    const s = await approveSample(api, { name: "Lauryl glucoside" }, tick);
    const m = (await api.listMaterials()).find((x) => x.id === s.materialId)!;
    expect(m.suppliers).toEqual([]);
    expect(await kinds(api, "mgr", s.id)).toContain("noSupplier");
    expect(await api.registerReceipt(wh, delivery({ materialId: m.id, supplierId: "", supplier: "Atlas Chimie" }))).toMatchObject({ materialId: m.id, supplierId: "atlas", otherSupplier: true });
  });

  it("does not receive a material by its code while one of its limits is missing", async () => {
    const { api } = setup();
    const m = (await api.listMaterials()).find((x) => x.id === "citric")!;
    await api.saveMaterial(mgr, { ...m, tests: m.tests.map((x) => (x.id === "pur" ? { ...x, min: null } : x)) });
    await expect(api.registerReceipt(wh, delivery())).rejects.toMatchObject({ code: "invalid" });
    await expect(api.codeMaterial(mgr, "R-0416", "citric")).rejects.toMatchObject({ code: "invalid" });
    const s = await api.registerSample(chem, sample());
    await expect(api.triageSample(mgr, s.id, { way: "test", tests: [{ ...tests[0], max: null }], prod: false, stab: false })).rejects.toMatchObject({ code: "invalid" });
  });

  it("keeps what the chemist wrote, per test and overall, with its round", async () => {
    const { api } = setup();
    await api.saveObservation(chem, "R-0411", "Échantillon humide à l'ouverture", "hum");
    await api.saveObservation(chem, "R-0411", "À revoir avec le fournisseur");
    expect(await get(api, "R-0411")).toMatchObject({ note: "À revoir avec le fournisseur", results: { hum: { lab: "0.8", obs: "Échantillon humide à l'ouverture" } } });
    await expect(api.saveObservation(qc, "R-0411", "x")).rejects.toMatchObject({ code: "forbidden" });
    const asked = await api.decide(mgr, "R-0411", "retest", "");
    expect(asked).toMatchObject({ note: "", rounds: [{ note: "À revoir avec le fournisseur", results: { hum: { obs: "Échantillon humide à l'ouverture" } } }] });
    expect(asked.results.hum.obs).toBeUndefined();
    await api.decide(mgr, "R-0417-1", "reject", "x").catch(() => undefined);
    await expect(api.saveObservation(chem, "R-0417-1", "trop tard")).rejects.toMatchObject({ code: "invalid" });
  });

  it("asks about the quantity, and needs a remark when it is wrong", async () => {
    const { api } = setup();
    await expect(api.checkQuality(qc, "R-0415", inOrder(["L-1"], { quantity: false }))).rejects.toMatchObject({ code: "invalid" });
    const r = await api.checkQuality(qc, "R-0415", inOrder(["L-1"], { quantity: false, notes: "240 kg au lieu de 250" }));
    expect(r.qc).toMatchObject({ result: "remarks", quantity: false });
  });

  it("waits for the quality officer to take the second sample, and records it", async () => {
    const { api } = setup();
    const todo = async () => buildQueues(await api.listReceipts(qc), "qc", qc.name).todo.map((r) => r.id);
    await api.decide(mgr, "R-0411", "resample", "");
    expect(await todo()).toContain("R-0411");
    await expect(api.takeNewSample(wh, "R-0411")).rejects.toMatchObject({ code: "forbidden" });
    const r = await api.takeNewSample(qc, "R-0411");
    expect(r.rounds.at(-1)!.taken?.by).toBe(qc.name);
    expect(r.log.at(-1)).toMatchObject({ key: "log.newSample", who: qc.name });
    expect(await todo()).not.toContain("R-0411");
    expect(await kinds(api, "chem", "R-0411")).toContain("sampleReady");
    await expect(api.takeNewSample(qc, "R-0411")).rejects.toMatchObject({ code: "invalid" });
  });

  it("puts the extra trials in their chemist's list, after the work that can be done today", async () => {
    const { api } = setup();
    const queues = buildQueues(await api.listReceipts(mgr), "chem", chem.name);
    expect(queues.todo.map((r) => r.id)).toContain("R-0409");
    expect(sortQueue("todo", queues.todo, new Date(2026, 10, 30, 15).getTime()).at(-1)!.id).toBe("R-0409");
    // from the day the stability test ends, the oldest comes first again
    expect(sortQueue("todo", queues.todo, new Date(2026, 11, 20).getTime())[0].id).toBe("R-0409");
  });

  it("shows the quality officer every closed record, because there is no archive for them", async () => {
    const { api } = setup();
    const all = await api.listReceipts(qc), closed = all.filter((r) => ["accepted", "concession", "rejected"].includes(evaluate(r).state));
    expect(closed.length).toBeGreaterThan(8);
    expect(buildQueues(all, "qc", qc.name).done).toHaveLength(closed.length);
    expect(buildQueues(all, "chem", chem.name).done).toHaveLength(8);
  });

  it("keeps who changed a standard, when, and from what", async () => {
    const { api, tick } = setup();
    const m = async () => (await api.listMaterials()).find((x) => x.id === "citric")!;
    const limit = (max: number) => async () => { const now = await m(); return api.saveMaterial(mgr, { ...now, history: [], tests: now.tests.map((x) => (x.id === "hum" ? { ...x, max } : x)) }); };
    await limit(0.6)();
    tick(60_000);
    await limit(0.7)();
    // one sitting is one line: from the first value to the last
    expect((await m()).history).toHaveLength(1);
    expect((await m()).history![0]).toMatchObject({ by: mgr.name, what: "test", name: "Humidité", from: { max: 0.5 }, to: { max: 0.7 } });
    tick(3_600_000);
    const now = await m();
    await api.saveMaterial(mgr, { ...now, prod: true, suppliers: now.suppliers.filter((x) => x !== "teranga"), tests: now.tests.filter((x) => x.id !== "cen") });
    expect((await m()).history!.map((x) => x.what).sort()).toEqual(["prod", "supplier", "test", "test"]);
  });

  it("corrects a registration until the quality check, then only what is not the material, by the lab manager", async () => {
    const { api } = setup();
    const r = await api.registerReceipt(wh, delivery({ qty: "500", order: "BC-1" }));
    const fixed = await api.correctReceipt(wh, r.id, delivery({ materialId: "glyc", supplierId: "boreal", qty: "5 000", order: "BC-1" }));
    expect(fixed).toMatchObject({ id: r.id, materialId: "glyc", supplierId: "boreal", qty: "5 000", registeredBy: wh.name });
    expect(fixed.tests.map((x) => x.id)).toEqual(["asp", "pur", "dens", "ph"]);
    expect(fixed.log.filter((l) => l.key === "log.fixed").map((l) => l.args.field)).toEqual(["fix.f.material", "w.supplier", "w.qty"]);
    await expect(api.correctReceipt(chem, r.id, delivery())).rejects.toMatchObject({ code: "forbidden" });

    await api.checkQuality(qc, r.id, inOrder(["L-1", "L-2"]));
    const change = delivery({ materialId: "citric", supplierId: "sahel", qty: "4 900", order: "BC-2" });
    await expect(api.correctReceipt(wh, `${r.id}-1`, change)).rejects.toMatchObject({ code: "forbidden" });
    await api.correctReceipt(mgr, `${r.id}-1`, change);
    // the quantity belongs to the delivery, so every lot gets it; the material and its tests stay
    for (const n of [1, 2]) expect(await get(api, `${r.id}-${n}`)).toMatchObject({ materialId: "glyc", supplierId: "boreal", qty: "4 900", order: "BC-2" });
    await expect(api.correctReceipt(mgr, "R-0408", delivery())).rejects.toMatchObject({ code: "invalid" });
  });

  it("moves Purchasing's line when the registration is corrected", async () => {
    const { api } = setup();
    const line = (await api.listExpected(wh)).find((x) => !x.arrived && x.materialId && x.supplierId)!;
    const r = await api.registerReceipt(wh, delivery({ materialId: line.materialId, supplierId: line.supplierId, supplier: line.supplier, order: line.order }));
    const now = async () => (await api.listExpected(wh)).find((x) => x.id === line.id)!;
    expect((await now()).arrived?.delivery).toBe(r.id);
    await api.correctReceipt(wh, r.id, delivery({ materialId: "nacl", supplierId: "teranga", order: "BC-9999" }));
    expect((await now()).arrived).toBeNull();
  });

  it("lets the lab correct a sample it registered", async () => {
    const { api } = setup();
    const s = await api.registerSample(chem, sample({ name: "Lauryl glucosid" }));
    const fixed = await api.saveSample(chem, s.id, { name: "Lauryl glucoside", qty: "2" });
    expect(fixed).toMatchObject({ name: "Lauryl glucoside", qty: "2", unit: "kg" });
    expect(fixed.log.filter((l) => l.key === "log.fixed")).toHaveLength(2);
    await expect(api.saveSample(chem, s.id, { name: " " })).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("found by the review of the fixes", () => {
  type Api = ReturnType<typeof setup>["api"];
  const get = async (api: Api, id: string) => (await api.listReceipts(mgr)).find((r) => r.id === id)!;
  const kinds = async (api: Api, rid: string) => (await api.listNotices("mgr")).filter((n) => n.rid === rid).map((n) => n.kind);
  const material = async (api: Api, id: string) => (await api.listMaterials()).find((m) => m.id === id)!;

  it("a correction leaves the certificate of each lot where it is", async () => {
    const { api } = setup(), r = await api.registerReceipt(wh, delivery());
    await api.checkQuality(qc, r.id, inOrder(["L1", "L2", "L3"]));
    await api.attachCoa(mgr, r.id + "-1", "cert-L1.pdf");
    await api.attachCoa(mgr, r.id + "-2", "cert-L2.pdf");
    const certificates = async () => Promise.all([1, 2, 3].map(async (n) => (await get(api, `${r.id}-${n}`)).coa));
    await api.correctReceipt(mgr, r.id + "-1", delivery({ qty: "2", coa: "cert-L1.pdf" }));
    expect(await certificates()).toEqual(["cert-L1.pdf", "cert-L2.pdf", ""]);
    await api.correctReceipt(mgr, r.id + "-3", delivery({ qty: "3", coa: "cert-L3.pdf" }));
    expect(await certificates()).toEqual(["cert-L1.pdf", "cert-L2.pdf", "cert-L3.pdf"]);
    expect((await get(api, r.id + "-3")).log.filter((l) => l.key === "log.coa")).toHaveLength(1);
  });

  it("a corrected quantity keeps the standards and the supplier the delivery was registered with", async () => {
    const { api } = setup(), r = await api.registerReceipt(wh, delivery());
    const m = await material(api, "citric");
    await api.saveMaterial(mgr, { ...m, suppliers: m.suppliers.filter((x) => x !== "sahel"), tests: m.tests.map((x) => (x.name === "Humidité" ? { ...x, max: 5 } : x)) });
    const fixed = await api.correctReceipt(wh, r.id, delivery({ qty: "9" }));
    expect(fixed).toMatchObject({ qty: "9", supplierId: "sahel", otherSupplier: false });
    expect(fixed.tests.find((x) => x.name === "Humidité")!.max).toBe(0.5);
  });

  it("a corrected remark does not tick off next week's line of Purchasing's list", async () => {
    const { api } = setup(), r = await api.registerReceipt(wh, delivery({ order: "" }));
    const before = (await api.listExpected(wh)).filter((x) => x.arrived).length;
    const name = (await material(api, "citric")).name;
    await api.importExpected(wh, [{ order: "BC-1300", name, supplier: "Sahel Ingrédients", maker: "", origin: "", qty: "1", unit: "kg", due: Date.now() + 7 * 864e5 }]);
    await api.correctReceipt(wh, r.id, delivery({ obs: "Deux palettes" }));
    expect((await api.listExpected(wh)).filter((x) => x.arrived)).toHaveLength(before);
    // the order number is what tells
    await api.correctReceipt(wh, r.id, delivery({ obs: "Deux palettes", order: "BC-1300" }));
    expect((await api.listExpected(wh)).find((x) => x.order === "BC-1300")?.arrived?.delivery).toBe(r.id);
  });

  it("a sample never switches off what the manager asked of the material", async () => {
    const { api, tick } = setup(), m = await api.createMaterial(mgr, { name: "Lauryl glucoside", unit: "kg" });
    await api.saveMaterial(mgr, { ...m, prod: true, stab: true });
    const s = await api.registerSample(chem, { name: "Lauryl glucoside", kind: "raw", trade: "", source: "", maker: "", origin: "", qty: "1", unit: "kg", coa: "", purpose: "new", note: "" });
    await api.triageSample(mgr, s.id, { way: "test", tests: [{ id: "ph", name: "pH", unit: "", type: "range", min: 5, max: 8, text: "" }], prod: false, stab: false });
    await api.assignSample(mgr, s.id, [chem.name]);
    await api.takeSample(chem, s.id, "");
    await api.setResult(chem, s.id, "ph", "lab", "6");
    await api.approve(mgr, s.id);
    tick(11_000);
    await api.listReceipts(mgr);
    expect(await material(api, m.id)).toMatchObject({ prod: true, stab: true, tests: [{ name: "pH" }] });
  });

  it("giving a code settles the same supplier on the other deliveries, and taking it back asks again", async () => {
    const { api } = setup(), name = (await api.listSuppliers()).find((x) => x.id === "delta")!.name;
    const r = await api.registerReceipt(wh, delivery({ supplierId: "", supplier: name }));
    expect(await kinds(api, r.id)).toContain("otherSupplier");
    await api.codeMaterial(mgr, "R-0416", "citric");
    expect((await get(api, r.id)).otherSupplier).toBe(false);
    expect(await kinds(api, r.id)).not.toContain("otherSupplier");
    await api.undo(mgr, "R-0416");
    expect((await get(api, r.id)).otherSupplier).toBe(true);
    expect(await kinds(api, r.id)).toContain("otherSupplier");
  });

  it("taking a code back leaves what was changed on the material since", async () => {
    const { api } = setup();
    await api.codeMaterial(mgr, "R-0416", "citric");
    const coded = await material(api, "citric");
    expect(coded.suppliers).toContain("delta");
    await api.saveMaterial(mgr, { ...coded, house: "AC-X" });
    await api.undo(mgr, "R-0416");
    const after = await material(api, "citric");
    expect(after.house).toBe("AC-X");
    expect(after.suppliers).not.toContain("delta");
    expect(after.history!.map((h) => h.what)).toEqual(["house"]);
  });

  it("an unfinished trial that was already filled in is kept when a new sample is asked for", async () => {
    const { api } = setup(), x = structuredClone((await get(api, "R-0409")).extras!);
    Object.assign(x.prod!, { obs: "Grumeaux", verdict: "nok" });
    await api.saveTrials(chem, "R-0409", x);
    await api.setResult(chem, "R-0409", "nacl", "lab", "0.9");
    const r = await api.decide(mgr, "R-0409", "resample", "");
    expect(r.rounds[0].extras?.prod).toMatchObject({ obs: "Grumeaux", verdict: "nok" });
    expect(r.extras).toBeNull();
  });

  it("a correction removes the supplier it brought in by mistake, never one the manager added", async () => {
    const { api } = setup(), names = async () => (await api.listSuppliers()).map((x) => x.name);
    await api.addSupplier(mgr, "Kemira");
    for (const typed of ["Kemira", "Kemirra"]) {
      const r = await api.registerReceipt(wh, delivery({ supplierId: "", supplier: typed }));
      await api.correctReceipt(wh, r.id, delivery());
    }
    expect(await names()).toContain("Kemira");
    expect(await names()).not.toContain("Kemirra");
  });

  it("taking the quality check back does not ask about a supplier who is approved since", async () => {
    const { api } = setup(), r = await api.registerReceipt(wh, delivery({ supplierId: "", supplier: "Kemira" }));
    await api.checkQuality(qc, r.id, inOrder());
    await api.approveSupplier(mgr, r.id);
    await api.undo(qc, r.id);
    expect((await get(api, r.id)).otherSupplier).toBe(false);
    expect(await kinds(api, r.id)).not.toContain("otherSupplier");
  });

  it("taking a decision back keeps the supplier's value entered since", async () => {
    const { api } = setup();
    const id = (await get(api, "R-0411")).tests.find((x) => x.name === "Humidité")!.id;
    await api.decide(mgr, "R-0411", "resample", "");
    await api.setResult(chem, "R-0411", id, "sup", "0.44");
    await api.undo(mgr, "R-0411");
    expect((await get(api, "R-0411")).results[id].sup).toBe("0.44");
  });
});

describe("found by the second review", () => {
  type Api = ReturnType<typeof setup>["api"];
  const get = async (api: Api, id: string) => (await api.listReceipts(mgr)).find((r) => r.id === id)!;
  const asked = async (api: Api) => (await api.listNotices("mgr")).filter((n) => n.kind === "otherSupplier").map((n) => n.rid);
  const delta = async (api: Api) => (await api.listSuppliers()).find((x) => x.id === "delta")!.name;
  const material = async (api: Api) => (await api.listMaterials()).find((m) => m.id === "citric")!;

  it("rejecting one lot keeps the question about the supplier on the other lots", async () => {
    const { api } = setup(), r = await api.registerReceipt(wh, delivery({ supplierId: "", supplier: "Kemira" })), one = r.id + "-1", two = r.id + "-2";
    await api.checkQuality(qc, r.id, inOrder(["L1", "L2"]));
    await api.assignSample(mgr, one, [chem.name]);
    await api.takeSample(chem, one, "");
    for (const x of r.tests) await api.setResult(chem, one, x.id, "lab", x.type === "text" ? "nok" : "999");
    expect(await asked(api)).toEqual([one]);
    await api.decide(mgr, one, "reject", "Hors norme");
    expect(await asked(api)).toEqual([two]);
    await api.undo(mgr, one);
    expect(await asked(api)).toEqual([one]);
  });

  it("takes a code back although the other delivery was split into lots meanwhile", async () => {
    const { api } = setup(), r = await api.registerReceipt(wh, delivery({ supplierId: "", supplier: await delta(api) }));
    await api.codeMaterial(mgr, "R-0416", "citric");
    await api.checkQuality(qc, r.id, inOrder(["L1", "L2"]));
    await api.undo(mgr, "R-0416");
    expect((await get(api, "R-0416")).materialId).toBe("");
    expect((await get(api, r.id + "-1")).otherSupplier).toBe(true);
    expect((await get(api, r.id + "-2")).otherSupplier).toBe(true);
    expect(await asked(api)).toHaveLength(1);
  });

  it("asks again after a code is taken back only where the supplier is still that one", async () => {
    const { api } = setup(), name = await delta(api);
    const changed = await api.registerReceipt(wh, delivery({ supplierId: "", supplier: name }));
    await api.codeMaterial(mgr, "R-0416", "citric");
    await api.correctReceipt(wh, changed.id, delivery());
    const since = await api.registerReceipt(wh, delivery({ supplierId: "delta" }));
    expect(since.otherSupplier).toBe(false);
    await api.undo(mgr, "R-0416");
    expect((await get(api, changed.id)).otherSupplier).toBe(false);
    expect((await get(api, since.id)).otherSupplier).toBe(true);
    expect(await asked(api)).toEqual([since.id]);
  });

  it("taking a code back leaves a trade name that was changed since", async () => {
    const { api } = setup(), m = await material(api);
    await api.saveMaterial(mgr, { ...m, suppliers: [...m.suppliers, "delta"], sources: { ...m.sources, delta: { trade: "A", maker: "", origin: "" } } });
    await api.codeMaterial(mgr, "R-0416", "citric");
    const coded = await material(api);
    await api.saveMaterial(mgr, { ...coded, sources: { ...coded.sources, delta: { ...coded.sources.delta, trade: "B" } } });
    await api.undo(mgr, "R-0416");
    expect((await material(api)).sources.delta.trade).toBe("B");
    expect((await material(api)).suppliers).toContain("delta");
  });

  it("writes in the log that a certificate was removed", async () => {
    const { api } = setup(), r = await api.registerReceipt(wh, delivery({ coa: "a.pdf" }));
    const fixed = await api.correctReceipt(wh, r.id, delivery({ coa: "" }));
    expect(fixed.coa).toBe("");
    expect(fixed.log.at(-1)?.key).toBe("log.coaRemoved");
  });
});

describe("faults found before the lab's own trial, 26 December", () => {
  /** One browser's storage, shared by two tabs; each tab is its own copy of the program. */
  const shared = () => {
    const mem = new Map<string, string>(), now = () => new Date(2026, 10, 30, 15, 0, 0).getTime();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    /** What a browser does when another tab has written. */
    const heard = () => window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v5" }));
    return { mem, storage, now, heard, tab: () => createMockApi({ storage, now }) };
  };

  it("keeps a figure typed on an Arabic keypad as the paper writes it, and judges it", async () => {
    const { api } = setup();
    const out = await api.setResult(chem, "R-0412", "ss", "lab", "١٫١");
    expect(out.receipt.results.ss.lab).toBe("1.1");
    const r = await api.registerReceipt(wh, delivery({ qty: "٧ ٥٠٠", prodDate: "٠١/١١/٢٠٢٦" }));
    expect(r.qty).toBe("7 500");
    expect(r.prodDate).toBe("01/11/2026");
    // an order or a lot number is the same number whatever keyboard typed it: Purchasing's line and the drum's label are in Latin figures
    const o = await api.registerReceipt(wh, delivery({ order: "BC-١٢٠١" }));
    expect(o.order).toBe("BC-1201");
    const lot = await api.checkQuality(qc, o.id, { quantity: true, packaging: true, prodDates: true, expDates: true, notes: "", samples: 1, lots: [{ lot: "L-٧٧", prodDate: "", expDate: "" }] });
    expect(lot.lot).toBe("L-77");
  });

  it("does not let one tab take a step back over what another tab did to the same record since", async () => {
    const { tab, heard } = shared(), a = tab(), b = tab();
    // tab A: the deputy gives the sample out. Tab B: the chemist receives it and writes a result.
    await a.assignSample(dep, "R-0414", [chem.name]);
    heard();
    await b.takeSample(chem, "R-0414", "5A");
    const test = (await b.listReceipts(mgr)).find((r) => r.id === "R-0414")!.tests[0];
    await b.setResult(chem, "R-0414", test.id, "lab", test.type === "text" ? "ok" : String(test.min ?? test.max ?? 1));
    heard();
    expect(await a.canUndo(dep, "R-0414")).toBe(false);
    await expect(a.undo(dep, "R-0414")).rejects.toMatchObject({ code: "nothing_to_undo" });
    const after = (await a.listReceipts(mgr)).find((r) => r.id === "R-0414")!;
    expect(after.taken).not.toBeNull();
    expect(after.results[test.id].lab).not.toBe("");
  });

  it("still lets that tab take its step back when the other tab worked on another record", async () => {
    const { tab, heard } = shared(), a = tab(), b = tab();
    await a.assignSample(dep, "R-0414", [chem.name]);
    heard();
    await b.setResult(chem, "R-0412", "ss", "lab", "1.1");
    heard();
    expect(await a.canUndo(dep, "R-0414")).toBe(true);
    await a.undo(dep, "R-0414");
    expect((await a.listReceipts(mgr)).find((r) => r.id === "R-0412")!.results.ss.lab).toBe("1.1");
  });

  it("starts from fresh data when what the browser kept has another shape, instead of failing on every list", async () => {
    const { mem, tab, now } = shared();
    mem.set("madar-labs-db-v5", JSON.stringify({ day: new Date(now()).toDateString(), db: { receipts: "broken" } }));
    const receipts = await tab().listReceipts(mgr);
    expect(receipts.length).toBeGreaterThan(5);
    expect(await tab().listMaterials()).not.toHaveLength(0);
  });
});

describe("what a server answers beside the records", () => {
  /** A browser's storage, in memory. */
  const memory = () => { const kept = new Map<string, string>(); return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } }; };

  it("somebody is always signed in to the demo: the chemist at first, then the person last chosen", async () => {
    const storage = memory(), api = createMockApi({ storage });
    expect(await api.me()).toMatchObject({ id: "chem", name: "A. Diop" });
    expect(await api.signIn({ username: "mgr", password: "" })).toMatchObject({ id: "mgr" });
    expect((await api.me())?.id).toBe("mgr");
    // the next visit starts as that person
    expect((await createMockApi({ storage }).me())?.id).toBe("mgr");
  });

  it("a returning visitor stays who they were when that was still kept with the language", async () => {
    const storage = memory();
    storage.setItem("madar-labs-prefs-v1", JSON.stringify({ userId: "wh", lang: "fr", theme: "light" }));
    expect((await createMockApi({ storage }).me())?.id).toBe("wh");
    // the language is then saved again without the person: they are still who they were
    storage.setItem("madar-labs-prefs-v1", JSON.stringify({ lang: "fr", theme: "light" }));
    expect((await createMockApi({ storage }).me())?.id).toBe("wh");
    // what is kept there may be anything: the demo still opens
    const empty = memory();
    empty.setItem("madar-labs-prefs-v1", "null");
    expect((await createMockApi({ storage: empty }).me())?.id).toBe("chem");
  });

  it("refuses a person the demo does not have, and knows nobody after signing out", async () => {
    const api = createMockApi();
    await expect(api.signIn({ username: "nobody", password: "" })).rejects.toMatchObject({ code: "unauthorized" });
    expect((await api.me())?.id).toBe("chem");
    await api.signOut();
    expect(await api.me()).toBeNull();
  });

  it("names its five people in the order of the flow, and the short lists of the forms", async () => {
    const api = createMockApi();
    expect((await api.listDemoPeople()).map((p) => p.id)).toEqual(["wh", "qc", "dep", "chem", "mgr"]);
    const lookups = await api.listLookups();
    expect(lookups.chemists).toEqual(["A. Diop", "S. Fall", "N. Kane"]);
    expect(lookups.departments).toHaveLength(3);
    expect(lookups.properties).toContain("pH");
    // a copy each time: a screen cannot change the server's list
    lookups.chemists.push("X");
    expect((await api.listLookups()).chemists).toHaveLength(3);
  });

  it("tells when another tab changed the data, until it is told to stop; without storage there is nothing to watch", () => {
    const api = createMockApi({ storage: memory() }), heard: string[] = [];
    const stop = api.watch((topic) => heard.push(topic));
    window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v5" }));
    window.dispatchEvent(new StorageEvent("storage", { key: "something-else" }));
    expect(heard).toEqual(["all"]);
    stop();
    window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v5" }));
    expect(heard).toEqual(["all"]);
    expect(() => createMockApi().watch(() => undefined)()).not.toThrow();
  });
});
