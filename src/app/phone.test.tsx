/* The phone layout: what waits comes first on the home screen, and an open receipt has three tabs. */
import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import { renderApp } from "@/test/render";

// every "narrower than …" question is answered with yes, as on a phone, until the phone is turned on its side
let narrow = true;
const watching = new Set<() => void>();
const media = (query: string) => ({
  get matches() { return narrow && query.includes("width <"); }, media: query, onchange: null,
  addEventListener: (_: string, fn: () => void) => watching.add(fn), removeEventListener: (_: string, fn: () => void) => watching.delete(fn),
  addListener() {}, removeListener() {}, dispatchEvent: () => false,
});
const turnToWide = () => act(() => { narrow = false; watching.forEach((fn) => fn()); });
beforeEach(() => { narrow = true; watching.clear(); vi.spyOn(window, "matchMedia").mockImplementation(media as unknown as typeof window.matchMedia); });
afterEach(() => { vi.restoreAllMocks(); });

describe("home on a phone", () => {
  it("leads with the first thing that waits for the chemist, with one button that opens it", async () => {
    await renderApp("/");
    const next = await screen.findByRole("link", { name: /Next for you.*Glycérine végétale 99,5 %.*Continue/s });
    expect(next).toHaveAttribute("href", "/raw/work/R-0410");
    expect(within(next).getByText("In analysis")).toBeInTheDocument();
    // the three systems are still one tap away, with their counts
    expect(screen.getByRole("link", { name: /Raw materials.*4 waiting for you/s })).toHaveAttribute("href", "/raw/work");
    expect(screen.getByRole("link", { name: /Existing products/ })).toHaveAttribute("href", "/existing");
    expect(screen.getByRole("link", { name: /New products/ })).toHaveAttribute("href", "/new");
    // and the pages are at the bottom here too
    expect(within(screen.getByRole("navigation", { name: "Main" })).getByRole("link", { name: /My work/ })).toHaveAttribute("href", "/raw/work");
  });

  it("offers the manager the receipt that needs a decision", async () => {
    await renderApp("/", { user: "mgr" });
    const next = await screen.findByRole("link", { name: /Next for you.*Acide citrique monohydraté.*Open/s });
    expect(next).toHaveAttribute("href", "/raw/work/R-0411");
    expect(within(next).getByText("Needs decision")).toBeInTheDocument();
  });

  it("moves on to the next sample once one is finished", async () => {
    await renderApp("/");
    await screen.findByRole("link", { name: /Next for you.*Glycérine végétale/s });
    // the chemist finishes the oldest sample: it now waits for the approval
    for (const [test, value] of [["asp", "ok"], ["pur", "99.8"], ["dens", "1.262"], ["ph", "6.5"]]) await api.setResult(PEOPLE.chem, "R-0410", test, "lab", value);
    window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v4" }));
    const next = await screen.findByRole("link", { name: /Next for you.*Sodium lauryl éther sulfate/s });
    expect(next).toHaveAttribute("href", "/raw/work/R-0412");
    expect(screen.queryByRole("link", { name: /Next for you.*Glycérine végétale/s })).not.toBeInTheDocument();
  });

  it("shows no such card to the warehouse, for which nothing waits", async () => {
    await renderApp("/", { user: "wh" });
    expect(await screen.findByRole("link", { name: /Raw materials.*Nothing waiting for you/s })).toBeInTheDocument();
    expect(screen.queryByText("Next for you")).not.toBeInTheDocument();
  });
});

