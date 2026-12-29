# Travalate Shipment Manager (Google Apps Script)

Shipments, box scanning, employees with PINs and an AI assistant (Gemini; key in Script Properties
`GEMINI_API_KEY`, never in the code). Shipped stock is sent to the Inventory App's `doPost`.
The Box Scanner page at the top of this repo (`/index.html`, GitHub Pages) calls this web app.

> Since 28 Dec 2026 the screens come from `new/` (see `new/README.md`). What follows describes the screens and rules underneath.

| File in Apps Script | File here |
|---|---|
| `Code.gs` | `Code.gs` |
| HTML file `Index` | `Index.html` |

## Secrets kept out of GitHub
The shared secret between the Inventory App and the Shipment Manager (`SHARED_SECRET` / `INVENTORY_SHARED_SECRET`)
is written as `XXXX` here. The real value stays only in the Apps Script editor. When copying a file from here into
Apps Script, keep the real value that is already there. The automatic deploy fills it in from the GitHub secret
`TRAVALATE_SHARED_SECRET` (see `_new-app-template/AUTO-DEPLOY.md`).

## Tally Excel: GST ledgers
Tax is chosen by comparing the first 2 digits of the seller's and the warehouse's GSTIN (`roTaxType_`), for both the
RO Invoice and the Tally Excel. The ledger names are the same for every GST rate:
- **Another state:** `OUTPUT IGST`, in GST TYPE / GST AMOUNT.
- **Rajasthan to Rajasthan:** `OUTPUT CGST` in GST TYPE / GST AMOUNT and `OUTPUT SGST` in two extra columns at the end,
  GST TYPE 2 / GST AMOUNT 2. It needs its own mapping template in Tally.

**State** comes from the warehouse's GSTIN (`stateFromGstin_`); the saved State is only used if the GSTIN is not valid.

**Narration** (after item description, first row only) holds the R.O. number and the shipment's total boxes.
GST amounts are worked out item by item from the taxable value, because Tally does its own GST calculation and ignores
the amount sent. Taking price minus taxable value instead can differ by a few paise and leave the voucher off a whole rupee.

**Round off Ledger / Amount / Dr/Cr** (last three columns, first row only) take the total to whole rupees. The amount is
always positive: `Dr` lowers the total, `Cr` raises it. Blank when there is nothing to round.
**Dispatch Doc No.** is the R.O./PO number and **Destination** is `City, State` (first row only).
**Godown** is always `Main Location`. Tracking No. and Order No. are left out so Tally keeps them as Not Applicable.

## Dummy RO Invoice for the Blinkit Planner
The Blinkit Planner's **RO PDF → 🧾 Dummy RO Invoice** button calls this web app. `plannerDummyRoInvoice_` in
`Code.gs` uploads the R.O. PDF as a dummy PO (unless that PO is already here), applies the suggested boxes, creates the
RO Invoice with the next number `SI/2026-27/D001`, `D002`, … and then cancels the dummy PO. No shipment is saved.
- **doPost:** in `Code.gs` (the project had none before). Its first line hands the Planner's request to
  `plannerDummyRoFromPost_`; anything else gets `Unknown request`. The deploy (`post_hook` in `deploy-shipment.yml`)
  checks that line is there and warns if a second `doPost` ever appears in a file that is only in Apps Script.
- **Key:** Script Property `PLANNER_API_SECRET`. It must match the key saved in the planner's Settings. The real value
  stays only in Script Properties.
- **Counter:** Script Property `DUMMY_RO_INVOICE_SEQ` (the last D number used). Change it there to restart or skip numbers.

## Shipped short → why? (Blinkit, Zepto, Swiggy)
When a Blinkit shipment sent less than the PO quantity on some lines, **Box Details** and **📥 JPG** (Shipments tab)
open only once every such line has a reason. A popup lists those SKUs: the PO quantity, what was sent and how many
less, with a reason beside each. The reason is one of:
- **Not Enough Quantity**
- **Management Decided**
- **Other**, which needs the reason typed in.

**Save & continue** saves the reasons and opens the file. If the shortfalls are not loaded yet, the popup first shows
*Checking…*.
- **Where it is kept:** `BLINKIT_PO`, on the PO line.
  - Column P `SHORT_REASON` holds the reason.
  - Column Q `SHORT_REASON_QTY` holds how many were short when the reason was given.
  - Both columns are added the first time a reason is saved.
- **Asked again after an edit:** if the shipment is edited and a line's shortfall changes, or another line becomes
  short, the popup asks again. It shows the earlier reason, which can be picked again.
