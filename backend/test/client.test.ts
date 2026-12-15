/**
 * The screens' own HTTP client against the real server.
 * Both were written apart; here each call the screens make goes through every address and every body, so they cannot drift.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHttpApi } from "../../src/api/http-api";
import { ApiError } from "../../src/api/lab-api";
import { PEOPLE } from "../../src/api/seed";
import { blankFilter, DEFAULT_SORT, KINDS } from "../../src/domain/archive";
import { periodStart, weekStarts } from "../../src/domain/reports";
import { evaluate } from "../../src/domain/rules";
import { START, start } from "./harness";

let lab: Awaited<ReturnType<typeof start>>;
let cookie = "";
const signedOut = vi.fn();

/** What the browser does: the request goes to this site, with this person's cookie. */
const browser: typeof fetch = async (input, init) => {
  // a file travels as its bytes
  const body = init?.body instanceof Blob ? Buffer.from(await init.body.arrayBuffer()) : (init?.body as string | undefined);
  const res = await lab.app.inject({
    method: (init?.method ?? "GET") as "GET", url: String(input), payload: body,
    headers: { ...(init?.headers as Record<string, string>), ...(cookie ? { cookie } : {}) },
  });
  return new Response(res.body, { status: res.statusCode, headers: { "content-type": String(res.headers["content-type"] ?? "application/json") } });
};
const be = async (username: string) => { await lab.as(username); cookie = lab.cookieOf(username)!; };

beforeAll(async () => {
  lab = await start();
  vi.stubGlobal("fetch", browser);
  vi.stubGlobal("window", { dispatchEvent: signedOut });
});
beforeEach(async () => { await lab.reset(); cookie = ""; signedOut.mockClear(); });
afterAll(async () => { vi.unstubAllGlobals(); await lab.stop(); });

const api = createHttpApi();
// the server reads who acts from the session; the screens still pass a person, as the browser-only demo needs one
const { wh, qc, dep, chem, mgr } = PEOPLE;
const state = (r: Parameters<typeof evaluate>[0]) => evaluate(r).state;

