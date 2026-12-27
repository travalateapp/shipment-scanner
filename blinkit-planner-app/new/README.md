# The simpler Planner (not live yet)

`New.js` and `New.css` are a layer over `../Index.html`: menu Today, Plan, Orders, Stock, for computers and phones. Calculations, saves and the Excel
file are still the code in `Index.html` and `Planner.gs`; nothing there is changed.

- Make the page: `node blinkit-planner-app/new/build.mjs <folder>`. It never writes to `planner/`, so the live Planner stays as it is.
- One rule is new: a warehouse is either checked or not. Only checked warehouses are saved and put in the file.
- Going live = `../build-page.mjs` using `page()` from `build.mjs` instead of `Index.html`.
