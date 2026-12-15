/** In-browser implementation of LabApi. It plays the part of the server: it checks who may do what, derives every verdict, and keeps the log. */
import { buildRows, chemistsOf, queryRows } from "@/domain/archive";
import { buildReport } from "@/domain/reports";
import { correctedFailures, deviations, evaluate, failedTrials, formulaTotal, isLocked, judge, trialsMissing } from "@/domain/rules";
import { seesResults } from "@/domain/queues";
import { normalize } from "@/domain/text";
import type { Database, Development, LogEntry, Material, Notice, NoticeKind, Person, Receipt, RoleId } from "@/domain/types";
import { ApiError, FILE_MAX, FILE_TYPES, type LabApi } from "./lab-api";
import { CHEMISTS, createSeed, DEPARTMENTS, PEOPLE } from "./seed";

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface MockOptions {
  /** Where the demo data is kept between visits. Omit for memory only. */
  storage?: KeyValue | null;
  /** Simulated network delay in milliseconds. */
  latency?: number;
  now?: () => number;
  /** How long after a final result the warehouse and Purchasing are told, so a slip can be undone. */
  releaseDelay?: number;
}

// the number changes whenever the stored shape does, so an older visit's data is never read as the new shape
const KEY = "madar-labs-db-v2";
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const uid = (p: string) => p + Math.random().toString(36).slice(2, 10);
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const userIdOf = (name: string): RoleId | undefined => Object.values(PEOPLE).find((p) => p.name === name)?.id;

