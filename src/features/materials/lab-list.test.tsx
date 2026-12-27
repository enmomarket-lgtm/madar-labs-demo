/* The screens beside the lab's own list: what the list says is shown, and nothing invented is offered with it. */
import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { NOT_KEPT, showDataset } from "@/api/dataset";
import type { RegisterInput } from "@/api/lab-api";
import { PEOPLE } from "@/api/seed";
import { renderApp } from "@/test/render";

// as the program is when it was opened on the lab's list
vi.mock("@/api/dataset", () => ({ dataset: "lab", invented: false, showDataset: vi.fn(), NOT_KEPT: "madar-labs-not-kept" }));

const LACKS = "Not ready: add its tests";

describe("beside the lab's own list", () => {
  it("opens on the lab's 62 materials; one of them says what it is used in and that its tests are still to be entered", async () => {
    await renderApp("/raw/materials/lab-001", { user: "mgr" });
    expect(await screen.findByRole("heading", { name: "Acide sulfonique LABSA 96%" })).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Materials" })).getAllByRole("link")).toHaveLength(62);
    expect(screen.getByText("Used in").nextElementSibling).toHaveTextContent("Détergent poudre");
    expect(within(screen.getByRole("heading", { name: "Acide sulfonique LABSA 96%" }).closest("header")!).getByText(LACKS)).toBeInTheDocument();
    // nothing of the invented story is here
    expect(await api.listReceipts(PEOPLE.mgr)).toEqual([]);
    expect(screen.queryByText(/Glycérine végétale/)).not.toBeInTheDocument();
  });

  it("the screen does not call the lab's list simulated: it says where what is entered is kept", async () => {
    await renderApp("/raw/materials", { user: "mgr" });
    expect((await screen.findAllByText("Trial · kept in this browser only")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Demo · simulated data")).not.toBeInTheDocument();
  });

  it("the picture of an Excel file of standards is not offered", async () => {
    await renderApp("/raw/materials", { user: "mgr" });
    expect(await screen.findByRole("button", { name: "New material" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Import/ })).not.toBeInTheDocument();
  });

  it("nor is the picture of Purchasing's weekly file", async () => {
    await renderApp("/raw/expected", { user: "wh" });
    expect(await screen.findByRole("heading", { name: "Expected deliveries" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load the weekly list" })).not.toBeInTheDocument();
    // and an empty list is not called a list where everything has arrived
    expect(await screen.findByText("No weekly list has been loaded")).toBeInTheDocument();
  });

  it("the person's menu says which data is shown, and leads to the other", async () => {
    const { user } = await renderApp("/", { user: "mgr" });
    await user.click(screen.getByTitle("Switch demo user"));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByRole("menuitemradio", { name: "The lab’s own list of materials" })).toBeChecked();
    // the one already shown does nothing
    await user.click(within(menu).getByRole("menuitemradio", { name: "The lab’s own list of materials" }));
    expect(showDataset).not.toHaveBeenCalled();
    await user.click(screen.getByTitle("Switch demo user"));
    await user.click(within(await screen.findByRole("menu")).getByRole("menuitemradio", { name: "Invented demo data" }));
    expect(showDataset).toHaveBeenCalledWith("demo");
  });

  it("a delivery registered under the name of a listed material leads the lab manager to that material, not to a second one", async () => {
    const { user, router } = await renderApp("/raw/work", { user: "mgr" });
    // as the warehouse types it: no capital, no accent
    const r = await api.registerReceipt(PEOPLE.wh, { materialId: "", supplierId: "", name: "glycerine", details: "", supplier: "Manuchar", trade: "", maker: "", origin: "", qty: "1 000", unit: "kg", order: "", prodDate: "", expDate: "", obs: "", coa: "", application: "" } as RegisterInput);
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-lab-v1" })); });
    await act(() => router.navigate(`/raw/work/${r.id}`));
    expect(await screen.findByRole("heading", { name: "Give this material a code" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create the material" })).not.toBeInTheDocument();
    expect(screen.getByText("MP-023 is already in the list of materials, but its tests are not complete. Add its tests and their limits, then come back here.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Finish the material" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/materials/lab-023"));
    expect(await api.listMaterials()).toHaveLength(62);
  });

  it("the warehouse is shown the number its first delivery will get", async () => {
    const { user } = await renderApp("/raw/work/new", { user: "wh" });
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "glycerine");
    await user.click(screen.getByRole("button", { name: "Register it without a code" }));
    expect(await screen.findByText("R-0001")).toBeInTheDocument();
    // what was typed is the whole name of a listed material, capitals and accents apart: the list's own spelling is kept
    expect(screen.getByDisplayValue("Glycérine")).toBeInTheDocument();
  });

  it("letters found inside another material's name do not put that material's name on the delivery", async () => {
    const { user } = await renderApp("/raw/work/new", { user: "wh" });
    // calcium carbonate arrives; the list holds "Hypochlorite de calcium"
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "calcium");
    await user.click(screen.getByRole("button", { name: "Register it without a code" }));
    expect(await screen.findByDisplayValue("calcium")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Hypochlorite de calcium")).not.toBeInTheDocument();
  });

  it("the search finds any material of the list, not only the first twenty", async () => {
    const { user } = await renderApp("/raw/materials", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Search receipts, materials, actions" }));
    await user.type(await screen.findByPlaceholderText("Search a receipt, lot, material or action"), "glycerine");
    const found = await screen.findByRole("option", { name: /Glycérine/ });
    expect(found).toHaveTextContent("MP-023");
  });

  it("tells the person when the browser is not keeping what they enter", async () => {
    await renderApp("/raw/materials", { user: "mgr" });
    await screen.findByRole("button", { name: "New material" });
    act(() => { window.dispatchEvent(new Event(NOT_KEPT)); });
    expect(await screen.findByText("This browser is not keeping what you enter. It will be gone when the page is closed.")).toBeInTheDocument();
  });
});
