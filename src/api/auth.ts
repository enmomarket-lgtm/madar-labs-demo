/* Who is signed in. With the stand-in server "signing in" is choosing one of its demo people; with a real one it is a name and a password. */
import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { Person } from "@/domain/types";
import { api } from "./client";
import type { SignInInput } from "./lab-api";

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: { /** this form says itself what went wrong */ quiet?: boolean };
  }
}

export const meKey = ["me"] as const;
const demoKey = ["demo-people"] as const;
/** A form that says what went wrong beside its own field asks for quiet: the general "not saved" message stays away. */
export const quiet = { meta: { quiet: true } } as const;

/** What one person saw must not be shown to the next one at the same computer. */
export function forgetEverythingBut(qc: QueryClient, user: Person | null) {
  qc.removeQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] && q.queryKey[0] !== demoKey[0] });
  qc.setQueryData(meKey, user);
}

/** Who is signed in: null when nobody is. Asked once; a refusal of any other request ("unauthorized") empties it. */
export const useMe = () => useQuery({ queryKey: meKey, queryFn: () => api.me(), staleTime: Infinity, retry: 1 });

export function useSignIn() {
  const qc = useQueryClient();
  return useMutation({ ...quiet, mutationFn: (input: SignInInput) => api.signIn(input), onSuccess: (user) => forgetEverythingBut(qc, user) });
}

export function useSignOut() {
  const qc = useQueryClient();
  // Signed out on this screen only once the server has ended the session: the page cannot erase the cookie that carries it,
  // so a screen that said "signed out" while the server was out of reach would let the next person reload into this one's session.
  return useMutation({ ...quiet, mutationFn: () => api.signOut(), onSuccess: () => forgetEverythingBut(qc, null) });
}

/** Demo only: the people one can be, in the order of the flow. Empty where there are accounts. */
export const useDemoPeople = () => useQuery({ queryKey: demoKey, queryFn: () => api.listDemoPeople(), staleTime: Infinity });

/** Demo only: be another of its people, at once. Nothing is forgotten: the demo's lists already differ by role. */
export function useBecome() {
  const qc = useQueryClient();
  return useCallback((person: Person) => {
    qc.setQueryData(meKey, person);
    // remembered for the next visit; the screen does not wait for it
    void api.signIn({ username: person.id, password: "" }).catch(() => undefined);
  }, [qc]);
}
