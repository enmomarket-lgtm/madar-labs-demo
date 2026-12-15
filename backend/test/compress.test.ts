/** Answers travel compressed, except where that would hurt: a file that is already compressed, and the live stream. */
import type { AddressInfo } from "node:net";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { start } from "./harness";

let lab: Awaited<ReturnType<typeof start>>;
beforeAll(async () => { lab = await start(); await lab.reset(); });
afterAll(() => lab.stop());

const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from("1 0 obj << /Type /Catalog >> endobj\n".repeat(200)), Buffer.from("%%EOF\n")]);

/** One request as a browser sends it: signed in, and saying what it can read. */
async function ask(username: string, url: string, accepts?: string) {
  await lab.as(username);
  return lab.app.inject({ method: "GET", url, headers: { cookie: lab.cookieOf(username)!, ...(accepts ? { "accept-encoding": accepts } : {}) } });
}

describe("compressed answers", () => {
  it("sends the list of receipts several times smaller to a browser that accepts it, and the same list either way", async () => {
    const plain = await ask("fhaddad", "/api/receipts");
    expect(plain.statusCode).toBe(200);
    expect(plain.headers["content-encoding"]).toBeUndefined();

    const br = await ask("fhaddad", "/api/receipts", "gzip, deflate, br");
    expect(br.headers["content-encoding"]).toBe("br");
    expect(br.headers["content-type"]).toMatch(/json/);
    expect(br.headers["cache-control"]).toBe("no-store");
    expect(String(br.headers.vary)).toMatch(/accept-encoding/i);
    expect(br.rawPayload.length).toBeLessThan(plain.rawPayload.length / 4);
    expect(JSON.parse(brotliDecompressSync(br.rawPayload).toString())).toEqual(plain.json());

    const gz = await ask("fhaddad", "/api/receipts", "gzip");
    expect(gz.headers["content-encoding"]).toBe("gzip");
    expect(JSON.parse(gunzipSync(gz.rawPayload).toString())).toEqual(plain.json());
  });

  it("leaves a short answer as it is: compressing it would gain nothing", async () => {
    const res = await ask("fhaddad", "/api/auth/me", "gzip, deflate, br");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-encoding"]).toBeUndefined();
    expect(res.json()).toMatchObject({ user: { username: "fhaddad" } });
  });

  it("answers a refusal in the open too: what went wrong can always be read", async () => {
    const res = await lab.app.inject({ method: "GET", url: "/api/receipts", headers: { "accept-encoding": "gzip, deflate, br" } });
    expect(res.statusCode).toBe(401);
    expect(res.headers["content-encoding"]).toBeUndefined();
    expect(res.json()).toMatchObject({ error: { code: "unauthorized" } });
  });

  it("gives a certificate back byte for byte, never compressed on the way", async () => {
    const wh = await lab.as("ksow");
    const sent = await wh.upload(PDF, "application/pdf", "certificat.pdf");
    expect(sent.status).toBe(200);
    const file = await ask("ksow", `/api/files/${sent.body.id}`, "gzip, deflate, br");
    expect(file.statusCode).toBe(200);
    expect(file.headers["content-encoding"]).toBeUndefined();
    expect(file.headers["content-length"]).toBe(String(PDF.length));
    expect(file.rawPayload.equals(PDF)).toBe(true);
  });

  it("never compresses the live stream: each line must leave at once", async () => {
    await lab.app.listen({ port: 0, host: "127.0.0.1" });
    const base = `http://127.0.0.1:${(lab.app.server.address() as AddressInfo).port}`;
    await lab.as("adiop");
    const stop = new AbortController();
    const res = await fetch(`${base}/api/events`, { headers: { cookie: lab.cookieOf("adiop")!, "accept-encoding": "gzip, deflate, br" }, signal: stop.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-encoding")).toBeNull();
    // the first sign of life is there at once, readable as it is
    const reader = res.body!.getReader();
    let text = "";
    while (!text.includes("event: beat")) {
      const { value, done } = await reader.read();
      if (done) break;
      text += new TextDecoder().decode(value);
    }
    expect(text).toContain("event: beat");
    stop.abort();
    await reader.closed.catch(() => undefined);
  });
});
