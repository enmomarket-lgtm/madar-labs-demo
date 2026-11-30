import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderApp } from "@/test/render";

const rowOf = (text: string | RegExp) => screen.getByText(text).closest("tr")!;

describe("archive", () => {
  it("lists the records of the three systems in one table", async () => {
    await renderApp("/archive?state=open", { user: "mgr" });
    // six receipts on their way, one development file, one new-product file
    expect(await screen.findByText(/8 records · Showing 8 of 8/)).toBeInTheDocument();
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
    expect(await screen.findByText(/55 records · Showing 12 of 55/)).toBeInTheDocument();
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("R-0415");
    expect(screen.getByRole("columnheader", { name: "Date" })).toHaveAttribute("aria-sort", "descending");
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(screen.getByText(/Showing 24 of 55/)).toBeInTheDocument();
  });

  it("narrows to one system and keeps the choice in the address", async () => {
    const { user, router } = await renderApp("/archive", { user: "mgr" });
    await screen.findByText(/55 records/);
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
    await screen.findByText(/55 records/);
    await user.type(screen.getByRole("searchbox", { name: "Search the archive" }), "si-2609-07");
    expect(await screen.findByText(/1 record ·/)).toBeInTheDocument();
    expect(within(rowOf("R-0411")).getByText("Acide citrique monohydraté")).toBeInTheDocument();
    expect(router.state.location.search).toBe("?q=si-2609-07");
  });

  it("reads the filters from the address and sorts on a column", async () => {
    const { user, router } = await renderApp("/archive?module=raw&state=open&sort=num&dir=asc", { user: "mgr" });
    expect(await screen.findByText(/6 records/)).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Raw materials" })).toBeChecked();
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("R-0409");
    await user.click(screen.getByRole("button", { name: "Receipt" }));
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("R-0415");
    expect(router.state.location.search).toContain("dir=desc");
  });

  it("applies, saves and removes saved filters in this browser", async () => {
    const { user } = await renderApp("/archive", { user: "mgr" });
    await screen.findByText(/55 records/);
    await user.click(screen.getByRole("button", { name: "Waiting for a decision" }));
    // one receipt with a failing result and one new-product file wait for the manager
    expect(await screen.findByText(/2 records/)).toBeInTheDocument();
    expect(screen.getByText("R-0411")).toBeInTheDocument();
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
    expect(await screen.findByText(/55 records/)).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
  });

  it("labels the export as simulated", async () => {
    const { user } = await renderApp("/archive?module=existing", { user: "mgr" });
    await screen.findByText(/2 records/);
    await user.click(screen.getByRole("button", { name: "Export to Excel" }));
    expect(await screen.findByText("Simulated: the product will download a file with these 2 rows.")).toBeInTheDocument();
  });

  it("shows the warehouse the decision, never a test result", async () => {
    await renderApp("/archive?q=R-0411", { user: "wh" });
    expect(await screen.findByText(/1 record ·/)).toBeInTheDocument();
    expect(within(rowOf("R-0411")).getByText("Needs decision")).toBeInTheDocument();
    expect(screen.queryByText(/Humidité/)).not.toBeInTheDocument();
  });
});
