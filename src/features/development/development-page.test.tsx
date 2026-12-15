import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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

  it("lets the lab manager open a file for a chemist, from the formula in production pasted as lines, and checks it adds up first", async () => {
    const { user, router } = await renderApp("/existing", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Open a file for a product" }));
    const dialog = within(screen.getByRole("dialog", { name: "Open a development file" }));
    // nothing given: each field says so, and the first one gets the focus
    await user.click(dialog.getByRole("button", { name: "Open the file" }));
    expect(dialog.getByRole("textbox", { name: "Product" })).toHaveFocus();
    expect(dialog.getByText("Choose the chemist in charge.")).toBeInTheDocument();
    expect(dialog.getByText("Give the formula in production, one component a line.")).toBeInTheDocument();

    await user.type(dialog.getByRole("textbox", { name: "Product" }), "Lessive liquide lavande");
    await user.type(dialog.getByRole("textbox", { name: "Formula in production it starts from" }), "Lessive lavande, formule 2024");
    expect(dialog.getByRole("radio", { name: /A\. Diop.*1 file in progress/ })).toBeInTheDocument();
    await user.click(dialog.getByRole("radio", { name: /N\. Kane.*No file in progress/ }));
    await user.type(dialog.getByRole("textbox", { name: "What the work is for" }), "Coût matière −5 %");
    const formula = dialog.getByRole("textbox", { name: "Formula in production" });
    await user.click(formula);
    await user.paste("Eau déminéralisée\t70\nSLES 70 %\t12\nSavon 8\nParfum lavande 0,5 %\nDivers; 9");
    expect(dialog.getByText("5 components read · total 99.5 %")).toBeInTheDocument();
    await user.click(dialog.getByRole("textbox", { name: "Properties to compare" }));
    await user.paste("pH 8,2\nAspect: limpide");
    await user.click(dialog.getByRole("button", { name: "Open the file" }));
    expect(dialog.getByText("The formula adds up to 99.5 %. It must be 100 %.")).toBeInTheDocument();
    expect(formula).toHaveFocus();

    await user.clear(formula);
    await user.paste("Eau déminéralisée\t70,5\nSLES 70 %\t12\nSavon 8\nParfum lavande 0,5 %\nDivers; 9");
    expect(dialog.getByText("5 components read · total 100 %")).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Open the file" }));
    expect(await screen.findByRole("heading", { name: "Lessive liquide lavande" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/existing/DEV-015");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const table = within(screen.getByRole("region", { name: "Compare versions" }));
    expect(within(table.getAllByRole("row")[0]).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Component, %", "V00"]);
    expect(totals()).toEqual(["100"]);
    expect(within(table.getByRole("row", { name: /^pH/ })).getAllByRole("cell").map((c) => c.textContent)).toEqual(["8,2"]);
    expect(screen.getByRole("link", { name: /Lessive liquide lavande.*N\. Kane.*1 version.*In progress/s })).toHaveAttribute("aria-current", "true");
  });

  it("shows the way to open a file to the lab manager and the deputy only", async () => {
    const deputy = await renderApp("/existing", { user: "dep" });
    expect(await screen.findByRole("button", { name: "Open a file for a product" })).toBeInTheDocument();
    deputy.unmount();
    await renderApp("/existing", { user: "chem" });
    await screen.findAllByRole("heading", { name: "Liquide vaisselle citron" });
    expect(screen.queryByRole("button", { name: "Open a file for a product" })).not.toBeInTheDocument();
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

  it("leads the warehouse home: new-product files and formulas stay inside the lab", async () => {
    const { router } = await renderApp("/new/PRJ-007", { user: "wh" });
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
    expect(screen.queryByRole("heading", { name: "Gel douche au karité" })).not.toBeInTheDocument();
  });
});