- **Shipped in full:** if an edit ships a line in full, its reason is cleared.
- **Planner:** its Shipment Manager sync copies the reason into the RO Log's *Short Note* and into the note of the red
  cell in its month tab. Once the line is shipped in full, the note goes.

## 🚚 Dispatch Date
Each shipment card has a **🚚 Dispatch Date** button that opens a date picker, defaulting to today. Set it to the day
the shipment actually left.
- **Where it is kept:** `SHIPMENTS` → column N `DISPATCH_DATE`. The column is added by itself. **Clear date** removes
  it.
- **On the card:** *🚚 Dispatched dd-mm-yyyy*, or *🚚 Not dispatched yet*.
- **Blinkit Planner:** for shipments entered from **26-11-2026** on, the Planner counts an RO as shipped only from this
  date (once that day has come), not from the shipment's 📅 date. Until it is set, the RO stays Planned there.
  Shipments entered before 26-11-2026 still count from their 📅 date.

## Current stock next to Qty (one call per screen)
The Stock figure beside each box row, and in the Suggest Boxes popup, comes from Travalate Inventory. All rows asking
at about the same time share **one** server call, `getInventoryStockForSkus`. That call makes one Inventory
`getStockSnapshot` request, and the result is kept for 30 seconds. Before this, each row made its own call. Opening or
editing a shipment with many SKUs then started dozens of script runs at once, and Google stops every app of an account
when about 30 run at the same time.

## Confirm before saving

Every button that saves something asks first, so an accidental tap or click changes nothing. The question appears in
the app's own dialog and names the shipment, PO, date or invoice number where there is one. The buttons:

- Generate Outputs, and the suggested-boxes Generate
- Save Changes on a shipment
- Dispatch Date Save and Clear date
- the short-quantity reasons
- Generate Labels (invoice number)
- RO Invoice and RO details
- Adjustment
- warehouse, SKU, UPC and inventory mapping
- PO upload, POD and settings
- profile, employee and Add Employee
- Logout

Buttons that already asked (Delete, Remove, Deactivate, Switch Platform, Restore invoice number) ask only once. The
Enter-key shortcuts are not affected. One click listener (`SAVE_GUARDS_` in `Index.html`) does this: on the dialog's
action button it clicks the original button again, so each button's own code is unchanged.

Since this change the same pop-up also asks for **Zepto** and **Swiggy** shipments. The reasons are saved in ZEPTO_PO / SWIGGY_PO (columns SHORT_REASON, SHORT_REASON_QTY). The Blinkit Planner copies them into the Zepto / Swiggy Planning tab cell notes. `getBlinkitShortLines(poNumbers, platform)` and `saveBlinkitShortReasons(po, reasons, employee, platform)` take the platform; Blinkit is the default.

## "Quantity could not be read" warning (Blinkit, Zepto, Swiggy)

All three PO parsers name any item code they saw on the PDF but could not read a quantity for (the amber
warning in the upload preview and after saving), instead of dropping it silently.

## 📋 Picklist (General / Accessories)
Each shipment card that has boxes has a tick box. Next to **Show All Dates** is a **📋 Picklist** button, grey until at
least one shipment is ticked, which then shows how many are ticked (**✕ Clear selection** unticks them all). The ticks
stay through page, date and platform filter changes, until cleared or logout. The button opens a choice of **General**
or **Accessories**, each showing how many SKUs and units it holds, and clicking one downloads a JPG:
- **What the JPG shows:**
  - the ticked shipments listed at the top;
  - one line per SKU: UPC and its quantity added up over every box of every ticked shipment (no box-wise split);
  - a ✓ column to tick and a total;
  - *Picked by* / *Checked by* lines at the bottom.
- **Who sees it:** everyone who can see the Shipments tab.
- **Accessories:** SKUs on the Accessories list. A line counts when its own SKU, or the `INVENTORY_SKU` it maps to in
  SKU Master, is on the list (any case).
- **General:** everything else.
- **The list:** kept in Script Property `PICKLIST_ACCESSORIES` (a JSON array). Until it is first saved it is:
  TR-Belt, TR-Belt-1(Push), TR-Belt-2(Double-D), TR-Belt-2, TR-Belt-Wallet-Combo, TR-Stretch-Belt-Black, TR-Belt-3,
  TR-Wallet-Black, TR-Wallet-Brown, TR-PP-Wallet, TR-Wallet-3.
