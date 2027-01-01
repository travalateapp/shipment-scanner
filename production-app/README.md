# Karigar Production App (Google Apps Script)

Karigars make bags and parts for you. This app keeps track of everything from raw material to payment:

- **Work orders:** what each karigar is making (for example 300 × TR-1323-Black). What is not received yet is
  "in production" and shows small and grey in the Inventory Snapshot.
  Filters above the list: **All**, **Current** (the default: work orders still running), **Last completed**
  (finished or closed ones, newest first, with the day: "Completed" = the count that finished it, "Closed" = the
  day it was closed by hand, kept in the new column Closed On) and **Next** (planned jobs, see Machine Dashboard).
  Every work order can have an optional **target date**; one past it and still running is **late** (red in Work
  orders, on the machine card, a Dashboard tile "Late work orders").
- **Machine Dashboard** (permission "machines"; "machinesetup" adds, renames and removes machines and sets when
  the next job starts). M1 … M20 to start with (sheet Machines). Each card shows the machine, the karigar, the job
  (work order · SKU × qty), started / due, a progress bar and the next job; filters All / Running / Count 2
  pending / Late / Idle. Tap a machine:
  - **Start a job** (idle machine): karigar, item, qty, date, target date, special rate (staff with "masters";
    blank = the karigar's own or the standard rate; optionally also for that karigar's future lots) and a note →
    a work order on that machine; its material is given at once. One karigar works on one machine; one job per
    machine. **This is now the only place to create work orders**: the Work orders screen keeps the list (All /
    Current / Last completed / Next) with Rate, Close and target dates, without the New work order form.
  - A next job can have a special rate too; it is used when the job starts.
  - **Start count** (on a phone; a computer shows "Open app on phone") = **count 1** of that work order (the usual
    count 1 with the phone camera photo, work order and quantity filled in). Then **count 2** (another person,
    blind); the job is **marked completed even if fewer pieces came** ("N fewer" in Work orders). After count 2
    the next job starts by itself; with no next job the machine is idle and the karigar is free.
  - **Gone home**: a karigar can be marked "gone home" (Karigars & rates, or the machine window) and back again.
    While gone home they get no new machine job and their next job waits; it starts when they are marked
    present. Different from Active = No, which is for a karigar who left (no login, not in the lists).
  - **Next job**: saved as a work order with status **Next** (Work orders → Next): no rate, no material, not "in
    production". It **starts by itself** when the machine is free, after **count 2** of the job before (default) or
    at **count 1** (setting "Next Job Starts At", on the Machine Dashboard); "Start now" starts it at once, and it
    can be edited or removed. Its material is given and its rate is set when it starts.
  - Work Orders columns added: Machine, Target Date, Off Machine (when Complete job freed the machine).
- **Count 2 can be paused** (super admins: Staff & permissions → **⏸ Pause count 2 / ▶ Resume count 2**; setting
  "Count 2", default **Paused**). While paused, **count 1 is the final count**: the batch is locked, pay and inventory
  are updated and a machine job is marked completed at count 1. Batches already waiting for count 2 can still be finished.
- **Several SKUs on one machine** (Dec 2026): a karigar can be given more than one SKU at once. **Start a job** has
  **+ Add another SKU** (each line: item, qty, optional special rate); a running machine has **+ Add another SKU for
  <karigar>** (same karigar only; an SKU already running there → use ± change quantity). Each SKU is its own work order
  on the machine, with its own material confirmation, count, part count, ± change quantity, complete short and hold. The
  card and the desktop row list every SKU ("2 SKUs"); the machine is free (and the next job starts) only when all its SKUs
  are done. The count from a machine offers the karigar's other SKUs on that machine as lines too. A job on hold can be
  resumed while the same karigar is running other SKUs on its machine.
- **✂️ Cutting priority (Cutting Room, Dec 2026):** the page order is **New cutting**, then the **Cutting priority** list (all
  cuttings to cut, On table / Planned), then **Available and Planned**, then Completed. Drag ⠿
  (mouse or finger) to set the order: 1 is cut first (saved at once, column Priority in Cuttings; a new cutting goes
  to the end). Each line is one simple SKU line (SKU × pieces, status) with what it is for, walking the priority:
  per SKU the Next jobs need minus completed cutting not yet used; a cutting covers what is still short, the rest is
  "for stock". **Still to cut for the Next jobs** lists SKUs short after the whole list, with **+ Add cutting**
  (fills in the SKU and pieces). Materials (calculation / actual / difference, ✏️ Edit actual cut) are under
  **details**; "cut differs" marks a difference over 2%. Next jobs & cuttings (here and on the Dashboard) shows
  only the SKU, no material lines.
- **Cutting Room in blocks (29 Dec 2026):** left **Cutting today** and below it **Cutting Required**; right **New cutting** and below it
  **Available and Planned**; below both **Completed**. The lists show 5 lines a page. The search box keeps only that SKU in every block
  (all pages). A cutting chosen for today shows only in Cutting today ("not today" puts it back). Order: drag ⠿ within the page, or tap
  the number to move a line to any place. Available and Planned shows only quantities; the job, karigar and machine show on hover or tap.
  **⤢** on a block opens it over the whole page with all its lines (search on top); **✕** or Esc brings it back.
  **Safe against accidental clicks:** everything that removes, completes, rejects, undoes or closes (whole app) asks first with
  OK / Cancel or opens a form with its own button; so does "not today" and the × of a filled line. Keep it so for new buttons.
  On a computer the top four blocks have the same size (what does not fit scrolls inside its block); on a phone they are as tall as needed.
- **Cutting Room: Draft, Cutting today, Cutting Required (Dec 2026):** a new cutting (also from the Daily Task) starts as
  **Draft** (no fabric taken from the store yet). The status list is Draft · Cutting today · Completed · Remove (On table and Planned
  were taken out; old lines in them show it until changed; undo of Completed goes back to Cutting today). **Cutting today** asks how many pieces are cut today, and **Completed** asks the pieces cut: fewer pieces split the
  cutting (the rest stays as it was, as a new C- line in the same place; the CR materials follow the pieces). Fabric is taken
  from the store at Cutting today, On table and Completed. A live **🔴 Cutting today** block above New cutting lists the SKUs
  and pieces chosen for today; its **+ Add to cutting today** adds any SKU straight into Cutting today (not from Cutting
  Required), and each line has **✔ Complete**. Completing asks the pieces cut: more than planned raises the cutting; fewer
  puts the balance back in Cutting Required as a Draft (always; Remove it there if it is not needed). "Cutting priority" is now **Cutting Required**; "Available" is now **Cutting Available**.
- **Available and Planned: no empty rows (Dec 2026):** a SKU with 0 available, no Current job and no Next-1/2/3 job is not listed.
- **Count 2 hidden from employees (Dec 2026):** only a super admin sees count 2 in a batch (the Count 2 row, count 1 vs
  count 2, earlier counts) and its log lines (random picks, count 2, "count 1 is final"). Staff and karigars see one
  **Counted** row and a plain COUNT line. The Count page does not explain random count 2 to staff, and a picked count only says
  "🔒 Blocked for review: a different person checks this count".
