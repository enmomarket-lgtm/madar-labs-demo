/* A page that breaks, or cannot be loaded, says so in the program's own words and offers a way on. Found before the lab's own trial, 26 December. */
import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorScreen } from "@/app/error-screen";
import { Providers } from "@/app/providers";
import { renderApp } from "@/test/render";
import "@/i18n";

// the reports page stands for any page with a fault in it
vi.mock("@/features/reports/reports-page", () => ({ ReportsPage: () => { throw new Error("a fault in the page"); } }));

const Broken = ({ error }: { error: Error }): never => { throw error; };
const alone = (error: Error, lang = "en") => {
  localStorage.setItem("madar-labs-prefs-v1", JSON.stringify({ userId: "chem", lang, theme: "light" }));
  const router = createMemoryRouter([{ path: "/", element: <Broken error={error} />, errorElement: <ErrorScreen whole /> }]);
  return render(<Providers><RouterProvider router={router} /></Providers>);
};

describe("a page that cannot be shown", () => {
  // React reports every fault it catches; here they are the point of the test
  beforeEach(() => { vi.spyOn(console, "error").mockImplementation(() => undefined); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("says so in its own place, with a way to reload, and the menu stays", async () => {
    await renderApp("/raw/reports", { user: "mgr" });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This page stopped working");
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(screen.queryByText(/Unexpected Application Error/)).not.toBeInTheDocument();
    expect(screen.queryByText(/a fault in the page/)).not.toBeInTheDocument();
    // the person can go on elsewhere
    expect(screen.getAllByRole("link", { name: /Archive/ }).length).toBeGreaterThan(0);
  });

  it("tells a page that could not be fetched from one that broke: the site was updated, or the connection dropped", async () => {
    alone(new TypeError("Failed to fetch dynamically imported module: https://example.test/assets/archive-page-abc.js"));
    expect(await screen.findByRole("alert")).toHaveTextContent("This page could not be loaded");
    expect(screen.getByRole("alert")).toHaveTextContent(/updated while this window was open/);
  });

  it("speaks the person's language", async () => {
    alone(new Error("x"), "ar");
    expect(await screen.findByRole("alert")).toHaveTextContent("توقفت هذه الصفحة عن العمل");
    expect(screen.getByRole("button", { name: "إعادة التحميل" })).toBeInTheDocument();
  });

  it("opens even when the kept preferences are damaged", async () => {
    localStorage.setItem("madar-labs-prefs-v1", "null");
    const router = createMemoryRouter([{ path: "/", element: <p>home</p> }]);
    render(<Providers><RouterProvider router={router} /></Providers>);
    expect(await screen.findByText("home")).toBeInTheDocument();
  });
});