- **Changing it (admins only):** **⚙️ Edit Accessories list** in the Picklist popup. Remove a SKU with ✕, add one from
  the SKU Master suggestions (or type it), then **💾 Save list**. The server checks that the user is an enabled admin
  in EMPLOYEES.

## 🔧 Adjustment: Increase By (admins only)
The Adjustment popup (Blinkit, Zepto, Swiggy shipments) has a **Reduce By** box for every SKU. For admins it also has
an **Increase By** box, which takes back a reduction made earlier for that SKU.
- **Limit:** at most what is reduced now (*Already Adjusted*), so a SKU never goes above what was packed. To ship more
  than was packed, edit the shipment instead.
- **One box per SKU:** a SKU can have Reduce By or Increase By in one submission, not both.
- **Ledger:** an increase is saved in `ADJUSTMENTS_JSON` as an entry with a negative quantity. Every total of the
  ledger (Balance *Short*, GRN check, Blinkit Planner, the check on edit and the reversal on delete) then nets out.
- **Inventory:** the increased units are taken out of Travalate Inventory again (`reverseAdjustment`, the stock-out
  that matches the reduction's stock-in).
- **Who can:** the server checks that the user is an enabled admin in the EMPLOYEES sheet on every call.

## 🔍 GRN & DN check (admins and selected employees)
For admins and selected employees the check is always on: no button to start or end it. On the Shipments tab every
Blinkit, Zepto and Swiggy shipment shows two chips:
- **📦 GRN**: received vs shipped for the PO (red when the platform received less). Click it for a table laid out
  like the Balance card: Item Code | SKU | PO Qty | Shipped | GRN Qty | Short at GRN. Zepto's GRN names items by barcode
  and its PO by Zepto's Item Code; `SKU_MASTER` (`ZEPTO` + `ZEPTO_ITEM_ID`) links them. A SKU missing there shows twice.
  - **Shipped:** what was packed in all of the PO's shipments, minus Adjustments.
  - **Missing lines:** a line the portal does not list as short was received in full (✓).
- **🧾 DN**: the debit notes raised for the PO, with each note's lines and a **📥 DN PDF** download. Blinkit notes
  also show how many days of the 5-day dispute window are left.

A block below the date filter shows the totals and how old the portal data is (⚠️ means older than 30 hours). The
data loads by itself the first time the Shipments tab is shown, then stays for the rest of the login: changing a filter
does not reload it. The block holds:
- **⚠️ GRN & DN issues (n):** a chip that shows only shipments whose PO is short at GRN or has a debit note. It works
  together with the date, platform, warehouse and PO filters; n counts what it would show under them.
- **↻ Refresh:** loads the portal data again, e.g. right after the portal scrape has run. Logging out clears it.
- **Who sees it:** admins, and anyone with the **GRN & DN Check** module ticked (under Shipments in Admin →
  Employees). The server checks the EMPLOYEES sheet on every call.
- **Where the figures come from:** the QC Issues Tracker sheet (`QC_TRACKER_SS_ID` in `Code.gs`), written by the
  daily portal scrape: `PORTAL_GRN`, `PORTAL_GRN_LINES`, `PORTAL_DN_LINES`, and `PORTAL_DN` rows that have a RefPO.
  Nothing is written back to that sheet.
- **DN PDFs:** the scrape records each Blinkit note's PDF link in `PORTAL_DN_LINES` → `PdfUrl`. The Shipment Manager
  copies the PDF into its own `DN_PDFS` tab (base64 in 45,000-character cells, like `PO_POD`), so it can still be
  downloaded after the portal link expires. No Drive access is needed. The copy runs:
  - when the scrape opens `…/exec?archiveDnPdfs=1`;
  - every hour, from a trigger (`archiveQcDnPdfs`) that the first check installs;
  - on a download, if the PDF is not copied yet.
- **Zepto and Swiggy PDFs:** the scrape writes an open-only link in `PORTAL_DN` → `PdfLink` (a Google Drive file for
  Zepto, the Swiggy vendor portal for Swiggy, which needs a sign-in there). Those DNs show **📄 Open PDF**, which
  opens the link in a new tab; the app never downloads or copies these. A DN with neither link shows **No PDF yet**.
  Zepto and Swiggy item lines come from `PORTAL_DN_LINES` like Blinkit's (Swiggy's use the DN number as `RefNo`).
