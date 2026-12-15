import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import { evaluate } from "@/domain/rules";
import { renderApp } from "@/test/render";

const title = (name: string | RegExp) => screen.findByRole("heading", { level: 2, name });
const lab = (test: string) => screen.findByLabelText(`Lab result for ${test}`);

describe("work list", () => {
  it("opens the first sample that waits for the chemist", async () => {
    const { router } = await renderApp("/raw/work");
    expect(await title("Glycérine végétale 99,5 %")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/raw/work/R-0410");
    expect(screen.getByRole("radio", { name: /To do\s*3/ })).toBeChecked();
  });

  it("gives the warehouse two lists and a way to register", async () => {
    await renderApp("/raw/work", { user: "wh" });
    expect(await screen.findByRole("radio", { name: /In progress/ })).toBeChecked();
    expect(screen.queryByRole("radio", { name: /To do/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /New receipt/ })[0]).toHaveAttribute("href", "/raw/work/new");
  });

  it("does not let another role register a delivery", async () => {
    const { router } = await renderApp("/raw/work/new", { user: "qc" });
    await waitFor(() => expect(router.state.location.pathname).not.toBe("/raw/work/new"));
  });
});

describe("results", () => {
  it("judges a value at once and moves to the next field", async () => {
    const { user } = await renderApp("/raw/work/R-0410");
    await user.type(await lab("Pureté"), "99.8{Enter}");
    expect(await within(screen.getByRole("row", { name: /Pureté/ })).findByText("Conforms")).toBeInTheDocument();
    expect(await lab("Densité à 20 °C")).toHaveFocus();
    expect(await screen.findByText("1 of 4 results")).toBeInTheDocument();
  });

  it("marks the next result to enter, and moves the mark on as results come in", async () => {
    const { user } = await renderApp("/raw/work/R-0412");
    const row = (name: RegExp) => screen.getByRole("row", { name });
    await lab("Sulfate de sodium");
    expect(row(/Sulfate de sodium/)).toHaveAttribute("data-next");
    expect(row(/Matière active/)).not.toHaveAttribute("data-next");
    await user.type(await lab("Sulfate de sodium"), "0.6{Enter}");
    await waitFor(() => expect(row(/Matière non sulfatée/)).toHaveAttribute("data-next"));
    expect(row(/Sulfate de sodium/)).not.toHaveAttribute("data-next");
  });

  it("keeps a failing value, flags it and says the manager was alerted", async () => {
    const { user } = await renderApp("/raw/work/R-0410");
    await user.type(await lab("Pureté"), "98{Enter}");
    expect(await within(screen.getByRole("row", { name: /Pureté/ })).findByText("Does not conform")).toBeInTheDocument();
    expect(await screen.findByText(/1 result outside the standard · manager alerted/)).toBeInTheDocument();
    const notices = await api.listNotices("mgr");
    expect(notices.some((n) => n.kind === "fail" && n.rid === "R-0410")).toBe(true);
  });

  it("refuses text that is not a number", async () => {
    const { user } = await renderApp("/raw/work/R-0410");
    await user.type(await lab("Pureté"), "abc");
    await user.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a number");
    expect(await lab("Pureté")).toBeInvalid();
  });

  it("does not erase a saved result when a typo is made over it", async () => {
    const { user } = await renderApp("/raw/work/R-0412");
    const field = await lab("Matière active");
    expect(field).toHaveValue("70.4");
    await user.clear(field);
    await user.type(field, "70.4x");
    await user.tab();
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a number");
    const saved = (await api.listReceipts()).find((r) => r.id === "R-0412");
    expect(saved?.results.ma.lab).toBe("70.4");
    expect(saved?.results.ma.corrected).toHaveLength(0);
  });

  it("keeps both values when a result is corrected", async () => {
    const { user } = await renderApp("/raw/work/R-0410");
    const field = await lab("Pureté");
    await user.type(field, "99.8{Enter}");
    await screen.findByText("1 of 4 results");
    await user.clear(field);
    await user.type(field, "99.9");
    await user.tab();
    expect(await screen.findByText("Corrected, was 99.8")).toBeInTheDocument();
  });

  it("accepts the material when every test conforms, and the step can be undone", async () => {
    const { user } = await renderApp("/raw/work/R-0410");
    await user.selectOptions(await lab("Aspect"), "Conforms");
    await user.type(await lab("Pureté"), "99.8{Enter}");
    await user.type(await lab("Densité à 20 °C"), "1.262{Enter}");
    await user.type(await lab("pH (solution 10 %)"), "6.5{Enter}");
    expect(await title("Accepted")).toBeInTheDocument();
    expect(screen.getByText(/Telling the warehouse and Purchasing the decision in \d+ s/)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("3 of 4 results")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: "Accepted" })).not.toBeInTheDocument();
  });

  it("hides the results from the warehouse", async () => {
    await renderApp("/raw/work/R-0412", { user: "wh" });
    expect(await screen.findByText("In the lab")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Tests" })).not.toBeInTheDocument();
  });
});

