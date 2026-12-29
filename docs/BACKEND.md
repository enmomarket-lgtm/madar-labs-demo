# Connecting a server

What the front end expects from a server, and what is still done in the browser. Read with `src/api/lab-api.ts`, which is the contract itself.

## Where the two meet

- `src/api/lab-api.ts`: the interface. Every screen reads and changes data only through it (`src/api/hooks.ts`). A lint rule stops a screen from importing an implementation or the invented data.
- `src/api/mock-api.ts`: the stand-in, in the browser. It is what runs today.
- `src/api/http-api.ts`: the same interface over HTTP. Chosen at build time with `VITE_API=http` (`npm run dev:live`, `npm run build:live`; the value is in `.env.live`). It expects the server at `/api` beside the pages; in development `/api` is passed on to `API_TARGET`, by default `http://127.0.0.1:8787`.
- `src/api/client.ts`: the one line that chooses between the two.

A server that answers the routes below needs no change in any screen.

## Rules of the contract

- **Who acts is never sent.** Every function of the interface names an `actor`; over HTTP it is dropped. The server reads the person from the session and must check each step itself. The checks in `mock-api.ts` (`only(actor, …)`) say who may do what.
- **What a person may see is the server's job.** The warehouse and the quality officer are never sent lab samples, and must not be sent the lab's results before the decision is passed on. Today the screens hide them (`shownState`, `seesResults` in `src/domain/queues.ts`); a server must not rely on that.
- **Session:** a cookie of the same site. Requests carry `X-Requested-With: madar`; refuse a change without it. They also carry `X-Idle`: the seconds since anyone last touched the page. The screens ask again by themselves, so count a request as a person's activity only while that number is small; the stream never counts. A screen left open must still be signed out.
- **After a session has ended** the next person signs in on the address the last one left. What they may see there is the server's answer, as everywhere.
- **Bodies:** JSON both ways. A change always carries a body, `{}` when it has nothing to say.
- **Refusals:** `{ "error": { "code": "…", "message": "…" } }` with a fitting status. The codes:

| Code | Status | What the person is told |
|---|---|---|
| `unauthorized` | 401 | Nothing: the sign-in page comes up, and nothing of the lab stays on screen. |
| `forbidden` | 403 | Not allowed. |
| `not_found` | 404 | The record no longer exists. |
| `invalid` | 400, 422 | Not accepted; check what was entered. |
| `conflict` | 409 | Someone else changed it; the data is asked for again. |
| `nothing_to_undo` | 409 | The step can no longer be taken back. |
| `too_many` | 429 | Wait, then try again. |
| `server` | 500 | The server had a problem. |
| `network` | none, 502 to 504 | The server cannot be reached. |

  The message is for the log, not for the screen: the screen says it in the person's language, from the code (`src/api/errors.ts`).
- **Answers:** a change to a record answers with the whole record as that person may see it. The screen puts it in place at once and asks for nothing else.
- **Changes by someone else:** `GET /events` is a stream (`text/event-stream`). Each message is one word. `receipts`: a step on a delivery or a sample; the screen asks again for the records, the alerts, Purchasing's list, the materials and the suppliers. Any other word (`catalog`, `all`): everything. No record travels this way (`src/api/live.ts`).
  - **A sign of life:** send `event: beat` followed by a `data:` line (any word; a browser drops an event that carries no data) at least every 25 seconds. An open stream silent for 40 seconds is taken for one that a proxy is holding back: it is opened again and everything is asked again. A server that sends no beat is therefore asked for everything every 40 seconds.
  - **A stream that ends** is opened again by the browser. After any gap the screen asks for everything again.
  - **A stream that is refused** (any status but 200) is opened again after 15 seconds. The screen also asks `GET /auth/me` at once: if nobody is signed in any more, the sign-in page comes up and nothing of the lab stays on screen. This is how a screen nobody is at is cleared once its session has ended, so end the stream when the session ends and refuse the next one.

## Routes

"In PR 4" says whether the server of pull request 4 already answers it, read from that branch's own client.

