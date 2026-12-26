# Shipment Manager on Cloudflare (test copy)

https://shipment.travalate.workers.dev . Google stays the live app. Here nothing is real: the red strip says so, and no stock is changed.

- **Rules**: `shipment-app/Code.gs` itself, unchanged, on the stand-in for Google (`cloud/shared/gas/`).
- **Saving and asking the Inventory** (`replay`): Code.gs saves a shipment and then asks the Inventory. Here a request that has to wait is undone completely
  and starts again with the same clock and numbers, and is saved once at the end. Everything that saves is done one after the other; reading goes on meanwhile.
- **Lock** (`shared/gas/gate.js`): without a PIN only the names on the login screen are answered. PINs are shown to a signed-in admin only (the old
  server gave them to the login screen). Easy PINs (1234, 0000, 1111) are refused; 10 wrong PINs: 15 minutes wait.
- **Test copy changes no stock** (`testCopy` in `src/index.js`): questions to the Inventory are real, changes are answered here.
- **Not in the test copy**: the keys (AI, label signing, the Planner's key) come over at the switch. Labels print unsigned, AI suggestions say that there is no key.
- **Second Sheet**: the portal tabs of the QC Issues Tracker (`QC/…`) are copied along.
- **Tests**: `npm run build:shipment && npm run test:shipment` (from `cloud/`).
- **Copying**: Actions → "Move an app" → shipment / test. Everything typed into the test copy is replaced.

Still to build before the switch: the Sheet that follows the app (the Planner reads SHIPMENTS and the PO tabs there), the rehearsal, the switch and the
way back, the hand-over of the keys, and the daily portal scrape's link (`?archiveDnPdfs=1`), which must reach the new server.
