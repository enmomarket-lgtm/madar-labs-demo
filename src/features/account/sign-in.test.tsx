import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meKey } from "@/api/auth";
import type { Person } from "@/domain/types";
import i18n from "@/i18n";
import { NewPassword, SetUpTwoFactor, SignIn } from "./sign-in";

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const fetchMock = vi.fn<typeof fetch>();
const person: Person = { id: "chem", name: "A. Diop", initials: "AD", role: "chemist", username: "adiop", mustChangePassword: true };

function show(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  return { client, user: userEvent.setup() };
}
const sent = (call = 0) => { const [url, init] = fetchMock.mock.calls[call]; return { url, init, body: JSON.parse(String(init?.body)) as Record<string, string> }; };

beforeEach(async () => { await i18n.changeLanguage("en"); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { fetchMock.mockReset(); vi.unstubAllGlobals(); });

describe("sign in", () => {
  it("asks for what is missing before it asks the server", async () => {
    const { user } = show(<SignIn lang="en" onLang={() => {}} />);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(screen.getByText("Enter your username.")).toBeInTheDocument();
    expect(screen.getByLabelText("Username")).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says so when the username or the password is wrong, and keeps what was typed", async () => {
    fetchMock.mockResolvedValue(answer(401, { error: { code: "unauthorized", message: "Wrong username or password" } }));
    const { user } = show(<SignIn lang="en" onLang={() => {}} />);
    await user.type(screen.getByLabelText("Username"), " ADiop ");
    await user.type(screen.getByLabelText("Password"), "not-the-one");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong username or password.");
    expect(sent()).toMatchObject({ url: "/api/auth/login", body: { username: "ADiop", password: "not-the-one" } });
    // a change made from another site could not carry this header
    expect(new Headers(sent().init?.headers).get("X-Requested-With")).toBe("madar");
    expect(screen.getByLabelText("Password")).toHaveValue("not-the-one");
  });

  it("explains a lockout and a server that does not answer", async () => {
    fetchMock.mockResolvedValueOnce(answer(429, { error: { code: "too_many" } })).mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const { user } = show(<SignIn lang="en" onLang={() => {}} />);
    await user.type(screen.getByLabelText("Username"), "adiop");
    await user.type(screen.getByLabelText("Password"), "whatever-it-is");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Too many wrong attempts/);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/server cannot be reached/));
  });

  it("remembers who signed in, and forgets what the person before them saw", async () => {
    fetchMock.mockResolvedValue(answer(200, { user: { ...person, mustChangePassword: false } }));
    const { user, client } = show(<SignIn lang="en" onLang={() => {}} />);
    client.setQueryData(["receipts"], [{ id: "R-0001" }]);
    await user.type(screen.getByLabelText("Username"), "adiop");
    await user.type(screen.getByLabelText("Password"), "a-good-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(client.getQueryData(meKey)).toMatchObject({ name: "A. Diop" }));
    expect(client.getQueryData(["receipts"])).toBeUndefined();
  });

  it("asks for the code of the app after the password, and opens only with it", async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { user: null, needCode: true }))
      .mockResolvedValueOnce(answer(400, { error: { code: "invalid", message: "wrong_code" } }))
      .mockResolvedValueOnce(answer(200, { user: { ...person, mustChangePassword: false, twoFactor: true } }));
    const { user, client } = show(<SignIn lang="en" onLang={() => {}} />);
    await user.type(screen.getByLabelText("Username"), "adiop");
    await user.type(screen.getByLabelText("Password"), "a-good-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Code from your app" })).toBeInTheDocument();
    expect(client.getQueryData(meKey)).toBeUndefined();
    await user.type(screen.getByLabelText("Code"), "111 111");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/This code is not right/)).toBeInTheDocument();
    // what was typed stays, selected: the next code replaces it
    expect(screen.getByLabelText("Code")).toHaveValue("111 111");
    await user.clear(screen.getByLabelText("Code"));
    await user.type(screen.getByLabelText("Code"), "123 456");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(client.getQueryData(meKey)).toMatchObject({ name: "A. Diop", twoFactor: true }));
    expect(sent(2)).toMatchObject({ url: "/api/auth/login/code", body: { code: "123456" } });
  });

  it("asks for the password again when the code step ran out, and says why", async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { user: null, needCode: true }))
      .mockResolvedValueOnce(answer(401, { error: { code: "unauthorized", message: "code_expired" } }));
    const { user } = show(<SignIn lang="en" onLang={() => {}} />);
    await user.type(screen.getByLabelText("Username"), "adiop");
    await user.type(screen.getByLabelText("Password"), "a-good-password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await user.type(await screen.findByLabelText("Code"), "123456");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText(/sign in again with your password/)).toBeInTheDocument();
  });

  it("says a password given by an administrator has run out", async () => {
    fetchMock.mockResolvedValue(answer(401, { error: { code: "unauthorized", message: "password_expired" } }));
    const { user } = show(<SignIn lang="en" onLang={() => {}} />);
    await user.type(screen.getByLabelText("Username"), "adiop");
    await user.type(screen.getByLabelText("Password"), "given-by-admin-1");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/more than three days ago/)).toBeInTheDocument();
  });

  it("offers a way back when the server could not be asked who this is", async () => {
    const retry = vi.fn();
    const { user } = show(<SignIn lang="en" onLang={() => {}} unreachable onRetry={retry} />);
    expect(screen.getByRole("heading", { name: "The server cannot be reached" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Username")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalled();
  });

  it("changes language from the page itself", async () => {
    const onLang = vi.fn();
    const { user } = show(<SignIn lang="en" onLang={onLang} />);
    expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("aria-current", "true");
    await user.click(screen.getByRole("button", { name: "العربية" }));
    expect(onLang).toHaveBeenCalledWith("ar");
  });
});

describe("first password", () => {
  it("needs twelve characters typed the same twice, then replaces the password that was given", async () => {
    fetchMock.mockResolvedValue(answer(200, { user: { ...person, mustChangePassword: false } }));
    const { user, client } = show(<NewPassword user={person} lang="en" onLang={() => {}} />);
    await user.type(screen.getByLabelText("Password you were given"), "given-by-admin");
    await user.type(screen.getByLabelText("New password"), "short");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(screen.getByText("Use at least 12 characters.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("New password"));
    await user.type(screen.getByLabelText("New password"), "long-enough-now");
    await user.type(screen.getByLabelText("New password, once more"), "long-enough-no");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(screen.getByText("The two passwords are not the same.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("New password, once more"), "w");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    await waitFor(() => expect(client.getQueryData(meKey)).toMatchObject({ mustChangePassword: false }));
    expect(sent()).toMatchObject({ url: "/api/auth/password", body: { current: "given-by-admin", next: "long-enough-now" } });
  });

  it("puts the server's refusal on the field it is about", async () => {
    fetchMock.mockResolvedValue(answer(400, { error: { code: "invalid", message: "wrong_password" } }));
    const { user } = show(<NewPassword user={person} lang="en" onLang={() => {}} />);
    await user.type(screen.getByLabelText("Password you were given"), "not-what-i-got");
    await user.type(screen.getByLabelText("New password"), "long-enough-now");
    await user.type(screen.getByLabelText("New password, once more"), "long-enough-now");
    await user.click(screen.getByRole("button", { name: "Save and continue" }));
    expect(await screen.findByText("This is not your current password.")).toBeInTheDocument();
    expect(screen.getByLabelText("Password you were given")).toHaveFocus();
    expect(screen.getByLabelText("Password you were given")).toBeInvalid();
  });
});

describe("setting up the authenticator app", () => {
  const admin: Person = { ...person, id: "mgr", name: "F. Haddad", username: "fhaddad", admin: true, mustChangePassword: false, mustSetUpTwoFactor: true, twoFactorRequired: true };
  const recovery = Array.from({ length: 10 }, (_, i) => `abcde-${String(10000 + i)}`);

  it("shows the key once the password is given, switches the app on with its first code, and goes on only once the codes are kept", async () => {
    fetchMock.mockResolvedValueOnce(answer(200, { key: "ABCD EFGH IJKL MNOP QRST UVWX YZ23 4567", uri: "otpauth://totp/Madar%20Labs:fhaddad?secret=ABCD" }))
      .mockResolvedValueOnce(answer(200, { user: { ...admin, twoFactor: true, mustSetUpTwoFactor: false }, recovery }));
    const { user, client } = show(<SetUpTwoFactor user={admin} lang="en" onLang={() => {}} />);
    expect(screen.getByRole("heading", { name: "Two-step sign-in" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Your password"), "my-own-password");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("ABCD EFGH IJKL MNOP QRST UVWX YZ23 4567")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open in the app/ })).toHaveAttribute("href", "otpauth://totp/Madar%20Labs:fhaddad?secret=ABCD");
    // the same address as a QR code, drawn on the page: black squares on a white ground, with its four-square margin
    const qr = screen.getByRole("img", { name: "QR code holding the key for the authenticator app" });
    const side = Number(qr.getAttribute("viewBox")?.split(" ")[2]);
    expect(side).toBeGreaterThanOrEqual(21 + 8);
    expect(qr.querySelector("path")?.getAttribute("d")).toMatch(/^(M\d+ \d+h1v1h-1z)+$/);
    expect(qr.querySelector("path")?.getAttribute("d")).not.toContain("M0 0");
    await user.click(screen.getByRole("button", { name: "Switch it on" }));
    expect(screen.getByText("Enter the code from your app.")).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Type the code the app now shows/), "654321");
    await user.click(screen.getByRole("button", { name: "Switch it on" }));
    expect(await screen.findByText("abcde-10000")).toBeInTheDocument();
    expect(sent(1)).toMatchObject({ url: "/api/auth/two-factor/confirm", body: { code: "654321" } });
    // the codes stay on the screen until the person says they kept them
    expect(client.getQueryData(meKey)).toBeUndefined();
    await user.click(screen.getByRole("button", { name: "I have kept them" }));
    expect(client.getQueryData(meKey)).toMatchObject({ twoFactor: true, mustSetUpTwoFactor: false });
  });
});