describe("the frame on a phone", () => {
  it("keeps three buttons in the top bar: language and theme are in the person's menu", async () => {
    const { user } = await renderApp("/raw/work");
    const bar = await screen.findByRole("banner");
    expect(within(bar).getAllByRole("button")).toHaveLength(3);
    expect(within(bar).queryByRole("button", { name: "Language" })).not.toBeInTheDocument();
    await user.click(within(bar).getByTitle("Switch demo user"));
    await user.click(await screen.findByRole("menuitemradio", { name: "Français" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Matières premières" })).toBeInTheDocument();
  });

  it("does not open a receipt by itself: the list comes first", async () => {
    const { router } = await renderApp("/raw/work");
    expect(await screen.findByRole("list", { name: "Receipts in this list" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/raw/work");
  });
});

describe("lab samples on a phone", () => {
  it("are one of the tabs under the thumb: five for a chemist, six for the lab manager; the warehouse has the expected deliveries instead", async () => {
    const tabs = () => within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link").map((a) => a.textContent).filter(Boolean); // the round "+" has no words
    const chem = await renderApp("/raw/work", { user: "chem" });
    await screen.findByRole("link", { name: "Lab samples" });
    expect(tabs()).toEqual(["Home", expect.stringContaining("My work"), "Lab samples", "Reports", "Archive"]);
    chem.unmount();
    const mgr = await renderApp("/raw/work", { user: "mgr" });
    await screen.findByRole("link", { name: "Lab samples" });
    expect(tabs()).toHaveLength(6);
    mgr.unmount();
    await renderApp("/raw/work", { user: "wh" });
    await screen.findByRole("link", { name: /My work/ });
    // the archive is the lab's own
    expect(tabs()).toEqual(["Home", expect.stringContaining("My work"), "Expected", "Reports"]);
  });

  it("a sample entered on a phone opens once it is saved, and the way back leads to the list", async () => {
    const { user, router } = await renderApp("/raw/samples", { user: "chem" });
    await user.click(await screen.findByRole("link", { name: "New lab sample" }));
    await user.type(await screen.findByLabelText("Material name"), "Argile blanche");
    await user.type(screen.getByLabelText("Quantity"), "200");
    await user.click(screen.getByRole("button", { name: /Register the sample/ }));
    expect(await screen.findByRole("heading", { name: "Argile blanche" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/raw/samples/ECH-014");
    expect(screen.getByRole("link", { name: "Back to the list" })).toHaveAttribute("href", "/raw/samples");
  });
});

describe("an open receipt on a phone", () => {
  it("says the stage in one line and keeps what was typed while the other tabs are read", async () => {
    const { user } = await renderApp("/raw/work/R-0415", { user: "qc" });
    const progress = await screen.findByRole("group", { name: "Receipt progress" });
    expect(progress).toHaveTextContent("Quality check");
    expect(progress).toHaveTextContent("Stage 2 of 6");
    // the details are a tab, not a side panel
    expect(screen.queryByRole("button", { name: "Details" })).not.toBeInTheDocument();

    const remarks = screen.getByLabelText(/Remarks/);
    await user.type(remarks, "Two drums dented");
    await user.click(screen.getByRole("radio", { name: "Details" }));
    expect(remarks).not.toBeVisible();
    expect(screen.getByText("Lot")).toBeInTheDocument();
    expect(screen.queryByText("Receipt registered")).not.toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Log" }));
    expect(screen.getByText("Receipt registered")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "This step" }));
    expect(remarks).toBeVisible();
    expect(remarks).toHaveValue("Two drums dented");
  });

  it("keeps what was typed when the phone is turned on its side and the desk layout takes over", async () => {
    const { user } = await renderApp("/raw/work/R-0415", { user: "qc" });
    await user.type(await screen.findByLabelText(/Remarks/), "Two drums dented");
    await user.click(within(screen.getByRole("radiogroup", { name: "Is the packaging sound?" })).getByText("No"));
    turnToWide();
    // the desk layout: the details are behind a button again, and the step is as it was left
    expect(await screen.findByRole("button", { name: "Details" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Remarks/)).toHaveValue("Two drums dented");
    await waitFor(() => expect(within(screen.getByRole("radiogroup", { name: "Is the packaging sound?" })).getByRole("radio", { name: "No" })).toBeChecked());
  });

  it("names the first tab after what it holds: the tests for the chemist, the result once closed", async () => {
    await renderApp("/raw/work/R-0412");
    expect(await screen.findByRole("radio", { name: "Tests" })).toBeChecked();
    expect(screen.getByRole("group", { name: "Receipt progress" })).toHaveTextContent("3 / 7");
  });

  it("names it the result once the receipt is closed, and leaves the report to the button at the bottom", async () => {
    await renderApp("/raw/work/R-0408", { user: "mgr" });
    expect(await screen.findByRole("radio", { name: "Result" })).toBeChecked();
    expect(screen.getByRole("group", { name: "Receipt progress" })).toHaveTextContent("Stage 7 of 7");
    expect(screen.getAllByRole("button", { name: /report/i })).toHaveLength(1);
  });
});
