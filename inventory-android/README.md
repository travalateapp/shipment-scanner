# Inventory — Android app

A full-screen Android app for the [Travalate Inventory App](../inventory-app/README.md): its own icon (Travalate logo
on light mint), no browser bar, no Google "created by an Apps Script user" bar. Same screens as the web app:
Dashboard, Inventory Snapshot, New Entry, Add New SKU, Reports, My Entries, Edit Any Entry, Admin Panel.

## Install (each phone, once)

1. On the phone, open **https://github.com/travalateapp/shipment-scanner/releases/download/inventory-apk/Inventory.apk**
2. Open the downloaded file and tap **Install**. If Android asks, allow **Install unknown apps** for the browser.
3. Open **Inventory**, pick your name and enter your PIN.
   If the app asks for the **Inventory web-app link**, paste it once (Apps Script → Deploy → Manage deployments →
   Web app URL, ending in `/exec`).

Report Excel / PDF files are saved to **Downloads**. Back closes a pop-up or the menu, then goes to the Dashboard;
press Back twice there to leave.

## Updates

The app carries the Inventory page inside it, so it opens instantly; only the data comes from Apps Script. Whenever
`inventory-app/InventoryForm.html` (or this app) changes on `main`, the **Build Inventory APK** workflow builds a new
APK and puts it on the `inventory-apk` release (about a minute after the merge). Installed apps check when they are
opened or come back to the screen (at most once per 3 minutes) and every 10 minutes while open, then offer
**Update**. Server changes (`Code.gs`) need no new APK — they go live through the auto-deploy.

## How it's built

- `app/` — a WebView that serves the bundled page from `https://appassets.androidplatform.net/`. The page has no
  `google.script.run` there, so a small stand-in at the top of `InventoryForm.html` sends the same calls as
  `fetch` POSTs `{fn, args, rid}` to the web app's `/exec` link; `doPost` → `pageApiCall_` in `Code.gs` runs them.
  Only the functions the page already calls are allowed (`PAGE_API_`), and they check PINs as before. `MainActivity`
  adds saving downloads (`window.InventoryApp.saveFile`) and Back (`appBack()` in the page). `Updater` reads only the
  `inventory-apk` release, never the repository's "latest" release (that one is the Attendance app's).
- `.github/workflows/inventory-apk.yml` — copies `inventory-app/InventoryForm.html` into
  `app/src/main/assets/index.html`, builds, signs with the same private key as the other apps (repository secrets
  `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`) and publishes. Pushes to other branches make a test APK only
  (Actions → the run → Artifacts), signed with a throwaway key.
- Repository secret `INVENTORY_DEPLOYMENT_ID` (the same one the auto-deploy uses): built into the app so nobody has
  to paste the link. Without it, the app asks once.
- The web app must be deployed with **Who has access: Anyone** so the app can reach it (it already is: the Shipment
  Manager and Production apps call the same `doPost`).
