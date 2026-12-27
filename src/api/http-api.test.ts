import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Development, ExtraTrials, Material, Person, Project } from "@/domain/types";
import { createHttpApi } from "./http-api";
import { ApiError, type LabApi, type QcInput, type RegisterInput, type SampleInput } from "./lab-api";

const me = { id: "mgr", name: "F. Haddad", initials: "FH", role: "manager" } as Person;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** A server that answers every request with the same thing and remembers what it was asked. */
function server(answer: () => Response | Promise<Response> = () => json({})) {
  const fetch = vi.fn((_url: string | URL | Request, _init?: RequestInit) => Promise.resolve(answer()));
  const api = createHttpApi({ base: "/api", fetch: fetch as unknown as typeof globalThis.fetch });
  const last = () => {
    const [url, init] = fetch.mock.calls.at(-1)!;
    return { method: init?.method, path: String(url), body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) as unknown, init };
  };
  return { api, fetch, last };
}

const reg = { materialId: "m1", supplierId: "s1", qty: "5" } as RegisterInput;
const qc = { quantity: true, packaging: true, prodDates: true, expDates: true, notes: "", samples: 1, lots: [] } as QcInput;
const sample = { name: "Essai", purpose: "new" } as SampleInput;
const extras = { prod: null, stab: null, done: false } as unknown as ExtraTrials;

