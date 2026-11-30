// One-off helper: copies the wording of the HTML design prototype into i18next files.
//   node scripts/extract-locales.mjs <folder with the prototype's .js files>
// Each prototype string is [English, French, Arabic]. Plurals are written "one|other" (Arabic: "one|two|few|many").
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const from = process.argv[2];
if (!from) { console.error("Give the folder of the prototype's .js files."); process.exit(2); }
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "i18n", "locales");

/** Find every `M.add({ ... })` object literal, respecting strings. */
function blocks(code) {
  const found = [];
  let i = 0;
  while ((i = code.indexOf("M.add({", i)) >= 0) {
    const start = i + "M.add(".length;
    let depth = 0, quote = "", j = start;
    for (; j < code.length; j++) {
      const c = code[j];
      if (quote) { if (c === "\\") j++; else if (c === quote) quote = ""; continue; }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) break;
    }
    found.push(code.slice(start, j + 1));
    i = j;
  }
  return found;
}

const all = {};
for (const file of readdirSync(from).filter((f) => f.endsWith(".js"))) {
  for (const block of blocks(readFileSync(join(from, file), "utf8"))) Object.assign(all, vm.runInNewContext("(" + block + ")"));
}

const vars = (s, plural) => s.replace(/\{(\w+)\}/g, (_, name) => `{{${plural && name === "n" ? "count" : name}}}`);
const locales = { en: {}, fr: {}, ar: {} };
for (const [key, triple] of Object.entries(all)) {
  if (!Array.isArray(triple) || triple.length !== 3) continue;
  const plural = triple[0].includes("|");
  ["en", "fr", "ar"].forEach((lang, i) => {
    const text = triple[i];
    if (!plural) { locales[lang][key] = vars(text, false); return; }
    const p = text.split("|").map((x) => vars(x, true));
    if (lang === "ar") {
      // CLDR Arabic categories: zero, one, two, few (3-10), many (11-99), other
      const [one, two = one, few = two, many = few] = p;
      Object.assign(locales.ar, { [`${key}_zero`]: many, [`${key}_one`]: one, [`${key}_two`]: two, [`${key}_few`]: few, [`${key}_many`]: many, [`${key}_other`]: many });
    } else Object.assign(locales[lang], { [`${key}_one`]: p[0], [`${key}_other`]: p[1] ?? p[0] });
  });
}

mkdirSync(out, { recursive: true });
for (const [lang, table] of Object.entries(locales)) {
  const sorted = Object.fromEntries(Object.entries(table).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(join(out, `${lang}.json`), JSON.stringify(sorted, null, 2) + "\n");
  console.log(lang, Object.keys(sorted).length, "strings");
}
