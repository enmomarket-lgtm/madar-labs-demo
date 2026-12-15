import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { Toaster } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meKey } from "@/api/auth";
import type { Account } from "@/api/lab-api";
import type { Person } from "@/domain/types";
import i18n from "@/i18n";
import { AccountMenu } from "./account-menu";
import { AccountsPage } from "./accounts-page";

// who is signed in comes from the session; here it is the lab manager, an administrator
const me: Person = { id: "mgr", name: "F. Haddad", initials: "FH", role: "manager", uid: "u-mgr", username: "fhaddad", admin: true, mustChangePassword: false, email: "f.haddad@madar.test", emailAlerts: true, lang: "en" };
let signedIn = me;
vi.mock("@/app/session", () => {
  const session = () => ({ user: signedIn, userId: signedIn.id, lang: "en", dir: "ltr", theme: "light" });
  return { useSession: session, useOptionalSession: session };
});

const account = (over: Partial<Account>): Account => ({ uid: "u-x", username: "x", name: "X", role: "chem", admin: false, active: true, mustChangePassword: false, createdAt: 0, lastSeenAt: null, email: null, emailAlerts: true, ...over });
const ACCOUNTS = [
  account({ uid: "u-mgr", username: "fhaddad", name: "F. Haddad", role: "mgr", admin: true, email: "f.haddad@madar.test" }),
  account({ uid: "u-diop", username: "adiop", name: "A. Diop", email: "a.diop@madar.test", emailAlerts: false }),
  account({ uid: "u-fall", username: "sfall", name: "S. Fall" }),
];

type Handler = (body: Record<string, unknown>) => [number, unknown];
const fetchMock = vi.fn<typeof fetch>();
const calls: { key: string; body: Record<string, unknown> }[] = [];
/** A server that answers the given requests and nothing else. */
function serve(routes: Record<string, Handler>) {
  fetchMock.mockImplementation((url, init) => {
    const key = `${init?.method ?? "GET"} ${String(url)}`, body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    calls.push({ key, body });
    const [status, answer] = routes[key]?.(body) ?? [404, { error: { code: "not_found", message: key } }];
    return Promise.resolve(new Response(JSON.stringify(answer), { status, headers: { "content-type": "application/json" } }));
  });
}
const sent = (key: string) => calls.filter((c) => c.key === key).map((c) => c.body);
const list: Handler = () => [200, ACCOUNTS];
const mailOn: Handler = () => [200, { on: true, from: "Madar Labs <lab@madar.test>" }];

function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
  return { client, user: userEvent.setup() };
}
const row = async (name: string) => (await screen.findByText(name)).closest("li")!;

