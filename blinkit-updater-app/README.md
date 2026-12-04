# Blinkit Daily Inventory Updater (Google Apps Script, bound to the Blinkit sheet)

The **📦 Blinkit Inventory** menu in the *Blinkit* Google Sheet:

- **Upload Today's Inventory:** on the month tab that is open (e.g. *Dec 2026*), copies the live day formula
  one column right (the current day column is the rightmost filled cell of row 4), freezes the old column to
  numbers, then writes the uploaded Blinkit inventory Excel into *Formula Sheet* C:AC.
- **Undo Last Upload:** puts back the last upload (one level) from the hidden tab `_InventoryUndoBackup`.

It lives in the same Apps Script project as the Blinkit Shipment Planner (`blinkit-planner-app/`), which moves
the Undo's remembered column letters (`BLINKIT_UNDO_META`) when it adds or deletes RO columns.

## Files

- `Code.gs` — as in the Apps Script editor. (`UploadDialog.html` is not in the repo yet.)

## Deploying

Not auto-deployed: the planner's workflow replaces only `Planner` and `Index` and never touches this file.
After a change: Blinkit sheet → **Extensions → Apps Script → Code.gs**, paste the new version, **Ctrl+S**.

## Safeguards

- Only one upload / undo runs at a time (document lock).
- An upload stops, changing nothing, when the current day column has no formula (numbers only); copying it
  forward would leave no formula anywhere. Put the formula back first.
- The backup keeps formulas as text, so the hidden tab never runs them; Undo writes them back as formulas.
  Undo says so when the saved column held no formula.
