/**
 * Files kept with a record: today the supplier's certificate of a delivery.
 * A file is sent first and belongs to nobody; the receipt that names it at registration takes it. What nobody took is removed after a day.
 * Only a PDF or a picture is kept, and which of them it is comes from the file's own first bytes, not from what the browser said.
 */
import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { FILE_MAX, type Attachment } from "../../src/api/lab-api";
import { actor, only, type Actor, type Deps } from "./auth";
import { audit, type Db, type Q } from "./db";
import { fail } from "./errors";

const SIGNATURES: [mime: string, bytes: number[]][] = [
  ["application/pdf", [0x25, 0x50, 0x44, 0x46, 0x2d]], // %PDF-
  ["image/jpeg", [0xff, 0xd8, 0xff]],
  ["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
];
const typeOf = (data: Buffer) => SIGNATURES.find(([, sig]) => sig.every((b, i) => data[i] === b))?.[0];
const EXTENSION: Record<string, string> = { "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png" };

/** The name as the person's computer had it, without anything that is not part of a name, ending as what the file really is. */
function cleanName(raw: unknown, mime: string): string {
  let name = "";
  try { name = decodeURIComponent(typeof raw === "string" ? raw : ""); } catch { /* not a name we can read */ }
  // control characters, and the invisible marks that turn text around ("certificat\u202Efdp.exe" shows as "certificatexe.pdf")
  // eslint-disable-next-line no-control-regex -- control characters are exactly what must not stay in a file name
  name = name.replace(/[\u0000-\u001f\u007f]|\p{Cf}/gu, "").split(/[\\/]/).pop()!.trim().slice(0, 150);
  // the ending says what the bytes are: a picture cannot be saved as a page
  const ext = EXTENSION[mime], base = name.replace(/\.[^.]{0,8}$/, "");
  return (base || "certificat") + (mime === "image/jpeg" && /\.jpe?g$/i.test(name) ? name.slice(name.lastIndexOf(".")) : ext);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Files one person may have sent that no record took yet: one form needs one, and they are dropped after a day. */
const UNCLAIMED_MAX = 20;
/** Files taken in at the same time, for everyone together: each is held in memory until it is written. */
const UPLOADS_AT_ONCE = 4;

/** The receipt takes the file its registration named. Only the person who sent the file can give it to a receipt. */
export async function claimFile(c: Q, a: Actor, fileId: string, receiptId: string): Promise<string> {
  if (!UUID.test(fileId)) return fail("invalid", "Unknown file");
  const { rows: [f] } = await c.query<{ name: string }>("update files set receipt_id = $2 where id = $1::uuid and receipt_id is null and uploaded_by = $3 returning name", [fileId, receiptId, a.uid]);
  return f ? f.name : fail("invalid", "Unknown file");
}

/** Files that no record took: a form that was left, a registration that failed. */
export const dropUnclaimedFiles = (db: Db, now: number) => db.query("delete from files where receipt_id is null and uploaded_at < $1", [new Date(now - 864e5)]);

export function registerFiles(app: FastifyInstance, { db, config }: Deps) {
  let uploading = 0;
  // the body of these requests is the file itself; only the address below accepts one of that size
  app.addContentTypeParser(["application/pdf", "image/jpeg", "image/png", "application/octet-stream"], { parseAs: "buffer" }, (_req, payload, done) => { done(null, payload); });

  // whoever registers a delivery attaches its certificate. Asked before the file is read: nobody else's bytes are taken in.
  // A few files at a time for everyone: more are turned away before their bytes are read, so a flood cannot fill the memory.
  const uploads = {
    onRequest: async (req: FastifyRequest, reply: FastifyReply) => {
      only(actor(req), "wh", "mgr");
      if (uploading >= UPLOADS_AT_ONCE) fail("too_many", "Other files are being sent. Try again in a moment.");
      uploading++;
      // counted out when the answer leaves or the connection drops, whichever comes first
      reply.raw.once("close", () => { uploading--; });
    },
  };
  app.post("/api/files", { bodyLimit: FILE_MAX, ...uploads }, async (req): Promise<Attachment> => {
    const a = actor(req);
    const data = req.body;
    if (!Buffer.isBuffer(data) || !data.length) return fail("invalid", "file_type");
    const mime = typeOf(data);
    if (!mime) return fail("invalid", "file_type");
    const name = cleanName(req.headers["x-file-name"], mime);
    // counted and written one at a time per person: files sent together cannot all pass the count before the first is written
    const f = await db.tx(async (c) => {
      await c.query("select pg_advisory_xact_lock(hashtext('files:' || $1))", [a.uid]);
      const { rows: [waiting] } = await c.query<{ n: number }>("select count(*)::int as n from files where uploaded_by = $1 and receipt_id is null", [a.uid]);
      if (waiting.n >= UNCLAIMED_MAX) return fail("too_many", "Too many files sent without a registration. Register the delivery, or try again tomorrow.");
      const { rows: [f] } = await c.query<{ id: string }>(
        "insert into files (name, mime, size, sha256, data, uploaded_by, uploaded_at) values ($1, $2, $3, $4, $5, $6, $7) returning id",
        [name, mime, data.length, createHash("sha256").update(data).digest("hex"), data, a.uid, new Date(config.now())]);
      return f;
    });
    await audit(db, a, "file.upload", f.id, { name, mime, size: data.length });
    return { id: f.id, name, size: data.length, mime };
  });

  // The certificate came with the delivery: the lab, quality and the warehouse open it. Not Purchasing: a certificate of
  // analysis lists results against the standard, which Purchasing does not see.
  // sent as stored: a PDF or a picture is already compressed
  app.get<{ Params: { id: string } }>("/api/files/:id", { compress: false }, async (req, reply) => {
    const a = actor(req);
    if (!UUID.test(req.params.id) || a.role === "pur") return fail("not_found");
    const { rows: [f] } = await db.query("select name, mime, data, receipt_id, uploaded_by from files where id = $1::uuid", [req.params.id]);
    // a file no record took yet is only its sender's
    if (!f || (!f.receipt_id && f.uploaded_by !== a.uid)) return fail("not_found");
    // a picture is shown; a PDF is saved and opened outside the browser, where what it may carry cannot act for the person on this site
    const how = f.mime === "application/pdf" ? "attachment" : "inline";
    return reply
      .header("content-type", f.mime)
      .header("content-disposition", `${how}; filename*=UTF-8''${encodeURIComponent(f.name)}`)
      .header("content-security-policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox")
      .header("cache-control", "private, no-store")
      .send(f.data as Buffer);
  });
}
