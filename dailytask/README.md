# Daily Task Sheet — iPhone Home Screen app

GitHub Pages copy of the Daily Task Sheet, so iPhones can add it to the Home Screen and get push notifications.

- `index.html` — identical copy of `daily-task-app/Index.html`. Copy it again whenever that file changes.
- `sw.js` — service worker: shows each push as a notification and opens the task when it is tapped.
- `manifest.webmanifest`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` — Home Screen name and icons.

Open it as `https://travalateapp.github.io/shipment-scanner/dailytask/?id=<deployment id>` (Admin → Push
notifications shows the full link). Setup steps are in `daily-task-app/README.md` under "iPhone app".
No secrets are stored here: the Firebase web settings come from the sheet after login.
