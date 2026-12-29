# Travalate portals (extension for Chrome and Brave)

The part of the Shipment Manager's button **Update from portals** (Debit notes screen) that reads Blinkit, Zepto and Swiggy.
A web page may not look into other websites; this extension may, on the computer where somebody is signed in to the portals.

- **Who may use it:** admins, and employees ticked for *Update from Portals (together with GRN & DN Check)* in the Shipment Manager. The server checks it at every step.
- **On each computer, once:** the button itself shows the steps (download `Travalate-portals.zip`, unpack, `chrome://extensions` or `brave://extensions`, Developer mode, *Load unpacked*).
- **Brave:** the same files, no separate version. Each browser has its own sign-ins, so the extension and the three portal sign-ins are needed in each browser that is used.
- **What it does:** `background.js` opens `reader.html` in a tab beside the Shipment Manager; `reader.js` opens the portals in background tabs; `capture.js` runs in
  those pages and repeats the page's own list requests (only addresses on its list, only reading). `logic.js` turns the answers into rows; `dnpdf.js` reads
  Blinkit's debit note PDFs with `pdf/` (pdf.js, Apache 2.0). `bridge.js` passes progress and rows to the Shipment Manager's page. Sign-ins stay in the portal's page.
- **Saving** is done by the Shipment Manager: `savePortalData` in `shipment-app/Code.gs` says who may, `portal()` in `cloud/shared/gas/app.js` sends the rows to the
  Sheet's script, and `cloud/google-follow/PortalSave.gs` writes them into the QC Issues Tracker. Rules are at the top of that file.
- **Not covered:** payments, adjusted amounts and balances (`PORTAL_PAYMENTS`, `PORTAL_FLAGS`).

After a change here: raise `version` in `manifest.json`, put the same number in `PT_VERSION` in `shipment-app/new/New.js` if computers must get the new one,
run `portal-extension/pack.sh`, and commit the zip.