export function createMockApi(options: MockOptions = {}): LabApi {
  // read the clock at call time: a kept reference to Date.now would ignore a test's fixed date
  const { storage = null, latency = 0, now = () => Date.now(), releaseDelay = 10_000 } = options;
  const today = () => new Date(now()).toDateString();
  let db: Database = load();
  /** What a step looked like before it was done, and who did it: only that person can take it back. */
  // `after`: the receipt as the step left it. Anything saved since, and the step can no longer be taken back (as on the server).
  const undoSnaps = new Map<string, { receipt: string; notices: string; by: string; after?: string }>();
  const undoable = (id: string) => { const s = undoSnaps.get(id), r = db.receipts.find((x) => x.id === id); return s && r && (s.after === undefined || s.after === JSON.stringify(r)) ? s : undefined; };
  /** Attached files live only as long as the page: the demo has nowhere to keep them. */
  const files = new Map<string, { file: File; href?: string }>();
  // another tab changed the data (two people side by side): take its copy, so both see the same lab
  if (storage && typeof window !== "undefined") window.addEventListener("storage", (e) => { if (e.key === KEY) db = load(); });

  function load(): Database {
    try {
      const raw = storage ? JSON.parse(storage.getItem(KEY) ?? "null") : null;
      // the story is told relative to "today", so data from another day starts fresh
      if (raw && raw.day === today()) return raw.db as Database;
    } catch { /* unreadable storage: start fresh */ }
    return createSeed(now());
  }
  function persist() {
    try { storage?.setItem(KEY, JSON.stringify({ day: today(), db })); } catch { /* storage full or unavailable: the demo still works */ }
  }
  const wait = () => (latency ? new Promise<void>((r) => setTimeout(r, latency)) : Promise.resolve());

  const find = (id: string): Receipt => {
    const r = db.receipts.find((x) => x.id === id);
    if (!r) throw new ApiError("not_found", `No receipt ${id}`);
    return r;
  };
  const only = (actor: Person, ...roles: RoleId[]) => { if (!roles.includes(actor.id)) throw new ApiError("forbidden", `${actor.role} may not do this`); };
  /** Results belong to the chemist who took the sample, whoever it was first given to. */
  const mine = (actor: Person, r: Receipt) => { only(actor, "chem"); if (r.chemist !== actor.name) throw new ApiError("forbidden", "Another chemist took this sample"); };

  const log = (r: Receipt, who: string, key: string, args: LogEntry["args"] = {}, tone: LogEntry["tone"] = "") => { r.log.push({ id: uid("l"), t: now(), who, key, args, tone }); };
  const notify = (to: RoleId | undefined, kind: NoticeKind, rid: string, args: Notice["args"] = {}) => {
    if (!to) return;
    db.notifications = db.notifications.filter((n) => !(n.to === to && n.rid === rid && n.kind === kind && n.args.test === args.test));
    db.notifications.unshift({ id: uid("n"), to, kind, rid, t: now(), read: false, args });
  };
  const dropNotice = (rid: string, kind: NoticeKind, test?: string) => { db.notifications = db.notifications.filter((n) => !(n.rid === rid && n.kind === kind && (!test || n.args.test === test))); };
  const noticesOf = (rid: string) => JSON.stringify(db.notifications.filter((n) => n.rid === rid));
  const snapshot = (r: Receipt, actor: Person) => undoSnaps.set(r.id, { receipt: JSON.stringify(r), notices: noticesOf(r.id), by: actor.name });
  const scheduleRelease = (r: Receipt) => { r.release = { at: now() + releaseDelay, sent: false }; };

  /** The warehouse and Purchasing are told the decision once the delay has passed. */
  function releaseDue() {
    let changed = false;
    for (const r of db.receipts) {
      if (r.release && !r.release.sent && now() >= r.release.at) {
        r.release.sent = true; r.doneAt = r.release.at; undoSnaps.delete(r.id);
        // Purchasing also gets the reason of a concession or a rejection, so the supplier can be told
        log(r, "", r.decision ? "log.informedWhy" : "log.informed", {}, "ok"); changed = true;
        const outcome = evaluate(r).state;
        notify("wh", "informed", r.id, { value: outcome }); notify("pur", "informed", r.id, { value: outcome, ...(r.decision?.why ? { why: r.decision.why } : {}) });
      }
    }
    if (changed) persist();
  }

  function startTrials(r: Receipt) {
    // what the material needed when the delivery was registered; later edits to the material do not change this receipt
    const m = r.trials ?? db.materials.find((x) => x.id === r.materialId);
    if (r.extras || !m || !(m.prod || m.stab)) return;
    const asp = r.tests.find((t) => t.type === "text");
    r.extras = {
      prod: m.prod ? { dept: "", qty: "", obs: "", verdict: "" } : null,
      stab: m.stab ? { days: 15, start: now(), rows: (["thermal", "light"] as const).map((kind) => ({ kind, cond: kind === "thermal" ? "oven" : "uv", prop: "Aspect", before: asp ? asp.text : "", after: "", verdict: "" as const })) } : null,
      done: false,
    };
  }

  function settle(r: Receipt, actor: Person, before: ReturnType<typeof evaluate>, snap: () => void) {
    const after = evaluate(r);
    if (after.filled === after.total && before.filled < after.total) log(r, actor.name, "log.entered");
    if (after.state === "trials" && before.state !== "trials") log(r, "", "log.trials", { days: r.extras?.stab ? r.extras.stab.days : 0 });
    if (after.state === "accepted" && before.state !== "accepted") { snap(); log(r, "", "log.accepted", {}, "ok"); scheduleRelease(r); notify("mgr", "accepted", r.id); }
    if (after.state !== "accepted" && !r.decision) { r.release = null; dropNotice(r.id, "accepted"); }
    return after;
  }

  const done = async <T,>(value: T): Promise<T> => {
    for (const [id, s] of undoSnaps) if (s.after === undefined) { const r = db.receipts.find((x) => x.id === id); if (r) s.after = JSON.stringify(r); }
    persist(); await wait(); return clone(value);
  };

  return {
    async listLookups() { await wait(); return { chemists: [...CHEMISTS], departments: [...DEPARTMENTS] }; },
    async listSuppliers() { await wait(); return clone(db.suppliers); },
    async listMaterials() { await wait(); return clone(db.materials); },
    async createMaterial(actor, name) {
      only(actor, "mgr");
      const codes = db.materials.map((m) => Number(m.code.replace(/\D/g, "")) || 0);
      const m: Material = { id: uid("m"), code: "MP-0" + (Math.max(0, ...codes) + 1), name: name.trim(), unit: "kg", kind: "raw", suppliers: [], tests: [], prod: false, stab: false, updated: now() };
      db.materials.push(m);
      return done(m);
    },
    async saveMaterial(actor, material) {
      only(actor, "mgr");
      const i = db.materials.findIndex((m) => m.id === material.id);
      if (i < 0) throw new ApiError("not_found");
      db.materials[i] = { ...clone(material), updated: now() };
      return done(db.materials[i]);
    },
    async addSupplier(actor, name) {
      only(actor, "mgr");
      const clean = name.trim();
      if (!clean) throw new ApiError("invalid", "A supplier needs a name");
      let s = db.suppliers.find((x) => norm(x.name) === norm(clean));
      if (!s) { s = { id: uid("s"), name: clean, origin: "" }; db.suppliers.push(s); }
      return done(s);
    },

    async listReceipts() { releaseDue(); await wait(); return clone(db.receipts); },
    async getReceipt(id) { releaseDue(); await wait(); return clone(find(id)); },
    async receiptHints(materialId, supplierId, lot) {
      await wait();
      // receipts are kept newest first
      const same = db.receipts.filter((r) => r.materialId === materialId), fromHere = same.filter((r) => r.supplierId === supplierId);
      const key = normalize(lot.trim());
      return { known: same.length > 0, last: fromHere[0] ? { unit: fromHere[0].unit, at: fromHere[0].createdAt } : null, duplicate: (key && fromHere.find((r) => normalize(r.lot) === key)?.id) || null, nextId: "R-0" + db.nextReceipt };
    },
    // the demo holds everything in the browser, so its archive and its figures are worked out from all of it
    async searchArchive(actor, query) {
      releaseDue(); await wait();
      // as the server: formulas and new-product files have no line outside the lab
      const lab = seesResults(actor.id);
      return clone(queryRows(buildRows(db.receipts, lab ? db.developments : [], lab ? db.projects : [], db.suppliers), query, chemistsOf(db.receipts)));
    },
    async getReport(_actor, query) { releaseDue(); await wait(); return clone(buildReport(db.receipts, query)); },
    async uploadFile(actor, file) {
      only(actor, "wh", "mgr");
      if (!FILE_TYPES.includes(file.type)) throw new ApiError("invalid", "file_type");
      if (file.size > FILE_MAX) throw new ApiError("invalid", "file_size");
      const id = uid("f");
      files.set(id, { file });
      await wait();
      return { id, name: file.name, size: file.size, mime: file.type };
    },
    fileHref(id) {
      const kept = files.get(id);
      if (!kept || typeof URL.createObjectURL !== "function") return null;
      return (kept.href ??= URL.createObjectURL(kept.file));
    },

    async registerReceipt(actor, d) {
      only(actor, "wh", "mgr");
      const m = db.materials.find((x) => x.id === d.materialId);
      if (!m || !m.suppliers.includes(d.supplierId) || !d.lot.trim() || !d.qty.trim()) throw new ApiError("invalid", "Material, approved supplier, quantity and lot are required");
      const tests = clone(m.tests);
      const r: Receipt = {
        id: "R-0" + db.nextReceipt++, materialId: m.id, name: m.name, supplierId: d.supplierId, tests,
        results: Object.fromEntries(tests.map((t) => [t.id, { lab: "", sup: "", corrected: [] }])),
        lot: d.lot.trim(), qty: d.qty.trim(), unit: d.unit, order: d.order.trim(), prodDate: d.prodDate, expDate: d.expDate,
        samples: 0, sampler: "", obs: d.obs, coa: d.coa, ...(d.coaFile && files.has(d.coaFile) ? { coaFile: d.coaFile } : {}), createdAt: now(), registeredBy: actor.name,
        kind: d.kind === "sample" ? "sample" : "delivery", application: (d.application ?? "").trim(),
        trials: { prod: m.prod, stab: m.stab }, qc: null, assigned: null, taken: null, chemist: "", extras: null, decision: null, rounds: [], release: null, doneAt: null, log: [],
      };
      log(r, actor.name, "log.registered");
      notify("qc", "check", r.id);
      db.receipts.unshift(r);
      return done(r);
    },

    async checkQuality(actor, id, f) {
      only(actor, "qc");
      const r = find(id);
      if (evaluate(r).state !== "check") throw new ApiError("invalid", "This delivery is not waiting for the quality check");
      const notes = f.notes.trim();
      if (f.result === "remarks" && !notes) throw new ApiError("invalid", "Remarks must be written");
      snapshot(r, actor);
      r.qc = { result: f.result, notes, by: actor.name, at: now() };
      r.samples = Math.max(1, Math.round(f.samples) || 1); r.sampler = actor.name;
      log(r, actor.name, f.result === "ok" ? "log.checked" : "log.checkedRemarks", notes ? { why: notes } : {}, f.result === "ok" ? "" : "bad");
      dropNotice(r.id, "check");
      notify("dep", "distribute", r.id);
      notify("mgr", "distribute", r.id);
      if (f.result !== "ok") notify("mgr", "remarks", r.id);
      return done(r);
    },

    async assignSample(actor, id, chemists) {
      only(actor, "dep", "mgr");
      const r = find(id);
      if (evaluate(r).state !== "distribute") throw new ApiError("invalid", "This sample is not waiting for distribution");
      const to = [...new Set(chemists)].filter((name) => CHEMISTS.includes(name));
      if (!to.length) throw new ApiError("invalid", "Choose at least one chemist");
      snapshot(r, actor);
      // nobody works on it yet: whoever takes it becomes its chemist
      r.assigned = { to, by: actor.name, at: now() }; r.chemist = "";
      log(r, actor.name, "log.assigned", { to: to.join(", ") });
      dropNotice(r.id, "distribute");
      to.forEach((name) => notify(userIdOf(name), "assigned", r.id));
      return done(r);
    },

    async takeSample(actor, id, code) {
      const r = find(id);
      // the whole team sees the sample: a colleague can take it when the chemist it was given to is away or busy
      only(actor, "chem");
      if (evaluate(r).state !== "take" || !r.assigned) throw new ApiError("invalid", "This sample is not waiting to be received");
      const given = r.assigned.to.includes(actor.name);
      // the sample has moved on: whoever gave it out can no longer take that step back over the chemist's head
      undoSnaps.delete(r.id);
      r.taken = { by: actor.name, at: now(), code: code.trim() }; r.chemist = actor.name;
      log(r, actor.name, given ? "log.taken" : "log.takenFor", { ...(r.taken.code ? { why: r.taken.code } : {}), ...(given ? {} : { to: r.assigned.to.join(", ") }) });
      dropNotice(r.id, "assigned");
      return done(r);
    },

    async handOver(actor, id, chemist) {
      only(actor, "dep", "mgr");
      const r = find(id), st = evaluate(r).state;
      if ((st !== "testing" && st !== "trials") || isLocked(r) || !r.taken) throw new ApiError("invalid", "Only a sample being tested can be handed over");
      if (!CHEMISTS.includes(chemist)) throw new ApiError("invalid", "Choose a chemist of the team");
      if (chemist === r.chemist) return done(r);
      const from = r.chemist;
      r.chemist = chemist;
      log(r, actor.name, "log.handedOver", { from, to: chemist });
      notify(userIdOf(chemist), "assigned", r.id);
      return done(r);
    },

    async setResult(actor, id, testId, field, value) {
      const r = find(id);
      mine(actor, r);
      const test = r.tests.find((t) => t.id === testId), cell = r.results[testId];
      if (!test || !cell) throw new ApiError("not_found");
      if (isLocked(r) || !r.taken) throw new ApiError("invalid", "This record can no longer be changed");
      const before = evaluate(r);
      const same = { receipt: clone(r), before: before.state, after: before.state, becameFail: false, corrected: false };
      const old = cell[field];
      if (old === value) return same;
      if (field === "sup") { cell.sup = value; return done({ ...same, receipt: r }); }
      // a material with extra trials gets them as soon as its tests start
      startTrials(r);
      const wasFail = judge(test, old) === false;
      const snap = JSON.stringify(r), notices = noticesOf(r.id);
      cell.lab = value;
      const isFail = judge(test, value) === false;
      let corrected = false;
      if (old !== "") { cell.corrected.push({ from: old, at: now(), by: actor.name }); corrected = true; log(r, actor.name, "log.corrected", { test: test.name, from: old, to: value || "—" }); }
      if (isFail && !wasFail) { log(r, "", "log.fail", { test: test.name, value }, "bad"); notify("mgr", "fail", r.id, { test: test.name, value }); }
      else if (isFail && wasFail) notify("mgr", "fail", r.id, { test: test.name, value });
      else if (wasFail) { dropNotice(r.id, "fail", test.name); notify("mgr", "corrected", r.id, { test: test.name, value }); }
      const after = settle(r, actor, before, () => undoSnaps.set(r.id, { receipt: snap, notices, by: actor.name }));
      return done({ receipt: r, before: before.state, after: after.state, becameFail: isFail && !wasFail, corrected });
    },

    async saveTrials(actor, id, extras) {
      const r = find(id);
      mine(actor, r);
      if (isLocked(r) || !r.extras || evaluate(r).state !== "trials") throw new ApiError("invalid", "The extra trials of this receipt are not open");
      r.extras = { ...clone(extras), done: r.extras.done };
      return done(r);
    },

    async finishTrials(actor, id) {
      const r = find(id);
      mine(actor, r);
      if (!r.extras || evaluate(r).state !== "trials") throw new ApiError("invalid");
      if (trialsMissing(r).length) throw new ApiError("invalid", "The extra trials are not complete");
      const before = evaluate(r), snap = JSON.stringify(r), notices = noticesOf(r.id);
      r.extras.done = true;
      log(r, actor.name, "log.trialsDone");
      const after = settle(r, actor, before, () => undoSnaps.set(r.id, { receipt: snap, notices, by: actor.name }));
      if (after.state === "decision") notify("mgr", "fail", r.id, { test: "trials", value: "" });
      return done(r);
    },

    async decide(actor, id, kind, why) {
      only(actor, "mgr");
      const r = find(id);
      if (evaluate(r).state !== "decision") throw new ApiError("invalid", "This receipt is not waiting for a decision");
      if ((kind === "concession" || kind === "reject") && !why.trim()) throw new ApiError("invalid", "A concession or a rejection needs a written reason");
      snapshot(r, actor);
      if (kind === "resample" || kind === "retest") {
        // a failure corrected to a pass and not confirmed stays among this round's failures
        const failed = [...new Set([...r.tests.filter((t) => judge(t, r.results[t.id].lab) === false).map((t) => t.name), ...correctedFailures(r).map((t) => t.name), ...failedTrials(r.extras)])];
        r.rounds.push({ kind, at: now(), by: actor.name, results: clone(r.results), failed, extras: clone(r.extras) });
        Object.values(r.results).forEach((c) => { c.lab = ""; c.corrected = []; });
        if (r.extras) {
          r.extras.done = false;
          if (r.extras.prod) r.extras.prod.verdict = "";
          if (r.extras.stab) r.extras.stab.start = now();
          r.extras.stab?.rows.forEach((x) => { x.after = ""; x.verdict = ""; });
        }
        log(r, actor.name, "log.decision." + kind, { why });
        notify(userIdOf(r.chemist), kind, r.id);
      } else {
        r.decision = { kind, why: why.trim(), by: actor.name, at: now(), deviations: deviations(r) };
        log(r, actor.name, "log.decision." + kind, { why }, kind === "reject" ? "bad" : "ok");
        scheduleRelease(r);
      }
      dropNotice(r.id, "fail");
      dropNotice(r.id, "corrected");
      return done(r);
    },

    async confirmCorrection(actor, id) {
      only(actor, "mgr");
      const r = find(id), before = evaluate(r), fixed = correctedFailures(r);
      if (before.state !== "decision" || before.fails || !fixed.length) throw new ApiError("invalid", "There is no corrected result to confirm");
      const snap = JSON.stringify(r), notices = noticesOf(r.id);
      for (const t of fixed) for (const x of r.results[t.id].corrected) if (!x.ok && judge(t, x.from) === false) x.ok = { by: actor.name, at: now() };
      log(r, actor.name, "log.correctionOk", { tests: fixed.map((t) => t.name).join(", ") }, "ok");
      dropNotice(r.id, "fail");
      dropNotice(r.id, "corrected");
      const keep = () => undoSnaps.set(r.id, { receipt: snap, notices, by: actor.name });
      if (settle(r, actor, before, keep).state !== "accepted") keep();
      return done(r);
    },

    async undo(actor, id) {
      releaseDue(); // once the decision has been passed on, it is too late
      const snap = undoable(id), i = db.receipts.findIndex((r) => r.id === id);
      // someone else's step gets the same answer as no step at all, as on the server
      if (!snap || i < 0 || db.receipts[i].release?.sent || snap.by !== actor.name) throw new ApiError("nothing_to_undo");
      db.receipts[i] = JSON.parse(snap.receipt);
      // only this receipt's alerts go back; alerts about other receipts are untouched
      db.notifications = (JSON.parse(snap.notices) as Notice[]).concat(db.notifications.filter((n) => n.rid !== id)).sort((a, b) => b.t - a.t);
      undoSnaps.delete(id);
      return done(db.receipts[i]);
    },
    async canUndo(actor, id) { releaseDue(); return undoable(id)?.by === actor.name; },

    async listNotices(to) { await wait(); return clone(db.notifications.filter((n) => n.to === to)); },
    async markNoticeRead(id) { const n = db.notifications.find((x) => x.id === id); if (n) n.read = true; persist(); },

    async listDevelopments() { await wait(); return clone(db.developments); },
    async saveDevelopment(_actor, development) {
      const i = db.developments.findIndex((d) => d.id === development.id);
      if (i < 0) throw new ApiError("not_found");
      db.developments[i] = { ...clone(development), version: (db.developments[i].version ?? 1) + 1 };
      return done(db.developments[i]);
    },
    async createDevelopment(actor, input) {
      // as the server: the lab manager or the deputy, for an active chemist, from a formula in production that adds up to 100 %
      only(actor, "mgr", "dep");
      const parts = Object.entries(input.parts ?? {}), results = Object.keys(input.results ?? {});
      if (![input.name, input.base, input.note].every((x) => x?.trim()) || !parts.length || parts.some(([k, v]) => !k.trim() || !(v >= 0 && v <= 100))
        || formulaTotal({ parts: input.parts }) !== 100 || !results.length || results.some((k) => !k.trim())) throw new ApiError("invalid");
      if (!CHEMISTS.includes(input.owner)) throw new ApiError("invalid", "Choose a chemist of the team");
      const max = Math.max(0, ...db.developments.map((d) => Number(d.id.replace(/\D/g, "")) || 0)), at = now();
      const d: Development = { id: "DEV-" + String(max + 1).padStart(3, "0"), name: input.name.trim(), base: input.base.trim(), owner: input.owner, status: "testing", createdAt: at,
        note: input.note.trim(), versions: [{ code: "V00", note: "Formule de référence", parts: { ...input.parts }, results: { ...input.results }, createdAt: at }], version: 1 };
      db.developments.unshift(d);
      return done(d);
    },
    async listProjects() { await wait(); return clone(db.projects); },
    async createProject(actor, input) {
      if (!input.name.trim() || !input.requester.trim() || !input.brief.trim()) throw new ApiError("invalid");
      const max = Math.max(0, ...db.projects.map((p) => Number(p.id.replace(/\D/g, "")) || 0));
      const p = { id: "PRJ-" + String(max + 1).padStart(3, "0"), name: input.name.trim(), requester: input.requester.trim(), owner: actor.name, status: "testing" as const, stage: 1, createdAt: now(), brief: input.brief.trim(), research: "", materials: [], trials: [] };
      db.projects.unshift(p);
      return done(p);
    },
    async saveProject(_actor, project) {
      const i = db.projects.findIndex((p) => p.id === project.id);
      if (i < 0) throw new ApiError("not_found");
      db.projects[i] = { ...clone(project), version: (db.projects[i].version ?? 1) + 1 };
      return done(db.projects[i]);
    },

    async reset() { storage?.removeItem(KEY); db = createSeed(now()); undoSnaps.clear(); persist(); },
  };
}
