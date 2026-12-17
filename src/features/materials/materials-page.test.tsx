import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import { renderApp } from "@/test/render";

const QUICK = "Add tests by typing or pasting, one per line";
/** The tests only: the suppliers above them open in place too. */
const testRows = () => within(screen.getByRole("heading", { name: /^Tests and standards/ }).closest("section")!).getAllByRole("button", { expanded: false }).filter((b) => b.closest("li"));

describe("materials and standards", () => {
  it("shows the manager the list of materials and the open material's tests", async () => {
    await renderApp("/raw/materials/sles", { user: "mgr" });
    expect(await screen.findByRole("heading", { name: "Sodium lauryl éther sulfate 70 %" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Materials" });
    expect(within(list).getAllByRole("link")).toHaveLength(8);
    expect(within(list).getByRole("link", { name: /Sodium lauryl.*MP-0147.*7 tests.*2 suppliers/s })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("button", { name: /Fer.*max 5 ppm/, expanded: false })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Matière active.*68 – 72 %/ })).toBeInTheDocument();
    expect(screen.getByText("Ready for receipts")).toBeInTheDocument();
    // a change to a standard never reaches receipts that are already registered
    expect(screen.getByText("Changes apply to new receipts only")).toBeInTheDocument();
  });

  it("filters the list while typing, without accents", async () => {
    const { user } = await renderApp("/raw/materials", { user: "mgr" });
    await user.type(await screen.findByRole("searchbox", { name: "Find a material" }), "glycerine");
    const list = screen.getByRole("list", { name: "Materials" });
    expect(within(list).getAllByRole("link")).toHaveLength(1);
    await user.type(screen.getByRole("searchbox", { name: "Find a material" }), "zzz");
    expect(screen.getByText("No material matches.")).toBeInTheDocument();
  });

  it("reads a typed line, shows what it understood, and adds the test", async () => {
    const { user } = await renderApp("/raw/materials/sles", { user: "mgr" });
    const box = await screen.findByLabelText(QUICK);
    await user.type(box, "Chlorures max 50 ppm");
    const read = screen.getByText("Chlorures").closest("li")!;
    expect(read).toHaveTextContent("Maximum");
    expect(read).toHaveTextContent("max 50 ppm");
    await user.click(screen.getByRole("button", { name: "Add 1 test" }));
    expect(await screen.findByRole("button", { name: /Chlorures.*max 50 ppm/ })).toBeInTheDocument();
    expect(await screen.findByText("1 test added")).toBeInTheDocument();
    expect(box).toHaveValue("");
    // saved, not only shown: the list counts it once the saved copy is back
    expect(await screen.findByRole("link", { name: /Sodium lauryl.*8 tests/s })).toBeInTheDocument();
  });

  it("refuses a test the material already has, and one typed twice", async () => {
    const { user } = await renderApp("/raw/materials/sles", { user: "mgr" });
    const box = await screen.findByLabelText(QUICK);
    await user.type(box, "fer max 9 ppm");
    expect(screen.getByText("This material already has this test")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add test" }));
    expect(testRows()).toHaveLength(7);
    expect(box).toHaveValue("fer max 9 ppm");
    expect(box).toBeInvalid();

    await user.clear(box);
    await user.type(box, "Chlorures max 50 ppm{Shift>}{Enter}{/Shift}chlorures max 40 ppm{Shift>}{Enter}{/Shift}Fer");
    expect(screen.getByText("This material already has this test")).toBeInTheDocument();
    expect(screen.getByText(/No limit found/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add 1 test" }));
    await waitFor(() => expect(testRows()).toHaveLength(8));
    // the refused lines stay in the box, to be corrected
    expect(box).toHaveValue("chlorures max 40 ppm\nFer");
  });

  it("opens a test in place and refuses a limit that is not a number", async () => {
    const { user } = await renderApp("/raw/materials/sles", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: /Fer.*max 5 ppm/, expanded: false }));
    const max = screen.getByLabelText("Maximum", { selector: "input:not([type=radio])" });
    await user.clear(max);
    await user.type(max, "abc");
    await user.tab();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a number");
    expect(max).toBeInvalid();
    await user.clear(max);
    await user.type(max, "7,5");
    await user.tab();
    expect(await screen.findByRole("button", { name: /Fer.*max 7\.5 ppm/, expanded: true })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // the new standard is saved for the material, and the receipt registered earlier keeps the one it had
    await waitFor(async () => expect((await api.listMaterials()).find((m) => m.id === "sles")?.tests.find((x) => x.name === "Fer")?.max).toBe(7.5));
    const registered = (await api.listReceipts(PEOPLE.mgr)).filter((r) => r.materialId === "sles");
    expect(registered.length).toBeGreaterThan(0);
    registered.forEach((r) => expect(r.tests.find((x) => x.name === "Fer")?.max).toBe(5));
  });

  it("copies the tests another material has and this one lacks, and can undo it", async () => {
    const { user } = await renderApp("/raw/materials/nacl", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Copy tests from another material" }));
    await user.click(await screen.findByRole("menuitem", { name: /Acide citrique monohydraté/ }));
    // Pureté and Humidité are already there; Aspect and Cendres sulfatées come over
    expect(await screen.findByText("2 tests copied from Acide citrique monohydraté")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Cendres sulfatées.*max 0.05 %/ })).toBeInTheDocument();
    expect(testRows()).toHaveLength(4);
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(testRows()).toHaveLength(2));
  });

  it("adds an approved supplier by name and removes one", async () => {
    const { user } = await renderApp("/raw/materials/nacl", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Add supplier" }));
    await user.type(screen.getByLabelText("Supplier name, then press Enter"), "atlas chimie{Enter}");
    expect(await screen.findByRole("button", { name: "Remove Atlas Chimie" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add supplier" })).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "Remove Teranga Distribution" }));
    expect(await screen.findByText("Teranga Distribution removed from this material")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Remove Teranga Distribution" })).not.toBeInTheDocument());
    expect(await screen.findByRole("link", { name: /Chlorure de sodium.*1 supplier/s })).toBeInTheDocument();
  });

  it("creates a material, puts it in the address, and says it is not ready", async () => {
    const { user, router } = await renderApp("/raw/materials", { user: "mgr" });
    expect(await screen.findByText("Changes save as you make them")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "New material" }));
    const name = await screen.findByLabelText("Scientific name");
    expect(router.state.location.pathname).toMatch(/^\/raw\/materials\/m\w+$/);
    await waitFor(() => expect(name).toHaveFocus());
    expect(screen.getAllByText("Not ready: add its tests").length).toBeGreaterThan(0);
    expect(screen.getByText(/No supplier yet/)).toBeInTheDocument();
    await user.type(name, "Acide lactique");
    await user.tab();
    expect(await screen.findByRole("heading", { name: "Acide lactique" })).toBeInTheDocument();
  });

  it("labels the Excel import as simulated and adds its valid rows", async () => {
    const { user } = await renderApp("/raw/materials/citric", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Import from Excel" }));
    const dialog = await screen.findByRole("dialog", { name: "Import from Excel" });
    expect(within(dialog).getByText(/Simulated preview/)).toBeInTheDocument();
    expect(within(dialog).getAllByRole("row")).toHaveLength(7);
    await user.click(within(dialog).getByRole("button", { name: "Import 5 valid rows" }));
    expect(await screen.findByText("5 rows imported into 2 materials. 1 row was left out.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Chlorures.*max 50 ppm/ })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Acide citrique.*7 tests/s })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Chlorure de sodium.*4 tests/s })).toBeInTheDocument();
  });

  it("keeps three names and three types, and the manufacturer and origin of each supplier", async () => {
    const { user } = await renderApp("/raw/materials/citric", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    expect(screen.getByLabelText("Scientific name")).toHaveValue("Acide citrique monohydraté");
    expect(screen.getByLabelText("Madar coded name")).not.toHaveValue("");
    expect(within(screen.getByRole("group", { name: "Type" })).getAllByRole("radio")).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: /^Atlas Chimie/, expanded: false }));
    const trade = screen.getByLabelText("Trade name");
    await user.clear(trade);
    await user.type(trade, "Citric Fine");
    await user.tab();
    await waitFor(async () => expect((await api.listMaterials()).find((m) => m.id === "citric")!.sources.atlas.trade).toBe("Citric Fine"));
    expect(screen.getByLabelText("Manufacturer")).toBeInTheDocument();
    expect(screen.getByLabelText("Country of origin")).toBeInTheDocument();
    // a trade name finds the material too
    await user.type(screen.getByRole("searchbox", { name: "Find a material" }), "citric fine");
    expect(within(screen.getByRole("list", { name: "Materials" })).getAllByRole("link")).toHaveLength(1);
  });

  it("keeps what a standard was before it changed, with the person", async () => {
    const { user } = await renderApp("/raw/materials/citric", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: /Humidité/ }));
    const max = screen.getByLabelText("Maximum", { selector: "input:not([type=radio])" });
    await user.clear(max);
    await user.type(max, "0.7{Enter}");
    expect(await screen.findByText("Humidité: max 0.5 % → max 0.7 %")).toBeInTheDocument();
    expect(screen.getAllByText("F. Haddad").length).toBeGreaterThan(1);
  });

  it("asks for the limit that is missing, and does not call the material ready", async () => {
    const { user } = await renderApp("/raw/materials/citric", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: /Humidité/ }));
    await user.clear(screen.getByLabelText("Maximum", { selector: "input:not([type=radio])" }));
    await user.tab();
    expect((await screen.findAllByText("Not ready: a limit is missing")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Until then this material cannot be received/)).toBeInTheDocument();
  });

  it("is not for a chemist", async () => {
    await renderApp("/raw/materials/sles", { user: "chem" });
    expect(await screen.findByText("Only managers can change this")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New material" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Sodium lauryl/ })).not.toBeInTheDocument();
  });
});
