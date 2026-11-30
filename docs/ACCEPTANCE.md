# Acceptance criteria

Written before the screens were built (30 November 2026). The reference is the HTML design prototype reviewed on 29 November: the same screens, the same wording, the same behaviour.

## What it must do

1. **Home first.** Three picture tiles, one per system; each says how many things wait for the signed-in person.
2. **Five demo roles** on one screen: warehouse manager, quality officer, deputy manager, chemist, lab manager. Each has its own work list and opens on the first item that waits for it.
3. **Six stages for a raw material**, each done by its role and shown on the progress line: register, quality check, distribution, sample receipt, analysis, result. A role cannot do another role's step.
4. **Results:** the chemist types a value; the verdict appears at once from the stored standard. A failing value is kept, flagged, and the lab manager is alerted. A correction keeps both values.
5. **Decision on a failure:** the manager chooses a new sample, a retest, acceptance with a concession, or rejection. A concession or a rejection needs a written reason.
6. **Extra trials** (production, stability) block acceptance for the materials that need them.
7. **Telling the warehouse and Purchasing:** the decision only, ten seconds after it is final; until then the person who took the step can undo it, and nobody outside the lab sees it. Test results, failures and reasons stay with the lab.
8. **Materials and standards** (manager only): tests and limits per material, quick entry by typed lines, duplicates refused. Changing a standard does not change receipts already registered.
9. **Archive** of the three systems: search, filters by system, stage and status, saved filters.
10. **Reports:** received, inspected, conforming and non-conforming for a day, week, month or year.
11. **Development systems** (early concept): versions of a formula side by side with a 100 % total check; new-product files that can be stopped and stay in the archive.
12. **Arabic, French, English**; Arabic is right-to-left. Light and dark.
13. **Assumed points are marked.** Anything the lab has not confirmed first-hand carries a "≈" that opens the note and the question number; the three points that shape the flow (who registers, who distributes, what a quality check with remarks does) are among them.
14. **No back end.** All data is invented and lives in the browser. The data layer is one interface (`LabApi`) so a server can replace it without touching the screens.

## How it is checked

- `npm run check`: lint, type check, unit and component tests, production build.
- `npm run e2e`: the main workflows in a real browser, plus an automated accessibility check (axe, WCAG 2.2 AA) on every main screen.
- The same checks run on every pull request; the site is published only from the checked main branch.

## Not in this trial

Sign-in, a server, a database, real notifications, file upload, Excel import and export (shown as simulated), tablet and phone layouts, keyboard shortcuts, the prototype's demo guide.
