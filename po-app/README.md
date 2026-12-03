# PO Web App with Vendor Autofill (Google Apps Script)

Purchase orders as PDFs (Vertex42 layout). The first PO for a vendor saves the vendor and its items and rates; after
that, picking the vendor fills everything in. Screens: New PO, Vendors, History. In History, click a PO to see its items, or press **Edit** to open it on the
New PO screen and save changes (same PO #, new PDF). Optional App PIN (Settings tab).
Setup steps are at the top of `Code.gs`.

| File in Apps Script | File here |
|---|---|
| `Code.gs` | `Code.gs` |
| HTML file `Index` | `Index.html` |

## Production App (POs made from its Material Room)

The Production App can create POs here, with this app's next PO #, PDF layout and vendor list, download their PDFs, and
read them back. A PO edited here (quantity, rate) changes its orders there too, read again at most every 10 minutes.

- It talks to `doPost` (the same web-app link) with a shared secret: Settings tab → **API Secret** (add the row if it is
  not there; any long password). Put the same value in the Production App (Stock & bills → Orders → connect). Empty =
  no other app can use it. Never put the value in GitHub.
- Actions: `vendorInfo` (a vendor's products: Item # = HSN, and rate), `createPO` (next PO #; a new vendor is added by
  name, fill in its details on the Vendors screen), `getPdf`, `poStatus`.
- The HSN goes in **Item #** and the material's name in **Description**, so the vendor's product list remembers both:
  the Production App does not ask for them again.
