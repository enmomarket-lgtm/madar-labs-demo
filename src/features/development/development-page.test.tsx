import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "@/api/client";
import { renderApp } from "@/test/render";

const totals = () => within(screen.getByRole("row", { name: /^Total/ })).getAllByRole("cell").map((c) => c.textContent);

describe("existing products", () => {
  it("opens the first file and shows its versions side by side, each with its total", async () => {
    const { router } = await renderApp("/existing");
    expect(await screen.findByRole("heading", { name: "Liquide vaisselle citron" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/existing/DEV-014");
    expect(screen.getByText("Early concept")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Liquide vaisselle citron.*3 versions.*In progress/s })).toHaveAttribute("aria-current", "true");

    const table = within(screen.getByRole("region", { name: "Compare versions" }));
    expect(within(table.getAllByRole("row")[0]).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Component, %", "V00", "V01", "V02"]);
    expect(totals()).toEqual(["100", "100", "100"]);
    // V00 and V01 are read only; the chemist types into the latest version
    expect(within(table.getByRole("row", { name: /^SLES 70 %/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["8", "10", ""]);
    expect(table.getByRole("textbox", { name: "SLES 70 %, version V02" })).toHaveValue("11");
  });

  it("flags a total that is not 100 % and does not send the file", async () => {
    const { user } = await renderApp("/existing/DEV-014");
    const sles = await screen.findByRole("textbox", { name: "SLES 70 %, version V02" });
    await user.clear(sles);
    await user.type(sles, "12");
    expect(totals()).toEqual(["100", "100", "101V02 adds up to 101 %. It must be 100 %."]);

    await user.click(screen.getByRole("button", { name: "Send for decision" }));
    expect(screen.getByRole("alert")).toHaveTextContent("V02 adds up to 101 %. It must be 100 %.");
    expect(screen.queryByText("Waiting for the lab manager")).not.toBeInTheDocument();

    // back to 100 %: now the missing test result blocks it
    await user.clear(sles);
    await user.type(sles, "11");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Send for decision" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter every test result for V02");

    await user.type(screen.getByRole("textbox", { name: "Aspect, version V02" }), "Limpide, jaune");
    await user.click(screen.getByRole("button", { name: "Send for decision" }));
    expect(await screen.findByText("Waiting for the lab manager")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "SLES 70 %, version V02" })).not.toBeInTheDocument();
  });

  it("makes a new version as a copy of the latest one, with empty results", async () => {
    const { user } = await renderApp("/existing/DEV-014");
    await user.click(await screen.findByRole("button", { name: "New version from V02" }));
    expect(await screen.findByRole("columnheader", { name: "V03" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "SLES 70 %, version V03" })).toHaveValue("11");
    expect(screen.getByRole("textbox", { name: "pH, version V03" })).toHaveValue("");
    expect(screen.queryByRole("textbox", { name: "SLES 70 %, version V02" })).not.toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "What changes in V03" })).toHaveFocus();
    expect(totals()).toEqual(["100", "100", "100", "100"]);
  });

  it("lets nobody but the chemist change a formula", async () => {
    await renderApp("/existing/DEV-014", { user: "mgr" });
    expect(await screen.findByRole("heading", { name: "Liquide vaisselle citron" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /version V02/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send for decision" })).not.toBeInTheDocument();
    // not waiting for a decision yet, so the manager has nothing to decide
    expect(screen.queryByRole("group", { name: "Manager decision" })).not.toBeInTheDocument();
  });
});

describe("new products", () => {
  it("creates a project from a request, and refuses an empty one", async () => {
    const { user, router } = await renderApp("/new");
    await user.click(await screen.findByRole("button", { name: "New product request" }));
    const dialog = within(await screen.findByRole("dialog", { name: "New product request" }));
    await user.click(dialog.getByRole("button", { name: "Open the project file" }));
    expect(dialog.getAllByRole("alert").map((a) => a.textContent)).toEqual(Array(3).fill("This field is required"));

    await user.type(dialog.getByRole("textbox", { name: "Product name" }), "Lessive liquide bébé");
    await user.type(dialog.getByRole("textbox", { name: "Requesting department" }), "Direction marketing");
    await user.type(dialog.getByRole("textbox", { name: "What is requested" }), "Lessive douce, sans parfum.");
    await user.click(dialog.getByRole("button", { name: "Open the project file" }));

    expect(await screen.findByRole("heading", { name: "Lessive liquide bébé" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/new/PRJ-008");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Lessive liquide bébé.*PRJ-008.*A\. Diop.*In progress/s })).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("No trial yet.")).toBeInTheDocument();
  });

  it("needs a trial before a project goes for decision", async () => {
    const { user } = await renderApp("/new/PRJ-007");
    const trials = () => screen.getAllByRole("row").slice(1).map((r) => r.textContent);
    expect(await screen.findByRole("heading", { name: "Gel douche au karité" })).toBeInTheDocument();
    expect(trials()).toHaveLength(2);
    await user.type(screen.getByRole("textbox", { name: "What was tried" }), "Parfum réduit");
    await user.type(screen.getByRole("textbox", { name: "Result" }), "Stable à 14 jours");
    await user.click(screen.getByRole("button", { name: "Add trial" }));
    await waitFor(() => expect(trials()).toHaveLength(3));
    expect(trials()[2]).toBe("V02Parfum réduitStable à 14 jours");
    expect(screen.getByRole("textbox", { name: "What was tried" })).toHaveValue("");

    await user.click(screen.getByRole("button", { name: "Send for decision" }));
    expect(await screen.findByText("Waiting for the lab manager")).toBeInTheDocument();
  });

  it("stops a project with a reason; the file stays in the list", async () => {
    const { user } = await renderApp("/new/PRJ-007", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Stop this project" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Stop this project" }));
    await user.click(dialog.getByRole("button", { name: "Stop project" }));
    expect(dialog.getByRole("alert")).toHaveTextContent("Write the reason before confirming");

    await user.type(dialog.getByRole("textbox", { name: "Why is it stopped?" }), "Budget reporté.");
    await user.click(dialog.getByRole("button", { name: "Stop project" }));

    expect(await screen.findByRole("link", { name: /Gel douche au karité.*Stopped/s })).toHaveAttribute("aria-current", "true");
    expect(screen.getByText("Budget reporté.")).toBeInTheDocument();
    expect(screen.getByText(/Decided by F\. Haddad/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Stop this project" })).not.toBeInTheDocument());
  });

  it("records the manager's decision; a rejection needs a reason", async () => {
    const { user } = await renderApp("/new/PRJ-006", { user: "mgr" });
    const form = within(await screen.findByRole("group", { name: "Manager decision" }));
    await user.click(form.getByRole("button", { name: "Record decision" }));
    expect(form.getByRole("alert")).toHaveTextContent("Choose a decision");

    await user.click(form.getByRole("radio", { name: /Reject/ }));
    await user.click(form.getByRole("button", { name: "Record decision" }));
    expect(form.getByRole("alert")).toHaveTextContent("Write the reason before confirming");

    await user.type(form.getByRole("textbox", { name: "Reason" }), "Trop proche d'un produit existant.");
    await user.click(form.getByRole("button", { name: "Record decision" }));
    expect(await screen.findByRole("link", { name: /Nettoyant sol au pin.*Rejected/s })).toBeInTheDocument();
    expect(screen.getByText("Trop proche d'un produit existant.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Manager decision" })).not.toBeInTheDocument();
  });

  it("keeps the warehouse out of creating and stopping", async () => {
    await renderApp("/new/PRJ-007", { user: "wh" });
    expect(await screen.findByRole("heading", { name: "Gel douche au karité" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New product request" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Stop this project" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add trial" })).not.toBeInTheDocument();
  });
});

describe("a step done by mistake on a file", () => {
  it("a project sent for decision is taken back by the chemist, while the manager has not decided", async () => {
    const { user } = await renderApp("/new/PRJ-007");
    await screen.findByRole("heading", { name: "Gel douche au karité" });
    await user.click(screen.getByRole("button", { name: "Send for decision" }));
    await user.click(await screen.findByRole("button", { name: "Take the file back" }));
    expect(await screen.findByRole("button", { name: "Send for decision" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "What was tried" })).toBeInTheDocument();
    expect(screen.queryByText("Waiting for the lab manager")).not.toBeInTheDocument();
  });

  it("an existing-product file too, with what was typed still in it", async () => {
    const { user } = await renderApp("/existing/DEV-014");
    await user.type(await screen.findByRole("textbox", { name: "Aspect, version V02" }), "Limpide, jaune");
    await user.click(screen.getByRole("button", { name: "Send for decision" }));
    await user.click(await screen.findByRole("button", { name: "Take the file back" }));
    expect(await screen.findByRole("textbox", { name: "Aspect, version V02" })).toHaveValue("Limpide, jaune");
  });

  it("is not the manager's to take back: he decides", async () => {
    await renderApp("/new/PRJ-006", { user: "mgr" });
    expect(await screen.findByRole("group", { name: "Manager decision" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Take the file back" })).not.toBeInTheDocument();
  });

  const stored = async () => (await api.listDevelopments()).find((d) => d.id === "DEV-014")!;

  it("a version made by mistake goes again from its message, and nothing else with it", async () => {
    const { user } = await renderApp("/existing/DEV-014");
    // typed just before: the message's Undo must not put an older copy of the file back over it
    await user.type(await screen.findByRole("textbox", { name: "Aspect, version V02" }), "Limpide");
    await user.click(screen.getByRole("button", { name: "New version from V02" }));
    expect(await screen.findByRole("columnheader", { name: "V03" })).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.queryByRole("columnheader", { name: "V03" })).not.toBeInTheDocument());
    expect(screen.getByRole("textbox", { name: "SLES 70 %, version V02" })).toHaveValue("11");
    expect(totals()).toEqual(["100", "100", "100"]);
    await waitFor(async () => expect((await stored()).versions.map((v) => v.code)).toEqual(["V00", "V01", "V02"]));
    expect((await stored()).versions[2].results.Aspect).toBe("Limpide");
  });

  it("the message's Undo leaves a file alone once it was sent for decision", async () => {
    const { user } = await renderApp("/existing/DEV-014");
    await user.click(await screen.findByRole("button", { name: "New version from V02" }));
    await screen.findByRole("columnheader", { name: "V03" });
    for (const box of screen.getAllByRole<HTMLInputElement>("textbox", { name: /, version V03$/ })) if (box.value === "") await user.type(box, "ok");
    await user.click(screen.getByRole("button", { name: "Send for decision" }));
    await waitFor(async () => expect((await stored()).status).toBe("decision"));
    // the message of the new version is still on screen
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await new Promise((r) => setTimeout(r, 300));
    expect(await stored()).toMatchObject({ status: "decision" });
    expect((await stored()).versions.map((v) => v.code)).toEqual(["V00", "V01", "V02", "V03"]);
  });
});

describe("faults found before the lab's own trial, 26 December", () => {
  it("a trial typed and not added yet goes with the file when it is sent for decision", async () => {
    const { user } = await renderApp("/new/PRJ-007");
    await user.type(await screen.findByRole("textbox", { name: "What was tried" }), "Karité à 3 %");
    await user.type(screen.getByRole("textbox", { name: "Result" }), "Stable, mousse correcte");
    const before = (await api.listProjects()).find((p) => p.id === "PRJ-007")!.trials.length;
    await user.click(screen.getByRole("button", { name: "Send for decision" }));
    await waitFor(async () => expect((await api.listProjects()).find((p) => p.id === "PRJ-007")!.status).toBe("decision"));
    const file = (await api.listProjects()).find((p) => p.id === "PRJ-007")!;
    expect(file.trials).toHaveLength(before + 1);
    expect(file.trials.at(-1)).toMatchObject({ note: "Karité à 3 %", result: "Stable, mousse correcte" });
  });

  it("the new-version button pressed twice makes one version, not two with the same code", async () => {
    await renderApp("/existing/DEV-014");
    const button = await screen.findByRole("button", { name: "New version from V02" });
    // the second press lands before the screen has heard of the first
    act(() => { fireEvent.click(button); fireEvent.click(button); });
    await waitFor(async () => expect((await api.listDevelopments()).find((d) => d.id === "DEV-014")!.versions.length).toBeGreaterThan(3));
    const codes = (await api.listDevelopments()).find((d) => d.id === "DEV-014")!.versions.map((v) => v.code);
    expect(codes).toEqual(["V00", "V01", "V02", "V03"]);
  });

  it("a value still in its cell, and notes still in their field, are saved when the page is left with Back", async () => {
    const first = await renderApp("/existing/DEV-014");
    await first.user.type(await screen.findByRole("textbox", { name: "Aspect, version V02" }), "Limpide, jaune pâle");
    await act(() => first.router.navigate("/existing"));
    await waitFor(async () => expect((await api.listDevelopments()).find((d) => d.id === "DEV-014")!.versions.at(-1)!.results.Aspect).toBe("Limpide, jaune pâle"));
    first.unmount();
    const second = await renderApp("/new/PRJ-007");
    await second.user.type(await screen.findByRole("textbox", { name: "Research notes" }), " Voir aussi le beurre de cacao.");
    await act(() => second.router.navigate("/new"));
    await waitFor(async () => expect((await api.listProjects()).find((p) => p.id === "PRJ-007")!.research).toMatch(/Voir aussi le beurre de cacao\.$/));
  });

  it("a formula percentage typed on an Arabic keypad is the same number", async () => {
    const { user } = await renderApp("/existing/DEV-014");
    const cell = await screen.findByRole("textbox", { name: "SLES 70 %, version V02" });
    await user.clear(cell);
    await user.type(cell, "١١");
    await user.tab();
    expect(cell).toHaveValue("11");
    expect(totals().at(-1)).toBe("100");
  });
});
