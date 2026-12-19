# TravalBook — Android app for the Daily Task Sheet

A full-screen Android app for the [Travalate Daily Task Sheet](../daily-task-app/README.md): its own icon (Travalate
logo on light navy), no browser bar, no Google "created by an Apps Script user" bar. Same screens as the web app.

## Install (each phone, once)

1. On the phone, open **https://github.com/travalateapp/shipment-scanner/releases/download/dailytask-apk/TravalBook.apk**
2. Open the downloaded file and tap **Install**. If Android asks, allow **Install unknown apps** for the browser.
3. Open **TravalBook** and log in with your email and password.
   If the app asks for the web-app link, paste the Daily Task Sheet link (Apps Script → Deploy → Manage
   deployments → Web app URL, ending in `/exec`) once.

Employees marked **Desktop only** in Admin settings cannot use the app (it counts as a phone). Back closes a pop-up;
press Back twice to leave.

## Whiteboard and Chats on the phone

- 📎 opens the phone's picker with **Take photo** (photos go to Pictures/Daily Tasks); photos are shrunk before sending.
- 🎤 voice notes ask for the microphone once.
- New chat messages, announcements and posts that tag you show as notifications while the app is open or was
  used recently (Android 13+ asks once). Tapping one opens that chat. The app has no push server, so a phone
  that has had the app closed for a long time sees new messages only when it is opened again.
- Photos and files open in the phone's own viewer.

## Updates

The app carries the Daily Task Sheet page inside it. Whenever `daily-task-app/Index.html` (or this app) changes on
`main`, the **Build Daily Task APK** workflow builds a new APK and puts it on the `dailytask-apk` release. Installed
apps check every time they are opened (at most once per 3 minutes) and every 10 minutes while open, then offer
**Update** (you stay logged in). Server changes (`Code.gs`) need no new APK.

## How it's built

- `app/` — a WebView that serves the bundled page from `https://appassets.androidplatform.net/`. The page has no
  `google.script.run` there, so a small stand-in at the top of `Index.html` sends the same calls with `fetch` to the
  Apps Script web app (`doPost` in `Code.gs`, which only allows the functions in `API_FUNCTIONS`). `Updater` reads
  only the `dailytask-apk` release, never the repository's "latest" release (that one is the Attendance app's).
- `.github/workflows/dailytask-apk.yml` — copies `daily-task-app/Index.html` into `app/src/main/assets/index.html`,
  builds, signs with the same private key as the Attendance app (repository secrets `ANDROID_KEYSTORE_BASE64`,
  `ANDROID_KEYSTORE_PASSWORD`) and publishes. Pushes to other branches make a test APK only (Actions → the run →
  Artifacts), signed with a throwaway key.
- Repository secret `DAILY_TASK_DEPLOYMENT_ID` (the same secret the auto-deploy uses): built into the app so nobody
  has to paste the link. Without it, the app asks once.
- The web app must be deployed with **Who has access: Anyone** so the app can reach it.

## Push notifications

Firebase Cloud Messaging (`PushService`, `Push`, `App`). Firebase is started at run time with the settings the
Daily Task Sheet hands out after login (Admin → Push notifications), so the build has no `google-services.json`
and no Google Services plugin. The phone's push ID is sent to the sheet (`registerDevice`) and removed on logout.
Notifications use the "Tasks" channel and show on the lock screen.
