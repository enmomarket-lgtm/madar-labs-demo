/** Invented demo data. Test names and standards follow the kinds of certificate the lab shared; every supplier, person, lot and result is made up. */
// relative, not "@/": the server loads this file too, to fill a demo database
import { deviation, deviations } from "../domain/rules";
import type { Database, Development, ExtraTrials, LogEntry, Material, Person, Project, QcCheck, Receipt, ResultCell, RoleId, StabilityRow, Supplier, TestSpec } from "@/domain/types";

const DAY = 864e5;

// One demo user per role of the six-stage flow.
export const PEOPLE: Record<RoleId, Person> = {
  wh: { id: "wh", name: "K. Sow", initials: "KS", role: "warehouse" },
  qc: { id: "qc", name: "M. Ndiaye", initials: "MN", role: "qc" },
  dep: { id: "dep", name: "O. Mansour", initials: "OM", role: "deputy" },
  chem: { id: "chem", name: "A. Diop", initials: "AD", role: "chemist" },
  mgr: { id: "mgr", name: "F. Haddad", initials: "FH", role: "manager" },
  pur: { id: "pur", name: "R. Gueye", initials: "RG", role: "purchasing" },
};
export const ROLE_ORDER: RoleId[] = ["wh", "qc", "dep", "chem", "mgr", "pur"];
export const CHEMISTS = ["A. Diop", "S. Fall", "N. Kane"];
export const DEPARTMENTS = ["Atelier poudres", "Atelier liquides", "Atelier cosmétique"];
const INSPECTORS = ["M. Ndiaye", "I. Sow", "K. Ba"];

const T = (id: string, name: string, unit: string, type: TestSpec["type"], a: number | string, b?: number): TestSpec =>
  type === "text" ? { id, name, unit, type, min: null, max: null, text: String(a) }
    : type === "range" ? { id, name, unit, type, min: Number(a), max: b ?? null, text: "" }
      : type === "min" ? { id, name, unit, type, min: Number(a), max: null, text: "" }
        : { id, name, unit, type, min: null, max: Number(a), text: "" };

