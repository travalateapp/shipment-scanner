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
- **Tests**: `npm run build:shipment && npm run test:shipment` (from `cloud/`). `switch.test.mjs` runs the rehearsal, the switch and the way back with stand-ins for Google.
- **Copying**: Actions → "Move an app" → shipment / test. Everything typed into the test copy is replaced.

## The Sheet follows the app

After the switch the "Shipment Manager" Sheet is kept the same as the app: the Planner reads `SHIPMENTS` and the PO tabs there.

- Every change is written down here in the same moment and then made in the Sheet (`cloud/shared/gas/follow.js`, `cloud/google-follow/Follow.gs`),
  usually within seconds. Google away: it waits and goes on by itself. State: https://shipment.travalate.workers.dev/sync .
- `SKU_MASTER` may still be edited in the Sheet by hand; it is fetched every 10 minutes while the app is used. Changes by hand in the other tabs are put
  right at night. The portal tabs of the QC Issues Tracker are fetched the same way, and at once when the daily scrape opens `?archiveDnPdfs=1`.
- The old script project keeps its other files; `Code` becomes the following part (`cloud/tools/shipment-google.mjs`), which also passes on the Planner's
  Dummy RO Invoice and the scrape's link. `deploy-shipment.yml` sees that the app has moved and never opens the old app again.
- The reorder sidebar in the Sheet still calculates, but its "draft POs" button says that the app has moved: upload the POs in the app.

## Rehearsal, switch, way back (Actions → "Move an app" → shipment)

| Mode | What it does |
|---|---|
| `look` | only reads the old project: is `Code` the same as in GitHub? |
| `test` | copies the data again into the test copy |
| `rehearse` | on a COPY of the Sheet: 10 rounds of random work, every cell compared after each. The real Sheet, the old app and the stock stay as they are |
| `live` | test copy → old app closed → last copy → keys → Sheet connected and compared → live. Anything wrong: the old app is opened again |
| `back` | the new server closes, the Sheet gets the last changes and settings, the old code goes back in |