- **Simple Plan (Projections, 29 Dec 2026):** the Jaipur / Vendor dropdown is gone; the last column (**Plan**, was Source) has only the
  **Plan** button, with two choices:
  - **🏭 Jaipur Factory**: only **Total Qty** → **Save Plan**. No machine or karigar: the quantity shows in the new column **Jaipur** (sheet
    **Jaipur Plans**). Every work order of the SKU made after the plan (Machine Dashboard) uses it up, oldest plan first; a removed job
    gives it back. Hover (or tap) the quantity: planned, given to machines, left, and **change** (0 removes it).
  - **🚚 Vendors**: **🔗 Link Existing PO** (the PO line gives the quantity) or **📄 Create New PO** (quantity and deliver by are in the form).
    Without the PO App connected: a plain vendor order. The new column **Vendors** shows only what is still to come on
    open vendor orders (red = late; it replaced the column Ordered); hover (or tap) for the details: vendor, PO, date, received, due date, PDF, Send, 🔗 PO, and
    received / remove while nothing came (a partly received order is completed in Stock & bills → Orders).
  - **To Plan** (was Suggest) = Needed − (stock + in production + next jobs + planned in Jaipur + on order). Planned pieces also count in
    Cover, the factory's hours, Material Room → Suggest and what the shipment planner shows as coming from the karigars.
  - The filters Jaipur Factory / Other vendors follow where the SKU was planned last, and show SKUs with a plan / open order there too.
    Man minutes per piece are set in the Jaipur factory capacity card.
- **🔗 Existing PO only maps (Projections, Dec 2026):** after choosing the PO, every line of it is listed by product name
  (older POs keep the name in Item # and the HSN in Description; both are shown). Pick the line this SKU is: that quantity is
  already ordered, so the order takes **that line's quantity and rate** and only **🔗 Map to PO** shows. **Nothing is written
  to the PO App** (no line added, no new PDF): the link is kept on the order here (PO App No and the new col 16 'PO Line').
  A line linked to an order (its Ref in the PO App, or mapped here) is greyed out. A SKU not on the PO: use 📄 New PO.
  A mapped order never sends a status to the PO App (Open / Received / Closed), and **remove** on it only removes the order
  and its link (the line is free again); the PO stays as it is in the PO App.
- **Complete short needs Count 1 (Dec 2026):** ending a running job with fewer pieces (Complete short) works like a
  final count, so it needs the **Count 1** permission (and Machine Dashboard); others see "Count 1 staff only".
- **Machine Dashboard table, Next-1/2/3 queue, karigar label no. (Dec 2026):** the table is Machine, Karigar, Job,
  Qty, Start, Due, Next-1, Next-2, Next-3 (no Received or Status; the work order no. shows on hover; idle machines are
  greyed). A machine can have **up to 3 next jobs** waiting (NEXT_MAX), started in the order they were planned
  (Next-1 when the running job ends, then Next-2 …); the machine window lists them with Edit / Remove and "+ Add
  Next-N". Karigars & rates: **Label no.** (the small number label the karigar sticks inside each bag, unique among
  active karigars) and **Machines he runs** (shown only, no effect on the machines given): Karigars sheet columns
  10 "Label No" and 11 "Machines". Shown as a yellow label and ⚙N next to the karigar on the Machine Dashboard.
- **Every Inventory App SKU in the Projections search (Dec 2026):** the search box suggests every Inventory App SKU
  (API projectionSkus). Picking one that is not in the table adds it as a row with 0 needed ("not in planner"), to Plan
  it. It stays after a reload once it is planned.
- **Jaipur for any SKU, with a yellow ⚠ (Projections, Dec 2026):** any SKU can be planned in Jaipur. One not in Items & rates
  yet shows a yellow **⚠** next to its Jaipur quantity; tap it to add the SKU to Items & rates with its standard rate (admins with Items
  & rates; others are told to ask). Until then it cannot be given to a machine. Its BOM is added later in Items & rates: its cutting
  shows the Cutting Room ⚠ and cannot be completed until the BOM has its CR materials.
- **Bill / challan / nothing (Purchase bills, Dec 2026):** both bill forms (raw material and finished goods) ask
  what the goods **came with**: 🧾 Bill (bill no.), 📄 Challan (challan no., bill later) or Without Challan (bill later).
  Challan and Without Challan entries show **⏳ Bill pending** with a **🧾 Add bill no.** button (also a "⏳ Bill pending" tab);
  the challan no. stays on the bill after the bill no. is added. "No bill will come" (in the Add bill no. window)
  stops it showing as pending.
  Stock, prices and the Inventory App work the same with or without a bill no. Bills sheet: new columns 18
  "Challan No" and 19 "No Bill" (YES). Logged as BILL_NO.
- **📅 Old entry (backdated) (Work orders, super admin or the "📅 Old entry (backdated)" staff permission, Dec 2026):** work done before it was entered, **up to 30 days
  back** (not in the future). Karigar → a running work order, or **＋ New work order with an old date** (item, pieces
  given, work order date, optional special rate; else the karigar / standard rate on that date) → optional **count**
  (count date not before the work order date, good, rejected, "Mark the work order completed"). The count is saved
  as a locked batch with that final date: the karigar's **pieces balance and pay** (that pay period) change. It is
  **not** sent to the Inventory App (Inventory = MANUAL, note "Old entry (backdated)"), no raw material is issued or
  taken from the store, and no cutting is used. Refused when that pay period is already approved for the karigar.
  An old work order without a count stays running (its material shows as not given). Logged as OLD_ENTRY.
- **Any SKU in New cutting; Available and Planned (Cutting Room, Dec 2026):** New cutting lists every SKU (the Inventory
  App's SKUs and the Production App's active SKU items). A SKU whose BOM has no cutting-room (CR) material yet is
  marked ⚠ (not in Items & rates / no BOM / no CR material in it): the cutting can still be added, and in the Cutting
  priority it shows a **yellow ⚠ "Update the BOM before completing"**. It cannot be marked Completed until the BOM is
  set (Items & rates → BOM, with CR materials); its materials are then taken from the BOM. Opening stock cuttings
  take any SKU too. **Available and Planned** (was Next jobs & cuttings, here and on the Dashboard) has only SKU,
  Available, **Next-1, Next-2, Next-3**: the SKU's Next jobs in order (date, then ID; "+N more" after 3), each with
  its pieces, work order, karigar and machine; green ✔ = covered by the available cut (after the ones before it),
  amber = partly, red = still to cut. SKUs with any cutting show even without CR materials.