interface ReceiptSeed {
  lot: string; qty: string; createdAt: number; unit?: string; kind?: Receipt["kind"]; application?: string; team?: string[]; order?: string; prodDate?: string; expDate?: string;
  samples?: number; sampler?: string; obs?: string; coa?: string; chemist?: string; lab?: string[]; sup?: string[];
  qc?: QcCheck | null; assigned?: Receipt["assigned"]; taken?: Receipt["taken"];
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
  ];

  const mat = (id: string, code: string, name: string, unit: string, sups: string[], tests: TestSpec[], more: Partial<Material> = {}): Material =>
    ({ id, code, name, unit, kind: "raw", suppliers: sups, tests, prod: false, stab: false, updated: at(14, 10, 12), ...more });
  const materials: Material[] = [
    mat("sles", "MP-0147", "Sodium lauryl éther sulfate 70 %", "kg", ["atlas", "boreal"], [
      T("asp", "Aspect", "", "text", "Pâte jaune paille, trouble"), T("ma", "Matière active", "%", "range", 68, 72), T("ph", "pH", "", "range", 6.5, 9.5),
      T("ss", "Sulfate de sodium", "%", "max", 1.5), T("mns", "Matière non sulfatée", "%", "max", 3.5), T("fe", "Fer", "ppm", "max", 5), T("diox", "1,4-Dioxane", "ppm", "max", 20)]),
    mat("labs", "MP-0012", "Acide sulfonique (LABS)", "t", ["teranga", "atlas"], [
      T("klett", "Degré de Klett", "°Klett", "max", 50), T("ma", "Matière active", "%", "min", 96), T("h2so4", "Acide sulfurique", "%", "max", 1.5),
      T("hum", "Humidité", "%", "max", 1), T("ndom", "NDOM", "%", "max", 2)]),
    mat("soda", "MP-0031", "Carbonate de soude léger", "t", ["oceane"], [
      T("asp", "Aspect", "", "text", "Poudre blanche"), T("alk", "Alcalinité totale", "%", "min", 99.2), T("nacl", "NaCl", "%", "max", 0.7),
      T("fe", "Fer", "%", "max", 0.0035), T("ins", "Insolubles dans l'eau", "%", "max", 0.03)], { prod: true, stab: true }),
    mat("citric", "MP-0020", "Acide citrique monohydraté", "kg", ["sahel", "atlas", "teranga"], [
      T("asp", "Aspect", "", "text", "Cristaux blancs"), T("pur", "Pureté", "%", "min", 99.5), T("hum", "Humidité", "%", "max", 0.5), T("cen", "Cendres sulfatées", "%", "max", 0.05)]),
    mat("glyc", "MP-0058", "Glycérine végétale 99,5 %", "kg", ["sahel", "boreal"], [
      T("asp", "Aspect", "", "text", "Liquide limpide, incolore"), T("pur", "Pureté", "%", "min", 99.5), T("dens", "Densité à 20 °C", "g/cm³", "range", 1.26, 1.264), T("ph", "pH (solution 10 %)", "", "range", 5, 8)]),
    mat("nacl", "MP-0063", "Chlorure de sodium", "t", ["teranga"], [T("pur", "Pureté", "%", "min", 99), T("hum", "Humidité", "%", "max", 0.5)]),
    mat("lime", "MP-0210", "Parfum citron vert", "kg", ["lumen"], [
      T("asp", "Aspect", "", "text", "Liquide jaune pâle"), T("dens", "Densité à 20 °C", "g/cm³", "range", 0.87, 0.89), T("ri", "Indice de réfraction", "", "range", 1.465, 1.475)], { kind: "compound", stab: true }),
  ];
  const M_ = (id: string) => materials.find((m) => m.id === id)!;
  const copy = <X,>(x: X): X => JSON.parse(JSON.stringify(x));

  let logSeq = 0;
  const ev = (t: number, who: string, key: string, args: LogEntry["args"] = {}, tone: LogEntry["tone"] = ""): LogEntry => ({ id: "l" + ++logSeq, t, who, key, args, tone });

  const receipt = (num: number, mid: string, sup: string, o: ReceiptSeed): Receipt => {
    const m = M_(mid), tests = copy(m.tests), results: Record<string, ResultCell> = {};
    tests.forEach((t, i) => { results[t.id] = { lab: o.lab?.[i] ?? "", sup: o.sup?.[i] ?? "", corrected: [] }; });
    const c = o.createdAt, soon = (min: number) => Math.min(c + min * 6e4, now - 3e4);
    const chemist = o.chemist ?? "A. Diop";
    // stages before the lab: quality check, distribution, sample receipt (null = not done yet)
    const qc = o.qc === undefined ? { result: "ok" as const, notes: "", by: o.sampler ?? "M. Ndiaye", at: soon(25) } : o.qc;
    const assigned = o.assigned === undefined ? (qc ? { to: o.team ?? [chemist], by: "O. Mansour", at: soon(40) } : null) : o.assigned;
    const taken = o.taken === undefined ? (assigned ? { by: chemist, at: soon(50), code: "" } : null) : o.taken;
    const log = [ev(c, "K. Sow", "log.registered")];
    if (qc) log.push(ev(qc.at, qc.by, qc.result === "ok" ? "log.checked" : "log.checkedRemarks"));
    if (assigned) log.push(ev(assigned.at, assigned.by, "log.assigned", { to: assigned.to.join(", ") }));
    if (taken) log.push(ev(taken.at, taken.by, "log.taken"));
    return {
      id: "R-0" + num, materialId: mid, name: m.name, supplierId: sup, tests, results,
      lot: o.lot, qty: o.qty, unit: o.unit ?? m.unit, order: o.order ?? "", prodDate: o.prodDate ?? "", expDate: o.expDate ?? "",
      samples: o.samples ?? 2, sampler: qc ? qc.by : "", obs: o.obs ?? "", coa: o.coa ?? "",
      createdAt: c, registeredBy: "K. Sow", kind: o.kind ?? "delivery", application: o.application ?? "", qc, assigned, taken, chemist: taken ? taken.by : "",
      extras: o.extras ?? null, decision: o.decision ?? null,
      rounds: [], release: o.release ?? null, doneAt: o.doneAt ?? null, log: log.concat(o.more ?? []),
    };
  };
  const stabRows = (before: string): StabilityRow[] => [
    { kind: "thermal", cond: "oven", prop: "Aspect", before, after: "", verdict: "" },
    { kind: "light", cond: "uv", prop: "Aspect", before, after: "", verdict: "" },
  ];

  const receipts: Receipt[] = [];
  // three deliveries still on their way to the bench, one at each early stage
  receipts.push(receipt(415, "lime", "lumen", { lot: "LA-2611-04", qty: "250", order: "BC-1195", prodDate: iso(-20), expDate: iso(710), coa: "certificat-LA-2611-04.pdf", application: "Liquide vaisselle citron", createdAt: at(0, 10, 20), qc: null }));
  receipts.push(receipt(414, "labs", "atlas", { lot: "AC-2611-02", qty: "24", order: "BC-1193", prodDate: iso(-25), expDate: iso(705), samples: 3, createdAt: at(0, 9, 50), assigned: null,
    qc: { result: "remarks", notes: "Deux fûts cabossés, sans fuite.", by: "M. Ndiaye", at: at(0, 10, 5) } }));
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
  // a concession accepts a small excess, a few percent at most; a rejection is well beyond
  const slightly = (t: TestSpec) => (t.type === "min" ? String(Number((t.min! - Math.max(t.min! * 0.004, 0.1)).toFixed(2))) : String(Number((t.max! * 1.03).toPrecision(4))));
  const frPct = (x: number | null) => String(x ?? 0).replace(".", ",");
  const prefixes: Record<string, string> = { atlas: "AC", sahel: "SI", oceane: "OT", lumen: "LA", teranga: "TD", boreal: "BX" };
  let daysAgo = 2;
  for (let num = 408; num >= 366; num--) {
    const m = num === 408 ? M_("labs") : pick(materials);
    const sup = num === 408 ? "teranga" : pick(m.suppliers);
    const roll = rnd();
    const outcome = num === 408 || roll < 0.8 ? "accepted" : roll < 0.9 ? "reject" : "concession";
    const sres = m.tests.map(within), lres = m.tests.map(within);
    let why = "Hors norme confirmé après contre-analyse.";
    if (outcome !== "accepted") {
      let i = 1 + Math.floor(rnd() * (m.tests.length - 1));
      if (outcome === "reject") lres[i] = beyond(m.tests[i]);
      else {
        // a concession is on a measured value, accepted for a reason that says how far it is and on what evidence
        const measured = m.tests.findIndex((x, k) => k >= i && x.type !== "text"), first = m.tests.findIndex((x) => x.type !== "text");
        i = measured >= 0 ? measured : first >= 0 ? first : i;
        lres[i] = m.tests[i].type === "text" ? "nok" : slightly(m.tests[i]);
        const d = deviation(m.tests[i], lres[i]);
        // the reason goes to Purchasing, who answers the supplier: it gives the size, and leaves the test to the lab
        why = d?.pct != null
          ? `Écart de ${frPct(d.pct)} % ${d.side === "min" ? "en dessous" : "au-dessus"} de la norme, confirmé par contre-analyse. Essai de fabrication conforme ; accord de la production pour ce lot.`
          : "Aspect non conforme, confirmé par contre-analyse. Essai de fabrication conforme ; accord de la production pour ce lot.";
      }
    }
    const created = at(daysAgo, 8 + Math.floor(rnd() * 6), Math.floor(rnd() * 59));
    const closed = created + (1 + rnd() * 5) * 36e5;
    const chemist = rnd() < 0.6 ? "A. Diop" : "S. Fall";
    const decision = outcome === "accepted" ? null : { kind: outcome, why, by: "F. Haddad", at: closed } as const;
    const made = receipt(num, m.id, sup, {
      lot: `${prefixes[sup]}-${2600 + (num % 90)}-${String(10 + (num % 19))}`, qty: m.unit === "t" ? String(5 + Math.floor(rnd() * 90)) : thousands((2 + Math.floor(rnd() * 20)) * 500),
      order: "BC-" + (1000 + num + 190), prodDate: iso(-daysAgo - 40), expDate: iso(700 - daysAgo), createdAt: created, chemist, sampler: pick(INSPECTORS),
      sup: sres, lab: lres, decision, doneAt: closed, release: { at: closed, sent: true },
      extras: m.prod || m.stab ? { prod: m.prod ? { dept: "Atelier poudres", qty: "50 kg", obs: "RAS", verdict: "ok" } : null, stab: m.stab ? { days: 7, start: created, rows: stabRows("Conforme").map((x) => ({ ...x, after: "Inchangé", verdict: "ok" as const })) } : null, done: true } : null,
      more: [ev(closed - 6e5, chemist, "log.entered"),
        decision ? ev(closed, "F. Haddad", "log.decision." + outcome, {}, outcome === "reject" ? "bad" : "ok") : ev(closed, "", "log.accepted", {}, "ok"),
        ev(closed + 1e4, "", "log.informed")],
    });
    // kept with the decision, as the server does
    if (made.decision) made.decision = { ...made.decision, deviations: deviations(made) };
    receipts.push(made);
    daysAgo += rnd() < 0.35 ? 0 : 1 + (rnd() < 0.3 ? 1 : 0);
  }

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
      research: "Tensioactifs doux envisagés ; stabilité du beurre de karité à vérifier.", materials: ["sles", "glyc", "lime"],
      trials: [{ code: "V00", note: "Base SLES + glycérine", result: "Séparation après 48 h" }, { code: "V01", note: "Ajout d'un solubilisant", result: "Stable à 7 jours" }] },
    { id: "PRJ-006", name: "Nettoyant sol au pin", requester: "Direction commerciale", owner: "S. Fall", status: "decision", stage: 4, createdAt: at(47, 9, 0), brief: "Nettoyant sol parfumé au pin, peu moussant.",
      research: "Base LABS neutralisée, peu de SLES.", materials: ["labs", "nacl"], trials: [{ code: "V00", note: "Base LABS", result: "Mousse trop forte" }, { code: "V01", note: "LABS −3 %", result: "Conforme au cahier des charges" }] },
    { id: "PRJ-004", name: "Shampooing solide", requester: "Direction marketing", owner: "A. Diop", status: "stopped", stage: 2, createdAt: at(96, 9, 0), brief: "Shampooing solide sans emballage plastique.",
      research: "Procédé de coulée à chaud.", materials: ["glyc"], trials: [], decision: { kind: "stop", why: "Équipement de pressage non disponible cette année.", by: "F. Haddad", at: at(60, 15, 0) } },
  ];

  return {
    suppliers, materials, receipts, developments, projects,
    notifications: [
      { id: "n1", to: "mgr", kind: "fail", rid: "R-0411", t: at(0, 9, 40), read: false, args: { test: "Humidité", value: "0.8" } },
      { id: "n2", to: "qc", kind: "check", rid: "R-0415", t: at(0, 10, 20), read: false, args: {} },
      { id: "n3", to: "dep", kind: "distribute", rid: "R-0414", t: at(0, 10, 5), read: false, args: {} },
      { id: "n4", to: "chem", kind: "assigned", rid: "R-0413", t: at(0, 9, 55), read: false, args: {} },
    ],
    nextReceipt: 416,
  };
}
