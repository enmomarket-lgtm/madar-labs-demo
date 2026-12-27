/* Test helper: the whole app at one address, as one of the five demo people. */
import { render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { api } from "@/api/client";
import { Providers } from "@/app/providers";
import { routes } from "@/app/router";
import type { RoleId } from "@/domain/types";
import "@/i18n";

export interface RenderOptions {
  user?: RoleId;
  lang?: "en" | "fr" | "ar";
}

/** Starts from fresh demo data. English by default, so tests read like the behaviour they check. */
export async function renderApp(path: string, { user = "chem", lang = "en" }: RenderOptions = {}) {
  await api.reset();
  await api.signIn({ username: user, password: "" });
  localStorage.setItem("madar-labs-prefs-v1", JSON.stringify({ lang, theme: "light" }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(<Providers><RouterProvider router={router} /></Providers>);
  // the app is drawn once it is known who is signed in
  await waitFor(() => expect(document.getElementById("session-wait")).toBeNull());
  return { ...view, router, user: userEvent.setup() };
}
