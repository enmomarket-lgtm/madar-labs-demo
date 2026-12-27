/* What a real server changes for the screens: someone signs in, a request can be refused, a list can fail to load. */
/* The stand-in server is made to answer as a real one would; the screens are the same. */
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetEverythingBut, meKey, useSignIn } from "@/api/auth";
import { api } from "@/api/client";
import { ApiError } from "@/api/lab-api";
import { PEOPLE } from "@/api/seed";
import { createClient } from "@/app/providers";
import { renderApp } from "@/test/render";

afterEach(() => { vi.restoreAllMocks(); onlineManager.setOnline(true); });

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
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Wrong username or password.");
    expect(screen.getByLabelText("Username")).toHaveValue("f.haddad");
    // both fields are in doubt, so a screen reader hears the reason on either
    expect(screen.getByLabelText("Username")).toHaveAccessibleDescription("Wrong username or password.");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("Wrong username or password.");
    // sent with the button this time: the caret is still put where the mistake most often is
    await user.clear(screen.getByLabelText("Password"));
    await user.type(screen.getByLabelText("Password"), "wrong again");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("alert");
    await waitFor(() => expect(screen.getByLabelText("Password")).toHaveFocus());
  });

  it("leaves the keyboard where the person went while the answer was on its way", async () => {
    withAccounts();
    const { user } = await renderApp("/");
    let refuse: () => void = () => undefined;
    vi.spyOn(api, "signIn").mockReturnValue(new Promise((_, fail) => { refuse = () => fail(new ApiError("unauthorized")); }));
    await user.type(await screen.findByLabelText("Username"), "f.hadad");
    await user.type(screen.getByLabelText("Password"), "secret");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    // they saw the slip in the name and went back to it
    await user.click(screen.getByLabelText("Username"));
    await act(async () => { refuse(); });
    await screen.findByRole("alert");
    expect(screen.getByLabelText("Username")).toHaveFocus();
  });

  it("says a server out of reach beside the form too; the general message is for the lab's records, not for this form", async () => {
    withAccounts();
    const general = vi.spyOn(toast, "error");
    const { user } = await renderApp("/");
    vi.spyOn(api, "signIn").mockRejectedValue(new ApiError("network"));
    await user.type(await screen.findByLabelText("Username"), "f.haddad");
    await user.type(screen.getByLabelText("Password"), "secret{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(/cannot be reached|Check the connection/i);
    expect(general).not.toHaveBeenCalled();
  });

  it("does not keep the password once the person is in", async () => {
    const client = new QueryClient();
    vi.spyOn(api, "signIn").mockResolvedValue(PEOPLE.mgr);
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, unmount } = renderHook(() => useSignIn(), { wrapper });
    await act(() => result.current.mutateAsync({ username: "f.haddad", password: "secret-words" }));
    // the page that asked is gone: so is what it sent
    unmount();
    await waitFor(() => expect(JSON.stringify(client.getMutationCache().getAll().map((m) => m.state.variables))).not.toContain("secret-words"));
    expect(client.getMutationCache().getAll()).toHaveLength(0);
  });

  it("says so when the server cannot be reached at all, and asks again on request", async () => {
    vi.spyOn(api, "listDemoPeople").mockResolvedValue([]);
    const me = vi.spyOn(api, "me").mockRejectedValue(new ApiError("network"));
    const { user } = await renderApp("/");
    expect(await screen.findByRole("heading", { name: "The server cannot be reached" }, { timeout: 8000 })).toBeInTheDocument();
    // asked again: the page stays as it is, with the keyboard on the button, until there is an answer
    let answer: (who: null) => void = () => undefined;
    me.mockReturnValue(new Promise((r) => { answer = r; }));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByRole("heading", { name: "The server cannot be reached" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
    await act(async () => { answer(null); });
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
  });

  it("says it again when asking again fails again, without taking the keyboard off the button", async () => {
    vi.spyOn(api, "listDemoPeople").mockResolvedValue([]);
    vi.spyOn(api, "me").mockRejectedValue(new ApiError("network"));
    const { user } = await renderApp("/");
    await screen.findByRole("heading", { name: "The server cannot be reached" }, { timeout: 8000 });
    const first = screen.getByRole("alert");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    // a screen reader reads what is put on the page, not what stays: the same words are put there again
    await waitFor(() => expect(screen.getByRole("alert")).not.toBe(first), { timeout: 8000 });
    expect(screen.getByRole("alert")).toHaveTextContent("The server cannot be reached");
    expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
  }, 20_000);

  it("offers to sign out instead of the demo's people, and leaves nothing of the lab on screen afterwards", async () => {
    withAccounts("chem");
    const signOut = vi.spyOn(api, "signOut").mockResolvedValue();
    const { user } = await renderApp("/raw/work/R-0412");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    // nothing on the screen calls the lab's own data a demo
    expect(screen.queryByText("Demo · simulated data")).not.toBeInTheDocument();
    await user.click(screen.getByTitle("A. Diop"));
    expect(screen.queryByText("Switch demo user")).not.toBeInTheDocument();
    vi.mocked(api.me).mockResolvedValue(null);
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(signOut).toHaveBeenCalled();
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByText(/Sodium lauryl éther sulfate/)).not.toBeInTheDocument();
    // the next person is shown nothing that was kept from this one: every list is asked for again, in their name
    const receipts = vi.spyOn(api, "listReceipts");
    vi.spyOn(api, "signIn").mockResolvedValue(PEOPLE.mgr);
    vi.mocked(api.me).mockResolvedValue(PEOPLE.mgr);
    await user.type(screen.getByLabelText("Username"), "f.haddad");
    await user.type(screen.getByLabelText("Password"), "secret{Enter}");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    expect(receipts).toHaveBeenCalled();
    expect(receipts.mock.calls.every(([actor]) => actor.id === "mgr")).toBe(true);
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
    const refused = vi.spyOn(api, "listReceipts").mockRejectedValue(new ApiError("unauthorized"));
    // nothing may say "the data could not be loaded" on the way out: it was not a fault
    const said: string[] = [];
    const watcher = new MutationObserver(() => { const text = document.querySelector("[role=alert]")?.textContent; if (text) said.push(text); });
    watcher.observe(document.body, { childList: true, subtree: true });
    // someone else changed the lab: the list is asked for again, and this time it is refused
    act(() => { window.dispatchEvent(new StorageEvent("storage", { key: "madar-labs-db-v5" })); });
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    // refused once is enough: it is not asked a second time on the way out
    await new Promise((r) => setTimeout(r, 50));
    watcher.disconnect();
    expect(refused).toHaveBeenCalledTimes(1);
    expect(said).toEqual([]);
  });

  it("clears a screen nobody is at once the session has ended: a refused stream of changes makes the page ask who is signed in", async () => {
    const me = withAccounts("chem");
    let tell: (topic: string) => void = () => undefined;
    const stop = vi.fn();
    vi.spyOn(api, "watch").mockImplementation((onChange) => { tell = onChange; return stop; });
    await renderApp("/raw/work/R-0412");
    await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ });
    const receipts = vi.spyOn(api, "listReceipts"), asked = me.mock.calls.length;
    // the server is only restarting: no answer says nothing, and the screen stays
    me.mockRejectedValue(new ApiError("network"));
    act(() => tell("refused"));
    await waitFor(() => expect(me).toHaveBeenCalledTimes(asked + 1));
    await new Promise((r) => setTimeout(r, 150));
    expect(screen.getByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ })).toBeInTheDocument();
    // still the same person: nothing is asked again for it
    me.mockResolvedValue(PEOPLE.chem);
    act(() => tell("refused"));
    await waitFor(() => expect(me).toHaveBeenCalledTimes(asked + 2));
    await new Promise((r) => setTimeout(r, 150));
    expect(receipts).not.toHaveBeenCalled();
    // the session has ended: the sign-in page, with nothing of the lab left, and nobody listening any more
    me.mockResolvedValue(null);
    act(() => tell("refused"));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByText(/Sodium lauryl éther sulfate/)).not.toBeInTheDocument();
    expect(stop).toHaveBeenCalled();
  });

  it("a change still on its way when its sender's session ended does not throw the next person out", async () => {
    const client = createClient();
    client.setQueryData(meKey, PEOPLE.chem);
    const said = vi.spyOn(toast, "error");
    let refuse: () => void = () => undefined;
    const sent = client.getMutationCache().build(client, { mutationFn: () => new Promise((_, fail) => { refuse = () => fail(new ApiError("unauthorized")); }) }).execute(undefined).catch(() => undefined);
    forgetEverythingBut(client, null);
    await new Promise((r) => setTimeout(r, 10));
    forgetEverythingBut(client, PEOPLE.mgr);
    refuse();
    await sent;
    await new Promise((r) => setTimeout(r, 10));
    expect(client.getQueryData(meKey)).toEqual(PEOPLE.mgr);
    expect(said).not.toHaveBeenCalled();
  });
});

