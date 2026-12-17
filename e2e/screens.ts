import type { Role } from "./helpers";

/** Every main screen, with the person who uses it. */
export const SCREENS: [name: string, path: string, user: Role][] = [
  ["home", "/", "chem"],
  ["work: results", "/raw/work/R-0412", "chem"],
  ["work: extra trials", "/raw/work/R-0409", "chem"],
  ["work: sample receipt", "/raw/work/R-0413", "chem"],
  ["work: decision", "/raw/work/R-0411", "mgr"],
  ["work: closed record", "/raw/work/R-0408", "mgr"],
  ["work: quality check", "/raw/work/R-0415", "qc"],
  ["work: distribution", "/raw/work/R-0414", "dep"],
  ["work: registration by the lab manager", "/raw/work/new", "mgr"],
  ["work: register", "/raw/work/new", "wh"],
  ["work: approval of one lot of three", "/raw/work/R-0417-1", "mgr"],
  ["work: second sample", "/raw/work/R-0407", "chem"],
  ["work: a material without a code", "/raw/work/R-0416", "mgr"],
  ["expected deliveries", "/raw/expected", "wh"],
  ["lab samples: the list", "/raw/samples", "mgr"],
  ["lab samples: one sample", "/raw/samples/ECH-012", "chem"],
  ["lab samples: choice of the tests", "/raw/samples/ECH-013", "mgr"],
  ["lab samples: new", "/raw/samples/new", "mgr"],
  ["materials", "/raw/materials/sles", "mgr"],
  ["reports", "/raw/reports", "mgr"],
  ["archive", "/archive", "mgr"],
  ["existing products", "/existing", "chem"],
  ["new products", "/new", "mgr"],
];
