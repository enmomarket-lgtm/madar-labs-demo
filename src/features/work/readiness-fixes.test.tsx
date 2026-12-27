/* Faults found before the lab's own trial, 26 December. The first is the lab's remark: a note from production was missing from the report. */
import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import { evaluate } from "@/domain/rules";
import { renderApp } from "@/test/render";

type User = Awaited<ReturnType<typeof renderApp>>["user"];
const record = async (id: string) => (await api.listReceipts(PEOPLE.mgr)).find((r) => r.id === id)!;
/** A step done outside this screen, by a colleague or in another tab: the screen hears of it as it does in the browser. */
const elsewhere = () => window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v5" }));
const UNDO = "Undo my last step", AGAIN = "Press again to undo";
/** Taking a step back has no way back itself, so the button asks for a second press. */
const takeBack = async (user: User) => {
  await user.click(await screen.findByRole("button", { name: UNDO }));
  await user.click(await screen.findByRole("button", { name: AGAIN }));
};
const report = async (user: User) => {
  await user.click(await screen.findByRole("button", { name: "Report" }));
  return screen.findByRole("article");
};

describe("a remark from production", () => {
  it("stands in the report of the delivery, with who wrote it and when", async () => {
    const { user } = await renderApp("/raw/work/R-0408", { user: "mgr" });
    const paper = await report(user);
    const block = within(paper).getByText("Remarques de la production, après acceptation :").closest("div")!;
    expect(within(block).getByText(/40 kg écartés en production : grumeaux au mélange\./)).toBeInTheDocument();
    expect(block).toHaveTextContent(/O\. Mansour/);
    expect(block).toHaveTextContent(/\d{2}\/\d{2}\/\d{4}/);
  });

  it("written now is in the report opened next, after the earlier ones", async () => {
    const { user } = await renderApp("/raw/work/R-0408", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Add a remark" }));
    await user.type(screen.getByLabelText("What happened during production?"), "Mousse à froid");
    await user.click(screen.getByRole("button", { name: "Save the remark" }));
    await screen.findByText("Mousse à froid");
    const paper = await report(user);
    const lines = within(within(paper).getByText("Remarques de la production, après acceptation :").closest("div")!).getAllByRole("listitem");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toHaveTextContent("40 kg écartés en production");
    expect(lines[1]).toHaveTextContent("Mousse à froid");
    expect(lines[1]).toHaveTextContent("F. Haddad");
  });

  it("leaves no empty heading on the report of a delivery that has none", async () => {
    const { user } = await renderApp("/raw/work/R-0406", { user: "mgr" });
    const paper = await report(user);
    expect(within(paper).queryByText(/Remarques de la production/)).not.toBeInTheDocument();
  });
});

describe("a step done by mistake", () => {
  it("can be taken back from the record itself, after the message has gone, by the person who did it", async () => {
    const { user, router } = await renderApp("/raw/work", { user: "dep" });
    await api.assignSample(PEOPLE.dep, "R-0414", ["N. Kane"]);
    elsewhere();
    await act(() => router.navigate("/raw/work/R-0414"));
    await takeBack(user);
    await waitFor(async () => expect((await record("R-0414")).assigned).toBeNull());
    // the step is his to do again, and there is nothing left to take back
    expect(await screen.findByRole("group", { name: /Give the sample/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: UNDO })).not.toBeInTheDocument());
  });

  it("is not taken back by one press alone: the button asks to be pressed again, and forgets it when the person goes elsewhere", async () => {
    const { user, router } = await renderApp("/raw/work", { user: "dep" });
    await api.assignSample(PEOPLE.dep, "R-0414", ["N. Kane"]);
    elsewhere();
    await act(() => router.navigate("/raw/work/R-0414"));
    await user.click(await screen.findByRole("button", { name: UNDO }));
    expect(await screen.findByRole("button", { name: AGAIN })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 100));
    expect((await record("R-0414")).assigned?.to).toEqual(["N. Kane"]);
    // a press somewhere else: the question is withdrawn
    await user.tab();
    expect(await screen.findByRole("button", { name: UNDO })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: AGAIN })).not.toBeInTheDocument();
    expect((await record("R-0414")).assigned?.to).toEqual(["N. Kane"]);
  });

  it("is not offered to anyone else, nor once a colleague has gone on", async () => {
    const { router } = await renderApp("/raw/work", { user: "mgr" });
    await api.assignSample(PEOPLE.dep, "R-0414", ["A. Diop"]);
    elsewhere();
    await act(() => router.navigate("/raw/work/R-0414"));
    await waitFor(() => expect(document.getElementById("detail-title")).toHaveTextContent(/.+/));
    expect(await api.canUndo(PEOPLE.mgr, "R-0414")).toBe(false);
    expect(screen.queryByRole("button", { name: UNDO })).not.toBeInTheDocument();
    await api.takeSample(PEOPLE.chem, "R-0414", "");
    expect(await api.canUndo(PEOPLE.dep, "R-0414")).toBe(false);
  });

  it("puts the lots of a quality check back into one delivery, and opens it", async () => {
    const { user, router } = await renderApp("/raw/work", { user: "qc" });
    const lot = { prodDate: "", expDate: "" };
    const first = await api.checkQuality(PEOPLE.qc, "R-0415", { quantity: true, packaging: true, prodDates: true, expDates: true, notes: "", samples: 2, lots: [{ lot: "LA-1", ...lot }, { lot: "LA-2", ...lot }] });
    elsewhere();
    await act(() => router.navigate(`/raw/work/${first.id}`));
    await takeBack(user);
    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/work/R-0415"));
    expect((await record("R-0415")).qc).toBeNull();
  });

  it("a sample taken by mistake goes back, until a result is written", async () => {
    const { user } = await renderApp("/raw/work/R-0413");
    await user.click(await screen.findByRole("button", { name: /Sample received/ }));
    await takeBack(user);
    expect(await screen.findByRole("button", { name: /Sample received/ })).toBeInTheDocument();
    const back = await record("R-0413");
    expect(back).toMatchObject({ taken: null, chemist: "" });
    expect(back.assigned?.to).toEqual(["A. Diop", "S. Fall"]);
    // once the bench has started, the sample stays where it is
    await api.takeSample(PEOPLE.chem, "R-0413", "");
    await api.setResult(PEOPLE.chem, "R-0413", back.tests[0].id, "lab", "99.5");
    expect(await api.canUndo(PEOPLE.chem, "R-0413")).toBe(false);
  });

  it("trials finished by mistake are open again, until the manager has decided", async () => {
    await api.reset();
    const finish = async () => {
      const x = structuredClone((await record("R-0409")).extras!);
      Object.assign(x.prod!, { obs: "RAS", verdict: "ok" });
      x.stab!.rows.forEach((row) => Object.assign(row, { after: "Inchangé", verdict: "ok" }));
      await api.saveTrials(PEOPLE.chem, "R-0409", x);
      return api.finishTrials(PEOPLE.chem, "R-0409");
    };
    expect(evaluate(await finish()).state).toBe("approval");
    expect((await api.listNotices("mgr")).some((n) => n.rid === "R-0409" && n.kind === "approval")).toBe(true);
    const back = await api.undo(PEOPLE.chem, "R-0409");
    expect(evaluate(back).state).toBe("trials");
    expect(back.extras?.done).toBe(false);
    // the manager is no longer asked to approve what is not finished
    expect((await api.listNotices("mgr")).some((n) => n.rid === "R-0409" && n.kind === "approval")).toBe(false);
    await finish();
    await api.approve(PEOPLE.mgr, "R-0409");
    expect(await api.canUndo(PEOPLE.chem, "R-0409")).toBe(false);
  });
});