- **Started jobs take their cutting (Dec 2026):** a job takes completed cutting when it starts. When its cutting is
  completed (or entered as opening stock) after the start, the running jobs take it then: oldest first, up to their
  quantity (jobs on hold too, Old entries never). The 5-minute job does the same for anything missed. Column
  **Cut Late** (Work Orders) = the part taken after the start; undoing that cutting gives it back. **Available and
  Planned** has a **Current Jobs** column before Next-1: every started job of the SKU with its pieces, work order, karigar
  and machine; green ✔ = its cutting is deducted, amber / red = "N not deducted" (no completed cutting for it). Logged as CUTTING_USED.
- **Simple New cutting; rolls on completion (Cutting Room, Dec 2026):** New cutting asks only the SKU, the pieces and
  the date (the calculation per CR material is still saved). The rolls / actual cut are entered when the cutting is
  marked **Completed** in the Cutting priority: choosing Completed opens a window with the completed date and, per CR
  material, the rolls (× roll size fills in the amount) or the amount, with the difference; blank = not known.
  ✏️ Edit actual cut (under details) still changes them later.
- **📦 Already cut (opening stock) (Cutting Room → New cutting, Dec 2026):** cut pieces that were already there before
  the app: many SKUs at once (SKU + pieces, an "as of" date, note). Saved as completed cuttings marked Opening
  (Cuttings → column Opening = YES): available for the jobs at once (Next jobs, a job takes them when it starts), and
  they never take fabric from the store. Shown in Completed as "📦 Opening stock"; they can only be removed (not
  undone), and not once a job has used them.
- **Reserved cut pieces (Jan 2027):** completed cutting is kept for the SKU's Next jobs. **Available** (Available and Planned, Cutting Room
  and Dashboard) = what is left after the Current and the Next jobs (the Reserved column was taken out again on 1 Jan 2027). Nothing is deducted until a job starts. Changing or
  removing a Next job frees its pieces; changing or deleting a running job gives its pieces back. A started job always gets the pieces
  that are there: a new job that would take reserved ones says so before it is started.
  A job **finished before its cutting was marked Completed** takes it at that moment, when the cutting was entered by the day the job
  finished (opening stock: the job started after the "as of" day); jobs of before 19 Dec 2026 never. Undoing the cutting gives it back.
- **✏️ Edit a completed cutting (Cutting Room → Completed, super admin only, Jan 2027):** **edit** on a line changes its SKU and / or
  pieces, for opening stock too. Pieces already used by jobs follow: what is now too much is taken off those jobs (Cut Used),
  running ones first, then finished ones, the newest first; more pieces, or the new SKU, go to running jobs still short of cutting.
  **Finished jobs** of the SKU that never took any cutting (the entry had another SKU then) are listed with a tick: ticked ones are
  deducted too, also when nothing else changes. Ticked by itself: started on or after the day of the cutting (never before 19 Dec 2026).
  The jobs' own product, pieces and pay stay. The actual cut entered stays; the calculation follows. Logged as CUTTING_EDIT.
- **✏️ Change a running job's product / quantity (Machine Dashboard → machine, Dec 2026):** a super admin changes
  it at once (with a reason); anyone else (machines / orders staff) sends a request: 🔔 alert, a notice on the
  dashboard and in the machine window, and only a super admin approves or rejects it (the person who asked can
  withdraw it). Raw material follows: quantity up → the extra is given, down → the material of those pieces comes
  back; another product (only before any piece is counted) → all material given for the old product comes back,
  the new product's BOM material is given, its rate is today's karigar / standard rate, cut pieces of the old product
  go back to the Cutting Room. Requests are in the Qty Change Requests sheet (new column New Item). "More pieces" on a
  running job is super admin only too.
