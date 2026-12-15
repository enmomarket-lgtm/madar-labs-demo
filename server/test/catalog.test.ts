import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Development, Material, Project, Receipt, Supplier } from "../../src/domain/types";
import { start } from "./harness";

let lab: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { lab = await start(); });
beforeEach(() => lab.reset());
afterAll(() => lab.stop());

describe("materials and standards", () => {
  it("serves the lists in the order of the demo", async () => {
    const chem = await lab.as("adiop");
    expect((await chem.get<Material[]>("/api/materials")).body.map((m) => m.id)).toEqual(["sles", "labs", "soda", "citric", "glyc", "nacl", "lime"]);
    expect((await chem.get<Supplier[]>("/api/suppliers")).body.map((s) => s.id)).toEqual(["atlas", "sahel", "oceane", "lumen", "teranga", "boreal"]);
    expect((await chem.get("/api/lookups")).body).toEqual({ chemists: ["A. Diop", "N. Kane", "S. Fall"], departments: ["Atelier poudres", "Atelier liquides", "Atelier cosmétique"] });
  });

  it("lets only the lab manager change them", async () => {
    const nacl = (await (await lab.as("adiop")).get<Material[]>("/api/materials")).body.find((m) => m.id === "nacl")!;
    for (const who of ["ksow", "mndiaye", "omansour", "adiop", "rgueye"]) {
      const u = await lab.as(who);
      expect((await u.post("/api/materials", { name: "Soude" })).status).toBe(403);
      expect((await u.put("/api/materials/nacl", nacl)).status).toBe(403);
      expect((await u.post("/api/suppliers", { name: "Nouveau" })).status).toBe(403);
    }
  });

  it("creates a material with the next code, and saves its tests", async () => {
    const mgr = await lab.as("fhaddad");
    const made = (await mgr.post<Material>("/api/materials", { name: "  Soude caustique  " })).body;
    expect(made).toMatchObject({ code: "MP-0211", name: "Soude caustique", unit: "kg", kind: "raw", tests: [], suppliers: [] });
    const saved = await mgr.put<Material>(`/api/materials/${made.id}`, { ...made, suppliers: ["atlas"], prod: true,
      tests: [{ id: "pur", name: "Pureté", unit: "%", type: "min", min: 98, max: null, text: "" }, { id: "", name: "Aspect", unit: "", type: "text", min: null, max: null, text: "Paillettes blanches" }] });
    expect(saved.body).toMatchObject({ suppliers: ["atlas"], prod: true, code: "MP-0211" });
    expect(saved.body.tests[1].id).toBeTruthy();
    const { rows } = await lab.db.query("select doc->'tests' as tests from material_history where material_id = $1 order by id", [made.id]);
    expect(rows.map((r) => r.tests.length)).toEqual([0, 2]);
  });

  it("refuses standards that make no sense", async () => {
    const mgr = await lab.as("fhaddad");
    const nacl = (await mgr.get<Material[]>("/api/materials")).body.find((m) => m.id === "nacl")!;
    const put = (tests: unknown[], more = {}) => mgr.put(`/api/materials/nacl`, { ...nacl, ...more, tests });
    expect((await put([{ id: "a", name: "pH", unit: "", type: "range", min: 9, max: 6, text: "" }])).status).toBe(400);
    expect((await put([{ id: "a", name: "Fer", unit: "ppm", type: "max", min: null, max: null, text: "" }])).status).toBe(400);
    expect((await put([...nacl.tests, { id: "x", name: "pureté", unit: "%", type: "min", min: 1, max: null, text: "" }])).status).toBe(400); // listed twice
    expect((await put(nacl.tests, { suppliers: ["nobody"] })).status).toBe(400);
    expect((await mgr.put("/api/materials/unknown", nacl)).status).toBe(404);
  });

  it("does not change receipts already registered when a standard changes", async () => {
    const mgr = await lab.as("fhaddad");
    const nacl = (await mgr.get<Material[]>("/api/materials")).body.find((m) => m.id === "nacl")!;
    await mgr.put("/api/materials/nacl", { ...nacl, stab: true, tests: [{ ...nacl.tests[0], min: 99.9 }] });
    const old = await mgr.receipt("R-0413");
    expect(old.tests.map((t) => t.min)).toEqual([99, null]);
    expect(old.trials).toEqual({ prod: false, stab: false });
    const next = (await mgr.post<Receipt>("/api/receipts", { materialId: "nacl", supplierId: "teranga", qty: "1", unit: "t", lot: "N-1", order: "", prodDate: "", expDate: "", obs: "", coa: "", kind: "sample", application: "" })).body;
    expect(next.tests.map((t) => t.min)).toEqual([99.9]);
    expect(next.trials).toEqual({ prod: false, stab: true });
  });

  it("treats a supplier typed again, with or without accents, as the one already there", async () => {
    const mgr = await lab.as("fhaddad");
    expect((await mgr.post<Supplier>("/api/suppliers", { name: "oceane trading" })).body.id).toBe("oceane");
    const made = (await mgr.post<Supplier>("/api/suppliers", { name: "Nord Chimie" })).body;
    expect((await mgr.post<Supplier>("/api/suppliers", { name: " NORD CHIMIE " })).body.id).toBe(made.id);
    expect((await mgr.get<Supplier[]>("/api/suppliers")).body).toHaveLength(7);
    expect((await mgr.post("/api/suppliers", { name: " " })).status).toBe(400);
  });
});

