/** The web addresses of the receipt workflow and of the alerts. Each one names the person from their session and answers with what that person may see. */
import type { FastifyInstance } from "fastify";
import type { QcInput, RegisterInput } from "../../src/api/lab-api";
import { parseDate } from "../../src/domain/rules";
import type { ExtraTrials, Notice } from "../../src/domain/types";
import { seesResults } from "../../src/domain/queues";
import { archiveQuery, report, reportQuery, searchArchive } from "./archive";
import { actor, only, type Actor, type Deps } from "./auth";
import type { Row } from "./db";
import { fail } from "./errors";
import { present, type ReceiptDoc } from "./present";
import type { Receipts } from "./receipts";
import { body, list, need, oneOf, text } from "./validate";

type ById = { Params: { id: string } };

const dateText = (x: unknown, field: string) => { const s = text(x, field, 20).trim(); return s && !parseDate(s) ? fail("invalid", `${field} is not a date`) : s; };
const verdict = (x: unknown) => oneOf(x ?? "", "verdict", ["", "ok", "nok"] as const);

function registerInput(x: unknown): RegisterInput {
  const b = body(x);
  return {
    materialId: need(b.materialId, "materialId", 64), supplierId: need(b.supplierId, "supplierId", 64),
    qty: need(b.qty, "qty", 40), unit: text(b.unit, "unit", 16).trim(), lot: need(b.lot, "lot", 80), order: text(b.order, "order", 80),
    prodDate: dateText(b.prodDate, "prodDate"), expDate: dateText(b.expDate, "expDate"),
    obs: text(b.obs, "obs", 2000), coa: text(b.coa, "coa", 200), coaFile: text(b.coaFile, "coaFile", 64) || undefined, kind: b.kind === "sample" ? "sample" : "delivery", application: text(b.application, "application", 200),
    key: registerKey(b.key),
  };
}
/** The form's own key for this delivery: random, so long enough that two forms never share one. */
const registerKey = (x: unknown) => { const k = text(x, "key", 64).trim(); return !k ? undefined : /^[\w-]{16,64}$/.test(k) ? k : fail("invalid", "key is not a key"); };

function trialsInput(x: unknown): ExtraTrials {
  const b = body(x);
  const prod = b.prod == null ? null : body(b.prod), stab = b.stab == null ? null : body(b.stab);
  return {
    prod: prod && { dept: text(prod.dept, "dept", 80), qty: text(prod.qty, "qty", 40), obs: text(prod.obs, "obs", 1000), verdict: verdict(prod.verdict) },
    stab: stab && {
      days: Number(stab.days) || 0, start: 0,
      rows: list(stab.rows, "rows", 10).map((row) => { const y = body(row); return { kind: oneOf(y.kind, "kind", ["thermal", "light"] as const), cond: text(y.cond, "cond", 40), prop: text(y.prop, "prop", 80), before: text(y.before, "before", 200), after: text(y.after, "after", 200), verdict: verdict(y.verdict) }; }),
    },
    done: false,
  };
}

const toNotice = (n: Row, a: Actor): Notice => ({
  id: n.id, to: n.to_role ?? a.role, kind: n.kind, rid: n.receipt_id, t: new Date(n.created_at).getTime(), read: n.read,
  args: { ...(n.test ? { test: n.test } : {}), ...(n.value ? { value: n.value } : {}), ...(n.why ? { why: n.why } : {}) },
  // the receipt may have left the working list long ago: the alert still says which material it is about
  name: n.name,
});