- **🧾 DNs without a PO (n):** a chip in the block for debit notes the portal gives with no PO number (every Swiggy
  DN today), which cannot show on a shipment. It opens them grouped by platform, with the same PDF and follow-up as
  any DN. Zepto "Open ledger adjustment" rows are left out (payment entries, not DNs). The PO / DN box also finds
  them by DN number and shows a **Show** link.
- **Follow-up on each DN** (in the 🧾 DN popup): **✅ I've seen this DN** records who acknowledged it, and a box adds
  a **📝 Note** or **🚚 Return tracking** (courier, tracking number for material coming back). Each entry shows who
  added it and when. Kept in this sheet's `DN_NOTES` tab (PLATFORM | DN_NO | PO_NUMBER | TYPE | TEXT | BY | AT), one
  row per entry; the app never edits or deletes them (fix a mistake in the sheet itself).
- **📦 Items received back** (in each DN, under the notes): when material on a DN comes back, **📦 Record items
  received** opens a form with the DN's SKUs (and **＋ Another SKU** for anything else): type how many came back in
  this receipt and **Save & add to inventory**. Nothing else is typed: the logged-in employee, the date and time,
  the DN number and the PO number are recorded by themselves. A DN can be received in parts, any number of times; each receipt is
  listed with who received it and when, and a table shows On DN / Received so far / Still to come per SKU.
  - **Inventory:** each receipt is added to Travalate Inventory at once as an **Inward** entry dated today, through the
    same `adjustmentIn` action the Adjustment Block uses, with the note *Returned via debit note DN … · PO … ·
    PLATFORM*. Nothing changes in the Inventory app itself.
  - **Mapping first:** a SKU with no `INVENTORY_SKU` mapping stops the whole receipt before anything is saved.
  - **If Inventory fails:** the receipt is still saved and shows *⚠️ Not added to Travalate Inventory* with **↻ Retry**,
    which sends only its failed lines. *⏳ Not confirmed* means Inventory never answered: check there before entering
    it again.
  - **Who:** the same people as the DN notes (GRN & DN Check module).
  - **Where it is kept:** this sheet's `DN_RETURNS` tab (PLATFORM | DN_NO | PO_NUMBER | RECEIPT_ID | SKU | INVENTORY_SKU
    | QTY | BY | AT | STATUS), one row per SKU line; the app never edits or deletes a receipt (fix a mistake in
    the sheet and in Travalate Inventory).
- **Finance: Tally number** (just below the notes in each DN): the finance person types the debit note number the DN
  was entered under in Tally, and everyone then sees "Entered in Tally as DN no. …" with who and when; each DN card
  also shows **✓ In Tally** or **Not in Tally yet**. Only employees with the **DN Tally Entry** module (under
  Shipments in Admin → Employees, together with GRN & DN Check) can enter it; a wrong number is fixed with **Change**
  (the latest counts). Kept in `DN_NOTES` as TYPE `TALLY`.
- **Search by DN number:** the Shipments tab's **PO / DN Number** box also finds a shipment by any part of a DN number
  on its PO (once the GRN & DN data has loaded).

## 🧾 GRN & DN dashboard (menu → GRN & DN)
For admins and anyone with the **GRN & DN Check** module. It is a table laid out like a Google Sheet:
- **Layout:** column letters, row numbers and a frozen header.
- **Rows:** one per Blinkit, Zepto and Swiggy PO shipped in the last 120 days (`GRN_DN_DASH_DAYS_`). By default it
  shows only POs short at GRN or with a debit note; untick the box to see all of them.
- **Controls:** a search box and a platform filter.
- **Sorting:** click a column name to sort; click it again to reverse. Empty cells always go last.

| Column | Shows |
|---|---|
| PO Number | Platform, PO, warehouse / city and the number of shipments |
| Invoice Number | Each shipment's invoice number, and the RO Invoice number |
| Order Date | The PO's upload date |
| Dispatch Date | Each shipment's 🚚 Dispatch Date, or *Not dispatched* |
| GRN Date | From the portal |
| Amount | The **DN amount still open** (click it for the debit notes). Just below it, the newest note with who wrote it and when: the PO's own note, or a note / return tracking on one of its DNs |
| Balance Card | PO · Shipped · GRN and how many are short (click it for the per-SKU card) |
| SKU details | SKUs short at GRN, and SKUs on the debit notes |
| Notes | The PO's note: click the cell to write it, Ctrl+Enter saves, Esc cancels |

