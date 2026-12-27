/* What a real server changes for the screens: someone signs in, a request can be refused, a list can fail to load. */
/* The stand-in server is made to answer as a real one would; the screens are the same. */
import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/api/client";
import { ApiError } from "@/api/lab-api";
import { PEOPLE } from "@/api/seed";
import { renderApp } from "@/test/render";

afterEach(() => { vi.restoreAllMocks(); });

/** As where there are accounts: nobody is chosen from a list, and at first nobody is signed in. */
const withAccounts = (signedIn: keyof typeof PEOPLE | null = null) => {
  vi.spyOn(api, "listDemoPeople").mockResolvedValue([]);
  return vi.spyOn(api, "me").mockResolvedValue(signedIn ? PEOPLE[signedIn] : null);
};

describe("signing in, where there are accounts", () => {
  it("shows the sign-in page to someone who is not signed in, and asks nothing about the lab", async () => {
    withAccounts();
    const receipts = vi.spyOn(api, "listReceipts"), materials = vi.spyOn(api, "listMaterials");
    await renderApp("/raw/work");
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(receipts).not.toHaveBeenCalled();
    expect(materials).not.toHaveBeenCalled();
  });

  it("asks for both fields before anything is sent, then opens the program as the person the server names", async () => {
    withAccounts();
    const { user } = await renderApp("/");
    const signIn = vi.spyOn(api, "signIn").mockResolvedValue(PEOPLE.mgr);
    await user.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Enter your username.")).toBeInTheDocument();
    expect(signIn).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("Username"), " f.haddad ");
    await user.type(screen.getByLabelText("Password"), "secret-words{Enter}");
    expect(signIn).toHaveBeenCalledWith({ username: "f.haddad", password: "secret-words" });
    // the lab manager's own home: the materials list is theirs alone
    expect(await screen.findByText("F. Haddad")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Sign in" })).not.toBeInTheDocument();
  });

  it("says a wrong name or password beside the form, without saying which, and keeps what was typed", async () => {
    withAccounts();
    const { user } = await renderApp("/");
    vi.spyOn(api, "signIn").mockRejectedValue(new ApiError("unauthorized", "bad credentials"));
    await user.type(await screen.findByLabelText("Username"), "f.haddad");
    await user.type(screen.getByLabelText("Password"), "wrong{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong username or password.");
    expect(screen.getByLabelText("Username")).toHaveValue("f.haddad");
    // the general "not saved" message is for the lab's records, not for this form
    expect(screen.queryByText("Not saved. Try again.")).not.toBeInTheDocument();
  });

  it("says so when the server cannot be reached at all, and asks again on request", async () => {
    vi.spyOn(api, "listDemoPeople").mockResolvedValue([]);
    const me = vi.spyOn(api, "me").mockRejectedValue(new ApiError("network"));
    const { user } = await renderApp("/");
    expect(await screen.findByRole("heading", { name: "The server cannot be reached" }, { timeout: 8000 })).toBeInTheDocument();
    me.mockResolvedValue(null);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });

  it("offers to sign out instead of the demo's people, and leaves nothing of the lab on screen afterwards", async () => {
    withAccounts("chem");
    const signOut = vi.spyOn(api, "signOut").mockResolvedValue();
    const { user } = await renderApp("/raw/work/R-0412");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    await user.click(screen.getByTitle("A. Diop"));
    expect(screen.queryByText("Switch demo user")).not.toBeInTheDocument();
    vi.mocked(api.me).mockResolvedValue(null);
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByText(/Sodium lauryl éther sulfate/)).not.toBeInTheDocument();
  });

  it("stays signed in, and says so, when the server did not confirm the sign-out", async () => {
    withAccounts("chem");
    vi.spyOn(api, "signOut").mockRejectedValue(new ApiError("network"));
    const { user } = await renderApp("/raw/work/R-0412");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    await user.click(screen.getByTitle("A. Diop"));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(await screen.findByText(/You are still signed in/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ })).toBeInTheDocument();
  });

  it("goes back to the sign-in page when any request is refused because the session has ended", async () => {
    withAccounts("chem");
    const { user } = await renderApp("/raw/work/R-0412");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    vi.spyOn(api, "setResult").mockRejectedValue(new ApiError("unauthorized"));
    await user.type(screen.getByLabelText("Lab result for Fer"), "2{Enter}");
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByText(/Sodium lauryl éther sulfate/)).not.toBeInTheDocument();
  });

  it("the same when it is a list that is refused, not a change", async () => {
    withAccounts("chem");
    await renderApp("/raw/work/R-0412");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    vi.spyOn(api, "listReceipts").mockRejectedValue(new ApiError("unauthorized"));
    // someone else changed the lab: the list is asked for again, and this time it is refused
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v5" })); });
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });
});

