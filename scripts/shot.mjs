// Dev helper: screenshots of the running app.  node scripts/shot.mjs <out-dir> <name=path[@user]> ...
// Example: node scripts/shot.mjs shots home=/ work=/raw/work@chem   (needs `npm run preview` on port 4173)
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [out, ...targets] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const base = process.env.BASE ?? "http://localhost:4173";
const browser = await chromium.launch({ channel: process.env.CHANNEL ?? "msedge" });
for (const target of targets) {
  // only the first "=" separates the name, so a path may carry a query (/archive?state=open)
  const cut = target.indexOf("="), name = target.slice(0, cut), rest = target.slice(cut + 1);
  const at = rest.lastIndexOf("@"), path = at < 0 ? rest : rest.slice(0, at), user = at < 0 ? "chem" : rest.slice(at + 1);
  const page = await browser.newPage({ viewport: { width: Number(process.env.W ?? 1440), height: Number(process.env.H ?? 900) } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(([userId, lang]) => { localStorage.setItem("madar-labs-prefs-v1", JSON.stringify({ userId, lang, theme: "light" })); }, [user, process.env.LANG2 ?? "ar"]);
  await page.goto(base + path, { waitUntil: "networkidle" });
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${name}.png` });
  if (errors.length) console.log(name, "ERRORS:", [...new Set(errors)].slice(0, 4));
  await page.close();
}
await browser.close();
console.log("done");