**Open DN amount:** for each DN, what is left after taking off:
- **what was received back** (📦 Record items received), matched by SKU.
- **the quantities an admin accepted.** Click **✔ Accept DN** in the DN popup and enter, for each SKU, how many
  we agree with. Only those units come off. **✎ Change** edits the quantities and **↩ Undo accept** clears them.

Each unit is valued at its line's share of the DN total, by the line's amount with its own GST % (from its PO line, else SKU_MASTER `TAX`), since one DN can mix 5% and 18% items; the DN table shows line amounts including GST so they add up to the DN total. DN lines take their SKU name from the platform's own barcode / Item Code first (one barcode can belong to a different product on another platform). Accepts are kept in `DN_NOTES` as `ACCEPT` / `UNACCEPT`,
and the latest one counts. An `ACCEPT` row's TEXT is JSON `{UPC: qty}`; an empty TEXT (older accepts, or a DN with
no item lines) means the whole DN.

**Finance note:** the DN popup's Finance section has, under the Tally DN number, a **🧾 Finance note**: the invoice
number the DN was registered against, plus optional details. Admins and people with the **DN Tally Entry** module
can write it. It is kept in `DN_NOTES` as `FINANCE` with TEXT `{"invoice": …, "details": …}`, and the latest one
counts. It shows in the dashboard's **Finance Note** column, with the Tally number, and in the export.

**Notes from others show up by themselves:** every 20 seconds, while the Shipments or GRN & DN tab is on screen,
the page fetches the PO notes and DN entries (`getGrnDnNotes`: notes, acknowledgements, Accept, Tally, finance
note). It also fetches them as soon as the page comes back into view. It redraws only what changed, and never
under someone typing: an open Notes cell, the 📝 note box, or a DN popup with text typed in waits for the next round.

**Toolbar totals:** next to **↻ Refresh** the toolbar shows *DN − Accepted − Received back = Running* for the POs
listed, so it follows the platform filter and the search.

**⬇ Export:** downloads the rows shown, with the filters and sort applied, as a CSV that opens in Excel or Google
Sheets. It has the dates, the DN amounts, the GRN totals, the SKU lists and the note.

The Shipments tab's DN chip shows the same open amount once something has come off.

**Notes:** one note per PO, in the `PO_NOTES` tab (`PLATFORM | PO_NUMBER | TEXT | BY | AT`). Every save adds a row and
the latest one is the note. The same note is the **📝 chip** on the Shipments tab, so writing it in either place
changes both.

**Faster loading:**
- **Cached portal data:** the four portal tabs of the QC Issues Tracker are kept in the script cache for 15 minutes
  (`qcPortalTabs_`), so a load no longer opens that spreadsheet each time.
- **Rebuilt after the scrape:** the cache is rebuilt when the scrape opens `…/exec?archiveDnPdfs=1`, and on **↻ Refresh**.
- **Loaded at login:** the GRN & DN data starts loading in the background, so the Shipments chips and the dashboard
  are usually ready when opened.

## Update from portals (admins and selected employees)

The Debit notes screen has a button **Update from portals** on computers. It reads the last 60 days of GRNs and debit notes from Blinkit, Zepto and Swiggy,
shows what will be saved, and saves it into the QC Issues Tracker after a click on *Save to the tracker*. New debit notes show at once and their PDFs are kept.

- Who sees it: admins, and employees ticked for *Update from Portals* (Settings, People; they need *GRN & DN Check* too). `getPortalKnown` and `savePortalData` check it on the server.
- The reading is done by the extension (Chrome or Brave) in `portal-extension/`; saving by `cloud/google-follow/PortalSave.gs`. Nothing is ever deleted; amounts of debit notes that are there already stay.

## Android app
`shipment-android/` wraps this page as a phone app (teal app bar, bottom navigation). Inside the app the page's
`google.script.run` calls go to `doPost` → `pageApiCall_` instead; only the functions in `PAGE_API_` (the ones the
page already calls) are allowed. **When the page starts calling a new server function, add it to `PAGE_API_` in
`Code.gs`**, or that button will say "Unknown action." in the app. See `shipment-android/README.md`.

## The page on its own address, and Cloudflare
`shipment/` is the shrunk copy of `Index.html` (GitHub Pages; the Android app fetches its screens there). Never edit it: after every change of
`Index.html` run `node shipment-app/build-page.mjs` (once `npm ci` in `cloud/`) and commit `shipment/`. The page asks
`https://shipment.travalate.workers.dev/live` and goes to the right server by itself. The app is live on Cloudflare since
27 Dec 2026; `Code.gs` runs there: see `cloud/apps/shipment/README.md`.
