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
- Portals (`cloud/apps/portals`) opens this app without the PIN: action `portalPass` gives a pass for the link
  (`?portal=…`), good for 6 hours after its last use. No new setting: it goes through the Production App.
- Actions: `vendorInfo` (a vendor's products: Item # = HSN, and rate), `createPO` (next PO #; a new vendor is added by
  name, fill in its details on the Vendors screen), `getPdf`, `poStatus`, `poReceipt` (the Production App sends each
  PO's status: Open, Part received, Received, Closed).
- Production App **PO form** (Projections → Plan, Dec 2026): `poForm` (vendors with details and products, next PO #,
  default tax and comments, contacts, ship-to, company), `previewPO` (the PO's HTML, and its PDF when asked, made from
  the form: **nothing is saved**, no PO # used, the vendor not added), `createPO` with `form` (vendor details, PO #,
  date, contact, requisitioner, ship via, F.O.B., terms, tax, shipping, other, comments: the vendor is added or updated
  like on the New PO screen), `vendorPOs` (a vendor's last 40 POs with items) and `addToPO` (an order onto a PO already
  here: a line of the same description without a Ref is linked to it, unless `newLine`; else the line is added; the PO
  gets a new PDF, same PO #; refused for Closed / Received POs; a Ref already on the PO is skipped, so a retry is safe).
- POs can carry raw material and finished goods. `createPO` takes a `ref` (the Production order ids, sheet POs column
  **Source Ref**): a retry with the same ref gets the PO already made, never a second one. Each line keeps its order id
  (sheet PO Items column **Ref**), so edits here match the right order there.
- **Status** (History) is written by the Production App from its purchase bills (sheet POs columns **Status**,
  **Status Note**). New columns are added by themselves the first time the app runs (Schema 2).
- Vendors have a **WhatsApp number** (sheet Vendors column **WhatsApp**): the Production App's **💬 Send** opens a chat
  with it and the PO text; when it is empty, WhatsApp's share opens and staff pick the contact.
- The HSN goes in **Item #** and the material's name in **Description**, so the vendor's product list remembers both:
  the Production App does not ask for them again.
