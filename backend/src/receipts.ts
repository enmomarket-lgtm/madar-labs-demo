/**
 * A receipt, from registration to the decision. The same steps the browser demo played, now for real:
 * each one checks who is asking, derives every verdict from the stored standard, and is written with its trail in one transaction.
 */
import { randomBytes } from "node:crypto";
import type { QcInput, ReceiptHints, RegisterInput } from "../../src/api/lab-api";
import { correctedFailures, deviations, evaluate, failedTrials, isLocked, judge, trialsMissing, trialsTooEarly } from "../../src/domain/rules";
import type { Evaluation, ExtraTrials, LogEntry, NoticeKind, ReceiptState, RoleId, TestSpec, Verdict } from "../../src/domain/types";
import { indexReceipt } from "./archive";
import { only, type Actor, type Deps } from "./auth";
import { audit, type Client, type Q, type Row } from "./db";
import { fail } from "./errors";
import { announce } from "./events";
import { claimFile } from "./files";
import { queueMail } from "./mail";
import type { ReceiptDoc } from "./present";

const uid = (p: string) => p + randomBytes(6).toString("base64url");
const clone = <T,>(x: T): T => structuredClone(x);
const date = (ms: number | null | undefined) => (ms == null ? null : new Date(ms));
export const receiptId = (num: number) => "R-" + String(num).padStart(4, "0");

type To = { role: RoleId } | { user: string | undefined };
type NoticeArgs = { test?: string; value?: string; why?: string };

export interface ResultOutcome {
  receipt: ReceiptDoc;
  before: ReceiptState;
  after: ReceiptState;
  becameFail: boolean;
  corrected: boolean;
}