describe("development files", () => {
  it("opens a new-product file in the name of the person signed in", async () => {
    const made = await (await lab.as("sfall")).post<Project>("/api/projects", { name: "Lessive liquide", requester: "Direction commerciale", brief: "Lessive concentrée.", owner: "F. Haddad" });
    expect(made.body).toMatchObject({ id: "PRJ-008", owner: "S. Fall", status: "testing", stage: 1 });
    expect((await (await lab.as("adiop")).get<Project[]>("/api/projects")).body.map((p) => p.id)).toEqual(["PRJ-008", "PRJ-007", "PRJ-006", "PRJ-004"]);
  });

  it("lets a chemist send a file for decision, and only the manager decide", async () => {
    const chem = await lab.as("adiop"), mgr = await lab.as("fhaddad");
    const file = (await chem.get<Project[]>("/api/projects")).body.find((p) => p.id === "PRJ-007")!;
    const sent = (await chem.put<Project>("/api/projects/PRJ-007", { ...file, status: "decision" })).body;
    expect(sent.status).toBe("decision");
    const forged = { ...file, status: "approved", decision: { kind: "approve", why: "", by: "F. Haddad", at: 1 } };
    expect((await chem.put("/api/projects/PRJ-007", forged)).status).toBe(403);
    // the manager decides on the file as the chemist sent it
    expect((await mgr.put("/api/projects/PRJ-007", { ...sent, status: "rejected", decision: { kind: "reject", why: " " } })).status).toBe(400);
    const done = await mgr.put<Project>("/api/projects/PRJ-007", { ...sent, status: "approved", decision: { kind: "approve", why: "V01 retenue.", by: "Someone else", at: 1 } });
    expect(done.body.decision).toMatchObject({ kind: "approve", by: "F. Haddad" });
    expect(done.body.decision!.at).toBeGreaterThan(1);
    // a closed file stays as it was decided
    expect((await mgr.put("/api/projects/PRJ-007", { ...done.body, status: "testing" })).status).toBe(400);
  });

  const opening = {
    name: "Lessive liquide lavande", base: "Lessive liquide lavande, formule en production", owner: "N. Kane", note: "Objectif : même pouvoir lavant, coût matière −5 %.",
    parts: { "Eau déminéralisée": 70, "Acide sulfonique (LABS)": 12, "Savon": 8, "Enzymes": 2.5, "Parfum lavande": 0.5, "Divers": 7 },
    results: { "pH": "8.2", "Viscosité (mPa·s)": "450", "Aspect": "" },
  };

  it("lets the lab manager or the deputy open a file for an existing product, for the chemist they name, from the formula in production", async () => {
    const mgr = await lab.as("fhaddad"), dep = await lab.as("omansour"), kane = await lab.as("nkane");
    const made = await mgr.post<Development>("/api/developments", opening);
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ id: "DEV-015", name: "Lessive liquide lavande", owner: "N. Kane", status: "testing", version: 1 });
    expect(made.body.versions).toEqual([{ code: "V00", note: "Formule de référence", parts: opening.parts, results: opening.results, createdAt: made.body.createdAt }]);
    expect(made.body.createdAt).toBeGreaterThan(0);
    expect((await dep.post<Development>("/api/developments", { ...opening, name: "Savon de Marseille", owner: "S. Fall" })).body).toMatchObject({ id: "DEV-016", owner: "S. Fall" });
    // the chemist finds it in the list, and works on it as on any file: V00 stays, V01 is made beside it
    const seen = (await kane.get<Development[]>("/api/developments")).body.find((d) => d.id === "DEV-015")!;
    const v01 = { code: "V01", note: "Enzymes −0,5 %", parts: { ...opening.parts, "Enzymes": 2, "Eau déminéralisée": 70.5 }, results: { "pH": "", "Viscosité (mPa·s)": "", "Aspect": "" }, createdAt: 0 };
    expect((await kane.put<Development>("/api/developments/DEV-015", { ...seen, versions: [...seen.versions, v01] })).body.versions.map((v) => v.code)).toEqual(["V00", "V01"]);
    const { rows } = await lab.db.query("select action, target, detail from audit_log where action = 'development.open' order by id");
    expect(rows).toEqual([
      { action: "development.open", target: "DEV-015", detail: { name: "Lessive liquide lavande", owner: "N. Kane" } },
      { action: "development.open", target: "DEV-016", detail: { name: "Savon de Marseille", owner: "S. Fall" } },
    ]);
  });

  it("keeps a formula's components and properties in the order they were written, as the sample files are", async () => {
    const mgr = await lab.as("fhaddad"), chem = await lab.as("nkane");
    const made = (await mgr.post<Development>("/api/developments", opening)).body;
    const read = async () => (await chem.get<Development[]>("/api/developments")).body.find((d) => d.id === made.id)!;
    expect(Object.keys((await read()).versions[0].parts)).toEqual(Object.keys(opening.parts));
    expect(Object.keys((await read()).versions[0].results)).toEqual(Object.keys(opening.results));
    // a version added by the chemist keeps the order too, and so does the copy kept of what it replaced
    const file = await read(), v01 = { ...file.versions[0], code: "V01", note: "Essai" };
    await chem.put("/api/developments/" + made.id, { ...file, versions: [...file.versions, v01] });
    expect(Object.keys((await read()).versions[1].parts)).toEqual(Object.keys(opening.parts));
    const { rows: [kept] } = await lab.db.query("select doc from development_history where development_id = $1", [made.id]);
    expect(Object.keys(kept.doc.versions[0].parts)).toEqual(Object.keys(opening.parts));
    const sample = (await chem.get<Development[]>("/api/developments")).body.find((d) => d.id === "DEV-014")!;
    expect(Object.keys(sample.versions[0].parts)[0]).toBe("Eau déminéralisée");
  });

  it("lets nobody else open one, and only for an active chemist, with a formula that adds up to 100 % and something to compare", async () => {
    for (const who of ["adiop", "ksow", "mndiaye", "rgueye"]) expect((await (await lab.as(who)).post("/api/developments", opening)).status).toBe(403);
    const mgr = await lab.as("fhaddad");
    await lab.db.query("update users set active = false where username = 'sfall'");
    for (const [why, wrong] of [
      ["the lab manager is not a chemist", { owner: "F. Haddad" }], ["nobody of that name", { owner: "Personne" }], ["a chemist switched off", { owner: "S. Fall" }],
      ["99.9 %", { parts: { ...opening.parts, "Divers": 6.9 } }], ["a share above 100", { parts: { "Eau": 120 } }], ["no formula", { parts: {} }],
      ["a component without a name", { parts: { "": 30, "Eau": 70 } }], ["nothing to compare", { results: {} }], ["no name", { name: "  " }], ["no objective", { note: "" }],
    ] as const) expect((await mgr.post("/api/developments", { ...opening, ...wrong })).status, why).toBe(400);
    expect((await lab.db.query("select 1 from developments")).rowCount).toBe(2);
  });

  it("saves the versions of a formula", async () => {
    const chem = await lab.as("adiop");
    const file = (await chem.get<Development[]>("/api/developments")).body.find((d) => d.id === "DEV-014")!;
    const v03 = { code: "V03", note: "Parfum +0,2 %", parts: { ...file.versions[2].parts, "Parfum citron vert": 0.7, "Eau déminéralisée": 74.7 }, results: {}, createdAt: 0 };
    const saved = await chem.put<Development>("/api/developments/DEV-014", { ...file, versions: [...file.versions, v03], owner: "Someone else" });
    expect(saved.body.versions.map((v) => v.code)).toEqual(["V00", "V01", "V02", "V03"]);
    expect(saved.body.owner).toBe("A. Diop");
    expect(saved.body.versions[3].createdAt).toBeGreaterThan(0);
    expect((await chem.put("/api/developments/DEV-013", { ...file, id: "DEV-013" })).status).toBe(400); // already approved
  });

  it("does not let a save erase a colleague's change made since, and keeps every version it replaces", async () => {
    const chem = await lab.as("adiop"), mgr = await lab.as("fhaddad");
    const seen = (await chem.get<Development[]>("/api/developments")).body.find((d) => d.id === "DEV-014")!;
    expect(seen.version).toBe(1);
    // one's own saves in a row, each built on the same screen, all go through
    expect((await chem.put<Development>("/api/developments/DEV-014", { ...seen, note: "Un" })).body.version).toBe(2);
    expect((await chem.put<Development>("/api/developments/DEV-014", { ...seen, note: "Deux" })).body.version).toBe(3);
    // a colleague who had the file open before those saves is refused, not merged
    const refused = await mgr.put("/api/developments/DEV-014", { ...seen, note: "Écrase tout" });
    expect(refused.status).toBe(409);
    expect((await chem.get<Development[]>("/api/developments")).body.find((d) => d.id === "DEV-014")!.note).toBe("Deux");
    const { rows } = await lab.db.query("select version, doc->>'note' as note from development_history where development_id = 'DEV-014' order by version");
    expect(rows.map((x) => x.version)).toEqual([1, 2]);
    expect(rows[1].note).toBe("Un");

    const project = (await chem.get<Project[]>("/api/projects")).body[0];
    expect((await chem.put<Project>(`/api/projects/${project.id}`, { ...project, research: "Piste A" })).body.version).toBe(2);
    expect((await mgr.put(`/api/projects/${project.id}`, { ...project, research: "Piste B" })).status).toBe(409);
  });
});
