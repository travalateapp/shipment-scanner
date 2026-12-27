# The simpler TravalBook (since 28 Dec 2026)

`New.js` and `New.css` are put on top of `../Index.html` when the page is built (`cloud/tools/build-page.mjs`).
`Index.html` keeps the data, the saving and the rules; `New.js` replaces how the screens are drawn.

- Four screens: Home (what waits for you), Tasks, Whiteboard (posts only), Chats. The app opens on Home.
- Tasks open in one panel: beside the list on a computer, from the bottom on a phone.
- Settings is one list, opened with your initials at the top right.

After a change here: `cd cloud && npm run page:travalbook && cp apps/travalbook/public/index.html ../dailytask/index.html`

**Going back to the screens before:** `cd cloud && OLD=1 npm run page:travalbook` builds the page without this layer. To release
that, remove (or rename) this folder, copy the page to `dailytask/index.html` and merge. No data changes either way.
