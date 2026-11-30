import { screen } from "@testing-library/react";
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
});
