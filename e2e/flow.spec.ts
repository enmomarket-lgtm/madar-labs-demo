import { expect, test } from "@playwright/test";
import { check, choose, start, switchTo } from "./helpers";

const title = (name: string | RegExp) => ({ level: 2, name });

test("a delivery goes through its stages, each done by its role; the manager approves the certificate and it is accepted", async ({ page }) => {
  // 1. the warehouse manager registers the delivery
  await start(page, "/", "wh");
  await page.getByRole("link", { name: /Raw materials/ }).click();
  await page.getByRole("link", { name: "New receipt" }).first().click();
  await page.getByRole("combobox", { name: "Material name or code" }).fill("glyc");
  await page.getByRole("option", { name: /Glycérine végétale/ }).click();
  await choose(page, "Boreal Chemicals");
  await page.getByLabel("Quantity").fill("800");
  await page.getByRole("button", { name: /Register/ }).click();
  await expect(page.getByRole("heading", title("Glycérine végétale 99,5 %"))).toBeVisible();
  await expect(page.getByText("Waiting for the quality check")).toBeVisible();

  // 2. the quality officer checks it
  await switchTo(page, "qc");
  await page.locator("#q-R-0418").click();
  await check(page, "E2E-001");
  await expect(page.getByText("R-0418 checked and sent for distribution")).toBeVisible();

  // 3. the deputy manager gives the sample to a chemist
  await switchTo(page, "dep");
  await page.locator("#q-R-0418").click();
  await choose(page, "A. Diop");
  await page.getByRole("button", { name: "Give to A. Diop" }).click();
  await expect(page.getByText("R-0418 given to A. Diop")).toBeVisible();

  // 4 and 5. the chemist receives the sample and enters the results
  await switchTo(page, "chem");
  await page.locator("#q-R-0418").click();
  await page.getByRole("button", { name: /Sample received/ }).click();
  await page.getByLabel("Lab result for Aspect").selectOption("ok");
  for (const [test, value] of [["Pureté", "99.8"], ["Densité à 20 °C", "1.262"], ["pH (solution 10 %)", "6.4"]]) {
    await page.getByLabel(`Lab result for ${test}`).fill(value);
    await page.getByLabel(`Lab result for ${test}`).press("Enter");
  }

  // 6. everything conforms, but nothing is accepted before the lab manager approves the certificate
  await expect(page.getByRole("heading", title("Accepted"))).toHaveCount(0);
  await switchTo(page, "mgr");
  await page.locator("#q-R-0418").click();
  await page.getByRole("button", { name: "Approve the certificate" }).click();

  // 7. accepted, then the warehouse and Purchasing are told the decision
  await expect(page.getByRole("heading", title("Accepted"))).toBeVisible();
  await expect(page.getByText(/Telling the warehouse and Purchasing the decision in \d+ s/)).toBeVisible();
  await expect(page.getByText(/Warehouse and Purchasing told the decision at/)).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Open the report" }).click();
  await expect(page.getByText("RAPPORT DES MATIÈRES PREMIÈRES")).toBeVisible();
});

test("the lab manager registers a delivery, gives its sample to a colleague, and another chemist of the team takes it", async ({ page }) => {
  // the lab manager registers a delivery, and says where it will be used
  await start(page, "/raw/work", "mgr");
  await page.getByRole("link", { name: "New receipt" }).first().click();
  await page.getByRole("combobox", { name: "Material name or code" }).fill("glyc");
  await page.getByRole("option", { name: /Glycérine végétale/ }).click();
  await choose(page, "Sahel Ingrédients");
  await page.getByLabel("Quantity").fill("0,5");
  await page.getByLabel(/^Application/).fill("Usine du Mali");
  await page.getByRole("button", { name: /Register/ }).click();
  await expect(page.getByText("Waiting for the quality check")).toBeVisible();
  await expect(page.getByText("Usine du Mali")).toBeVisible();

  await switchTo(page, "qc");
  await page.locator("#q-R-0418").click();
  await check(page, "MGR-E2E-01");

  // the manager gives it to a chemist who is not there today
  await switchTo(page, "mgr");
  await page.goto("/raw/work/R-0418");
  await choose(page, "S. Fall");
  await page.getByRole("button", { name: "Give to S. Fall" }).click();
  await expect(page.getByText("R-0418 given to S. Fall")).toBeVisible();

  // the whole team sees it: A. Diop finds it in the team list and takes it
  await switchTo(page, "chem");
  await choose(page, "With the team");
  await page.locator("#q-R-0418").click();
  await expect(page.getByText("Given to S. Fall", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Take it for my colleague/ }).click();
  await expect(page.getByRole("table", { name: "Tests" })).toBeVisible();
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.getByText("Sample given to S. Fall, received by this chemist")).toBeVisible();
});

