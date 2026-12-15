/*
 * The running system, checked through the browser: sign-in, a real certificate file, screens that follow each other,
 * the Excel file, the printed paper, the Excel import and what Purchasing may see.
 * See playwright.config.ts beside it for how to run it.
 */
import { createHmac } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { writeXlsx } from "../../src/lib/xlsx";

const PASSWORD = process.env.LIVE_PASSWORD ?? "";
const SHOTS = process.env.LIVE_SHOTS; // a folder: when given, a picture is kept of each screen checked

test.beforeAll(() => { if (!PASSWORD) throw new Error("LIVE_PASSWORD is needed: the password of the demo accounts."); });

/** English and the light theme, whatever the browser prefers; printing is recorded instead of opening the dialog. */
async function prepare(page: Page) {
  await page.addInitScript(() => {
    if (!localStorage.getItem("madar-labs-prefs-v1")) localStorage.setItem("madar-labs-prefs-v1", JSON.stringify({ lang: "en", theme: "light" }));
    (window as unknown as { printed: number }).printed = 0;
    window.print = () => { (window as unknown as { printed: number }).printed += 1; };
  });
}

/*
 * Two-step sign-in, as a phone would do it: the key the server showed at the set-up is kept on this machine (outside the
 * repository, per server and person), and each code is computed from it (RFC 6238). A code is taken once by the server,
 * so a second sign-in within the same 30 seconds waits for the next one. If the file is lost while the server still has
 * the app on: `node dist/cli.js reset-two-factor --username <name>` on that server.
 */
