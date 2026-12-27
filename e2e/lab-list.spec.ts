import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { start } from "./helpers";

const SHOTS = process.env.SHOTS;
const shot = async (page: import("@playwright/test").Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

test.describe("the lab's own list of materials", () => {
  test("opens on the real materials and suppliers, with nothing of the invented story", async ({ page }) => {
    await start(page, "/raw/materials?data=lab", "mgr");
    const list = page.getByRole("list", { name: "Materials" });
    await expect(list.getByRole("link")).toHaveCount(62);
    await list.getByRole("link", { name: /Acide sulfonique LABSA 96%/ }).click();
    await expect(page.getByRole("heading", { name: "Acide sulfonique LABSA 96%" })).toBeVisible();
    await expect(page.getByText("Used in")).toBeVisible();
    await expect(page.getByText("Alsama").first()).toBeVisible();
    // the picture of an Excel file, with its invented standards, is not offered here
    await expect(page.getByRole("button", { name: "Import from Excel" })).toHaveCount(0);
    await shot(page, "lab-material");
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    // no delivery waits for anybody, and none of the demo's records exists
    await page.goto("/raw/work");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("R-0412")).toHaveCount(0);
    await shot(page, "lab-work");
    await page.goto("/raw/work/R-0412");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { name: /Sodium lauryl/ })).toHaveCount(0);
  });

  test("what the lab manager enters is still there after the page is loaded again", async ({ page }) => {
    await start(page, "/raw/materials?data=lab", "mgr");
    await page.getByRole("button", { name: "New material" }).click();
    await expect(page.getByRole("list", { name: "Materials" }).getByRole("link")).toHaveCount(63);
    await page.goto("/raw/materials");
    await expect(page.getByRole("list", { name: "Materials" }).getByRole("link")).toHaveCount(63);
    await expect(page.getByRole("list", { name: "Materials" }).getByRole("link", { name: /MP-063/ })).toBeVisible();
  });

  test("the person's menu leads to the invented demo and back, and the choice is kept", async ({ page }) => {
    await start(page, "/raw/materials?data=lab", "mgr");
    await expect(page.getByRole("list", { name: "Materials" }).getByRole("link")).toHaveCount(62);
    await page.getByTitle("Switch demo user").click();
    await expect(page.locator('[data-set="lab"]')).toHaveAttribute("aria-checked", "true");
    await shot(page, "lab-menu");
    await page.locator('[data-set="demo"]').click();
    // the program opens again at its first screen
    await expect(page.getByRole("link", { name: /Raw materials/ }).first()).toBeVisible();
    await page.goto("/raw/materials");
    await expect(page.getByRole("list", { name: "Materials" }).getByRole("link", { name: /Glycérine végétale/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Import from Excel" })).toBeVisible();
    await expect(page.getByText("Demo · simulated data").first()).toBeVisible();
    await page.getByTitle("Switch demo user").click();
    await page.locator('[data-set="lab"]').click();
    await page.goto("/raw/materials");
    await expect(page.getByRole("list", { name: "Materials" }).getByRole("link")).toHaveCount(62);
  });
});