beforeEach(async () => { signedIn = me; await i18n.changeLanguage("en"); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { fetchMock.mockReset(); calls.length = 0; vi.unstubAllGlobals(); });

describe("addresses on the accounts page", () => {
  it("shows each account's address, who switched the alerts off, and that the server sends e-mail", async () => {
    serve({ "GET /api/accounts": list, "GET /api/accounts/mail": mailOn });
    show(<AccountsPage />);
    expect(within(await row("A. Diop")).getByText("a.diop@madar.test")).toBeInTheDocument();
    expect(within(await row("A. Diop")).getByText(/e-mail alerts off/)).toBeInTheDocument();
    expect(within(await row("F. Haddad")).queryByText(/e-mail alerts off/)).not.toBeInTheDocument();
    expect(within(await row("S. Fall")).queryByText(/@/)).not.toBeInTheDocument();
    expect(await screen.findByText(/Alerts are also sent by e-mail to the accounts that have an address/)).toBeInTheDocument();
    expect(screen.getByText("Madar Labs <lab@madar.test>")).toBeInTheDocument();
  });

  it("says so when the server is not set up to send e-mail, and offers no test then", async () => {
    serve({ "GET /api/accounts": list, "GET /api/accounts/mail": () => [200, { on: false, from: null }] });
    const { user } = show(<AccountsPage />);
    expect(await screen.findByText(/This server is not set up to send e-mail/)).toBeInTheDocument();
    await user.click(within(await row("A. Diop")).getByRole("button", { name: "Edit A. Diop" }));
    expect(await screen.findByLabelText(/^E-mail/)).toHaveValue("a.diop@madar.test");
    expect(screen.queryByRole("button", { name: "Send a test e-mail" })).not.toBeInTheDocument();
  });

  it("refuses what is not an address before asking the server, then saves the address and the switch", async () => {
    serve({ "GET /api/accounts": list, "GET /api/accounts/mail": mailOn, "PATCH /api/accounts/u-fall": (b) => [200, account({ ...ACCOUNTS[2], email: String(b.email) })] });
    const { user } = show(<AccountsPage />);
    await user.click(within(await row("S. Fall")).getByRole("button", { name: "Edit S. Fall" }));
    // without an address there is nothing to switch on
    expect(await screen.findByRole("switch", { name: "Alerts by e-mail" })).toBeDisabled();
    expect(screen.getByText("Give an address first.")).toBeInTheDocument();
    const field = screen.getByLabelText(/^E-mail/);
    await user.type(field, "s.fall@madar");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("This is not an e-mail address.")).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(sent("PATCH /api/accounts/u-fall")).toEqual([]);

    await user.type(field, ".test ");
    expect(screen.getByRole("switch", { name: "Alerts by e-mail" })).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent("PATCH /api/accounts/u-fall")).toEqual([expect.objectContaining({ name: "S. Fall", email: "s.fall@madar.test", emailAlerts: true })]));
  });

  it("says what the server refused about the address beside the field", async () => {
    serve({ "GET /api/accounts": list, "GET /api/accounts/mail": mailOn, "PATCH /api/accounts/u-fall": () => [400, { error: { code: "invalid", message: "email_format" } }] });
    const { user } = show(<AccountsPage />);
    await user.click(within(await row("S. Fall")).getByRole("button", { name: "Edit S. Fall" }));
    await user.type(await screen.findByLabelText(/^E-mail/), "s.fall@madar.test");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("This is not an e-mail address.")).toBeInTheDocument();
    expect(screen.getByLabelText(/^E-mail/)).toHaveAttribute("aria-invalid", "true");
  });

  it("sends a test e-mail to the saved address and shows what the mail server answered", async () => {
    let refuse = false;
    serve({
      "GET /api/accounts": list, "GET /api/accounts/mail": mailOn,
      "POST /api/accounts/u-diop/mail-test": () => [200, refuse ? { ok: false, to: "a.diop@madar.test", why: "Relay access denied" } : { ok: true, to: "a.diop@madar.test", why: "" }],
    });
    const { user } = show(<AccountsPage />);
    await user.click(within(await row("A. Diop")).getByRole("button", { name: "Edit A. Diop" }));
    const test = await screen.findByRole("button", { name: "Send a test e-mail" });
    await user.click(test);
    expect(await screen.findByText("A test e-mail was sent to a.diop@madar.test.")).toBeInTheDocument();
    refuse = true;
    await user.click(test);
    expect(await screen.findByText("The mail server did not take it: Relay access denied")).toBeInTheDocument();

    // an address that was only typed is not the one the server would write to
    await user.type(screen.getByLabelText(/^E-mail/), "x");
    expect(test).toBeDisabled();
    expect(screen.getByText("Save the address first, then send a test.")).toBeInTheDocument();
    expect(sent("POST /api/accounts/u-diop/mail-test")).toHaveLength(2);
  });

  it("takes an address for a new account", async () => {
    serve({ "GET /api/accounts": list, "GET /api/accounts/mail": mailOn, "POST /api/accounts": (b) => [200, account({ uid: "u-new", username: String(b.username), name: String(b.name), email: String(b.email) })] });
    const { user } = show(<AccountsPage />);
    await user.click(await screen.findByRole("button", { name: "New account" }));
    await user.type(await screen.findByLabelText(/^Full name/), "B. Ndour");
    await user.type(screen.getByLabelText(/^Username/), "bndour");
    await user.type(screen.getByLabelText(/^E-mail/), "b.ndour@");
    await user.type(screen.getByLabelText(/^First password/), "a-long-enough-password");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByText("This is not an e-mail address.")).toBeInTheDocument();
    expect(sent("POST /api/accounts")).toEqual([]);
    await user.type(screen.getByLabelText(/^E-mail/), "madar.test");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(sent("POST /api/accounts")).toEqual([expect.objectContaining({ username: "bndour", email: "b.ndour@madar.test" })]));
  });
});

