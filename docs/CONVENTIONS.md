# Conventions

Short rules so every screen is built the same way.

## Layers

| Folder | Holds | May import |
|---|---|---|
| `src/domain` | Types and pure rules (judging a result, a receipt's state, work lists). No React, no storage. | nothing else |
| `src/api` | `LabApi` (the interface), `mock-api.ts` (in-browser stand-in for the server, for the demo), `http-api.ts` (the same interface over HTTP), `hooks.ts` and `auth.ts` (React Query hooks). | domain |
| `src/components` | Shared building blocks. `ui/` is shadcn/ui, generated: do not hand-edit without need. The rest are ours (`lab.tsx`, `tracker.tsx`, `limit-ruler.tsx`, `segmented.tsx`, `field.tsx`, `report-dialog.tsx`). | domain, lib, and the read hooks of `api` |
| `src/app` | Session (user, language, theme), router, frame (`AppShell`, `SplitLayout`, `PageLayout`, `Card`). | everything below |
| `src/features/<name>` | One folder per screen area. A feature never imports another feature. | app, api hooks, components, domain |
| `backend` | The server, its tests, its database migrations, and everything to install it (`deploy/`, `docs/`, `e2e-live/`). Its own package (`backend/package.json`). | `src/domain`, and the types of `src/api/lab-api.ts` |

## Rules

- **Data only through hooks** in `src/api/hooks.ts` (`useReceipts`, `useSaveMaterial`, …). Never import `api` in a screen. Never keep a copy of server data in `useState`; keep only what the person is typing.
- **A state is derived, never stored.** Use `evaluate(receipt).state` from `src/domain/rules.ts`.
- **Who acts** comes from `useSession().user`. The mock API refuses a step by the wrong role, as the server does. With the server, who acts is read from the session: a name or a role sent by the browser is never trusted.
- **A running system has its own browser checks** (`backend/e2e-live`, `npm run e2e:live`): what only exists with a server (sign-in, a real file, two people at once, the Excel file, the printed paper). They write to the system they are pointed at, so they run on a trial holding the demo, never on the lab's records. `e2e` stays the demo, without a server.
- **Two builds, one set of screens.** `LIVE` (`src/api/client.ts`) is true when the screens are built for the server. Use it only for what cannot exist without one (sign-in, accounts) or must not exist with one (the demo's person switch, the "simulated" mark). A screen never calls `fetch`.
- **A change to `LabApi`** is made in four places: the interface, `mock-api.ts`, `http-api.ts` and the server's route. `backend/test/client.test.ts` runs the screens' client against the real server and fails when they disagree.
- **On the server:** a rule about a receipt lives in `backend/src/receipts.ts`, inside one transaction that locks the record; what a role may see lives in `backend/src/present.ts` and nowhere else; every change writes a line to `audit_log`; a change to the database is a new numbered file in `backend/migrations`, never an edit of an old one.
- **Addresses:** the open record is in the URL (`/raw/work/R-0412`), so reload and links work. Use `useParams` and `useNavigate`.
- **Wording:** `const { t } = useTranslation()` and `t("key")`. Keys are flat and already exist in `src/i18n/locales/*.json` (taken from the design prototype); reuse them. Plurals: `t("key", { count })`. A new string goes in `src/features/<name>/strings.ts` and is registered with `registerStrings`.
- **Right-to-left:** only logical utilities (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`, `text-start`). Never `pl-`, `pr-`, `left-`, `right-`, `text-left`. Wrap Latin names, codes and numbers in `<bdi>` or `<Code>`.
- **Styling:** Tailwind utilities with the theme tokens in `src/index.css` (`bg-card`, `text-muted-foreground`, `bg-ok-soft`, `text-bad`, `shadow-panel`, …). No hard-coded greys. State colours carry meaning only.
- **Look:** a soft grey canvas, white rounded panels (`rounded-[18px] shadow-panel`), sections inside a panel separated by space (`<Section>`), no heavy dark blocks, one primary button per view.
- **Status** is shape + word + colour: `<ReceiptStatus>`, `<FileStatus>`, `<StatusLabel>`.
- **Accessibility (WCAG 2.2 AA):** native controls or shadcn/Radix ones; every input has a label; errors are next to the field with `role="alert"` and `aria-invalid`; targets at least 24 px; visible focus.
- **Tests:** rules get unit tests; each feature gets a component test with `renderApp(path, { user })` from `src/test/render.tsx` (English by default).

## Commands

`npm run dev` · `npm run check` · `npm run e2e` · `npm run backend:dev` + `npm run dev:live` · `npm run backend:test` · `MSYS_NO_PATHCONV=1 BASE=http://localhost:5173 node scripts/shot.mjs <folder> name=/path@user` (screenshots, Git Bash).
