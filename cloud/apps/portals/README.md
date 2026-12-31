# Portals: one sign-in for all apps

https://portals.travalate.workers.dev . Each person signs in once and sees only their own apps, as blocks they can move. A block opens
the app in a new tab, already signed in as that person, with the rights that login has in the app.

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
