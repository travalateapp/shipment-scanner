# Travalate on Cloudflare

One folder for all apps. TravalBook is the first; the others follow with the same base.

| Folder | What it is |
|---|---|
| `shared/` | Used by every app: safe saving (`lib`), requests (`server`), photos and files (`files`), Maintenance Mode (`maintenance`), notifications (`firebase`), Sheet copy and backup (`sheets`), app-to-app calls (`connect`) |
| `apps/travalbook/` | TravalBook: its rules (`src`), tables (`migrations`), page (`public`), settings (`wrangler.toml`) |
| `apps/cashbook/` | Cash Book, the same way. Reads the Maintenance switch straight from TravalBook's database |
| `apps/attendance/` | Attendance: runs `attendance-app/Code.gs` itself, unchanged, on `shared/gas/` |
| `shared/gas/` | Stand-in for the Google services (tabs, properties, cache, Drive files), inside a Durable Object. For big apps: no rewriting of their rules |
| `apps/_template/` | The starting point for the next app, with its own test |
| `tools/` | `copy-from-sheet.gs` (move an app's data in), `build-page.mjs`, `install.mjs`, `google-helper.mjs`, `move.mjs` (moves an app, see below) |
| `google/` | The "TravalBook helper" Apps Script: reset emails and the maintenance switch of the apps still on Google (`Bridge.gs`), nightly copy and going back (`Backup.gs`) |
| `google-mover/` | The "Travalate mover" Apps Script: reads a Sheet and its Drive files for `move.mjs` |
| `test/` | Runs the old Apps Script code and the new server side by side. `npm test` |

Every app has its **own** Worker, database and file storage. Change `shared/` → run `npm test` → deploy the apps one by one.

## TravalBook: setup

`.github/workflows/deploy-travalbook-cloud.yml` does the installing, on every merge that changes `cloud/` or by hand (Actions → Run
workflow): it tests, makes the database and file storage if they are missing, updates the tables, installs the app and sets its secrets.

1. GitHub secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts, D1 and Workers R2 Storage: write) and `CLOUDFLARE_ACCOUNT_ID`
2. Run it. The summary shows the `workers.dev` address. `SETTINGS_KEY` is made once and stays in Cloudflare only.
3. GitHub secret `TRAVALBOOK_IMPORT_SECRET` (a long random text), run it again, then `tools/copy-from-sheet.gs`: run `copyAll`.
   The log must say "All rows match" and list no files as not copied.
4. `set-up-travalbook-helper.yml` makes the Apps Script project "TravalBook helper (Cloudflare)" with new secrets on both sides. Open it
   once in script.google.com and run `setUpHelper`: it asks for the permissions, makes the nightly-copy Sheet and turns the copy on.
5. Open the `workers.dev` link and test. `PUSH_ONLY` names who gets notifications (only Pramil while testing).
6. Admin → More: set the PIN, the Firebase files and the Production link again (they cannot be copied).

## Moving an app (Cash Book and later ones)

1. Merge the app: its own workflow (`deploy-cashbook-cloud.yml`) installs an empty server.
2. Actions → **Move an app** → `setup`. Only the very first time: Pramil opens the project "Travalate mover (Cloudflare)" and runs `allow`.
3. `test`: copies the Sheet and the bill photos. As often as you like; nothing on Google changes.
4. `live`: test copy, the old link then shows "has moved", last copy, live. If anything differs, the old app is opened again by itself.
5. Release the Android app with the new page, and run `set-up-travalbook-helper.yml` once: the app gets its own nightly-copy Sheet.

Another app: add it to `APPS` in `tools/move.mjs`, to `OTHERS` in `tools/google-helper.mjs`, and to the two lists in `move-app.yml`.
Going back: as for TravalBook below, then put `Code.gs` back in the old project and update its deployment (same link).

## Apps that keep their own Code.gs (`shared/gas/`)

