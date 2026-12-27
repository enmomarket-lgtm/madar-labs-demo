# Madar Labs: interactive demo

A front-end trial of the lab system: receiving and quality control of raw materials, plus an early concept of the two product-development systems. It is here to test the interactions with the client.

**There is no server and no database.** The data lives in the browser. Nothing is sent anywhere.

It opens on one of two sets of data, chosen in the person's menu (or `?data=lab`, `?data=demo` in the address):

- **The lab's own list** (the default): the lab's 62 raw materials, their suppliers and what each is used in, from its sheet of 22 December 2026 (`src/api/lab-list.json`). Nothing else: the sheet gives no code, unit, test or standard, so a material cannot be received by its code until the lab manager has entered its tests. What is entered is kept in that browser from day to day, and nowhere else. The five people are still demo users.
- **The invented demo:** the story used to show the program. Every supplier, lot and result is invented, and it starts again each day.

Limits of the lab's list, as long as there is no server:

- Each browser holds its own copy. Two people on two computers do not see each other's entries.
- Nothing can be taken out of it: there is no export, and a later change to the list itself will need a fresh start.
- Choosing the demo in the menu, or opening a `?data=demo` link, moves that browser to the demo until it is changed back. What is entered there is gone the next day. The line under the menu says which data is shown, on a wide screen only.
- If the browser does not keep what is entered (storage switched off or full), the program says so. It cannot tell a private window, which keeps everything until it is closed and then nothing.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
```

The page opens in Arabic. Language, dark appearance and the demo person (five roles) are changed from the top bar and the bottom of the side rail. To start again from the first data, clear the site data in the browser; the demo also resets itself each day.

## Check it

```bash
npm run check      # lint, type check, unit and component tests, production build
npm run e2e        # workflows and accessibility in a real browser (run `npm run build` first)
```

`npm run e2e` uses the installed Microsoft Edge on a developer machine and Chromium in CI.

## What is inside

| Folder | Holds |
|---|---|
| `src/domain` | Types and pure rules: judging a result against its standard, the state of a receipt, each role's work list. |
| `src/api` | `LabApi`, the one interface between screens and data. `mock-api.ts` implements it in the browser and enforces roles like a server would; `http-api.ts` implements it for a real server ([what a server must answer](docs/BACKEND.md)). |
| `src/app` | Session (person, language, theme), router, the frame around every page. |
| `src/components` | Shared building blocks. `ui/` is shadcn/ui. |
| `src/features` | One folder per screen: `home`, `work`, `expected` (Purchasing's weekly list), `samples` (lab samples), `materials`, `reports`, `archive`, `development`. |
| `src/i18n` | Arabic, French and English wording. |
| `e2e` | Browser tests. |
| `docs` | [Acceptance criteria](docs/ACCEPTANCE.md) and [conventions](docs/CONVENTIONS.md). |

Stack: React 19, TypeScript (strict), Vite, Tailwind CSS 4, shadcn/ui on Radix, React Router, TanStack Query, i18next, Vitest, Playwright with axe.

## Adding the real back end later

Write a second implementation of `LabApi` (`src/api/lab-api.ts`) that calls the server, and return it from `src/api/client.ts`. Screens read and change data only through the hooks in `src/api/hooks.ts`, so they do not change. The rules in `src/domain` are plain functions and can be shared with, or checked against, the server.

## Publishing

`main` is published to GitHub Pages by `.github/workflows/deploy.yml`. It runs only after the whole CI workflow (lint, type check, tests, build and the browser tests) has passed on that commit of `main`. One-time setup by the repository owner: **Settings → Pages → Source: GitHub Actions**. The page asks search engines not to index it.

Changes go through a pull request; CI (`.github/workflows/ci.yml`) must be green before merging.

## What the mock does not prove

The mock keeps everything in the browser, so a few things are true only on screen and must be done properly by the server:

- **Who sees what.** The warehouse and the quality officer are not shown results, failures, reasons or a pending approval, and see a decision only after it is passed on. Purchasing has no screen here: that it receives the reason of a rejection or a concession is only written on the result card and in the log. The data is still in their browser. Lab samples are the one list the mock refuses to send them. The server must send each role only what it may see, and the state of a receipt with it.
- **People.** The five demo people, the chemists and the departments are fixed lists in `src/api/seed.ts`. People are matched by name; a server needs accounts and ids.
- **Scale.** Every screen loads all receipts and filters in the browser. Lists, the archive and the reports need paging and server-side filtering.
- **Undo and the ten-second delay** are kept in memory by the mock.

## Assumptions

A small "≈" beside a title marks a point the lab has not confirmed first-hand. Clicking it shows the note and the number of the open question. The ones that shape the flow now: what a "no" in the quality check does, whether one rejected lot holds back the others, whether a delivery from a supplier who is not approved yet may go on, who may correct a registration, and how an arrival is matched with Purchasing's list. The lab settled the rest of the flow on 1 and 15 December 2026.

## Not in this trial

Sign-in, a server, a database, real notifications, file upload, real Excel or PDF import and export (shown as simulated), a test on a real phone or tablet (small screens were checked in a desktop browser set to their size).