describe("outside the lab", () => {
  it("shows the warehouse no failure, no reason, and no decision before it is passed on", async () => {
    await api.reset();
    const view = await renderApp("/raw/work/R-0411", { user: "wh" });
    // a failed test waits for the manager: outside the lab it is simply still in the lab
    expect(await screen.findByText("In the lab")).toBeInTheDocument();
    expect(screen.queryByText("Needs decision")).not.toBeInTheDocument();
    expect(screen.queryByText("Decision")).not.toBeInTheDocument();
    view.unmount();
  });

  it("gives Purchasing two lists and the reason of a rejection; the warehouse gets the decision alone", async () => {
    const pur = await renderApp("/raw/work", { user: "pur" });
    expect(await screen.findByRole("radio", { name: /In progress/ })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /To do/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /New receipt/ })).not.toBeInTheDocument();
    const rejected = (await api.listReceipts()).find((r) => r.decision?.kind === "reject" && evaluate(r).state === "rejected")!;
    pur.unmount();

    const again = await renderApp(`/raw/work/${rejected.id}`, { user: "pur" });
    expect(await title("Shipment rejected")).toBeInTheDocument();
    expect(screen.getAllByText(rejected.decision!.why).length).toBeGreaterThan(0);
    // the results stay in the lab
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    again.unmount();

    await renderApp(`/raw/work/${rejected.id}`, { user: "wh" });
    expect(await title("Shipment rejected")).toBeInTheDocument();
    expect(screen.queryByText(rejected.decision!.why)).not.toBeInTheDocument();
  });

  it("marks the points the lab has not confirmed, with the question number", async () => {
    const { user } = await renderApp("/raw/work", { user: "dep" });
    await user.click(await screen.findByRole("button", { name: /Our assumption.*Q-92/ }));
    expect(await screen.findByRole("note")).toHaveTextContent("Q-92");
  });

  it("marks what the review of 1 December left open: who registers, where a material is used, who is told", async () => {
    const view = await renderApp("/raw/work/new", { user: "mgr" });
    await view.user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "glyc");
    await view.user.click(await screen.findByRole("option", { name: /Glycérine/ }));
    await view.user.click(await screen.findByRole("radio", { name: "Sahel Ingrédients" }));
    expect(screen.getByRole("button", { name: /Our assumption.*Q-93/ })).toBeInTheDocument();
    view.unmount();
    const check = await renderApp("/raw/work/R-0415", { user: "qc" });
    expect(await screen.findByRole("button", { name: /Our assumption.*Q-91/ })).toBeInTheDocument();
    check.unmount();
    await renderApp("/raw/work/R-0408", { user: "mgr" });
    expect(await screen.findByRole("button", { name: /Our assumption.*Q-85/ })).toBeInTheDocument();
  });
});

