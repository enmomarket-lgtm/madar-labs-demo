// After the build for the server: leaves a .br and a .gz beside every file that gains from it, so the server sends
// them as they are (backend/src/app.ts, preCompressed) instead of compressing on every request, or not at all.
//   node backend/scripts/compress.mjs backend/public
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const root = process.argv[2];
if (!root) throw new Error("Usage: node backend/scripts/compress.mjs <folder>");

// text only: fonts and pictures are already compressed
const WORTH = new Set([".js", ".css", ".html", ".svg", ".json", ".txt", ".map"]);
const SMALLEST = 1024;

let files = 0, before = 0, after = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) { walk(path); continue; }
    if (!WORTH.has(extname(name))) continue;
    const data = readFileSync(path);
    if (data.length < SMALLEST) continue;
    const br = brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } });
    const gz = gzipSync(data, { level: constants.Z_BEST_COMPRESSION });
    writeFileSync(path + ".br", br);
    writeFileSync(path + ".gz", gz);
    files += 1; before += data.length; after += br.length;
  }
}
walk(root);
const kb = (n) => `${Math.round(n / 1024)} kB`;
console.log(`compressed ${files} files: ${kb(before)} as they are, ${kb(after)} for a browser that accepts brotli`);