describe("a decision that was passed on to the warehouse", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("is not offered for undo on the record once its ten seconds are over", async () => {
    const { user } = await renderApp("/raw/work/R-0411", { user: "mgr" });
    await user.click(await screen.findByRole("radio", { name: /Reject/ }));
    await user.type(await screen.findByLabelText(/^Reason/), "Humidité");
    await user.click(screen.getByRole("button", { name: /^Reject/ }));
    await screen.findByRole("heading", { level: 2, name: "Shipment rejected" });
    // while it waits, the countdown has its own button
    expect(screen.queryByRole("button", { name: UNDO })).not.toBeInTheDocument();
    const at = Date.now() + 11_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at);
    // the list is asked again every second
    await waitFor(async () => expect((await record("R-0411")).release?.sent).toBe(true), { timeout: 4000 });
    await new Promise((r) => setTimeout(r, 1500));
    expect(await api.canUndo(PEOPLE.mgr, "R-0411")).toBe(false);
    expect(screen.queryByRole("button", { name: UNDO })).not.toBeInTheDocument();
  });
});

describe("the other notes of a delivery", () => {
  it("are on its report too: what was written at the gate and at the quality check", async () => {
    const { wh, qc, dep, chem } = PEOPLE;
    const { user, router } = await renderApp("/raw/work", { user: "mgr" });
    const made = await api.registerReceipt(wh, { materialId: "citric", supplierId: "sahel", name: "", details: "", supplier: "", trade: "", maker: "", origin: "", qty: "10", unit: "kg", order: "", prodDate: "", expDate: "", obs: "Palette filmée, deux sacs humides.", coa: "", application: "" });
    await api.checkQuality(qc, made.id, { quantity: true, packaging: false, prodDates: true, expDates: true, notes: "Un sac déchiré, mis de côté.", samples: 2, lots: [{ lot: "L-77", prodDate: "", expDate: "" }] });
    await api.assignSample(dep, made.id, [chem.name]);
    await api.takeSample(chem, made.id, "5A");
    const pass = (t: (typeof made.tests)[number]) => (t.type === "text" ? "ok" : String(t.type === "min" ? t.min! + 1 : t.type === "max" ? t.max! / 2 : (t.min! + t.max!) / 2));
    for (const t of made.tests) await api.setResult(chem, made.id, t.id, "lab", pass(t));
    expect(evaluate(await record(made.id)).state).not.toBe("testing");
    elsewhere();
    await act(() => router.navigate(`/raw/work/${made.id}`));
    const paper = await report(user);
    expect(within(paper).getByText(/Observations à la réception/)).toHaveTextContent(/Palette filmée, deux sacs humides\.$/);
    expect(within(paper).getByText(/Remarques du contrôle qualité/)).toHaveTextContent("Un sac déchiré, mis de côté. (M. Ndiaye)");
  });

  it("are not announced on a report that has none", async () => {
    const { user } = await renderApp("/raw/work/R-0406", { user: "mgr" });
    const paper = await report(user);
    expect(within(paper).queryByText(/Remarques du contrôle qualité|Observations à la réception/)).not.toBeInTheDocument();
  });
});

