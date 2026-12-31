# Control Room

One page from which Pramil runs the day: https://control.travalate.workers.dev. It opens from Portals, for Pramil
and for the people he gives it to: Portals → People → Change → tick *Control Room* (`owner: true` in `cloud/apps/portals/src/index.js`). Only Pramil sees that tick, no other admin.
Whoever has it sees and can do everything here, also costs, profit and Settings.

| Tab | What it does |
|---|---|
| Today | Debit notes to act on, what to make in Jaipur, what to order from vendors, late vendor orders, ad changes, POs that expire in 3 days, what to ship. *Approve* or *No*. "Make" goes straight into Production's Jaipur plan; everything else goes on a to-do list until it is done by hand. *Undo* on everything |
| Sales | What Blinkit, Zepto and Swiggy sold in 7 and 30 days, their stock, what is coming and how many days it lasts, per SKU |
| Ads | Blinkit, Zepto and Swiggy are read every day by the extension. Any platform: upload its report (CSV or Excel). Suggestions: block, lower, raise, own exact keyword, budget, pause |
| Profit | Price and costs per SKU and platform → break-even ACOS and TACOS limit |
| POs | The POs of Blinkit, Zepto and Swiggy as the extension read them, with our Inventory SKU. For Zepto and Swiggy, *In our Sheet* says whether the Planner (and so the Blinkit Google Sheet) has the PO; *Enter* puts the missing ones there by the Planner's own rules (`controlPo_` in `blinkit-planner-app/Planner.gs`), after showing what will happen. A PO that is there is never written again. Blinkit's ROs are made in the Planner, so they are left out here. The Shipment Manager still needs the PDF |
| Settings | Stop button, limits, daily reading (off at first), office computers |

**Nothing is ever changed in an ad account or on a portal.** The Control Room only suggests; the change is made by hand.

## How it works

- `src/index.js`: the server (Worker + D1). What is saved: costs, reports, answers, POs. `/collect` is the way in for the extension, with a key per computer (only its fingerprint is kept).
- `public/rules.js`: all rules (profit, ads, morning list). `public/reports.js`: reads the reports; new column headings go into `NAMES`. `public/page.js`: the page.
- Stock, orders, jobs and the Planner's 30 days come from Production (`controlData_` in `production-app/Code.gs`), asked inside Cloudflare (`PortalLink`), never over the internet. `controlPlan_` takes an approved plan; the same approval never counts twice.
- *Read now* belongs to the computer where it is pressed (`asked_pc`); another one takes it only after 20 minutes. Inside Portals the page cannot reach the extension, so `look.html` opens for a moment in its own tab and closes itself.
- The daily reading: `portal-extension/daily.js`: POs, sales, stock and ads of Blinkit, Zepto and Swiggy.
- Sales and stock: `portal-extension/figures.js`, pages seen on 30 Dec 2026. Saved in `figures` (each product, newest reading), `sales_days` (all sales of a day; the TACOS of a report that was read uses them once every day of it is there) and `ids` (Zepto's sales use another product number than its POs; the POs say which belongs to which). The SKU comes from the SKU Master of the Shipment Manager (`skuCodes`, asked inside Cloudflare): item ID or barcode. Zepto's stock is as of yesterday, and it does not say what is on its way.
- Blinkit also says its price, commission and fulfilment charge per piece. Profit uses them where nothing was entered by hand (GST % from the SKU Master).
- Blinkit's fees come from its Final Payout (Billing → Payout Details, checked on 30 Dec 2026): the newest four closed periods. Its "order level charges" are the commission (in % of the price WITH GST) and the fulfilment charge of each product, plus 18% GST; "inventory charges" (storage and the like) come on top. Fees are taken without that GST, because it comes back as input tax credit. What the products' own charges do not explain is spread equally over the pieces (`payoutOf` in `rules.js`), so fees and delivery together are what Blinkit really kept. "Other additions" are left out (one-off refunds), and ads are not in the payout (the wallet is paid beforehand).
- Zepto and Swiggy buy from us: the selling price is the rate of the newest PO (without GST; Swiggy gives the amount of the whole line, checked on 30 Dec 2026), platform fees are 0, because what they keep is already out of that rate; their panels show no commission. Their ad reports count what the customer paid, so break-even ACOS and TACOS limit are in % of that (sales ÷ pieces of the last 30 days), not of the PO rate.
- Ads of Blinkit, Zepto and Swiggy: `portal-extension/ads.js`, seen on the real pages on 30 Dec 2026. Always the last 14 full days, saved as a report. Lines are kept for 4 days, totals for 60.
  - **Blinkit** (brands.blinkit.com): all campaigns, then the keywords of each one that spent. No clicks: it is paid per 1,000 views (CPM), so in a report without clicks `rules.js` counts views and the bids are per 1,000 views. Banner campaigns have no sales figures and are left out.
  - **Zepto** (brands.zepto.co.in, Ads Platform): the three kinds of campaigns, then their keywords; categories or pages for a campaign without keywords.
  - **What each campaign advertises** (from 0.8.6, checked on 30 Dec 2026): Blinkit's campaign details have product numbers (`pids`, the "Product ID" of the seller panel's inventory); Zepto has a product table per campaign, with sales; Swiggy's campaign list names a product number of its own (`candidateId`), and the page of a campaign says which spins of the catalogue that is (`products/batch`; from 0.8.7), but not for ads of the whole brand. Kept in `campaign_products`, matched through `ids` and the SKU Master. A link made by hand comes first, then the products, then the campaign's name. Several SKUs in one campaign: `productsOf` gives each its share of the sales, `together` works out one target ACOS.
  - **Swiggy** (partner.instamart.in, Ads Dashboard): campaigns only. Swiggy refuses a request that is asked a second time, so the reader chooses the days in the page's own date filter and takes what the page loads. Its keywords are only shown for about 90 days together. Suggestions say by how much to lower all bids of a campaign.

