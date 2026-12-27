import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import { analysts, evaluate } from "@/domain/rules";
import { renderApp } from "@/test/render";

const title = (name: string | RegExp) => screen.findByRole("heading", { level: 2, name });
const lab = (test: string) => screen.findByLabelText(`Lab result for ${test}`);

describe("work list", () => {
  it("opens the first sample that waits for the chemist", async () => {
    const { router } = await renderApp("/raw/work");
    expect(await title("Glycérine végétale 99,5 %")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/raw/work/R-0410");
    expect(screen.getByRole("radio", { name: /To do\s*4/ })).toBeChecked();
  });

  it("gives the warehouse what is in progress, accepted and rejected, and a way to register", async () => {
    const { user } = await renderApp("/raw/work", { user: "wh" });
    expect(await screen.findByRole("radio", { name: /In progress/ })).toBeChecked();
    expect(screen.getAllByRole("radio").map((x) => x.closest("label")?.textContent?.replace(/\d+/g, ""))).toEqual(["In progress", "Accepted", "Rejected"]);
    const statuses = () => screen.getByRole("list", { name: "Receipts in this list" }).textContent;
    await user.click(screen.getByRole("radio", { name: "Rejected" }));
    expect(statuses()).toContain("Rejected");
    expect(statuses()).not.toContain("Accepted");
    await user.click(screen.getByRole("radio", { name: "Accepted" }));
    expect(statuses()).toContain("Accepted");
    expect(statuses()).not.toContain("Rejected");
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
    const saved = (await api.listReceipts(PEOPLE.mgr)).find((r) => r.id === "R-0412");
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

  it("waits for the approval when every test conforms: the chemist can still correct, the deputy approves and can undo", async () => {
    const view = await renderApp("/raw/work/R-0410"), { user } = view;
    await user.selectOptions(await lab("Aspect"), "Conforms");
    await user.type(await lab("Pureté"), "99.8{Enter}");
    await user.type(await lab("Densité à 20 °C"), "1.262{Enter}");
    await user.type(await lab("pH (solution 10 %)"), "6.5{Enter}");
    expect((await screen.findAllByText("Waiting for approval")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Approve the certificate/ })).not.toBeInTheDocument();
    expect(await lab("Pureté")).toBeEnabled();
    view.unmount();

    const dep = await renderApp("/raw/work/R-0417-1", { user: "dep" });
    // the results are in front of the person who signs for them; the deputy approves, the rest is the manager's
    expect(await screen.findByRole("table", { name: "Tests" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: /Reject/ })).not.toBeInTheDocument();
    await dep.user.click(screen.getByRole("button", { name: "Approve the certificate" }));
    expect(await title("Accepted")).toBeInTheDocument();
    expect(screen.getByText(/Approved by O\. Mansour/)).toBeInTheDocument();
    expect(screen.getByText(/Telling the warehouse and Purchasing the decision in \d+ s/)).toBeInTheDocument();
    await dep.user.click(await within(screen.getByRole("main")).findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Every test conforms. Approve the certificate?")).toBeInTheDocument();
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

  it("marks the points the lab has not confirmed, with the question number", async () => {
    const { user } = await renderApp("/raw/work/R-0414", { user: "dep" });
    await user.click(await screen.findByRole("button", { name: /Our assumption.*Q-92/ }));
    expect(await screen.findByRole("note")).toHaveTextContent("Q-92");
  });

  it("marks what the review of 1 December left open: who registers, where a material is used, who is told", async () => {
    const view = await renderApp("/raw/work/new", { user: "mgr" });
    expect(await screen.findByRole("button", { name: /Our assumption.*Q-91/ })).toBeInTheDocument();
    await view.user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "glyc");
    await view.user.click(await screen.findByRole("option", { name: /Glycérine/ }));
    await view.user.click(await screen.findByRole("radio", { name: "Sahel Ingrédients" }));
    expect(screen.getByRole("button", { name: /Our assumption.*Q-93/ })).toBeInTheDocument();
    view.unmount();
    await renderApp("/raw/work/R-0408", { user: "mgr" });
    expect(await screen.findByRole("button", { name: /Our assumption.*Q-85/ })).toBeInTheDocument();
  });
});

describe("stages before the bench", () => {
  it("quality check: each point is answered, a no needs remarks, each lot has its number, then it leaves the list", async () => {
    const { user, router } = await renderApp("/raw/work", { user: "qc" });
    expect(await title("Parfum citron vert")).toBeInTheDocument();
    const send = screen.getByRole("button", { name: /Checked · send to the lab/ });
    await user.click(send);
    expect(await screen.findAllByText("Answer yes or no")).toHaveLength(4);
    const answer = (question: string | RegExp, say: "Yes" | "No") => user.click(within(screen.getByRole("radiogroup", { name: question })).getByRole("radio", { name: say }));
    await answer(/^Is the quantity right\? Registered: \d/, "Yes");
    await answer("Is the packaging sound?", "No");
    await answer("Are the production dates clear?", "Yes");
    await answer("Are the expiry dates clear?", "Yes");
    await user.click(send);
    expect(await screen.findByText("Write the remarks")).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Remarks/), "Un carton ouvert");
    await user.click(send);
    expect(await screen.findByText("Enter the lot number")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Lot or batch number"), "LA-1");
    await user.click(screen.getByRole("button", { name: "Add a lot" }));
    await user.type(screen.getByLabelText("Lot or batch number 2"), "LA-1");
    await user.click(send);
    expect((await screen.findAllByText("This lot is already in the list")).length).toBeGreaterThan(0);
    await user.type(screen.getByLabelText("Lot or batch number 2"), "B");
    await user.click(send);
    expect(await screen.findByText("R-0415 checked: 2 lots sent for distribution")).toBeInTheDocument();
    expect(await title("Gomme xanthane")).toBeInTheDocument();
    expect((await api.listReceipts(PEOPLE.mgr)).filter((r) => r.delivery === "R-0415").map((r) => r.lot)).toEqual(["LA-1", "LA-1B"]);
    // the step can be taken back: the delivery is open again, at its quality check
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/work/R-0415"));
    // the record shown until then waits for the same check and has the same button: the name says which one this is
    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 2, name: "Parfum citron vert" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Checked · send to the lab/ })).toBeInTheDocument();
    });
  });

  it("distribution: the deputy sees the remarks and gives the sample to a chemist", async () => {
    const { user } = await renderApp("/raw/work/R-0414", { user: "dep" });
    expect(await screen.findByText("Quality check remarks")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Distribute" }));
    expect(await screen.findByText("Choose at least one chemist")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /S\. Fall/ }));
    await user.click(screen.getByRole("button", { name: "Give to S. Fall" }));
    expect(await screen.findByText("R-0414 given to S. Fall")).toBeInTheDocument();
    const r = (await api.listReceipts(PEOPLE.mgr)).find((x) => x.id === "R-0414");
    expect(r?.assigned?.to).toEqual(["S. Fall"]);
  });

  it("distribution: the lab manager can give one sample to several chemists", async () => {
    const { user } = await renderApp("/raw/work/R-0414", { user: "mgr" });
    await user.click(await screen.findByRole("checkbox", { name: /S\. Fall/ }));
    await user.click(screen.getByRole("checkbox", { name: /A\. Diop/ }));
    await user.click(screen.getByRole("button", { name: "Give to 2 chemists" }));
    expect(await screen.findByText("R-0414 given to A. Diop, S. Fall")).toBeInTheDocument();
    const r = (await api.listReceipts(PEOPLE.mgr)).find((x) => x.id === "R-0414");
    expect(r?.assigned?.to).toEqual(["A. Diop", "S. Fall"]);
  });

  it("sample receipt: a chemist sees a colleague's sample in the team list and can take it", async () => {
    await api.reset();
    const { user } = await renderApp("/raw/work/R-0414", { user: "dep" });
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
    const r = (await api.listReceipts(PEOPLE.mgr)).find((x) => x.id === "R-0414");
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
    expect(evaluate((await api.listReceipts(PEOPLE.mgr)).find((r) => r.id === "R-0414")!).state).toBe("decision");
    // the lab changed outside this screen, as it does when a colleague works at another desk
    window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v4" }));
    await user.click(screen.getByRole("radio", { name: /With the team/ }));
    expect(await within(await screen.findByRole("link", { name: /Acide sulfonique/ })).findByText("S. Fall")).toBeInTheDocument();
    // R-0411 also waits for the decision, and is his own: no name needed
    expect(within(screen.getByRole("link", { name: /R-0411/ })).queryByText("A. Diop")).not.toBeInTheDocument();
  });

  it("sample receipt: the chemist confirms, then the tests can be filled in", async () => {
    const { user } = await renderApp("/raw/work/R-0413");
    await user.click(await screen.findByRole("button", { name: /Sample received · start the analysis/ }));
    expect(await screen.findByRole("table", { name: "Tests" })).toBeInTheDocument();
    expect(screen.getAllByRole("textbox", { name: /Lab result for/ }).length).toBeGreaterThan(0);
  });

  it("a step cannot be done by another role", async () => {
    await renderApp("/raw/work/R-0415", { user: "chem" });
    // the whole lab sees that it has arrived and was not sampled yet
    expect(await screen.findByText("Waiting for the quality check")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Parfum citron vert.*R-0415/s })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Checked · send to the lab/ })).not.toBeInTheDocument();
  });
});