describe("the reason of a decision", () => {
  it("typed for a rejection is not written under another decision chosen after it", async () => {
    const { user } = await renderApp("/raw/work/R-0411", { user: "mgr" });
    await user.click(await screen.findByRole("radio", { name: /Reject the shipment/ }));
    await user.type(await screen.findByLabelText(/^Reason/), "Humidité trop haute, à renvoyer");
    await user.click(screen.getByRole("radio", { name: /Take a new sample/ }));
    await user.click(screen.getByRole("button", { name: /Take a new sample|Confirm decision/ }));
    await waitFor(async () => expect((await record("R-0411")).rounds).toHaveLength(1));
    expect(JSON.stringify((await record("R-0411")).log)).not.toContain("à renvoyer");
  });
});

describe("text still in its field when the page is left with Back, which sends no blur", () => {
  it("is saved for the observation of a production trial", async () => {
    const { user, router } = await renderApp("/raw/work/R-0409");
    const obs = await waitFor(() => { const el = document.getElementById("p-obs") as HTMLInputElement | null; expect(el).not.toBeNull(); return el!; });
    await user.clear(obs);
    await user.type(obs, "Mousse stable à 40 °C");
    await act(() => router.navigate("/raw/work"));
    await waitFor(async () => expect((await record("R-0409")).extras?.prod?.obs).toBe("Mousse stable à 40 °C"));
  });

  it("is saved for a name on a material's page", async () => {
    const { user, router } = await renderApp("/raw/materials", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "New material" }));
    const name = await screen.findByLabelText("Scientific name");
    await waitFor(() => expect(name).toHaveFocus());
    await user.type(name, "Acide lactique");
    await act(() => router.navigate("/raw/materials"));
    await waitFor(async () => expect((await api.listMaterials()).some((m) => m.name === "Acide lactique")).toBe(true));
  });
});