- Debit notes (Today): `controlNotes_` in `shipment-app/Code.gs` gives every note of the QC Issues Tracker with what was shipped, the GRN, what came back and the team's notes; `debitNotes` in `rules.js` says what is open (the same sums as the Debit notes screen) and what to do. Only read, never changed. New figures come with *Update from portals* in the Shipment Manager.
- A debit note can go on the to-do list or be put off for 7 days, with the same `approve` / `reject` as every suggestion (key `dn|number|kind`); the total stays the total.
- Movement: `public/motion.js` (stations, counting, swiping, confetti). Swiping only presses the buttons that are there. Off for people who switched off motion, or in the robot's window.
- The robot: `public/robot.js`. It answers only from the figures on the page (`facts()` in `page.js`), with fixed rules (`answer.js`): no AI, no server, no cost. It rests in its corner while you scroll or type, stands still for people who switched off motion, and can be put away.

## The ad rules

Target ACOS of a SKU = break-even ACOS − the profit to keep. A SKU with a missing cost goes by the target ACOS set for the platform (Profit → Change), or else by the average ACOS of its ads there (10% at least; then only what is a quarter above it is lowered). For a campaign without a SKU nothing is raised. One packing cost can count for all SKUs. Shown are the 20 biggest of each kind.
A pause looks at the portal's own stock and ours together.
No suggestions for a report that is older than 7 days or shorter than 7 days, or while ads are stopped.
A bid moves by 15% at most, and a keyword is suggested again after 7 days at the earliest. Nothing is raised when the spend is above the limits or when the stock lasts 15 days or less.
Reports often have no bid, so the average cost per click stands for it.

## Tests

`npm run test:control` (rules, and the server with the real Production and Portals). With playwright: `node apps/control/test/browser.mjs` (the page) and
`node apps/control/test/extension.mjs` (the extension against made-up portals).

Deploy: `.github/workflows/deploy-control-cloud.yml`, by itself after a merge. A new database is made the first time.
