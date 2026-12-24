# Blinkit Planner on Cloudflare (test copy)

https://planner.travalate.workers.dev . The team uses the Planner on Google; this copy never writes to the Blinkit Sheet or the Shipment Manager's Sheet.

- **Rules**: `blinkit-planner-app/Planner.gs` itself on the stand-in for Google (`cloud/shared/gas/`). Formulas of the month tabs are kept and moved along, not worked out.
- **Copy**: Actions → "Move an app" → planner / test. Copies the Planner's tabs, four tabs of the Shipment Manager's Sheet (`SM/…`) and the settings
  (`moveSettings` in Planner.gs: no logins, keys or links), then asks both servers the same questions. Everything typed into the test copy is replaced.
- **Login**: the Planner's own; easy PINs (1234 …) are refused here and wrong PINs are counted per internet connection.
- **Tests**: `npm run build:planner && npm run test:planner`.

Stage 1 (still to do before the switch): the month tab in the Sheet follows every RO (each saved action is done again there by the old code, same time and ids),
the daily upload and the shipments come over by themselves, daily comparison, the Production App's calls, timers. Stage 2: Month screen and upload in the app.