describe("decision on a failure", () => {
  it("needs a choice, and a written reason to reject", async () => {
    const { user } = await renderApp("/raw/work/R-0411", { user: "mgr" });
    expect(await title("Acide citrique monohydraté")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm decision" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose a decision");
    await user.click(screen.getByRole("radio", { name: /Reject the shipment/ }));
    await user.click(screen.getByRole("button", { name: "Reject the shipment" }));
    expect(await screen.findByText("Write the reason before confirming")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Reason"), "Humidité trop élevée");
    await user.click(screen.getByRole("button", { name: "Reject the shipment" }));
    expect(await title("Shipment rejected")).toBeInTheDocument();
    expect(screen.getByText("Humidité trop élevée")).toBeInTheDocument();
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
    const r = (await api.listReceipts(PEOPLE.mgr)).find((x) => x.id === "R-0411");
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
    // the form is for deliveries only; the warehouse is not sent to the lab samples
    expect(screen.getByRole("radio", { name: "Delivery" })).toBeChecked();
    // supplier, manufacturer and origin are three fields, filled in from what the lab recorded for this supplier
    expect(screen.getByLabelText(/^Manufacturer/)).not.toHaveValue("");
    expect(screen.getByLabelText(/^Country of origin/)).not.toHaveValue("");
    // the lot number is the quality officer's
    expect(screen.queryByLabelText(/Lot/)).not.toBeInTheDocument();
    // this material has been received before: the usual hint, not the first-receipt prompt
    expect(screen.getByText(/^The product or factory where the material will be used/)).toBeInTheDocument();
    await user.click(save);
    expect(await screen.findByText("Enter the quantity as a number")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Quantity"), "500");
    await user.click(save);
    expect(await screen.findByText("R-0418 registered and sent to the quality check.")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/work/R-0418"));
    expect(await screen.findByText("Waiting for the quality check")).toBeInTheDocument();
  });

  it("the lab manager chooses between a delivery and a lab sample, and says where a delivery will be used", async () => {
    const { user } = await renderApp("/raw/work/new", { user: "mgr" });
    await user.click(await screen.findByRole("radio", { name: "Lab sample" }));
    expect(await screen.findByRole("heading", { name: "New lab sample" })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Delivery" }));
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "glyc");
    await user.click(await screen.findByRole("option", { name: /Glycérine/ }));
    await user.click(await screen.findByRole("radio", { name: "Sahel Ingrédients" }));
    await user.type(screen.getByLabelText("Quantity"), "0,5");
    await user.type(screen.getByLabelText(/^Application/), "Usine du Mali");
    await user.click(screen.getByRole("button", { name: /Register · send to the quality check/ }));
    expect(await screen.findByText("R-0418 registered and sent to the quality check.")).toBeInTheDocument();
    const r = (await api.listReceipts(PEOPLE.mgr)).find((x) => x.id === "R-0418");
    expect(r).toMatchObject({ application: "Usine du Mali", registeredBy: "F. Haddad" });
    expect(await screen.findByText("Usine du Mali")).toBeInTheDocument();
  });

  it("other roles cannot open the registration form", async () => {
    const { router } = await renderApp("/raw/work/new", { user: "chem" });
    await waitFor(() => expect(router.state.location.pathname).not.toBe("/raw/work/new"));
  });

  it("a material without a code is registered by its name; the manager gives the code", async () => {
    const { user, router } = await renderApp("/raw/work/new", { user: "wh" });
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "Bentonite");
    // nothing in the list: the name that was typed is kept
    await user.click(await screen.findByRole("button", { name: "Register it without a code" }));
    expect(screen.getByLabelText("Material name")).toHaveValue("Bentonite");
    await user.type(screen.getByLabelText("Supplier"), "Nouveau Négoce");
    await user.type(screen.getByLabelText("Quantity"), "500");
    await user.click(screen.getByRole("button", { name: /Register · send to the quality check/ }));
    expect(await screen.findByText("R-0418 registered. The quality officer and the lab manager are told.")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/work/R-0418"));
    expect((await screen.findAllByText("No code")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("First delivery").length).toBeGreaterThan(0);
  });

  it("the manager gives the code while the quality check is still to come", async () => {
    const { user } = await renderApp("/raw/work/R-0416", { user: "mgr" });
    expect(await screen.findByText("Give this material a code")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save the code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose the material");
    await user.selectOptions(screen.getByLabelText("Material"), "citric");
    await user.click(screen.getByRole("button", { name: "Save the code" }));
    expect(await screen.findByText(/R-0416 now has the code/)).toBeInTheDocument();
    expect((await api.listReceipts(PEOPLE.mgr)).find((r) => r.id === "R-0416")).toMatchObject({ materialId: "citric" });
  });
});

describe("review of 15 December, on the bench and after", () => {
  it("any chemist finishes a colleague's sample, which still says who received it", async () => {
    const { user } = await renderApp("/raw/work/R-0417-3");
    expect(await screen.findByText("S. Fall received this sample")).toBeInTheDocument();
    const r = (await api.listReceipts(PEOPLE.mgr)).find((x) => x.id === "R-0417-3")!, empty = r.tests.find((x) => x.type !== "text" && !r.results[x.id].lab)!;
    await user.type(await lab(empty.name), `${empty.max ?? empty.min}{Enter}`);
    await waitFor(async () => expect(analysts((await api.listReceipts(PEOPLE.mgr)).find((x) => x.id === "R-0417-3")!)).toContain("A. Diop"));
  });

  it("shows the lots of one delivery, each leading to its own results", async () => {
    await renderApp("/raw/work/R-0417", { user: "mgr" });
    const lots = within(await screen.findByRole("navigation", { name: "Lots of this delivery" })).getAllByRole("link");
    expect(lots.map((a) => a.getAttribute("href"))).toEqual([1, 2, 3].map((n) => `/raw/work/R-0417-${n}`));
    expect(lots[0]).toHaveAttribute("aria-current", "page");
  });

  it("keeps the results of the first sample in their own dated column beside the second", async () => {
    await renderApp("/raw/work/R-0407", { user: "mgr" });
    const table = await screen.findByRole("table", { name: "Tests" });
    expect(within(table).getByRole("columnheader", { name: /^Sample 1\s*\d\d\/\d\d/ })).toBeInTheDocument();
    expect(within(table).getByRole("columnheader", { name: /^Sample 2/ })).toBeInTheDocument();
  });

  it("takes a certificate at any stage, from anyone who sees the record", async () => {
    const { user } = await renderApp("/raw/work/R-0414", { user: "wh" });
    await user.click(await screen.findByRole("button", { name: "Attach certificate" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Attach certificate" })).not.toBeInTheDocument());
    expect((await api.listReceipts(PEOPLE.mgr)).find((r) => r.id === "R-0414")!.coa).toMatch(/\.pdf$/);
  });

  it("takes a remark from production on an accepted delivery", async () => {
    const { user } = await renderApp("/raw/work/R-0408", { user: "mgr" });
    await user.click(await screen.findByRole("button", { name: "Add a remark" }));
    await user.click(screen.getByRole("button", { name: "Save the remark" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Write the remark");
    await user.type(screen.getByLabelText("What happened during production?"), "Mousse à froid");
    await user.click(screen.getByRole("button", { name: "Save the remark" }));
    expect(await screen.findByText("Mousse à froid")).toBeInTheDocument();
  });
});

describe("after the review of these changes", () => {
  afterEach(() => { vi.useRealTimers(); });
  /** Ten seconds later, without waiting for them: only the date moves. */
  const later = () => { const at = Date.now() + 11_000; vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(at); };

  it("the warehouse's bell counts the decision the moment it is passed on", async () => {
    const { user } = await renderApp("/raw/work/R-0411", { user: "mgr" });
    await user.click(await screen.findByRole("radio", { name: /Reject/ }));
    await user.type(screen.getByRole("textbox", { name: "Reason" }), "Humidité");
    await user.click(screen.getByRole("button", { name: /^Reject/ }));
    await screen.findByRole("heading", { level: 2, name: "Shipment rejected" });
    await user.click(screen.getByTitle("Switch demo user"));
    await user.click(document.querySelector('[data-user="wh"]')!);
    expect(await screen.findByRole("button", { name: "Alerts, 1 unread" })).toBeInTheDocument();
    later();
    expect(await screen.findByRole("button", { name: "Alerts, 2 unread" }, { timeout: 4000 })).toBeInTheDocument();
  });

  it("an approved sample names the material it became without a reload", async () => {
    const { user, router } = await renderApp("/raw/samples/ECH-013", { user: "mgr" });
    await user.click(await screen.findByRole("radio", { name: /Test it/ }));
    await user.type(screen.getByLabelText(/Add tests by typing/), "pH 5 - 7{Enter}");
    await user.click(screen.getByRole("button", { name: /Send to distribution/ }));
    expect(await screen.findByText("ECH-013 sent to distribution")).toBeInTheDocument();
    await api.assignSample(PEOPLE.dep, "ECH-013", ["A. Diop"]);
    const r = await api.takeSample(PEOPLE.chem, "ECH-013", "");
    await api.setResult(PEOPLE.chem, "ECH-013", r.tests[0].id, "lab", "6");
    later();
    await user.click(screen.getByTitle("Switch demo user"));
    await user.click(document.querySelector('[data-user="dep"]')!);
    await act(() => router.navigate("/raw/samples/ECH-013"));
    await user.click(await screen.findByRole("button", { name: "Approve the certificate" }));
    await screen.findByRole("heading", { name: "Sample approved" });
    later();
    expect(await screen.findByText("Added to the materials list", {}, { timeout: 4000 })).toBeInTheDocument();
  });

  it("the warehouse chooses between a delivery and a lab sample, and a sample leaves its sight", async () => {
    const { user, router } = await renderApp("/raw/work/new", { user: "wh" });
    await user.click(await screen.findByRole("radio", { name: "Lab sample" }));
    await user.type(screen.getByLabelText("Material name"), "Huile de baobab");
    await user.type(screen.getByLabelText("Quantity"), "1");
    await user.click(screen.getByRole("button", { name: /Register the sample/ }));
    expect(await screen.findByText("ECH-014 registered and sent to the lab manager")).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/work"));
    expect(screen.queryByText("Huile de baobab")).not.toBeInTheDocument();
  });

  it("the quality officer reads that a new sample is wanted", async () => {
    const { user } = await renderApp("/raw/work/R-0411", { user: "mgr" });
    await user.click(await screen.findByRole("radio", { name: /new sample/i }));
    await user.click(screen.getByRole("button", { name: /new sample/i }));
    await user.click(screen.getByTitle("Switch demo user"));
    await user.click(document.querySelector('[data-user="qc"]')!);
    // it is work to do, not something to look up under "In progress"
    await user.click(await screen.findByRole("link", { name: /R-0411/ }));
    expect((await screen.findAllByText("New sample requested")).length).toBeGreaterThan(0);
    expect(screen.getByText(/Please take it/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /New sample taken/ }));
    await waitFor(async () => expect((await api.listReceipts(PEOPLE.mgr)).find((r) => r.id === "R-0411")?.rounds.at(-1)?.taken?.by).toBe(PEOPLE.qc.name));
  });

  it("does not tell the warehouse how many decisions wait, and says when a check is followed by the code", async () => {
    const view = await renderApp("/raw/work", { user: "wh" });
    await title("All caught up");
    expect(screen.queryByText("Decision or approval")).not.toBeInTheDocument();
    view.unmount();
    await renderApp("/raw/work/R-0416", { user: "qc" });
    expect(await screen.findByText("It then waits for its code")).toBeInTheDocument();
  });

  it("starting from a line of the list and changing the supplier lets go of the line", async () => {
    const { user } = await renderApp("/raw/expected", { user: "wh" });
    await user.click(await screen.findByRole("button", { name: /Register arrival: .*BC-1201/ }));
    expect(await screen.findByText(/It will be ticked off the list/)).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: /Atlas Chimie/ }));
    expect(screen.queryByText(/It will be ticked off the list/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Order number/)).toHaveValue("");
  });

  it("every unit a material can have is in the list of units", async () => {
    const { user } = await renderApp("/raw/work/new", { user: "wh" });
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "glyc{Enter}");
    await user.click(screen.getAllByRole("radio", { name: /Boreal Chemicals/ })[0]);
    expect(within(screen.getByLabelText("Unit")).getAllByRole("option").map((o) => o.textContent)).toEqual(["kg", "t", "g", "L", "mL", "pcs"]);
  });

  it("says that the quantity of a lot is the whole delivery's", async () => {
    await renderApp("/raw/work/R-0417-1", { user: "mgr" });
    expect((await screen.findByText(/3 lots together/)).textContent).toMatch(/9\s000 kg · 3 lots together/);
  });
});