describe("the browser-only demo", () => {
  it("opens with no sign-in page, as the person last chosen, and offers its people in the menu", async () => {
    const { user } = await renderApp("/", { user: "qc" });
    expect(screen.queryByRole("heading", { name: "Sign in" })).not.toBeInTheDocument();
    await user.click(screen.getByTitle("Switch demo user"));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getAllByRole("menuitemradio").map((x) => x.getAttribute("data-user"))).toEqual(["wh", "qc", "dep", "chem", "mgr"]);
    expect(within(menu).getByRole("menuitemradio", { name: /M\. Ndiaye/ })).toBeChecked();
    expect(within(menu).queryByRole("menuitem", { name: "Sign out" })).not.toBeInTheDocument();
    // chosen there, the person is remembered for the next visit
    await user.click(within(menu).getByRole("menuitemradio", { name: /F\. Haddad/ }));
    await waitFor(async () => expect((await api.me())?.id).toBe("mgr"));
  });
});

describe("a request the server refuses", () => {
  it.each([
    ["conflict", "Someone else changed this meanwhile. It was loaded again: check it, then repeat your change."],
    ["forbidden", "You are not allowed to do this."],
    ["not_found", "This record no longer exists."],
    ["network", "The server cannot be reached. Check the connection and try again."],
    ["server", "The server had a problem. Try again in a moment."],
    ["invalid", "Not saved: it was not accepted. Check what you entered."],
  ] as const)("%s is told by its reason", async (code, words) => {
    const { user } = await renderApp("/raw/work/R-0412");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    vi.spyOn(api, "setResult").mockRejectedValue(new ApiError(code, "the server's own words, for its log"));
    await user.type(screen.getByLabelText("Lab result for Fer"), "2{Enter}");
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(screen.queryByText(/the server's own words/)).not.toBeInTheDocument();
  });

  it("a fault that is not a refusal keeps the plain message", async () => {
    const { user } = await renderApp("/raw/work/R-0412");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    vi.spyOn(api, "setResult").mockRejectedValue(new TypeError("x is undefined"));
    await user.type(screen.getByLabelText("Lab result for Fer"), "2{Enter}");
    expect(await screen.findByText("Not saved. Try again.")).toBeInTheDocument();
  });

  it("after a conflict the record is asked for again, so the screen shows what is there now", async () => {
    const { user } = await renderApp("/raw/work/R-0412");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    const list = vi.spyOn(api, "listReceipts");
    vi.spyOn(api, "setResult").mockRejectedValue(new ApiError("conflict"));
    const before = list.mock.calls.length;
    await user.type(screen.getByLabelText("Lab result for Fer"), "2{Enter}");
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
  });
});

describe("a list that cannot be loaded", () => {
  it("says so in place of waiting for ever, and loads when asked again", async () => {
    const list = vi.spyOn(api, "listReceipts").mockRejectedValue(new ApiError("network"));
    const { user } = await renderApp("/raw/work");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The data could not be loaded. The server cannot be reached. Check the connection and try again.");
    list.mockRestore();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: /R-0412/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("keeps what was already shown when it can only not be brought up to date", async () => {
    await renderApp("/raw/work/R-0412");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    vi.spyOn(api, "listReceipts").mockRejectedValue(new ApiError("server"));
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v5" })); });
    expect(await screen.findByRole("alert")).toHaveTextContent("The server had a problem.");
    expect(screen.getByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ })).toBeInTheDocument();
  });
});

describe("a change made by someone else", () => {
  it("asks again only for what that kind of change touches", async () => {
    let tell: (topic: string) => void = () => undefined;
    const stop = vi.fn();
    vi.spyOn(api, "watch").mockImplementation((onChange) => { tell = onChange; return stop; });
    const { unmount } = await renderApp("/raw/materials", { user: "mgr" });
    await screen.findByRole("link", { name: /Glycérine végétale/ });
    const materials = vi.spyOn(api, "listMaterials"), receipts = vi.spyOn(api, "listReceipts");
    act(() => tell("catalog"));
    await waitFor(() => expect(materials).toHaveBeenCalled());
    expect(receipts).not.toHaveBeenCalled();
    act(() => tell("receipts"));
    await waitFor(() => expect(receipts).toHaveBeenCalled());
    // nobody listens once the program is closed
    unmount();
    expect(stop).toHaveBeenCalled();
  });
});

describe("the short lists of the forms", () => {
  it("the chemists a sample can be given to are the server's, not a list built into the page", async () => {
    vi.spyOn(api, "listLookups").mockResolvedValue({ chemists: ["A. Diop", "B. Cissé"], departments: [], properties: [] });
    await renderApp("/raw/work/R-0414", { user: "dep" });
    expect(await screen.findByRole("checkbox", { name: /B\. Cissé/ })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /S\. Fall/ })).not.toBeInTheDocument();
  });
});