test("a lab sample waits for the lab manager, is kept in the library, and can be picked in a new-product file", async ({ page }) => {
  // the lab manager finds the entry in the raw-materials menu and records what reached the lab
  await start(page, "/raw/work", "mgr");
  await page.getByRole("link", { name: "Lab samples" }).click();
  await expect(page.getByRole("link", { name: /Beurre de karité brut/ })).toBeVisible();
  await page.getByRole("link", { name: "New lab sample" }).click();
  await page.getByLabel("Material name", { exact: true }).fill("Huile de baobab");
  await page.getByLabel("Quantity").fill("0,5");
  await page.getByLabel(/^Supplier/).fill("Salon de Dakar");
  await choose(page, "New product");
  await page.getByRole("button", { name: /Register the sample/ }).click();
  await expect(page.getByRole("heading", { name: "Huile de baobab" })).toBeVisible();
  // the manager chooses: tests, or the library
  await choose(page, "Keep it in the library");
  await page.getByRole("button", { name: "Keep in the library" }).click();
  await expect(page.getByRole("button", { name: "Send for testing" })).toBeVisible();

  // the chemist picks it as a raw material of a new product
  await switchTo(page, "chem");
  await page.goto("/new/PRJ-007");
  await page.getByRole("combobox", { name: "Add a raw material" }).click();
  await page.getByRole("option", { name: "Huile de baobab" }).click();
  const chip = page.getByRole("link", { name: /Huile de baobab/ });
  await expect(chip).toBeVisible();
  // and the sample says where it is used
  await chip.click();
  await expect(page).toHaveURL(/\/raw\/samples\/ECH-014$/);
  await expect(page.getByRole("link", { name: /Gel douche au karité/ })).toBeVisible();

  // the warehouse has no such entry, and the address is closed to it
  await switchTo(page, "wh");
  await page.goto("/raw/samples");
  await expect(page.getByText("Only the lab sees the lab samples.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Lab samples" })).toHaveCount(0);
});

test("a failing result alerts the manager, who rejects with a reason; the warehouse sees the decision only", async ({ page }) => {
  await start(page, "/raw/work/R-0410", "chem");
  await page.getByLabel("Lab result for Aspect").selectOption("ok");
  for (const [test, value] of [["Pureté", "98.1"], ["Densité à 20 °C", "1.262"], ["pH (solution 10 %)", "6.4"]]) {
    await page.getByLabel(`Lab result for ${test}`).fill(value);
    await page.getByLabel(`Lab result for ${test}`).press("Enter");
  }
  await expect(page.getByText("With the lab manager").first()).toBeVisible();

  await switchTo(page, "mgr");
  await page.locator("#q-R-0410").click();
  await expect(page.getByText("Why it is on your list")).toBeVisible();
  await choose(page, "Reject the shipment");
  await page.getByRole("textbox", { name: "Reason" }).fill("Pureté insuffisante");
  await page.getByRole("button", { name: "Reject the shipment" }).click();
  await expect(page.getByRole("heading", title("Shipment rejected"))).toBeVisible();
  // Purchasing is told the reason too, so the supplier can be told
  await expect(page.getByText("Purchasing · decision and its reason")).toBeVisible();

  // another person in the lab cannot take the manager's decision back
  await switchTo(page, "dep");
  await page.goto("/raw/work/R-0410");
  await expect(page.getByRole("heading", title("Shipment rejected"))).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);

  // the warehouse sees nothing until the decision is passed on, then the decision only: no results, no reason
  await switchTo(page, "wh");
  await page.goto("/raw/work/R-0410");
  await expect(page.getByText("In the lab")).toBeVisible();
  await expect(page.getByRole("heading", title("Shipment rejected"))).toHaveCount(0);
  await expect(page.getByRole("heading", title("Shipment rejected"))).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("table", { name: "Tests" })).toHaveCount(0);
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.getByText("Activity")).toBeVisible();
  await expect(page.getByText("Decision: reject")).toBeVisible();
  await expect(page.getByText("Pureté insuffisante")).toHaveCount(0);
  await expect(page.getByText(/does not conform/)).toHaveCount(0);
});

test("changing the demo person lands on the first thing that waits for them", async ({ page }) => {
  await start(page, "/raw/work/R-0412", "chem");
  await expect(page.getByRole("heading", title("Sodium lauryl éther sulfate 70 %"))).toBeVisible();
  await switchTo(page, "qc");
  await expect(page.getByRole("heading", title("Parfum citron vert"))).toBeVisible();
  await expect(page).toHaveURL(/\/raw\/work\/R-0415$/);
  await switchTo(page, "mgr");
  await expect(page.getByRole("heading", title("Acide citrique monohydraté"))).toBeVisible();
});

test("an expected delivery is registered from Purchasing's list and leaves it by itself", async ({ page }) => {
  await start(page, "/raw/expected", "wh");
  await page.getByRole("button", { name: /Register arrival: .*BC-1199/ }).click();
  await page.getByRole("button", { name: /Register · send to the quality check/ }).click();
  await expect(page).toHaveURL(/\/raw\/work\/R-0418$/);
  await page.getByRole("link", { name: "Expected deliveries" }).click();
  await expect(page.getByText("BC-1201")).toBeVisible();
  await expect(page.getByText("BC-1199")).toHaveCount(0);
});

test("an address opens the same record after a reload", async ({ page }) => {
  await start(page, "/raw/work/R-0412", "chem");
  await expect(page.getByRole("heading", title("Sodium lauryl éther sulfate 70 %"))).toBeVisible();
  await page.getByLabel("Lab result for Fer").fill("2");
  await page.getByLabel("Lab result for Fer").press("Enter");
  await expect(page.getByText("4 of 7 results")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", title("Sodium lauryl éther sulfate 70 %"))).toBeVisible();
  await expect(page.getByLabel("Lab result for Fer")).toHaveValue("2");
});

test("Arabic reads right to left; French and the dark theme can be chosen", async ({ page }) => {
  await start(page, "/", "chem", "ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await page.getByRole("button", { name: "اللغة" }).click();
  await page.getByRole("menuitemradio", { name: "Français" }).click();
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("link", { name: /Matières premières/ })).toBeVisible();
  await page.getByRole("button", { name: "Langue" }).click();
  await page.getByRole("menuitemcheckbox").click();
  await expect(page.locator("html")).toHaveClass(/dark/);
});
