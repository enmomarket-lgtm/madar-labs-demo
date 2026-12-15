import { lazy } from "react";
import { createBrowserRouter, Navigate } from "react-router";
import { LIVE } from "@/api/client";
import { AppShell } from "@/app/app-shell";
import { HomePage } from "@/features/home/home-page";

// Each screen is loaded when it is first opened, so the first page stays light as the product grows.
const WorkPage = lazy(() => import("@/features/work/work-page").then((m) => ({ default: m.WorkPage })));
const MaterialsPage = lazy(() => import("@/features/materials/materials-page").then((m) => ({ default: m.MaterialsPage })));
const ReportsPage = lazy(() => import("@/features/reports/reports-page").then((m) => ({ default: m.ReportsPage })));
const ArchivePage = lazy(() => import("@/features/archive/archive-page").then((m) => ({ default: m.ArchivePage })));
const AccountsPage = lazy(() => import("@/features/account/accounts-page").then((m) => ({ default: m.AccountsPage })));
const DevelopmentPage = lazy(() => import("@/features/development/development-page").then((m) => ({ default: m.DevelopmentPage })));
const LabelsPage = lazy(() => import("@/features/labels/labels-page").then((m) => ({ default: m.LabelsPage })));

/** One address per screen, so any record can be linked, reloaded or shared. */
export const routes = [
  { path: "/", element: <HomePage /> },
  {
    element: <AppShell />,
    children: [
      { path: "/raw", element: <Navigate to="/raw/work" replace /> },
      { path: "/raw/work/:id?", element: <WorkPage /> },
      { path: "/raw/materials/:id?", element: <MaterialsPage /> },
      { path: "/raw/reports", element: <ReportsPage /> },
      { path: "/existing/:id?", element: <DevelopmentPage kind="existing" /> },
      { path: "/new/:id?", element: <DevelopmentPage kind="new" /> },
      { path: "/archive", element: <ArchivePage /> },
      { path: "/labels", element: <LabelsPage /> },
      // accounts exist only with a server
      ...(LIVE ? [{ path: "/accounts", element: <AccountsPage /> }] : []),
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
];

// GitHub Pages serves the site under /<repository>/
export const createAppRouter = () => createBrowserRouter(routes, { basename: import.meta.env.BASE_URL.replace(/\/$/, "") || "/" });