/** Writes a receipt with the columns copied from it, and its line in the archive. Used by the service and by the demo import. */
export async function saveReceipt(c: Q, r: ReceiptDoc, created = false) {
  const p = [r.id, evaluate(r).state, date(r.release?.at), !!r.release?.sent, date(r.doneAt), r.ids.chemist ?? null, r.ids.assignedTo ?? [], JSON.stringify(r)];
  if (!created) await c.query("update receipts set state = $2, release_at = $3, released = $4, done_at = $5, chemist_id = $6, assigned_ids = $7::uuid[], doc = $8::jsonb, version = version + 1, updated_at = now() where id = $1", p);
  else await c.query(
    `insert into receipts (id, state, release_at, released, done_at, chemist_id, assigned_ids, doc, num, material_id, supplier_id, name, lot, order_no, kind, application, created_at)
     values ($1, $2, $3, $4, $5, $6, $7::uuid[], $8::jsonb, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
    [...p, Number(r.id.replace(/\D/g, "")), r.materialId, r.supplierId, r.name, r.lot, r.order, r.kind ?? "delivery", r.application ?? "", date(r.createdAt)]);
  await indexReceipt(c, r);
  // every open screen hears that receipts changed, once this is kept
  await announce(c, "receipts");
}

/**
 * Where production trials run. The list fills itself: a department typed for the first time is offered to the next person,
 * and one typed again, whatever its capitals, keeps its first spelling.
 */
async function knownDepartment(c: Q, name: string): Promise<string> {
  if (!name) return name;
  const { rows: [known] } = await c.query<{ name: string }>("select name from departments where lower(name) = lower($1)", [name]);
  if (known) return known.name;
  await c.query("insert into departments (name, position) select $1, coalesce(max(position), -1) + 1 from departments on conflict do nothing", [name]);
  return name;
}

export function createReceipts({ db, config }: Deps) {
  const now = config.now;

  /* ---------- small tools shared by the steps ---------- */
  const log = (r: ReceiptDoc, who: string, key: string, args: LogEntry["args"] = {}, tone: LogEntry["tone"] = "") => { r.log.push({ id: uid("l"), t: now(), who, key, args, tone }); };

  /** An alert replaces an older one about the same thing, so nobody is told twice. */
  async function notify(c: Q, to: To, kind: NoticeKind, rid: string, args: NoticeArgs = {}, by?: Actor) {
    const role = "role" in to ? to.role : null, user = "user" in to ? to.user ?? null : null;
    if (!role && !user) return;
    await c.query("delete from notices where receipt_id = $1 and kind = $2 and test = $3 and to_role is not distinct from $4 and to_user is not distinct from $5::uuid", [rid, kind, args.test ?? "", role, user]);
    const { rows: [n] } = await c.query("insert into notices (to_role, to_user, kind, receipt_id, test, value, why, created_at) values ($1, $2::uuid, $3, $4, $5, $6, $8, $7) returning id", [role, user, kind, rid, args.test ?? "", args.value ?? "", new Date(now()), args.why ?? ""]);
    // the same alert, by e-mail, to those who asked for it; `by` took the step and is not written to about it
    await queueMail(c, config.mail, { id: n.id, kind, rid, test: args.test ?? "", role, user }, now(), by?.uid);
  }
  const dropNotice = (c: Q, rid: string, kind: NoticeKind, test?: string) => c.query("delete from notices where receipt_id = $1 and kind = $2 and ($3::text is null or test = $3)", [rid, kind, test ?? null]);
  const noticesOf = async (c: Q, rid: string): Promise<Row[]> => (await c.query("select * from notices where receipt_id = $1", [rid])).rows;

  /**
   * What the receipt looked like before a final step, and who took the step: only that person can take it back.
   * The version it is kept for is written when the step is (see `step`): anything saved after it, and the step can no longer be taken back.
   */
  const keepUndo = (c: Q, rid: string, by: Actor, doc: ReceiptDoc, notices: Row[]) => c.query(
    `insert into receipt_undo (receipt_id, by_id, by_role, doc, notices, version) values ($1, $2, $3, $4::jsonb, $5::jsonb, null)
     on conflict (receipt_id) do update set by_id = excluded.by_id, by_role = excluded.by_role, doc = excluded.doc, notices = excluded.notices, version = null, created_at = now()`,
    [rid, by.uid, by.role, JSON.stringify(doc), JSON.stringify(notices)]);
  const snapshot = async (c: Q, r: ReceiptDoc, a: Actor) => { await keepUndo(c, r.id, a, r, await noticesOf(c, r.id)); };
  /** Whether this person may take back the step kept: they took it, in the role they still hold. Anyone else gets the same
   *  answer as when there is nothing to take back, so the answer says nothing about the record. */
  const mayUndo = (snap: Row | undefined, a: Actor) => !!snap && snap.by_id === a.uid && (snap.by_role == null || snap.by_role === a.role);
  const forgetUndo = (c: Q, rid: string) => c.query("delete from receipt_undo where receipt_id = $1", [rid]);

  async function load(c: Q, id: string): Promise<ReceiptDoc> {
    // the row is held until the step is written, so two people cannot change one receipt at the same instant
    const { rows } = await c.query("select doc from receipts where id = $1 for update", [id]);
    return rows[0] ? (rows[0].doc as ReceiptDoc) : fail("not_found", `No receipt ${id}`);
  }
  /** One step on one receipt: read it, change it, write it, or nothing at all. A step that can be taken back is kept with the version it made. */
  const step = <T,>(id: string, run: (c: Client, r: ReceiptDoc) => Promise<T>) => db.tx(async (c) => {
    const out = await run(c, await load(c, id));
    await c.query("update receipt_undo u set version = r.version from receipts r where u.receipt_id = $1 and r.id = u.receipt_id and u.version is null", [id]);
    return out;
  });

  /** Results belong to the chemist who took the sample, whoever it was first given to. */
  const mine = (a: Actor, r: ReceiptDoc) => { only(a, "chem"); if (r.ids.chemist !== a.uid) fail("forbidden", "Another chemist took this sample"); };

  function startTrials(r: ReceiptDoc) {
    // what the material needed when the delivery was registered; later edits to the material do not change this receipt
    const m = r.trials;
    if (r.extras || !m || !(m.prod || m.stab)) return;
    const asp = r.tests.find((t) => t.type === "text");
    r.extras = {
      prod: m.prod ? { dept: "", qty: "", obs: "", verdict: "" } : null,
      stab: m.stab ? { days: 15, start: now(), rows: (["thermal", "light"] as const).map((kind) => ({ kind, cond: kind === "thermal" ? "oven" : "uv", prop: "Aspect", before: asp ? asp.text : "", after: "", verdict: "" as const })) } : null,
      done: false,
    };
  }

  async function settle(c: Q, r: ReceiptDoc, a: Actor, before: Evaluation, keep: () => Promise<unknown>) {
    const after = evaluate(r);
    if (after.filled === after.total && before.filled < after.total) log(r, a.name, "log.entered");
    if (after.state === "trials" && before.state !== "trials") log(r, "", "log.trials", { days: r.extras?.stab ? r.extras.stab.days : 0 });
    if (after.state === "accepted" && before.state !== "accepted") {
      await keep();
      log(r, "", "log.accepted", {}, "ok");
      r.release = { at: now() + config.releaseDelay, sent: false };
      await notify(c, { role: "mgr" }, "accepted", r.id, {}, a);
    }
    if (after.state !== "accepted" && !r.decision) { r.release = null; await dropNotice(c, r.id, "accepted"); }
    return after;
  }

  /** The warehouse and Purchasing are told the decision once the delay has passed. From then on nothing can be taken back. */
  async function releaseDue(): Promise<number> {
    const due = await db.query("select 1 from receipts where not released and release_at <= $1 limit 1", [new Date(now())]);
    if (!due.rows.length) return 0;
    return db.tx(async (c) => {
      const { rows } = await c.query("select doc from receipts where not released and release_at <= $1 order by release_at for update skip locked", [new Date(now())]);
      let sent = 0;
      for (const row of rows) {
        const r = row.doc as ReceiptDoc;
        if (!r.release) continue;
        // one receipt that cannot be passed on does not hold back the others, nor stop the lists from opening
        await c.query("savepoint release_one");
        try {
          r.release.sent = true; r.doneAt = r.release.at;
          // Purchasing also gets the reason of a concession or a rejection, so the supplier can be told
          log(r, "", r.decision ? "log.informedWhy" : "log.informed", {}, "ok");
          const outcome = evaluate(r).state;
          await notify(c, { role: "wh" }, "informed", r.id, { value: outcome });
          // Purchasing answers the supplier, so its alert carries the reason the manager wrote; the warehouse's does not
          await notify(c, { role: "pur" }, "informed", r.id, { value: outcome, why: r.decision?.why ?? "" });
          await forgetUndo(c, r.id);
          await saveReceipt(c, r);
          await audit(c, null, "receipt.released", r.id, { outcome });
          await c.query("release savepoint release_one");
          sent += 1;
        } catch (e) {
          await c.query("rollback to savepoint release_one");
          console.error(`[release] ${r.id} could not be passed on; it is tried again in a moment`, e);
        }
      }
      return sent;
    });
  }

  return {
    releaseDue,

    /**
     * The working list: every receipt still on its way, and those finished lately (never fewer than the sixty last ones).
     * It stays the same size however many years of records there are.
     */
    async list(): Promise<ReceiptDoc[]> {
      await releaseDue();
      const { rows } = await db.query(
        `with closed as (select id, coalesce(done_at, created_at) as at from receipts where state in ('accepted', 'concession', 'rejected') and (release_at is null or released)),
              recent as (select id from closed where at >= $1 union select id from (select id from closed order by at desc limit 60) latest)
         select doc from receipts r
         where r.state not in ('accepted', 'concession', 'rejected') or (r.release_at is not null and not r.released) or r.id in (select id from recent)
         order by r.created_at desc, r.num desc`, [new Date(now() - config.recentDays * 864e5)]);
      return rows.map((x) => x.doc as ReceiptDoc);
    },

    /** One receipt, however old. */
    async one(id: string): Promise<ReceiptDoc> {
      await releaseDue();
      const { rows: [row] } = await db.query("select doc from receipts where id = $1", [id]);
      return row ? (row.doc as ReceiptDoc) : fail("not_found", `No receipt ${id}`);
    },

    /** What the form for a new delivery needs to know about the earlier ones, asked of every record. */
    async hints(materialId: string, supplierId: string, lot: string): Promise<ReceiptHints> {
      const key = lot.trim();
      const [known, last, dup, next] = await Promise.all([
        db.query("select 1 from receipts where material_id = $1 limit 1", [materialId]),
        db.query<{ unit: string; at: Date }>("select doc->>'unit' as unit, created_at as at from receipts where material_id = $1 and supplier_id = $2 order by created_at desc, num desc limit 1", [materialId, supplierId]),
        key ? db.query<{ id: string }>("select id from receipts where material_id = $1 and supplier_id = $2 and lower(lot) = lower($3) order by created_at desc limit 1", [materialId, supplierId, key]) : { rows: [] },
        db.query<{ n: number }>("select (case when is_called then last_value + 1 else last_value end)::int as n from receipt_num"),
      ]);
      return { known: known.rows.length > 0, last: last.rows[0] ? { unit: last.rows[0].unit, at: new Date(last.rows[0].at).getTime() } : null, duplicate: dup.rows[0]?.id ?? null, nextId: receiptId(next.rows[0].n) };
    },

    /** Stage 1: the warehouse for deliveries, the lab manager for samples that reach the lab directly. */
    async register(a: Actor, d: RegisterInput): Promise<ReceiptDoc> {
      only(a, "wh", "mgr");
      return db.tx(async (c) => {
        if (d.key) {
          // The same delivery sent again: this waits here until the first send is kept or given up, then gives back what it made.
          // It comes before the receipt number is taken, so a repeat leaves no gap in the numbers.
          const first = await c.query("insert into register_keys (key, user_id, created_at) values ($1, $2, $3) on conflict (key) do nothing", [d.key, a.uid, new Date(now())]);
          if (!first.rowCount) {
            const { rows: [k] } = await c.query<{ user_id: string; receipt_id: string | null }>("select user_id, receipt_id from register_keys where key = $1", [d.key]);
            if (!k?.receipt_id || k.user_id !== a.uid) return fail("invalid", "This delivery was already sent");
            const { rows: [kept] } = await c.query<{ doc: ReceiptDoc }>("select doc from receipts where id = $1", [k.receipt_id]);
            return kept.doc;
          }
        }
        const { rows: [m] } = await c.query("select * from materials where id = $1", [d.materialId]);
        if (!m || !m.supplier_ids.includes(d.supplierId) || !d.lot.trim() || !d.qty.trim()) return fail("invalid", "Material, approved supplier, quantity and lot are required");
        const tests = m.tests as TestSpec[];
        if (!tests.length) return fail("invalid", "This material has no tests yet");
        // a certificate that cannot be attached is refused before a number is taken: a refusal leaves no gap in the numbers
        if (d.coaFile && !(await c.query("select 1 from files where id::text = $1 and receipt_id is null and uploaded_by = $2 for update", [d.coaFile, a.uid])).rowCount) fail("invalid", "Unknown file");
        const { rows: [{ num }] } = await c.query<{ num: number }>("select nextval('receipt_num')::int as num");
        const r: ReceiptDoc = {
          // tests and standards are copied now, so later edits to the material do not change this receipt
          id: receiptId(num), materialId: m.id, name: m.name, supplierId: d.supplierId, tests,
          results: Object.fromEntries(tests.map((t) => [t.id, { lab: "", sup: "", corrected: [] }])),
          lot: d.lot.trim(), qty: d.qty.trim(), unit: d.unit || m.unit, order: d.order.trim(), prodDate: d.prodDate, expDate: d.expDate,
          samples: 0, sampler: "", obs: d.obs, coa: d.coa, createdAt: now(), registeredBy: a.name,
          kind: d.kind === "sample" ? "sample" : "delivery", application: d.application.trim(),
          trials: { prod: m.prod, stab: m.stab }, qc: null, assigned: null, taken: null, chemist: "", extras: null, decision: null, rounds: [], release: null, doneAt: null, log: [],
          ids: { registeredBy: a.uid },
        };
        log(r, a.name, "log.registered");
        await saveReceipt(c, r, true);
        if (d.key) await c.query("update register_keys set receipt_id = $2 where key = $1", [d.key, r.id]);
        // the certificate that was sent just before now belongs to this receipt, under the name its file had
        if (d.coaFile) { r.coa = await claimFile(c, a, d.coaFile, r.id); r.coaFile = d.coaFile; await saveReceipt(c, r); }
        await notify(c, { role: "qc" }, "check", r.id, {}, a);
        await audit(c, a, "receipt.register", r.id, { material: m.id, supplier: d.supplierId, lot: r.lot, kind: r.kind });
        return r;
      });
    },

    /** Stage 2, quality officer. */
    async check(a: Actor, id: string, f: QcInput): Promise<ReceiptDoc> {
      only(a, "qc");
      return step(id, async (c, r) => {
        if (evaluate(r).state !== "check") fail("invalid", "This delivery is not waiting for the quality check");
        const notes = f.notes.trim();
        if (f.result === "remarks" && !notes) fail("invalid", "Remarks must be written");
        await snapshot(c, r, a);
        r.qc = { result: f.result, notes, by: a.name, at: now() };
        r.ids.qcBy = a.uid;
        r.samples = Math.min(99, Math.max(1, Math.round(f.samples) || 1)); r.sampler = a.name;
        log(r, a.name, f.result === "ok" ? "log.checked" : "log.checkedRemarks", notes ? { why: notes } : {}, f.result === "ok" ? "" : "bad");
        await dropNotice(c, r.id, "check");
        // the deputy or the manager gives it out, whoever comes first
        await notify(c, { role: "dep" }, "distribute", r.id, {}, a);
        await notify(c, { role: "mgr" }, "distribute", r.id, {}, a);
        if (f.result !== "ok") await notify(c, { role: "mgr" }, "remarks", r.id, {}, a);
        await saveReceipt(c, r);
        await audit(c, a, "receipt.check", r.id, { result: f.result, samples: r.samples });
        return r;
      });
    },

    /** Stage 3, lab manager or deputy: one chemist or several. */
    async assign(a: Actor, id: string, chemists: string[]): Promise<ReceiptDoc> {
      only(a, "dep", "mgr");
      return step(id, async (c, r) => {
        if (evaluate(r).state !== "distribute") fail("invalid", "This sample is not waiting for distribution");
        const { rows: team } = await c.query<{ id: string; name: string }>("select id, name from users where role = 'chem' and active order by lower(name)");
        const to = team.filter((u) => chemists.includes(u.name));
        if (!to.length) fail("invalid", "Choose at least one chemist");
        await snapshot(c, r, a);
        // nobody works on it yet: whoever takes it becomes its chemist
        r.assigned = { to: to.map((u) => u.name), by: a.name, at: now() }; r.chemist = "";
        r.ids = { ...r.ids, assignedBy: a.uid, assignedTo: to.map((u) => u.id), chemist: undefined, takenBy: undefined };
        log(r, a.name, "log.assigned", { to: r.assigned.to.join(", ") });
        await dropNotice(c, r.id, "distribute");
        for (const u of to) await notify(c, { user: u.id }, "assigned", r.id, {}, a);
        await saveReceipt(c, r);
        await audit(c, a, "receipt.assign", r.id, { to: r.assigned.to });
        return r;
      });
    },

    /** Stage 4, any chemist of the team, also one the sample was not given to. */
    async take(a: Actor, id: string, code: string): Promise<ReceiptDoc> {
      // the whole team sees the sample: a colleague can take it when the chemist it was given to is away or busy
      only(a, "chem");
      return step(id, async (c, r) => {
        if (evaluate(r).state !== "take" || !r.assigned) return fail("invalid", "This sample is not waiting to be received");
        const given = !!r.ids.assignedTo?.includes(a.uid);
        // the sample has moved on: whoever gave it out can no longer take that step back over the chemist's head
        await forgetUndo(c, r.id);
        r.taken = { by: a.name, at: now(), code: code.trim() }; r.chemist = a.name;
        r.ids = { ...r.ids, takenBy: a.uid, chemist: a.uid };
        log(r, a.name, given ? "log.taken" : "log.takenFor", { ...(r.taken.code ? { why: r.taken.code } : {}), ...(given ? {} : { to: r.assigned.to.join(", ") }) });
        await dropNotice(c, r.id, "assigned");
        await saveReceipt(c, r);
        await audit(c, a, "receipt.take", r.id, { given });
        return r;
      });
    },

    /**
     * The lab manager or deputy gives a sample being tested to another chemist: the one who took it is away, or has left.
     * Results already entered stay, with the name of whoever entered them in the log.
     */
    async handOver(a: Actor, id: string, chemist: string): Promise<ReceiptDoc> {
      only(a, "dep", "mgr");
      return step(id, async (c, r) => {
        const st = evaluate(r).state;
        if ((st !== "testing" && st !== "trials") || isLocked(r) || !r.taken) return fail("invalid", "Only a sample being tested can be handed over");
        const { rows: [to] } = await c.query<{ id: string; name: string }>("select id, name from users where role = 'chem' and active and name = $1", [chemist]);
        if (!to) return fail("invalid", "Choose a chemist of the team");
        if (to.id === r.ids.chemist) return r;
        const from = r.chemist;
        r.chemist = to.name; r.ids = { ...r.ids, chemist: to.id };
        log(r, a.name, "log.handedOver", { from, to: to.name });
        await notify(c, { user: to.id }, "assigned", r.id, {}, a);
        await saveReceipt(c, r);
        await audit(c, a, "receipt.handOver", r.id, { from, to: to.name });
        return r;
      });
    },

    /** Stage 5, chemist. The verdict is derived from the saved value, never sent by the browser. */
    async setResult(a: Actor, id: string, testId: string, field: "lab" | "sup", value: string): Promise<ResultOutcome> {
      return step(id, async (c, r) => {
        mine(a, r);
        const test = r.tests.find((t) => t.id === testId), cell = r.results[testId];
        if (!test || !cell) return fail("not_found");
        if (isLocked(r) || !r.taken) fail("invalid", "This record can no longer be changed");
        const before = evaluate(r);
        const same: ResultOutcome = { receipt: r, before: before.state, after: before.state, becameFail: false, corrected: false };
        const old = cell[field];
        if (old === value) return same;
        if (field === "sup") {
          cell.sup = value;
          await saveReceipt(c, r);
          await audit(c, a, "receipt.result", r.id, { test: test.name, field, from: old, to: value });
          return same;
        }
        // a material with extra trials gets them as soon as its tests start
        startTrials(r);
        const wasFail = judge(test, old) === false;
        const snap = clone(r), notices = await noticesOf(c, r.id);
        cell.lab = value;
        const isFail = judge(test, value) === false;
        let corrected = false;
        // a correction keeps both values
        if (old !== "") { cell.corrected.push({ from: old, at: now(), by: a.name }); corrected = true; log(r, a.name, "log.corrected", { test: test.name, from: old, to: value || "—" }); }
        if (isFail && !wasFail) { log(r, "", "log.fail", { test: test.name, value }, "bad"); await notify(c, { role: "mgr" }, "fail", r.id, { test: test.name, value }, a); }
        else if (isFail && wasFail) await notify(c, { role: "mgr" }, "fail", r.id, { test: test.name, value }, a);
        else if (wasFail) { await dropNotice(c, r.id, "fail", test.name); await notify(c, { role: "mgr" }, "corrected", r.id, { test: test.name, value }, a); }
        const after = await settle(c, r, a, before, () => keepUndo(c, r.id, a, snap, notices));
        await saveReceipt(c, r);
        await audit(c, a, "receipt.result", r.id, { test: test.name, field, from: old, to: value, verdict: judge(test, value) });
        return { receipt: r, before: before.state, after: after.state, becameFail: isFail && !wasFail, corrected };
      });
    },

    /** The chemist fills in the extra trials. Which trials exist was fixed at registration and cannot be changed from here. */
    async saveTrials(a: Actor, id: string, x: ExtraTrials): Promise<ReceiptDoc> {
      return step(id, async (c, r) => {
        mine(a, r);
        const cur = r.extras;
        if (isLocked(r) || !cur || evaluate(r).state !== "trials") return fail("invalid", "The extra trials of this receipt are not open");
        if (cur.prod && x.prod) cur.prod = { dept: x.prod.dept, qty: x.prod.qty, obs: x.prod.obs, verdict: x.prod.verdict };
        if (cur.stab && x.stab) {
          // the length of a stability test is part of the standard: once it runs, the person it binds cannot shorten it
          const days = Math.min(730, Math.max(1, Math.round(x.stab.days) || cur.stab.days));
          if (!cur.stab.start && days !== cur.stab.days) { log(r, a.name, "log.stabDays", { from: cur.stab.days, to: days }); cur.stab.days = days; }
          // rows the chemist added on the bench are kept, with the kind they chose; the ones fixed at registration keep theirs
          cur.stab.rows = x.stab.rows.slice(0, 10).map((y, i) => ({ kind: cur.stab!.rows[i]?.kind ?? y.kind, cond: y.cond, prop: y.prop, before: y.before, after: y.after, verdict: y.verdict }));
        }
        await saveReceipt(c, r);
        await audit(c, a, "receipt.trials", r.id, { prod: cur.prod, stab: cur.stab });
        return r;
      });
    },

    async finishTrials(a: Actor, id: string): Promise<ReceiptDoc> {
      return step(id, async (c, r) => {
        mine(a, r);
        if (!r.extras || evaluate(r).state !== "trials") return fail("invalid", "The extra trials of this receipt are not open");
        if (trialsMissing(r).length) fail("invalid", "The extra trials are not complete");
        if (trialsTooEarly(r.extras, now())) fail("invalid", "trials_running");
        const before = evaluate(r), snap = clone(r), notices = await noticesOf(c, r.id);
        r.extras.done = true;
        if (r.extras.prod) r.extras.prod.dept = await knownDepartment(c, r.extras.prod.dept.trim());
        log(r, a.name, "log.trialsDone");
        const after = await settle(c, r, a, before, () => keepUndo(c, r.id, a, snap, notices));
        if (after.state === "decision") await notify(c, { role: "mgr" }, "fail", r.id, { test: "trials", value: "" }, a);
        await saveReceipt(c, r);
        await audit(c, a, "receipt.trialsDone", r.id, { state: after.state });
        return r;
      });
    },

    /** Lab manager, on any failure. */
    async decide(a: Actor, id: string, kind: "resample" | "retest" | "concession" | "reject", why: string): Promise<ReceiptDoc> {
      only(a, "mgr");
      return step(id, async (c, r) => {
        if (evaluate(r).state !== "decision") fail("invalid", "This receipt is not waiting for a decision");
        if ((kind === "concession" || kind === "reject") && !why.trim()) fail("invalid", "A concession or a rejection needs a written reason");
        await snapshot(c, r, a);
        if (kind === "resample" || kind === "retest") {
          // a failure corrected to a pass is kept among the failures of the round when the manager has it tested again
          const failed = [...new Set([...r.tests.filter((t) => judge(t, r.results[t.id].lab) === false).map((t) => t.name), ...correctedFailures(r).map((t) => t.name), ...failedTrials(r.extras)])];
          // the round that failed is kept as it was, trials included; the bench starts again from empty results
          r.rounds.push({ kind, at: now(), by: a.name, results: clone(r.results), failed, extras: clone(r.extras) });
          Object.values(r.results).forEach((cell) => { cell.lab = ""; cell.corrected = []; });
          if (r.extras) {
            r.extras.done = false;
            if (r.extras.prod) r.extras.prod.verdict = "";
            // the stability test starts again with the new sample, for its whole length
            if (r.extras.stab) r.extras.stab.start = now();
            r.extras.stab?.rows.forEach((x) => { x.after = ""; x.verdict = "" as Verdict; });
          }
          log(r, a.name, "log.decision." + kind, { why });
          await notify(c, { user: r.ids.chemist }, kind, r.id, {}, a);
        } else {
          // the size of what is accepted or refused is kept beside the reason given for it
          r.decision = { kind, why: why.trim(), by: a.name, at: now(), deviations: deviations(r) };
          r.ids.decisionBy = a.uid;
          log(r, a.name, "log.decision." + kind, { why }, kind === "reject" ? "bad" : "ok");
          r.release = { at: now() + config.releaseDelay, sent: false };
        }
        await dropNotice(c, r.id, "fail");
        await dropNotice(c, r.id, "corrected");
        await saveReceipt(c, r);
        await audit(c, a, "receipt.decide", r.id, { kind, why: why.trim() });
        return r;
      });
    },

    /**
     * The lab manager confirms a result the chemist corrected from a value outside the standard to one inside it (a typing
     * mistake). Both values stay in the record. Without this the record waits: it is never accepted on the corrected value alone.
     */
    async confirmCorrection(a: Actor, id: string): Promise<ReceiptDoc> {
      only(a, "mgr");
      return step(id, async (c, r) => {
        const before = evaluate(r), fixed = correctedFailures(r);
        if (before.state !== "decision" || before.fails || !fixed.length) return fail("invalid", "There is no corrected result to confirm");
        const snap = clone(r), notices = await noticesOf(c, r.id);
        for (const t of fixed) for (const x of r.results[t.id].corrected) if (!x.ok && judge(t, x.from) === false) x.ok = { by: a.name, at: now() };
        const tests = fixed.map((t) => t.name).join(", ");
        log(r, a.name, "log.correctionOk", { tests }, "ok");
        await dropNotice(c, r.id, "fail");
        await dropNotice(c, r.id, "corrected");
        const after = await settle(c, r, a, before, () => keepUndo(c, r.id, a, snap, notices));
        // still trials to do: the step can be taken back all the same
        if (after.state !== "accepted") await keepUndo(c, r.id, a, snap, notices);
        await saveReceipt(c, r);
        await audit(c, a, "receipt.correctionOk", r.id, { tests, state: after.state });
        return r;
      });
    },

    /** Takes back the last final step on a receipt, while the warehouse and Purchasing have not been told. */
    async undo(a: Actor, id: string): Promise<ReceiptDoc> {
      await releaseDue(); // once the decision has been passed on, it is too late
      return db.tx(async (c) => {
        const { rows: [cur] } = await c.query("select released, version from receipts where id = $1 for update", [id]);
        const { rows: [snap] } = await c.query("select by_id, by_role, doc, notices, version from receipt_undo where receipt_id = $1", [id]);
        if (!cur || !mayUndo(snap, a) || cur.released) return fail("nothing_to_undo");
        // someone saved something after this step (new results after a retest, a hand-over): taking it back would erase that work
        if (snap.version != null && snap.version !== cur.version) fail("nothing_to_undo", "The record changed since this step");
        const r = snap.doc as ReceiptDoc;
        // only this receipt's alerts go back; alerts about other receipts are untouched
        await c.query("delete from notices where receipt_id = $1", [id]);
        await c.query("insert into notices select * from jsonb_populate_recordset(null::notices, $1::jsonb)", [JSON.stringify(snap.notices)]);
        await forgetUndo(c, id);
        await saveReceipt(c, r);
        // the step disappears from the record's own log, as on paper; the trail keeps that it happened and was taken back
        await audit(c, a, "receipt.undo", id, { backTo: evaluate(r).state });
        return r;
      });
    },

    /** Only the person who did the step can take it back, and only until the decision is passed on. */
    async canUndo(a: Actor, id: string): Promise<boolean> {
      await releaseDue();
      const { rows: [snap] } = await db.query(
        "select u.by_id, u.by_role from receipt_undo u join receipts r on r.id = u.receipt_id where u.receipt_id = $1 and not r.released and (u.version is null or u.version = r.version)", [id]);
      return mayUndo(snap, a);
    },
  };
}

export type Receipts = ReturnType<typeof createReceipts>;
