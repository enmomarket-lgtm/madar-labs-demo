# Acceptance criteria

Written before the screens were built (30 November 2026). The reference is the HTML design prototype reviewed on 29 November: the same screens, the same wording, the same behaviour.

## What it must do

1. **Home first.** Three picture tiles, one per system; each says how many things wait for the signed-in person. *Changed on 14 December:* the lab (chemists, deputy, lab manager) sees the three; the warehouse, quality and Purchasing see raw materials only, as the formulas stay inside the lab (review of 13 December). The V3 deck shows three tiles to the warehouse too: the lab is asked to confirm.
2. *Superseded by 32 and 36:* each person now signs in with their own account, and Purchasing is a sixth role. As first written: **five demo roles** on one screen: warehouse manager, quality officer, deputy manager, chemist, lab manager. Each has its own work list and opens on the first item that waits for it.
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
14. *Superseded on 13 December by the server (37):* records are kept in PostgreSQL. As first written: **no back end.** All data is invented and lives in the browser. The data layer is one interface (`LabApi`) so a server can replace it without touching the screens.

## Added after the lab's review of 1 December 2026

Written on 12 December 2026, before the change. Source: six voice notes from the lab manager and four written comments.

15. **Registration is flexible.** The warehouse manager and the lab manager can both register. The form has a kind, delivery or sample: a delivery by default for the warehouse, a sample for the lab manager. The other roles (quality, deputy, chemist, Purchasing) cannot register.
16. **Distribution is flexible.** The lab manager or the deputy gives a sample to one chemist or several. Every chemist sees it: under "To do" for those it was given to, under "With the team" for the others. Any chemist can take it. The record keeps who it was given to and who took it. Only the chemist who took it enters its results.
17. **Application.** An optional field at registration: the product or factory where the material will be used, possibly in another country. On the first receipt of a material the form asks for it by name. It shows on the record and the archive search finds it.
18. **Purchasing gets the reason.** For a concession or a rejection, Purchasing is told the decision and its reason. The warehouse is told the decision only and never sees the reason on its screens.
19. **The archive keeps every record and deletes nothing.** How long records must be kept is the lab's decision (Q-94); until then nothing is deleted, and the archive promises no period.
20. **Every point above that the lab has not confirmed word for word** carries a "≈" with its question number (Q-85, Q-91 to Q-97).

## Screen sizes (12 December)

21. **Desk, 1280 px and wider:** as before. A rail with names, the list beside the open record.
22. **Tablet, 768 to 1279 px:** the rail shows icons only and the demo person moves to the top bar. From 1024 px the list and the record are side by side; below that, one at a time.
23. **Phone, under 768 px:** the pages are tabs at the bottom. The list is one screen and the open record another, with the way back in the top bar; nothing opens by itself. The record scrolls as one page and its main button stays at the bottom. Registering starts from a round button on the list.
24. **Tables become cards where they do not fit:** the tests of a receipt (in any pane under 690 px), the archive and the non-conformities (under 1024 px), where the archive is sorted from a menu.
25. **Nothing sticks out sideways** on any main screen at 360, 390, 768, 1024 and 1280 px. The printed report keeps its paper layout and scrolls inside its own frame.

## The phone, drawn again (13 December)

Written before the change. The owner did not like the phone screens of 12 December: the desk squeezed into one column. The direction comes from task and inspection apps and was shown to the owner as a drawing first. Tablet and desk stay as in 21 and 22.

26. **Home:** what waits for the person comes first, as one card with one button that opens it. Work that is still open comes before a receipt that was just finished. The card's place is held while the list loads, so nothing under it moves. The systems the person may open are short rows with their counts. The tabs are at the bottom here too.
27. **Lists** (my work, materials, files): each item is a card. A receipt's card shows its status as a chip and, for the lab, a bar of its tests with the count.
28. **An open receipt:** name, number and status first. One line says "stage n of m" with a bar, in place of the row of circles. Three tabs: this step, details, log. Changing tab, or turning the phone on its side, does not lose what was typed in the step.
29. **The tests are a checklist** wherever the pane is narrow: a mark, the name, the limit and the supplier's value, and the result at the end of the line. The next empty result is marked.
30. **One main button**, fixed at the bottom of the step and as wide as the screen. Two exceptions: while results are entered the count sits beside it, and a second button (cancel, next in my list) shares its row. A long label goes onto two lines; nothing is cut off, in French and English as in Arabic.
31. **The top bar** has three buttons at most. Language and theme are in the person's menu.

## How it is checked

