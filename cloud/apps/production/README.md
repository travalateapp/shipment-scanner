# Karigar (Production) app on Cloudflare (test copy)

https://production.travalate.workers.dev . Google stays the live app until the switch. Here nothing is real: the red strip says so, and nothing is sent to the other apps.

- **Rules**: `production-app/Code.gs` itself, unchanged, on the stand-in for Google (`cloud/shared/gas/`).
- **Saving and asking other apps** (`replay`): a request that has to wait for the Inventory, the Planner or the PO App is undone completely, starts again
  with the same clock and numbers, and is saved once at the end. Reading goes on meanwhile. What goes to the Inventory carries its batch, bill or repair number, so it counts once.
- **5-minute job** `syncInventory` (at :03, :08, …): only once the app is live.
- **Links and secrets of the other apps** are in the app's own Settings tab, as before; nothing to set on Cloudflare.
- **TravalBook** sends cuttings to the old link. After the switch the closed old app passes these requests (`dt`, known by the Daily Task Secret) on to the new server.
- **Page**: `production/index.html` (shrunk from `production-app/Index.html` by `node production-app/build-page.mjs`) for computers, iPhones and the Android app
  alike. It asks `/live` and changes over by itself; everybody stays signed in. No app update is needed.
- **Tests**: `npm run build:production && npm run test:production` (from `cloud/`). `node apps/production/test/page.mjs` opens the page on made-up data.

## Test copy and switch (Actions → "Move an app" → production)

| Mode | What it does |
|---|---|
| `test` | copies the Sheet and the count photos into the test copy and asks both servers the same questions. Everything typed into the test copy is replaced |
| `live` | test copy → old app closed → last copy → sign-ins and settings → live. Anything wrong: the old app is opened again |

After the switch the Karigar Sheet is no longer used: changes by hand there do nothing. Then run "Set up the TravalBook helper" once: the nightly copy starts.
`deploy-production-apps-script.yml` sees that the app has moved and never opens the old one again.
