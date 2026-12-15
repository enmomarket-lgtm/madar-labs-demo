import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderApp } from "@/test/render";

describe("home", () => {
  it("shows one tile per system and what waits for the chemist", async () => {
    await renderApp("/");
    expect(await screen.findByRole("link", { name: /Raw materials.*3 waiting for you/s })).toHaveAttribute("href", "/raw/work");
    expect(screen.getByRole("link", { name: /Existing products/ })).toHaveAttribute("href", "/existing");
    expect(screen.getByRole("link", { name: /New products/ })).toHaveAttribute("href", "/new");
    expect(screen.getByText(/simulated data/i)).toBeInTheDocument();
  });

  it("counts nothing for the warehouse, which only registers", async () => {
    await renderApp("/", { user: "wh" });
    expect(await screen.findByRole("link", { name: /Raw materials.*Nothing waiting for you/s })).toBeInTheDocument();
  });

  it("keeps formulas and new-product files inside the lab", async () => {
    for (const who of ["wh", "qc", "pur"] as const) {
      const { unmount } = await renderApp("/", { user: who });
      expect(await screen.findByRole("link", { name: /Raw materials/ })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Existing products/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /New products/ })).not.toBeInTheDocument();
      unmount();
    }
    // an old link leads home
    const { router } = await renderApp("/existing", { user: "qc" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });
});
