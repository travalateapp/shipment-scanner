# Travalate Inventory App (Google Apps Script)

Stock register per month (Inward / Outward per SKU per day), combos, low-stock alerts and a weekly email report.
Other apps send stock to it through its `doPost`: the Shipment Manager (shipments out) and the Machine Production
App (`productionIn`, `setInProduction`, see `production-app/inventory-app-addon.gs`; `addSku` adds a SKU typed in
the Production App as a new single SKU with 0 stock, as the New SKU screen does).

| File in Apps Script | File here |
|---|---|
| `Code.gs` | `Code.gs` |
| `StockSnapshot.gs` | `StockSnapshot.gs` (daily Stock_Snapshot_Log for Looker Studio; run by a daily trigger on `dailyStockSnapshot`) |
| HTML file `InventoryForm` | `InventoryForm.html`, with the screens in [`new/`](new/README.md) put on top when the Cloudflare page is built |

Deployed automatically on every merge to `main` that changes this folder (`.github/workflows/deploy-inventory.yml`,
same `/exec` link). Phones: the Android app in [`inventory-android/`](../inventory-android/README.md) carries this same
page and calls the same functions through `doPost` (`pageApiCall_` in `Code.gs`, `{fn, args}` requests).

## Secrets kept out of GitHub
The shared secret between the Inventory App and the Shipment Manager (`SHARED_SECRET` / `INVENTORY_SHARED_SECRET`)
is written as `XXXX` here. The real value stays only in the Apps Script editor. When copying a file from here into
Apps Script, keep the real value that is already there. The automatic deploy fills it in from the GitHub secret
`TRAVALATE_SHARED_SECRET` (see `_new-app-template/AUTO-DEPLOY.md`).

## Enabling / disabling employees
Admin Panel → Current Employees has an **Enable / Disable** button for each employee. The status is kept in
column D (`Status`: `Active` / `Disabled`) of the hidden `Employees` sheet. A disabled employee cannot log in
(their PIN is refused), cannot save new entries, and does not appear in the login or My Entries dropdowns.
Their past entries are not touched. Admins cannot be disabled.

## Packaging (boxes / potlis)
Boxes and potlis are normal SKUs: add them in **Add New SKU** (opening stock) and record a normal **Inward** entry
when a lot is received. They are linked to products in the `Packaging` sheet (Product SKU, then up to 4 packaging
cells, each `SKU` or `SKU x2`), managed from Admin Panel → Packaging. Whenever a linked product goes **Out**, its
packaging goes out with it as extra lines in the same entry (comment ends in `(Packaging)`):
- manual Outward entries;
- Shipment Manager shipments (kept in the shipment's ledger, so an edit or delete gives the boxes back) and their
  Adjustments. Only shipments first synced after this feature are counted (`Packaging_Shipments`, hidden).

A Combo uses only its own packaging (e.g. `TR-Belt-Wallet-Combo` → `Boxes (Combo) (Black)-1`), not its components'.
Inward entries and Production App moves never touch packaging. Editing an old manual entry does not recalculate its
packaging lines; change the box line in the same edit if needed.
