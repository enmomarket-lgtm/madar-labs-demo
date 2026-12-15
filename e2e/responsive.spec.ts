import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { start } from "./helpers";
import { SCREENS } from "./screens";

// Smaller screens than the desk the demo was first drawn for. The lists, an open file of each system, and every main screen.
const SIZES = { "small phone": { width: 360, height: 740 }, phone: { width: 390, height: 844 }, "tablet upright": { width: 768, height: 1024 }, "tablet on its side": { width: 1024, height: 768 }, "small laptop": { width: 1280, height: 720 } };
const MORE: typeof SCREENS = [["work: the list", "/raw/work", "chem"], ["materials: the list", "/raw/materials", "mgr"], ["existing products: a file", "/existing/DEV-014", "chem"], ["new products: a file", "/new/PRJ-007", "mgr"]];

/**
 * Things that stick out sideways: of the screen, or of the box that cuts them off (a pane, a card).
 * What scrolls inside its own box on purpose (a wide table, the printed report) and text shortened with "…" do not count.
 */
const stickingOut = (page: Page) => page.evaluate(() => {
  const screen = document.documentElement.clientWidth, out: string[] = [];
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) continue;
    let left = 0, right = screen, skip = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === "visible") continue;
      if (s.overflowX === "auto" || s.overflowX === "scroll" || s.textOverflow === "ellipsis") { skip = true; break; }
      const b = p.getBoundingClientRect(); left = Math.max(left, b.left); right = Math.min(right, b.right);
    }
    if (skip || (r.right <= right + 1 && r.left >= left - 1)) continue;
    out.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? "").trim().slice(0, 40)}" ${Math.round(r.left)}..${Math.round(r.right)} in ${Math.round(left)}..${Math.round(right)}`);
  }
  if (document.documentElement.scrollWidth > screen + 1) out.push(`the page scrolls sideways: ${document.documentElement.scrollWidth} of ${screen}`);
  return out.slice(0, 5);
});

for (const [size, viewport] of Object.entries(SIZES)) {
  test.describe(size, () => {
    test.use({ viewport });
    for (const [name, path, user] of [...SCREENS, ...MORE]) {
      test(`nothing sticks out sideways: ${name}`, async ({ page }, info) => {
        await start(page, path, user, "ar");
        await page.waitForLoadState("networkidle");
        await expect(page.locator("#content")).toBeVisible();
        await page.waitForTimeout(500);
        await page.screenshot({ path: info.outputPath(`${size} ${name}.png`.replace(/[: ]+/g, "-")) });
        expect(await stickingOut(page)).toEqual([]);
      });
    }
  });
}