`tools/build-gas.mjs` wraps `<app>/Code.gs` without changing a line; `engine.js` gives it tabs, properties, cache and files. All requests go
to one Durable Object, one after the other (what LockService did). A new Google function used in Code.gs must be added to `engine.js`:
the tests stop on an unknown one. `check.js` holds the questions that the mover asks to both servers. Data can be put back to any moment of the last 30 days
(Durable Object point-in-time recovery). A payslip PDF and nothing else is still made by Google, through `google/Bridge.gs`.

## Instant screens and taps

- `tools/connector.js`: lists named in `keep` (`page-app.js`) open with their last answer, then refresh. Tasks and the login stay on the phone.
- `apps/travalbook/page-extra.js`: a task step shows before the server answers. `guessTask` must follow the rules of `taskAction` in
  `src/tasks.js`; `instant.test.mjs` compares the two. Change them together.
- Changed one of the replaced functions in the live page? The build stops and names it. Update `page-extra.js`, then build with `--accept`.

## Switch night

1. Stop the old app **without archiving it** (an archived link can never be used again): Deploy → Manage deployments → ✏ Edit →
   "Who has access": **Only myself** → Deploy. Delete its `cronTick` trigger. Leave the Sheet alone, and do not merge changes to
   `daily-task-app/` (its auto-deploy could open it again).
2. Run `copyAllAndGoLive`.
3. Set `PUSH_ONLY = ""` in `wrangler.toml` and merge it.
4. Run `npm run page:travalbook` and release that page to
   GitHub Pages (`dailytask/`) and the Android app.
5. Delete `TRAVALBOOK_IMPORT_SECRET` in GitHub, and IMPORT_SECRET in Cloudflare (Workers → travalbook → Settings)

## Maintenance Mode

Pramil's switch in Admin → Maintenance still closes all 8 apps. The "Travalate Maintenance" Sheet stays the master for the apps on
Google: TravalBook first changes the Sheet through the bridge, then its own database. ON or OFF typed in the Sheet by hand reaches
TravalBook within 5 minutes. Until the switch night the copy only *follows* the Sheet: its own switch is refused, so testing can never
close the real apps. `MAINT_USER` in `wrangler.toml` is Pramil's employee id; it does not change in the move.

## Going back to the old app

1. Put `google/Backup.gs` in a new Apps Script project (see the top of the file). Script properties `SHEET_ID` and `COPY_BACK = YES`.
2. `npx wrangler delete -c apps/travalbook/wrangler.toml` stops the app. Do this **after** step 3 (the script needs it), with the team told not to use it.
3. Run `copyBackToOldApp`. It first saves a full copy of the original spreadsheet, then the log shows a `chat_seq` number.
4. In the old app's Apps Script set the script property `chat_seq` to that number, set "Who has access" back to **Anyone**, and add the
   `cronTick` trigger again. Release the old page and Android app again.

A single mistake in the data needs none of this: `npx wrangler d1 time-travel restore travalbook --timestamp=...` (last 7 days on the free plan).

## The next app

1. Copy `apps/_template`, rename it, set the names in `wrangler.toml`, and write the tables in `migrations/0001_init.sql`.
2. Port the functions from its `Code.gs` into `src/`. List its Sheet tabs in `sheets`: copying, nightly copy and going back then work.
3. Compare old and new like `apps/travalbook/test/compare.test.mjs`. Only switch when every answer is the same.
4. When the other app it talks to is also here, add `[[services]]` to `wrangler.toml` and drop the link and secret.

Rules that keep all apps inside the free plan (the limits are shared by the whole account):

- Read only the rows you need, through an index. Never load a whole table and filter it in code.
- Stock and other totals: keep a running total table, updated in the same `write()` as the entry.
- One timer per app at most (5 for the account). Several jobs can share it, as in `apps/travalbook/src/timed.js`.
- 10 ms of computing per request on the free plan. Measure an app's heaviest screens before moving it; if some stay over 10 ms, the $5 plan solves it.
- Logins stay per app for now. A shared login can come later as its own database (8 apps + 1 = 9 of the 10 free databases).

Order: TravalBook, Cash Book, PO app, Attendance, Inventory, Production, Blinkit Planner, Shipment Manager. One at a time, each with a few days of testing.
