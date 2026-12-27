/* The screens beside the lab's own list: what the list says is shown, and nothing invented is offered with it. */
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { showDataset } from "@/api/dataset";
import { PEOPLE } from "@/api/seed";
import { renderApp } from "@/test/render";

// as the program is when it was opened on the lab's list
vi.mock("@/api/dataset", () => ({ dataset: "lab", invented: false, showDataset: vi.fn() }));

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
});