// French has the longest words of the three languages: its buttons and labels must fit the two phone sizes too.
for (const size of ["small phone", "phone"] as const) {
  test.describe(`${size}, in French`, () => {
    test.use({ viewport: SIZES[size] });
    for (const [name, path, user] of [...SCREENS, ...MORE]) {
      test(`nothing sticks out sideways: ${name}`, async ({ page }) => {
        await start(page, path, user, "fr");
        await page.waitForLoadState("networkidle");
        await expect(page.locator("#content")).toBeVisible();
        await page.waitForTimeout(500);
        expect(await stickingOut(page)).toEqual([]);
      });
    }
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: SIZES.phone, hasTouch: true });

  test("the bar at the bottom: one button as wide as the screen, and never empty", async ({ page }) => {
    const bar = page.locator("[data-bar]");
    // the manager decides: the hint is above the button, the button takes the row
    await start(page, "/raw/work/R-0411", "mgr");
    const box = await bar.getByRole("button", { name: "Confirm decision" }).boundingBox();
    expect(box && box.width > SIZES.phone.width * 0.85).toBe(true);
    // a receipt in extra trials, seen by the manager, who cannot finish them: the bar says where it stands,
    // and offers only to hand the sample to another chemist, inside the screen
    await page.goto("/raw/work/R-0409");
    await expect(bar.getByText("Extra trials")).toBeVisible();
    await expect(bar.getByRole("button")).toHaveCount(1);
    const hand = await bar.getByRole("button", { name: /Hand over/ }).boundingBox();
    expect(hand && hand.x >= 0 && hand.x + hand.width <= SIZES.phone.width).toBe(true);
    // a closed record, in French: two buttons, both whole
    await page.goto("/raw/work/R-0408");
    await page.getByTitle("Switch demo user").click();
    await page.getByRole("menuitemradio", { name: "Français" }).click();
    for (const button of await bar.getByRole("button").or(bar.getByRole("link")).all()) {
      const b = await button.boundingBox();
      expect(b && b.x >= 0 && b.x + b.width <= SIZES.phone.width).toBe(true);
    }
    expect(await stickingOut(page)).toEqual([]);
  });

  for (const [name, path, user] of [...SCREENS, ...MORE]) {
    test(`no accessibility violations: ${name}`, async ({ page }) => {
      await start(page, path, user, "ar");
      await page.waitForLoadState("networkidle");
      await expect(page.locator("#content")).toBeVisible();
      await page.waitForTimeout(500);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
    });
  }

  test("the list comes first, a record fills the screen, and the way back is in the top bar", async ({ page }) => {
    await start(page, "/", "chem");
    await page.getByRole("link", { name: /Raw materials/ }).click();
    // nothing opens by itself: the chemist sees what waits
    await expect(page).toHaveURL(/\/raw\/work$/);
    await expect(page.getByRole("list", { name: "Receipts in this list" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

    await page.locator("#q-R-0412").click();
    await expect(page.locator("#detail-title")).toBeVisible();
    await expect(page.getByRole("list", { name: "Receipts in this list" })).toBeHidden();
    // inside a record the tabs give their room to the record
    await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();

    // a result is typed in the card of its test, and judged at once
    const field = page.locator("[data-lab]").first();
    await field.scrollIntoViewIfNeeded();
    await expect(field).toBeVisible();

    await page.getByRole("link", { name: "Back to the list" }).click();
    await expect(page).toHaveURL(/\/raw\/work$/);
    await expect(page.getByRole("list", { name: "Receipts in this list" })).toBeVisible();

    // the other pages are one tap away
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Archive" }).click();
    await expect(page.getByRole("heading", { level: 2, name: /Archive/ })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await page.getByRole("list", { name: /Archive/ }).getByRole("link").first().click();
    await expect(page).toHaveURL(/\/(raw\/work|existing|new)\//);
  });

  test("home leads with what waits; the record has a checklist, three tabs and one wide button at the bottom", async ({ page }) => {
    await start(page, "/", "chem");
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await page.getByRole("link", { name: /Next for you/ }).click();
    await expect(page).toHaveURL(/\/raw\/work\/R-0410$/);
    await expect(page.getByRole("group", { name: "Receipt progress" })).toContainText("Stage 5 of 6");
    // the top bar: the way back, the alerts and the person; language is in the person's menu
    await expect(page.getByRole("banner").getByRole("button")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Language" })).toHaveCount(0);

    // the checklist marks the next result to enter, and the mark moves on
    const purity = page.getByLabel("Lab result for Pureté");
    await expect(page.locator("tr[data-next]")).toContainText("Aspect");
    await page.getByLabel("Lab result for Aspect").selectOption("ok");
    await expect(page.locator("tr[data-next]")).toContainText("Pureté");
    await purity.fill("99.8");
    await purity.press("Enter");
    await expect(page.locator("tr[data-next]")).toContainText("Densité");

    // one main button, at the bottom, more than half the screen wide
    const box = await page.getByRole("button", { name: /Next empty result/ }).boundingBox();
    expect(box && box.width > SIZES.phone.width / 2 && box.y + box.height > SIZES.phone.height - 60).toBe(true);

    // details and log are tabs of the record; the step keeps what was entered
    await page.locator("label").filter({ hasText: "Details" }).click();
    await expect(page.getByText("Registered by")).toBeVisible();
    await expect(purity).toBeHidden();
    await page.locator("label").filter({ hasText: "Log" }).click();
    await expect(page.getByText("Receipt registered")).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
    await page.locator("label").filter({ hasText: "Tests" }).click();
    await expect(purity).toHaveValue("99.8");
  });

  test("the warehouse registers a delivery from the round button, and after a stage is done the list comes back", async ({ page }) => {
    await start(page, "/raw/work", "wh");
    await page.getByRole("link", { name: "New receipt" }).click();
    await page.getByRole("combobox", { name: "Material name or code" }).fill("glyc");
    await page.getByRole("option", { name: /Glycérine végétale/ }).click();
    await page.locator("label").filter({ hasText: "Boreal Chemicals" }).first().click();
    await page.getByLabel("Quantity").fill("800");
    await page.getByLabel("Lot or batch number").fill("PHONE-001");
    await page.getByRole("button", { name: /Register/ }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Glycérine végétale 99,5 %" })).toBeVisible();

    // the quality officer: changing the person leads to the list, the check leads back to it
    await page.getByTitle("Switch demo user").click();
    await page.locator('[data-user="qc"]').click();
    await expect(page).toHaveURL(/\/raw\/work$/);
    await page.locator("#q-R-0416").click();
    await page.locator("label").filter({ hasText: "In order" }).first().click();
    await page.getByRole("button", { name: /Checked · send to the lab/ }).click();
    await expect(page.getByText("R-0416 checked and sent for distribution")).toBeVisible();
    await expect(page).toHaveURL(/\/raw\/work$/);
  });
});

test.describe("between phone and desk", () => {
  const list = (page: Page) => page.getByRole("list", { name: "Receipts in this list" });
  const back = (page: Page) => page.getByRole("link", { name: "Back to the list" });

  test("an upright tablet: one pane at a time, the way back in the top bar, focus follows", async ({ page }) => {
    await page.setViewportSize(SIZES["tablet upright"]);
    await start(page, "/raw/work", "chem");
    await expect(list(page)).toBeVisible();
    await page.locator("#q-R-0412").click();
    await expect(page.locator("#detail-title")).toBeVisible();
    await expect(list(page)).toBeHidden();
    await expect(page.locator("#content")).toBeFocused();
    await back(page).click();
    await expect(list(page)).toBeVisible();
    await expect(page.locator("#content")).toBeFocused();
  });

  test("a tablet on its side: the list beside the record, the tests as cards", async ({ page }) => {
    await page.setViewportSize(SIZES["tablet on its side"]);
    await start(page, "/raw/work/R-0412", "chem");
    await expect(list(page)).toBeVisible();
    await expect(page.locator("#detail-title")).toBeVisible();
    await expect(back(page)).toHaveCount(0);
    await expect(page.getByRole("columnheader").first()).toBeHidden();
  });

  test("a small laptop keeps the desk: names in the rail, the first record opens by itself, the tests in a table", async ({ page }) => {
    await page.setViewportSize(SIZES["small laptop"]);
    await start(page, "/raw/work", "chem");
    await expect(page).toHaveURL(/\/raw\/work\/R-/);
    await expect(page.getByRole("navigation", { name: "Main" }).getByText("My work")).toBeVisible();
    await expect(page.getByTitle("Switch demo user")).toContainText("A. Diop");
    await page.goto("/raw/work/R-0412");
    await expect(page.getByRole("columnheader").first()).toBeVisible();
  });

  test("a phone link to a record that is not there, or to a file, lands somewhere useful", async ({ page }) => {
    await page.setViewportSize(SIZES.phone);
    await start(page, "/raw/work/R-9999", "chem");
    await expect(page).toHaveURL(/\/raw\/work$/);
    await page.goto("/existing/DEV-014");
    await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
    await back(page).click();
    await expect(page).toHaveURL(/\/existing$/);
  });
});
