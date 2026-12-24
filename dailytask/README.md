# TravalBook — iPhone Home Screen app

GitHub Pages copy of TravalBook, so iPhones can add it to the Home Screen and get push notifications.

- `index.html` — the Cloudflare page, made from `daily-task-app/Index.html`: `cd cloud && npm run page:travalbook`, then copy
  `cloud/apps/travalbook/public/index.html` here.
- `sw.js` — service worker: shows each push as a notification and opens the task when it is tapped.
- `manifest.webmanifest`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` — Home Screen name and icons.

Open it as `https://travalateapp.github.io/shipment-scanner/dailytask/` (Admin → Push
notifications shows the full link). Setup steps are in `daily-task-app/README.md` under "iPhone app".
No secrets are stored here: the Firebase web settings come from the sheet after login.
