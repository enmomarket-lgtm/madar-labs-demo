/** In-browser implementation of LabApi. It plays the part of the server: it checks who may do what, derives every verdict, and keeps the log. */
import { analysts, answers, evaluate, failedTests, isLocked, isOpen, isQuantity, isUncoded, judge, latinDigits, matchExpected, testsReady, trialsPending, wantsNewSample, type Arrival, supplierOf } from "@/domain/rules";
import type { Database, Expected, LogEntry, Material, MaterialChange, Notice, NoticeKind, Person, Receipt, RoleId, SamplePurpose, Supplier, TestSpec } from "@/domain/types";
import { ApiError, type LabApi, type MaterialInit, type RegisterInput } from "./lab-api";
import { CHEMISTS, createSeed, DEPARTMENTS, PEOPLE, PROPERTIES, ROLE_ORDER } from "./seed";

type KeyValue = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface MockOptions {
  /** Where the demo data is kept between visits. Omit for memory only. */
  storage?: KeyValue | null;
  /** Simulated network delay in milliseconds. */
  latency?: number;
  now?: () => number;
  /** How long after a final result the warehouse and Purchasing are told, so a slip can be undone. */
  releaseDelay?: number;
  /** What a first visit starts from. Without it: the invented story of the demo. */
  seed?: (now: number) => Database;
  /** Where in the storage the data is kept. Each set of starting data needs its own place. */
  key?: string;
  /** Kept from one day to the next. The demo's story is told relative to "today", so it starts again every day; what a lab entered must not. */
  lasting?: boolean;
  /** Who a first visit opens as, where nobody was chosen before. Without it: the chemist, in the middle of the demo's story. */
  first?: RoleId;
  /** Where the person chosen on this data is kept. Each set of data keeps its own: the demo's person says nothing about who opens the lab's list. */
  userKey?: string;
  /** Called when data that is to last could not be kept: there is nowhere to keep it, or the browser refused. */
  onNotKept?: () => void;
}

// the number changes whenever the stored shape does, so an older visit's data is never read as the new shape
const DEMO_KEY = "madar-labs-db-v5";
/** The demo person last chosen in this browser. */
const USER_KEY = "madar-labs-user-v1";
/** Where that person was kept before they had a key of their own: read once, so a returning visitor stays who they were. */
const OLD_PREFS = "madar-labs-prefs-v1";
/** Every list the stored data must hold to be read at all. */
const LISTS = ["suppliers", "materials", "receipts", "expected", "developments", "projects", "notifications"] as const;
const LAB: RoleId[] = ["mgr", "dep", "chem"];
/** Changes to the same test or name within this time are one change in the history: from the first value to the last. */
const ONE_SITTING = 10 * 60_000;
const PURPOSES: SamplePurpose[] = ["new", "existing", "later"];
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const emptyResults = (tests: TestSpec[]): Receipt["results"] => Object.fromEntries(tests.map((t) => [t.id, { lab: "", sup: "", corrected: [] }]));
const uid = (p: string) => p + Math.random().toString(36).slice(2, 10);
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const userIdOf = (name: string): RoleId | undefined => Object.values(PEOPLE).find((p) => p.name === name)?.id;

