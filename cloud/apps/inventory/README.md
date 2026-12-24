# Inventory on Cloudflare (test copy)

https://inventory.travalate.workers.dev . The team still works in the Inventory on Google; nothing sends data here yet.

- **Rules**: `inventory-app/Code.gs` and `StockSnapshot.gs` themselves, unchanged, on the stand-in for Google (`cloud/shared/gas/`). `Date` works in India time (`ist-date.js`).
- **Night jobs** (only when live): 1st of the month 00:01 new month, 00:02 daily carry-forward, 23:45 stock snapshot, Saturday 07:00 report.
- **Lock** (`shared/gas/gate.js`): the address can be guessed, so nothing but the names on the login screen and the SKU names is answered before a PIN was
  entered once on that phone or computer (pass: 90 days, renewed by use; gone when the employee is disabled or removed). 10 wrong PINs: 15 minutes wait.
- **Other apps** use `SHARED_SECRET` (GitHub secret `TRAVALATE_SHARED_SECRET`). Not set = nobody gets in.
- **Test copy**: Actions → "Move an app" → inventory / test. The Sheet ID is looked up while running and must never be written into this repository.
- **Tests**: `npm run build:inventory && npm run test:inventory`.

Still to do before the switch: `move.mjs live` for this app (with the new address in the Shipment Manager, Karigar and Planner), `report` emails in
`google/Bridge.gs` (`{ do: 'report', to, subject, html }`), the nightly copy (`tools/google-helper.mjs`), the last Android app, not before 2 January 2027.