describe("stages before the bench", () => {
  it("quality check: needs a state, needs remarks when there are some, then leaves the list", async () => {
    const { user, router } = await renderApp("/raw/work", { user: "qc" });
    expect(await title("Parfum citron vert")).toBeInTheDocument();
    const send = screen.getByRole("button", { name: /Checked · send to the lab/ });
    await user.click(send);
    expect(await screen.findByText("Choose the state of the shipment")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "With remarks" }));
    await user.click(send);
    expect(await screen.findByText("Write the remarks")).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Remarks/), "Un carton ouvert");
    await user.click(send);
    expect(await screen.findByText("R-0415 checked and sent for distribution")).toBeInTheDocument();
    expect(await screen.findByText("All caught up")).toBeInTheDocument();
    // the step can be taken back
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/work/R-0415"));
    expect(await screen.findByRole("button", { name: /Checked · send to the lab/ })).toBeInTheDocument();
  });

  it("distribution: the deputy sees the remarks and gives the sample to a chemist", async () => {
    const { user } = await renderApp("/raw/work", { user: "dep" });
    expect(await screen.findByText("Quality check remarks")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Distribute" }));
    expect(await screen.findByText("Choose at least one chemist")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /S\. Fall/ }));
    await user.click(screen.getByRole("button", { name: "Give to S. Fall" }));
    expect(await screen.findByText("R-0414 given to S. Fall")).toBeInTheDocument();
    const r = (await api.listReceipts()).find((x) => x.id === "R-0414");
    expect(r?.assigned?.to).toEqual(["S. Fall"]);
  });

  it("hand-over: the deputy gives a sample being tested to another chemist, results kept", async () => {
    const { user } = await renderApp("/raw/work/R-0410", { user: "dep" });
    await user.click(await screen.findByRole("button", { name: /Hand over/ }));
    await user.click(await screen.findByRole("menuitem", { name: "S. Fall" }));
    expect(await screen.findByText("R-0410 is now with S. Fall.")).toBeInTheDocument();
    const r = (await api.listReceipts()).find((x) => x.id === "R-0410");
    expect(r?.chemist).toBe("S. Fall");
    expect(r?.log.at(-1)).toMatchObject({ key: "log.handedOver", args: { to: "S. Fall" } });
  });

  it("distribution: the lab manager can give one sample to several chemists", async () => {
    const { user } = await renderApp("/raw/work/R-0414", { user: "mgr" });
    await user.click(await screen.findByRole("checkbox", { name: /S\. Fall/ }));
    await user.click(screen.getByRole("checkbox", { name: /A\. Diop/ }));
    await user.click(screen.getByRole("button", { name: "Give to 2 chemists" }));
    expect(await screen.findByText("R-0414 given to A. Diop, S. Fall")).toBeInTheDocument();
    const r = (await api.listReceipts()).find((x) => x.id === "R-0414");
    expect(r?.assigned?.to).toEqual(["A. Diop", "S. Fall"]);
  });

  it("sample receipt: a chemist sees a colleague's sample in the team list and can take it", async () => {
    await api.reset();
    const { user } = await renderApp("/raw/work", { user: "dep" });
    await user.click(await screen.findByRole("checkbox", { name: /S\. Fall/ }));
    await user.click(screen.getByRole("button", { name: "Give to S. Fall" }));
    await screen.findByText("R-0414 given to S. Fall");
    // the same lab, seen by another chemist
    await user.click(screen.getByRole("button", { name: /O\. Mansour/ }));
    await user.click(await screen.findByRole("menuitemradio", { name: /A\. Diop/ }));
    await user.click(await screen.findByRole("radio", { name: /With the team/ }));
    await user.click(await screen.findByRole("link", { name: /Acide sulfonique/ }));
    expect(await screen.findByText("Given to S. Fall")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Take it for my colleague/ }));
    expect(await screen.findByRole("table", { name: "Tests" })).toBeInTheDocument();
    const r = (await api.listReceipts()).find((x) => x.id === "R-0414");
    expect(r).toMatchObject({ chemist: "A. Diop", assigned: { to: ["S. Fall"] } });
  });

  it("team list: a colleague's sample waiting for the decision carries his name, the chemist's own does not", async () => {
    const { user } = await renderApp("/raw/work", { user: "chem" });
    await screen.findByRole("radio", { name: /With the team/ });
    // a colleague takes a sample and one of his results fails: it now waits for the manager
    const fall = { ...PEOPLE.chem, name: "S. Fall" };
    await api.assignSample(PEOPLE.dep, "R-0414", ["S. Fall"]);
    await api.takeSample(fall, "R-0414", "");
    for (const [test, value] of [["klett", "80"], ["ma", "97"], ["h2so4", "1"], ["hum", "0.5"], ["ndom", "1"]]) await api.setResult(fall, "R-0414", test, "lab", value);
    expect(evaluate((await api.listReceipts()).find((r) => r.id === "R-0414")!).state).toBe("decision");
    // the lab changed outside this screen, as it does when a colleague works at another desk
    window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v2" }));
    await user.click(screen.getByRole("radio", { name: /With the team/ }));
    expect(await within(await screen.findByRole("link", { name: /Acide sulfonique/ })).findByText("S. Fall")).toBeInTheDocument();
    // R-0411 also waits for the decision, and is his own: no name needed
    expect(within(screen.getByRole("link", { name: /Acide citrique/ })).queryByText("A. Diop")).not.toBeInTheDocument();
  });

  it("sample receipt: the chemist confirms, then the tests can be filled in", async () => {
    const { user } = await renderApp("/raw/work/R-0413");
    await user.click(await screen.findByRole("button", { name: /Sample received · start the analysis/ }));
    expect(await screen.findByRole("table", { name: "Tests" })).toBeInTheDocument();
    expect(screen.getAllByRole("textbox", { name: /Lab result for/ }).length).toBeGreaterThan(0);
  });

  it("a step cannot be done by another role", async () => {
    await renderApp("/raw/work/R-0415", { user: "chem" });
    expect(await screen.findByText("Waiting for the quality check")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Checked · send to the lab/ })).not.toBeInTheDocument();
  });
});

