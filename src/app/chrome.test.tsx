import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderApp } from "@/test/render";

// The top-bar search opens a command palette. It once threw "Cannot read properties of undefined
// (reading 'subscribe')" because its children were not wrapped in cmdk's <Command> provider, which
// crashed the whole route to the router's error page. This guards that the palette opens.
describe("the search command palette", () => {
  it("opens without crashing and shows its input and actions", async () => {
    const { user } = await renderApp("/raw/work", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Search receipts, materials, actions" }));
    expect(await screen.findByPlaceholderText("Search a receipt, lot, material or action")).toBeInTheDocument();
    expect(screen.getByText("Go to Home")).toBeInTheDocument();
    // no router error boundary took over the page
    expect(screen.queryByText(/Unexpected Application Error/i)).not.toBeInTheDocument();
  });

  it("finds a receipt by its lot and opens it", async () => {
    const { user, router } = await renderApp("/raw/work", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Search receipts, materials, actions" }));
    await user.type(await screen.findByPlaceholderText("Search a receipt, lot, material or action"), "R-0410");
    const hit = await screen.findByText(/R-0410/);
    await user.click(hit);
    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/work/R-0410"));
  });
});
