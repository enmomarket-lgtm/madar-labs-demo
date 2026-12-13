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
13. **Assumed points are marked.** Anything the lab has not confirmed first-hand carries a "≈" that opens the note and the question number; the three points that shape the flow (who registers, who distributes, what a quality check with remarks does) are among them. (Criteria 3 and 7 are widened by 15, 16 and 18 below.)
14. **No back end.** All data is invented and lives in the browser. The data layer is one interface (`LabApi`) so a server can replace it without touching the screens.

## Added after the lab's review of 1 December 2026

Written on 12 December 2026, before the change. Source: six voice notes from the lab manager and four written comments.

15. **Registration is flexible.** The warehouse manager and the lab manager can both register. The other three roles cannot register. (Until 13 December the form also had a kind, delivery or sample. Criterion 37 replaces that.)
16. **Distribution is flexible.** The lab manager or the deputy gives a sample to one chemist or several. Every chemist sees it: under "To do" for those it was given to, under "With the team" for the others. Any chemist can take it. The record keeps who it was given to and who took it. Only the chemist who took it enters its results.
17. **Application.** An optional field at registration: the product or factory where the material will be used, possibly in another country. On the first receipt of a material the form asks for it by name. It shows on the record and the archive search finds it.
18. **Purchasing gets the reason.** For a concession or a rejection, Purchasing is told the decision and its reason. The warehouse is told the decision only and never sees the reason on its screens.
19. **The archive says how long it keeps records:** no time limit, nothing deleted, marked as our proposal.
20. **Every point above that the lab has not confirmed word for word** carries a "≈" with its question number (Q-85, Q-91 to Q-94).

## Screen sizes (12 December)

21. **Desk, 1280 px and wider:** as before. A rail with names, the list beside the open record.
22. **Tablet, 768 to 1279 px:** the rail shows icons only and the demo person moves to the top bar. From 1024 px the list and the record are side by side; below that, one at a time.
23. **Phone, under 768 px:** the pages are tabs at the bottom. The list is one screen and the open record another, with the way back in the top bar; nothing opens by itself. The record scrolls as one page and its main button stays at the bottom. Registering starts from a round button on the list.
24. **Tables become cards where they do not fit:** the tests of a receipt (in any pane under 690 px), the archive and the non-conformities (under 1024 px), where the archive is sorted from a menu.
25. **Nothing sticks out sideways** on any main screen at 360, 390, 768, 1024 and 1280 px. The printed report keeps its paper layout and scrolls inside its own frame.

## The phone, drawn again (13 December)

Written before the change. The owner did not like the phone screens of 12 December: the desk squeezed into one column. The direction comes from task and inspection apps and was shown to the owner as a drawing first. Tablet and desk stay as in 21 and 22.

26. **Home:** what waits for the person comes first, as one card with one button that opens it. Work that is still open comes before a receipt that was just finished. The card's place is held while the list loads, so nothing under it moves. The three systems are short rows with their counts. The tabs are at the bottom here too.
27. **Lists** (my work, materials, files): each item is a card. A receipt's card shows its status as a chip and, for the lab, a bar of its tests with the count.
28. **An open receipt:** name, number and status first. One line says "stage n of m" with a bar, in place of the row of circles. Three tabs: this step, details, log. Changing tab, or turning the phone on its side, does not lose what was typed in the step.
29. **The tests are a checklist** wherever the pane is narrow: a mark, the name, the limit and the supplier's value, and the result at the end of the line. The next empty result is marked.
30. **One main button**, fixed at the bottom of the step and as wide as the screen. Two exceptions: while results are entered the count sits beside it, and a second button (cancel, next in my list) shares its row. A long label goes onto two lines; nothing is cut off, in French and English as in Arabic.
31. **The top bar** has three buttons at most. Language and theme are in the person's menu.

## Lab samples (13 December, after the lab's written comment)

Written before the screens were built. The comment: some materials reach the lab with no registration and no quality check; they are lab samples, not shipments; they must still be entered, because the lab may use them later for a new product or to improve a current one; they should have their own entry, with the raw materials.

32. **Own entry.** The raw-materials menu has an entry "Lab samples", on every screen size, for the lab: the manager, the deputy and the chemists. The warehouse and the quality officer do not have it, opening its address shows them a closed page, and the list of samples is not sent to them.
33. **Entered in one step by the lab.** Required: the name of the material, and the quantity with its unit. Optional: where it came from, what it is for (a new product, improving a current product, or kept for later), and a note. The number, the date and the person are filled in by the system.
34. **No other step.** A lab sample has no supplier check, no lot, no quality check, no distribution, no decision, and nobody is told. It never shows in "My work", the archive of receipts or the reports.
35. **Kept and found again.** The list shows every sample, newest first, with a search by name, number or origin. An open sample shows what was entered; the lab can change what it is for and the note.
36. **Usable in a new product.** In a new-product file, a lab sample can be picked as a raw material, beside the materials of the catalogue. The sample then lists the files that use it. Not built: picking a sample in an existing-product file, which has no list of materials to pick from (its formula lines are typed names).
37. **Registration is for deliveries.** The registration form no longer asks "delivery or sample". The lab manager can still register a delivery.
38. **What the lab has not confirmed** carries a "≈" with Q-95: who enters a sample, that nothing is tested against a standard, that nobody is told, and where the entry sits.

## How it is checked

- `npm run check`: lint, type check, unit and component tests, production build.
- `npm run e2e`: the main workflows in a real browser, plus an automated accessibility check (axe, WCAG 2.2 AA) on every main screen. Also, at five screen widths, that nothing sticks out sideways (in Arabic; again in French at the two phone widths, where the words are longest); the accessibility check again at phone width; and workflows on a phone, a tablet and a small laptop.
- The same checks run on every pull request; the site is published only from the checked main branch.

## Not in this trial

Sign-in, a server, a database, real notifications, file upload, Excel import and export (shown as simulated), keyboard shortcuts, the prototype's demo guide, a test on a real phone or tablet (the small screens were checked in a desktop browser set to their size).
