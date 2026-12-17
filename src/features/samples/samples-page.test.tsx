import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import { renderApp } from "@/test/render";

const names = () => within(screen.getByRole("list", { name: "Lab samples" })).getAllByRole("link").map((a) => a.textContent ?? "");

const samples = async () => (await api.listReceipts(PEOPLE.chem)).filter((r) => r.kind === "sample");

describe("lab samples", () => {
  it("has its own entry in the raw-materials menu for the lab, and none for the warehouse or the quality officer", async () => {
    const first = await renderApp("/raw/work", { user: "chem" });
    expect(await screen.findByRole("link", { name: "Lab samples" })).toHaveAttribute("href", "/raw/samples");
    first.unmount();
    for (const user of ["dep", "mgr"] as const) {
      const view = await renderApp("/raw/work", { user });
      expect(await screen.findByRole("link", { name: "Lab samples" })).toBeInTheDocument();
      view.unmount();
    }
    for (const user of ["wh", "qc"] as const) {
      const view = await renderApp("/raw/work", { user });
      await screen.findByRole("link", { name: /My work/ });
      expect(screen.queryByRole("link", { name: "Lab samples" })).not.toBeInTheDocument();
      view.unmount();
      // the address itself is closed to them
      const closed = await renderApp("/raw/samples/ECH-012", { user });
      expect(await screen.findByText("Only the lab sees the lab samples.")).toBeInTheDocument();
      expect(screen.queryByText("Beurre de karité brut")).not.toBeInTheDocument();
      closed.unmount();
    }
  });

  it("lists every sample, newest first, and finds one by name, number or origin", async () => {
    const { user } = await renderApp("/raw/samples");
    await screen.findByRole("link", { name: /Beurre de karité brut/ });
    expect(names().map((n) => /ECH-\d+/.exec(n)?.[0])).toEqual(["ECH-013", "ECH-012", "ECH-011", "ECH-010"]);
    const find = screen.getByRole("searchbox", { name: "Find a sample" });
    await user.type(find, "oranger");
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain("ECH-011");
    await user.clear(find);
    await user.type(find, "kedougou");
    expect(names()).toHaveLength(1);
    expect(names()[0]).toContain("Beurre de karité brut");
    await user.clear(find);
    await user.type(find, "ech-010");
    expect(names()[0]).toContain("Tensioactif APG");
    await user.clear(find);
    await user.type(find, "zzz");
    expect(screen.getByText("No sample matches.")).toBeInTheDocument();
  });

  it("is registered with a name and a quantity, then waits for the lab manager", async () => {
    const { user, router } = await renderApp("/raw/samples", { user: "chem" });
    await user.click(await screen.findByRole("link", { name: "New lab sample" }));
    expect(await screen.findByRole("heading", { name: "New lab sample" })).toBeInTheDocument();
    // the system fills in the number and the person
    expect(screen.getByText("ECH-014")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Register the sample/ }));
    expect(screen.getByText("Write the name of the material")).toBeInTheDocument();
    expect(screen.getByText("Enter the quantity as a number")).toBeInTheDocument();
    expect(screen.getByLabelText("Material name")).toHaveFocus();
    expect(await samples()).toHaveLength(4);

    await user.type(screen.getByLabelText("Material name"), "Huile de baobab");
    await user.type(screen.getByLabelText("Quantity"), "0,5");
    await user.selectOptions(screen.getByRole("combobox", { name: "Unit" }), "L");
    await user.click(screen.getByRole("radio", { name: "New product" }));
    await user.click(screen.getByRole("button", { name: /Register the sample/ }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/samples/ECH-014"));
    expect(await screen.findByRole("heading", { name: "Huile de baobab" })).toBeInTheDocument();
    expect((await samples())[0]).toMatchObject({ id: "ECH-014", name: "Huile de baobab", qty: "0,5", unit: "L", source: "", purpose: "new", registeredBy: "A. Diop" });
    expect(await screen.findByText("Waiting for the lab manager")).toBeInTheDocument();
    expect(names()[0]).toContain("Huile de baobab");
  });

  it("shows what was entered and the product file that uses it; the lab changes the purpose and the note", async () => {
    const { user } = await renderApp("/raw/samples/ECH-012", { user: "dep" });
    expect(await screen.findByRole("heading", { name: "Beurre de karité brut" })).toBeInTheDocument();
    expect(screen.getAllByText("Coopérative de Kédougou").length).toBeGreaterThan(0);
    // the tests are open; what was entered is one click away
    await user.click(screen.getByRole("button", { name: "Details" }));
    expect((await screen.findAllByText("A. Diop")).length).toBeGreaterThan(0);
    expect(await screen.findByRole("link", { name: /Gel douche au karité/ })).toHaveAttribute("href", "/new/PRJ-007");
    expect(screen.getByRole("radio", { name: "New product" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "Kept for later" }));
    await waitFor(async () => expect((await samples()).find((s) => s.id === "ECH-012")!.purpose).toBe("later"));
    const note = screen.getByLabelText(/^Note/);
    await user.clear(note);
    await user.type(note, "Stock épuisé.");
    await user.tab();
    await waitFor(async () => expect((await samples()).find((s) => s.id === "ECH-012")!.obs).toBe("Stock épuisé."));
  });

  it("is sent by the lab manager to the tests he picks, or kept in the library", async () => {
    const { user } = await renderApp("/raw/samples/ECH-013", { user: "mgr" });
    expect(await screen.findByText("What should happen to this sample?")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /Test it/ }));
    await user.click(screen.getByRole("button", { name: /Send to distribution/ }));
    expect(await screen.findByText("Add at least one test")).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Add tests by typing/), "pH 5 - 7{Enter}");
    await user.click(screen.getByRole("switch", { name: "Stability test" }));
    await user.click(screen.getByRole("button", { name: /Send to distribution/ }));
    expect(await screen.findByText("ECH-013 sent to distribution")).toBeInTheDocument();
    expect((await samples()).find((s) => s.id === "ECH-013")).toMatchObject({ tests: [{ name: "pH", min: 5, max: 7 }], trials: { prod: false, stab: true }, triage: { way: "test" } });

    // the other way: in the library, and still possible to test
    await user.click(screen.getByRole("radio", { name: "Library" }));
    expect(names()).toHaveLength(1);
    await user.click(screen.getByRole("link", { name: /Tensioactif APG/ }));
    expect(await screen.findByRole("button", { name: "Send for testing" })).toBeInTheDocument();
  });

  it("once approved, says which material it became", async () => {
    await renderApp("/raw/samples/ECH-011", { user: "mgr" });
    expect(await screen.findByRole("heading", { name: "Sample approved" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /MP-0211/ })).toHaveAttribute("href", "/raw/materials/neroli");
    // the warehouse has no part in it
    expect(screen.queryByText(/^Warehouse ·/)).not.toBeInTheDocument();
  });

  it("carries the mark of what the lab has not confirmed, with its question: on the list, the form and the open sample", async () => {
    const form = await renderApp("/raw/samples/new", { user: "mgr" });
    await screen.findByRole("heading", { name: "New lab sample" });
    // one beside the list, one on the form
    expect(screen.getAllByRole("button", { name: /Q-95/ })).toHaveLength(2);
    form.unmount();
    await renderApp("/raw/samples/ECH-013", { user: "mgr" });
    await screen.findByText("What should happen to this sample?");
    expect(screen.getAllByRole("button", { name: /Q-95/ })).toHaveLength(2);
  });
});

describe("a lab sample in a new-product file", () => {
  it("shows beside the materials of the catalogue for the lab, and leads to the sample", async () => {
    await renderApp("/new/PRJ-007", { user: "chem" });
    expect(await screen.findByRole("link", { name: /Beurre de karité brut/ })).toHaveAttribute("href", "/raw/samples/ECH-012");
  });

  it("stays out of sight for the warehouse and the quality officer, who have no part in lab samples", async () => {
    for (const user of ["wh", "qc"] as const) {
      const view = await renderApp("/new/PRJ-007", { user });
      await screen.findByRole("link", { name: /Glycérine végétale/ });
      expect(screen.queryByRole("link", { name: /Beurre de karité brut/ })).not.toBeInTheDocument();
      view.unmount();
    }
  });
});
