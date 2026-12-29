/* The lab's own list as starting data: what it says, and nothing it does not say. */
import { describe, expect, it, vi } from "vitest";
import { LAB_LIST } from "./client";
import { NOT_KEPT } from "./dataset";
import { createLabList, LAB_LIST_SOURCE } from "./lab-list";
import { createMockApi } from "./mock-api";
import { PEOPLE } from "./seed";

const { wh, mgr } = PEOPLE;
const db = createLabList();
const named = (name: string) => db.materials.find((m) => m.name === name)!;
const supplier = (name: string) => db.suppliers.find((s) => s.name === name)!;

describe("the lab's list of 22 December 2026", () => {
  it("holds every material, supplier and use of the sheet", () => {
    expect(LAB_LIST_SOURCE.dated).toBe("2026-12-22");
    expect(db.materials).toHaveLength(62);
    expect(db.suppliers).toHaveLength(101);
    expect(new Set(db.materials.flatMap((m) => m.uses ?? [])).size).toBe(17);
    // each has a number of its own, in the order of the sheet
    expect(new Set(db.materials.map((m) => m.id)).size).toBe(62);
    expect(db.materials.map((m) => m.code)).toEqual(Array.from({ length: 62 }, (_, i) => "MP-" + String(i + 1).padStart(3, "0")));
    expect(db.materials[0]).toMatchObject({ name: "Acide sulfonique LABSA 96%", code: "MP-001", kind: "raw", uses: expect.arrayContaining(["Détergent poudre"]) });
  });

  it("invents nothing: no test, no standard, no coded name, no trial, no delivery, no file", () => {
    for (const m of db.materials) {
      expect(m.tests, m.name).toEqual([]);
      expect(m.house, m.name).toBe("");
      expect([m.prod, m.stab], m.name).toEqual([false, false]);
      for (const s of Object.values(m.sources)) expect([s.trade, s.maker], m.name).toEqual(["", ""]);
    }
    expect([db.receipts, db.expected, db.developments, db.projects, db.notifications]).toEqual([[], [], [], [], []]);
  });

  it("ties every material to its suppliers, and leaves no supplier without a material", () => {
    const ids = new Set(db.suppliers.map((s) => s.id));
    expect(ids.size).toBe(db.suppliers.length);
    const used = new Set<string>();
    for (const m of db.materials) {
      expect(m.suppliers.length, m.name).toBeGreaterThan(0);
      expect(Object.keys(m.sources).sort(), m.name).toEqual([...m.suppliers].sort());
      for (const id of m.suppliers) { expect(ids.has(id), `${m.name}: ${id}`).toBe(true); used.add(id); }
    }
    expect(used.size).toBe(db.suppliers.length);
  });

  it("keeps the country where the sheet gives it: with the material, since one supplier sells from several", () => {
    const labsa = named("Acide sulfonique LABSA 96%");
    expect(labsa.sources[supplier("Alsama").id].origin).toBe("Egypte");
    // a place written where a supplier is expected stays as written, with no country: the lab is asked (Q-109)
    expect(supplier("Qatar").origin).toBe("");
    expect(labsa.sources[supplier("Qatar").id].origin).toBe("");
    // a supplier has a country of its own only when the sheet gives one and the same for all its materials
    for (const s of db.suppliers) {
      const said = new Set(db.materials.filter((m) => m.suppliers.includes(s.id)).map((m) => m.sources[s.id].origin).filter(Boolean));
      expect(s.origin, s.name).toBe(said.size === 1 ? [...said][0] : "");
    }
    expect(db.suppliers.some((s) => !s.origin && db.materials.some((m) => m.sources[s.id]?.origin))).toBe(true);
  });

  it("files the perfumes as perfumes and everything else as raw material", () => {
    const perfumes = db.materials.filter((m) => m.kind === "perfume");
    expect(perfumes.length).toBeGreaterThan(0);
    for (const m of db.materials) expect(m.kind, m.name).toBe(/^parfum/i.test(m.name) ? "perfume" : "raw");
  });
});

