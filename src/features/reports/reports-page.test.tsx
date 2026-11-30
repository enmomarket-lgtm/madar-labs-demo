import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { evaluate } from "@/domain/rules";
import { renderApp } from "@/test/render";

/** The number under one of the four headings, with its note. */
const figure = async (label: string) => (await screen.findByText(label, { selector: "dt" })).parentElement!;

describe("reports", () => {
  // The demo data is told relative to "now": a fixed afternoon keeps every count the same on any day.
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(2026, 10, 29, 14, 0, 0)); });
  afterEach(() => { vi.useRealTimers(); });

  it("counts received, inspected, conforming and non-conforming for the month, as in the design prototype", async () => {
    await renderApp("/raw/reports?period=month", { user: "mgr" });
    expect(await screen.findByRole("heading", { name: "Last 30 days" })).toBeInTheDocument();
    expect(await figure("Received")).toHaveTextContent(/^Received38/);
    expect(await figure("Received")).toHaveTextContent("6 still open");
    expect(await figure("Inspected")).toHaveTextContent(/^Inspected32$/);
    expect(await figure("Conforming")).toHaveTextContent("2372 % of inspected");
    expect(await figure("Non-conforming")).toHaveTextContent("928 % of inspected");
  });

  it("matches the receipts themselves over the year", async () => {
    await renderApp("/raw/reports?period=year", { user: "mgr" });
    await screen.findByRole("heading", { name: "Last 12 months" });
    const states = (await api.listReceipts()).map((r) => evaluate(r).state);
    const ok = states.filter((s) => s === "accepted").length, nc = states.filter((s) => s === "rejected" || s === "concession" || s === "decision").length;
    expect(states).toHaveLength(50);
    expect(await figure("Received")).toHaveTextContent(new RegExp(`^Received50${50 - ok - nc} still open$`));
    expect(await figure("Inspected")).toHaveTextContent(new RegExp(`^Inspected${ok + nc}$`));
    expect(await figure("Conforming")).toHaveTextContent(new RegExp(`^Conforming${ok}\\d+ % of inspected$`));
    expect(await figure("Non-conforming")).toHaveTextContent(new RegExp(`^Non-conforming${nc}\\d+ % of inspected$`));
  });

  it("changes the period and keeps it in the address", async () => {
    const { user, router } = await renderApp("/raw/reports", { user: "mgr" });
    expect(await screen.findByRole("heading", { name: "Last 7 days" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Week" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Today" }));
    expect(await screen.findByRole("heading", { name: "Today" })).toBeInTheDocument();
    // six deliveries this morning: five still on their way, one failed a test
    expect(await figure("Received")).toHaveTextContent(/^Received65 still open$/);
    expect(await figure("Non-conforming")).toHaveTextContent(/^Non-conforming1100 % of inspected$/);
    expect(router.state.location.search).toBe("?period=day");
  });

  it("gives the weekly chart as a table with the same figures", async () => {
    const { user } = await renderApp("/raw/reports", { user: "mgr" });
    const chart = await screen.findByRole("group", { name: /Receipts per week for the last 8 weeks/ });
    const columns = within(chart).getAllByRole("button");
    expect(columns).toHaveLength(8);
    // the week of Monday 23 November is the one we are in
    expect(columns[7]).toHaveAccessibleName(/^Week of 23\/11: \d+ \(Conforming \d+, Non-conforming \d+, Still open 6\)$/);

    await user.click(screen.getByRole("button", { name: "Table view" }));
    const table = screen.getByRole("table", { name: "Receipts by week · last 8 weeks" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(8);
    const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => Number(c.textContent));
    rows.forEach((row, i) => expect(columns[i].getAttribute("aria-label")).toMatch(new RegExp(`Conforming ${cells(row)[0]}, Non-conforming ${cells(row)[1]}, Still open ${cells(row)[2]}\\)$`)));
    const since = new Date(2026, 9, 5).getTime(); // Monday, seven weeks before this one
    const inChart = (await api.listReceipts()).filter((r) => r.createdAt >= since).length;
    expect(rows.flatMap(cells).reduce((a, b) => a + b, 0)).toBe(inChart);
    expect(screen.getByRole("button", { name: "Chart view" })).toBeInTheDocument();
  });

  it("lists the non-conformities and opens the report of one", async () => {
    const { user } = await renderApp("/raw/reports?period=day", { user: "mgr" });
    const row = (await screen.findByText("Acide citrique monohydraté")).closest("tr")!;
    expect(within(row).getByText("Humidité")).toBeInTheDocument();
    expect(within(row).getByText("Needs decision")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "Open the report for R-0411" }));
    const dialog = await screen.findByRole("dialog", { name: "Non-conformity report" });
    // the sheet follows a short "preparing" wait
    expect(await within(dialog).findByText("RAPPORT DE NON-CONFORMITÉ")).toBeInTheDocument();
    expect(within(dialog).getByText("SI-2609-07")).toBeInTheDocument();
    expect(within(dialog).getByText(/Non conforme\. En attente de décision/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Print or save as PDF" }));
    expect(await screen.findByText("Simulated: the product will print this page.")).toBeInTheDocument();
  });

  it("gives the warehouse the counts and the decision, not the failed tests or the report", async () => {
    await renderApp("/raw/reports?period=day", { user: "wh" });
    const row = (await screen.findByText("Acide citrique monohydraté")).closest("tr")!;
    expect(within(row).getByText("Needs decision")).toBeInTheDocument();
    expect(await figure("Non-conforming")).toHaveTextContent(/^Non-conforming1/);
    expect(screen.queryByText("Humidité")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Outside the standard" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Open the report/ })).not.toBeInTheDocument();
  });
});
