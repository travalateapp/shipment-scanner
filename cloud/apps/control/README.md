# Control Room

One page from which Pramil runs the day: https://control.travalate.workers.dev. It opens **only from Pramil's own Portals login**
(`owner: true` in `cloud/apps/portals/src/index.js`): nobody can be given it, not even another admin.

| Tab | What it does |
|---|---|
| Today | What to make in Jaipur, what to order from vendors, late vendor orders, ad changes, POs that expire in 3 days, what to ship. *Approve* or *No*. "Make" goes straight into Production's Jaipur plan; everything else goes on a to-do list until it is done by hand. *Undo* on everything |
| Ads | Blinkit is read every day without any setup. Zepto and Swiggy: show the extension the ads page once, then it is read every day. Any platform: upload its report (CSV or Excel). Suggestions: block, lower, raise, own exact keyword, budget, pause |
| Profit | Price and costs per SKU and platform → break-even ACOS and TACOS limit |
| POs | Blinkit and Swiggy POs as the extension read them (no rates) |
| Settings | Stop button, limits, daily reading (off at first), office computers |

**Nothing is ever changed in an ad account or on a portal.** The Control Room only suggests; the change is made by hand.

## How it works

- `src/index.js`: the server (Worker + D1). What is saved: costs, reports, answers, POs. `/collect` is the way in for the extension, with a key per computer (only its fingerprint is kept).
- `public/rules.js`: all rules (profit, ads, morning list). `public/reports.js`: reads the reports; new column headings go into `NAMES`. `public/page.js`: the page.
- Stock, orders, jobs and the Planner's 30 days come from Production (`controlData_` in `production-app/Code.gs`), asked inside Cloudflare (`PortalLink`), never over the internet. `controlPlan_` takes an approved plan; the same approval never counts twice.
- The daily reading: `portal-extension/daily.js`. Zepto POs, and sales and stock of all three portals, are **not taught yet** ("Not possible yet" in Settings): their pages have to be looked at once.
- Ads of Blinkit (`blinkitAds` in `portal-extension/ads.js`): brands.blinkit.com, all campaigns and then the keywords of each one that spent. Blinkit gives no clicks and is paid per 1,000 views (CPM), so in a report without
  clicks `rules.js` counts views instead and the bids are per 1,000 views. Banner campaigns have no sales figures there and are left out.
- Ads of Zepto and Swiggy: `portal-extension/ads.js`. Nobody has described these pages, so nothing about them is written in the code. *Ads → Show it the ads page* opens the portal, the extension
  recognises the list by its field names, Pramil compares the spend and presses *Read this every day*. What was learned (address and field names, table `lessons`) is the same for all computers. Each reading asks that same list
  for the last 14 full days, all pages, and saves it as a report. A page whose days cannot be changed is read as it opens; a page without a readable list is read from its table.
  Lines are kept for 4 days, totals for 60. When a portal changes its page, the reading fails with a message: show it the page again.

## The ad rules

Target ACOS of a SKU = break-even ACOS − the profit to keep. No suggestions for a SKU with a missing cost, for a report that is older than 7 days or shorter than 7 days, or while ads are stopped.
A bid moves by 15% at most, and a keyword is suggested again after 7 days at the earliest. Nothing is raised when the spend is above the limits or when the stock lasts 15 days or less.
Reports often have no bid, so the average cost per click stands for it.

## Tests

`npm run test:control` (rules, and the server with the real Production and Portals). With playwright: `node apps/control/test/browser.mjs` (the page) and
`node apps/control/test/extension.mjs` (the extension against made-up portals).

Deploy: `.github/workflows/deploy-control-cloud.yml`, by itself after a merge. A new database is made the first time.
