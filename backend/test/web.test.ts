/** The server also hands out the built screens: one address for the whole product. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { createDb } from "../src/db";

const URL = process.env.TEST_DATABASE_URL ?? "postgres://madar@127.0.0.1:54329/madar_test";
const root = mkdtempSync(join(tmpdir(), "madar-web-"));
mkdirSync(join(root, "assets"));
writeFileSync(join(root, "index.html"), "<!doctype html><title>Madar Labs</title>");
writeFileSync(join(root, "assets", "app-abc123.js"), "console.log(1)");
// a file of some size, with the compressed copies the build leaves beside it (backend/scripts/compress.mjs)
const BIG = "console.log('the screens of the lab');\n".repeat(400);
writeFileSync(join(root, "assets", "big-def456.js"), BIG);
writeFileSync(join(root, "assets", "big-def456.js.br"), brotliCompressSync(Buffer.from(BIG)));
writeFileSync(join(root, "assets", "big-def456.js.gz"), gzipSync(Buffer.from(BIG)));

const db = createDb(URL);
let app: Awaited<ReturnType<typeof buildApp>>["app"];
beforeAll(async () => { app = (await buildApp({ db, config: loadConfig({ databaseUrl: URL, logger: false, webRoot: root }) })).app; });
afterAll(async () => { await app.close(); await db.close(); rmSync(root, { recursive: true, force: true }); });

const get = (url: string) => app.inject({ method: "GET", url });

describe("the built screens", () => {
  it("serves the page at the site's own address, and never lets a browser keep an old copy of it", async () => {
    const res = await get("/");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    expect(res.body).toContain("Madar Labs");
    expect(res.headers["cache-control"]).toBe("no-cache");
  });

  it("answers every screen's address with the same page, so a record can be linked and reloaded", async () => {
    for (const url of ["/raw/work/R-0412", "/archive?module=raw", "/accounts"]) {
      const res = await get(url);
      expect([url, res.statusCode]).toEqual([url, 200]);
      expect(res.body).toContain("Madar Labs");
    }
  });

  it("lets fingerprinted files be kept for good, and says so when a file does not exist", async () => {
    const file = await get("/assets/app-abc123.js");
    expect(file.statusCode).toBe(200);
    expect(file.headers["cache-control"]).toMatch(/immutable/);
    expect((await get("/assets/gone-000000.js")).statusCode).toBe(404);
  });

  it("sends the compressed copy the build left beside a file to a browser that accepts it, and the file itself to one that does not", async () => {
    const ask = (accepts?: string) => app.inject({ method: "GET", url: "/assets/big-def456.js", headers: accepts ? { "accept-encoding": accepts } : {} });
    const br = await ask("gzip, deflate, br");
    expect(br.statusCode).toBe(200);
    expect(br.headers["content-encoding"]).toBe("br");
    expect(br.headers["content-type"]).toMatch(/javascript/);
    expect(br.headers["cache-control"]).toMatch(/immutable/);
    // a cache on the way must not hand this copy to a browser that cannot read it
    expect(String(br.headers.vary)).toMatch(/accept-encoding/i);
    expect(br.rawPayload.length).toBeLessThan(BIG.length / 10);
    // compressed once, not twice
    expect(brotliDecompressSync(br.rawPayload).toString()).toBe(BIG);

    const gz = await ask("gzip");
    expect(gz.headers["content-encoding"]).toBe("gzip");
    expect(gunzipSync(gz.rawPayload).toString()).toBe(BIG);

    const plain = await ask();
    expect(plain.headers["content-encoding"]).toBeUndefined();
    expect(plain.body).toBe(BIG);
  });

  it("keeps the page and the data apart: an unknown /api address is never answered with the page", async () => {
    const res = await get("/api/nothing-here");
    expect(res.statusCode).toBe(401);
    expect(res.headers["content-type"]).toMatch(/json/);
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("refuses to be shown inside another site's frame, and runs no script but its own", async () => {
    const h = (await get("/")).headers;
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["content-security-policy"]).toContain("script-src 'self'");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["content-security-policy"]).toContain("connect-src 'self'");
  });
});
