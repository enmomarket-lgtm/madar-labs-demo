import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import { renderApp } from "@/test/render";

const rowOf = (text: string | RegExp) => screen.getByText(text).closest("tr")!;

describe("archive", () => {
  it("names the chemists a sample was given to, and finds a record by where the material is used", async () => {
    const { user } = await renderApp("/archive?module=raw&chemist=S. Fall&state=open", { user: "mgr" });
    // given to two chemists, not taken yet: the filter on either of them finds it
    expect(await screen.findByText("R-0413")).toBeInTheDocument();
    expect(within(rowOf("R-0413")).getByText("A. Diop, S. Fall")).toBeInTheDocument();
    // a chemist who has only been given a sample, and has never taken one, can be chosen in the filter too
    await api.assignSample(PEOPLE.dep, "R-0414", ["N. Kane"]);
    window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v4" }));
    await user.click(screen.getByRole("combobox", { name: "Chemist" }));
    expect(await screen.findByRole("option", { name: "N. Kane" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await user.type(screen.getByRole("searchbox", { name: "Search the archive" }), "mali");
    expect(await screen.findByText(/1 record · Showing 1 of 1/)).toBeInTheDocument();
    expect(screen.getByText("R-0413")).toBeInTheDocument();
  });

  it("says how long records are kept, and marks it as a proposal", async () => {
    await renderApp("/archive", { user: "mgr" });
    expect(await screen.findByText(/kept with no time limit/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Q-94/ })).toBeInTheDocument();
  });

  it("lists the records of the three systems and the lab samples in one table", async () => {
    const { user } = await renderApp("/archive?state=open", { user: "mgr" });
    // ten records of deliveries on their way, two lab samples, one development file, one new-product file
    expect(await screen.findByText(/14 records · Showing 12 of 14/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(within(rowOf("ECH-013")).getByText("Lab samples")).toBeInTheDocument();
    expect(within(rowOf("R-0415")).getByText("Raw materials")).toBeInTheDocument();
    expect(within(rowOf("DEV-014")).getByText("Existing products")).toBeInTheDocument();
    expect(within(rowOf("PRJ-007")).getByText("New products")).toBeInTheDocument();
    // each name opens the record's own page
    expect(screen.getByRole("link", { name: "Parfum citron vert" })).toHaveAttribute("href", "/raw/work/R-0415");
    expect(screen.getByRole("link", { name: "Liquide vaisselle citron" })).toHaveAttribute("href", "/existing/DEV-014");
    expect(screen.getByRole("link", { name: "Gel douche au karité" })).toHaveAttribute("href", "/new/PRJ-007");
  });

  it("shows twelve rows first, newest on top, and more on request", async () => {
    const { user } = await renderApp("/archive", { user: "mgr" });
    expect(await screen.findByText(/63 records · Showing 12 of 63/)).toBeInTheDocument();
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("R-0416");
    expect(screen.getByRole("columnheader", { name: "Date" })).toHaveAttribute("aria-sort", "descending");
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getByText(/Showing 24 of 63/)).toBeInTheDocument();
  });

  it("narrows to one system and keeps the choice in the address", async () => {
    const { user, router } = await renderApp("/archive", { user: "mgr" });
    await screen.findByText(/63 records/);
    await user.click(screen.getByRole("radio", { name: "Existing products" }));
    expect(await screen.findByText(/2 records/)).toBeInTheDocument();
    expect(screen.getByText("DEV-014")).toBeInTheDocument();
    expect(screen.getByText("DEV-013")).toBeInTheDocument();
    expect(screen.queryByText("R-0415")).not.toBeInTheDocument();
    expect(router.state.location.search).toBe("?module=existing");
    // a stage filter appears once a system is chosen
    expect(screen.getByRole("combobox", { name: "Stage" })).toBeInTheDocument();
  });

  it("finds a receipt by its lot number", async () => {
    const { user, router } = await renderApp("/archive", { user: "mgr" });
    await screen.findByText(/63 records/);
    await user.type(screen.getByRole("searchbox", { name: "Search the archive" }), "si-2609-07");
    expect(await screen.findByText(/1 record ·/)).toBeInTheDocument();
    expect(within(rowOf("R-0411")).getByText("Acide citrique monohydraté")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?q=si-2609-07");
  });

  it.each([["BC-1164", "its order number"], ["MP-0031", "the code of its material"], ["CS-L", "the coded name"]])("finds a delivery by %s, %s", async (q) => {
    await renderApp(`/archive?q=${q}`, { user: "mgr" });
    expect((await screen.findAllByText("Carbonate de soude léger")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("R-0409").length).toBeGreaterThan(0);
  });

  it("reads the filters from the address and sorts on a column", async () => {
    const { user, router } = await renderApp("/archive?module=raw&state=open&sort=num&dir=asc", { user: "mgr" });
    expect(await screen.findByText(/10 records/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Raw materials" })).toBeChecked();
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("R-0407");
    await user.click(screen.getByRole("button", { name: "Receipt" }));
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("R-0417-3");
    expect(router.state.location.search).toContain("dir=desc");
  });

  it("applies, saves and removes saved filters in this browser", async () => {
    const { user } = await renderApp("/archive", { user: "mgr" });
    await screen.findByText(/63 records/);
    await user.click(screen.getByRole("button", { name: "Waiting for a decision or approval" }));
    // a failing result, a certificate to approve and a new-product file wait for the manager
    expect(await screen.findByText(/3 records/)).toBeInTheDocument();
    expect(screen.getByText("R-0411")).toBeInTheDocument();
    expect(screen.getByText("R-0417-1")).toBeInTheDocument();
    expect(screen.getByText("PRJ-006")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "New products" }));
    await user.click(screen.getByRole("button", { name: "Save this filter" }));
    expect(await screen.findByText("Filter saved in this browser")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New products" })).toBeInTheDocument();
    expect(localStorage.getItem("madar-labs-archive-filters-v1")).toContain('"module":"new"');

    await user.click(screen.getByRole("button", { name: "Remove saved filter New products" }));
    expect(screen.queryByRole("button", { name: "New products" })).not.toBeInTheDocument();
    expect(localStorage.getItem("madar-labs-archive-filters-v1")).not.toContain('"module":"new"');
  });

  it("says so when nothing matches, and clears the filters", async () => {
    const { user, router } = await renderApp("/archive?q=zzzz", { user: "mgr" });
    expect(await screen.findByRole("heading", { name: "No record matches" })).toBeInTheDocument();
    await user.click(screen.getAllByRole("button", { name: "Clear filters" })[0]);
    expect(await screen.findByText(/63 records/)).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
  });

  it("labels the export as simulated", async () => {
    const { user } = await renderApp("/archive?module=existing", { user: "mgr" });
    await screen.findByText(/2 records/);
    await user.click(screen.getByRole("button", { name: "Export to Excel" }));
    expect(await screen.findByText("Simulated: the product will download a file with these 2 rows.")).toBeInTheDocument();
  });

  it("has a screen for the lab samples, with the same search", async () => {
    const { user } = await renderApp("/archive", { user: "chem" });
    await user.click(await screen.findByRole("radio", { name: "Lab samples" }));
    expect(await screen.findByText(/4 records/)).toBeInTheDocument();
    await user.type(screen.getByRole("searchbox", { name: "Search the archive" }), "karite");
    expect(await screen.findByText(/1 record ·/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Beurre de karité brut" })).toHaveAttribute("href", "/raw/samples/ECH-012");
  });

  it("shows the remarks from production when the supplier is searched", async () => {
    const r = (await api.listReceipts(PEOPLE.mgr)).find((x) => x.id === "R-0408")!;
    const supplier = (await api.listSuppliers()).find((x) => x.id === r.supplierId)!.name;
    await renderApp(`/archive?q=${encodeURIComponent(supplier)}`, { user: "mgr" });
    await screen.findByText(/records? ·/);
    expect(within(rowOf("R-0408")).getByText("Production remark")).toBeInTheDocument();
  });

  it("is for the lab only: the warehouse and the quality officer find no entry and a closed page", async () => {
    for (const user of ["wh", "qc"] as const) {
      const view = await renderApp("/archive?q=R-0411", { user });
      expect(await screen.findByText("Only the lab can open the archive.")).toBeInTheDocument();
      expect(screen.queryByText("R-0411")).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Archive" })).not.toBeInTheDocument();
      view.unmount();
    }
  });
});
