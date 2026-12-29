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

## The lab's review of 15 December 2026

Written on 17 December, before the change. Source: 28 voice notes from the lab (first-hand). They replace criteria 34 (a lab sample has no other step), 37 (no choice at registration), the automatic acceptance in 3 and 7, and "only the chemist who took it enters its results" in 16.

**Warehouse**

39. **Three lists:** in progress, accepted, rejected. A result moves there only once it is passed on.
40. **Expected deliveries.** Purchasing's weekly list is loaded from Excel (simulated). Registering a delivery ticks off its line by itself and drops it from the open list; what has not arrived stays, and a late line says so.
41. **A material with no code** can be registered by its name and details. The lab manager is alerted at once and gives it a code; the quality check does not wait for that. Analysis does.
42. **Supplier, manufacturer and country of origin** are three separate fields, shown wherever a record names its supplier.
43. **No lot number on the warehouse's form.** The quality officer enters it when taking the samples, where the warning about a lot already received now sits.
44. **The warehouse gets an alert** when a delivery is accepted or rejected: the decision only.

**Quality officer**

45. **The check is spelled out:** packaging sound, production dates clear and written, expiry dates clear and written, the lot numbers, then the number of samples. A "no" needs a remark.
46. **A request for a new sample** alerts the quality officer as well as the chemist.

**Lab**

47. **Arrivals are in sight.** The whole lab sees what has arrived and waits for sampling, marked as such.
48. **A colleague can finish.** Any chemist can complete results on a sample another one received. Who received it stays, and who entered each result is kept.
49. **One record per lot.** Four lots give four analyses, four decisions and four reports. The lots of one delivery link to each other, and can be given to the chemists in one step.
50. **A second sample or a second test gets its own dated column**, on screen and in the report, beside the first.
51. **Nothing is accepted before the lab manager or the deputy approves the certificate**, even when every result conforms. Until then nobody outside the lab is told, and they see "in analysis". The manager can also ask for a new sample or a new test, or reject.
52. **Three names:** Madar's coded name, the scientific name, and the trade name, which is kept per supplier with its manufacturer and origin.
53. **Three types:** raw material, filling or packaging, perfume.
54. **A new supplier is marked** on its first delivery, and the lab manager is alerted.

**Lab samples**

55. **Same steps as a delivery,** starting and ending in the lab: registered by the lab, the manager picks the tests (and a production trial or a stability test), then distribution, analysis, and approval or rejection.
56. **Or straight to the sample library** without testing, by the manager's choice. It can be sent for testing later.
57. **An approved sample joins the materials list by itself,** with its tests and supplier. Purchasing is told; the warehouse is not.
58. Samples are still never sent to the quality officer. The warehouse can register one, and then no longer sees it.

**Everyone**

59. **The archive is the lab's only.** The warehouse and the quality officer have no link to it, and its address shows a closed page. It has a samples view with search.
60. **The supplier's certificate can be attached at any stage**, by whoever has the record open.
61. **Remarks after use.** On an accepted delivery the lab can record a problem found in production. Purchasing is told, and the remark shows on that delivery when the supplier is searched in the archive.
62. **Registration asks: delivery or lab sample,** for the warehouse and the lab manager. The samples entry stays.
63. **What the lab did not say** carries a "≈": whether one failed lot holds back the others, who writes a production remark, whether the supplier may start without a manufacturer, how Purchasing is told.

## After the audit of 17 December 2026

Found by checking the program against what the lab has said, before the first commit of the round above. All are built.

**Nothing is lost**

64. **Trials are kept per sample.** When a new sample or a new test is asked for, the trials of the first one stay with their results, on screen and in the report.
65. **What the chemist observed** is written per test and for the whole sample, as on the lab's form. It is in the report, and only the lab sees it.
66. **The reason for "another trial"** in an existing product stays with the version.
67. **A material keeps the history of its changes:** what it was, what it became, who and when.
68. **Typed work survives** a correction of the registration, a switch between the delivery and the sample form, and the browser's Back on an observation or a note.

**No wrong pass**

69. **A test without its limit never passes,** and its material cannot be received. A limit line that can be read in two ways is refused, not guessed.
70. **A concession before the trials are finished** warns the manager, and the record and the report say which trials were skipped.
71. **A sample with the name of a known material** is only linked to it. It never changes the material's tests, its required trials or its approved suppliers.

**Corrections and questions**

