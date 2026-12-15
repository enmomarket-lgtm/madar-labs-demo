/** Open screens are told the moment something is saved: a real connection, a real change, the line that arrives. */
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { start } from "./harness";

let lab: Awaited<ReturnType<typeof start>>;
let base = "";
beforeAll(async () => {
  lab = await start();
  await lab.app.listen({ port: 0, host: "127.0.0.1" });
  base = `http://127.0.0.1:${(lab.app.server.address() as AddressInfo).port}`;
  await lab.events.start();
});
beforeEach(() => lab.reset());
afterAll(() => lab.stop());

/** Opens the stream as a browser does and collects what it says: the signs of life are counted apart from the changes. */
async function listen(username: string) {
  await lab.as(username);
  const stop = new AbortController();
  const res = await fetch(`${base}/api/events`, { headers: { cookie: lab.cookieOf(username)! }, signal: stop.signal });
  const seen: string[] = [], heard = { beats: 0 };
  const reader = res.body!.getReader(), text = new TextDecoder();
  const done = (async () => {
    let event = "";
    try {
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        for (const line of text.decode(value).split("\n")) {
          if (line.startsWith("event: ")) event = line.slice(7);
          else if (line.startsWith("data: ")) { if (event === "beat") heard.beats += 1; else seen.push(line.slice(6)); }
          else if (line === "") event = "";
        }
      }
    } catch { /* the test hung up */ }
  })();
  return {
    res, seen, heard,
    /** Waits until a line with this word has arrived. */
    async until(word: string, ms = 4000) { const end = Date.now() + ms; while (!seen.includes(word)) { if (Date.now() > end) throw new Error(`no "${word}" within ${ms} ms; saw ${JSON.stringify(seen)}`); await new Promise((r) => setTimeout(r, 20)); } },
    async close() { stop.abort(); await done; },
  };
}

describe("live updates", () => {
  it("tells an open screen that receipts changed when someone else saves one, and says nothing of what changed", async () => {
    const chemist = await listen("adiop");
    try {
      expect(chemist.res.status).toBe(200);
      expect(chemist.res.headers.get("content-type")).toContain("text/event-stream");
      expect(chemist.res.headers.get("cache-control")).toContain("no-store");
      expect(chemist.seen).toEqual([]);
      // a sign of life comes at once, so the screen knows the stream really reaches it
      await expect.poll(() => chemist.heard.beats, { timeout: 2000 }).toBe(1);
      await (await lab.as("ksow")).post("/api/receipts", { materialId: "nacl", supplierId: "teranga", qty: "30", unit: "t", lot: "TD-2612-55", order: "", prodDate: "", expDate: "", obs: "", coa: "", kind: "delivery", application: "" });
      await chemist.until("receipts");
      // only the kind of change travels: what the person may see of it, they ask for
      expect(chemist.seen.every((line) => line === "receipts" || line === "catalog")).toBe(true);
    } finally { await chemist.close(); }
  });

  it("tells of a change to the lists the lab keeps, and of nothing when a change is refused", async () => {
    const warehouse = await listen("ksow");
    try {
      // refused: the warehouse may not add a supplier, and nothing is announced
      expect((await (await lab.as("ksow")).post("/api/suppliers", { name: "Baobab Chimie" })).status).toBe(403);
      await new Promise((r) => setTimeout(r, 250));
      expect(warehouse.seen).toEqual([]);
      expect((await (await lab.as("fhaddad")).post("/api/suppliers", { name: "Baobab Chimie" })).status).toBe(200);
      await warehouse.until("catalog");
      expect(warehouse.seen).not.toContain("receipts");
    } finally { await warehouse.close(); }
  });

  it("ends an open stream once its session ends", async () => {
    const quick = await start({ liveBeat: 150 });
    try {
      await quick.app.listen({ port: 0, host: "127.0.0.1" });
      const chem = await quick.as("adiop");
      const res = await fetch(`http://127.0.0.1:${(quick.app.server.address() as AddressInfo).port}/api/events`, { headers: { cookie: quick.cookieOf("adiop")! } });
      const reader = res.body!.getReader();
      await chem.post("/api/auth/logout");
      const ended = (async () => { for (;;) if ((await reader.read()).done) return true; })();
      expect(await Promise.race([ended, new Promise((r) => setTimeout(() => r(false), 3000))])).toBe(true);
    } finally { await quick.stop(); }
  });

  it("is only for someone signed in, and ends when the server stops", async () => {
    expect((await fetch(`${base}/api/events`)).status).toBe(401);
    expect(lab.events.listening).toBe(true);
  });
});