const KEYS = join(tmpdir(), "madar-live-keys");
const STEP = 30_000;
const keyFile = (page: Page, username: string) => join(KEYS, `${new URL(page.url()).host.replace(/[^a-z0-9.-]/gi, "_")}-${username}.json`);
function fromBase32(text: string) {
  const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", out: number[] = [];
  let bits = 0, value = 0;
  for (const c of text.replace(/[\s=]/g, "").toUpperCase()) { value = (value << 5) | ABC.indexOf(c); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function codeAt(key: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", fromBase32(key)).update(counter).digest(), o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** A code of a step the server has not seen used yet. */
async function freshCode(file: string) {
  const saved = JSON.parse(await readFile(file, "utf8")) as { key: string; used: number };
  let step = Math.floor(Date.now() / STEP);
  if (step <= saved.used) { await new Promise((r) => setTimeout(r, (saved.used + 1) * STEP - Date.now() + 500)); step = saved.used + 1; }
  await writeFile(file, JSON.stringify({ ...saved, used: step }));
  return codeAt(saved.key, step);
}

async function signIn(page: Page, username: string, path = "/") {
  await prepare(page);
  await page.goto(path);
  await page.locator("#in-username").fill(username);
  await page.locator("#in-password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const code = page.locator("#in-code"), setUp = page.locator("#tf-start-password");
  // in at once, or asked for a code, or asked to set the app up
  await expect.poll(async () => (await code.isVisible()) || (await setUp.isVisible()) || (await page.locator("#in-username").count()) === 0, { timeout: 15_000 }).toBe(true);
  const file = keyFile(page, username);
  if (await setUp.isVisible()) {
    // an administrator without the app yet: set it up, as the person would with their phone
    await setUp.fill(PASSWORD);
    await page.getByRole("button", { name: "Continue" }).click();
    const key = (await page.locator("[data-key]").innerText()).trim();
    await mkdir(KEYS, { recursive: true, mode: 0o700 });
    await writeFile(file, JSON.stringify({ key, used: 0 }), { mode: 0o600 });
    await page.locator("#tf-code").fill(await freshCode(file));
    await page.getByRole("button", { name: "Switch it on" }).click();
    await expect(page.getByRole("list", { name: "Keep these recovery codes" }).getByRole("listitem")).toHaveCount(10);
    await page.getByRole("button", { name: "I have kept them" }).click();
  } else if (await code.isVisible()) {
    await code.fill(await freshCode(file));
    await page.getByRole("button", { name: "Continue" }).click();
  }
  await expect(page.locator("#in-username")).toHaveCount(0);
  await expect(page.locator("#in-code")).toHaveCount(0);
  await expect(page.locator("#tf-code, #tf-start-password")).toHaveCount(0);
}

/** A second person on their own computer. */
async function another(browser: Browser, username: string, path: string) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await signIn(page, username, path);
  return { page, close: () => context.close() };
}

const shot = async (page: Page, name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const choose = (page: Page, text: string | RegExp) => page.locator("label").filter({ hasText: text }).first().click();

/** A one-page PDF, small and valid. */
function pdf(text: string): Buffer {
  const stream = `BT /F1 18 Tf 60 760 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const at: number[] = [];
  objects.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

const lot = `LIVE-${Date.now().toString(36).toUpperCase()}`;
let receipt = "";

test.describe.configure({ mode: "serial" });

test("a wrong password is refused; the right one opens the person's own screens", async ({ page }) => {
  await prepare(page);
  await page.goto("/archive");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.locator("#in-username").fill("ksow");
  await page.locator("#in-password").fill("not-the-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Wrong username or password.")).toBeVisible();
  await shot(page, "01-sign-in-refused");

  await page.locator("#in-password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  // the page that was asked for opens, as the warehouse manager
  await expect(page.getByRole("heading", { name: "Archive of the three systems" })).toBeVisible();
  await expect(page.getByText("Warehouse manager")).toBeVisible();
  // the accounts page belongs to the lab manager
  await page.goto("/accounts");
  await expect(page.getByRole("heading", { name: "Archive of the three systems" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create account" })).toHaveCount(0);
});

test("a delivery is registered with its certificate, and the file comes back as it was sent", async ({ page }) => {
  await signIn(page, "ksow", "/raw/work/new");
  await page.getByRole("combobox", { name: "Material name or code" }).fill("glyc");
  await page.getByRole("option", { name: /Glycérine végétale/ }).click();
  await choose(page, "Boreal Chemicals");
  await page.getByLabel("Quantity").fill("800");

  // a lot the server already holds is announced as soon as the field is left
  await page.getByLabel("Lot or batch number").fill("bx-77120");
  await page.getByLabel("Lot or batch number").press("Tab");
  await expect(page.getByText(/This lot was already registered as R-\d+/)).toBeVisible();
  await page.getByLabel("Lot or batch number").fill(lot);
  await page.getByLabel("Lot or batch number").press("Tab");
  await expect(page.getByText(/This lot was already registered/)).toHaveCount(0);

  // what is not a PDF or a picture is refused before anything is sent
  await page.locator("#n-coa-file").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a certificate") });
  await expect(page.getByText("This file is not a PDF, a JPEG or a PNG.")).toBeVisible();

  const file = pdf(`Certificate of analysis - lot ${lot}`);
  await page.locator("#n-coa-file").setInputFiles({ name: `COA ${lot}.pdf`, mimeType: "application/pdf", buffer: file });
  await expect(page.getByText(`COA ${lot}.pdf`)).toBeVisible();
  await shot(page, "02-new-delivery");
  await page.getByRole("button", { name: /Register/ }).click();

  await expect(page.getByText("Waiting for the quality check")).toBeVisible();
  receipt = /R-\d+$/.exec(page.url())?.[0] ?? "";
  expect(receipt).not.toBe("");
  const link = page.getByRole("link", { name: `COA ${lot}.pdf` });
  await expect(link).toBeVisible();
  await shot(page, "03-delivery-registered");

  const answer = await page.request.get((await link.getAttribute("href"))!);
  expect(answer.status()).toBe(200);
  expect(answer.headers()["content-type"]).toBe("application/pdf");
  expect((await answer.body()).equals(file)).toBe(true);
});

test("what one person does appears on another's screen without reloading", async ({ page, browser }) => {
  await signIn(page, "ksow", `/raw/work/${receipt}`);
  await expect(page.getByText("Waiting for the quality check")).toBeVisible();

  const quality = await another(browser, "mndiaye", `/raw/work/${receipt}`);
  await choose(quality.page, "In order");
  await quality.page.getByRole("button", { name: /Checked · send to the lab/ }).click();
  await expect(quality.page.getByText(`${receipt} checked and sent for distribution`)).toBeVisible();
  await quality.close();

  // the warehouse manager touched nothing
  await expect(page.getByText("Waiting for distribution")).toBeVisible({ timeout: 10_000 });
  await shot(page, "04-followed-without-reloading");
});

test("the archive finds the delivery, and its Excel export is a real file holding the same rows", async ({ page }) => {
  await signIn(page, "fhaddad", "/archive");
  await page.getByPlaceholder("Name, number, lot or formula").fill(lot.toLowerCase());
  await expect(page.getByText("1 record · Showing 1 of 1")).toBeVisible();
  await expect(page.getByRole("cell", { name: receipt })).toBeVisible();
  await shot(page, "05-archive-search");

  const waiting = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export to Excel" }).click();
  const download = await waiting;
  expect(download.suggestedFilename()).toMatch(/^archive-\d{4}-\d{2}-\d{2}\.xlsx$/);
  await expect(page.getByText(/1 row saved in archive-/)).toBeVisible();

  const parts = unzipSync(new Uint8Array(await readFile(await download.path())));
  const sheet = strFromU8(parts["xl/worksheets/sheet1.xml"]!);
  expect(sheet.match(/<row /g)).toHaveLength(2); // the headings and the one record
  expect(sheet).toContain(receipt);
  expect(sheet).toContain(lot);
  expect(sheet).not.toContain("<f>"); // nothing in the file is a formula
});

test("printing puts the paper on the page and nothing else", async ({ page }) => {
  await signIn(page, "fhaddad", "/raw/reports");
  await expect(page.getByRole("heading", { name: "Materials summary" })).toBeVisible();
  await page.getByRole("button", { name: "Export to PDF" }).click();

  const paper = page.locator("#print-root");
  // on the screen the paper is there but not shown
  await expect(paper.locator("h1")).toContainText("Materials summary");
  await expect(paper).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

  // as the printer sees it
  await page.emulateMedia({ media: "print" });
  await expect(paper).toBeVisible();
  await expect(page.locator("#root")).toBeHidden();
  // made once: making a PDF ends with "afterprint", as closing the dialog does, and the paper goes away
  const printed = await page.pdf({ format: "A4", ...(SHOTS ? { path: `${SHOTS}/06-printed-report.pdf` } : {}) });
  expect(printed.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  expect(printed.length).toBeGreaterThan(5_000);
  await page.emulateMedia({});

  // the dialog closes: the paper goes away and the screen is back
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(paper).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Materials summary" })).toBeVisible();

  // a non-conformity report prints the lab's own form
  await page.getByRole("button", { name: /^Open the report for R-\d+$/ }).first().click();
  await expect(page.getByText("RAPPORT DE NON-CONFORMITÉ")).toBeVisible();
  await page.getByRole("button", { name: "Print or save as PDF" }).click();
  await expect(page.locator("#print-root")).toContainText("RAPPORT DE NON-CONFORMITÉ");
  await shot(page, "07-non-conformity-report");
});

test("an Excel file of standards is read and checked row by row before anything is saved", async ({ page }) => {
  await signIn(page, "fhaddad", "/raw/materials");
  await page.getByRole("button", { name: "Import from Excel" }).click();

  const sheet = await writeXlsx([
    ["Material", "Test", "Standard"],
    ["Glycérine végétale 99,5 %", `Essai ${lot}`, "max 5 ppm"],
    ["MP-0058", "Sans norme", ""],
    ["Matière inconnue", "Fer", "max 5 ppm"],
  ], { sheet: "Standards" });
  await page.locator("#imp-file").setInputFiles({ name: "standards.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await sheet.arrayBuffer()) });

  await expect(page.getByText("Ready: 1 · Left out: 2")).toBeVisible();
  await expect(page.getByText("Standard not understood")).toBeVisible();
  await expect(page.getByText("Unknown material")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import 1 valid row" })).toBeEnabled();
  await shot(page, "08-excel-import");

  // a file that is not a workbook is refused
  await page.locator("#imp-file").setInputFiles({ name: "standards.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from("not a workbook") });
  await expect(page.getByText("This file could not be read. It must be an Excel file (.xlsx).")).toBeVisible();
  // nothing was saved: the check stays a check
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("Purchasing follows the delivery and sees no test result", async ({ page }) => {
  await signIn(page, "rgueye", `/raw/work/${receipt}`);
  await expect(page.getByText("Purchasing", { exact: true })).toBeVisible();
  await expect(page.getByText(lot, { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "New receipt" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Materials" })).toHaveCount(0);

  // a record waiting for the manager's decision is "in analysis" for the outside: neither results nor the failed test
  await page.goto("/archive");
  await expect(page.getByRole("heading", { name: "Archive of the three systems" })).toBeVisible();
  await expect(page.getByText("Needs decision")).toHaveCount(0);
  await shot(page, "09-purchasing-archive");
});