describe("giving access", () => {
  it("asks the administrator to prove it is them again when the server wants it, then saves by itself", async () => {
    let confirmed = false;
    serve({
      "GET /api/accounts": list, "GET /api/accounts/mail": mailOn,
      "POST /api/auth/confirm": (b) => (b.password === "my-own-password" ? ((confirmed = true), [200, { ok: true }]) : [400, { error: { code: "invalid", message: "wrong_password" } }]),
      "POST /api/accounts/u-fall/password": () => (confirmed ? [200, ACCOUNTS[2]] : [403, { error: { code: "forbidden", message: "confirm_needed" } }]),
    });
    const { user } = show(<><Toaster /><AccountsPage /></>);
    await user.click(within(await row("S. Fall")).getByRole("button", { name: "New password for S. Fall" }));
    await user.type(await screen.findByLabelText(/^New password/, { selector: "input" }), "given-by-admin-1");
    await user.click(screen.getByRole("button", { name: "Set password" }));
    const group = await screen.findByRole("group", { name: "Confirm it is you" });
    await user.type(within(group).getByLabelText("Your password"), "not-mine");
    await user.click(within(group).getByRole("button", { name: "Confirm and save" }));
    expect(await within(group).findByText("This is not your current password.")).toBeInTheDocument();
    await user.clear(within(group).getByLabelText("Your password"));
    await user.type(within(group).getByLabelText("Your password"), "my-own-password");
    await user.click(within(group).getByRole("button", { name: "Confirm and save" }));
    await waitFor(() => expect(sent("POST /api/accounts/u-fall/password")).toHaveLength(2));
    expect(await screen.findByText("New password set for S. Fall")).toBeInTheDocument();
  });

  it("resets the two-step sign-in of another person who has it on, never one's own, and never changes one's own role", async () => {
    const withApps = [account({ ...ACCOUNTS[0], twoFactor: true }), account({ ...ACCOUNTS[1], twoFactor: true }), ACCOUNTS[2]];
    serve({ "GET /api/accounts": () => [200, withApps], "GET /api/accounts/mail": mailOn, "POST /api/accounts/u-diop/two-factor/reset": () => [200, ACCOUNTS[1]] });
    const { user } = show(<><Toaster /><AccountsPage /></>);
    expect(within(await row("A. Diop")).getByText("Two-step")).toBeInTheDocument();
    expect(within(await row("F. Haddad")).queryByRole("button", { name: /Reset two-step sign-in/ })).not.toBeInTheDocument();
    expect(within(await row("S. Fall")).queryByRole("button", { name: /Reset two-step sign-in/ })).not.toBeInTheDocument();
    await user.click(within(await row("A. Diop")).getByRole("button", { name: /Reset two-step sign-in/ }));
    await user.click(await screen.findByRole("button", { name: "Reset two-step sign-in" }));
    await waitFor(() => expect(sent("POST /api/accounts/u-diop/two-factor/reset")).toHaveLength(1));
    await user.click(within(await row("F. Haddad")).getByRole("button", { name: /Edit/ }));
    expect(await screen.findByLabelText("Role")).toBeDisabled();
  });
});

describe("signing out", () => {
  const menu = () => (
    <><Toaster />
      <Routes>
        <Route path="/" element={<p>Home page</p>} />
        <Route path="*" element={<AccountMenu trigger={<button type="button">F. Haddad</button>} />} />
      </Routes>
    </>
  );
  const open = (path: string) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    client.setQueryData(meKey, me);
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{menu()}</MemoryRouter></QueryClientProvider>);
    return { client, user: userEvent.setup() };
  };

  it("leaves the screen only once the server has ended the session", async () => {
    serve({ "POST /api/auth/logout": () => [200, { ok: true }] });
    const { client, user } = open("/raw/work/R-0410");
    await user.click(screen.getByRole("button", { name: "F. Haddad" }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(client.getQueryData(meKey)).toBeNull());
    // the next person starts from the home page, not from this one's last record
    expect(await screen.findByText("Home page")).toBeInTheDocument();
  });

  it("keeps the person signed in, and says so, when the server cannot be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const { client, user } = open("/raw/work/R-0410");
    await user.click(screen.getByRole("button", { name: "F. Haddad" }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(await screen.findByText(/You are still signed in: the server did not confirm/)).toBeInTheDocument();
    expect(client.getQueryData(meKey)).toEqual(me);
    expect(screen.queryByText("Home page")).not.toBeInTheDocument();
  });

  it("keeps the person signed in when the server answers with an error", async () => {
    serve({ "POST /api/auth/logout": () => [503, { error: { code: "invalid", message: "down" } }] });
    const { client, user } = open("/raw/work/R-0410");
    await user.click(screen.getByRole("button", { name: "F. Haddad" }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(await screen.findByText(/You are still signed in/)).toBeInTheDocument();
    expect(client.getQueryData(meKey)).toEqual(me);
  });
});

describe("a person's own e-mail alerts", () => {
  it("can be switched off and on from the menu under their name", async () => {
    serve({ "POST /api/auth/prefs": (b) => [200, { user: { ...me, emailAlerts: b.emailAlerts } }] });
    const { user, client } = show(<AccountMenu trigger={<button type="button">F. Haddad</button>} />);
    await user.click(screen.getByRole("button", { name: "F. Haddad" }));
    const item = await screen.findByRole("menuitemcheckbox", { name: "Alerts by e-mail" });
    expect(item).toBeChecked();
    await user.click(item);
    await waitFor(() => expect(sent("POST /api/auth/prefs")).toEqual([{ emailAlerts: false }]));
    await waitFor(() => expect(client.getQueryData(meKey)).toMatchObject({ emailAlerts: false }));
  });

  it("is not offered to someone whose account has no address", async () => {
    signedIn = { ...me, email: null };
    const { user } = show(<AccountMenu trigger={<button type="button">F. Haddad</button>} />);
    await user.click(screen.getByRole("button", { name: "F. Haddad" }));
    expect(await screen.findByRole("menuitem", { name: "Change password" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitemcheckbox", { name: "Alerts by e-mail" })).not.toBeInTheDocument();
  });
});