- **＋ Add a SKU to the Inventory App (any SKU box, Dec 2026):** typing a SKU that is not in the Inventory App shows
  "＋ Add “…” to the Inventory App" under the list (staff with store or masters). After a confirm it is added there as a
  new single SKU with 0 stock (the Inventory App's `addSku` action, same as its New SKU screen) and picked here. A SKU
  that is already there (any case) is just picked. Logged as INVENTORY_SKU.
- **✏️ Change batch / add work orders (Batches → a locked batch, super admin, Dec 2026):** one line per work order of the
  karigar (or an item without a work order): change good / half made / rejected, remove a line, or **+ Add a work
  order** (open ones, finished ones of the last 90 days; one line each). Each line shows the work order (given, received
  outside this batch, extra) and its amount (pieces × the lot's rate, else the karigar / standard rate); the total shows
  the new amount against the old one. Saving needs a reason; pay is worked out again, the Inventory App gets only the
  difference, old and new counts go to the change log. Not once that pay period is approved for the karigar (undo the
  approval first). The batch view lists the work orders under each item.
- **Mark paid with the amount paid (Payroll, Dec 2026):** after a period is approved, **Mark paid** asks the amount really
  paid (starts at the net). **Less** than the net → the balance is added to the next pay period as **arrears** ("Balance
  of … pay"); **more** → the extra becomes an **advance** (cut per pay period asked, starts at the whole extra), cut from
  the next pay period on. Payroll shows the amount paid and where the difference went; the payslip, WhatsApp statement
  and CSV show the amount paid. Sheet Payroll columns **Paid Amount** and **Carried**.
- **Other deductions & arrears (Advances, Dec 2026):** ➖ **Deduction** (gas cylinder, rent …) or ➕ **Arrears** (money
  still owed to the karigar): karigar, amount, pay period (last, this or later), this period only or every period × 2–12,
  and what it is for. Arrears are added to that period's pay; deductions are taken off before the advance cut, never
  more than there is to pay ("less than due" shows). Shown on the payslip, the karigar's home screen, the WhatsApp
  statement, Payroll (columns Arrears and Deductions) and its CSV. Remove is possible until that period's pay is
  approved. Sheet **Pay Adjustments** (made by itself); every change is in the Change log.
- **Payslip completion dates (Dec 2026):** each line of a payslip (and the karigar's home screen and WhatsApp text) shows
  its **Completed** date, the batch's final count date, before the item; lines are per date, item and rate. On a phone
  the date is under the item. Pay approved before this has no dates and shows as before.
- **Goods counted before an item's first rate** (e.g. counted 16 Dec, the item and its ₹5 rate made on 17 Dec) take that
  first standard rate instead of "No rate".
- **🗑 Delete an item** (Items & rates, super admin): shown on an **inactive** item. It deletes the item for good with
  its rates, BOM, product settings and SKU mappings (the Change log keeps a note). An item used in any work order, count,
  repair, cutting or product order cannot be deleted: it stays inactive.
- **No sideways scrolling on a phone** (Dec 2026): tables that are not inside a scroll box get one by themselves, long
  SKU codes wrap, grids and rows can shrink, and the hidden list behind a searchable dropdown can no longer widen the page.
- **Esc** closes any pop-up (like ×), after first closing an open dropdown.
- **Starting a job** (Machine Dashboard) shows the **raw material to give** with **Confirm & start job** (also for
  "Start now" of a next job and "+ more pieces given"). Each material is **Given** or **Pending**: materials not
  CR-tagged come first, Given = type the quantity (less than needed = partial); **CR-tagged** materials (cut in the
  Cutting Room) are at the bottom with no quantity: Given = all that is needed. Pending or partial material marks the
  machine **red (⚠ Material pending)**; its window lists it (Given / Pending again, **Save given material**). **All the
  raw material must be given before the job's count** ("Give all material first"; the server checks it too).
- **Part count** (machine window): counts the pieces ready now (e.g. 40 of 100); the job stays on the machine with
  "40 of 100 received" and can be part-counted again or finished with **Count & complete** (opens with the rest, 60).
  The "all raw material given" rule applies only to Count & complete.
- **Count from the Machine Dashboard opens at once** (from what the dashboard already has); the batch is made on the
  server meanwhile and Save waits for it only if it is not ready yet.
- **+ more pieces given** (machine window): the running job's quantity goes up and the material for the extra pieces is
  given (shown first, can be changed). The "Gone home" marks are no longer on the Machine Dashboard and no longer hold
  back machine jobs.
- **Cutting Room · To cut** columns: Cutting (SKU + ID), Pieces, CR material, **Calculation** (material per piece ×
  pieces), **Actual cut** (✏️ **Edit actual cut** on each cutting, also completed ones: rolls × roll size, or type the amount), **Difference** (red when more than 2%), and a status picker instead of
  "Cutting completed": **On table** (default), **Planned** (+ date), **Completed** (+ date), **Remove** (asks first; not
  getting cut). Sheet Cuttings gets the column **Planned Date**. **Next jobs & cuttings**: SKU with its CR fabric lines,
  Available, **Planned date** (or "Unplanned"), Next jobs, Status.
- **Count on desktop:** the count needs the phone camera, so Count / Start count show only on a mobile phone; a computer
  shows "📱 Open app on phone". The count's product list shows the **product code first** (TR-2040-Black × 100 · to make
  60 · received 40 (W-0008)); machine cards too.
- **Work orders:** the first column is the product code (with the lot and date under it); "Material for the lot" is a
  tidy list (name · quantity); Cost / piece is gone and the last figure is **Karigar rate × Qty**.
- **Material groups** (sheet Materials, new column **Group**: Fabric, Foam, Kunda …): set in Materials → Edit or in the
  Material Room (🏷 under the name); the same group in another case joins the first spelling. The Material Room has
  group filters (All · each group · No group) and **Opening stock** under each material (staff with "store").
- **Store & bills is now called Stock & bills** (menu and heading).
- **📒 Karigar ledger** (menu; also "Ledger" in Karigars & rates): per karigar and product the pieces **given** (jobs),
  **handed over** (counts, good + rejected), **making now** and the **balance** still with the karigar, the material with
  him, and the history with a running "with karigar". A job finished with fewer pieces leaves a balance (pieces and their
  material). It is settled by: pieces above a later job of the **same product** (counted on that job), or, when he is
  making **another product** now, a **BALANCE** line in the count (Count goods, or + Add work order in the machine's
  count) counted against the old job. A karigar with only a balance can still get a new batch.
- **✔ Complete short** (machine window, staff with "machines"): the karigar gave back fewer pieces (199 of 200) and the rest
  will not come now. With a reason, the job is marked **completed** at what was received (Work orders "1 fewer"), the machine
  is free and the next job starts. No count, photo or material check. The missing pieces stay with the karigar as a
  **balance** in the Karigar ledger, with their material (settled as above). Note and Change log keep the reason.
- **🗑 Delete job** (machine window, super admin only, Dec 2026): for a running job started by mistake. With several SKUs on the
  machine each SKU has its own **Delete job**, and **Delete all N SKUs** removes them together. The window lists what goes
  back: all the raw material given for the job returns to the store and the cut pieces it took return to the Cutting Room; a
  reason is needed. The job leaves every list (its row stays in Work Orders as CANCELLED). Not possible once pieces are
  counted (use Change quantity), while it waits for count 2, or with a change request open. The machine's next job then
  starts by itself. Logged as JOB_DELETED.
- **⏸ Put on hold / wait list** (machine window, staff with "machines"): the karigar has to switch to another product (a
  machine restriction …). With a reason, the job leaves the machine (status **HOLD**, Closed On = on hold since) and keeps
  its quantity, rate and material; what is still to make stays **in production** (Inventory, Projections, material with
  the karigar), not a balance. The machine is free for the other product (or its next job starts). **Work orders → On
  hold** lists the wait list; **▶ Resume** puts the job back on the **same machine with the same karigar**, when that
  machine has no running job. Machine cards show "⏸ On hold".
- **📌 Fixed karigar on a machine** (machine window → Fixed karigar, staff with machinesetup or masters; sheet Machines
  column **Karigar**): every job and next job on that machine goes to him and his helpers (team), and he cannot be put on
  another machine; fixing him to another machine moves him. It ends when he is made inactive.
- **Speed:** the store figures are worked out once per request; the PO App sync no longer slows the Material Room and
  Stock & bills (the page asks for it after showing them and redraws only when a PO changed).
- **Fabric cut leaves the store:** a cutting **on the table** or **completed** (Cutting Room) takes its fabric out of the
  store: the actual cut when entered, else the calculation; Planned and removed cuttings do not (Stock & bills column
  **Cut**). A job then gets cut pieces, so its CR material is taken from the store only for the pieces its cutting does
  not cover (Cut Used × per piece). The Material Room's Reserved (next jobs) counts CR fabric only for the pieces the cut
  pieces on hand do not cover.
- **± Change quantity** of a running machine job (more or fewer pieces given to the karigar): asked in the machine
  window with a reason (not below what is received), shown on the card and the dashboard, and **approved by a different
  person** (a super admin can approve their own; the one who asked can withdraw it). On approval the work order's
  quantity changes and its raw material follows: more → the extra pieces' material is given (store down; cut pieces taken
  when there are some); fewer → what was given beyond the new need comes back (store up, confirmed at once; cut pieces go
  back to the Cutting Room's available cutting). Sheet **Qty Change Requests**; returns are in Material Moves (RETURN)
  and count in the lot cost and the material given for the job.
- **POs from the PO App:** Stock & bills → Orders → **connect** the PO App once (its web-app /exec link + the **API
  Secret** from the PO App's Settings tab; Settings "PO App URL" / "PO App Secret"). Then:
  - Material Room **+ Order** → tick **📄 Also make the PO in the PO App**: the PO App's rate and HSN for that vendor and
    material are used; only what it does not have yet is asked (rate; HSN optional), and then remembered there.
  - **📄 Make PO** (one order, Material Room) or **📄 Create PO** (all of a vendor's orders without a PO, Stock & bills →
    Orders): one PO with the PO App's next PO #; the PDF downloads at once.
  - Every order shows **📄 PO 245 @ ₹rate** (tap = download the PDF again, from the PO App). Fabric bought by the meter
    goes on the PO in m at ₹ / m; anything else in its purchase unit (roll, pack, kg …).
  - **Edited in the PO App** (quantity, rate): the orders change here too (sheet Purchase Orders columns **PO App No** and
    **Rate**), read again at most every 10 minutes and every hour; every change is in the Change log.
  - **Finished goods** too: Projections → **Order** (Place order, Other vendor) has **Expected by** (order date + 7 days,
    editable) and **📄 Also make the PO in the PO App** (rate from the PO App, else the last finished goods bill). Several
    products for one vendor: place them without the tick, then Stock & bills → Orders → **📄 Create PO** (one PO for
    raw material and finished goods orders together; sheet Product Orders columns **PO App No**, **Rate**, **Expected**,
    **Closed Bill**). A retry never makes a second PO.
  - **💬 Send** (after a PO is made, or on any 📄 PO link): the PDF and a short message on WhatsApp, to the vendor's
    WhatsApp number from the PO App's Vendors screen, or to a contact staff pick when it has none.
  - **Status in the PO App:** Open, Part received, Received or Closed, sent from here when a bill fills an order (at most
    once a minute) and with the background job.
  - **Expected by** on every order (raw material too; sheet Purchase Orders column **Expected**), editable from the
    order; late orders show **late N d**. Material Room status shows the order covering a material and its date.
  - **Checks on a saved bill** (raw material and finished goods): items not on any open order of that vendor, more than
    ordered, a rate other than the PO's, and orders still short. The bill is saved; the warning shows after.
  - **Finished goods bills** show the vendor's open finished goods orders: **+ Add to bill**, **Complete with this
    bill**, as for raw material.
  - **Stock & bills → Vendors:** per vendor, open and late orders, on time and short in the last 10, average days to
    deliver, last prices.
  - **Material Room → 💡 Suggest order quantities:** what the projections' Jaipur pieces need (BOM) plus Next jobs,
    minus available and on order, in whole purchase units, with the last vendor; **Order** opens + Order filled in.
- **Orders in Stock & bills:** tab **Orders** lists every open Material Room order by vendor (ordered, received, bills),
  with **✔ Mark complete** and **🧾 Enter bill** (opens a new bill with that vendor and the orders' quantities still to
  come). In a purchase bill, typing the supplier shows that vendor's **open orders**: **+ Add to bill** puts what is
  still to come as a line; **Complete with this bill** (one or several orders) closes them when the bill is saved, also
  when less came (sheet Purchase Orders, new column **Closed Bill**). The bills list shows the orders each bill filled.
- **Material Room columns:** Available, Reserved (next jobs), **On order (to come)** (still to come on open orders) and
  **Projected = Available + On order − Reserved** (red below 0); Base stock and Allocated are removed.
- **Man hours** (Karigars & rates): each karigar has a **team**: mains (count 1 each) and helpers (0.4, 0.5 or 0.6 each;
  "edit" in the Team column). Man hours a month = shift hours × working days × (mains + helpers), e.g. 13 × 26 × (1 + 0.4
  + 0.5 + 0.6) = 845 h; the total of the active karigars is at the top. Shift hours (13) and working days (26) are in
  Settings ("change shift / days"). Sheet Karigars gets the column **Team**.
- **📈 Projections** (menu; permission **projections** to change, reports to view): what the **shipment planner** (Blinkit
  planner) will ship in the next 30 days → what to make in the Jaipur factory or order from a vendor. Nothing is typed or
  uploaded here any more (the old sales uploads and Settings "Projection Days" are no longer used; sheet **Channel
  Sales** is kept as it was).
  - **Where the figures come from:** the planner's **Projections → To ship (new) · All · Month** per our SKU (Blinkit,
    Swiggy, Zepto and its manual plans), plus **Blinkit ROs made but not shipped yet** (the planner counts them as on
    their way, but they are still in our stock). The planner page saves these figures in its sheet tab **Planner
    Production Projection** whenever its Projections or Dashboard are open (when they change, at least every 3 hours);
    this app reads the last save, kept 10 minutes. The 🚚 Shipment planner card shows when it was saved and by whom, and
    warns when the save is over a day old.
  - Connect it once: 🚚 Shipment planner → **connect** → paste the planner's web-app link (/exec; Settings "Blinkit
    Planner URL"). It uses the same shared secret as the Inventory App (the planner's Settings → Travalate Inventory).
  - **SKU mapping:** a planner SKU (its Travalate Inventory name) that is the same as one of ours maps by itself
    (ignoring spaces, dashes and capitals); the others, and Swiggy / Zepto codes not linked in the planner, are listed to
    map; "Mapped channel SKUs" (collapsed) to change one. Sheet **SKU Map**.
  - **Products:** **Needed 30 d** (split per platform + Blinkit ROs not shipped), **a day** (the planner's per day),
    **stock** (Inventory App, latest value), in production, next jobs, **Jaipur** (planned), **Vendors** (still to come), **cover** in days and
    **To Plan**. Filters: All · To reorder · Jaipur Factory ·
    Other vendors.
  - **Plan** per product: see **Simple Plan** above. Sheet **Products** keeps the source (where it was planned last) and the **man
    minutes per piece**. The PO windows:
        - **📄 New PO**: the **PO form**, laid out like the PO: PO # (next) and date, the **vendor** (PO App vendors,
          vendors known only here, or + new) with its details (contact, address, city, phone, WhatsApp, email, GSTIN,
          filled in from the PO App and saved back there), our contact, requisitioner, ship via, F.O.B., terms, the line
          (HSN, rate from the PO App, else the last finished goods bill), tax %, shipping, other, totals, comments.
          **👁 Preview PO** shows the PO exactly as the PO App prints it (nothing saved; ⬇ PDF downloads that preview).
          **✔ Make PO & place order** saves both, downloads the PDF and offers 💬 Send.
        - **🔗 Existing PO**: the vendor's open POs in the PO App; the order is only mapped to one of its lines (see above).
        - **🔗 PO** in the details of an open vendor order without a PO: the same **New PO** form or **Existing PO** for that order.
    "received" / "remove" as before. Sheet **Product Orders**. (Material Room and Stock & bills → Create PO keep the
    quick PO, rate and HSN only.)
  - **Jaipur factory capacity:** man hours a month / a day, hours already planned and when the factory is free; products
    without man minutes are listed.
- **Material Room** (menu; replaces Available Cuttings): every active raw material in two sections, **CR-tagged** and
  **other** materials: Base stock (in the store + allocated), Allocated (given to karigars for running jobs, not made
  into goods yet), Available (in the store), Reserved (what the Next jobs need), Status (OK / Low / Short N / No stock
  entered) and **Orders placed**: several orders per material, each from **+ Order** (pop-up: vendor = a saved supplier or
  **+ Add a new vendor**, order date, quantity in the unit the material is **bought** in (roll, kg … from Materials →
  Price; shown also in its BOM unit) and a note). **Purchase bills fill the orders by themselves**: a bill line of the
  **same vendor** and material, dated on or after the order date, goes to the oldest open order first (an edited bill
  is followed). An order with everything received is completed and leaves the list; **✔ Mark complete** completes it by
  hand when less came (nothing more expected from that vendor); **Remove** (only before anything is received). Each
  section has a **History** (collapsed): completed and removed orders with what was received and the bills. Saving a
  bill shows which orders it filled. Sheet **Purchase Orders**; every change is in the Change log. (The first version's
  sheet "Material Orders" is no longer used.)
- **Cutting Room** (permission "cutting" to enter; staff with reports / machines can see it). In Materials, tap
  **CR** next to a material that is cut in the cutting room (filter "CR"; column Tags). A cutting = an SKU and a
  quantity in **pieces**; its CR materials are listed from the BOM (per piece × pieces). For a CR material bought
  in rolls, type the **number of rolls** (the actual cut): rolls × the usual roll size (from its price), shown with the
  pieces it is enough for and its difference from the calculation. The pieces typed are **never changed** by the rolls. The
  rolls are saved with the cutting. It waits in **To cut**
  until someone taps **Cutting completed** (undo is possible while it is not used; remove while not done). The
  store is not changed by cutting (material still leaves the store with the job). Completed cutting is **used up
  when a job of that SKU starts** (Work Orders column Cut Used). **Next jobs & cutting** (Cutting Room and the
  Dashboard), for SKUs with a CR material: available cutting, running jobs (still to make), Next jobs and the
  status: **OK** (green) when the available cutting covers the Next jobs, **Short N** (red) when it does not.
  - The Dashboard shows a **Machine Dashboard** block (running / waiting for count 2 / late / idle), and
    **In production** shows each karigar and work order (and machine) per SKU.
- **Raw material, issued with the work order:** creating a lot issues its material to the karigar
  automatically (quantity × material per piece, from the item's BOM). It counts as **given at once** (no
  confirmation). Extra material outside a lot can still be issued in **Material issue**, where a **different**
  person confirms it. There are **no returns**.
- **Final count, 2 people:** count 1 with a **photo** of the goods, then count 2 by a **different** person who
  does **not** see count 1 (blind). **Count 2 is final:** the batch is locked with count 2's numbers. If count 1
  was different, that is kept and flagged ("Count 1 differed") but does not block anything.
  - **New batch** lists only karigars with a running work order, one batch at a time: if the karigar already has a
    batch waiting for count 1, that one opens (no second batch). A batch waiting for count 1 (nothing counted yet)
    can be **removed**; a super admin can also remove one waiting for count 2 (a duplicate or a mistake: count 1
    changes no stock or pay). Every removal is in the Change log.
  - **Counted against the work order:** each count line is one of the karigar's open work orders (W-0008 ·
    item · given · received · still to make). No double count: a work order already in a batch waiting for its
    final count cannot be counted in another batch, the same work order twice in one count is refused, and an
    exact repeat of a batch finished in the last 12 hours asks "is it really another delivery?". **More than the
    work order** is saved and marked: Work orders shows "+N extra" (given X, received Y).
  - The item list in a count has **only what that karigar is making now** (items of their open work orders; one
    item = already chosen). No running work order → add one first.
  - The count 1 photo is taken with the **live camera only** (back camera, 🔄 for the front one), on a **mobile
    phone** (best in the Android app). There is no gallery or file picker; on a computer count 1 cannot be saved.
- **Inventory:** on lock, the good pieces of inventory SKUs are added to the **Travalate Inventory App**. The
  note there reads `05-Nov 14:20 | Harshit | +40 (In) | Received From Ramesh (P-0012)`.
- **Parts** (straps, belts …) are paid but not added to the inventory.
- **Rates:** every item has a **standard rate**, entered with the item and paid to every karigar. Each work
  order (**lot**) keeps its rate:
  - Normally the lot gets the standard rate.
  - Rarely, a lot gets a **special rate**, either when it is made or later with **Rate**. That applies to
    that lot only, and the karigar's next lot is back on the standard rate. If **"also for future lots"** is
    ticked, that karigar keeps the rate for later lots of the item, until it is set back to standard
    (Karigars & rates → Rates).
  - When a **standard rate changes**, the app asks where to apply it: **all running lots** on the standard
    rate, **only the running lots you select**, or **only new lots**.
  - The change log keeps every rate change. Pieces in pay periods that are already approved never change.
- **Pay:** counted good pieces × their lot's rate. Goods without a lot use the karigar's own rate, else the
  standard rate. **Rejected pieces are not paid.** Karigars are paid only for what was
  counted. Karigars do not enter hand-overs in the app: staff start each batch in **Count goods → New batch**.
- **Pay period 5th to 4th** (5 Nov – 4 Dec). After it ends, **1 approver** approves each karigar's pay. The
  figures are then frozen. The approver then marks it **paid** with the actual date.
- **Advances:** given with a cut per pay period (Advances tab). At **payroll**, the person who approves pay
  can **raise, lower or zero** each karigar's cut for that month (**Change** under the advance). This only
  works before approving, and later periods keep the normal cut.
- **Production cost per piece:** every material has a **price as bought** and the app converts it to the unit
  the BOM uses (Materials → **Price**):
  - **Roll:** price per roll and its length × width. For example ₹9,000 for 50 m × 1.47 m = 73.5 sq m, so ₹122.45 per sq m.
  - **By weight:** price per kg and the weight of 1 unit. For example chain at ₹600/kg, where 1 inch weighs 1.2 g:
    1 kg = 833.3 inch, so ₹0.72 per inch.
  - **By count:** price per piece or per pack (e.g. kunda ₹250 for 100 = ₹2.50 each), or a price per unit.
  - **Items & rates** shows the **cost per piece** = Σ(material per piece × cost per unit) + labour (standard
    rate), with a breakdown. **Work orders** show each lot's real cost: the material issued for it at the price
    on the day it was issued, plus the lot's rate. A new price does not change earlier lots.
- **Colour on materials:** a material can have a colour; it is shown at the end of the name in brackets:
  Niwar (1.00") + Black → **Niwar (1.00") (Black)**. Colour suggestions appear while typing.
- **Suppliers.** A supplier typed on a purchase bill for the first time is saved (sheet "Suppliers"); from then on it
  shows while typing in the bill's Supplier box (any word, any case; ↑/↓, Enter, Esc). The same name typed in another
  case is saved with the first spelling. **edit** next to a suggestion renames the supplier on every one of its bills
  (renaming to an existing supplier joins the two); the rename is in the Change log.
- **Fabric bought by the running meter.** Price → **Roll, priced per meter**: usual roll length (m), width (for
  information) and the rate per meter. A purchase bill line is then **rolls × length of each roll = meters × ₹/m**
  (20 rolls × 50 m = 1,000 m × ₹141 = ₹1,41,000), the store is in m (≈ rolls), and opening stock is rolls × length.
  A fabric still in sq m has **Change to meters** in its Price window: it shows "now → after" first, then divides
  everything of that material by the width (BOM per piece, opening stock, bills, material given to karigars,
  stock-takes, reorder level) and multiplies ₹ per sq m by it, so every ₹ total (lot costs, bills) stays the same.
  Logged in the Change log.
- **Roll sizes.** On a purchase bill each line has its own roll size (length × width; or the size of a pack / kg),
  filled in with the usual one: change it when these rolls are different. The store gets rolls × that size, and the
  newest bill becomes the material's price with its size. **Opening stock** can be counted roll by roll, one line
  per size (3 rolls × 50 m × 1.47 m + 2 rolls × 45 m × 1.47 m …); the total is worked out and the breakdown is kept
  in the note.
- **Search everywhere.** Every list to choose from (karigar, item, material, unit, pay period…) is a search box:
  type any part of the name, colour or code (every word, any order: "1.5" finds Niwar (1.50") and Velcro (1.50"))
  and every match is listed. ↑/↓ moves and shows the highlighted one in the box, Enter picks it, Esc puts back what was
  typed; a click/tap shows the whole list. Every staff screen with a list has a **🔍 Search this list** box at the top
  (filters as you type; ↑/↓ highlights a row, Enter opens it, Esc clears). **Ctrl+F** (⌘F on Mac) jumps to it from
  anywhere on the screen (on the Change log, to its search box).
- **Copy a BOM** from another item (Items & rates → BOM → Copy from another item), then **Change the colour**
  (e.g. Black → Grey): every material that has a Grey version is swapped; the others are marked to pick by hand.
- **Store & bills:** enter each material's **opening stock** (what is in the store today); after that every
  **purchase bill** adds to it and every issue to a karigar takes from it. Bills can be **edited**. A bill also
  records **bilty / loading / unloading charges**: paid, but not part of any material's price. The newest bill
  sets the material's price. A **reorder level** per material (Materials → Edit) gives a low-stock alert, and a
  new work order warns when the store does not have enough.
- **Several items in one work order:** one karigar, several SKUs at once; each becomes its own lot.
- **Stock-take at the karigar** (Material balance → 📋 Stock-take): count what is with the karigar (blind: the
  expected figure is not shown). Shortages raise an alert; nothing is cut from pay.
- **Alerts** (🔔 in the app's top bar, with the number of new ones): count 1 ≠ final count, material short with a
  karigar, large advance (Settings → *Large Advance Alert*), locked batch changed, stock-take shortage, low store
  stock. Only super admins (the owner) and staff given the **alerts** permission see them; nothing is e-mailed.
- **Profit per item** (selling price, profit and margin %, low margins in red: Settings → *Low Margin %*): only for
  super admins and staff given the **profit** permission.
- **WhatsApp statement** to each karigar from Payroll (pieces, rate, earned, advance cut and balance, net,
  paid date) to the karigar's phone number.
- **Karigar app:** Home (this pay period, work orders, material with them, recent counts, advance left), My work,
  Payslips, **My advances** (each advance, extra given, cut in each pay period, left after, what is cut this period),
  Change PIN. Karigars do not enter hand-overs.
- **Hindi** on the karigar screens: the **हिंदी / English** button on the login page and in the top bar.
- **Material balance:** given − used (good + rejected pieces × material per piece). No wastage allowance. A
  negative balance (more made than the material given, e.g. goods without a lot) or material left with a
  karigar who has no running lot is **flagged**.
- **Locked entries** can only be corrected by a **super admin**, with a reason. Every entry and change is
  in the **Change log**.
- **Logins:** karigars (ID + PIN) see their own work, material, work orders and payslips. Staff see the
  screens their permissions allow.
- Phone layout, desktop layout (side menu, wide tables), payslip print/PDF and WhatsApp, payroll download.

Screens are in `production-app/screenshots/`.

---

## Speed

- **Server:** a copy of every tab (except the Change Log) is kept in the Apps Script cache, so opening a screen reads
  it in one quick call instead of opening 5–13 tabs (about 0.1–0.3 s instead of 1–4 s of sheet reads). Every save
  through the app renews the copy of the tabs it wrote, at once. A cell edited **by hand** in the Google Sheet renews
  that tab at once too (onEdit). Rows inserted / deleted by hand, or changes by other scripts, show within 20 minutes,
  or at once with **Production App → Refresh the app after big changes made here** in the Sheet's menu.
- **Device:** the last screens are kept on the phone / computer (per user, removed at log out), so after a refresh a
  screen shows at once and is updated a moment later. Google's own start-up time for each request (about 1 s) stays.
- **Quick menu taps:** when another screen is opened before the last one has loaded (two or three taps on the menu), the
  late answer of the earlier screen is never drawn over the screen you are on (nor kept as its copy); it is kept for 2
  minutes, so going back to that screen opens it at once.
- **Screens loaded in the background:** after the first screen, the other menu screens are fetched one by one in
  the background (and again a few seconds after a save, at most once a minute), so opening them is instant. An
  answer is used once and only within 2 minutes; one asked for while a save was running is never used.
- **Saves in pop-up windows run in the background:** the window closes at once and "⏳ Saving…" shows at the bottom;
  if the save fails, the window opens again as it was, with the message. Closing the page while saving asks first.
- **Kept ready:** while the app is open, a tiny request every 4 minutes keeps the server from going cold.

## 1. Install (about 15 minutes)

1. Create a **new Google Sheet** (separate from attendance), e.g. "Karigar Production".
   **File → Settings → Time zone** = `(GMT+05:30) India Standard Time`.
2. **Extensions → Apps Script.**
   - Replace `Code.gs` with [`Code.gs`](Code.gs).
   - **+ → HTML**, name it **`Index`**, paste [`Index.html`](Index.html).
   - **Project Settings ⚙ → Time zone** = the same as the Sheet.
3. Select the function **`setup`** → **Run** → allow the permissions (Sheets, Drive, external requests).
   This creates the tabs, a Drive folder for batch photos, an hourly trigger and a first super admin:
   **ID `S001`, PIN `1234`**. Log in and change the PIN at once.
4. In the **Settings** tab fill in:
   - `Inventory App URL`: the Travalate Inventory web app's `/exec` link.
   - `Inventory Secret`: the same value as `SHARED_SECRET` in the Inventory App (the one the Shipment
     Manager uses). Never put it in GitHub.
   - `Pay Period Start Day` is 5 (the 5th to the 4th).
5. **Deploy → New deployment → Web app**, *Execute as: Me*, *Who has access: Anyone* → copy the deployment ID.
6. Share this link (it works in browsers signed into several Google accounts):
   ```
   https://travalateapp.github.io/shipment-scanner/production/?id=YOUR_DEPLOYMENT_ID
   ```
   GitHub Pages publishes `production/index.html`, shrunk from `production-app/Index.html`.
   Copy it again after every change.

### First things to set up in the app
1. **Staff & permissions:** add the people who count, issue material, confirm, approve pay. Permissions:
   count goods, enter material, confirm material, work orders, approve & pay, advances, masters (karigars,
   items, materials, rates), reports. A super admin has everything.
2. **Materials:** add the raw materials (name + the unit the BOM uses; the code is made automatically) (sq m, inch, pcs …) and set each one's
   **Price** (roll / by weight / by count).
3. **Items & rates:** add inventory SKUs (picked from the Inventory App's list) and parts, each with its
   **standard rate**. Set each item's **material per piece (BOM)**.
4. **Karigars & rates:** add karigars (ID + PIN). Set a karigar's own rate only in the rare cases it differs.
5. **Work orders (lots):** the material is issued with each lot. Another person confirms it, then counting can start.

### Automatic deploy (optional)
Same as the attendance app (`.github/workflows/deploy-production-apps-script.yml`). Add the repository
secrets `PRODUCTION_APPS_SCRIPT_ID` and `PRODUCTION_DEPLOYMENT_ID` (`CLASPRC_JSON` is shared with the
attendance app). After that, every merge to `main` that changes `production-app/Code.gs` or `Index.html`
updates the web app (same link).

### Android app (APK)
GitHub → **Actions → Build Android APK → Run workflow** → **Which app: production** → paste the production
link. The APK (`Production.apk`) is attached to a release tagged `production-apk-v1.N`. It installs **next to**
the attendance app (its own package `com.travalate.production`) and updates itself from those releases.

---

## 2. Inventory App changes (Travalate Inventory Code.gs)

Four small changes. Nothing else in the Inventory App changes.

**a) Paste** the whole of [`inventory-app-addon.gs`](inventory-app-addon.gs) at the end of the Inventory
App's `Code.gs`.

**b) In `doPost`**, add two actions just before the `getStockSnapshot` line:
```js
    } else if (body.action === "productionIn") {
      result = productionInToInventory(body.batchId, body.items || {}, body.date, body.employee, body.comment);
    } else if (body.action === "setInProduction") {
      result = setInProduction(body.items || {});
    } else if (body.action === "getStockSnapshot") {
```

**c) In `getInventorySnapshot()`**, add `inProduction` to both `return { success: true, … }` lines:
```js
      return { success: true, monthLabel, dates: [], rows: [], inProduction: getInProductionMap_() };
    ...
    return { success: true, monthLabel, dates, rows, inProduction: getInProductionMap_() };
```

**d) Snapshot page (`InventoryForm.html`):** shows the number small and grey in the bottom-left corner of the
latest date's cell (the hover text also says "In production with karigars: N").

