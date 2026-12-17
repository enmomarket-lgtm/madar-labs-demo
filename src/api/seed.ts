/** Invented demo data. Test names and standards follow the kinds of certificate the lab shared; every supplier, person, lot and result is made up. */
import { judge } from "@/domain/rules";
import type { Database, Development, Expected, ExtraTrials, LogEntry, Material, Person, Project, QcCheck, Receipt, ResultCell, RoleId, Round, Source, StabilityRow, Supplier, TestSpec } from "@/domain/types";

const DAY = 864e5;

// One demo user per role of the six-stage flow.
export const PEOPLE: Record<RoleId, Person> = {
  wh: { id: "wh", name: "K. Sow", initials: "KS", role: "warehouse" },
  qc: { id: "qc", name: "M. Ndiaye", initials: "MN", role: "qc" },
  dep: { id: "dep", name: "O. Mansour", initials: "OM", role: "deputy" },
  chem: { id: "chem", name: "A. Diop", initials: "AD", role: "chemist" },
  mgr: { id: "mgr", name: "F. Haddad", initials: "FH", role: "manager" },
};
export const ROLE_ORDER: RoleId[] = ["wh", "qc", "dep", "chem", "mgr"];
export const CHEMISTS = ["A. Diop", "S. Fall", "N. Kane"];
/** Proposed for a stability test; the chemist can write any other. */
export const PROPERTIES = ["Aspect", "Couleur", "Odeur", "pH", "Viscosité", "Densité"];
export const DEPARTMENTS = ["Atelier poudres", "Atelier liquides", "Atelier cosmétique"];
const INSPECTORS = ["M. Ndiaye", "I. Sow", "K. Ba"];

const T = (id: string, name: string, unit: string, type: TestSpec["type"], a: number | string, b?: number): TestSpec =>
  type === "text" ? { id, name, unit, type, min: null, max: null, text: String(a) }
    : type === "range" ? { id, name, unit, type, min: Number(a), max: b ?? null, text: "" }
      : type === "min" ? { id, name, unit, type, min: Number(a), max: null, text: "" }
        : { id, name, unit, type, min: null, max: Number(a), text: "" };

const CHECKED = { result: "ok" as const, quantity: true, packaging: true, prodDates: true, expDates: true, notes: "" };

interface ReceiptSeed {
  lot: string; qty: string; createdAt: number; unit?: string; application?: string; team?: string[]; order?: string; prodDate?: string; expDate?: string;
  samples?: number; sampler?: string; obs?: string; coa?: string; chemist?: string; lab?: string[]; sup?: string[];
  qc?: QcCheck | null; assigned?: Receipt["assigned"]; taken?: Receipt["taken"];
  approved?: Receipt["approved"]; rounds?: Round[]; resultsAt?: number; more0?: Partial<Receipt>;
  extras?: ExtraTrials | null; decision?: Receipt["decision"]; release?: Receipt["release"]; doneAt?: number | null; more?: LogEntry[];
}