- `npm run check`: lint, type check, unit and component tests, production build.
- `npm run e2e`: the main workflows in a real browser, plus an automated accessibility check (axe, WCAG 2.2 AA) on every main screen. Also, at five screen widths, that nothing sticks out sideways (in Arabic; again in French at the two phone widths, where the words are longest); the accessibility check again at phone width; and workflows on a phone, a tablet and a small laptop.
- The same checks run on every pull request; the site is published only from the checked main branch.

## With the server (13 December)

32. **Sign-in.** Nobody sees anything before signing in with a username and a password. A wrong one says so without saying which of the two is wrong; eight wrong ones lock the name for fifteen minutes.
33. **Accounts** are created by an administrator, who gives a first password; the person must replace it at the first sign-in and nothing opens before. An administrator changes a name or a role, switches an account off (the person is signed out at once) and gives a new password. An administrator cannot switch off or demote their own account, and one active administrator always remains.
34. **Each step is refused by the server** to a role that may not do it, whatever the screen shows.
35. **Outside the lab, the server sends no results.** The warehouse, the quality officer and Purchasing receive no tests, results, failures, corrections or trials; a decision only once passed on; and only Purchasing the reason of a rejection or a concession.
36. **Purchasing** signs in like everyone else, sees deliveries in progress and done, reads the decision and its reason, gets an alert when a decision is passed on, and can change nothing.
37. **Nothing is lost on a restart:** records, the delay before a decision is passed on, undo, and alerts are in the database.

Checked by `npm run backend:test` (the server's rules, over HTTP, against PostgreSQL, including the screens' own client against the real server) and by `src/features/account/sign-in.test.tsx`.

## After the review of 14 December

Each point is checked by the server's tests (`npm run backend:test`) and, where a screen changed, by its component test.

38. **Sign-in resists guessing.** Wrong passwords are counted one at a time, so a burst cannot guess past the limit. The lock holds the name for the address that guessed it; someone guessing from elsewhere cannot lock a person out of their own computer. One address trying many names is stopped too.
39. **A screen left open signs out.** Only a person's activity keeps a session alive, not the screen's own refreshing; the live updates end with the session.
40. **A sample is never stuck with an absent chemist.** The lab manager or the deputy hands a sample being tested to another chemist, results kept, and the log says so. A chemist who holds samples cannot be switched off or moved to another role before they are handed over.
41. **The lab manager distributes too** (V3, p. 3): a sample waiting for distribution is on the deputy's list and on the manager's, and both are alerted.
42. **The stability test runs its whole length** before the trials are finished, unless it has already failed. The demo still lets them be finished early, and says so.
43. **A step is not taken back over later work.** Once something is saved after it (new results after a retest, a hand-over), "Undo" is no longer offered.
44. **A failed extra trial stays in the record:** in the round it belongs to, in the printed report, and in the lab's list of non-conformities.
45. **Purchasing's alert and e-mail carry the reason** of a concession or a rejection (V3, p. 13); the warehouse's never do.
46. **The standards stay inside the lab.** Outside it a material is its name, its suppliers and how many tests it has; the production departments are sent to the lab only.
47. **A formula file keeps every version,** and a save built on a version a colleague has since replaced is refused with a message, not merged.
48. **Saved archive filters belong to the person,** so on a computer the lab shares one person's filters are not the next one's.
49. **A file for an existing product is opened by the lab manager or the deputy** (14 December), who name the chemist in charge, as they do for samples. The form takes the formula in production, typed or pasted from a spreadsheet, and the properties to compare; it reads each line back, and refuses a formula that does not add up to 100 % or a chemist outside the team. That formula is V00 and is never changed; the chemist's changes are new versions beside it. The chemist sees the file on their home page.
50. **A formula keeps the order it was written in:** components in the order they are added, properties as the lab lists them (the database used to sort them by length).
51. **The label of a finished-product bag is printed from the product** (15 December, from the client's paper form "SER-PET LINE"). It has the form's eleven lines in the form's order, always in English; the batch, the bag and the weight in large type, the shift, the grade and the washing as marks, the units printed (kg, %). A line left empty prints empty, to be written by hand. A QR code repeats what is printed once the batch and the bag are given. Two labels on an A4 sheet with a line to cut, or one on A5. "Next bag" adds one to the bag number and clears its grade, weight and moisture. The labels are not kept in the product yet (Q-97); the unit of the flex size and of the moisture are to confirm (Q-95, Q-96).

## Not in this trial

SMS notifications (alerts are inside the product and, when an address is set, by e-mail), keyboard shortcuts, the prototype's demo guide, a test on a real phone or tablet (the small screens were checked in iOS simulators for iPhone and iPad, and in a desktop browser set to their size).
