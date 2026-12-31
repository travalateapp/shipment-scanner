# Dark mode

One switch in the top bar of every app. Off at first; the choice is kept on that device, for that app.

- `block.html` is the whole feature. It is in every page, right after `<body>`. Change it only here, then run
  `node dark-mode/put.mjs` (all pages) and make the hosted copies again as for any page change (see `../CLAUDE.md`).
  `node dark-mode/put.mjs check` says whether all pages have the newest block; `node dark-mode/put.mjs /full/path/page.html` puts it into another page.
- The dark colours are worked out from each page's own colours while it is open, so **new screens need no dark colours of their own**.
- Prints, PDFs, labels and invoices stay light: the dark style sheet is `media="screen"` and html2canvas leaves it out.
- The Planner has its own dark palette (`html.dark` in its `Index.html` and `new/New.css`, `data-dark="own"`). It no longer follows the computer's setting.
- The block also holds a second, small script for all apps: inside Portals it makes an app that is not in front count as hidden, so it stops asking for news.
- Where the switch goes: the list `PLACES` in `block.html`.
