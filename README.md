# Madar Labs

The lab system: receiving and quality control of raw materials, plus an early concept of the two product-development systems.

It runs in two ways, from the same screens:

- **The demo** (`npm run dev`): no server. All suppliers, people, lots and results are invented and live in the browser. This is what GitHub Pages publishes, to test the interactions with the client.
- **The product** (`backend/`): accounts with passwords, the records in PostgreSQL, and a server that decides who may do and see what. Installing it on a machine of the lab: [backend/docs/DEPLOY.md](backend/docs/DEPLOY.md).

The screens are at the top of the repository (`src/`, `e2e/`); everything of the server is in one folder, `backend/`: its code, database, tests, Docker files, install scripts and guides.

## Run the demo

Needs Node 22 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
```

The page opens in Arabic. Language, dark appearance and the demo person (six roles) are changed from the top bar and the bottom of the side rail. To start again from the first data, clear the site data in the browser; the demo also resets itself each day.

## Run the product on a developer machine

Needs PostgreSQL 14 or newer, with an empty database.

```bash
npm install
npm --prefix backend install
cp backend/.env.example backend/.env   # then set DATABASE_URL, and DEMO_PASSWORD (12 characters or more) in it
npm --prefix backend run seed:demo     # optional: the demo's invented lab, with one account per role
npm run backend:dev                    # the server, http://127.0.0.1:8787
npm run dev:live                       # the screens, http://localhost:5173, talking to that server
```

Without `seed:demo` the database starts empty and the server creates the first administrator from `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `backend/.env`. With it, the accounts are `ksow` (warehouse), `mndiaye` (quality), `omansour` (deputy), `adiop`, `sfall`, `nkane` (chemists), `fhaddad` (lab manager, administrator) and `rgueye` (Purchasing); their password is the `DEMO_PASSWORD` of `backend/.env`.

`npm run build:live` builds the screens into `backend/public`, with a compressed copy beside each file; `npm --prefix backend run build && npm --prefix backend start` then serves the whole product from one address, which is what the Docker image does.

## Check it

```bash
npm run check      # lint, type check, unit and component tests, production build
npm run e2e        # workflows and accessibility in a real browser (run `npm run build` first)
npm run backend:test # the server against a real PostgreSQL: set TEST_DATABASE_URL to a database made for tests (it is emptied)
npm run e2e:live   # a running system through the browser: sign-in, a certificate file, live updates, Excel, printing
```