1. In the `<style>`, right after the line `.snapshot-table tbody tr:nth-child(even) td.has-in { background: #b3ddc0; }`, add:
   ```css
   .snapshot-table td.has-prod { position: relative; padding-left: 24px; }
   .snapshot-table td .in-prod {
     position: absolute; left: 4px; bottom: 2px; line-height: 1;
     font-size: 0.62em; font-weight: 700; color: #6b7280; pointer-events: none;
   }
   ```
2. In `renderInventorySnapshot_`, right after `const dates = colOrder.map(i => result.dates[i]);`, add:
   ```js
   const inProduction = result.inProduction || {};
   const latestIdx = result.dates.length - 1;
   ```
3. In the same function, replace the two lines `const titleAttr = …` and `return \`<td class=…\`;` with:
   ```js
   const prodQty = origIdx === latestIdx ? Number(inProduction[String(row.sku).trim().toUpperCase()]) || 0 : 0;
   if (prodQty) classes.push("has-prod");
   const tip = (hasNote ? note : "") + (prodQty ? (hasNote ? "\n" : "") + "In production with karigars: " + prodQty : "");
   const titleAttr = tip ? ` title="${escapeHtml_(tip)}"` : "";
   const prodHtml = prodQty ? `<span class="in-prod">${prodQty}</span>` : "";
   return `<td class="${classes.join(" ")}" tabindex="-1" data-sku="${escapeHtml_(row.sku)}" data-date="${escapeHtml_(dates[i])}"${titleAttr}>${prodHtml}${v === "" || v === null || v === undefined ? "" : v}</td>`;
   ```

