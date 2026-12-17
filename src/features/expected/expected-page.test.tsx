import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import { renderApp } from "@/test/render";

const orders = () => within(screen.getByRole("table")).getAllByRole("row").slice(1).map((row) => /BC-\d+/.exec(row.textContent ?? "")?.[0]);

describe("expected deliveries", () => {
  it("lists what has not arrived, oldest first, and says what is late", async () => {
    const { user } = await renderApp("/raw/expected", { user: "wh" });
    await screen.findByText("BC-1184");
    expect(orders()).toEqual(["BC-1184", "BC-1199", "BC-1201"]);
    expect(within(screen.getByText("BC-1184").closest("tr")!).getByText("Late")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /^Arrived/ }));
    expect(orders()).toHaveLength(4);
    expect(screen.queryByText("BC-1184")).not.toBeInTheDocument();
  });

  it("registering an arrival starts from the line and ticks it off by itself", async () => {
    const { user } = await renderApp("/raw/expected", { user: "wh" });
    await user.click(await screen.findByRole("button", { name: /Register arrival: .*BC-1199/ }));
    expect(await screen.findByText(/It will be ticked off the list/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Order number/)).toHaveValue("BC-1199");
    expect(screen.getByLabelText("Quantity")).not.toHaveValue("");
    await user.click(screen.getByRole("button", { name: /Register · send to the quality check/ }));
    await waitFor(async () => expect((await api.listExpected(PEOPLE.wh)).find((x) => x.order === "BC-1199")!.arrived?.delivery).toBe("R-0418"));
    await user.click(await screen.findByRole("link", { name: "Expected deliveries" }));
    await waitFor(() => expect(orders()).toEqual(["BC-1184", "BC-1201"]));
  });

  it("loads the weekly list after showing it, marked as simulated, and adds only what is new", async () => {
    const { user } = await renderApp("/raw/expected", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Load the weekly list" }));
    const dialog = await screen.findByRole("dialog", { name: "Weekly list from Excel" });
    expect(within(dialog).getByText(/Simulated preview/)).toBeInTheDocument();
    expect(within(dialog).getAllByText("New")).toHaveLength(3);
    expect(within(dialog).getByText("Already on the list")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Add 3 lines" }));
    expect(await screen.findByText("3 lines added to the list")).toBeInTheDocument();
    await waitFor(() => expect(orders()).toHaveLength(6));
  });

  it("is for whoever registers deliveries", async () => {
    for (const user of ["qc", "dep", "chem"] as const) {
      const view = await renderApp("/raw/expected", { user });
      expect(await screen.findByText("This list is for whoever registers deliveries.")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Expected deliveries" })).not.toBeInTheDocument();
      view.unmount();
    }
  });
});