| Function | Request | Body | Answer | In PR 4 |
|---|---|---|---|---|
| `me` | `GET /auth/me` | | `{ user }`; `{ user: null }` when nobody is signed in (a 401 is read the same way) | yes |
| `signIn` | `POST /auth/login` | `{ username, password }` | `{ user }` | yes |
| `signOut` | `POST /auth/logout` | `{}` | any JSON, or nothing | yes |
| `listLookups` | `GET /lookups` | | `{ chemists, departments, properties }` | yes, without `properties` |
| `watch` | `GET /events` | | stream | yes |
| `listSuppliers` | `GET /suppliers` | | `Supplier[]` | yes |
| `listMaterials` | `GET /materials` | | `Material[]` | yes |
| `createMaterial` | `POST /materials` | `MaterialInit` | `Material` | yes, with `{ name }` only |
| `saveMaterial` | `PUT /materials/:id` | `Material` | `Material` | yes, with `kind` raw or compound only |
| `addSupplier` | `POST /suppliers` | `{ name }` | `Supplier` | yes |
| `listReceipts` | `GET /receipts` | | `Receipt[]` | yes |
| `registerReceipt` | `POST /receipts` | `RegisterInput` | `Receipt` | yes, but it asks for a `lot`, now given at the quality check |
| `correctReceipt` | `PUT /receipts/:id` | `RegisterInput` | `Receipt` | **no** |
| `approveSupplier` | `POST /receipts/:id/supplier/approve` | `{}` | `Receipt` | **no** |
| `registerSample` | `POST /samples` | `SampleInput` | `Receipt` | **no** |
| `triageSample` | `POST /receipts/:id/triage` | `TriageInput` | `Receipt` | **no** |
| `saveSample` | `PATCH /receipts/:id/sample` | part of `SampleInput` | `Receipt` | **no** |
| `codeMaterial` | `POST /receipts/:id/material` | `{ materialId }` | `Receipt` | **no** |
| `checkQuality` | `POST /receipts/:id/check` | `QcInput` | `Receipt` (the first lot) | yes, before lots |
| `assignSample` | `POST /receipts/:id/assign` | `{ chemists, allLots }` | `Receipt` | yes, without `allLots` |
| `takeSample` | `POST /receipts/:id/take` | `{ code }` | `Receipt` | yes |
| `setResult` | `PUT /receipts/:id/results/:testId` | `{ field, value }` | `SetResultOutcome` | yes |
| `saveObservation` | `PUT /receipts/:id/observation` | `{ text, testId? }` | `Receipt` | **no** |
| `takeNewSample` | `POST /receipts/:id/new-sample` | `{}` | `Receipt` | **no** |
| `saveTrials` | `PUT /receipts/:id/trials` | `ExtraTrials` | `Receipt` | yes |
| `finishTrials` | `POST /receipts/:id/trials/finish` | `{}` | `Receipt` | yes |
| `approve` | `POST /receipts/:id/approve` | `{}` | `Receipt` | **no** |
| `decide` | `POST /receipts/:id/decision` | `{ kind, why }` | `Receipt` | yes |
| `attachCoa` | `POST /receipts/:id/coa` | `{ file }` (a name) | `Receipt` | **no** (it has `POST /files`) |
| `addRemark` | `POST /receipts/:id/remarks` | `{ text }` | `Receipt` | **no** |
| `undo` | `POST /receipts/:id/undo` | `{}` | `Receipt` | yes |
| `canUndo` | `GET /receipts/:id/can-undo` | | `{ can }` | yes |
| `listExpected` | `GET /expected` | | `Expected[]` | **no** |
| `importExpected` | `POST /expected/import` | `{ rows }` | `{ added }` | **no** |
| `listNotices` | `GET /notices` | | `Notice[]`, this person's | yes |
| `markNoticeRead` | `POST /notices/:id/read` | `{}` | any JSON, or nothing | yes |
| `listDevelopments` | `GET /developments` | | `Development[]` | yes |
| `saveDevelopment` | `PUT /developments/:id` | `Development` | `Development` | yes |
| `listProjects` | `GET /projects` | | `Project[]` | yes |
| `createProject` | `POST /projects` | `NewProjectInput` | `Project` | yes |
| `saveProject` | `PUT /projects/:id` | `Project` | `Project` | yes |

`listDemoPeople` and `reset` make no request: a real server has no demo people and no first data to go back to.

The build for a real server still carries the stand-in and its invented data, unused (`client.ts` names both). It can be left out of that build once a server is in use.

The 13 routes marked **no** are the flow the lab asked for after pull request 4 was cut (lots, lab samples, approval by the manager, Purchasing's list, remarks from production).

## Still done in the browser

Each of these works with a server as it is, but will want to move. None is hidden behind the interface yet; each is a change to the interface and to the screens that use it.

| # | What | Where | Why it matters with a server |
|---|---|---|---|
| 1 | The archive and the reports are worked out in the browser from the whole list of records. | `features/archive`, `features/reports` | The list grows without end. Pull request 4 has `POST /archive/search` and `POST /reports/summary`. |
| 2 | A certificate is a file name. No file is read or sent. | `attachCoa`, `RegisterInput.coa` | Pull request 4 has `POST /files` and an `Attachment`. The forms need a real file field. |
| 3 | People are written on records by their display name (`by`, `assigned.to`, `chemist`). | `domain/types.ts` | Two people with the same name, or a renamed one, cannot be told apart. |
| 4 | `Person.id` is the role. Screens read `user.id` as the role in 81 places, in 21 files. | all features | An account needs its own id. Pull request 4 keeps `id` as the role and adds `uid`. |
| 5 | Two people saving the same material, file or project: the last one wins, silently. | `saveMaterial`, `saveDevelopment`, `saveProject` | The screens already answer a `conflict` refusal; the records carry no version to send. |
| 6 | A registration sent twice (a double click on a slow line) makes two records. | `registerReceipt`, `registerSample` | Needs a key per form, sent with it. Pull request 4's server already accepts a `key`. |
| 7 | While a decision waits to be passed on, the screen asks for the list every second. | `useReceipts` in `hooks.ts` | Fine in the browser, heavy on a server. With `GET /events` it is not needed. |
| 8 | The import of standards from Excel is a picture of it: fixed rows for two invented materials. | `features/materials/model.ts` | Needs a real file and a route. |
| 9 | Sign-in is one step: name and password. | `features/account/sign-in.tsx` | A second step, a forced new password and the accounts page are in pull request 4. |
| 10 | The archive's saved filters are kept per browser, not per person. | `features/archive/saved-filters.ts` | The next person at the same computer finds the last one's filters. |
| 11 | A change still on its way when its sender signs out is not stopped. | `hooks.ts`, `app/providers.tsx` | If it is refused, nothing is said to the next person. If it is saved, its answer can be put into the next person's list until that list is asked for again. Needs requests that can be called off. |