describe("a registration form left by mistake", () => {
  it("is offered back, as Cancel does, when the person went to another screen", async () => {
    const { user, router } = await renderApp("/raw/work/new", { user: "wh" });
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "MP-0020");
    await user.keyboard("{Enter}");
    expect(await screen.findByText("MP-0020")).toBeInTheDocument();
    // the phone's Back, or a tab of the menu
    await act(() => router.navigate("/raw/work"));
    expect(await screen.findByText("New receipt discarded")).toBeInTheDocument();
    expect(screen.queryByText("MP-0020")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("MP-0020")).toBeInTheDocument();
  });

  it("is not called discarded when Register was pressed and the person left before the answer", async () => {
    const { user, router } = await renderApp("/raw/work/new", { user: "wh" });
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "MP-0020");
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("radio", { name: /Sahel Ingrédients/ }));
    await user.type(screen.getByLabelText("Quantity"), "500");
    const before = (await api.listReceipts(PEOPLE.wh)).length;
    // a server that takes its time: the answer is still on its way when the person leaves
    const real = api.registerReceipt.bind(api);
    let answer = () => {};
    const held = new Promise<void>((go) => { answer = go; });
    const slow = vi.spyOn(api, "registerReceipt").mockImplementation(async (actor, input) => { await held; return real(actor, input); });
    try {
      await user.click(screen.getByRole("button", { name: /Register · send to the quality check/ }));
      await waitFor(() => expect(slow).toHaveBeenCalled());
      await act(() => router.navigate("/raw/work"));
      answer();
      await waitFor(async () => expect(await api.listReceipts(PEOPLE.wh)).toHaveLength(before + 1));
      await new Promise((r) => setTimeout(r, 60));
      expect(screen.queryByText("New receipt discarded")).not.toBeInTheDocument();
    } finally { slow.mockRestore(); }
  });

  it("says nothing when nothing was typed", async () => {
    const { router } = await renderApp("/raw/work/new", { user: "wh" });
    await screen.findByRole("combobox", { name: "Material name or code" });
    await act(() => router.navigate("/raw/work"));
    await new Promise((r) => setTimeout(r, 60));
    expect(screen.queryByText("New receipt discarded")).not.toBeInTheDocument();
  });
});

describe("the keyboard, moved to a title when a screen changes", () => {
  it("is left where the person already put it: typing that began as the correction form opened is not cut short", async () => {
    const { user } = await renderApp("/raw/work/R-0415", { user: "wh" });
    await screen.findByRole("heading", { level: 2, name: "Parfum citron vert" });
    // The move to the title waits 60 ms. On a busy machine that moment falls anywhere, also between two keys:
    // here it is held back and let go in the middle of a number.
    const held: (() => void)[] = [], real = window.setTimeout;
    const spy = vi.spyOn(window, "setTimeout").mockImplementation(((run: TimerHandler, ms?: number, ...rest: unknown[]) => (ms === 60 && typeof run === "function" ? held.push(run as () => void) : real(run, ms, ...rest))) as typeof window.setTimeout);
    let qty: HTMLElement;
    try {
      await user.click(screen.getByRole("link", { name: "Correct the registration" }));
      qty = await screen.findByLabelText("Quantity");
      await user.clear(qty);
      await user.type(qty, "20");
    } finally { spy.mockRestore(); }
    expect(held.length).toBeGreaterThan(0);
    act(() => held.forEach((run) => run()));
    await user.keyboard("5");
    expect(qty).toHaveValue("205");
    expect(qty).toHaveFocus();
  });

  it("still goes to the title when the person is nowhere in particular", async () => {
    const { user } = await renderApp("/raw/work/R-0415", { user: "wh" });
    await screen.findByRole("heading", { level: 2, name: "Parfum citron vert" });
    await user.click(screen.getByRole("link", { name: "Correct the registration" }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "Correct the registration" })).toHaveFocus());
  });

  it("is not taken back by an observation that was saved slowly, once the chemist has gone on to a result", async () => {
    const { user } = await renderApp("/raw/work/R-0412");
    await user.click(await screen.findByRole("button", { name: "Observation on pH" }));
    // a server that takes its time: the observation is still on its way when the chemist goes on
    const real = api.saveObservation.bind(api);
    let answer = () => {};
    const held = new Promise<void>((go) => { answer = go; });
    const slow = vi.spyOn(api, "saveObservation").mockImplementation(async (...args) => { await held; return real(...args); });
    try {
      await user.type(screen.getByRole("textbox", { name: "Observation on pH" }), "à 25 °C{Enter}");
      await waitFor(() => expect(slow).toHaveBeenCalled());
      const fer = screen.getByLabelText("Lab result for Fer");
      await user.click(fer);
      await user.keyboard("1");
      answer();
      // saved: the button is back in the place of the field
      expect(await screen.findByRole("button", { name: "Observation on pH: à 25 °C" })).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 30));
      await user.keyboard("2");
      expect(fer).toHaveFocus();
      expect(fer).toHaveValue("12");
    } finally { slow.mockRestore(); }
  });
});