describe("the list as the starting data of the trial", () => {
  const memory = () => { const kept = new Map<string, string>(); return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } }; };
  const delivery = (materialId: string, supplierId: string) => ({ materialId, supplierId, name: "", details: "", supplier: "", trade: "", maker: "", origin: "", qty: "1 000", unit: "kg", order: "", prodDate: "", expDate: "", obs: "", coa: "", application: "" });

  it("a material cannot be received by its code until the lab manager has entered its tests; then the first delivery is R-0001", async () => {
    const api = createMockApi({ seed: () => createLabList() });
    const materials = await api.listMaterials(), labsa = materials.find((m) => m.code === "MP-001")!;
    expect(materials).toHaveLength(62);
    expect(await api.listReceipts(mgr)).toEqual([]);
    await expect(api.registerReceipt(wh, delivery(labsa.id, labsa.suppliers[0]))).rejects.toMatchObject({ code: "invalid" });
    // by its name, with no code, it can be: the lab manager is then asked for the material
    const byName = await api.registerReceipt(wh, { ...delivery("", ""), name: labsa.name, supplier: "Alsama" });
    expect(byName).toMatchObject({ id: "R-0001", materialId: "" });
    // "Alsama" was already in the list: no second supplier of that name
    expect((await api.listSuppliers()).filter((s) => s.name === "Alsama")).toHaveLength(1);
    await api.saveMaterial(mgr, { ...labsa, tests: [{ id: "ma", name: "Matière active", unit: "%", type: "range", min: 95, max: 98, text: "" }] });
    const coded = await api.registerReceipt(wh, delivery(labsa.id, labsa.suppliers[0]));
    expect(coded).toMatchObject({ id: "R-0002", materialId: labsa.id, name: labsa.name });
    expect(coded.tests).toHaveLength(1);
    // what the list says about the material is still there after the manager's change
    expect((await api.listMaterials()).find((m) => m.id === labsa.id)!.uses).toEqual(labsa.uses);
    // a material added after the list takes the next number
    expect((await api.createMaterial(mgr, { name: "Nouvelle matière" })).code).toBe("MP-063");
  });

  it("what is entered on it is still there on another day; the demo's story starts again each day", async () => {
    let clock = new Date(2026, 11, 28, 10, 0, 0).getTime();
    const storage = memory(), now = () => clock;
    const lab = () => createMockApi({ storage, now, seed: () => createLabList(), key: "lab-test", lasting: true }), demo = () => createMockApi({ storage, now });
    await lab().addSupplier(mgr, "Nouveau fournisseur");
    await demo().addSupplier(mgr, "Fournisseur du jour");
    // the two sets are kept apart: neither holds the other's supplier
    expect((await lab().listSuppliers()).map((s) => s.name)).not.toContain("Fournisseur du jour");
    expect((await demo().listSuppliers()).map((s) => s.name)).toContain("Fournisseur du jour");
    clock += 3 * 24 * 3600_000;
    expect((await lab().listSuppliers()).map((s) => s.name)).toContain("Nouveau fournisseur");
    expect((await demo().listSuppliers()).map((s) => s.name)).not.toContain("Fournisseur du jour");
    // starting again goes back to the list, not to the demo
    const again = lab();
    await again.reset();
    expect(await again.listSuppliers()).toHaveLength(101);
  });

  it("as the program itself wires it: a place of its own, kept from day to day, and opened as the lab manager, whose list it is", async () => {
    let clock = new Date(2026, 11, 28, 10, 0, 0).getTime();
    const storage = memory(), lab = () => createMockApi({ storage, now: () => clock, ...LAB_LIST });
    // nobody was chosen in this browser before: the materials are the lab manager's to see and to complete
    expect((await lab().me())?.id).toBe("mgr");
    await lab().addSupplier(mgr, "Nouveau fournisseur");
    expect(storage.getItem("madar-labs-db-lab-v1")).toContain("Nouveau fournisseur");
    expect(storage.getItem("madar-labs-db-v5")).toBeNull();
    clock += 3 * 24 * 3600_000;
    expect((await lab().listSuppliers()).map((s) => s.name)).toContain("Nouveau fournisseur");
    // the demo still opens as its chemist, in the middle of its story
    expect((await createMockApi({ storage: memory() }).me())?.id).toBe("chem");
  });

  it("says so when the browser does not keep what is entered: with nowhere to keep it, or when the browser refuses", async () => {
    const refusing = { ...memory(), setItem: () => { throw new Error("QuotaExceededError"); } };
    for (const storage of [refusing, null]) {
      const told = vi.fn(), api = createMockApi({ storage, ...LAB_LIST, onNotKept: told });
      expect(told).not.toHaveBeenCalled();
      await api.addSupplier(mgr, "Nouveau fournisseur");
      expect(told).toHaveBeenCalled();
    }
    // kept: nothing to say
    const told = vi.fn();
    await createMockApi({ storage: memory(), ...LAB_LIST, onNotKept: told }).addSupplier(mgr, "Nouveau fournisseur");
    expect(told).not.toHaveBeenCalled();
    // the demo starts again each day anyway
    const demo = vi.fn();
    await createMockApi({ storage: refusing, onNotKept: demo }).addSupplier(mgr, "Fournisseur du jour");
    expect(demo).not.toHaveBeenCalled();
  });

  it("opens as the lab manager whatever the demo did in that browser before: each set of data keeps its own person", async () => {
    // what the demo wrote on every visit before it had a sign-in page: its default person, chosen by nobody
    const old = (userId: string) => { const storage = memory(); storage.setItem("madar-labs-prefs-v1", JSON.stringify({ userId, lang: "fr" })); return storage; };
    // 1. the list is opened first
    expect((await createMockApi({ storage: old("chem"), ...LAB_LIST }).me())?.id).toBe("mgr");
    // 2. the demo was opened first, and moved its person to its own place
    const demoFirst = old("chem");
    expect((await createMockApi({ storage: demoFirst }).me())?.id).toBe("chem");
    expect((await createMockApi({ storage: demoFirst, ...LAB_LIST }).me())?.id).toBe("mgr");
    // 3. a build of 27 December already copied the demo's person there
    const copied = memory();
    copied.setItem("madar-labs-user-v1", "chem");
    expect((await createMockApi({ storage: copied, ...LAB_LIST }).me())?.id).toBe("mgr");
  });

  it("the demo returns to the person it had, also when the list was opened first", async () => {
    const storage = memory();
    storage.setItem("madar-labs-prefs-v1", JSON.stringify({ userId: "wh", lang: "fr" }));
    createMockApi({ storage, ...LAB_LIST });
    // the screens then write the settings again, without the person
    storage.setItem("madar-labs-prefs-v1", JSON.stringify({ lang: "fr" }));
    expect((await createMockApi({ storage }).me())?.id).toBe("wh");
  });

  it("a person chosen on the list is kept on the list, and changes nobody in the demo", async () => {
    const storage = memory();
    await createMockApi({ storage }).signIn({ username: "qc", password: "" });
    await createMockApi({ storage, ...LAB_LIST }).signIn({ username: "wh", password: "" });
    expect((await createMockApi({ storage, ...LAB_LIST }).me())?.id).toBe("wh");
    expect((await createMockApi({ storage }).me())?.id).toBe("qc");
  });

  it("a new material of the demo is numbered like the demo's own: MP-0212 after MP-0211", async () => {
    expect((await createMockApi().createMaterial(mgr, { name: "Gomme xanthane" })).code).toBe("MP-0212");
  });

  it("a save the browser refuses reaches the window, where the screens listen", async () => {
    const heard = vi.fn();
    window.addEventListener(NOT_KEPT, heard);
    const refusing = { ...memory(), setItem: () => { throw new Error("QuotaExceededError"); } };
    await createMockApi({ storage: refusing, ...LAB_LIST }).addSupplier(mgr, "Nouveau fournisseur");
    window.removeEventListener(NOT_KEPT, heard);
    expect(heard).toHaveBeenCalled();
  });

  it("the hundredth material is MP-100", async () => {
    const api = createMockApi({ seed: () => createLabList() });
    let last = "";
    for (let i = 63; i <= 100; i++) last = (await api.createMaterial(mgr, { name: "Matière " + i })).code;
    expect(last).toBe("MP-100");
  });
});
