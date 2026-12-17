# Conventions

Short rules so every screen is built the same way.

## Layers

| Folder | Holds | May import |
|---|---|---|
| `src/domain` | Types and pure rules (judging a result, a receipt's state, work lists). No React, no storage. | nothing else |
| `src/api` | `LabApi` (the interface), `mock-api.ts` (in-browser stand-in for the server), `hooks.ts` (React Query hooks). | domain |
| `src/components` | Shared building blocks. `ui/` is shadcn/ui, generated: do not hand-edit without need. The rest are ours (`lab.tsx`, `tracker.tsx`, `limit-ruler.tsx`, `segmented.tsx`, `field.tsx`, `report-dialog.tsx`). | domain, lib, and the read hooks of `api` |
| `src/app` | Session (user, language, theme), router, frame (`AppShell`, `SplitLayout`, `PageLayout`, `Card`). | everything below |
| `src/features/<name>` | One folder per screen area. A feature never imports another feature. | app, api hooks, components, domain. Exception: `samples` shows a sample with the record screens of `work` |

## Rules

- **Data only through hooks** in `src/api/hooks.ts` (`useReceipts`, `useSaveMaterial`, …). Never import `api` in a screen. Never keep a copy of server data in `useState`; keep only what the person is typing.
- **A state is derived, never stored.** Use `evaluate(receipt).state` from `src/domain/rules.ts`.
- **What a person sees** of a state is `shownState(receipt, user.id)`, also in counts. Only the lab sees a failure or a pending approval.
- **One record is one lot.** A delivery splits into its lots at the quality check; `delivery` is the number they share. Lab samples are the same record with `kind: "sample"`; use `useDeliveries` or `useSamples` when a screen is about one of the two.
- **Who acts** comes from `useSession().user`. The mock API refuses a step by the wrong role, as a server would.
- **Addresses:** the open record is in the URL (`/raw/work/R-0412`), so reload and links work. Use `useParams` and `useNavigate`.
- **Wording:** `const { t } = useTranslation()` and `t("key")`. Keys are flat and already exist in `src/i18n/locales/*.json` (taken from the design prototype); reuse them. Plurals: `t("key", { count })`. A new string goes in `src/features/<name>/strings.ts` and is registered with `registerStrings`.
- **Values inside a sentence** go through `t("key", { value })`. In Arabic each one is isolated, so "12 500 kg" keeps its order. A stored "ok" or "nok" is shown with `resultWord`.
- **A field that saves when it is left** uses `useAutosave`. It also saves on the browser's Back, which sends no blur, and never clears what is typed while a save is on its way.
- **Right-to-left:** only logical utilities (`ps-`, `pe-`, `ms-`, `me-`, `start-`, `end-`, `text-start`). Never `pl-`, `pr-`, `left-`, `right-`, `text-left`. Wrap Latin names, codes and numbers in `<bdi>` or `<Code>`.
- **Styling:** Tailwind utilities with the theme tokens in `src/index.css` (`bg-card`, `text-muted-foreground`, `bg-ok-soft`, `text-bad`, `shadow-panel`, …). No hard-coded greys. State colours carry meaning only.
- **Look:** a soft grey canvas, white rounded panels (`rounded-[18px] shadow-panel`), sections inside a panel separated by space (`<Section>`), no heavy dark blocks, one primary button per view.
- **Status** is shape + word + colour: `<ReceiptStatus>`, `<FileStatus>`, `<StatusLabel>`.
- **Accessibility (WCAG 2.2 AA):** native controls or shadcn/Radix ones; every input has a label; errors are next to the field with `role="alert"` and `aria-invalid`; targets at least 24 px; visible focus.
- **Tests:** rules get unit tests; each feature gets a component test with `renderApp(path, { user })` from `src/test/render.tsx` (English by default).

## Commands

`npm run dev` · `npm run check` · `npm run e2e` · `MSYS_NO_PATHCONV=1 BASE=http://localhost:5173 node scripts/shot.mjs <folder> name=/path@user` (screenshots, Git Bash).
