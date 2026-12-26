# Blinkit Planner on Cloudflare

https://planner.travalate.workers.dev . Until the switch this is a **test copy** (red strip at the top) and writes to no Sheet. After it, this is the Planner.

- **Rules**: `blinkit-planner-app/Planner.gs` itself on the stand-in for Google (`cloud/shared/gas/`). Formulas of the month tabs are kept and moved along, not worked out.
- **Page**: `planner/index.html`, the same file that the phones get. It asks `/live` and goes to the right server by itself: no app update at the switch, nor on the way back.
- **Login**: the Planner's own, and everybody stays logged in. Easy PINs (1234, 0000, 1111) are refused here and wrong PINs are counted per internet connection.

## Stage 1: the Blinkit Sheet follows the app

- Every change goes to the Sheet by itself, in the same order (`shared/gas/follow.js` → `google-follow/Follow.gs`), usually within a minute or two. Longer than 10 minutes: a strip at the bottom of the app. ROs are saved in the app first and wait.
- The daily upload (📦 Blinkit Inventory) stays in the Sheet. The app fetches changed tabs every 10 minutes while it is used (every hour otherwise), and looks for a new upload before each new plan.
- **Only change these tabs in the app, not in the Sheet:** `RO Log` and `Planner …`. What is typed there by hand is put back at night. RO cells of the month tab stay locked as before.
- From 4 AM on, once: every cell is compared; a difference is put right, or shown in the app. This is also why there is no separate nightly copy: the Sheet is the copy. Cloudflare can also go back to any moment of the last 30 days.
- Timers are in `src/index.js` (`jobs`); those in Apps Script may stay, they do nothing any more, except `guardRoEdits` (still needed).
- The Production App keeps its link: the old address passes its questions on.

## Moving (Actions → "Move an app" → planner)

- **test**: copies the Sheet and settings again and compares. Everything typed into the test copy is replaced.
- **rehearse**: many random changes, on a COPY of the Sheet.
- **live**: the switch. Test copy → old Planner closed → last copy → every cell compared → live. Any problem: the old Planner is opened again by itself.
- **back**: the way back. The app closes, the last changes and settings go to the Sheet, every cell is compared, the old Planner opens again with everything done meanwhile.

A change to `Planner.gs` after the switch reaches both sides by itself (`deploy-planner-cloud.yml` and `deploy-blinkit-planner.yml`, which then only renews the following part: `tools/planner-google.mjs`).

**Tests**: `npm run build:planner && npm run test:planner` (from `cloud/`). After every change of `Index.html`: `node blinkit-planner-app/build-page.mjs`.

Stage 2 (later): Month screen and upload in the app; the Sheet becomes a copy to look at.