Then **Deploy → Manage deployments → Edit → New version** in the Inventory App (same link).

How it works:
- `productionIn` keeps a ledger per batch (`Production_Sync_Log`, hidden). Sending a batch again only adds
  the difference: a retry never adds stock twice, and a super-admin correction from 40 to 42 adds +2.
  Combo SKUs and SKUs not in Master_SKU are skipped, and the batch shows "Not in inventory yet" in the
  production app.
- `setInProduction` keeps the in-production quantity per SKU (`In_Production`, hidden). The production app
  sends it after every work order change and every locked batch, and every hour.
- If the Inventory App can't be reached, the batch stays locked and shows **Not in inventory yet**. It is
  retried every hour and with the **Send to inventory again** button.

---

## 3. Sheet tabs

| Tab | What it holds |
|---|---|
| Settings | Company, currency, pay period start day, Inventory App link and secret |
| Karigars / Staff | IDs, names, PINs (hashed after the first login), staff roles and permissions |
| Items | Code, type **SKU** (inventory) or **PART** |
| Rates | Standard rates (Karigar ID `*`) and karigars' own rates for future lots (`STD` = back to standard). History: a new row per change |
| Materials / BOM | Raw materials with their price as bought and conversion, and the material per piece of each item |
| Material Prices | Every price change of a material (history) |
| Work Orders | The lots: what each karigar is making, and the lot's rate (standard / karigar / special) |
| Material Moves | Material issued (per lot, or extra) with who entered, who confirmed and the cost per unit on the day |
| Batches | (old hand-over claim), count 1 (+photo), count 2 (final), status, final date, inventory status |
| Batch Lines | Locked counts per item and work order (what pay and the material balance use) |
| Advances / Advance Periods | Advances and the full / partial / skipped cut per pay period |
| Payroll | Approved and paid periods with the frozen figures |
| Change Log | Every entry and change: who, when, what |

Do not edit locked data in the Sheet by hand. Use the app, so that the change log stays complete.

## Cuttings from the Daily Task Sheet

The Daily Task Sheet's Whiteboard can add Cutting Room lines (`/` SKU + pieces). It calls `doPost` with
`{dt: 1, secret, action}`; `action: 'skus'` lists SKUs and `action: 'addCuttings'` adds TODO cuttings, last in
priority. `inventorySkus` and `vendorOrders` (a SKU's orders from Projections, with vendor, due date and pieces received, without rates) only read, for its PO tracker. The call is refused unless the **Daily Task Secret** row in Settings matches the secret saved in the
Daily Task Sheet's Admin → Production app. Never put the real secret in this repo.
