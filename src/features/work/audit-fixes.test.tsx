/* The screens added after the audit of 17 December: what was lost, could not be written or could not be corrected. */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { api } from "@/api/client";
import { PEOPLE } from "@/api/seed";
import { evaluate } from "@/domain/rules";
import { renderApp } from "@/test/render";

const title = (name: string | RegExp) => screen.findByRole("heading", { level: 2, name });
const record = async (id: string) => (await api.listReceipts(PEOPLE.mgr)).find((r) => r.id === id)!;
type User = Awaited<ReturnType<typeof renderApp>>["user"];
const become = async (user: User, role: string) => { await user.click(screen.getByTitle("Switch demo user")); await user.click(document.querySelector(`[data-user="${role}"]`)!); };

describe("a known material from a supplier who is not approved", () => {
  it("is registered with the supplier's name; the lab manager approves him on the record", async () => {
    const { user, router } = await renderApp("/raw/work/new", { user: "wh" });
    await user.type(await screen.findByRole("combobox", { name: "Material name or code" }), "MP-0020");
    await user.keyboard("{Enter}");
    await user.click(await screen.findByRole("radio", { name: "Another supplier" }));
    await user.type(screen.getByLabelText("Quantity"), "40");
    await user.click(screen.getByRole("button", { name: /Register · send/ }));
    expect(await screen.findByText("Write the name of the supplier")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Supplier"), "Sunchem Africa");
    await user.click(screen.getByRole("button", { name: /Register · send/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/raw/work/R-0418"));
    expect((await screen.findAllByText("Supplier to approve")).length).toBeGreaterThan(0);
    // the warehouse is told nothing to do about it
    expect(screen.queryByRole("button", { name: "Approve this supplier" })).not.toBeInTheDocument();
    await become(user, "mgr");
    await router.navigate("/raw/work/R-0418");
    await user.click(await screen.findByRole("button", { name: "Approve this supplier" }));
    await waitFor(() => expect(screen.queryByText("Supplier to approve")).not.toBeInTheDocument());
    const m = (await api.listMaterials()).find((x) => x.code === "MP-0020")!;
    expect(m.suppliers).toContain((await record("R-0418")).supplierId);
  });
});

describe("correcting a registration", () => {
  it("the warehouse corrects the quantity before the quality check, and the log says what it was", async () => {
    const { user, router } = await renderApp("/raw/work/R-0415", { user: "wh" });
    await title("Parfum citron vert");
    await user.click(screen.getByRole("link", { name: "Correct the registration" }));
    const qty = await screen.findByLabelText("Quantity");
    expect(qty).toHaveValue("250");
    await user.clear(qty);
    await user.type(qty, "205");
    await user.click(screen.getByRole("button", { name: "Save the correction" }));
    expect(await title("Parfum citron vert")).toBeInTheDocument();
    expect(router.state.location.search).toBe("");
    expect((await record("R-0415")).qty).toBe("205");
    await user.click(screen.getByRole("button", { name: "Details" }));
    expect(await screen.findByText("Quantity corrected: 250 kg → 205 kg")).toBeInTheDocument();
  });

  it("after the quality check only the lab manager can, and not the material or the supplier", async () => {
    const { user, router } = await renderApp("/raw/work/R-0414?correct=1", { user: "wh" });
    // the address alone opens nothing
    expect(await screen.findByRole("button", { name: "Details" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Correct the registration" })).not.toBeInTheDocument();
    await become(user, "mgr");
    await router.navigate("/raw/work/R-0414?correct=1");
    expect(await title("Correct the registration")).toBeInTheDocument();
    expect(screen.getByText(/can no longer be changed here/)).toBeInTheDocument();
    expect(screen.queryByText("From which supplier?")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^Expiry date/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("button", { name: "Details" })).toBeInTheDocument();
  });

  it("the lab corrects the name of a sample", async () => {
    const { user } = await renderApp("/raw/samples/ECH-013?correct=1", { user: "mgr" });
    const name = await screen.findByLabelText("Material name");
    await user.clear(name);
    await user.type(name, "Argile verte");
    await user.click(screen.getByRole("button", { name: "Save the correction" }));
    expect(await title("Argile verte")).toBeInTheDocument();
    expect((await record("ECH-013")).log.find((l) => l.key === "log.fixed")?.args).toEqual({ field: "fix.f.material", from: "Argile blanche (kaolin)", to: "Argile verte" });
  });
});

describe("what the chemist observed", () => {
  it("is written on a test and on the whole sample, and stands in the report", async () => {
    const { user } = await renderApp("/raw/work/R-0412");
    await user.click(await screen.findByRole("button", { name: "Observation on pH" }));
    await user.type(screen.getByRole("textbox", { name: "Observation on pH" }), "mesuré à 25 °C{Enter}");
    expect(await screen.findByRole("button", { name: "Observation on pH: mesuré à 25 °C" })).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^General observation/), "Fût légèrement bombé");
    await user.tab();
    await waitFor(async () => expect((await record("R-0412")).note).toBe("Fût légèrement bombé"));
  });

  it("is not shown outside the lab", async () => {
    await renderApp("/raw/work/R-0412", { user: "qc" });
    await title("Sodium lauryl éther sulfate 70 %");
    expect(screen.queryByText(/observation/i, { selector: "button, label" })).not.toBeInTheDocument();
  });
});

describe("extra trials", () => {
  it("take properties under heat and under light; a failed one is named to the manager and kept after a new sample", async () => {
    const { user, router } = await renderApp("/raw/work/R-0409");
    await title("Carbonate de soude léger");
    await user.click(screen.getByRole("button", { name: "Add a property under light" }));
    const props = () => screen.getAllByLabelText(/· Property$/);
    await waitFor(() => expect(props()).toHaveLength(3));
    fireEvent.change(props()[2], { target: { value: "pH" } });
    const rows = props().length;
    for (let i = 0; i < rows; i++) {
      fireEvent.change(document.getElementById(`after-${i}`)!, { target: { value: i === 2 ? "11" : "inchangé" } });
      await user.click(document.getElementById(`sv${i}-${i === 2 ? "nok" : "ok"}`)!);
    }
    await user.click(document.getElementById("pv-ok")!);
    await user.click(screen.getByRole("button", { name: "Finish the trials" }));
    await waitFor(async () => expect(evaluate(await record("R-0409")).state).toBe("decision"));
    await become(user, "mgr");
    await router.navigate("/raw/work/R-0409");
    const why = (await screen.findByText("Why it is on your list")).closest("section")!;
    expect(within(why).getByText(/Stability test · Light · /)).toHaveTextContent("Stability test · Light · pH: Does not conform");
    await user.click(screen.getByRole("radio", { name: /new sample/i }));
    await user.click(screen.getByRole("button", { name: /new sample/i }));
    await waitFor(async () => expect((await record("R-0409")).rounds).toHaveLength(1));
    const r = await record("R-0409");
    expect(r.rounds[0].extras?.stab?.rows[2]).toMatchObject({ prop: "pH", after: "11", verdict: "nok" });
    await router.navigate("/raw/work/R-0409");
    expect(await screen.findByText("Trials of Sample 1")).toBeInTheDocument();
  });

  it("the manager is warned when a concession goes ahead without them, and the record says so", async () => {
    const { user, router } = await renderApp("/raw/work/new", { user: "wh" });
    // a material that needs trials fails a test before they start
    const actor = PEOPLE, m = (await api.listMaterials()).find((x) => x.prod && x.stab)!;
    const input = { materialId: m.id, supplierId: m.suppliers[0], name: "", details: "", supplier: "", trade: "", maker: "", origin: "", qty: "10", unit: "kg", order: "", prodDate: "", expDate: "", obs: "", coa: "", application: "" };
    const { id } = await api.registerReceipt(actor.wh, input);
    await api.checkQuality(actor.qc, id, { quantity: true, packaging: true, prodDates: true, expDates: true, notes: "", samples: 1, lots: [{ lot: "L1", prodDate: "", expDate: "" }] });
    await api.assignSample(actor.mgr, id, [actor.chem.name]);
    await api.takeSample(actor.chem, id, "");
    for (const x of m.tests) await api.setResult(actor.chem, id, x.id, "lab", x.type === "text" ? "nok" : String(x.type === "min" ? x.min : x.max));
    await become(user, "mgr");
    await router.navigate(`/raw/work/${id}`);
    await title(m.name);
    await user.click(await screen.findByRole("radio", { name: /concession/ }));
    expect(await screen.findByText(/The extra trials are not finished: Production trial, Stability test/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Reason"), "Usage limité");
    await user.click(screen.getByRole("button", { name: /concession/ }));
    expect(await screen.findByText("Accepted without waiting for: Production trial, Stability test")).toBeInTheDocument();
  });
});

describe("one lot of a delivery", () => {
  it("is rejected as a lot, not as the shipment", async () => {
    const { user } = await renderApp("/raw/work/R-0417-1", { user: "mgr" });
    await user.click(await screen.findByRole("radio", { name: /Reject this lot/ }));
    await user.type(screen.getByLabelText("Reason"), "Emballage souillé");
    await user.click(screen.getByRole("button", { name: "Reject this lot" }));
    expect(await title("Lot rejected")).toBeInTheDocument();
    expect(screen.queryByText("Shipment rejected")).not.toBeInTheDocument();
  });
});

describe("finding things again", () => {
  it("the alerts list is complete", async () => {
    const { user } = await renderApp("/raw/work", { user: "chem" });
    for (let i = 0; i < 4; i++) await api.registerSample(PEOPLE.mgr, { name: "Essai " + i, kind: "raw", trade: "", source: "", maker: "", origin: "", qty: "1", unit: "kg", coa: "", purpose: "later", note: "" });
    await become(user, "mgr");
    const count = (await api.listNotices("mgr")).length;
    expect(count).toBeGreaterThan(6);
    await user.click(screen.getByRole("button", { name: /^Alerts/ }));
    const list = (await screen.findByRole("heading", { name: "Alerts" })).parentElement!;
    await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(count));
  });

  it("search finds a delivery by its order number and by the material's code", async () => {
    const { user } = await renderApp("/raw/work", { user: "chem" });
    await user.click(screen.getByRole("button", { name: /Search receipts/ }));
    await user.type(await screen.findByRole("combobox"), "BC-1164");
    expect((await screen.findAllByRole("option", { name: /Carbonate de soude/ })).length).toBeGreaterThan(0);
    await user.clear(screen.getByRole("combobox"));
    await user.type(screen.getByRole("combobox"), "MP-0031");
    expect((await screen.findAllByRole("option", { name: /Carbonate de soude/ })).length).toBeGreaterThan(0);
  });
});
