# Attendance app – hosted page

This folder is published by GitHub Pages. It is the Cloudflare page made from `attendance-app/Index.html`:

    cd cloud && npm run build:attendance && cp apps/attendance/public/index.html ../attendance/index.html

Open it as:

    https://travalateapp.github.io/shipment-scanner/attendance/?id=<Apps Script deployment ID>

Since Dec 2026 the page sends every action to https://attendance.travalate.workers.dev, whatever `?id=` says (the old links and icons keep working). On a computer the page goes on to that address by itself (since 28 Dec 2026, see `cloud/apps/attendance/build-page.mjs`); phones, tablets and the Android app stay here. It does this without any Google login, so it works in browsers that are signed into several Google accounts.
See `attendance-app/README.md` for setup.