describe("the browser-only demo", () => {
  it("opens without a network: its data is in the browser", async () => {
    onlineManager.setOnline(false);
    await renderApp("/raw/work/R-0412");
    expect(await screen.findByRole("heading", { level: 2, name: /Sodium lauryl éther sulfate/ })).toBeInTheDocument();
  });

  it("opens with no sign-in page, as the person last chosen, and offers its people in the menu", async () => {
    const { user } = await renderApp("/", { user: "qc" });
    expect(screen.queryByRole("heading", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.getAllByText("Demo · simulated data").length).toBeGreaterThan(0);
    await user.click(screen.getByTitle("Switch demo user"));
    const menu = await screen.findByRole("menu");
    expect([...menu.querySelectorAll("[data-user]")].map((x) => x.getAttribute("data-user"))).toEqual(["wh", "qc", "dep", "chem", "mgr"]);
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
    // asked again: the message stays, with the keyboard on its button, until there is an answer
    let answer: () => void = () => undefined;
    list.mockReturnValue(new Promise((_, fail) => { answer = () => fail(new ApiError("network")); }));
    const again = screen.getByRole("button", { name: "Try again" });
    await user.click(again);
    expect(screen.getByRole("alert")).toBe(alert);
    expect(again).toHaveFocus();
    expect(again).toHaveAttribute("aria-disabled", "true");
    await act(async () => { answer(); });
    // failed again: the same words are put on the page anew, so they are read out anew; the button is the same one
    await waitFor(() => expect(screen.getByRole("alert")).not.toBe(alert));
    expect(screen.getByRole("alert")).toHaveTextContent("The server cannot be reached.");
    expect(screen.getByRole("button", { name: "Try again" })).toBe(again);
    expect(again).toHaveFocus();
    list.mockRestore();
    await user.click(again);
    expect(await screen.findByRole("link", { name: /R-0412/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    // the message and its button are gone: the keyboard goes on to what was loaded
    await waitFor(() => expect(document.getElementById("content")).toHaveFocus());
  });

  it("asked again, it does not take the keyboard from where the person went meanwhile", async () => {
    const real = api.listReceipts;
    const list = vi.spyOn(api, "listReceipts").mockRejectedValue(new ApiError("network"));
    const { user } = await renderApp("/raw/work");
    await screen.findByRole("alert");
    // the next answer is slow, and good
    let answer: () => void = () => undefined;
    list.mockImplementation((...args) => new Promise((ok) => { answer = () => ok(real(...args)); }));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    // meanwhile the person goes on to something else on the page
    const elsewhere = screen.getAllByRole("link")[0];
    elsewhere.focus();
    await act(async () => { answer(); });
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 100));
    expect(elsewhere).toHaveFocus();
  });

  it("loads by itself when the connection comes back", async () => {
    const list = vi.spyOn(api, "listReceipts").mockRejectedValue(new ApiError("network"));
    await renderApp("/raw/work");
    await screen.findByRole("alert");
    list.mockRestore();
    act(() => { onlineManager.setOnline(false); });
    act(() => { onlineManager.setOnline(true); });
    expect(await screen.findByRole("link", { name: /R-0412/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("says a list out of reach instead of waiting, also when the browser itself knows it is offline", async () => {
    vi.spyOn(api, "listReceipts").mockRejectedValue(new ApiError("network"));
    onlineManager.setOnline(false);
    await renderApp("/raw/work");
    expect(await screen.findByRole("alert")).toHaveTextContent("The server cannot be reached.");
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
  it("to a delivery: the records, the alerts and the lists a decision can add to are asked for again, the rest is not", async () => {
    let tell: (topic: string) => void = () => undefined;
    const stop = vi.fn();
    vi.spyOn(api, "watch").mockImplementation((onChange) => { tell = onChange; return stop; });
    const { unmount } = await renderApp("/raw/materials", { user: "mgr" });
    await screen.findByRole("link", { name: /Glycérine végétale/ });
    const materials = vi.spyOn(api, "listMaterials"), receipts = vi.spyOn(api, "listReceipts"), lookups = vi.spyOn(api, "listLookups");
    act(() => tell("receipts"));
    // an approved sample brings a material, and perhaps a supplier
    await waitFor(() => expect(materials).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(receipts).toHaveBeenCalled());
    expect(lookups).not.toHaveBeenCalled();
    // any other word: everything, since a change to a material reaches the records registered from it
    receipts.mockClear();
    act(() => tell("catalog"));
    await waitFor(() => expect(materials).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(receipts).toHaveBeenCalled());
    await waitFor(() => expect(lookups).toHaveBeenCalled());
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

describe("a change that is refused", () => {
  it("is said once, by its reason, also on the screens that used to say it themselves", async () => {
    const said = vi.spyOn(toast, "error");
    const { user } = await renderApp("/new", { user: "mgr" });
    vi.spyOn(api, "createProject").mockRejectedValue(new ApiError("conflict"));
    await user.click(await screen.findByRole("button", { name: "New product request" }));
    const form = await screen.findByRole("dialog");
    for (const field of within(form).getAllByRole("textbox")) await user.type(field, "x");
    await user.click(within(form).getByRole("button", { name: /Open|Create|Save|Send/ }));
    await waitFor(() => expect(said).toHaveBeenCalled());
    expect(said).toHaveBeenCalledTimes(1);
    expect(said.mock.calls[0][0]).toBe("Someone else changed this meanwhile. It was loaded again: check it, then repeat your change.");
  });
});
