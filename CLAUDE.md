# All Google Apps Script web apps — one repo

This repository is the single home for every Google Apps Script web app. Every Claude session on this repo starts
with all the code already here, so there is no need to re-upload `Code.gs` / `.html` files in a new chat.

## Layout

| Folder | App | Notes |
|---|---|---|
| `index.html` (root) | Box Scanner page of the Travalate Shipment Manager | Static page (GitHub Pages) |
| `attendance-app/` | Employee Attendance & Salary. **Runs on Cloudflare** since Dec 2026 | `Code.gs` + `Index.html` are still the source; auto-deploy: `.github/workflows/deploy-attendance-cloud.yml` |
| `attendance/` | The page the phones open (GitHub Pages) | After changing `attendance-app/Index.html`: `cd cloud && npm run build:attendance && cp apps/attendance/public/index.html ../attendance/index.html` |
| `production-app/` | Machine Production App (Karigar Production) | `Code.gs` + `Index.html` (+ `inventory-app-addon.gs`); auto-deploy: `.github/workflows/deploy-production-apps-script.yml` |
| `production/` | Shrunk copy of `production-app/Index.html` (GitHub Pages; computers, iPhones and the Android app open it) | Never edit: run `node production-app/build-page.mjs` after every page change and commit it |
| `android/` | Android wrapper app (APK built by `.github/workflows/android-apk.yml`) | |
| `walkie-worker/` | Walkie-talkie relay for the Attendance app (Cloudflare Worker, not Apps Script) | Deployed by hand with `npx wrangler deploy`; see its `README.md` |
| `cloud/` | Apps on Cloudflare (Workers + D1 + R2). **TravalBook runs here** since 24 Dec 2026: server in `cloud/apps/travalbook/src/` | Auto-deploy: `.github/workflows/deploy-travalbook-cloud.yml`; Google helper: `set-up-travalbook-helper.yml`. Cash Book: `cloud/apps/cashbook`, installed by `deploy-cashbook-cloud.yml`; `move-app.yml` moves an app's data. Attendance: `cloud/apps/attendance` runs `attendance-app/Code.gs` unchanged, installed by `deploy-attendance-cloud.yml` |
| `cloud/apps/portals/` | Portals: one sign-in for all apps, which open as tabs inside it, already signed in | Auto-deploy: `deploy-portals-cloud.yml`; see its `README.md`. The part inside the apps: `cloud/shared/portal.js`, `cloud/shared/gas/portal.js` |
| `cloud/shared/rights/` | Who may see and do what, for all apps: set in Portals (People → Permissions), checked by every app's server | **A new server function or tab in any app needs a line in `<app>.js` there** (`npm run test:portals` says so). After changing `block.html`: `node cloud/shared/rights/put.mjs`, then make the hosted copies again. See the Portals `README.md` |
| `cloud/apps/control/` | Control Room, for Pramil and the people he gives it to in Portals: morning list, profit per SKU, ad suggestions from uploaded reports, daily reading of the portals | Auto-deploy: `deploy-control-cloud.yml`; see its `README.md`. Gets its figures from Production (`controlData_`) |
| `inventory-app/` | Travalate Inventory App. **Runs on Cloudflare** (`cloud/apps/inventory`) | `Code.gs`, `StockSnapshot.gs`, `InventoryForm.html` + `new/New.js` + `new/New.css` (the screens since 30 Dec 2026; see `new/README.md`); auto-deploy: `.github/workflows/deploy-inventory-cloud.yml` |
| `inventory-android/` | Android app for the Inventory (APK built by `.github/workflows/inventory-apk.yml`, release `inventory-apk`) | Bundles `inventory-app/InventoryForm.html` at build time |
| `shipment-app/` | Travalate Shipment Manager (Apps Script side) | `Code.gs` + `Index.html` + `new/New.js` + `new/New.css` (the screens since 28 Dec 2026; see `new/README.md`) |
| `shipment/` | Shrunk copy of `shipment-app/Index.html` (GitHub Pages; the Android app fetches its screens there) | Never edit: run `node shipment-app/build-page.mjs` after every page change and commit it |
| `portal-extension/` | Chrome extension that reads Blinkit, Zepto and Swiggy for the Shipment Manager's button "Update from portals" and, once a day, for the Control Room | After a change: raise the version, run `portal-extension/pack.sh`, commit the zip; see its `README.md` |
| `shipment-android/` | Android app for the Shipment Manager (APK built by `.github/workflows/shipment-apk.yml`, release `shipment-apk`) | Bundles `shipment/index.html` at build time; the screens then update themselves |
| `daily-task-app/` | TravalBook's page (`Index.html` + `new/New.js` + `new/New.css`, the screens since 28 Dec 2026; see `new/README.md`) and its OLD server (`Code.gs`, closed; kept for going back and for the tests) | The page is turned into the Cloudflare page by `cloud/tools/build-page.mjs`. Do not deploy `Code.gs` |
| `dailytask-android/` | Android app "TravalBook" (APK built by `.github/workflows/dailytask-apk.yml`, release `dailytask-apk`) | Bundles the Cloudflare page, made at build time |
| `dailytask/` | Hosted copy of the Cloudflare page (GitHub Pages) for the iPhone Home Screen app, plus `sw.js`, manifest and icons | After changing the page: `cd cloud && npm run page:travalbook && cp apps/travalbook/public/index.html ../dailytask/index.html` |
| `po-app/` | PO Web App with Vendor Autofill | `Code.gs` + `Index.html` |
| `blinkit-planner-app/` | Blinkit Shipment Planner (lives in the Blinkit sheet's script, next to its inventory updater) | `Planner.gs` + `Index.html`; auto-deploy: `.github/workflows/deploy-blinkit-planner.yml` (replaces only `Planner` and `Index`) |
| `planner/` | Shrunk copy of `blinkit-planner-app/Index.html` + `new/New.css` + `new/New.js` (the screens since 27 Dec 2026) (GitHub Pages); the phones fetch their screens here | Never edit by hand: after every page change run `node blinkit-planner-app/build-page.mjs` (once `npm ci` in `cloud/`) |
| `planner-android/` | Android app for the planner (APK built by `.github/workflows/planner-apk.yml`, release `planner-apk`) | Screens update themselves from `planner/`; a new APK only for changes to the app itself |
| `cashbook-app/` | The Cash Book's page (`Index.html`, still the source) and its OLD server (`Code.gs`, closed; kept for going back and for the tests) | **Runs on Cloudflare** since 24 Dec 2026: `cloud/apps/cashbook/`. Do not deploy `Code.gs` |
| `cashbook-android/` | Android app for the Cash Book (APK built by `.github/workflows/cashbook-apk.yml`, release `cashbook-apk`) | Bundles the Cloudflare page made from `cashbook-app/Index.html`; newer screens come by themselves |
| `dark-mode/` | The dark mode switch, the same block in every page | Change `block.html`, run `node dark-mode/put.mjs`, then make the hosted copies again; see its `README.md` |
| `help/` | The round question mark that shows a help text on a click, the same block in every page | An explanation on a screen goes into `infoQ('…')` (or `class="infq"`; or `class="infh" role="button" tabindex="0"` on the element that holds the text), not in sight; warnings and states stay in sight. Change `block.html`, run `node help/put.mjs`, then make the hosted copies again |
| `_new-app-template/` | How to add another app | |

The full list with links is in `APPS.md`. Keep it up to date when an app is added.

## Self-updating screens (Android)

`android-shared/` is used by the Cash Book and TravalBook apps (the others follow when they move to Cloudflare). The app opens its own copy of
the page and fetches newer screens from `https://<app>.travalate.workers.dev/screens.json`. So a page change needs **no new APK**: merge it, and phones have it
the next time the app is opened. Urgent: run the app's "Deploy … (Cloudflare)" workflow by hand with *urgent*. Only changes in `*-android/` or `android-shared/` make a new APK.
If a page needs a new function of the phone part, put the APK's version code in `cloud/apps/<app>/needs-app`; older apps then keep their screens.
`test-self-updating-screens.yml` tries it on virtual phones.

## Conventions

- One folder per app, named `<name>-app/`, containing the Apps Script files exactly as they are in the Apps Script
  editor: `Code.gs` (and any other `.gs` files) and the `.html` files, with the same file names.
- Each app folder has a `README.md`: what the app does, the Google Sheet it uses, the web-app link, and how it is
  deployed.
- When changing an app, edit only that app's folder (and its hosted copy, if it has one).
- Never commit passwords, API keys or `.clasprc.json`; deploy sign-ins live in GitHub repository secrets.
- Secrets are written as `XXXX` in the repo (e.g. the Inventory/Shipment `SHARED_SECRET`); the real values live
  only in Apps Script (or Script Properties). Never put a real value back into a file here.
