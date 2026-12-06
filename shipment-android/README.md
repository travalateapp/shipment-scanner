# Shipment Manager — Android app

A full-screen Android app for the [Travalate Shipment Manager](../shipment-app/README.md) in the **teal** style: its own
icon (Travalate logo on teal), a teal app bar, a bottom bar (**Home · New · Shipments · Stock · More**) and no browser
bar or Google "created by an Apps Script user" bar. **More** holds Warehouses, SKU Master, SKU Labels, Admin, Settings,
Check for update and Logout. Each login only sees the tabs it is allowed (same as the web app).

## Install (each phone, once)

1. On the phone, open **https://github.com/travalateapp/shipment-scanner/releases/download/shipment-apk/ShipmentManager.apk**
2. Open the downloaded file and tap **Install**. If Android asks, allow **Install unknown apps** for the browser.
3. Open **Shipment Manager**, pick your name and enter your PIN.
   If the app asks for the **Shipment Manager web-app link**, paste it once (Apps Script → Deploy → Manage
   deployments → Web app URL, ending in `/exec`).

- **Upload POD** offers the camera (Android 10+; photos are kept in Pictures/Shipment Manager) and the gallery;
  **PO PDF** opens the file picker.
- Box Details JPG, Box Labels PDF and Tally Excel are saved to **Downloads**. **Print** opens Android's print screen
  (a printer, or Save as PDF).
- Back closes the More menu or a pop-up, then goes to Home; press Back twice there to leave.
- Pull down at the top of a tab to refresh its data.
- Not in the app: QZ Tray label printing (it needs QZ Tray on a PC). Print SKU labels from the computer.

## Updates

The app carries the Shipment Manager page inside it, so it opens instantly; only the data comes from Apps Script.
Whenever `shipment-app/Index.html` (or this app) changes on `main`, the **Build Shipment Manager APK** workflow builds a
new APK and puts it on the `shipment-apk` release (about a minute after the merge). Installed apps check when they are
opened or come back to the screen (at most once per 3 minutes) and every 10 minutes while open, then offer
**Update**; More → **Check for update** looks right away. Server changes (`Code.gs`) need no new APK — they go live
through the auto-deploy.

## How it's built

- `app/` — a WebView that serves the bundled page from `https://appassets.androidplatform.net/`. Only there, the
  "ANDROID APP" script at the top of `shipment-app/Index.html` stands in for `google.script.run` (the same calls go as
  `fetch` POSTs `{fn, args, rid}` to the web app's `/exec` link; `doPost` → `pageApiCall_` in `Code.gs` runs them,
  allowing only the functions the page already calls, `PAGE_API_`), hands downloads to the app
  (`window.ShipmentApp.saveFile`) and sends the print window to Android's print screen (`ShipmentApp.printHtml`). The
  app bar, bottom bar, More menu, Back (`appBack()`) and pull to refresh are at the end of `Index.html`. In the web
  app none of this runs.
- `MainActivity` adds the file / photo picker, saving to Downloads, printing and Back. `Updater` reads only the
  `shipment-apk` release, never the repository's "latest" release (that one is the Attendance app's).
- `.github/workflows/shipment-apk.yml` — copies `shipment-app/Index.html` into `app/src/main/assets/index.html`,
  builds, signs with the same private key as the other apps (repository secrets `ANDROID_KEYSTORE_BASE64`,
  `ANDROID_KEYSTORE_PASSWORD`) and publishes. Pushes to other branches make a test APK only (Actions → the run →
  Artifacts), signed with a throwaway key.
- Repository secret `SHIPMENT_DEPLOYMENT_ID` (the same one the auto-deploy uses): built into the app so nobody has
  to paste the link. Without it, the app asks once.
- The web app must be deployed with **Who has access: Anyone** so the app can reach it (the Box Scanner page and the
  Blinkit Planner already call it that way).