/** Every function of the interface, with the request it must make. Who acts is never in it. */
const ROUTES: [name: keyof LabApi, call: (api: LabApi) => Promise<unknown>, method: string, path: string, body?: unknown][] = [
  ["me", (a) => a.me(), "GET", "/api/auth/me"],
  ["signIn", (a) => a.signIn({ username: "fh", password: "x" }), "POST", "/api/auth/login", { username: "fh", password: "x" }],
  ["signOut", (a) => a.signOut(), "POST", "/api/auth/logout", {}],
  ["listLookups", (a) => a.listLookups(), "GET", "/api/lookups"],
  ["listSuppliers", (a) => a.listSuppliers(), "GET", "/api/suppliers"],
  ["listMaterials", (a) => a.listMaterials(), "GET", "/api/materials"],
  ["createMaterial", (a) => a.createMaterial(me, { name: "Sel" }), "POST", "/api/materials", { name: "Sel" }],
  ["saveMaterial", (a) => a.saveMaterial(me, { id: "m 1", name: "Sel" } as Material), "PUT", "/api/materials/m%201", { id: "m 1", name: "Sel" }],
  ["addSupplier", (a) => a.addSupplier(me, "Atlas"), "POST", "/api/suppliers", { name: "Atlas" }],
  ["listReceipts", (a) => a.listReceipts(me), "GET", "/api/receipts"],
  ["registerReceipt", (a) => a.registerReceipt(me, reg), "POST", "/api/receipts", reg],
  ["correctReceipt", (a) => a.correctReceipt(me, "R-0415", reg), "PUT", "/api/receipts/R-0415", reg],
  ["approveSupplier", (a) => a.approveSupplier(me, "R-0415"), "POST", "/api/receipts/R-0415/supplier/approve", {}],
  ["registerSample", (a) => a.registerSample(me, sample), "POST", "/api/samples", sample],
  ["triageSample", (a) => a.triageSample(me, "ECH-013", { way: "library" }), "POST", "/api/receipts/ECH-013/triage", { way: "library" }],
  ["saveSample", (a) => a.saveSample(me, "ECH-013", { note: "à revoir" }), "PATCH", "/api/receipts/ECH-013/sample", { note: "à revoir" }],
  ["codeMaterial", (a) => a.codeMaterial(me, "R-0415", "m1"), "POST", "/api/receipts/R-0415/material", { materialId: "m1" }],
  ["checkQuality", (a) => a.checkQuality(me, "R-0415", qc), "POST", "/api/receipts/R-0415/check", qc],
  ["assignSample", (a) => a.assignSample(me, "R-0415", ["A. Diop"], true), "POST", "/api/receipts/R-0415/assign", { chemists: ["A. Diop"], allLots: true }],
  ["takeSample", (a) => a.takeSample(me, "R-0415", "E-1"), "POST", "/api/receipts/R-0415/take", { code: "E-1" }],
  ["setResult", (a) => a.setResult(me, "R-0415", "ph/1", "lab", "7,2"), "PUT", "/api/receipts/R-0415/results/ph%2F1", { field: "lab", value: "7,2" }],
  ["saveObservation", (a) => a.saveObservation(me, "R-0415", "trouble", "ph"), "PUT", "/api/receipts/R-0415/observation", { text: "trouble", testId: "ph" }],
  ["takeNewSample", (a) => a.takeNewSample(me, "R-0415"), "POST", "/api/receipts/R-0415/new-sample", {}],
  ["saveTrials", (a) => a.saveTrials(me, "R-0415", extras), "PUT", "/api/receipts/R-0415/trials", extras],
  ["finishTrials", (a) => a.finishTrials(me, "R-0415"), "POST", "/api/receipts/R-0415/trials/finish", {}],
  ["approve", (a) => a.approve(me, "R-0415"), "POST", "/api/receipts/R-0415/approve", {}],
  ["decide", (a) => a.decide(me, "R-0415", "reject", "hors norme"), "POST", "/api/receipts/R-0415/decision", { kind: "reject", why: "hors norme" }],
  ["attachCoa", (a) => a.attachCoa(me, "R-0415", "coa.pdf"), "POST", "/api/receipts/R-0415/coa", { file: "coa.pdf" }],
  ["addRemark", (a) => a.addRemark(me, "R-0415", "mousse"), "POST", "/api/receipts/R-0415/remarks", { text: "mousse" }],
  ["undo", (a) => a.undo(me, "R-0415"), "POST", "/api/receipts/R-0415/undo", {}],
  ["canUndo", (a) => a.canUndo(me, "R-0415"), "GET", "/api/receipts/R-0415/can-undo"],
  ["listExpected", (a) => a.listExpected(me), "GET", "/api/expected"],
  ["importExpected", (a) => a.importExpected(me, []), "POST", "/api/expected/import", { rows: [] }],
  ["listNotices", (a) => a.listNotices("mgr"), "GET", "/api/notices"],
  ["markNoticeRead", (a) => a.markNoticeRead("n1"), "POST", "/api/notices/n1/read", {}],
  ["listDevelopments", (a) => a.listDevelopments(), "GET", "/api/developments"],
  ["saveDevelopment", (a) => a.saveDevelopment(me, { id: "DEV-014" } as Development), "PUT", "/api/developments/DEV-014", { id: "DEV-014" }],
  ["listProjects", (a) => a.listProjects(), "GET", "/api/projects"],
  ["createProject", (a) => a.createProject(me, { name: "Gel", requester: "Ventes", brief: "" }), "POST", "/api/projects", { name: "Gel", requester: "Ventes", brief: "" }],
  ["saveProject", (a) => a.saveProject(me, { id: "PRJ-007" } as Project), "PUT", "/api/projects/PRJ-007", { id: "PRJ-007" }],
];
/** These make no request: there is nothing to ask a real server. */
const LOCAL: (keyof LabApi)[] = ["listDemoPeople", "reset", "watch"];

