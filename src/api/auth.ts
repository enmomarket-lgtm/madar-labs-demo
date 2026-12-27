/* Who is signed in. With the stand-in server "signing in" is choosing one of its demo people; with a real one it is a name and a password. */
import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient, type Query, type QueryClient } from "@tanstack/react-query";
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

/** Everything about the lab; not who is signed in, nor whether this is the demo. */
const lab = (q: Query) => q.queryKey[0] !== meKey[0] && q.queryKey[0] !== demoKey[0];

/** What one person saw, and sent, must not be there for the next one at the same computer. */
export function forgetEverythingBut(qc: QueryClient, user: Person | null) {
  if (user) {
    // nobody was signed in, so no screen is up to ask again for what is dropped
    qc.removeQueries({ predicate: lab });
    qc.setQueryData(meKey, user);
    return;
  }
  // First the screens go, then what they showed: dropped under them, every list would be asked for once more on the way out.
  qc.setQueryData(meKey, null);
  void qc.cancelQueries({ predicate: lab });
  setTimeout(() => {
    if (qc.getQueryData(meKey) !== null) return;
    qc.removeQueries({ predicate: lab });
    qc.getMutationCache().clear();
  }, 0);
}

/** Who is signed in: null when nobody is. Asked once; a refusal of any other request ("unauthorized") empties it. */
export const useMe = () => useQuery({ queryKey: meKey, queryFn: () => api.me(), staleTime: Infinity, retry: 1 });

export function useSignIn() {
  const qc = useQueryClient();
  // gcTime: what was sent holds the password, so it is dropped as soon as the page that sent it is gone
  return useMutation({ ...quiet, gcTime: 0, mutationFn: (input: SignInInput) => api.signIn(input), onSuccess: (user) => forgetEverythingBut(qc, user) });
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
