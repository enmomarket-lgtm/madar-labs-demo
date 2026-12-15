import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderApp } from "@/test/render";

describe("bag labels", () => {
  it("fills in a bag, shows its label as it will print, and moves to the next bag", async () => {
    const { user } = await renderApp("/labels", { user: "wh" });
    const preview = await screen.findByRole("region", { name: "The label as it will print" });
    // what the client's paper form has printed on it already
    expect(within(preview).getByText("SER-PET LINE")).toBeInTheDocument();
    expect(within(preview).getByText("Pet Flex")).toBeInTheDocument();
    expect(within(preview).queryByRole("img", { name: /QR code/ })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Batch No."), "263");
    await user.type(screen.getByLabelText("Bag No."), "12");
    await user.type(screen.getByLabelText("Gross weight (kg)"), "520");
    await user.click(screen.getByRole("radio", { name: "A+" }));
    expect(within(preview).getByText("263")).toBeInTheDocument();
    expect(within(preview).getByText("520")).toBeInTheDocument();
    expect(within(preview).getByText("A+")).toHaveTextContent("A+ (selected)");
    expect(within(preview).getByRole("img", { name: /QR code/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next bag" }));
    expect(screen.getByLabelText("Bag No.")).toHaveValue("13");
    expect(screen.getByLabelText("Batch No.")).toHaveValue("263");
    expect(screen.getByLabelText("Gross weight (kg)")).toHaveValue("");
    expect(within(screen.getByRole("radiogroup", { name: "Quality grade" })).getByRole("radio", { name: "By hand" })).toBeChecked();

    // in the demo, printing is announced, not done
    await user.click(screen.getByRole("button", { name: "Print label" }));
    expect(await screen.findByText("Simulated: the product will print this page.")).toBeInTheDocument();
  });

  it("says what is wrong before printing", async () => {
    const { user } = await renderApp("/labels");
    const weight = await screen.findByLabelText("Gross weight (kg)");
    await user.type(weight, "abc");
    expect(screen.queryByText("Enter the weight in kilograms, for example 520.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Print label" }));
    expect(screen.getByText("Enter the weight in kilograms, for example 520.")).toBeInTheDocument();
    expect(weight).toHaveFocus();
    expect(weight).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("Simulated: the product will print this page.")).not.toBeInTheDocument();
  });

  it("prints in English whatever the language of the screen", async () => {
    await renderApp("/labels", { lang: "ar" });
    const preview = await screen.findByRole("region", { name: "الملصق كما سيُطبع" });
    expect(within(preview).getByRole("article")).toHaveAttribute("dir", "ltr");
    expect(within(preview).getByText("Gross Weight")).toBeInTheDocument();
  });

  it("is a page of the rail for everyone, and on the home page", async () => {
    const archive = await renderApp("/archive", { user: "pur" });
    expect(await screen.findByRole("link", { name: "Labels" })).toHaveAttribute("href", "/labels");
    archive.unmount();
    const { unmount } = await renderApp("/", { user: "qc" });
    expect(await screen.findByRole("link", { name: "Finished-product bag labels" })).toHaveAttribute("href", "/labels");
    unmount();
  });
});
