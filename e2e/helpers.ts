import type { Page } from "@playwright/test";

export type Role = "wh" | "qc" | "dep" | "chem" | "mgr";

/** Opens the app as one of the five demo people. Every test starts from fresh demo data (a new browser profile). */
export async function start(page: Page, path: string, user: Role = "chem", lang: "en" | "fr" | "ar" = "en", theme: "light" | "dark" = "light") {
  await page.addInitScript(([userId, l, th]) => {
    // only on the first load, so a reload keeps what the test changed
    if (!localStorage.getItem("madar-labs-prefs-v1")) {
      localStorage.setItem("madar-labs-prefs-v1", JSON.stringify({ lang: l, theme: th }));
      // each set of data keeps its own person
      localStorage.setItem("madar-labs-user-v1", userId);
      localStorage.setItem("madar-labs-user-lab-v1", userId);
      // the tests are written against the invented story, unless the address asks for the lab's own list
      localStorage.setItem("madar-labs-data", "demo");
    }
  }, [user, lang, theme]);
  await page.goto(path);
}

/** Changes the demo person from the menu, as someone showing the demo would. */
export async function switchTo(page: Page, role: Role) {
  await page.getByTitle("Switch demo user").click();
  await page.locator(`[data-user="${role}"]`).click();
}

/** Radio cards and segmented choices are picked by their visible text. */
export const choose = (page: Page, text: string | RegExp) => page.locator("label").filter({ hasText: text }).first().click();

/** The quality officer's check with nothing to remark: three times yes, and the lot number. */
export async function check(page: Page, lot: string) {
  for (const question of [/^Is the quantity right\?/, "Is the packaging sound?", "Are the production dates clear?", "Are the expiry dates clear?"])
    await page.getByRole("radiogroup", { name: question }).locator("label").filter({ hasText: "Yes" }).click();
  await page.getByLabel("Lot or batch number").fill(lot);
  await page.getByRole("button", { name: /Checked · send to the lab/ }).click();
}
