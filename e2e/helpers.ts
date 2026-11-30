import type { Page } from "@playwright/test";

export type Role = "wh" | "qc" | "dep" | "chem" | "mgr";

/** Opens the app as one of the five demo people. Every test starts from fresh demo data (a new browser profile). */
export async function start(page: Page, path: string, user: Role = "chem", lang: "en" | "fr" | "ar" = "en", theme: "light" | "dark" = "light") {
  await page.addInitScript(([userId, l, th]) => {
    // only on the first load, so a reload keeps what the test changed
    if (!localStorage.getItem("madar-labs-prefs-v1")) localStorage.setItem("madar-labs-prefs-v1", JSON.stringify({ userId, lang: l, theme: th }));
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
