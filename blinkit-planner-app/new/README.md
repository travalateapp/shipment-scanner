# The simpler Planner (live since 27 Dec 2026)

`New.js` and `New.css` are a layer over `../Index.html`: menu Today, Plan, Orders, Stock, for computers and phones. Calculations, saves and the Excel
file are still the code in `Index.html` and `Planner.gs`; nothing there is changed.

- After every change here or in `Index.html`: `node blinkit-planner-app/build-page.mjs`, and commit `planner/`. The phones fetch the new screens by themselves.
- Only to look at it: `node blinkit-planner-app/new/build.mjs <folder>`.
- **Not sent** (Today): units of an open RO that the Shipment Manager did not ship, found after the plan was made. They are not *Planned without RO*; the next plan leaves them out.
- **Plan → All** (since 2 Jan 2027, opens first): the open POs of Blinkit, Swiggy and Zepto not shipped yet, per SKU: Total required, and the units that ship this week, next week and the week after (Monday to Sunday; a passed shipping date counts in week 1). The shipping date is the Sheet's, else the calendar's dispatch day; POs without either are only in the total. Hover: the total per platform, a week's POs with their shipping date (SD). Drafts and plans by hand are not counted.
- **Selecting quantities** (since 28 Dec 2026, as in the old screens): a suggested quantity is grey and counts only once its box is clicked, typed in or changed with − / +. Only selected quantities are counted, saved and put in the file. Items are listed as TBI, TBO, TBG, each with its own counter; every warehouse shows its suggested units with the selected units below.
- **Tab** in a Send box (Quantities) goes to the next Send box below, **Shift+Tab** to the one above; nothing else is stopped at. A box reached with Tab is selected, like a click.
- **Only not live here** (Quantities, next to *Only items to send*): lists only the items marked *Not live here* (no stock, no 30-day sales, nothing on the way), with or without a suggestion. Both boxes start unticked, so every item shows; one of the two at a time; the group and the search still narrow the list.
- **All warehouses** (computers): a click on the open warehouse closes it and lists every warehouse's items. **Ctrl+F** goes to the screen's own search box (pressed again there: the browser's).
- **Upload POs** (Orders): Blinkit, Swiggy and Zepto PO PDFs, read once and saved in both apps: here (`importPdfRO` / `importQcPo`) and in the Shipment Manager (`poToShipmentManager` → its `plannerPo_`, the same saving as its own PO Upload), where the PO can then be packed. A PO that one side already has is only added on the other.
- **Moved to another warehouse** (an open Blinkit order → Other changes, or *Move an RO* on *Without RO* and behind its *Correct it*, where the RO and the warehouse are chosen): for an RO that Blinkit itself moved to another warehouse under a new number. One save (`moveRo` → the Shipment Manager's `plannerMovePo_`) changes the RO Log, the month tab, and in the Shipment Manager the PO, shipment, invoice record, POD and note. Stock is not taken again.
- **Refresh**: the page opens again on the same screen, warehouse and place in the list (`nvWas`, kept for this tab only).
- Going back to the old screens: revert the commit that made this live, or make `planner/` with `OLD=1` (and use `OLD=1` in the workflow's build step too).
