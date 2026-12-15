/** The supplier's certificate: a real file, kept with the receipt it came with. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FILE_MAX } from "../../src/api/lab-api";
import type { Receipt } from "../../src/domain/types";
import { start } from "./harness";

let lab: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { lab = await start(); });
beforeEach(() => lab.reset());
afterAll(() => lab.stop());

const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const delivery = (more: Record<string, unknown> = {}) => ({ materialId: "nacl", supplierId: "teranga", qty: "30", unit: "t", lot: "TD-2612-31", order: "", prodDate: "", expDate: "", obs: "", coa: "", kind: "delivery", application: "", ...more });

describe("files", () => {
  it("keeps the certificate with the delivery, and gives it back byte for byte to the lab, quality and the warehouse; not to Purchasing", async () => {
    const wh = await lab.as("ksow");
    const sent = await wh.upload(PDF, "application/pdf", "Certificat d'analyse – lot 31.pdf");
    expect(sent.status).toBe(200);
    expect(sent.body).toMatchObject({ name: "Certificat d'analyse – lot 31.pdf", mime: "application/pdf", size: PDF.length });
    // the name the form typed is not what counts: the receipt carries the name of the file that was kept
    const made = (await wh.post<Receipt>("/api/receipts", delivery({ coa: "anything.exe", coaFile: sent.body.id }))).body;
    expect(made).toMatchObject({ coa: "Certificat d'analyse – lot 31.pdf", coaFile: sent.body.id });
    for (const who of ["ksow", "mndiaye", "adiop", "fhaddad"]) {
      const person = await lab.as(who);
      expect((await person.receipt(made.id)).coaFile).toBe(sent.body.id);
      const file = await person.download(sent.body.id);
      expect(file.statusCode).toBe(200);
      expect(file.headers["content-type"]).toBe("application/pdf");
      // a PDF is saved and opened outside the browser; whatever it carries cannot act on this site
      expect(file.headers["content-disposition"]).toBe(`attachment; filename*=UTF-8''${encodeURIComponent("Certificat d'analyse – lot 31.pdf")}`);
      expect(file.headers["content-security-policy"]).toContain("sandbox");
      expect(file.headers["x-content-type-options"]).toBe("nosniff");
      expect(file.headers["cache-control"]).toContain("no-store");
      expect(file.rawPayload.equals(PDF)).toBe(true);
    }
    // a certificate of analysis lists results against the standard: Purchasing sees its name, not the file
    const pur = await lab.as("rgueye");
    expect(await pur.receipt(made.id)).toMatchObject({ coa: "Certificat d'analyse – lot 31.pdf" });
    expect((await pur.receipt(made.id)).coaFile).toBeUndefined();
    expect((await pur.download(sent.body.id)).statusCode).toBe(404);
    const { rows } = await lab.db.query("select action, target from audit_log where action = 'file.upload'");
    expect(rows).toEqual([{ action: "file.upload", target: sent.body.id }]);
  });

  it("names a file as what it is, without the marks that turn text around", async () => {
    const wh = await lab.as("ksow");
    expect((await wh.upload(PDF, "application/pdf", "certificat\u202Egpj.exe")).body.name).toBe("certificatgpj.pdf");
    expect((await wh.upload(PDF, "application/pdf", "page.html")).body.name).toBe("page.pdf");
    expect((await wh.upload(PDF, "application/pdf", "COA lot 7.PDF")).body.name).toBe("COA lot 7.pdf");
  });

  it("reads what a file is from the file itself", async () => {
    const wh = await lab.as("ksow");
    // a page that calls itself a picture
    expect(await wh.upload(Buffer.from("<html><script>alert(1)</script></html>"), "image/png", "photo.png")).toMatchObject({ status: 400, body: { error: { message: "file_type" } } });
    expect(await wh.upload(Buffer.from("MZ\u0090\u0000 not a document"), "application/pdf", "certificat.pdf")).toMatchObject({ status: 400, body: { error: { message: "file_type" } } });
    expect((await wh.upload(Buffer.alloc(0), "application/pdf", "vide.pdf")).status).toBe(400);
    // a picture sent as "some file" is kept as the picture it is, and a path is not part of a name
    const png = await wh.upload(PNG, "application/octet-stream", "..\\..\\etc/passwd/scan.png");
    expect(png).toMatchObject({ status: 200, body: { mime: "image/png", name: "scan.png" } });
    expect((await wh.download(png.body.id)).headers["content-type"]).toBe("image/png");
    expect((await wh.upload(PNG, "image/png", "")).body.name).toBe("certificat.png");
    // too large
    const big = Buffer.concat([PDF, Buffer.alloc(FILE_MAX)]);
    expect(await wh.upload(big, "application/pdf", "gros.pdf")).toMatchObject({ status: 413, body: { error: { message: "file_size" } } });
    // other addresses do not take a megabyte more because the body says it is a file
    const res = await lab.app.inject({ method: "POST", url: "/api/receipts", payload: Buffer.alloc(2 * 1024 * 1024, 1), headers: { "x-requested-with": "madar", "content-type": "application/pdf", cookie: lab.cookieOf("ksow")! } });
    expect(res.statusCode).toBe(413);
  });

  it("takes files only from those who register, and gives a receipt only the file its sender attached", async () => {
    for (const who of ["mndiaye", "adiop", "omansour", "rgueye"]) expect((await (await lab.as(who)).upload(PDF, "application/pdf", "c.pdf")).status).toBe(403);
    const none = await lab.app.inject({ method: "POST", url: "/api/files", payload: PDF, headers: { "x-requested-with": "madar", "content-type": "application/pdf" } });
    expect(none.statusCode).toBe(401);
    const [wh, mgr] = [await lab.as("ksow"), await lab.as("fhaddad")];
    const mine = (await wh.upload(PDF, "application/pdf", "c.pdf")).body.id as string;
    // nobody else can open it, or attach it, before a receipt took it
    expect((await mgr.download(mine)).statusCode).toBe(404);
    expect((await wh.download(mine)).statusCode).toBe(200);
    expect((await mgr.post("/api/receipts", delivery({ kind: "sample", coaFile: mine }))).status).toBe(400);
    expect((await wh.post("/api/receipts", delivery({ coaFile: "not-a-file" }))).status).toBe(400);
    // a refused registration leaves no receipt behind
    expect((await wh.post<{ rows: unknown[]; total: number }>("/api/archive/search", { filter: { q: "TD-2612-31", period: "all", module: "", stage: "", supplier: "", material: "", state: "", chemist: "" }, since: 0, sort: { key: "date", dir: -1 }, limit: 5 })).body.total).toBe(0);
    const first = (await wh.post<Receipt>("/api/receipts", delivery({ coaFile: mine }))).body;
    expect(first.coaFile).toBe(mine);
    // a file belongs to one receipt
    expect((await wh.post("/api/receipts", delivery({ lot: "TD-2612-32", coaFile: mine }))).status).toBe(400);
    expect((await mgr.download("00000000-0000-4000-8000-000000000000")).statusCode).toBe(404);
    expect((await mgr.download("nonsense")).statusCode).toBe(404);
  });

  it("answers a malformed file address with 'not found', and refuses a pile of files no registration took", async () => {
    const wh = await lab.as("ksow");
    expect((await wh.download("-".repeat(36))).statusCode).toBe(404);
    for (let i = 0; i < 20; i++) expect((await wh.upload(PDF, "application/pdf", `c${i}.pdf`)).status).toBe(200);
    expect((await wh.upload(PDF, "application/pdf", "c21.pdf")).status).toBe(429);
  });

  it("removes after a day the files no receipt took", async () => {
    const wh = await lab.as("ksow");
    const left = (await wh.upload(PDF, "application/pdf", "oublié.pdf")).body.id as string;
    const kept = (await wh.upload(PNG, "image/png", "gardé.png")).body.id as string;
    await wh.post("/api/receipts", delivery({ coaFile: kept }));
    const kept_ = async () => (await lab.db.query("select id from files")).rows.map((x) => x.id as string).sort();
    lab.tick(23 * 36e5);
    await lab.tidy();
    expect(await kept_()).toEqual([left, kept].sort());
    lab.tick(2 * 36e5);
    await lab.tidy();
    expect(await kept_()).toEqual([kept]);
  });
});