`npm run e2e` uses the installed Microsoft Edge on a developer machine (`PW_CHANNEL=chrome` for Google Chrome) and Chromium in CI. `npm run e2e:live` needs a started system holding the demo: `LIVE_URL` (default `http://localhost:8790`) and `LIVE_PASSWORD` (the demo accounts' password); it adds one delivery at each run, so it is for a trial system only. On Node 25, run the unit tests with `NODE_OPTIONS=--no-webstorage` (Node's own `localStorage` otherwise hides the test browser's); CI uses Node 24.

## What is inside

| Folder | Holds |
|---|---|
| `src/domain` | Types and pure rules: judging a result against its standard, the state of a receipt, each role's work list. |
| `src/api` | `LabApi`, the one interface between screens and data. `mock-api.ts` implements it in the browser for the demo; `http-api.ts` implements it against the server. `client.ts` picks one at build time (`VITE_API=http`, set by `.env.live`). |
| `src/app` | Session (person, language, theme), router, the frame around every page. |
| `src/components` | Shared building blocks. `ui/` is shadcn/ui. |
| `src/features` | One folder per screen: `home`, `work`, `materials`, `reports`, `archive`, `development`, and `account` (sign-in, passwords, the accounts page; only with a server). |
| `backend` | The server: Fastify and PostgreSQL, a package of its own. `src/receipts.ts` holds every step of a receipt, `src/present.ts` what each role is sent, `src/auth.ts` sign-in and sessions, `src/mail.ts` the alerts sent by e-mail, `migrations/` the database schema, `test/` its tests. It imports the rules of `src/domain`, so the screens and the server judge a result with the same code. `deploy/`: the Docker image, `docker-compose.yml`, the install and backup scripts (`ops/`) and the Render trial. `e2e-live/`: browser checks of a running system. `docs/`: [installing the product](backend/docs/DEPLOY.md) and the [security review](backend/docs/SECURITY-REVIEW.md). |
| `src/i18n` | Arabic, French and English wording. |
| `e2e` | Browser tests. |
| `docs` | [Acceptance criteria](docs/ACCEPTANCE.md), [conventions](docs/CONVENTIONS.md). |

Stack: React 19, TypeScript (strict), Vite, Tailwind CSS 4, shadcn/ui on Radix, React Router, TanStack Query, i18next, Vitest, Playwright with axe. Server: Node, Fastify 5, PostgreSQL, Vitest.

## What the server does

- **Accounts.** A username and a password per person, created by an administrator (the lab manager). Passwords never travel by e-mail: a forgotten one is replaced by the administrator, and the person chooses their own at the next sign-in. Passwords are stored only as a slow salted hash (scrypt). Eight wrong passwords in fifteen minutes lock the name for that time. A session ends after twelve hours without activity, or at once when the account is switched off.
- **Who may do what.** Every step is checked on the server against the role of the session, never against what the browser says: the warehouse and the lab manager register, the quality officer checks, the deputy or the manager distributes, any chemist takes a sample and whoever took it enters its results, only the manager decides on a failure and changes the standards.
- **Who sees what.** The lab (chemists, deputy, manager) is sent whole records. The warehouse, the quality officer and Purchasing are sent no tests, results, failures or trials, and a final decision only once it has been passed on; Purchasing alone is also sent the reason of a rejection or a concession. Formulas and development files never leave the lab.
- **Purchasing** has its own account: two lists (in progress, done) of what was delivered, the decision with its reason, and an alert when a decision is passed on. It changes nothing.
- **The delay before a decision is passed on** (ten seconds by default) and **undo** are kept in the database, so they survive a restart; only the person who did the step can take it back, and only until the warehouse and Purchasing are told.
- **A trace of everything.** Each change is written to `audit_log` with who, when and what; the database itself refuses to change or delete a line of it.

- **Years of records.** The screens load the work in progress and what was finished in the last 30 days (`RECENT_DAYS`). The archive, the reports, search and the "already registered" warning ask the server, which filters, sorts and pages over everything ever recorded (`archive_index`).
- **Files.** The supplier's certificate is a real file (PDF, JPEG or PNG, up to 10 MB), checked by its content, kept in the database with the receipt and opened from it by anyone who may see the receipt.
- **Excel and PDF.** The archive is exported to a real `.xlsx` (text only: no cell is a formula). The standards are imported from an `.xlsx`, checked row by row before anything is saved. Reports, the archive list and the lab's forms print through the browser, which is also how a PDF is saved.
- **Live updates.** A step saved by one person reaches the other open screens at once (PostgreSQL `LISTEN/NOTIFY`, sent to the browsers as server-sent events); the screens trust that link only while its signs of life arrive, so if it drops, or a proxy holds it back, they ask again every fifteen seconds instead.
- **Alerts by e-mail.** Once the server is given a mail server (`SMTP_URL`, `MAIL_FROM`), every alert of the bell is also sent to the people it is for, at the address the administrator put on their account, in their own language, with a link to the record. A letter waits a minute before it leaves, so a typing mistake put right at once is never sent; one the mail server refuses is tried again for a day. Each person can switch their own off. See [backend/docs/DEPLOY.md](backend/docs/DEPLOY.md).
- **Backups.** With Docker Compose a `backup` service writes a dated copy of the database every day and `backend/deploy/ops/restore.sh` puts one back: see [backend/docs/DEPLOY.md](backend/docs/DEPLOY.md).

## Still the installer's job

The chosen host is a rented server (a Hostinger VPS) behind a Cloudflare Tunnel on the lab's domain: `backend/deploy/ops/ship.sh` sends the code to it and `backend/deploy/ops/server.sh` installs or updates it there, step by step in [backend/docs/DEPLOY.md](backend/docs/DEPLOY.md). The lab still provides the server, the domain on Cloudflare and a mailbox for the alerts; copying the backups to another machine and monitoring remain to set up. A trial on the internet is described there too (`backend/deploy/render.yaml`).

## Publishing

`main` is published to GitHub Pages by `.github/workflows/deploy.yml`. It runs only after the whole CI workflow (lint, type check, tests, build and the browser tests) has passed on that commit of `main`. One-time setup by the repository owner: **Settings → Pages → Source: GitHub Actions**. The page asks search engines not to index it.

Changes go through a pull request; CI (`.github/workflows/ci.yml`) must be green before merging.

## What the demo does not prove

The demo keeps everything in the browser, so there a few things are true only on screen. The server does them properly:

- **Who sees what.** In the demo the data of every role is in the browser and only hidden. The server sends each role only what it may see, and the state of a receipt with it.
- **People.** The six demo people, the chemists and the departments are fixed lists in `src/api/seed.ts`. On the server they are accounts with ids; a renamed person keeps their past records.
- **Undo and the ten-second delay** are kept in memory by the demo, and in the database by the server.

## Assumptions

A small "≈" beside a title marks a point the lab has not confirmed first-hand. Clicking it shows the note and the number of the open question. Three of them shape the flow: who registers a delivery, who gives the sample to a chemist, and what a quality check with remarks does. The lab answered most of the first two on 1 December 2026: the warehouse and the lab manager both register, and a sample given to one chemist can be taken by any chemist of the team.

## Not done

SMS notifications: alerts are in the product and by e-mail; SMS needs a paid account with an SMS provider, which the lab would have to choose. E-mail was sent to a mail catcher on a developer machine, not yet through a real mail provider. Phones and tablets were tested in Safari on Apple's iPhone and iPad simulators (registering a delivery with a photo of the certificate, entering results, deciding, the accounts page), not on a device held in the hand, and not on Android. In the demo on GitHub Pages, which has no server, files, Excel and PDF are still announced as simulated.
