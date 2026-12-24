# Blinkit Planner — Android app

A full-screen Android app for the [Blinkit Shipment Planner](../blinkit-planner-app/README.md): its own icon (Travalate
logo on yellow), no browser bar, no Google "created by an Apps Script user" bar. It is the same planner page as on the
computer, so everything works the same: Dashboard, New Plan, RO Log, RO PDF, Settings.

## Install (each phone, once)

1. On the phone, open **https://github.com/travalateapp/shipment-scanner/releases/download/planner-apk/BlinkitPlanner.apk**
2. Open the downloaded file and tap **Install**. If Android asks, allow **Install unknown apps** for the browser.
3. Open **Blinkit Planner** and log in with your planner User ID and PIN.
   If the app asks to **Connect the planner**, paste the planner's web-app link (Apps Script → Deploy → Manage
   deployments → Web app URL, ending in `/exec`) once.

Files: choosing the Inventory / Bulk RO / R.O. PDF files opens the phone's file picker; the Blinkit Bulk RO files and
the plan Excel are saved to **Downloads**. Back closes a pop-up, then goes to the Dashboard; press Back twice there to leave.

## Updates

The screens update themselves: the app opens its own copy at once, looks for newer screens on GitHub Pages (`planner/screens.json`)
in the background and uses them the next time it is opened, never while something is being typed. Screens that do not open
properly are thrown away and the ones before come back. No new APK and no install screen for a page change.
Only a change to the app itself needs a new APK (**Build Planner APK**, release `planner-apk`): installed apps then offer **Update**.
Server changes (`Planner.gs`) need nothing.

## How it's built

- `app/` — a WebView that serves the bundled page from `https://appassets.androidplatform.net/` and talks to the
  Apps Script web app with `fetch` (like the GitHub Pages copy). `MainActivity` adds file picking, saving downloads
  (`window.PlannerApp.saveFile`) and Back (`appBack()` in the page). `Updater` reads only the `planner-apk` release,
  never the repository's "latest" release (that one is the Attendance app's).
- `.github/workflows/planner-apk.yml` — copies `planner/index.html` and `planner/screens.json` into `app/src/main/assets/`,
  builds, signs with the same private key as the Attendance app (repository secrets `ANDROID_KEYSTORE_BASE64`,
  `ANDROID_KEYSTORE_PASSWORD`) and publishes. Pushes to other branches make a test APK only (Actions → the run →
  Artifacts), signed with a throwaway key.
- Repository secret `PLANNER_DEPLOYMENT_ID` (set 21 Nov 2026) (the planner's `AKfycb…` Deployment ID): built into the app so
  nobody has to paste the link. Without it, the app asks once.