export function createMockApi(options: MockOptions = {}): LabApi {
  // read the clock at call time: a kept reference to Date.now would ignore a test's fixed date
  const { storage = null, latency = 0, now = () => Date.now(), releaseDelay = 10_000, seed = createSeed, key: KEY = DEMO_KEY, lasting = false, first = "chem", userKey: WHO = USER_KEY, onNotKept } = options;
  const today = () => new Date(now()).toDateString();
  let db: Database = load();
  // Who is "signed in": the demo person last chosen here. Nobody only after signing out, which the demo's own menu never offers.
  let who: RoleId | null = remembered();
  function remembered(): RoleId {
    try {
      // The demo's person moves from the old place to the demo's own key at once, whichever data opens first:
      // the old place is about to be written again without it.
      if (!storage?.getItem(USER_KEY)) {
        const old = (JSON.parse(storage?.getItem(OLD_PREFS) ?? "null") as { userId?: string } | null)?.userId;
        if (old && old in PEOPLE) storage?.setItem(USER_KEY, old);
      }
      const kept = storage?.getItem(WHO);
      if (kept && kept in PEOPLE) return kept as RoleId;
    } catch { /* unreadable storage: the first person */ }
    return first;
  }
  /** What a step looked like before it was done, and who did it: only that person can take it back. One step can touch several lots. */
  interface Snap { before: string; notices: string; by: string; /** the records the step left behind */ touched: string[]; /** what the step changed beside the records */ restore?: () => void }
  const undoSnaps = new Map<string, Snap>();
  // another tab changed the data (two people side by side): take its copy, so both see the same lab
  if (storage && typeof window !== "undefined") window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    const text = (list: Receipt[]) => new Map(list.map((r) => [r.id, JSON.stringify(r)])), was = text(db.receipts);
    db = load();
    // a step can be taken back only while its records are as that step left them: what was done to them elsewhere since must not be lost
    const is = text(db.receipts);
    for (const [id, snap] of [...undoSnaps]) if (snap.touched.some((x) => was.get(x) !== is.get(x))) undoSnaps.delete(id);
  });

  function load(): Database {
    try {
      const raw = storage ? JSON.parse(storage.getItem(KEY) ?? "null") : null;
      // the story is told relative to "today", so data from another day starts fresh; data that is to last has no such story
      // kept data of another shape (an older version, or a damaged copy) is not trusted: every list would fail on it
      if (raw && (lasting || raw.day === today()) && LISTS.every((k) => Array.isArray(raw.db?.[k]))) return raw.db as Database;
    } catch { /* unreadable storage: start fresh */ }
    return seed(now());
  }
  function persist() {
    try {
      if (!storage) throw new Error("nowhere to keep it");
      storage.setItem(KEY, JSON.stringify({ day: today(), db }));
    } catch {
      // storage full or unavailable: the program still works for this visit. Where the data is to last, the person must know.
      if (lasting) onNotKept?.();
    }
  }
  const wait = () => (latency ? new Promise<void>((r) => setTimeout(r, latency)) : Promise.resolve());

  const find = (id: string): Receipt => {
    const r = db.receipts.find((x) => x.id === id);
    if (!r) throw new ApiError("not_found", `No receipt ${id}`);
    return r;
  };
  const only = (actor: Person, ...roles: RoleId[]) => { if (!roles.includes(actor.id)) throw new ApiError("forbidden", `${actor.role} may not do this`); };
  const isLab = (actor: Person) => LAB.includes(actor.id);
  const findFor = (actor: Person, id: string): Receipt => {
    const r = find(id);
    // outside the lab a sample does not exist
    if (r.kind === "sample" && !isLab(actor)) throw new ApiError("forbidden", "Lab samples are for the lab only");
    return r;
  };

  const log = (r: Receipt, who: string, key: string, args: LogEntry["args"] = {}, tone: LogEntry["tone"] = "") => { r.log.push({ id: uid("l"), t: now(), who, key, args, tone }); };
  const notify = (to: RoleId | undefined, kind: NoticeKind, rid: string, args: Notice["args"] = {}) => {
    if (!to) return;
    db.notifications = db.notifications.filter((n) => !(n.to === to && n.rid === rid && n.kind === kind && n.args.test === args.test));
    db.notifications.unshift({ id: uid("n"), to, kind, rid, t: now(), read: false, args });
  };
  const dropNotice = (rid: string, kind: NoticeKind, test?: string) => { db.notifications = db.notifications.filter((n) => !(n.rid === rid && n.kind === kind && (!test || n.args.test === test))); };
  /** The record has moved on: the step before can no longer be taken back, for any of the lots it touched. */
  const dropSnap = (id: string) => undoSnaps.get(id)?.touched.forEach((x) => undoSnaps.delete(x));
  const snapshot = (group: Receipt[], actor: Person, touched = group.map((r) => r.id)) => {
    group.forEach((r) => dropSnap(r.id));
    const rids = group.map((r) => r.id);
    const snap: Snap = { before: JSON.stringify(group), notices: JSON.stringify(db.notifications.filter((n) => rids.includes(n.rid))), by: actor.name, touched };
    touched.forEach((id) => undoSnaps.set(id, snap));
  };
  /** A change beside the steps, such as an attached certificate: taking the last step back must not lose it. */
  const aside = (r: Receipt, change: (x: Receipt) => void) => {
    change(r);
    const snap = undoSnaps.get(r.id);
    if (!snap) return;
    const before = JSON.parse(snap.before) as Receipt[], old = before.find((x) => x.id === r.id) ?? before.find((x) => x.id === r.delivery);
    if (old) { change(old); snap.before = JSON.stringify(before); }
  };
  const arrivalOf = (r: Receipt): Arrival => ({ ...r, supplier: db.suppliers.find((s) => s.id === r.supplierId)?.name ?? r.source });
  const lotsOf = (r: Receipt) => db.receipts.filter((x) => x.delivery === r.delivery);

  /** `typed`: it comes from a delivery's form, not from the lab manager. */
  const supplierNamed = (name: string, typed = false): Supplier => {
    const clean = name.trim();
    let s = db.suppliers.find((x) => norm(x.name) === norm(clean));
    if (!s) { s = { id: uid("s"), name: clean, origin: "", ...(typed ? { typed } : {}) }; db.suppliers.push(s); }
    return s;
  };
  const sameAs = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  /** Writes a change in the material's history. A change that is taken back in the same sitting leaves no line. */
  function remember(m: Material, by: string, c: Pick<MaterialChange, "what" | "ref" | "name" | "from" | "to">) {
    const list = (m.history ??= []), at = list.findLastIndex((x) => x.what === c.what && x.ref === c.ref), last = list[at];
    if (last && last.by === by && now() - last.at < ONE_SITTING) {
      list.splice(at, 1);
      if (sameAs(last.from, c.to)) return;
      list.push({ ...last, name: c.name, at: now(), to: c.to });
    } else list.push({ id: uid("h"), at: now(), by, ...clone(c) });
  }
  function compare(m: Material, old: Material, by: string) {
    for (const k of ["name", "house", "code", "unit", "kind"] as const) if (old[k] !== m[k]) remember(m, by, { what: k, ref: "", name: "", from: old[k] || undefined, to: m[k] || undefined });
    for (const k of ["prod", "stab"] as const) if (old[k] !== m[k]) remember(m, by, { what: k, ref: "", name: "", ...(m[k] ? { to: "on" } : { from: "on" }) });
    const nameOf = (sid: string) => db.suppliers.find((x) => x.id === sid)?.name ?? "", source = (x: Material, sid: string) => { const s = x.sources[sid]; return [s?.trade, s?.maker, s?.origin].filter(Boolean).join(" · ") || undefined; };
    for (const sid of new Set([...old.suppliers, ...m.suppliers])) {
      const was = old.suppliers.includes(sid), is = m.suppliers.includes(sid);
      if (was !== is) remember(m, by, { what: "supplier", ref: sid, name: nameOf(sid), ...(is ? { to: "on" } : { from: "on" }) });
      else if (source(old, sid) !== source(m, sid)) remember(m, by, { what: "source", ref: sid, name: nameOf(sid), from: source(old, sid), to: source(m, sid) });
    }
    for (const id of new Set([...old.tests, ...m.tests].map((x) => x.id))) {
      const from = old.tests.find((x) => x.id === id), to = m.tests.find((x) => x.id === id);
      if (!sameAs(from, to)) remember(m, by, { what: "test", ref: id, name: (to ?? from)!.name, from, to });
    }
  }
  /** Deliveries and samples that came from a supplier who has been approved meanwhile: there is nothing left to ask. */
  function settleSuppliers(m: Material) {
    for (const r of db.receipts) {
      if (!r.otherSupplier || r.materialId !== m.id) continue;
      const sid = r.supplierId || db.suppliers.find((x) => norm(x.name) === norm(r.source))?.id;
      if (sid && m.suppliers.includes(sid)) { aside(r, (x) => { x.otherSupplier = false; }); dropNotice(r.id, "otherSupplier"); }
    }
    if (m.suppliers.length) db.receipts.filter((r) => r.materialId === m.id).forEach((r) => dropNotice(r.id, "noSupplier"));
  }
  function newMaterial(init: MaterialInit, by = ""): Material {
    // the next number, written as long as the codes already there: MP-063 after the lab's MP-062, MP-0212 after the demo's MP-0211
    const digits = db.materials.map((m) => m.code.replace(/\D/g, "")), codes = digits.map((x) => Number(x) || 0), width = Math.max(3, ...digits.map((x) => x.length));
    const m: Material = {
      id: uid("m"), code: "MP-" + String(Math.max(0, ...codes) + 1).padStart(width, "0"), name: (init.name ?? "").trim(), house: "", unit: init.unit ?? "kg", kind: init.kind ?? "raw",
      suppliers: [], sources: {}, tests: [], prod: false, stab: false, updated: now(), ...(init.fromRecord ? { fromRecord: init.fromRecord } : {}),
    };
    if (init.supplierId) addSource(m, init.supplierId, init);
    remember(m, by, { what: "created", ref: init.fromRecord ?? "", name: m.name });
    db.materials.push(m);
    return m;
  }
  /** The supplier is approved for the material; what is already recorded about him is not overwritten. */
  function addSource(m: Material, supplierId: string, d: { trade?: string; maker?: string; origin?: string }) {
    if (!m.suppliers.includes(supplierId)) m.suppliers.push(supplierId);
    const old = m.sources[supplierId];
    m.sources[supplierId] = { trade: old?.trade || d.trade || "", maker: old?.maker || d.maker || "", origin: old?.origin || d.origin || "" };
  }
  /**
   * An approved sample joins the materials list by itself, with its tests and its supplier.
   * Where a material of that name already has its standards, the sample is only tied to it: standards and approved suppliers are the lab manager's to change.
   */
  function joinMaterials(r: Receipt) {
    const known = db.materials.find((x) => norm(x.name) === norm(r.name)), m = known ?? newMaterial({ name: r.name, unit: r.unit, kind: r.materialKind, fromRecord: r.id });
    r.materialId = m.id;
    // a material the manager gave its suppliers does not get another one from a sample: he is asked
    const approved = !r.source || m.suppliers.some((sid) => norm(db.suppliers.find((x) => x.id === sid)?.name ?? "") === norm(r.source));
    r.otherSupplier = !approved && (m.tests.length > 0 || m.suppliers.length > 0);
    if (r.otherSupplier) notify("mgr", "otherSupplier", r.id, { value: r.source });
    if (m.tests.length) {
      log(r, "", "log.linked", { code: m.code }, "ok");
    } else {
      const old = clone(m);
      Object.assign(m, { tests: clone(r.tests), prod: m.prod || !!r.trials?.prod, stab: m.stab || !!r.trials?.stab, updated: now() });
      if (r.source && !r.otherSupplier) addSource(m, supplierNamed(r.source).id, r);
      if (known) compare(m, old, "");
      log(r, "", "log.informedSample", {}, "ok");
    }
    if (!m.suppliers.length) notify("mgr", "noSupplier", r.id);
  }
  /* ---------- the registration of a delivery, for a new one and for a correction ---------- */
  type Facts = Pick<Receipt, "trade" | "maker" | "origin" | "qty" | "unit" | "order" | "obs" | "coa" | "application">;
  const readFacts = (d: RegisterInput): Facts => {
    if (!isQuantity(d.qty)) throw new ApiError("invalid", "A quantity is required");
    return { trade: d.trade.trim(), maker: d.maker.trim(), origin: d.origin.trim(), qty: latinDigits(d.qty.trim()), unit: d.unit, order: latinDigits(d.order.trim()), obs: d.obs, coa: d.coa, application: d.application.trim() };
  };
  /** For a correction, `was` is the delivery as it stands: what was not corrected keeps the standards and the supplier it was registered with. */
  function readArrival(d: RegisterInput, was?: Receipt) {
    const facts = readFacts(d), m = db.materials.find((x) => x.id === d.materialId), typed = d.supplier.trim();
    const sameMaterial = !!was && d.materialId === was.materialId;
    const sameSupplier = sameMaterial && (d.supplierId ? d.supplierId === was.supplierId : norm(typed) === norm(db.suppliers.find((x) => x.id === was.supplierId)?.name ?? ""));
    if (sameMaterial && sameSupplier && (m || d.name.trim())) return { ...facts, name: m ? was.name : d.name.trim(), details: m ? was.details : d.details.trim(), prodDate: latinDigits(d.prodDate), expDate: latinDigits(d.expDate) };
    const approved = !!m?.suppliers.includes(d.supplierId);
    if (d.materialId ? !m || (!sameMaterial && !testsReady(m.tests)) || (!approved && !typed) : !d.name.trim() || !typed) throw new ApiError("invalid", "A material that has its standards, or the name of one with no code; and a supplier");
    const supplierId = approved ? d.supplierId : supplierNamed(typed, true).id;
    const standards = sameMaterial ? {} : { tests: clone(m?.tests ?? []), results: emptyResults(m?.tests ?? []), trials: { prod: !!m?.prod, stab: !!m?.stab } };
    return {
      ...facts, ...standards, materialId: m?.id ?? "", name: m?.name ?? d.name.trim(), details: m ? "" : d.details.trim(), supplierId,
      // only the lab manager approves a supplier; the delivery goes on meanwhile, and he is asked
      otherSupplier: !!m && !m.suppliers.includes(supplierId),
      prodDate: latinDigits(d.prodDate), expDate: latinDigits(d.expDate),
    } satisfies Partial<Receipt>;
  }
  const isNewSupplier = (r: Receipt, supplierId: string) => !db.receipts.some((x) => x.kind === "delivery" && x.delivery !== r.delivery && x.supplierId === supplierId);
  /** What the lab manager is asked about an arrival: its code, or its supplier. */
  function tellManager(r: Receipt) {
    (["uncoded", "newSupplier", "otherSupplier"] as const).forEach((kind) => dropNotice(r.id, kind));
    const value = db.suppliers.find((x) => x.id === r.supplierId)?.name ?? "";
    if (!r.materialId) notify("mgr", "uncoded", r.id);
    if (r.otherSupplier) notify("mgr", "otherSupplier", r.id, { value });
    else if (r.newSupplier) notify("mgr", "newSupplier", r.id, { value });
  }
  /** Purchasing's line for this arrival. Started from a line of the list: that line, unless the material, the supplier or the order was changed since. */
  function tickOff(r: Receipt, expectedId?: string) {
    const line = db.expected.find((x) => x.id === expectedId && !x.arrived && answers(x, arrivalOf(r))) ?? matchExpected(db.expected, arrivalOf(r));
    if (line) { line.arrived = { delivery: r.delivery, at: now() }; log(r, "", "log.expected", { order: line.order }); }
  }
  /** What a correction changed, field by field, for the log. */
  function corrections(a: Receipt, b: Receipt): { field: string; from: string; to: string }[] {
    const supplier = (r: Receipt) => db.suppliers.find((x) => x.id === r.supplierId)?.name ?? r.source, amount = (r: Receipt) => `${r.qty} ${r.unit}`;
    const fields: [string, (r: Receipt) => string | undefined][] = [
      ["fix.f.material", (r) => r.name], ["w.supplier", supplier], ["w.qty", amount], ["s.order", (r) => r.order], ["m.trade", (r) => r.trade], ["n.maker", (r) => r.maker], ["n.origin", (r) => r.origin],
      ["s.app", (r) => r.application], ["s.details", (r) => r.details], ["s.prod", (r) => r.prodDate], ["s.exp", (r) => r.expDate], ["m.kind", (r) => r.materialKind], ["s.obs", (r) => (r.kind === "sample" ? "" : r.obs)],
    ];
    return fields.map(([field, of]) => ({ field, from: of(a) || "—", to: of(b) || "—" })).filter((x) => x.from !== x.to);
  }

  const blankRecord = (id: string, actor: Person): Receipt => ({
    id, kind: "delivery", delivery: id, lotNo: 1, lotCount: 1, materialId: "", name: "", details: "", supplierId: "", source: "", trade: "", maker: "", origin: "", newSupplier: false,
    purpose: "later", triage: null, tests: [], results: {}, lot: "", qty: "", unit: "kg", order: "", prodDate: "", expDate: "", samples: 0, sampler: "", obs: "", coa: "",
    createdAt: now(), registeredBy: actor.name, application: "", trials: { prod: false, stab: false }, qc: null, assigned: null, taken: null, chemist: "", extras: null,
    decision: null, approved: null, rounds: [], remarks: [], release: null, doneAt: null, log: [],
  });
  const scheduleRelease = (r: Receipt) => { r.release = { at: now() + releaseDelay, sent: false }; };

  /** The warehouse and Purchasing are told the decision once the delay has passed. */
  function releaseDue() {
    let changed = false;
    for (const r of db.receipts) {
      if (r.release && !r.release.sent && now() >= r.release.at) {
        r.release.sent = true; r.doneAt = r.release.at; dropSnap(r.id); changed = true;
        const rejected = r.decision?.kind === "reject";
        if (r.kind === "sample") {
          // a sample starts and ends in the lab: Purchasing hears of an approved material, the warehouse of nothing
          if (rejected) log(r, "", "log.keptInLab"); else joinMaterials(r);
        } else {
          notify("wh", rejected ? "whRejected" : "whAccepted", r.id);
          // Purchasing also gets the reason of a concession or a rejection, so the supplier can be told
          log(r, "", r.decision ? "log.informedWhy" : "log.informed", {}, "ok");
        }
      }
    }
    if (changed) persist();
  }

  function startTrials(r: Receipt) {
    // what the material needed when the delivery was registered; later edits to the material do not change this receipt
    const m = r.trials ?? db.materials.find((x) => x.id === r.materialId);
    if (r.extras || !m || !(m.prod || m.stab)) return;
    const asp = r.tests.find((t) => t.type === "text"), last = r.rounds.findLast((x) => x.extras)?.extras;
    const rows = last?.stab?.rows ?? (["thermal", "light"] as const).map((kind) => ({ kind, cond: kind === "thermal" ? "oven" : "uv", prop: "Aspect", before: asp ? asp.text : "" }));
    // after a new sample or a new test the trials are set up as before, with nothing measured yet
    r.extras = {
      prod: m.prod ? { dept: last?.prod?.dept ?? "", qty: last?.prod?.qty ?? "", obs: "", verdict: "" } : null,
      stab: m.stab ? { days: last?.stab?.days ?? 15, start: now(), rows: rows.map((x) => ({ ...x, after: "", verdict: "" as const })) } : null,
      done: false,
    };
  }

  function settle(r: Receipt, actor: Person, before: ReturnType<typeof evaluate>) {
    const after = evaluate(r);
    if (after.filled === after.total && before.filled < after.total) log(r, actor.name, "log.entered");
    if (after.state === "trials" && before.state !== "trials") log(r, "", "log.trials", { days: r.extras?.stab ? r.extras.stab.days : 0 });
    // everything conforms: it waits for the certificate to be approved, and nobody outside the lab is told
    if (after.state === "approval" && before.state !== "approval") { log(r, "", "log.conform", {}, "ok"); notify("mgr", "approval", r.id); notify("dep", "approval", r.id); }
    if (after.state !== "approval") dropNotice(r.id, "approval");
    return after;
  }

  const done = async <T,>(value: T): Promise<T> => { persist(); await wait(); return clone(value); };

  return {
    async me() { return who ? clone(PEOPLE[who]) : null; },
    async signIn({ username }) {
      const person = (PEOPLE as Record<string, Person | undefined>)[username];
      if (!person) throw new ApiError("unauthorized", "The demo has no such person");
      who = person.id;
      try { storage?.setItem(WHO, who); } catch { /* not kept for the next visit: the demo still works */ }
      return clone(person);
    },
    async signOut() {
      who = null;
      try { storage?.removeItem(WHO); } catch { /* nothing was kept */ }
    },
    async listDemoPeople() { return ROLE_ORDER.map((id) => clone(PEOPLE[id])); },
    async listLookups() { await wait(); return { chemists: [...CHEMISTS], departments: [...DEPARTMENTS], properties: [...PROPERTIES] }; },
    watch(onChange) {
      if (!storage || typeof window === "undefined") return () => undefined;
      // another tab of this browser changed the data (two people side by side): the copy above is already the new one
      const changed = (e: StorageEvent) => { if (e.key?.startsWith("madar-labs-db")) onChange("all"); };
      window.addEventListener("storage", changed);
      return () => window.removeEventListener("storage", changed);
    },

    async listSuppliers() { releaseDue(); await wait(); return clone(db.suppliers); },
    async listMaterials() { releaseDue(); await wait(); return clone(db.materials); },
    async createMaterial(actor, init) { only(actor, "mgr"); return done(newMaterial(init, actor.name)); },
    async saveMaterial(actor, material) {
      only(actor, "mgr");
      const i = db.materials.findIndex((m) => m.id === material.id);
      if (i < 0) throw new ApiError("not_found");
      const old = db.materials[i], m: Material = { ...clone(material), updated: now(), history: old.history };
      compare(m, old, actor.name);
      db.materials[i] = m;
      settleSuppliers(m);
      return done(m);
    },
    async addSupplier(actor, name) {
      only(actor, "mgr");
      if (!name.trim()) throw new ApiError("invalid", "A supplier needs a name");
      const s = supplierNamed(name);
      delete s.typed;
      return done(s);
    },

    async listReceipts(actor) { releaseDue(); await wait(); return clone(isLab(actor) ? db.receipts : db.receipts.filter((r) => r.kind !== "sample")); },

    async registerReceipt(actor, d) {
      only(actor, "wh", "mgr");
      const arrival = readArrival(d), r = blankRecord("R-" + String(db.nextReceipt++).padStart(4, "0"), actor);
      Object.assign(r, arrival);
      r.newSupplier = isNewSupplier(r, r.supplierId);
      log(r, actor.name, r.materialId ? "log.registered" : "log.registeredUncoded");
      notify("qc", "check", r.id);
      tellManager(r);
      tickOff(r, d.expectedId);
      db.receipts.unshift(r);
      return done(r);
    },

    async correctReceipt(actor, id, d) {
      only(actor, "wh", "mgr");
      const r = find(id), lots = lotsOf(r), early = r.qc === null;
      if (r.kind !== "delivery") throw new ApiError("invalid", "A sample has its own form");
      if (!early) only(actor, "mgr");
      if (lots.some((x) => !isOpen(evaluate(x).state))) throw new ApiError("invalid", "A closed delivery can no longer be corrected");
      const next: Partial<Receipt> = early ? readArrival(d, r) : readFacts(d), before = clone(r);
      const changes = corrections(before, { ...before, ...next });
      const { coa = "", ...facts } = next, newCoa = coa !== r.coa;
      if (!changes.length && !newCoa) return done(r);
      for (const x of lots) {
        // what the quality check or the lab did before is now about other facts: it can no longer be taken back over the correction
        dropSnap(x.id);
        Object.assign(x, facts);
        changes.forEach((c) => log(x, actor.name, "log.fixed", c));
      }
      // each lot has its own certificate: only the one of this lot was on the form
      if (newCoa) { r.coa = coa; log(r, actor.name, coa ? "log.coa" : "log.coaRemoved"); }
      if (early && (before.materialId !== r.materialId || before.supplierId !== r.supplierId || before.name !== r.name)) {
        r.newSupplier = isNewSupplier(r, r.supplierId);
        tellManager(r);
        // a supplier that only the mistake brought in does not stay in the list
        if (before.supplierId !== r.supplierId && db.suppliers.find((x) => x.id === before.supplierId)?.typed && ![...db.receipts, ...db.expected].some((x) => x.supplierId === before.supplierId) && !db.materials.some((x) => x.suppliers.includes(before.supplierId) || x.sources[before.supplierId])) db.suppliers = db.suppliers.filter((x) => x.id !== before.supplierId);
      }
      // Purchasing's line is looked for again only when what it is found by was corrected
      if (before.materialId !== r.materialId || before.supplierId !== r.supplierId || before.name !== r.name || before.order !== r.order) {
        const ticked = db.expected.find((x) => x.arrived?.delivery === r.delivery);
        if (!ticked || !answers(ticked, arrivalOf(r))) { if (ticked) ticked.arrived = null; tickOff(r); }
      }
      return done(r);
    },

    async approveSupplier(actor, id) {
      only(actor, "mgr");
      const r = find(id), m = db.materials.find((x) => x.id === r.materialId);
      if (!m || !r.otherSupplier) throw new ApiError("invalid", "There is no supplier to approve on this record");
      const old = clone(m), supplierId = r.supplierId || supplierNamed(r.source).id;
      addSource(m, supplierId, r);
      m.updated = now();
      compare(m, old, actor.name);
      aside(r, (x) => log(x, actor.name, "log.supplierApproved", { name: db.suppliers.find((s) => s.id === supplierId)?.name ?? "", code: m.code }));
      settleSuppliers(m);
      return done(r);
    },

    async registerSample(actor, d) {
      // the warehouse can receive one too; from then on it is the lab's
      only(actor, "wh", ...LAB);
      if (!d.name.trim() || !isQuantity(d.qty)) throw new ApiError("invalid", "A sample needs a name and a quantity");
      const r = blankRecord("ECH-" + String(db.nextSample++).padStart(3, "0"), actor);
      Object.assign(r, {
        kind: "sample", name: d.name.trim(), trade: d.trade.trim(), source: d.source.trim(), maker: d.maker.trim(), origin: d.origin.trim(), qty: latinDigits(d.qty.trim()), unit: d.unit, coa: d.coa,
        purpose: PURPOSES.includes(d.purpose) ? d.purpose : "later", materialKind: d.kind, obs: d.note.trim(),
      } satisfies Partial<Receipt>);
      log(r, actor.name, "log.sampleIn");
      notify("mgr", "triage", r.id);
      db.receipts.unshift(r);
      return done(r);
    },

    async triageSample(actor, id, input) {
      only(actor, "mgr");
      const r = find(id), st = evaluate(r).state;
      if (st !== "triage" && !(st === "library" && input.way === "test")) throw new ApiError("invalid", "This sample is not waiting for that choice");
      if (input.way === "test" && !testsReady(input.tests)) throw new ApiError("invalid", "Choose at least one test, each with its limits");
      snapshot([r], actor);
      r.triage = { way: input.way, by: actor.name, at: now() };
      dropNotice(r.id, "triage");
      if (input.way === "library") { r.doneAt = now(); log(r, actor.name, "log.library"); return done(r); }
      r.doneAt = null;
      r.tests = clone(input.tests); r.results = emptyResults(r.tests); r.trials = { prod: input.prod, stab: input.stab };
      log(r, actor.name, "log.triaged", { n: r.tests.length });
      notify("dep", "distribute", r.id);
      return done(r);
    },

    async saveSample(actor, id, patch) {
      only(actor, ...LAB);
      const r = find(id);
      if (r.kind !== "sample") throw new ApiError("invalid", "Not a lab sample");
      const FACTS = ["name", "trade", "source", "maker", "origin", "qty", "unit"] as const, next: Partial<Receipt> = {};
      if (patch.kind || FACTS.some((k) => patch[k] !== undefined)) {
        if (!isOpen(evaluate(r).state) && evaluate(r).state !== "library") throw new ApiError("invalid", "A closed sample can no longer be corrected");
        for (const k of FACTS) { const text = patch[k]; if (text !== undefined) next[k] = k === "qty" ? latinDigits(text.trim()) : text.trim(); }
        if (patch.kind) next.materialKind = patch.kind;
        if (next.name === "" || (next.qty !== undefined && !isQuantity(next.qty))) throw new ApiError("invalid", "A sample needs a name and a quantity");
      }
      const changes = corrections(r, { ...r, ...next });
      aside(r, (x) => {
        Object.assign(x, next);
        changes.forEach((c) => log(x, actor.name, "log.fixed", c));
        if (patch.purpose && PURPOSES.includes(patch.purpose)) x.purpose = patch.purpose;
        if (patch.note !== undefined) x.obs = patch.note.trim();
      });
      return done(r);
    },

    async codeMaterial(actor, id, materialId) {
      only(actor, "mgr");
      const r = find(id), m = db.materials.find((x) => x.id === materialId);
      if (!isUncoded(r)) throw new ApiError("invalid", "This delivery already has a code");
      if (!m || !testsReady(m.tests)) throw new ApiError("invalid", "The material needs its tests first");
      const group = lotsOf(r);
      snapshot(group, actor);
      const old = clone(m), history = clone(m.history ?? []);
      const known = m.suppliers.includes(r.supplierId), source = m.sources[r.supplierId] && { ...m.sources[r.supplierId] };
      // Purchasing's list may name the same material; its lines get the code too
      const lines = db.expected.filter((x) => !x.materialId && norm(x.name) === norm(r.name));
      const sid = r.supplierId, aboutSupplier = (h: MaterialChange) => (h.what === "supplier" || h.what === "source") && h.ref === sid;
      const from = (x: Receipt) => x.materialId === materialId && (x.supplierId || db.suppliers.find((s) => norm(s.name) === norm(x.source))?.id) === sid;
      // registered while he was approved: never asked about
      const settledBefore = new Set(db.receipts.filter((x) => from(x) && !x.otherSupplier).map((x) => x.delivery));
      addSource(m, sid, r);
      compare(m, old, actor.name);
      settleSuppliers(m);
      const coded = clone(m.sources[sid]);
      undoSnaps.get(r.id)!.restore = () => {
        lines.forEach((x) => { x.materialId = ""; });
        // the material as it is now: what was changed on it since stays
        const cur = db.materials.find((x) => x.id === materialId);
        if (!cur || (known && !sameAs(cur.sources[sid], coded))) return;
        if (source) cur.sources[sid] = source; else delete cur.sources[sid];
        cur.history = [...(cur.history ?? []).filter((h) => !aboutSupplier(h)), ...history.filter(aboutSupplier)].sort((x, y) => x.at - y.at);
        if (known) return;
        cur.suppliers = cur.suppliers.filter((x) => x !== sid);
        // the question is open again for what came from him, as the records are now, once per delivery
        const told = new Set<string>();
        for (const x of db.receipts.filter((y) => from(y) && !settledBefore.has(y.delivery) && y.decision?.kind !== "reject")) {
          aside(x, (y) => { y.otherSupplier = true; });
          if (!told.has(x.delivery)) notify("mgr", "otherSupplier", x.id, { value: supplierOf(x, db.suppliers) });
          told.add(x.delivery);
        }
      };
      lines.forEach((x) => { x.materialId = m.id; });
      for (const x of group) {
        Object.assign(x, { materialId: m.id, name: m.name, tests: clone(m.tests), results: emptyResults(m.tests), trials: { prod: m.prod, stab: m.stab } } satisfies Partial<Receipt>);
        log(x, actor.name, "log.coded", { code: m.code });
        dropNotice(x.id, "uncoded");
      }
      if (evaluate(r).state === "distribute") notify("dep", "distribute", group[0].id);
      return done(r);
    },

    async checkQuality(actor, id, f) {
      only(actor, "qc");
      const r = find(id);
      if (evaluate(r).state !== "check") throw new ApiError("invalid", "This delivery is not waiting for the quality check");
      const notes = f.notes.trim(), result = f.quantity && f.packaging && f.prodDates && f.expDates ? "ok" : "remarks";
      if (result === "remarks" && !notes) throw new ApiError("invalid", "Remarks must be written");
      const lots = f.lots.map((x) => ({ lot: latinDigits(x.lot.trim()), prodDate: latinDigits(x.prodDate.trim()), expDate: latinDigits(x.expDate.trim()) }));
      if (!lots.length || lots.some((x) => !x.lot) || new Set(lots.map((x) => norm(x.lot))).size < lots.length) throw new ApiError("invalid", "Each lot needs its own number");
      const ids = lots.map((_, i) => (lots.length > 1 ? `${r.id}-${i + 1}` : r.id));
      snapshot([r], actor, ids);
      r.qc = { result, quantity: f.quantity, packaging: f.packaging, prodDates: f.prodDates, expDates: f.expDates, notes, by: actor.name, at: now() };
      // at least one sample per lot, because each lot is analysed
      r.samples = Math.max(lots.length, Math.round(f.samples) || 1); r.sampler = actor.name;
      log(r, actor.name, result === "ok" ? "log.checked" : "log.checkedRemarks", notes ? { why: notes } : {}, result === "ok" ? "" : "bad");
      const records = lots.map((lot, i): Receipt => ({ ...clone(r), ...lot, id: ids[i], lotNo: i + 1, lotCount: lots.length }));
      db.receipts.splice(db.receipts.indexOf(r), 1, ...records);
      dropNotice(r.id, "check");
      // what was already said about the delivery now points at its first lot
      db.notifications.forEach((n) => { if (n.rid === r.id) n.rid = ids[0]; });
      if (!isUncoded(r)) notify("dep", "distribute", ids[0]);
      if (result !== "ok") notify("mgr", "remarks", ids[0]);
      return done(records[0]);
    },

    async assignSample(actor, id, chemists, allLots = false) {
      only(actor, "dep", "mgr");
      const r = find(id);
      if (evaluate(r).state !== "distribute") throw new ApiError("invalid", "This sample is not waiting for distribution");
      const to = [...new Set(chemists)].filter((name) => CHEMISTS.includes(name));
      if (!to.length) throw new ApiError("invalid", "Choose at least one chemist");
      const group = allLots ? lotsOf(r).filter((x) => evaluate(x).state === "distribute") : [r];
      snapshot(group, actor);
      for (const x of group) {
        // nobody works on it yet: whoever takes it becomes its chemist
        x.assigned = { to, by: actor.name, at: now() }; x.chemist = "";
        log(x, actor.name, "log.assigned", { to: to.join(", ") });
        dropNotice(x.id, "distribute");
      }
      to.forEach((name) => notify(userIdOf(name), "assigned", r.id));
      return done(r);
    },

    async takeSample(actor, id, code) {
      const r = find(id);
      // the whole team sees the sample: a colleague can take it when the chemist it was given to is away or busy
      only(actor, "chem");
      if (evaluate(r).state !== "take" || !r.assigned) throw new ApiError("invalid", "This sample is not waiting to be received");
      const given = r.assigned.to.includes(actor.name);
      // the sample has moved on: whoever gave it out can no longer take that step back over the chemist's head.
      // The chemist who took it by mistake can put it back, until a result is written.
      snapshot([r], actor);
      r.taken = { by: actor.name, at: now(), code: code.trim() }; r.chemist = actor.name;
      log(r, actor.name, given ? "log.taken" : "log.takenFor", { ...(r.taken.code ? { why: r.taken.code } : {}), ...(given ? {} : { to: r.assigned.to.join(", ") }) });
      dropNotice(r.id, "assigned");
      return done(r);
    },

    async setResult(actor, id, testId, field, typed) {
      only(actor, "chem");
      const value = latinDigits(typed); // a figure typed on an Arabic keypad is kept as the paper writes it
      const r = find(id);
      const test = r.tests.find((t) => t.id === testId), cell = r.results[testId];
      if (!test || !cell) throw new ApiError("not_found");
      if (isLocked(r) || !r.taken) throw new ApiError("invalid", "This record can no longer be changed");
      const before = evaluate(r);
      const same = { receipt: clone(r), before: before.state, after: before.state, becameFail: false, corrected: false };
      const old = cell[field];
      if (old === value) return same;
      if (field === "sup") { aside(r, (x) => { if (x.results[testId]) x.results[testId].sup = value; }); return done({ ...same, receipt: r }); }
      // the bench has started on it: the step before can no longer be taken back over the chemist's head
      dropSnap(r.id);
      // a material with extra trials gets them as soon as its tests start
      startTrials(r);
      const wasFail = judge(test, old) === false, wasJudged = judge(test, old) !== null;
      // whoever finishes a colleague's sample is named, once per round of results
      if (actor.name !== r.chemist && !analysts({ chemist: r.chemist, results: r.results, rounds: [] }).includes(actor.name)) log(r, actor.name, "log.continued", { name: r.chemist });
      cell.lab = value; cell.by = actor.name; cell.at = now();
      const isFail = judge(test, value) === false;
      let corrected = false;
      if (wasJudged && old !== "") { cell.corrected.push({ from: old, at: now(), by: actor.name }); corrected = true; log(r, actor.name, "log.corrected", { test: test.name, from: old, to: value || "—" }); }
      if (isFail && !wasFail) { log(r, "", "log.fail", { test: test.name, value }, "bad"); notify("mgr", "fail", r.id, { test: test.name, value }); }
      else if (isFail && wasFail) notify("mgr", "fail", r.id, { test: test.name, value });
      else if (wasFail) { dropNotice(r.id, "fail", test.name); notify("mgr", "corrected", r.id, { test: test.name, value }); }
      const after = settle(r, actor, before);
      return done({ receipt: r, before: before.state, after: after.state, becameFail: isFail && !wasFail, corrected });
    },

    async saveObservation(actor, id, text, testId) {
      only(actor, "chem");
      const r = find(id), clean = text.trim();
      if (isLocked(r) || !r.taken) throw new ApiError("invalid", "This record can no longer be changed");
      const cell = testId === undefined ? null : r.results[testId];
      if (cell === undefined) throw new ApiError("not_found");
      dropSnap(r.id); // the bench has started on it
      if (!cell) r.note = clean;
      else if (clean) cell.obs = clean;
      else delete cell.obs;
      return done(r);
    },

    async takeNewSample(actor, id) {
      only(actor, "qc");
      const r = find(id);
      if (!wantsNewSample(r)) throw new ApiError("invalid", "No new sample is wanted for this delivery");
      snapshot([r], actor);
      r.rounds.at(-1)!.taken = { by: actor.name, at: now() };
      log(r, actor.name, "log.newSample");
      dropNotice(r.id, "resample");
      notify(userIdOf(r.chemist), "sampleReady", r.id);
      return done(r);
    },

    async saveTrials(actor, id, extras) {
      only(actor, "chem");
      const r = find(id);
      if (isLocked(r) || !r.extras || evaluate(r).state !== "trials") throw new ApiError("invalid", "The extra trials of this receipt are not open");
      r.extras = { ...clone(extras), done: r.extras.done };
      return done(r);
    },

    async finishTrials(actor, id) {
      only(actor, "chem");
      const r = find(id);
      if (!r.extras || evaluate(r).state !== "trials") throw new ApiError("invalid");
      const before = evaluate(r);
      // finished by mistake: the chemist can open them again, until the manager has approved or decided
      snapshot([r], actor);
      r.extras.done = true;
      log(r, actor.name, "log.trialsDone");
      const after = settle(r, actor, before);
      if (after.state === "decision") notify("mgr", "fail", r.id, { test: "trials", value: "" });
      return done(r);
    },

    async approve(actor, id) {
      only(actor, "mgr", "dep");
      const r = find(id);
      if (evaluate(r).state !== "approval") throw new ApiError("invalid", "This certificate is not waiting for an approval");
      snapshot([r], actor);
      r.approved = { by: actor.name, at: now() };
      log(r, actor.name, "log.approved", {}, "ok");
      scheduleRelease(r);
      dropNotice(r.id, "approval");
      dropNotice(r.id, "corrected");
      return done(r);
    },

    async decide(actor, id, kind, why) {
      only(actor, "mgr");
      const r = find(id), st = evaluate(r).state;
      // a concession is for a result outside the standard; where everything conforms there is nothing to concede
      if (st !== "decision" && !(st === "approval" && kind !== "concession")) throw new ApiError("invalid", "This receipt is not waiting for a decision");
      if ((kind === "concession" || kind === "reject") && !why.trim()) throw new ApiError("invalid", "A concession or a rejection needs a written reason");
      snapshot([r], actor);
      if (kind === "resample" || kind === "retest") {
        // everything of this round is kept with it: the results, what was observed, and the trials that were finished or begun.
        // After a new test of the same sample, trials that are not finished go on instead.
        const begun = !!r.extras && (!!r.extras.prod?.obs || !!r.extras.prod?.verdict || !!r.extras.stab?.rows.some((x) => x.after || x.verdict));
        const tried = !!r.extras?.done || (kind === "resample" && begun);
        r.rounds.push({ kind, at: now(), by: actor.name, results: clone(r.results), failed: failedTests(r).map((t) => t.name), note: r.note ?? "", ...(tried ? { extras: clone(r.extras!) } : {}) });
        Object.values(r.results).forEach((c) => { c.lab = ""; c.corrected = []; delete c.by; delete c.at; delete c.obs; });
        r.note = "";
        // the next round has its own trials. Only a stability test still running on the same sample goes on.
        if (tried || kind === "resample") r.extras = null;
        log(r, actor.name, "log.decision." + kind, { why });
        notify(userIdOf(r.chemist), kind, r.id);
        // the quality officer takes the new sample, so he is told too; a lab sample has no such step
        if (kind === "resample" && r.kind === "delivery") notify("qc", kind, r.id);
      } else {
        const without = kind === "concession" ? trialsPending(r) : [];
        r.decision = { kind, why: why.trim(), by: actor.name, at: now(), ...(without.length ? { withoutTrials: without } : {}) };
        log(r, actor.name, "log.decision." + kind, { why }, kind === "reject" ? "bad" : "ok");
        scheduleRelease(r);
        if (kind === "reject" && r.otherSupplier) {
          // nothing of this lot is used; the question goes on with another lot of the delivery
          const next = lotsOf(r).find((x) => x !== r && x.otherSupplier && x.decision?.kind !== "reject"), has = (x: Receipt) => db.notifications.some((n) => n.rid === x.id && n.kind === "otherSupplier");
          const moves = has(r) && !!next && !has(next);
          dropNotice(r.id, "otherSupplier");
          if (moves) { notify("mgr", "otherSupplier", next.id, { value: supplierOf(r, db.suppliers) }); undoSnaps.get(r.id)!.restore = () => dropNotice(next.id, "otherSupplier"); }
        }
      }
      dropNotice(r.id, "fail");
      dropNotice(r.id, "corrected");
      dropNotice(r.id, "approval");
      return done(r);
    },

    async attachCoa(actor, id, file) {
      const r = findFor(actor, id);
      if (!file.trim()) throw new ApiError("invalid", "No file");
      aside(r, (x) => { x.coa = file.trim(); log(x, actor.name, "log.coa"); });
      return done(r);
    },

    async addRemark(actor, id, text) {
      only(actor, ...LAB);
      const r = find(id), st = evaluate(r).state;
      if (r.kind !== "delivery" || !r.release?.sent || (st !== "accepted" && st !== "concession")) throw new ApiError("invalid", "Only an accepted delivery takes a remark from production");
      if (!text.trim()) throw new ApiError("invalid", "Write the remark");
      r.remarks.push({ id: uid("u"), text: text.trim(), by: actor.name, at: now() });
      log(r, actor.name, "log.useRemark", { why: text.trim() }, "bad");
      return done(r);
    },

    async undo(actor, id) {
      releaseDue(); // once the decision has been passed on, it is too late
      const snap = undoSnaps.get(id);
      if (!snap || db.receipts.some((r) => snap.touched.includes(r.id) && r.release?.sent)) throw new ApiError("nothing_to_undo");
      if (snap.by !== actor.name) throw new ApiError("forbidden", "Only the person who did the step can take it back");
      const before = JSON.parse(snap.before) as Receipt[], at = db.receipts.findIndex((r) => snap.touched.includes(r.id));
      if (snap.touched.length === before.length) before.forEach((b) => { db.receipts[db.receipts.findIndex((r) => r.id === b.id)] = b; });
      // the lots of a quality check that is taken back become one delivery again
      else { db.receipts = db.receipts.filter((r) => !snap.touched.includes(r.id)); db.receipts.splice(at, 0, ...before); }
      // only the alerts of these records go back; alerts about other receipts are untouched
      db.notifications = (JSON.parse(snap.notices) as Notice[]).concat(db.notifications.filter((n) => !snap.touched.includes(n.rid))).sort((a, b) => b.t - a.t);
      // a supplier who was approved since is not asked about again
      db.notifications = db.notifications.filter((n) => n.kind !== "otherSupplier" || db.receipts.some((r) => r.id === n.rid && r.otherSupplier));
      dropSnap(id);
      snap.restore?.();
      return done(before.find((r) => r.id === id) ?? before[0]);
    },
    async canUndo(actor, id) { releaseDue(); return undoSnaps.get(id)?.by === actor.name; },

    async listExpected(actor) { only(actor, "wh", "mgr"); await wait(); return clone(db.expected); },
    async importExpected(actor, rows) {
      only(actor, "wh", "mgr");
      const fresh = rows.filter((x) => !db.expected.some((y) => norm(y.order) === norm(x.order) && norm(y.name) === norm(x.name)));
      for (const x of fresh) {
        const m = db.materials.find((y) => [y.name, y.house, y.code].some((n) => n && norm(n) === norm(x.name)));
        const line: Expected = { ...clone(x), id: "EX-" + db.nextExpected++, materialId: m?.id ?? "", supplierId: db.suppliers.find((y) => norm(y.name) === norm(x.supplier))?.id ?? "", arrived: null };
        // the delivery may have come before the list did; only its order number can tell, not the material alone
        const came = db.receipts.find((r) => r.kind === "delivery" && !!r.order.trim() && norm(r.order) === norm(line.order) && answers(line, arrivalOf(r)));
        if (came) line.arrived = { delivery: came.delivery, at: came.createdAt };
        db.expected.push(line);
      }
      return done(fresh.length);
    },

    async listNotices(to) { releaseDue(); await wait(); return clone(db.notifications.filter((n) => n.to === to)); },
    async markNoticeRead(id) { const n = db.notifications.find((x) => x.id === id); if (n) n.read = true; persist(); },

    async listDevelopments() { await wait(); return clone(db.developments); },
    async saveDevelopment(_actor, development) {
      const i = db.developments.findIndex((d) => d.id === development.id);
      if (i < 0) throw new ApiError("not_found");
      db.developments[i] = clone(development);
      return done(db.developments[i]);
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
      db.projects[i] = clone(project);
      return done(db.projects[i]);
    },

    async reset() { storage?.removeItem(KEY); db = seed(now()); undoSnaps.clear(); persist(); },
  };
}
