import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { start, type Role } from "./helpers";

// Every main screen, as the person who uses it, in Arabic (what the client sees), light and dark.
const SCREENS: [name: string, path: string, user: Role][] = [
  ["home", "/", "chem"],
  ["work: results", "/raw/work/R-0412", "chem"],
  ["work: extra trials", "/raw/work/R-0409", "chem"],
  ["work: sample receipt", "/raw/work/R-0413", "chem"],
  ["work: decision", "/raw/work/R-0411", "mgr"],
  ["work: closed record", "/raw/work/R-0408", "mgr"],
  ["work: quality check", "/raw/work/R-0415", "qc"],
  ["work: distribution", "/raw/work/R-0414", "dep"],
  ["work: register", "/raw/work/new", "wh"],
  ["materials", "/raw/materials/sles", "mgr"],
  ["reports", "/raw/reports", "mgr"],
  ["archive", "/archive", "mgr"],
  ["existing products", "/existing", "chem"],
  ["new products", "/new", "mgr"],
];

for (const theme of ["light", "dark"] as const) {
  for (const [name, path, user] of SCREENS) {
    test(`no accessibility violations: ${name} (${theme})`, async ({ page }) => {
      await start(page, path, user, "ar", theme);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("#content")).toBeVisible();
      // entrance animations fade content in; contrast is measured once they are over
      await page.waitForTimeout(500);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
    });
  }
}
