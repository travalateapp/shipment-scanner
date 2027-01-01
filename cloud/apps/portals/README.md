# Portals: one sign-in for all apps

https://portals.travalate.workers.dev . Each person signs in once and sees only their own apps, as blocks they can move. A block opens
the app inside Portals, already signed in as that person, with the rights that login has in the app.

| File | What it is |
|---|---|
| `src/index.js` | Signing in, blocks, people, opening an app (`/go/<app>`) |
| `src/match.js` | Puts the logins of all apps together by name, for "Suggested people" |
| `public/index.html` | The page (no build step) |
| `../../shared/portal.js`, `../../shared/gas/portal.js` | The part inside every app: one-time code, login, closing |
| `test/app.test.mjs` | Portals and all seven apps together (`npm run test:portals`) |
| `test/browser.mjs` | The same in a real browser, with the real pages (by hand) |
| `test/reload.mjs` | Every app in a real browser: a reload stays on the same page (by hand) |

- **First time**: the page asks for Pramil's TravalBook email and password (`MAINT_USER`), then he chooses his own login. The same screen
  ("Forgot your password?") gives him a new password later. Nobody else can use it.
- **People** (admins): make a login from a suggestion or by hand, and choose which login of each app opens. The names are read live from the
  apps; nothing about people is in this repository. The apps' own logins and PINs stay and keep working, also in the Android apps.
- **Permissions** (People → Permissions): for one person, every tab of every app with None, View or Edit, and tick boxes for single actions. What can be chosen, and which
  question to the server needs what, is in `cloud/shared/rights/<app>.js`; how it works is at the top of `engine.js` there. Kept by each app itself (script property `rights_<login>`, or the table `rights`) and checked by its server
  for every request; the page is told with the header `X-Rights` and leaves the rest out (`block.html`, put into all pages by `node cloud/shared/rights/put.mjs`). Nothing saved for somebody: everything stays as it was in the app.
  Once saved, the app's own screens can no longer change that person's role or rights. Full access and the Control Room are given only by Pramil, nobody changes their own; in Attendance a super admin is made in the app itself.
  **A new function or tab in an app needs a line in its file**, or people with saved permissions cannot use it: `npm run test:portals` says so. "Start from a job": `jobs.js`. Tried in a browser with `test/rights-page.mjs`.
- **Open apps**: once an app is open, all apps are a menu at the left (icons, or with names) and the open ones are tabs above: close, drag to another place,
  *Side by side* (up to 4 as tiles), *Pop out* (moves the app into its own browser tab). A reload keeps all of it (`sessionStorage`, `prt_open`). Other links always open in a browser tab.
  Each app is an `<iframe>` that never moves in the document, because it would load again. Things to know for an app shown this way:
  its headers must allow it (`frame-ancestors https://portals.travalate.workers.dev`, never `X-Frame-Options: DENY`); camera, microphone, place, clipboard and this computer's own addresses (QZ Tray, the label printer) are passed on in `allow`: what is not in that list fails silently;
  `node apps/portals/test/caps.mjs` tries them;
  Chrome extensions do not reach it and notifications cannot be switched on in it, so it sends `{ to: 'portals', what: 'pop' }` or asks for *Pop out* (the Control Room's *Read now* opens its `look.html` for a moment, which the extension does reach);
  every page of an app sends `Origin-Agent-Cluster: ?1` (`shared/_headers`), or the browser runs all apps on one thread and each waits for the others (`test/browser.mjs` measures it);
  an app that is not in front is told so and counts as hidden (`document.hidden`);
  all open apps share one browser history, so an app may add steps to it but never go back by itself (`BK_IN` in the Shipment Manager and the Planner).
- **How an app is opened**: Portals asks the app over a service binding (`PortalLink`, not reachable from the internet) for a code that works once,
  for a minute. `https://<app>/portal?code=…` changes it into a normal login of that app. PINs never leave an app. Admin work in the Inventory
  sends its PIN along: the page sends `@portal-pin`, and the server puts in the PIN of the signed-in person.
- **Closing**: signing out here, taking an app away, switching a login off or a new password end the logins that were made from here (not
  those made in the app itself with a PIN). To shut somebody out completely, also switch off their login in the app.
- **PO App** (still on Google, one PIN, no names): Portals asks the Production app, which knows its link and secret, for a pass; it ends 6 hours
  after its last use. An older PO App, or no answer: it opens and asks for its PIN.
- **Other links** (QC Issues Tracker, …): a block that opens a page as it is.
- **Given only by Pramil**: an app with `owner: true` in `APPS` (the Control Room). Pramil always has it. Under People → Change he alone sees the tick for it, and gives it to others or takes it away; other admins can neither give nor remove it, nor set a new password for somebody who has it.
- **A new app**: `portal: {…}` in its `src/index.js` and `export … PortalLink`, a `[[services]]` block in `wrangler.toml`, a line in `APPS` in
  `src/index.js`, an icon in the page, and its name in the "Wait" step of `deploy-portals-cloud.yml`.
