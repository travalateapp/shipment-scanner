# The simpler Planner (live since 27 Dec 2026)

`New.js` and `New.css` are a layer over `../Index.html`: menu Today, Plan, Orders, Stock, for computers and phones. Calculations, saves and the Excel
file are still the code in `Index.html` and `Planner.gs`; nothing there is changed.

- After every change here or in `Index.html`: `node blinkit-planner-app/build-page.mjs`, and commit `planner/`. The phones fetch the new screens by themselves.
- Only to look at it: `node blinkit-planner-app/new/build.mjs <folder>`.
- **Not sent** (Today): units of an open RO that the Shipment Manager did not ship, found after the plan was made. They are not *Planned without RO*; the next plan leaves them out.
- One rule is new: a warehouse is either checked or not. Only checked warehouses are saved and put in the file.
- Going back to the old screens: revert the commit that made this live, or make `planner/` with `OLD=1` (and use `OLD=1` in the workflow's build step too).
