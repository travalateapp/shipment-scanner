# The simpler Shipment Manager (since 28 Dec 2026)

`New.js` and `New.css` are put on top of `../Index.html` when the page is built (`../build-page.mjs`).
`Index.html` keeps the data, the saving and the rules; `New.js` replaces how the screens are drawn.

- Five screens: Home, Pack, Shipments, Debit notes, Stock. SKU Master, Warehouses, Employees and the seller's details are in Settings.
- **Pack** keeps its boxes in `PK` and saves with the same `submitForm()` as before (`nbSend`). Any quantity can be written beside an item,
  never more than what is left of it on the PO. Half-packed boxes stay on the device (`sm_pack`, 3 days).
- Reasons for short quantities are asked while packing and saved with `saveBlinkitShortReasons`; Box details still asks when one is missing.
- `nbStep(s)` decides the one next button of a shipment. "Taking too long": sent 7 to 45 days ago and no GRN on the portal.
- **Return** (an open shipment, below "Change something"): finds any debit note by its number and opens its own "Record items received" (`nbRet`).
- Saving a POD or a sent day: hold the button for a second (keyboard: the old question).
- `appBack()` (Android) and the browser's Back go to the screen before, at the same place in the list.

After a change here: `node shipment-app/build-page.mjs` (once `npm ci` in `cloud/`) and commit `shipment/`.

**Going back to the screens before:** `OLD=1 node shipment-app/build-page.mjs`, then commit `shipment/`. The install checks that `shipment/`
is made from the sources, so also rename this folder's two files or put `OLD=1` into the workflow. No data changes either way.
- **Pack**: the boxes stay in view while the items scroll. On a computer the whole open box (a long one scrolls inside itself), on a phone the row of boxes with their units; a second tap on the open box goes up to it.
