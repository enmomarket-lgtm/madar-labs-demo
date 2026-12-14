import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import { renderApp } from "@/test/render";

const names = () => within(screen.getByRole("list", { name: "Lab samples" })).getAllByRole("link").map((a) => a.textContent ?? "");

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
    expect(names().map((n) => /ECH-\d+/.exec(n)?.[0])).toEqual(["ECH-012", "ECH-011", "ECH-010"]);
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
    expect(screen.getByText("No material matches.")).toBeInTheDocument();
  });

  it("is entered in one step: a name and a quantity are required, the rest is optional", async () => {
    const { user, router } = await renderApp("/raw/samples", { user: "chem" });
    const receipts = (await api.listReceipts()).length;
    await user.click(await screen.findByRole("link", { name: "New lab sample" }));
    expect(await screen.findByRole("heading", { name: "New lab sample" })).toBeInTheDocument();
    // the system fills in the number and the person
    expect(screen.getByText("ECH-013")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Save the sample/ }));
    expect(screen.getByText("Write the name of the material")).toBeInTheDocument();
    expect(screen.getByText("Enter the quantity as a number")).toBeInTheDocument();
    expect(screen.getByLabelText("Material")).toHaveFocus();
    expect(await api.listSamples(PEOPLE.chem)).toHaveLength(3);

    await user.type(screen.getByLabelText("Material"), "Huile de baobab");
    await user.type(screen.getByLabelText("Quantity"), "0,5");
    await user.selectOptions(screen.getByRole("combobox", { name: "Unit" }), "L");
    await user.click(screen.getByRole("radio", { name: "New product" }));
    await user.click(screen.getByRole("button", { name: /Save the sample/ }));

    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/samples/ECH-013"));
    expect(await screen.findByRole("heading", { name: "Huile de baobab" })).toBeInTheDocument();
    expect((await api.listSamples(PEOPLE.chem))[0]).toMatchObject({ id: "ECH-013", name: "Huile de baobab", qty: "0,5", unit: "L", source: "", purpose: "new", by: "A. Diop" });
    // no other step: nothing was registered, and nothing waits for anyone
    expect(await api.listReceipts()).toHaveLength(receipts);
    expect(names()[0]).toContain("Huile de baobab");
  });

  it("shows what was entered and the product file that uses it; the lab changes the purpose and the note", async () => {
    const { user } = await renderApp("/raw/samples/ECH-012", { user: "dep" });
    expect(await screen.findByRole("heading", { name: "Beurre de karité brut" })).toBeInTheDocument();
    expect(screen.getAllByText("Coopérative de Kédougou").length).toBeGreaterThan(0);
    expect(screen.getByText("A. Diop")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Gel douche au karité/ })).toHaveAttribute("href", "/new/PRJ-007");
    expect(screen.getByRole("radio", { name: "New product" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "Kept for later" }));
    await waitFor(async () => expect((await api.listSamples(PEOPLE.chem)).find((s) => s.id === "ECH-012")!.purpose).toBe("later"));
    const note = screen.getByLabelText(/^Note/);
    await user.clear(note);
    await user.type(note, "Stock épuisé.");
    await user.tab();
    await waitFor(async () => expect((await api.listSamples(PEOPLE.chem)).find((s) => s.id === "ECH-012")!.note).toBe("Stock épuisé."));
    // a sample that no file uses says so
    await user.click(screen.getByRole("link", { name: /Tensioactif APG/ }));
    expect(await screen.findByText("Not used in a product file yet.")).toBeInTheDocument();
  });

  it("carries the mark of what the lab has not confirmed, with its question: on the list, the form and the open sample", async () => {
    const form = await renderApp("/raw/samples/new", { user: "mgr" });
    await screen.findByRole("heading", { name: "New lab sample" });
    // one beside the list, one on the form
    expect(screen.getAllByRole("button", { name: /Q-95/ })).toHaveLength(2);
    form.unmount();
    await renderApp("/raw/samples/ECH-011", { user: "chem" });
    await screen.findByRole("heading", { name: "Parfum fleur d'oranger" });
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
