/* Faults found by the independent review of the screens, 17 December. */
import { act, renderHook, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import i18n from "@/i18n";
import { useAutosave } from "@/lib/use-autosave";
import { renderApp } from "@/test/render";

const title = (name: string | RegExp) => screen.findByRole("heading", { level: 2, name });
const record = async (id: string) => (await api.listReceipts(PEOPLE.mgr)).find((r) => r.id === id)!;
const report = async (user: Awaited<ReturnType<typeof renderApp>>["user"]) => {
  await user.click(await screen.findByRole("button", { name: "Report" }));
  return screen.findByRole("article");
};

describe("nothing that was typed is lost", () => {
  it("keeps the step in progress while the registration is corrected", async () => {
    const { user, router } = await renderApp("/raw/work/R-0411", { user: "mgr" });
    await user.click(await screen.findByRole("radio", { name: /Reject/ }));
    await user.type(screen.getByLabelText("Reason"), "Humidité trop haute");
    await act(() => router.navigate("/raw/work/R-0411?correct=1"));
    const head = await title("Correct the registration");
    await waitFor(() => expect(head).toHaveFocus());
    // no two elements with one id, although the step stays behind the form
    const ids = Array.from(document.querySelectorAll("[id]"), (x) => x.id);
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByLabelText("Reason")).toHaveValue("Humidité trop haute");
    await waitFor(() => expect(document.getElementById("detail-title")).toHaveFocus());
  });

  it("does not open the details panel again after a correction that was started from it", async () => {
    const { user } = await renderApp("/raw/work/R-0411", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Details" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("link", { name: "Correct the registration" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("button", { name: "Details" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows a sample's note as it is now in both places, and never writes the old one back", async () => {
    const { user } = await renderApp("/raw/samples/ECH-013", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Details" }));
    const panel = await screen.findByRole("dialog"), inPanel = within(panel).getByLabelText(/^Note/);
    await user.clear(inPanel);
    await user.type(inPanel, "Nouvelle note");
    await user.tab();
    await waitFor(async () => expect((await record("ECH-013")).obs).toBe("Nouvelle note"));
    await user.keyboard("{Escape}");
    const onPage = await screen.findByLabelText(/^Note/);
    await waitFor(() => expect(onPage).toHaveValue("Nouvelle note"));
    await user.click(onPage);
    await user.tab();
    expect((await record("ECH-013")).obs).toBe("Nouvelle note");
  });

  it("keeps both forms when switching between a delivery and a sample, and brings a cancelled sample back", async () => {
    const { user } = await renderApp("/raw/work/new", { user: "wh" });
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "MP-0020");
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("radio", { name: "Lab sample" }));
    await user.type(await screen.findByLabelText("Material name"), "Argile rose");
    await user.click(screen.getByRole("radio", { name: "Delivery" }));
    expect(await screen.findByText("MP-0020")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Lab sample" }));
    expect(await screen.findByLabelText("Material name")).toHaveValue("Argile rose");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByLabelText("Material name")).toHaveValue("Argile rose");
  });

  it("saves a general observation when the chemist leaves with Back", async () => {
    const { user, router } = await renderApp("/raw/work/R-0412");
    await user.type(await screen.findByLabelText(/^General observation/), "Odeur forte");
    await act(() => router.navigate("/raw/work/R-0410"));
    await waitFor(async () => expect((await record("R-0412")).note).toBe("Odeur forte"));
  });

  it("cancelling one form brings both drafts back, also while another form is open", async () => {
    const { user } = await renderApp("/raw/work/new", { user: "wh" });
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "MP-0020");
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("radio", { name: "Lab sample" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    const undo = await screen.findByRole("button", { name: "Undo" });
    await user.click(screen.getAllByRole("link", { name: "New receipt" })[0]);
    expect(await screen.findByRole("combobox", { name: "Material name or code" })).toHaveValue("");
    await user.click(undo);
    await user.click(await screen.findByRole("radio", { name: "Delivery" }));
    expect(await screen.findByText("MP-0020")).toBeInTheDocument();
  });

  it("saves an observation and a typed result when the chemist leaves with Back, and gives the keyboard back after Enter", async () => {
    const { user, router } = await renderApp("/raw/work/R-0412");
    await user.click(await screen.findByRole("button", { name: "Observation on pH" }));
    await user.type(screen.getByRole("textbox", { name: "Observation on pH" }), "à 25 °C{Enter}");
    await waitFor(() => expect(screen.getByRole("button", { name: "Observation on pH: à 25 °C" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Observation on pH: à 25 °C" }));
    await user.type(screen.getByRole("textbox", { name: "Observation on pH" }), ", trouble");
    await act(() => router.navigate("/raw/work/R-0410"));
    await waitFor(async () => expect((await record("R-0412")).results.ph.obs).toBe("à 25 °C, trouble"));
    await act(() => router.navigate("/raw/work/R-0412"));
    await user.type(await screen.findByLabelText("Lab result for Fer"), "2");
    await act(() => router.navigate("/raw/work/R-0410"));
    await waitFor(async () => { const r = await record("R-0412"); expect(r.results[r.tests.find((x) => x.name === "Fer")!.id].lab).toBe("2"); });
  });

  it("sends a text once, and keeps what is typed while it is on its way", async () => {
    const sent: string[] = [], answers: (() => void)[] = [];
    const send = (text: string) => { sent.push(text); return new Promise<void>((ok) => { answers.push(ok); }); };
    const { result } = renderHook(() => useAutosave("", send));
    act(() => result.current.type("A"));
    act(() => result.current.leave());
    act(() => result.current.leave());
    expect(sent).toEqual(["A"]);
    act(() => result.current.type("AB"));
    await act(async () => { answers[0](); await Promise.resolve(); });
    expect(result.current.draft).toBe("AB");
  });

  it("lets the number of samples be cleared and typed again", async () => {
    const { user } = await renderApp("/raw/work/R-0415", { user: "qc" });
    const samples = await screen.findByLabelText("Samples taken");
    await user.clear(samples);
    expect(samples).toHaveDisplayValue("");
    await user.type(samples, "5");
    expect(samples).toHaveValue(5);
  });
});

describe("what is shown is true", () => {
  it("keeps a quantity with a space in its order in Arabic", async () => {
    await i18n.changeLanguage("ar");
    expect(i18n.t("k.quantity", { qty: "12 500 kg" })).toContain("\u206812 500 kg\u2069");
    expect(i18n.t("log.fixed", { field: "x", from: "12 000 kg", to: "12 500 kg" })).toContain("\u206812 000 kg\u2069");
    await i18n.changeLanguage("en");
    expect(i18n.t("k.quantity", { qty: "12 500 kg" })).toContain(": 12 500 kg");
  });

  it("never shows the code of a verdict", async () => {
    const { user } = await renderApp("/raw/work/R-0412");
    const aspect = await screen.findByLabelText("Lab result for Aspect");
    await user.selectOptions(aspect, "nok");
    await waitFor(async () => expect((await record("R-0412")).results).toEqual(expect.objectContaining({ asp: expect.objectContaining({ lab: "nok" }) as unknown })));
    await user.selectOptions(aspect, "ok");
    expect(await screen.findByText("Corrected, was Does not conform")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Details" }));
    const panel = await screen.findByRole("dialog");
    expect(await within(panel).findByText("Aspect corrected from Does not conform to Conforms")).toBeInTheDocument();
    expect(within(panel).getByText("Aspect does not conform. Manager alerted")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\bnok\b/);
  });

  it("does not print trials that have not begun, nor a date for an analysis that is not finished", async () => {
    const { user, router } = await renderApp("/raw/work/R-0409");
    // a result corrected to a failure, after the trials were set up
    await act(async () => { await api.setResult(PEOPLE.chem, "R-0409", "nacl", "lab", "0.9"); await api.decide(PEOPLE.mgr, "R-0409", "resample", ""); await api.setResult(PEOPLE.chem, "R-0409", "nacl", "lab", "0.9"); for (const [id, v] of [["asp", "ok"], ["alk", "99.4"], ["fe", "0.002"], ["ins", "0.02"]]) await api.setResult(PEOPLE.chem, "R-0409", id, "lab", v); });
    await user.click(screen.getByTitle("Switch demo user"));
    await user.click(document.querySelector('[data-user="mgr"]')!);
    // as when a colleague works in another tab
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v5" })); });
    expect((await screen.findAllByText("Needs decision")).length).toBeGreaterThan(0);
    await act(() => router.navigate("/raw/work/R-0409"));
    const paper = await report(user);
    expect(paper).not.toHaveTextContent("jours à partir du");
    expect(paper).not.toHaveTextContent("En cours");
    expect(paper).toHaveTextContent("Demandé pour cette matière, pas encore commencé");
    expect(paper).toHaveTextContent("Date sortie analyse : —");
  });

  it("names every test that failed on the first sample of the demo's second one", async () => {
    const r = await record("R-0407"), { judge } = await import("@/domain/rules");
    expect(r.rounds[0].failed).toEqual(r.tests.filter((x) => judge(x, r.rounds[0].results[x.id].lab) === false).map((x) => x.name));
  });

  it("does not ask about the supplier of a rejected delivery", async () => {
    const r = await api.registerReceipt(PEOPLE.wh, { materialId: "citric", supplierId: "", name: "", details: "", supplier: "Sunchem Africa", trade: "", maker: "", origin: "", qty: "1", unit: "kg", order: "", prodDate: "", expDate: "", obs: "", coa: "", application: "" });
    await api.checkQuality(PEOPLE.qc, r.id, { quantity: true, packaging: true, prodDates: true, expDates: true, notes: "", samples: 1, lots: [{ lot: "L1", prodDate: "", expDate: "" }] });
    await api.assignSample(PEOPLE.mgr, r.id, [PEOPLE.chem.name]);
    await api.takeSample(PEOPLE.chem, r.id, "");
    for (const x of r.tests) await api.setResult(PEOPLE.chem, r.id, x.id, "lab", x.type === "text" ? "nok" : "999");
    await api.decide(PEOPLE.mgr, r.id, "reject", "Hors norme");
    expect((await api.listNotices("mgr")).some((n) => n.rid === r.id && n.kind === "otherSupplier")).toBe(false);
  });
});