describe("the HTTP client", () => {
  it.each(ROUTES)("%s asks the server the agreed way", async (_name, call, method, path, body) => {
    const { api, last } = server(() => json({ user: me, can: true, added: 0 }));
    await call(api);
    expect(last()).toMatchObject({ method, path });
    expect(last().body).toEqual(body);
    // the session's cookie goes along, to this site only, and a change cannot be sent from another site's page
    expect(last().init).toMatchObject({ credentials: "same-origin", headers: { "X-Requested-With": "madar" } });
  });

  it("covers every function of the interface", () => {
    const { api } = server();
    expect([...ROUTES.map(([name]) => name), ...LOCAL].sort()).toEqual(Object.keys(api).sort());
  });

  it("never sends who acts: the server knows it from the session", async () => {
    const { api, fetch } = server(() => json({ user: me, can: true, added: 0 }));
    for (const [, call] of ROUTES) await call(api);
    const sent = fetch.mock.calls.map(([url, init]) => `${String(url)} ${String(init?.body ?? "")}`).join("\n");
    expect(sent).not.toContain("F. Haddad");
    expect(sent).not.toContain('"initials"');
  });

  it("unwraps the answers that come in an envelope", async () => {
    expect(await server(() => json({ user: me })).api.me()).toEqual(me);
    expect(await server(() => json({ user: null })).api.me()).toBeNull();
    expect(await server(() => json({ can: false })).api.canUndo(me, "R-1")).toBe(false);
    expect(await server(() => json({ added: 3 })).api.importExpected(me, [])).toBe(3);
    expect(await server(() => new Response(null, { status: 204 })).api.signOut()).toBeUndefined();
    expect(await server().api.listDemoPeople()).toEqual([]);
  });

  it("a sign-in the server does not finish in one step is refused, not taken for a person", async () => {
    await expect(server(() => json({ user: null, needCode: true })).api.signIn({ username: "fh", password: "x" })).rejects.toMatchObject({ code: "forbidden" });
  });

  it.each([
    [401, "unauthorized"], [403, "forbidden"], [404, "not_found"], [409, "conflict"], [422, "invalid"], [400, "invalid"], [429, "too_many"], [500, "server"], [503, "network"],
  ] as const)("a refusal with status %i and no readable answer is told as %s", async (status, code) => {
    const { api } = server(() => new Response("<html>proxy</html>", { status }));
    const error = await api.listReceipts(me).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code });
  });

  it("the server's own reason wins over the status, and an unknown one is not trusted", async () => {
    const said = server(() => json({ error: { code: "nothing_to_undo", message: "Already passed on" } }, 409));
    await expect(said.api.undo(me, "R-1")).rejects.toMatchObject({ code: "nothing_to_undo", message: "Already passed on" });
    const odd = server(() => json({ error: { code: "teapot" } }, 409));
    await expect(odd.api.undo(me, "R-1")).rejects.toMatchObject({ code: "conflict" });
  });

  it("an answer that is not the server's own is a fault, not data", async () => {
    const { api } = server(() => new Response("<html>Welcome to the hotel network</html>", { status: 200 }));
    await expect(api.listReceipts(me)).rejects.toMatchObject({ code: "server" });
  });

  it("a server that cannot be reached is told as such", async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError("Failed to fetch")));
    const api = createHttpApi({ base: "/api", fetch: fetch as unknown as typeof globalThis.fetch });
    await expect(api.listMaterials()).rejects.toMatchObject({ code: "network" });
  });

  it("says with every request how long nobody has touched the page, so a screen left open does not keep a session alive", async () => {
    const { api, last } = server(() => json([]));
    const clock = vi.spyOn(Date, "now");
    try {
      const t0 = 1_800_000_000_000;
      clock.mockReturnValue(t0);
      window.dispatchEvent(new Event("keydown"));
      clock.mockReturnValue(t0 + 95_000);
      await api.listSuppliers();
      expect((last().init?.headers as Record<string, string>)["X-Idle"]).toBe("95");
      // someone is back at the computer
      window.dispatchEvent(new Event("pointerdown"));
      await api.listSuppliers();
      expect((last().init?.headers as Record<string, string>)["X-Idle"]).toBe("0");
    } finally { clock.mockRestore(); }
  });

  it("an answer nobody reads may be empty: signed out is signed out", async () => {
    for (const answer of [() => new Response(null, { status: 204 }), () => new Response("", { status: 200 }), () => json({ ok: true }), () => new Response(null, { status: 205 })]) {
      const { api } = server(answer);
      await expect(api.signOut()).resolves.toBeUndefined();
      await expect(api.markNoticeRead("n1")).resolves.toBeUndefined();
    }
    // but a page that is not the server's own (a proxy's, a hotel's) confirms nothing: the session may still be open
    for (const page of ["OK", "<html><body>Sign in to the network</body></html>"]) {
      await expect(server(() => new Response(page, { status: 200 })).api.signOut()).rejects.toMatchObject({ code: "server" });
    }
    // where the answer is the data, an empty one is still a fault
    await expect(server(() => new Response("", { status: 200 })).api.listReceipts(me)).rejects.toMatchObject({ code: "server" });
  });

  it("nobody signed in may be said with a refusal as well as with an empty answer", async () => {
    expect(await server(() => json({ user: null })).api.me()).toBeNull();
    expect(await server(() => json(null)).api.me()).toBeNull();
    expect(await server(() => json({ error: { code: "unauthorized", message: "no session" } }, 401)).api.me()).toBeNull();
    await expect(server(() => json({}, 503)).api.me()).rejects.toMatchObject({ code: "network" });
  });

  describe("the stream of changes", () => {
    type Fake = {
      url: string; readyState: number; close: ReturnType<typeof vi.fn>; beat: (() => void) | null;
      onopen: (() => void) | null; onmessage: ((e: MessageEvent) => void) | null; onerror: (() => void) | null;
      addEventListener: (kind: string, fn: () => void) => void;
    };
    /** A stream as the browser gives it: connecting (0), open (1) or given up (2). It can say a word or a sign of life, fail, and be closed. */
    function streams() {
      const made: Fake[] = [];
      const api = createHttpApi({ base: "/api", fetch: vi.fn() as unknown as typeof globalThis.fetch, events: (url) => {
        const x: Fake = { url, readyState: 0, close: vi.fn(), beat: null, onopen: null, onmessage: null, onerror: null, addEventListener: (kind, fn) => { if (kind === "beat") x.beat = fn; } };
        made.push(x);
        return x as unknown as EventSource;
      } });
      const heard: string[] = [];
      return { made, heard, stop: api.watch((topic) => heard.push(topic)) };
    }
    const opens = (x: Fake) => { x.readyState = 1; x.onopen?.(); };
    const fails = (x: Fake, state: 0 | 2) => { x.readyState = state; x.onerror?.(); };
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it("passes on each kind of change, and stops when asked", () => {
      const { made, heard, stop } = streams();
      expect(made.map((x) => x.url)).toEqual(["/api/events"]);
      opens(made[0]);
      made[0].onmessage?.({ data: "receipts" } as MessageEvent);
      // a first opening is no gap: nothing is asked again for it
      expect(heard).toEqual(["receipts"]);
      stop();
      expect(made[0].close).toHaveBeenCalled();
      vi.advanceTimersByTime(10 * 60_000);
      expect(made).toHaveLength(1);
    });

    it("a dropped line is the browser's to open again: no second stream; once back, anything may have changed", () => {
      const { made, heard, stop } = streams();
      opens(made[0]);
      fails(made[0], 0);
      vi.advanceTimersByTime(5 * 60_000);
      expect(made).toHaveLength(1);
      expect(made[0].close).not.toHaveBeenCalled();
      expect(heard).toEqual([]);
      opens(made[0]);
      expect(heard).toEqual(["all"]);
      stop();
    });

    it("a stream the server refuses: the screen is told, so it can ask who is signed in; it is opened again a little later, and not after stopping", () => {
      const { made, heard, stop } = streams();
      opens(made[0]);
      // the browser has given up on this one: the session ended, or a proxy answered for a server that is restarting
      fails(made[0], 2);
      expect(heard).toEqual(["refused"]);
      expect(made).toHaveLength(1);
      vi.advanceTimersByTime(15_000);
      expect(made).toHaveLength(2);
      expect(made[0].close).toHaveBeenCalled();
      opens(made[1]);
      expect(heard).toEqual(["refused", "all"]);
      made[1].onmessage?.({ data: "catalog" } as MessageEvent);
      expect(heard).toEqual(["refused", "all", "catalog"]);
      // refused again, then the person signs out: nothing is opened any more
      fails(made[1], 2);
      stop();
      vi.advanceTimersByTime(10 * 60_000);
      expect(made).toHaveLength(2);
    });

    it("a stream that stays open but says nothing is not trusted: it is opened again, and everything is asked again", () => {
      const { made, heard, stop } = streams();
      opens(made[0]);
      // the server's sign of life every 25 seconds keeps it
      for (let i = 0; i < 8; i++) { vi.advanceTimersByTime(25_000); made[0].beat?.(); }
      expect(made).toHaveLength(1);
      // a proxy began to hold the lines back: nothing comes, and nothing says so
      vi.advanceTimersByTime(50_000);
      expect(made[0].close).toHaveBeenCalled();
      expect(made).toHaveLength(2);
      expect(heard).toEqual([]);
      opens(made[1]);
      expect(heard).toEqual(["all"]);
      stop();
      vi.advanceTimersByTime(10 * 60_000);
      expect(made).toHaveLength(2);
    });
  });
});