72. **The quality officer is asked whether the quantity is right.**
73. **Another supplier for a known material** can be typed. The lab manager is asked to approve the supplier; the work goes on (Q-103).
74. **The second sample** has its own button for the quality officer (Q-104).
75. **A registration can be corrected:** until the quality check by the warehouse or the lab manager, then by the lab manager only, without the material or the supplier. Each change is in the log. Each lot keeps its own certificate and standards (Q-105).
76. **Open trials are in the chemist's to-do list,** and properties can be added under heat and under light.
77. **Search works** by number, order, lot, supplier, code and (for the lab) coded name, without accents, in the top bar and the archive.
78. **The report prints only what has happened:** no trial before it has begun, no end date before the approval or the decision.

## Ready for a server (27 December 2026)

Asked by the owner before a server is connected. Nothing here changes what the demo does; it changes what the screens rest on. The contract is in [BACKEND.md](BACKEND.md).

79. **No screen knows where the data comes from.** No screen imports the invented data, the stand-in server or the HTTP client; the linter refuses it. The chemists, the departments and the proposed properties come from the server like any other list.
80. **Who is signed in comes from the server.** Nobody signed in: the sign-in page, and nothing about the lab is asked for. The demo has nobody to sign in: it opens as the person last chosen, and its menu still offers its five people.
81. **Where there are accounts the menu offers to sign out** instead of the demo's people. The person is signed out on screen only once the server has confirmed it; then nothing of the lab stays on screen.
82. **A session that has ended** is noticed on the next request, a list or a change alike: the sign-in page comes up.
83. **A refused change says why,** in the person's language: not allowed, no longer there, changed by someone else, server out of reach, server fault. After "changed by someone else" the data is asked for again.
84. **A list that cannot be loaded says so,** with a way to ask again, instead of a page that waits for ever. What was already on screen stays.
85. **A second implementation of the interface, over HTTP,** exists and is chosen at build time. Each of its 40 requests is checked against the agreed route, method and body; who acts is never sent.
86. **A change made by someone else** reaches the screen through one place, whatever tells it: another tab of the browser today, the server's stream of changes tomorrow.

## The lab's own list (27 December 2026)

Asked by the owner: the lab's sheet "Matières premières & Fournisseurs" of 22 December 2026 as the data of the trial.

87. **The trial opens on the lab's list:** its 62 materials, its 101 supplier names with the country the sheet gives for each material, and what each material is used in. The invented demo stays one choice away, in the person's menu; the choice is kept in the browser.
88. **Nothing is invented beside it.** A material of the list has no test, no standard, no coded name; there is no delivery, sample or file. The two simulated Excel files, with their invented rows, are not offered there.
89. **A material of the list cannot be received by its code** until the lab manager has entered its tests and limits. Until then a delivery is registered by name, as for any material without a code.
90. **What is entered on the lab's list is kept from day to day,** in that browser only. The invented demo still starts again each day. The two never share their data.
91. **The code is ours, not the lab's:** `MP-001` to `MP-062`, in the order of the sheet. The unit is `kg` until corrected.
92. **A listed material is not made twice.** A delivery registered under the name of a material of the list, capitals and accents apart, leads the lab manager to that material to add its tests, not to "Create the material". When the warehouse typed the whole name of a listed material, the list's own spelling is kept; letters that only appear inside a name stay as typed and bring no other material's name.
93. **A first visit to the lab's list opens as the lab manager,** whose list it is, whatever the demo did in that browser before: each set of data keeps its own person. A person chosen on the list is kept on the list.
94. **When the browser does not keep what is entered,** because it has nowhere to keep it or refuses, the person is told, and the message stays until they close it.
95. **The register form shows the number the delivery will get** (`R-0001` on an empty list), and **the search finds any material,** not only the first twenty.

## How it is checked

- `npm run check`: lint, type check, unit and component tests, production build.
- `npm run e2e`: the main workflows in a real browser, plus an automated accessibility check (axe, WCAG 2.2 AA) on every main screen. Also, at five screen widths, that nothing sticks out sideways (in Arabic; again in French at the two phone widths, where the words are longest); the accessibility check again at phone width; and workflows on a phone, a tablet and a small laptop.
- The same checks run on every pull request; the site is published only from the checked main branch.

## Not in this trial

A server and a database (the screens are ready for one: criteria 79 to 86), a sign-in beyond one step, real notifications, file upload, Excel import and export (shown as simulated), keyboard shortcuts, the prototype's demo guide, a test on a real phone or tablet (the small screens were checked in a desktop browser set to their size).
