# The simpler Inventory (since 30 Dec 2026)

`New.js` and `New.css` are put on top of `../InventoryForm.html` when the page is built (`cloud/apps/inventory/build-page.mjs`), laid out
like the Shipment Manager but in its own colours (deep green and apricot: the first line of `New.css`) and with nothing moving on Home (Pramil, 30 Dec 2026). `InventoryForm.html` keeps the data, the saving and the rules; `New.js` replaces how the screens are drawn.
The server (`../Code.gs`) is unchanged.

- Five screens: Home, Stock, New entry, Reports, Entries. New item, People, Favourites, Packaging and My PIN are in Settings.
  The names inside are still the old ones (`showTab('snapshot')`, `myentries`, `editany`, …), so a reload stays on the same screen.
- **Running out** (`NB_SOON`): at the pace of the last 7 days the stock lasts 14 days or fewer. **Low** (`NB_LOW`): under 50, as in `Code.gs`.
- **Stock**: "List" (tap an item: who is making it, open repairs, each day of the month) or "Day by day", the table as before. The choice is kept on the device (`ti_stockview`).
- **New entry**: beside it the stock before and after. The question "Is this right?" before saving stays.
- `appBack()` (Android) first closes an open item, then does what it did.

After a change here: `cd cloud && npm run build:inventory && npm run test:inventory && node apps/inventory/test/screens.mjs` (needs playwright).
Merging to main installs it; phones fetch the new screens by themselves, no new APK.

**Going back to the screens before:** put `OLD: '1'` into the env of the step "Make the page" in `.github/workflows/deploy-inventory-cloud.yml`. No data changes either way.