// the words of a sentence, without the marks that keep a number and its unit in one piece inside Arabic
const said = (words: string) => (_: string, el: Element | null) => el?.tagName === "SPAN" && el.textContent?.replace(/[\u2066-\u2069]/g, "") === words;

describe("decision on a failure", () => {
  it("needs a choice, and a written reason to reject", async () => {
    const { user } = await renderApp("/raw/work", { user: "mgr" });
    expect(await title("Acide citrique monohydraté")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose one of the four decisions");
    await user.click(screen.getByRole("radio", { name: /Reject the shipment/ }));
    // the size of what is refused is written beside the reason, and kept with it
    expect(screen.getByText("The shipment is refused for:")).toBeInTheDocument();
    expect(screen.getByText(said("0.3 % above the maximum of 0.5 % (60 %)"))).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reject the shipment" }));
    expect(await screen.findByText("Write the reason before confirming")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Reason"), "Humidité trop élevée");
    await user.click(screen.getByRole("button", { name: "Reject the shipment" }));
    expect(await title("Shipment rejected")).toBeInTheDocument();
    expect(screen.getByText("Humidité trop élevée")).toBeInTheDocument();
    expect(screen.getByText("Outside the standard:")).toBeInTheDocument();
    expect((await api.listReceipts()).find((x) => x.id === "R-0411")!.decision!.deviations).toEqual([{ test: "Humidité", unit: "%", value: "0.8", side: "max", limit: "0.5", by: 0.3, pct: 60 }]);
    // Purchasing gets the reason too, so the supplier can be told; the warehouse gets the decision only
    expect(screen.getByText("Purchasing · decision and its reason")).toBeInTheDocument();
    expect(screen.getByText("Warehouse · decision only")).toBeInTheDocument();
    // the manager who decided can take it back while it has not been passed on
    await user.click(await within(screen.getByRole("main")).findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Why it is on your list")).toBeInTheDocument();
  });

  it("a new sample sends it back to the chemists with an empty round", async () => {
    const { user } = await renderApp("/raw/work/R-0411", { user: "mgr" });
    await user.click(await screen.findByRole("radio", { name: /Take a new sample/ }));
    await user.click(screen.getByRole("button", { name: "Take a new sample" }));
    expect(await screen.findByText("Sent back to the chemists for a new sample")).toBeInTheDocument();
    const r = (await api.listReceipts()).find((x) => x.id === "R-0411");
    expect(r?.rounds).toHaveLength(1);
    expect(Object.values(r?.results ?? {}).every((c) => c.lab === "")).toBe(true);
  });
});

describe("extra trials", () => {
  it("cannot be finished while fields are empty", async () => {
    const { user } = await renderApp("/raw/work/R-0409");
    await user.click(await screen.findByRole("button", { name: "Finish the trials" }));
    expect(await screen.findByText("Complete the highlighted fields to finish")).toBeInTheDocument();
    expect(await title("Carbonate de soude léger")).toBeInTheDocument();
  });
});

describe("register a delivery", () => {
  it("checks the form, then sends the delivery to the quality check", async () => {
    const { user, router } = await renderApp("/raw/work/new", { user: "wh" });
    const save = await screen.findByRole("button", { name: /Register · send to the quality check/ });
    await user.click(save);
    expect(await screen.findByText("Choose the material")).toBeInTheDocument();
    await user.type(screen.getByRole("combobox", { name: "Material name or code" }), "citri");
    await user.click(await screen.findByRole("option", { name: /Acide citrique monohydraté/ }));
    await user.click(await screen.findByRole("radio", { name: "Sahel Ingrédients" }));
    // a delivery by default for the warehouse
    expect(screen.getByRole("radio", { name: "Delivery" })).toBeChecked();
    // this material has been received before: the usual hint, not the first-receipt prompt
    expect(screen.getByText(/^The product or factory where the material will be used/)).toBeInTheDocument();
    await user.click(save);
    expect(await screen.findByText("Enter the lot number")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Quantity"), "500");
    await user.type(screen.getByLabelText("Lot or batch number"), "T-2026-01");
    await user.click(save);
    expect(await screen.findByText("R-0416 registered and sent to the quality check.")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/work/R-0416"));
    expect(await screen.findByText("Waiting for the quality check")).toBeInTheDocument();
  });

  it("does not turn a field red that was left before anything was typed, and does check what was typed", async () => {
    const { user } = await renderApp("/raw/work/new", { user: "wh" });
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "citri");
    await user.click(await screen.findByRole("option", { name: /Acide citrique monohydraté/ }));
    await user.click(await screen.findByRole("radio", { name: "Sahel Ingrédients" }));
    // the form puts the caret in the quantity; the person changes their mind about the supplier first
    const qty = screen.getByLabelText("Quantity");
    await waitFor(() => expect(qty).toHaveFocus());
    await user.click(screen.getByRole("radio", { name: "Atlas Chimie" }));
    expect(screen.queryByText("Enter the quantity as a number")).not.toBeInTheDocument();
    expect(qty).not.toHaveAttribute("aria-invalid");
    // something that is not a quantity is said as soon as the field is left
    await user.type(qty, "lots");
    await user.tab();
    expect(await screen.findByText("Enter the quantity as a number")).toBeInTheDocument();
    expect(qty).toHaveAttribute("aria-invalid", "true");
  });

  it("the lab manager registers a sample that reached the lab, with where it will be used", async () => {
    const { user } = await renderApp("/raw/work/new", { user: "mgr" });
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "glyc");
    await user.click(await screen.findByRole("option", { name: /Glycérine/ }));
    await user.click(await screen.findByRole("radio", { name: "Sahel Ingrédients" }));
    // a sample by default for the lab manager
    expect(screen.getByRole("radio", { name: "Sample" })).toBeChecked();
    await user.type(screen.getByLabelText("Quantity"), "0,5");
    await user.type(screen.getByLabelText("Lot or batch number"), "ECH-2026-01");
    await user.type(screen.getByLabelText(/^Application/), "Usine du Mali");
    await user.click(screen.getByRole("button", { name: /Register · send to the quality check/ }));
    expect(await screen.findByText("R-0416 registered and sent to the quality check.")).toBeInTheDocument();
    const r = (await api.listReceipts()).find((x) => x.id === "R-0416");
    expect(r).toMatchObject({ kind: "sample", application: "Usine du Mali", registeredBy: "F. Haddad" });
    expect(await screen.findByText("Usine du Mali")).toBeInTheDocument();
  });

  it("other roles cannot open the registration form", async () => {
    const { router } = await renderApp("/raw/work/new", { user: "chem" });
    await waitFor(() => expect(router.state.location.pathname).not.toBe("/raw/work/new"));
  });
});
