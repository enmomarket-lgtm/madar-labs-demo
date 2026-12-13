import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { start } from "./helpers";
import { SCREENS } from "./screens";

// Every main screen, as the person who uses it, in Arabic (what the client sees), light and dark.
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