export function createSeed(now = Date.now()): Database {
  // Before 11:00 the "morning's" deliveries would lie in the future, so the whole story moves back one day.
  const early = new Date(now).getHours() < 11 ? 1 : 0;
  const at = (daysAgo: number, h: number, m: number) => { const d = new Date(now - (daysAgo + early) * DAY); d.setHours(h, m, 0, 0); return Math.min(d.getTime(), now - 6e4); };
  const iso = (daysFromNow: number) => { const d = new Date(now + daysFromNow * DAY); return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`; };
  const thousands = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

  const suppliers: Supplier[] = [
    { id: "atlas", name: "Atlas Chimie", origin: "Maroc" },
    { id: "sahel", name: "Sahel Ingrédients", origin: "Sénégal" },
    { id: "oceane", name: "Océane Trading", origin: "Chine" },
    { id: "lumen", name: "Lumen Arômes", origin: "France" },
    { id: "teranga", name: "Teranga Distribution", origin: "Sénégal" },
    { id: "boreal", name: "Boreal Chemicals", origin: "Émirats" },
    { id: "delta", name: "Delta Nil Négoce", origin: "Égypte" },
  ];

  const src = (trade: string, maker: string, origin: string): Source => ({ trade, maker, origin });
  const mat = (id: string, code: string, name: string, house: string, unit: string, sources: Record<string, Source>, tests: TestSpec[], more: Partial<Material> = {}): Material =>
    ({ id, code, name, house, unit, kind: "raw", suppliers: Object.keys(sources), sources, tests, prod: false, stab: false, updated: at(14, 10, 12), ...more });
  const materials: Material[] = [
    mat("sles", "MP-0147", "Sodium lauryl éther sulfate 70 %", "TA-70", "kg", { atlas: src("Atlanol LES 70", "Tensio Maghreb", "Maroc"), boreal: src("Boreasol N70", "Gulf Surfactants", "Émirats") }, [
      T("asp", "Aspect", "", "text", "Pâte jaune paille, trouble"), T("ma", "Matière active", "%", "range", 68, 72), T("ph", "pH", "", "range", 6.5, 9.5),
      T("ss", "Sulfate de sodium", "%", "max", 1.5), T("mns", "Matière non sulfatée", "%", "max", 3.5), T("fe", "Fer", "ppm", "max", 5), T("diox", "1,4-Dioxane", "ppm", "max", 20)]),
    mat("labs", "MP-0012", "Acide sulfonique (LABS)", "AS-96", "t", { teranga: src("Teracid LAB", "Cap-Vert Chimie", "Sénégal"), atlas: src("Atlanol SA 96", "Tensio Maghreb", "Maroc") }, [
      T("klett", "Degré de Klett", "°Klett", "max", 50), T("ma", "Matière active", "%", "min", 96), T("h2so4", "Acide sulfurique", "%", "max", 1.5),
      T("hum", "Humidité", "%", "max", 1), T("ndom", "NDOM", "%", "max", 2)]),
    mat("soda", "MP-0031", "Carbonate de soude léger", "CS-L", "t", { oceane: src("Soda Light 992", "Shandong Haiyu", "Chine") }, [
      T("asp", "Aspect", "", "text", "Poudre blanche"), T("alk", "Alcalinité totale", "%", "min", 99.2), T("nacl", "NaCl", "%", "max", 0.7),
      T("fe", "Fer", "%", "max", 0.0035), T("ins", "Insolubles dans l'eau", "%", "max", 0.03)], { prod: true, stab: true }),
    mat("citric", "MP-0020", "Acide citrique monohydraté", "AC-M", "kg", { sahel: src("Citrosel M", "Weifang Lanhai", "Chine"), atlas: src("Atlacid C", "Weifang Lanhai", "Chine"), teranga: src("Citric Mono", "Anhui Fengda", "Chine") }, [
      T("asp", "Aspect", "", "text", "Cristaux blancs"), T("pur", "Pureté", "%", "min", 99.5), T("hum", "Humidité", "%", "max", 0.5), T("cen", "Cendres sulfatées", "%", "max", 0.05)]),
    mat("glyc", "MP-0058", "Glycérine végétale 99,5 %", "GL-995", "kg", { sahel: src("Glycesel V", "Oléo Sahel", "Sénégal"), boreal: src("Boreaglyc 995", "Palm Oleo Works", "Malaisie") }, [
      T("asp", "Aspect", "", "text", "Liquide limpide, incolore"), T("pur", "Pureté", "%", "min", 99.5), T("dens", "Densité à 20 °C", "g/cm³", "range", 1.26, 1.264), T("ph", "pH (solution 10 %)", "", "range", 5, 8)]),
    mat("nacl", "MP-0063", "Chlorure de sodium", "SEL-F", "t", { teranga: src("Sel fin industriel", "Salins du Saloum", "Sénégal") }, [T("pur", "Pureté", "%", "min", 99), T("hum", "Humidité", "%", "max", 0.5)]),
    mat("lime", "MP-0210", "Parfum citron vert", "PF-CV", "kg", { lumen: src("Lime Zest 4410", "Lumen Arômes", "France") }, [
      T("asp", "Aspect", "", "text", "Liquide jaune pâle"), T("dens", "Densité à 20 °C", "g/cm³", "range", 0.87, 0.89), T("ri", "Indice de réfraction", "", "range", 1.465, 1.475)], { kind: "perfume", stab: true }),
  ];
  const M_ = (id: string) => materials.find((m) => m.id === id)!;
  const copy = <X,>(x: X): X => JSON.parse(JSON.stringify(x));

  let logSeq = 0;
  const ev = (t: number, who: string, key: string, args: LogEntry["args"] = {}, tone: LogEntry["tone"] = ""): LogEntry => ({ id: "l" + ++logSeq, t, who, key, args, tone });

  const receipt = (num: number, mid: string, sup: string, o: ReceiptSeed): Receipt => {
    const m = M_(mid), tests = copy(m.tests), results: Record<string, ResultCell> = {};
    const c = o.createdAt, soon = (min: number) => Math.min(c + min * 6e4, now - 3e4);
    const chemist = o.chemist ?? "A. Diop", source = m.sources[sup];
    tests.forEach((t, i) => {
      const lab = o.lab?.[i] ?? "";
      results[t.id] = { lab, sup: o.sup?.[i] ?? "", corrected: [], ...(lab ? { by: chemist, at: o.resultsAt ?? soon(80) } : {}) };
    });
    // stages before the lab: quality check, distribution, sample receipt (null = not done yet)
    const qc = o.qc === undefined ? { ...CHECKED, by: o.sampler ?? "M. Ndiaye", at: soon(25) } : o.qc;
    const assigned = o.assigned === undefined ? (qc ? { to: o.team ?? [chemist], by: "O. Mansour", at: soon(40) } : null) : o.assigned;
    const taken = o.taken === undefined ? (assigned ? { by: chemist, at: soon(50), code: "" } : null) : o.taken;
    const log = [ev(c, "K. Sow", "log.registered")];
    if (qc) log.push(ev(qc.at, qc.by, qc.result === "ok" ? "log.checked" : "log.checkedRemarks"));
    if (assigned) log.push(ev(assigned.at, assigned.by, "log.assigned", { to: assigned.to.join(", ") }));
    if (taken) log.push(ev(taken.at, taken.by, "log.taken"));
    return {
      id: "R-0" + num, kind: "delivery", delivery: "R-0" + num, lotNo: 1, lotCount: 1, materialId: mid, name: m.name, details: "", supplierId: sup, source: "", trade: source.trade, maker: source.maker, origin: source.origin, newSupplier: false,
      purpose: "later", triage: null, trials: { prod: m.prod, stab: m.stab }, tests, results,
      lot: o.lot, qty: o.qty, unit: o.unit ?? m.unit, order: o.order ?? "", prodDate: o.prodDate ?? "", expDate: o.expDate ?? "",
      samples: o.samples ?? 2, sampler: qc ? qc.by : "", obs: o.obs ?? "", coa: o.coa ?? "",
      createdAt: c, registeredBy: "K. Sow", application: o.application ?? "", qc, assigned, taken, chemist: taken ? taken.by : "",
      extras: o.extras ?? null, decision: o.decision ?? null, approved: o.approved ?? null,
      rounds: o.rounds ?? [], remarks: [], release: o.release ?? null, doneAt: o.doneAt ?? null, log: log.concat(o.more ?? []), ...o.more0,
    };
  };
  const stabRows = (before: string): StabilityRow[] => [
    { kind: "thermal", cond: "oven", prop: "Aspect", before, after: "", verdict: "" },
    { kind: "light", cond: "uv", prop: "Aspect", before, after: "", verdict: "" },
  ];

  const receipts: Receipt[] = [];
  // a material the lab has not coded, from a supplier who delivers for the first time
  receipts.push({
    ...receipt(416, "nacl", "teranga", { lot: "", qty: "500", unit: "kg", order: "BC-1197", createdAt: at(0, 10, 35), qc: null }),
    materialId: "", name: "Gomme xanthane", details: "Poudre crème, sacs de 25 kg. Pour épaissir les gels.", supplierId: "delta", trade: "Xantho 200", maker: "Alexandria Biopolymers", origin: "Égypte", newSupplier: true, samples: 0,
    trials: { prod: false, stab: false }, tests: [], results: {}, log: [ev(at(0, 10, 35), "K. Sow", "log.registeredUncoded"), ev(at(0, 10, 35), "", "log.expected", { order: "BC-1197" })],
  });
  // one delivery in three lots: each lot has its own analysis, decision and certificate
  const lot = (n: number, o: Partial<ReceiptSeed>): Receipt => ({
    ...receipt(417, "citric", "atlas", { lot: `AC-2611-1${n}`, qty: "9 000", order: "BC-1196", prodDate: iso(-35 + n), expDate: iso(1060 + n), samples: 3, coa: "certificat-AC-2611.pdf", createdAt: at(0, 8, 20), team: ["A. Diop", "S. Fall"], chemist: "S. Fall", sup: ["ok", "99.7", "0.3", "0.02"], ...o }),
    id: "R-0417-" + n, delivery: "R-0417", lotNo: n, lotCount: 3,
  });
  receipts.push(lot(1, { lab: ["ok", "99.8", "0.31", "0.02"], more: [ev(at(0, 10, 10), "S. Fall", "log.entered"), ev(at(0, 10, 10), "", "log.conform", {}, "ok")] }));
  receipts.push(lot(2, { lab: ["ok", "99.6"] }));
  receipts.push(lot(3, {}));
  // three deliveries still on their way to the bench, one at each early stage
  receipts.push(receipt(415, "lime", "lumen", { lot: "LA-2611-04", qty: "250", order: "BC-1195", prodDate: iso(-20), expDate: iso(710), coa: "certificat-LA-2611-04.pdf", application: "Liquide vaisselle citron", createdAt: at(0, 10, 20), qc: null, more0: { lot: "", samples: 0 } }));
  receipts.push(receipt(414, "labs", "atlas", { lot: "AC-2611-02", qty: "24", order: "BC-1193", prodDate: iso(-25), expDate: iso(705), samples: 3, createdAt: at(0, 9, 50), assigned: null,
    qc: { ...CHECKED, result: "remarks", packaging: false, notes: "Deux fûts cabossés, sans fuite.", by: "M. Ndiaye", at: at(0, 10, 5) } }));
  receipts.push(receipt(413, "nacl", "teranga", { lot: "TD-2611-07", qty: "30", order: "BC-1190", prodDate: iso(-30), expDate: iso(1065), samples: 2, createdAt: at(0, 9, 15), taken: null, team: ["A. Diop", "S. Fall"], application: "Usine du Mali", sup: ["99.4", "0.2"] }));
  receipts.push(receipt(412, "sles", "atlas", { lot: "AC-2610-19", qty: "20 000", order: "BC-1187", prodDate: iso(-38), expDate: iso(692), samples: 3, coa: "certificat-AC-2610-19.pdf", application: "Liquide vaisselle · usine de Dakar", createdAt: at(0, 8, 52),
    sup: ["ok", "70.2", "8.7", "0.5", "1.5", "0.1", "18"], lab: ["ok", "70.4", "8.9"] }));
  receipts.push(receipt(411, "citric", "sahel", { lot: "SI-2609-07", qty: "5 000", order: "BC-1179", prodDate: iso(-80), expDate: iso(1015), createdAt: at(0, 8, 5), coa: "certificat-SI-2609-07.pdf",
    sup: ["ok", "99.8", "0.3", "0.02"], lab: ["ok", "99.7", "0.8", "0.03"],
    more: [ev(at(0, 9, 40), "", "log.fail", { test: "Humidité", value: "0.8" }, "bad"), ev(at(0, 9, 41), "A. Diop", "log.entered")] }));
  receipts.push(receipt(410, "glyc", "boreal", { lot: "BX-77120", qty: "12 000", order: "BC-1176", prodDate: iso(-51), expDate: iso(679), createdAt: at(0, 7, 48), samples: 2, sup: ["ok", "99.7", "1.2615", "6.4"] }));
  receipts.push(receipt(409, "soda", "oceane", { lot: "OT-202609", qty: "200", order: "BC-1164", prodDate: iso(-70), expDate: iso(660), samples: 5, createdAt: at(4, 8, 30),
    sup: ["ok", "99.31", "0.54", "0.0015", "0.016"], lab: ["ok", "99.40", "0.50", "0.002", "0.02"],
    extras: { prod: { dept: "Atelier poudres", qty: "50 kg", obs: "", verdict: "" }, stab: { days: 15, start: at(4, 10, 0), rows: stabRows("Poudre blanche") }, done: false },
    more: [ev(at(4, 9, 55), "A. Diop", "log.entered"), ev(at(4, 10, 0), "", "log.trials", { days: 15 })] }));

  // history: eight weeks of closed receipts, generated with a fixed seed so every visit shows the same lab
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <X,>(a: X[]): X => a[Math.floor(rnd() * a.length)];
  const within = (t: TestSpec) => {
    if (t.type === "text") return "ok";
    if (t.type === "max") return String(Number((t.max! * (0.2 + rnd() * 0.65)).toPrecision(3)));
    if (t.type === "min") return String(Number((t.min! + Math.max(t.min! * 0.002, 0.05) * (0.3 + rnd())).toFixed(2)));
    return String(Number((t.min! + (t.max! - t.min!) * (0.2 + rnd() * 0.6)).toFixed(t.max! - t.min! < 0.05 ? 4 : 2)));
  };
  const beyond = (t: TestSpec) => (t.type === "text" ? "nok" : t.type === "min" ? String(Number((t.min! - Math.max(t.min! * 0.006, 0.2)).toFixed(2))) : String(Number((t.max! * 1.18).toPrecision(3))));
  const prefixes: Record<string, string> = { atlas: "AC", sahel: "SI", oceane: "OT", lumen: "LA", teranga: "TD", boreal: "BX" };
  let daysAgo = 2;
  for (let num = 408; num >= 366; num--) {
    const m = num === 408 ? M_("labs") : pick(materials);
    const sup = num === 408 ? "teranga" : pick(m.suppliers);
    const roll = rnd();
    const outcome = num === 408 || roll < 0.8 ? "accepted" : roll < 0.9 ? "reject" : "concession";
    const sres = m.tests.map(within), lres = m.tests.map(within);
    if (outcome !== "accepted") { const i = 1 + Math.floor(rnd() * (m.tests.length - 1)); lres[i] = beyond(m.tests[i]); }
    const created = at(daysAgo, 8 + Math.floor(rnd() * 6), Math.floor(rnd() * 59));
    const closed = created + (1 + rnd() * 5) * 36e5;
    const chemist = rnd() < 0.6 ? "A. Diop" : "S. Fall";
    const decision = outcome === "accepted" ? null : { kind: outcome, why: outcome === "reject" ? "Hors norme confirmé après contre-analyse." : "Écart faible, sans effet sur le produit fini.", by: "F. Haddad", at: closed } as const;
    receipts.push(receipt(num, m.id, sup, {
      resultsAt: closed - 6e5, approved: decision ? null : { by: num % 3 ? "F. Haddad" : "O. Mansour", at: closed },
      lot: `${prefixes[sup]}-${2600 + (num % 90)}-${String(10 + (num % 19))}`, qty: m.unit === "t" ? String(5 + Math.floor(rnd() * 90)) : thousands((2 + Math.floor(rnd() * 20)) * 500),
      order: "BC-" + (1000 + num + 190), prodDate: iso(-daysAgo - 40), expDate: iso(700 - daysAgo), createdAt: created, chemist, sampler: pick(INSPECTORS),
      sup: sres, lab: lres, decision, doneAt: closed, release: { at: closed, sent: true },
      extras: m.prod || m.stab ? { prod: m.prod ? { dept: "Atelier poudres", qty: "50 kg", obs: "RAS", verdict: "ok" } : null, stab: m.stab ? { days: 7, start: created, rows: stabRows("Conforme").map((x) => ({ ...x, after: "Inchangé", verdict: "ok" as const })) } : null, done: true } : null,
      more: [ev(closed - 6e5, chemist, "log.entered"),
        decision ? ev(closed, "F. Haddad", "log.decision." + outcome, {}, outcome === "reject" ? "bad" : "ok") : ev(closed, num % 3 ? "F. Haddad" : "O. Mansour", "log.approved", {}, "ok"),
        ev(closed + 1e4, "", "log.informed")],
    }));
    daysAgo += rnd() < 0.35 ? 0 : 1 + (rnd() < 0.3 ? 1 : 0);
  }

  // the second sample of a delivery that failed a first time: both dates are kept side by side
  const again = receipts.find((r) => r.id === "R-0407")!, firstDay = again.createdAt + 3 * 36e5, askedAt = firstDay + 36e5;
  const failing = again.tests.find((t) => t.type !== "text")!;
  const firstResults = copy(again.results);
  firstResults[failing.id].lab = beyond(failing);
  Object.values(firstResults).forEach((c) => { c.by = "S. Fall"; c.at = firstDay; });
  const failed = again.tests.filter((t) => judge(t, firstResults[t.id].lab) === false);
  Object.assign(again, {
    chemist: "S. Fall", taken: { ...again.taken!, by: "S. Fall" }, assigned: { ...again.assigned!, to: ["S. Fall"] }, decision: null, approved: null, release: null, doneAt: null,
    extras: again.extras ? { ...again.extras, done: false } : null,
    rounds: [{ kind: "resample", at: askedAt, by: "F. Haddad", results: firstResults, failed: failed.map((t) => t.name) }],
    log: [...again.log.slice(0, 3), ev(again.taken!.at, "S. Fall", "log.taken"), ...failed.map((t) => ev(firstDay, "", "log.fail", { test: t.name, value: firstResults[t.id].lab }, "bad")), ev(askedAt, "F. Haddad", "log.decision.resample", { why: "Reprendre un échantillon du même lot." })],
  } satisfies Partial<Receipt>);
  again.tests.forEach((t, i) => { const c = again.results[t.id]; if (i < 2) Object.assign(c, { by: "S. Fall", at: at(0, 9, 5) }); else { c.lab = ""; delete c.by; delete c.at; } });

  // used in production after it was accepted, and a problem showed there
  const used = receipts.find((r) => r.id === "R-0408")!, usedAt = at(1, 14, 10);
  used.remarks = [{ id: "u1", text: "40 kg écartés en production : grumeaux au mélange.", by: "O. Mansour", at: usedAt }];
  used.log.push(ev(usedAt, "O. Mansour", "log.useRemark", { why: used.remarks[0].text }, "bad"));

  const formula = (code: string, note: string, parts: Record<string, number>, results: Record<string, string>, daysBack: number) => ({ code, note, parts, results, createdAt: at(daysBack, 11, 0) });
  const parts = (a: number, b: number, c: number, d: number, e: number, f: number) => ({ "Eau déminéralisée": a, "Acide sulfonique (LABS)": b, "SLES 70 %": c, "Soude 50 % (neutralisation)": d, "Parfum citron vert": e, "Conservateur": f });
  const results = (ph: string, visc: string, foam: string, am: string, asp: string) => ({ "pH": ph, "Viscosité (mPa·s)": visc, "Hauteur de mousse (mm)": foam, "Matière active (%)": am, "Aspect": asp });
  const developments: Development[] = [
    { id: "DEV-014", name: "Liquide vaisselle citron", base: "Liquide vaisselle citron, formule en production", owner: "A. Diop", status: "testing", createdAt: at(12, 9, 0), note: "Objectif : plus de mousse, même coût matière.",
      versions: [formula("V00", "Formule de référence", parts(76.4, 10, 8, 4.8, 0.5, 0.3), results("7.4", "820", "148", "14.9", "Limpide, jaune"), 12),
        formula("V01", "SLES +2 %", parts(74.4, 10, 10, 4.8, 0.5, 0.3), results("7.5", "1040", "171", "16.3", "Limpide, jaune"), 7),
        formula("V02", "LABS −1 %, SLES +3 %", parts(74.9, 9, 11, 4.3, 0.5, 0.3), results("7.6", "1180", "176", "16.1", ""), 2)] },
    { id: "DEV-013", name: "Savon liquide mains aloé", base: "Savon liquide mains, formule en production", owner: "S. Fall", status: "approved", createdAt: at(41, 9, 0), note: "Réduire le temps de dissolution.",
      decision: { kind: "approve", why: "V01 retenue.", by: "F. Haddad", at: at(20, 16, 0) },
      versions: [formula("V00", "Formule de référence", parts(80, 6, 9, 3, 1.7, 0.3), results("6.8", "2100", "132", "11.4", "Nacré"), 41),
        formula("V01", "Ordre d'ajout modifié", parts(80.2, 6, 9, 3, 1.5, 0.3), results("6.7", "2150", "134", "11.4", "Nacré"), 28)] },
  ];
  const projects: Project[] = [
    { id: "PRJ-007", name: "Gel douche au karité", requester: "Direction marketing", owner: "A. Diop", status: "testing", stage: 3, createdAt: at(19, 9, 0), brief: "Gel douche doux, parfum léger, au beurre de karité, flacon 500 ml.",
      research: "Tensioactifs doux envisagés ; stabilité du beurre de karité à vérifier.", materials: ["sles", "glyc", "lime", "ECH-012"],
      trials: [{ code: "V00", note: "Base SLES + glycérine", result: "Séparation après 48 h" }, { code: "V01", note: "Ajout d'un solubilisant", result: "Stable à 7 jours" }] },
    { id: "PRJ-006", name: "Nettoyant sol au pin", requester: "Direction commerciale", owner: "S. Fall", status: "decision", stage: 4, createdAt: at(47, 9, 0), brief: "Nettoyant sol parfumé au pin, peu moussant.",
      research: "Base LABS neutralisée, peu de SLES.", materials: ["labs", "nacl"], trials: [{ code: "V00", note: "Base LABS", result: "Mousse trop forte" }, { code: "V01", note: "LABS −3 %", result: "Conforme au cahier des charges" }] },
    { id: "PRJ-004", name: "Shampooing solide", requester: "Direction marketing", owner: "A. Diop", status: "stopped", stage: 2, createdAt: at(96, 9, 0), brief: "Shampooing solide sans emballage plastique.",
      research: "Procédé de coulée à chaud.", materials: ["glyc"], trials: [], decision: { kind: "stop", why: "Équipement de pressage non disponible cette année.", by: "F. Haddad", at: at(60, 15, 0) } },
  ];

  // what reached the lab directly, outside any delivery: same steps, but they start and end in the lab
  const sample = (num: number, name: string, unit: string, qty: string, createdAt: number, by: string, o: Partial<Receipt>): Receipt => {
    const id = "ECH-0" + num;
    return {
      ...receipt(0, "nacl", "teranga", { lot: "", qty, unit, createdAt, qc: null }), id, kind: "sample", delivery: id, materialId: "", name, supplierId: "", trade: "", maker: "", origin: "", registeredBy: by,
      trials: { prod: false, stab: false }, tests: [], results: {}, samples: 0, ...o, log: [ev(createdAt, by, "log.sampleIn"), ...(o.log ?? [])],
    };
  };
  const filled = (tests: TestSpec[], values: string[], by: string, t: number) => Object.fromEntries(tests.map((x, i): [string, ResultCell] => [x.id, { lab: values[i] ?? "", sup: "", corrected: [], ...(values[i] ? { by, at: t } : {}) }]));
  const butter = [T("asp", "Aspect", "", "text", "Pâte ivoire, homogène"), T("fus", "Point de fusion", "°C", "range", 32, 45), T("aci", "Indice d'acide", "mg KOH/g", "max", 5), T("hum", "Humidité", "%", "max", 0.2)];
  const blossom = [T("asp", "Aspect", "", "text", "Liquide limpide, incolore"), T("dens", "Densité à 20 °C", "g/cm³", "range", 0.86, 0.9), T("ri", "Indice de réfraction", "", "range", 1.46, 1.475)];
  receipts.push(
    sample(13, "Argile blanche (kaolin)", "g", "500", at(0, 9, 30), "A. Diop", { source: "Delta Nil Négoce", trade: "Kaolin Cosmo", maker: "Sinaï Minerals", origin: "Égypte", purpose: "new", obs: "Pour un masque visage." }),
    sample(12, "Beurre de karité brut", "kg", "2", at(6, 11, 20), "A. Diop", {
      source: "Coopérative de Kédougou", maker: "Coopérative de Kédougou", origin: "Sénégal", purpose: "new", obs: "Couleur ivoire, odeur marquée. À essayer dans le gel douche.",
      triage: { way: "test", by: "F. Haddad", at: at(5, 9, 0) }, tests: butter, results: filled(butter, ["ok", "36"], "N. Kane", at(1, 11, 0)), trials: { prod: true, stab: false },
      assigned: { to: ["N. Kane"], by: "O. Mansour", at: at(5, 10, 0) }, taken: { by: "N. Kane", at: at(2, 9, 0), code: "" }, chemist: "N. Kane",
      extras: { prod: { dept: "", qty: "", obs: "", verdict: "" }, stab: null, done: false },
      log: [ev(at(5, 9, 0), "F. Haddad", "log.triaged", { n: 4 }), ev(at(5, 10, 0), "O. Mansour", "log.assigned", { to: "N. Kane" }), ev(at(2, 9, 0), "N. Kane", "log.taken")],
    }),
    sample(11, "Parfum fleur d'oranger", "g", "250", at(13, 15, 5), "F. Haddad", {
      source: "Lumen Arômes", trade: "Néroli Soft 221", maker: "Lumen Arômes", origin: "France", purpose: "existing", obs: "Pour le savon liquide mains.", materialId: "neroli",
      triage: { way: "test", by: "F. Haddad", at: at(13, 15, 10) }, tests: blossom, results: filled(blossom, ["ok", "0.878", "1.468"], "A. Diop", at(11, 10, 0)),
      assigned: { to: ["A. Diop"], by: "O. Mansour", at: at(12, 9, 0) }, taken: { by: "A. Diop", at: at(12, 9, 30), code: "" }, chemist: "A. Diop",
      approved: { by: "F. Haddad", at: at(10, 9, 0) }, release: { at: at(10, 9, 0), sent: true }, doneAt: at(10, 9, 0),
      log: [ev(at(13, 15, 10), "F. Haddad", "log.triaged", { n: 3 }), ev(at(12, 9, 0), "O. Mansour", "log.assigned", { to: "A. Diop" }), ev(at(12, 9, 30), "A. Diop", "log.taken"), ev(at(11, 10, 0), "A. Diop", "log.entered"), ev(at(10, 9, 0), "F. Haddad", "log.approved", {}, "ok"), ev(at(10, 9, 0), "", "log.informedSample", {}, "ok")],
    }),
    sample(10, "Tensioactif APG (alkyl polyglucoside)", "L", "1", at(27, 9, 40), "S. Fall", {
      purpose: "later", triage: { way: "library", by: "F. Haddad", at: at(26, 9, 0) }, doneAt: at(26, 9, 0), log: [ev(at(26, 9, 0), "F. Haddad", "log.library")],
    }),
  );
  // the approved sample joined the materials list by itself
  materials.push(mat("neroli", "MP-0211", "Parfum fleur d'oranger", "PF-FO", "g", { lumen: src("Néroli Soft 221", "Lumen Arômes", "France") }, blossom, { kind: "perfume", updated: at(10, 9, 0), fromRecord: "ECH-011" }));

  // Purchasing's weekly list: what arrived is ticked off, what did not is still there
  const due = (days: number) => { const d = new Date(now + days * DAY); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const line = (n: number, order: string, mid: string, sup: string, qty: string, days: number, delivery = ""): Expected => {
    const m = M_(mid), s = suppliers.find((x) => x.id === sup)!, r = receipts.find((x) => x.delivery === delivery);
    return { id: "EX-" + n, order, name: m.name, materialId: mid, supplierId: sup, supplier: s.name, maker: m.sources[sup].maker, origin: m.sources[sup].origin, qty, unit: m.unit, due: due(days), arrived: r ? { delivery, at: r.createdAt } : null };
  };
  const expected: Expected[] = [
    line(1, "BC-1184", "nacl", "teranga", "30", -3),
    line(2, "BC-1193", "labs", "atlas", "24", -1, "R-0414"),
    line(3, "BC-1195", "lime", "lumen", "250", 0, "R-0415"),
    line(4, "BC-1196", "citric", "atlas", "9 000", 0, "R-0417"),
    { ...line(5, "BC-1197", "nacl", "teranga", "500", 0, "R-0416"), name: "Gomme xanthane", materialId: "", supplierId: "delta", supplier: "Delta Nil Négoce", maker: "Alexandria Biopolymers", origin: "Égypte", unit: "kg" },
    line(6, "BC-1199", "glyc", "sahel", "6 000", 1),
    line(7, "BC-1201", "sles", "boreal", "15 000", 3),
  ];

  const rejected = receipts.find((r) => r.decision?.kind === "reject")!;
  return {
    suppliers, materials, receipts, expected, developments, projects,
    notifications: [
      { id: "n9", to: "mgr", kind: "newSupplier", rid: "R-0416", t: at(0, 10, 35), read: false, args: { value: "Delta Nil Négoce" } },
      { id: "n5", to: "mgr", kind: "uncoded", rid: "R-0416", t: at(0, 10, 35), read: false, args: {} },
      { id: "n10", to: "qc", kind: "check", rid: "R-0416", t: at(0, 10, 35), read: false, args: {} },
      { id: "n2", to: "qc", kind: "check", rid: "R-0415", t: at(0, 10, 20), read: false, args: {} },
      { id: "n6", to: "mgr", kind: "approval", rid: "R-0417-1", t: at(0, 10, 10), read: false, args: {} },
      { id: "n7", to: "dep", kind: "approval", rid: "R-0417-1", t: at(0, 10, 10), read: false, args: {} },
      { id: "n3", to: "dep", kind: "distribute", rid: "R-0414", t: at(0, 10, 5), read: false, args: {} },
      { id: "n4", to: "chem", kind: "assigned", rid: "R-0413", t: at(0, 9, 55), read: false, args: {} },
      { id: "n1", to: "mgr", kind: "fail", rid: "R-0411", t: at(0, 9, 40), read: false, args: { test: "Humidité", value: "0.8" } },
      { id: "n8", to: "mgr", kind: "triage", rid: "ECH-013", t: at(0, 9, 30), read: false, args: {} },
      { id: "n11", to: "wh", kind: "whAccepted", rid: "R-0408", t: used.doneAt!, read: false, args: {} },
      { id: "n12", to: "wh", kind: "whRejected", rid: rejected.id, t: rejected.doneAt!, read: true, args: {} },
    ],
    nextReceipt: 418,
    nextSample: 14,
    nextExpected: 8,
  };
}
