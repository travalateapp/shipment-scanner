# Travalate portals (extension for Chrome and Brave)

The part of the Shipment Manager's button **Update from portals** (Debit notes screen) that reads Blinkit, Zepto and Swiggy.
A web page may not look into other websites; this extension may, on the computer where somebody is signed in to the portals.

- **Who may use it:** admins, and employees ticked for *Update from Portals (together with GRN & DN Check)* in the Shipment Manager. The server checks it at every step.
- **On each computer, once:** the button itself shows the steps (download `Travalate-portals.zip`, unpack, `chrome://extensions` or `brave://extensions`, Developer mode, *Load unpacked*).
- **Brave:** the same files, no separate version. Each browser has its own sign-ins, so the extension and the three portal sign-ins are needed in each browser that is used.
- **What it does:** `background.js` opens `reader.html` in a tab beside the Shipment Manager; `reader.js` opens the portals in background tabs; `capture.js` runs in
  those pages and repeats the page's own list requests (only addresses on its list, only reading). `logic.js` turns the answers into rows; `dnpdf.js` reads
  Blinkit's debit note PDFs with `pdf/` (pdf.js, Apache 2.0). `bridge.js` passes progress and rows to the Shipment Manager's page. Sign-ins stay in the portal's page.
- **The daily reading** for the Control Room (`cloud/apps/control`): `background.js` asks it every 15 minutes whether it is time; then `daily.html` / `daily.js` reads the POs of Blinkit and Swiggy
  in background tabs and sends them with this browser's own key (`home.js`). `daily-bridge.js` takes that key from the Control Room's page. `link.js` is the way into a portal, for both readers. Off until Pramil switches it on there.
- **Ads** (`ads.js`): campaigns and keywords of all three portals for the daily reading; see `cloud/apps/control/README.md`. On Swiggy it presses two things in the page: the date filter and "next page" of the campaign list. Nothing else is ever pressed.
- **Saving** is done by the Shipment Manager: `savePortalData` in `shipment-app/Code.gs` says who may, `portal()` in `cloud/shared/gas/app.js` sends the rows to the
  Sheet's script, and `cloud/google-follow/PortalSave.gs` writes them into the QC Issues Tracker. Rules are at the top of that file.
- **Not covered:** payments, adjusted amounts and balances (`PORTAL_PAYMENTS`, `PORTAL_FLAGS`).

After a change here: raise `version` in `manifest.json`, put the same number in `PT_VERSION` in `shipment-app/new/New.js` if computers must get the new one,
run `portal-extension/pack.sh`, and commit the zip. Try it: `node apps/control/test/extension.mjs` in `cloud/`.
The Shipment Manager still works with 0.5.2; the daily reading needs 0.6.0, the ads 0.7.3 (0.7.4 reads all Blinkit campaigns: Blinkit allows only about 10 questions in 10 seconds). Sales, stock and Zepto's POs need 0.8.3 (`figures.js`). The items of Swiggy's debit notes are complete from 0.8.4. Blinkit's payouts (for its fees on the Profit page) need 0.8.5, the products of each ad campaign 0.8.6 (Swiggy's 0.8.7).
