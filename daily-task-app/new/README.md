# The simpler TravalBook (since 28 Dec 2026)

`New.js` and `New.css` are put on top of `../Index.html` when the page is built (`cloud/tools/build-page.mjs`).
`Index.html` keeps the data, the saving and the rules; `New.js` replaces how the screens are drawn.

- Five screens: Home (what waits for you), Tasks, Whiteboard (posts only), Chats, SOP. The app opens on Home.
- SOP: admins set work for employees on fixed weekdays or dates of the month, and times; whoever is chosen starts it and writes notes (the server adds the time).
  Every note has a Create Task button: the New task window with the note's words, kept as written.
  Not started by the end time = missed. Rules: `cloud/apps/travalbook/src/sop.js`.
- PO tracker, beside the posts (its own tab where there is no room): vendor orders from Projections → Order, 10 a page, the order placed last on top. SKUs come from the Inventory.
  Everybody can change status, dispatch date (its box appears once the status is Dispatched) and delivery quantity; Received asks for the quantity. It changes nothing in the Inventory or the Production app. Rules: `cloud/apps/travalbook/src/po.js`.
- Tasks open in one panel: beside the list on a computer, from the bottom on a phone.
- Settings is one list, opened with your initials at the top right.

After a change here: `cd cloud && npm run page:travalbook && cp apps/travalbook/public/index.html ../dailytask/index.html`

**Going back to the screens before:** `cd cloud && OLD=1 npm run page:travalbook` builds the page without this layer. To release
that, remove (or rename) this folder, copy the page to `dailytask/index.html` and merge. No data changes either way.
