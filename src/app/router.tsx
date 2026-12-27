import { lazy } from "react";
import { createBrowserRouter, Navigate } from "react-router";
import { AppShell } from "@/app/app-shell";
import { ErrorScreen } from "@/app/error-screen";
import { HomePage } from "@/features/home/home-page";

// Each screen is loaded when it is first opened, so the first page stays light as the product grows.
const WorkPage = lazy(() => import("@/features/work/work-page").then((m) => ({ default: m.WorkPage })));
const MaterialsPage = lazy(() => import("@/features/materials/materials-page").then((m) => ({ default: m.MaterialsPage })));
const SamplesPage = lazy(() => import("@/features/samples/samples-page").then((m) => ({ default: m.SamplesPage })));
const ExpectedPage = lazy(() => import("@/features/expected/expected-page").then((m) => ({ default: m.ExpectedPage })));
const ReportsPage = lazy(() => import("@/features/reports/reports-page").then((m) => ({ default: m.ReportsPage })));
const ArchivePage = lazy(() => import("@/features/archive/archive-page").then((m) => ({ default: m.ArchivePage })));
const DevelopmentPage = lazy(() => import("@/features/development/development-page").then((m) => ({ default: m.DevelopmentPage })));

/** One address per screen, so any record can be linked, reloaded or shared. */
export const routes = [
  { path: "/", element: <HomePage />, errorElement: <ErrorScreen whole /> },
  {
    element: <AppShell />,
    errorElement: <ErrorScreen whole />,
    // a page that breaks or cannot be loaded says so in its own place: the menu stays, so the person can go on elsewhere
    children: [{ errorElement: <ErrorScreen />, children: [
      { path: "/raw", element: <Navigate to="/raw/work" replace /> },
      { path: "/raw/work/:id?", element: <WorkPage /> },
      { path: "/raw/materials/:id?", element: <MaterialsPage /> },
      { path: "/raw/samples/:id?", element: <SamplesPage /> },
      { path: "/raw/expected", element: <ExpectedPage /> },
      { path: "/raw/reports", element: <ReportsPage /> },
      { path: "/existing/:id?", element: <DevelopmentPage kind="existing" /> },
      { path: "/new/:id?", element: <DevelopmentPage kind="new" /> },
      { path: "/archive", element: <ArchivePage /> },
    ] }],
  },
  { path: "*", element: <Navigate to="/" replace /> },
];

// GitHub Pages serves the site under /<repository>/
export const createAppRouter = () => createBrowserRouter(routes, { basename: import.meta.env.BASE_URL.replace(/\/$/, "") || "/" });
