/* Sign-in and accounts. Only with a server: the browser-only demo has five fixed people and no passwords. */
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { Person, RoleId } from "@/domain/types";
import { LIVE } from "./client";
import { request } from "./http-api";
import type { Account, MailStatus, MailTest } from "./lab-api";

export const meKey = ["me"] as const;
const accountsKey = ["accounts"] as const;
/** These forms say what went wrong beside the field it is about, so the general "not saved" message stays away. */
const quiet = { meta: { quiet: true } } as const;

export interface NewAccount { username: string; name: string; role: RoleId; admin: boolean; password: string; /** where this person's alerts are also sent; empty for none */ email: string }
export type AccountChange = Partial<Pick<Account, "name" | "role" | "admin" | "active" | "emailAlerts"> & { /** empty takes the address away */ email: string }>;

/** What one person saw must not be shown to the next one at the same computer. */
const forgetEverythingBut = (qc: QueryClient, user: Person | null) => { qc.removeQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] }); qc.setQueryData(meKey, user); };

/** Who is signed in: null when nobody is. */
export const useMe = () => useQuery({ queryKey: meKey, queryFn: async () => (await request<{ user: Person | null }>("GET", "/auth/me")).user, enabled: LIVE, staleTime: Infinity, retry: 1 });

/** The password: either the person is in, or the server asks for the code of their authenticator app next. */
export function useSignIn() {
  const qc = useQueryClient();
  return useMutation({
    ...quiet,
    // the language of the sign-in page goes along: this person's e-mail alerts are written in it
    mutationFn: (v: { username: string; password: string; lang?: string }) => request<{ user: Person | null; needCode?: boolean }>("POST", "/auth/login", v),
    onSuccess: (r) => { if (r.user) forgetEverythingBut(qc, r.user); },
  });
}
/** The second step: a code of the app, or one of the recovery codes. */
export function useSignInCode() {
  const qc = useQueryClient();
  return useMutation({ ...quiet, mutationFn: async (code: string) => (await request<{ user: Person }>("POST", "/auth/login/code", { code })).user, onSuccess: (user) => forgetEverythingBut(qc, user) });
}

/** Who proves it is them: the password, and the code of the app when it is set up. */
export interface Proof { password: string; code?: string }
/** Setting up (or replacing) the authenticator app: a new key, shown once, to be confirmed with its first code. */
export const useTwoFactorStart = () => useMutation({ ...quiet, mutationFn: (v: Proof) => request<{ key: string; uri: string }>("POST", "/auth/two-factor/start", v) });
/** The first code of the new key: the app is on. The person is told after they have kept the recovery codes (the caller). */
export const useTwoFactorConfirm = () => useMutation({ ...quiet, mutationFn: (code: string) => request<{ user: Person; recovery: string[] }>("POST", "/auth/two-factor/confirm", { code }) });
export const useNewRecoveryCodes = () => useMutation({ ...quiet, mutationFn: (v: Proof) => request<{ recovery: string[] }>("POST", "/auth/two-factor/recovery", v) });
export function useTwoFactorOff() {
  const qc = useQueryClient();
  return useMutation({ ...quiet, mutationFn: async (v: Proof) => (await request<{ user: Person }>("POST", "/auth/two-factor/off", v)).user, onSuccess: (user) => qc.setQueryData(meKey, user) });
}
/** An administrator proves it is them again before handing out access (the server asks it after ten minutes). */
export const useConfirmIdentity = () => useMutation({ ...quiet, mutationFn: (v: Proof) => request<{ ok: true }>("POST", "/auth/confirm", v) });
/** Makes the user's data on this screen what the server says now (after the two-step set-up, once its codes are kept). */
export function useSetMe() { const qc = useQueryClient(); return (user: Person) => qc.setQueryData(meKey, user); }
export function useSignOut() {
  const qc = useQueryClient();
  // Signed out on this screen only once the server has ended the session. The page cannot erase the cookie that carries it,
  // so a screen that said "signed out" while the server was out of reach would let the next person at this computer
  // reload straight into this one's session. The caller says when it did not happen.
  return useMutation({ ...quiet, mutationFn: () => request("POST", "/auth/logout", {}), onSuccess: () => forgetEverythingBut(qc, null) });
}
export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    ...quiet,
    mutationFn: async (v: { current: string; next: string; code?: string }) => (await request<{ user: Person }>("POST", "/auth/password", v)).user,
    onSuccess: (user) => qc.setQueryData(meKey, user),
  });
}

/** What a person sets for themselves: whether their alerts also come by e-mail, and the language those are written in. */
export function useSetPrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { emailAlerts?: boolean; lang?: string }) => (await request<{ user: Person }>("POST", "/auth/prefs", v)).user,
    onSuccess: (user) => qc.setQueryData(meKey, user),
  });
}

/** Whether the server sends e-mail at all, and from which address. */
export const useMailStatus = (enabled = true) => useQuery({ queryKey: ["mail-status"], queryFn: () => request<MailStatus>("GET", "/accounts/mail"), enabled, staleTime: 60_000 });
/** One letter to the saved address of an account, now; the answer says what the mail server said. */
export const useMailTest = () => useMutation({ ...quiet, mutationFn: (uid: string) => request<MailTest>("POST", `/accounts/${encodeURIComponent(uid)}/mail-test`, {}) });

export const useAccounts = (enabled = true) => useQuery({ queryKey: accountsKey, queryFn: () => request<Account[]>("GET", "/accounts"), enabled });
function useAccountChange<Args>(run: (args: Args) => Promise<Account>) {
  const qc = useQueryClient();
  // a new or renamed chemist changes who can be given a sample
  return useMutation({ ...quiet, mutationFn: run, onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: accountsKey }), qc.invalidateQueries({ queryKey: ["lookups"] })]) });
}
export const useCreateAccount = () => useAccountChange((v: NewAccount) => request<Account>("POST", "/accounts", v));
export const useUpdateAccount = () => useAccountChange((v: { uid: string; change: AccountChange }) => request<Account>("PATCH", `/accounts/${encodeURIComponent(v.uid)}`, v.change));
export const useResetPassword = () => useAccountChange((v: { uid: string; password: string }) => request<Account>("POST", `/accounts/${encodeURIComponent(v.uid)}/password`, { password: v.password }));
/** A lost phone: the person sets the app up again at their next sign-in. */
export const useResetTwoFactor = () => useAccountChange((uid: string) => request<Account>("POST", `/accounts/${encodeURIComponent(uid)}/two-factor/reset`, {}));
