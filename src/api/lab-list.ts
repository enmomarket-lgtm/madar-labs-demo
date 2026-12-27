/**
 * The lab's own list of raw materials, their suppliers and what each is used for, as starting data.
 * Source: "Matières premières & Fournisseurs", Recherche & Développement, 22 December 2026 (`lab-list.json`, read from the lab's Excel sheet).
 * Only what the list says. It gives no code, no unit, no test and no standard:
 * - the code is a running number in the order of the list, not the lab's own code;
 * - the unit is the one any new material starts with, to be corrected;
 * - a material has no test, so it cannot be received by its code until the lab manager enters its tests.
 * Nothing else is here: no delivery, no sample, no file.
 */
import type { Database, Material, MaterialKind, Source, Supplier } from "@/domain/types";
import list from "./lab-list.json";

export const LAB_LIST_SOURCE = list.source;

const key = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const slug = (s: string) => key(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function createLabList(): Database {
  const dated = Date.parse(list.source.dated);
  const origins = new Map<string, Set<string>>(), suppliers = new Map<string, Supplier>();
  const materials: Material[] = list.materials.map((m, i) => {
    const sources: Record<string, Source> = {};
    for (const s of m.suppliers) {
      const id = "s-" + slug(s.name);
      if (!suppliers.has(id)) { suppliers.set(id, { id, name: s.name, origin: "" }); origins.set(id, new Set()); }
      if (s.origin) origins.get(id)!.add(s.origin);
      // the country is said per material: the same supplier sells from several
      sources[id] = { trade: "", maker: "", origin: s.origin };
    }
    return {
      id: "lab-" + String(i + 1).padStart(3, "0"), code: "MP-" + String(i + 1).padStart(3, "0"), name: m.name, house: "", unit: "kg", kind: m.kind as MaterialKind,
      suppliers: Object.keys(sources), sources, tests: [], prod: false, stab: false, updated: dated, uses: m.uses,
    };
  });
  // a supplier's own country only where the list gives one and the same for all its materials
  for (const [id, set] of origins) if (set.size === 1) suppliers.get(id)!.origin = [...set][0];
  return { suppliers: [...suppliers.values()], materials, receipts: [], expected: [], developments: [], projects: [], notifications: [], nextReceipt: 1, nextSample: 1, nextExpected: 1 };
}