describe("the screens' client and the server", () => {
  it("takes a delivery from the gate to an accepted result, one person after the other", async () => {
    await be("ksow");
    const made = await api.registerReceipt(wh, { materialId: "nacl", supplierId: "teranga", qty: "30", unit: "t", lot: "TD-2612-09", order: "BC-1209", prodDate: "01/12/2026", expDate: "12/2029", obs: "", coa: "", kind: "delivery", application: "Usine du Mali" });
    expect(made).toMatchObject({ name: "Chlorure de sodium", registeredBy: "K. Sow", lot: "TD-2612-09" });
    expect(made.tests).toEqual([]); // the warehouse registers, and is never sent the lab's side of the record

    await be("mndiaye");
    expect(state(await api.checkQuality(qc, made.id, { result: "ok", notes: "", samples: 2 }))).toBe("distribute");

    await be("omansour");
    expect((await api.listLookups()).chemists).toContain("N. Kane");
    expect(state(await api.assignSample(dep, made.id, ["N. Kane"]))).toBe("take");

    await be("nkane");
    const taken = await api.takeSample(chem, made.id, "LAB-09");
    expect(taken).toMatchObject({ chemist: "N. Kane", taken: { code: "LAB-09" } });
    const [first, second] = taken.tests;
    expect(await api.setResult(chem, made.id, first.id, "lab", "99.6")).toMatchObject({ before: "testing", after: "testing", becameFail: false });
    const last = await api.setResult(chem, made.id, second.id, "lab", "0.1");
    expect(state(last.receipt)).toBe("accepted");
    expect(await api.canUndo(chem, made.id)).toBe(true);
    expect(state(await api.undo(chem, made.id))).toBe("testing");
    await api.setResult(chem, made.id, second.id, "lab", "0.1");

    await lab.release();
    await be("ksow");
    const told = (await api.listReceipts()).find((r) => r.id === made.id)!;
    expect(state(told)).toBe("accepted");
    const notices = await api.listNotices("wh");
    const mine = notices.find((n) => n.rid === made.id && n.kind === "informed")!;
    expect(mine).toMatchObject({ args: { value: "accepted" }, read: false });
    await api.markNoticeRead(mine.id);
    expect((await api.listNotices("wh")).find((n) => n.id === mine.id)?.read).toBe(true);
  });

  it("carries the manager's decision and its reason, and the extra trials", async () => {
    await be("fhaddad");
    const rejected = await api.decide(mgr, "R-0411", "reject", "Humidité hors norme.");
    expect(rejected.decision).toMatchObject({ kind: "reject", why: "Humidité hors norme.", by: "F. Haddad" });
    expect(await api.canUndo(mgr, "R-0411")).toBe(true);

    await be("adiop");
    const open = (await api.listReceipts()).find((r) => r.id === "R-0409")!;
    expect(state(open)).toBe("trials");
    const saved = await api.saveTrials(chem, "R-0409", { ...open.extras!, prod: { dept: "Atelier poudres", qty: "50 kg", obs: "RAS", verdict: "ok" } });
    expect(saved.extras?.prod).toMatchObject({ dept: "Atelier poudres", verdict: "ok" });
    await expect(api.finishTrials(chem, "R-0409")).rejects.toMatchObject({ code: "invalid" }); // the other trial is still open
  });

  it("keeps the lab's lists: materials with their standards, suppliers, the two kinds of development file", async () => {
    await be("fhaddad");
    const [materials, suppliers] = await Promise.all([api.listMaterials(), api.listSuppliers()]);
    const glyc = materials.find((m) => m.id === "glyc")!;
    const kept = await api.saveMaterial(mgr, { ...glyc, tests: glyc.tests.map((t, i) => (i === 0 ? { ...t, name: "Aspect visuel" } : t)) });
    expect(kept.tests[0].name).toBe("Aspect visuel");
    expect((await api.createMaterial(mgr, "Parfum citron")).name).toBe("Parfum citron");
    const added = await api.addSupplier(mgr, "Atlas Chimie Dakar");
    expect(suppliers.some((s) => s.id === added.id)).toBe(false);

    const project = await api.createProject(mgr, { name: "Savon liquide doux", requester: "Marketing", brief: "Sans parfum." });
    expect(project).toMatchObject({ name: "Savon liquide doux", requester: "Marketing" });
    expect((await api.saveProject(mgr, { ...project, research: "Base végétale." })).research).toBe("Base végétale.");
    const [development] = await api.listDevelopments();
    expect((await api.saveDevelopment(mgr, development)).id).toBe(development.id);
    expect((await api.listProjects()).some((p) => p.id === project.id)).toBe(true);
  });

  it("asks for a page of the archive, the figures of a report, one old record, and sends a certificate", async () => {
    await be("ksow");
    // the certificate, sent as the browser sends a chosen file
    const file = new File([Buffer.from("%PDF-1.4\n%%EOF\n")], "Certificat lot 12 – été.pdf", { type: "application/pdf" });
    const kept = await api.uploadFile(wh, file);
    expect(kept).toMatchObject({ name: "Certificat lot 12 – été.pdf", mime: "application/pdf", size: file.size });
    const made = await api.registerReceipt(wh, { materialId: "nacl", supplierId: "teranga", qty: "30", unit: "t", lot: "TD-2612-12", order: "", prodDate: "", expDate: "", obs: "", coa: kept.name, coaFile: kept.id, kind: "delivery", application: "" });
    expect(made).toMatchObject({ coa: kept.name, coaFile: kept.id });
    // where the screens point the link of the certificate is an address the server answers
    const served = await lab.app.inject({ method: "GET", url: api.fileHref(kept.id)!, headers: { cookie } });
    expect(served.statusCode).toBe(200);
    expect(served.rawPayload.toString()).toBe("%PDF-1.4\n%%EOF\n");
    await expect(api.uploadFile(wh, new File(["just text"], "notes.pdf", { type: "application/pdf" }))).rejects.toMatchObject({ code: "invalid", message: "file_type" });

    expect(await api.receiptHints("nacl", "teranga", "td-2612-12")).toMatchObject({ known: true, duplicate: made.id, last: { unit: "t" } });
    expect((await api.getReceipt(made.id)).lot).toBe("TD-2612-12");
    await expect(api.getReceipt("R-9999")).rejects.toMatchObject({ code: "not_found" });

    const page = await api.searchArchive(wh, { filter: { ...blankFilter(), q: "td-2612-12" }, since: 0, sort: DEFAULT_SORT, kinds: [...KINDS], limit: 12 });
    expect(page).toMatchObject({ total: 1, rows: [{ id: made.id, kind: "raw", lot: "TD-2612-12", supplier: "Teranga Distribution", state: "check" }] });
    await be("fhaddad");
    const report = await api.getReport(mgr, { since: periodStart("month", START), weeks: weekStarts(START), limit: 5 });
    expect(report).toMatchObject({ received: 39, open: 7 });
    expect(report.weeks).toHaveLength(8);
    expect(report.ncRows.length).toBeGreaterThan(0);
    // an alert names its receipt itself, so the screen needs nothing else to show it
    expect((await api.listNotices("mgr")).find((n) => n.rid === "R-0411")).toMatchObject({ name: "Acide citrique monohydraté" });
  });

  it("turns the server's refusals into the codes the screens act on", async () => {
    await expect(api.listReceipts()).rejects.toBeInstanceOf(ApiError);
    await expect(api.listReceipts()).rejects.toMatchObject({ code: "unauthorized" });
    // nobody is signed in any more: the page goes back to the sign-in form
    expect(signedOut).toHaveBeenCalled();

    await be("ksow");
    await expect(api.decide(wh, "R-0411", "reject", "Non.")).rejects.toMatchObject({ code: "forbidden" });
    await expect(api.checkQuality(wh, "R-9999", { result: "ok", notes: "", samples: 1 })).rejects.toMatchObject({ code: "forbidden" });
    await be("mndiaye");
    await expect(api.checkQuality(qc, "R-9999", { result: "ok", notes: "", samples: 1 })).rejects.toMatchObject({ code: "not_found" });
    await expect(api.undo(qc, "R-0415")).rejects.toMatchObject({ code: "nothing_to_undo" });
  });
});
