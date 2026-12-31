# Travalate Apps Script web apps

| # | App | Folder | Auto-deploy |
|---|---|---|---|
| 1 | Travalate Inventory App, on Cloudflare: https://inventory.travalate.workers.dev (`cloud/apps/inventory/`) | `inventory-app/` (+ Android app `inventory-android/`) | Yes, once set up (`deploy-inventory.yml`); Android APK: `inventory-apk.yml` |
| 2 | Travalate Shipment Manager App (live on Cloudflare since 27 Dec 2026: `cloud/apps/shipment/`) | `shipment-app/` (+ hosted copy `shipment/`, Box Scanner page `index.html` at the top, + Android app `shipment-android/`) | Yes, once set up (`deploy-shipment.yml`); Box Scanner: GitHub Pages; Android APK: `shipment-apk.yml` |
| 3 | Travalate Attendance App, on Cloudflare: https://attendance.travalate.workers.dev | `attendance-app/` (+ hosted page `attendance/`), `cloud/apps/attendance/` | Yes (`deploy-attendance-cloud.yml`) |
| 4 | TravalBook (on Cloudflare: https://travalbook.travalate.workers.dev) | `cloud/apps/travalbook/`, page in `daily-task-app/Index.html` (+ Android app `dailytask-android/`, iPhone Home Screen copy `dailytask/`) | Yes (`deploy-travalbook-cloud.yml`); Android APK: `dailytask-apk.yml` |
| 5 | PO Web App with Vendor Autofill | `po-app/` | Yes, once set up (`deploy-po.yml`) |
| 6 | Machine Production App (Karigar Production) (on Google; test copy on Cloudflare: `cloud/apps/production/`) | `production-app/` (+ hosted copy `production/`) | Yes (`deploy-production-apps-script.yml`) |
| 7 | Blinkit Shipment Planner (live on Cloudflare since 26 Dec 2026: `cloud/apps/planner/`) | `blinkit-planner-app/` (+ hosted copy `planner/`, Android app `planner-android/`) | Yes, once set up (`deploy-blinkit-planner.yml`); Android APK: `planner-apk.yml` |
| 8 | Travalate Cash Book, on Cloudflare: https://cashbook.travalate.workers.dev | `cloud/apps/cashbook/`, page `cashbook-app/Index.html` (+ Android app `cashbook-android/`) | Yes (`deploy-cashbook-cloud.yml`); Android APK: `cashbook-apk.yml` |
| 9 | Portals: one sign-in for all apps, on Cloudflare: https://portals.travalate.workers.dev | `cloud/apps/portals/` | Yes (`deploy-portals-cloud.yml`) |
| 10 | Control Room, for Pramil and the people he gives it to (opened from Portals): https://control.travalate.workers.dev | `cloud/apps/control/` | Yes (`deploy-control-cloud.yml`) |

How the apps talk to each other: Portals → every app (opens it signed in, `cloud/shared/portal.js`), Shipment Manager → Inventory (shipped stock), Production → Inventory
(`productionIn`, `setInProduction`); both use the same shared secret (kept only in Apps Script, `XXXX` here).
Box Scanner page → Shipment Manager web app.
Chrome extension `portal-extension/` (Blinkit, Zepto, Swiggy) → Shipment Manager page → QC Issues Tracker; and, once a day, → Control Room.
Control Room → Production (what to make and order; approved Jaipur plans), inside Cloudflare.

Setup for the four new apps: `_new-app-template/AUTO-DEPLOY.md`. Until it is set up: after a change is merged, copy the changed file into the Apps Script editor and use
Deploy → Manage deployments → Edit → New version (same link).

To add another app, see `_new-app-template/README.md`.

Not an Apps Script app: `walkie-worker/` is the free Cloudflare Worker that carries the Attendance app's **Walkie** tab
(push-to-talk). Setup: `walkie-worker/README.md`.

`cloud/` holds the apps on Cloudflare. TravalBook moved there on 24 Dec 2026; the others follow.
Installed by `deploy-travalbook-cloud.yml`; its Google side (one extra Apps Script, "TravalBook helper") by
`set-up-travalbook-helper.yml`; details in `cloud/README.md`.

## Maintenance Mode

One switch closes all 8 apps for everyone except Pramil: **TravalBook → Admin → Maintenance** (only he sees that tab), or
ON / OFF in cell B1 of his private Google Sheet "Travalate Maintenance". Others see "Maintenance Mode On – Mark 8 in
Production" and the servers refuse their requests. His own picture for that screen is uploaded in the same place.

- The same block is at the end of every app's `Code.gs` / `Planner.gs` and of every page. Change it in all of them together.
- Every function a page can call must be covered: apps with a login check it in `auth_` / `requireSession_`; Shipment,
  Inventory and PO need `maint_();` as the first line of each new function in `PAGE_API_` / `MAINT_FNS_`.
- The PO app asks for the "Maintenance PIN" row of its Settings tab; Shipment and Inventory ask for Pramil's own PIN.
- Automatic jobs and calls between the apps go on. Attendance check-in is closed too: use it outside shift hours.