export function registerReceiptRoutes(app: FastifyInstance, { db }: Deps, receipts: Receipts) {
  const names = async () => new Map<string, string>((await db.query<{ id: string; name: string }>("select id, name from users")).rows.map((u) => [u.id, u.name]));
  const show = async (a: Actor, r: ReceiptDoc) => present(r, a.role, await names());

  app.get("/api/receipts", async (req) => {
    const a = actor(req), [docs, who] = await Promise.all([receipts.list(), names()]);
    return docs.map((r) => present(r, a.role, who));
  });

  app.post("/api/receipts", async (req) => { const a = actor(req); return show(a, await receipts.register(a, registerInput(req.body))); });

  // one receipt, however old: opened from the archive, a report or an old alert
  app.get<ById>("/api/receipts/:id", async (req) => { const a = actor(req); return show(a, await receipts.one(req.params.id)); });

  // before a delivery is registered: was this material received before, in which unit, and is this lot already here?
  app.post("/api/receipts/hints", async (req) => {
    const a = actor(req), b = body(req.body);
    only(a, "wh", "mgr");
    return receipts.hints(need(b.materialId, "materialId", 64), text(b.supplierId, "supplierId", 64), text(b.lot, "lot", 80));
  });

  /* ---------- the archive and the reports: asked of every record there is, answered with one page ---------- */
  app.post("/api/archive/search", async (req) => searchArchive(db, seesResults(actor(req).role), archiveQuery(req.body)));
  app.post("/api/reports/summary", async (req) => report(db, seesResults(actor(req).role), reportQuery(req.body)));

  app.post<ById>("/api/receipts/:id/check", async (req) => {
    const a = actor(req), b = body(req.body);
    const input: QcInput = { result: oneOf(b.result, "result", ["ok", "remarks"] as const), notes: text(b.notes, "notes", 1000), samples: Number(b.samples) || 1 };
    return show(a, await receipts.check(a, req.params.id, input));
  });

  app.post<ById>("/api/receipts/:id/assign", async (req) => {
    const a = actor(req), chemists = list(body(req.body).chemists, "chemists", 30).map((x) => text(x, "chemist", 60));
    return show(a, await receipts.assign(a, req.params.id, chemists));
  });

  app.post<ById>("/api/receipts/:id/hand-over", async (req) => {
    const a = actor(req);
    return show(a, await receipts.handOver(a, req.params.id, text(body(req.body).chemist, "chemist", 60)));
  });

  app.post<ById>("/api/receipts/:id/take", async (req) => { const a = actor(req); return show(a, await receipts.take(a, req.params.id, text(body(req.body).code, "code", 60))); });

  app.put<{ Params: { id: string; testId: string } }>("/api/receipts/:id/results/:testId", async (req) => {
    const a = actor(req), b = body(req.body);
    const out = await receipts.setResult(a, req.params.id, req.params.testId, oneOf(b.field, "field", ["lab", "sup"] as const), text(b.value, "value", 40));
    return { ...out, receipt: await show(a, out.receipt) };
  });

  app.put<ById>("/api/receipts/:id/trials", async (req) => { const a = actor(req); return show(a, await receipts.saveTrials(a, req.params.id, trialsInput(req.body))); });
  app.post<ById>("/api/receipts/:id/trials/finish", async (req) => { const a = actor(req); return show(a, await receipts.finishTrials(a, req.params.id)); });

  app.post<ById>("/api/receipts/:id/decision", async (req) => {
    const a = actor(req), b = body(req.body);
    return show(a, await receipts.decide(a, req.params.id, oneOf(b.kind, "kind", ["resample", "retest", "concession", "reject"] as const), text(b.why, "why", 1000)));
  });

  app.post<{ Params: { id: string } }>("/api/receipts/:id/correction/confirm", async (req) => {
    const a = actor(req);
    return show(a, await receipts.confirmCorrection(a, req.params.id));
  });

  app.post<ById>("/api/receipts/:id/undo", async (req) => { const a = actor(req); return show(a, await receipts.undo(a, req.params.id)); });
  app.get<ById>("/api/receipts/:id/can-undo", async (req) => ({ can: await receipts.canUndo(actor(req), req.params.id) }));

  /* ---------- alerts: those sent to me, and those sent to everyone with my role ---------- */
  app.get("/api/notices", async (req) => {
    const a = actor(req);
    const { rows } = await db.query(
      `select n.*, (r.user_id is not null) as read, x.name from notices n
       join receipts x on x.id = n.receipt_id
       left join notice_reads r on r.notice_id = n.id and r.user_id = $1
       where n.to_user = $1 or n.to_role = $2 order by n.created_at desc limit 50`, [a.uid, a.role]);
    return rows.map((n) => toNotice(n, a));
  });

  app.post<ById>("/api/notices/:id/read", async (req) => {
    const a = actor(req);
    await db.query(
      `insert into notice_reads (notice_id, user_id)
       select n.id, $2::uuid from notices n where n.id::text = $1 and (n.to_user = $2::uuid or n.to_role = $3) on conflict do nothing`, [req.params.id, a.uid, a.role]);
    return { ok: true };
  });
}
