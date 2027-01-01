/* =====================================================================
 *  KARIGAR PRODUCTION APP — Google Apps Script
 *
 *  Karigars make goods (inventory SKUs and parts such as straps / belts).
 *  Raw material is issued automatically with each work order (a second person confirms the hand-over), finished goods are counted
 *  (2 people, blind, with a photo), counted batches are locked and the
 *  inventory SKUs are added to the Travalate Inventory App. The second count is final. Karigars are
 *  paid for counted good pieces at their own rate per item, for the pay
 *  period 5th to 4th, minus advance instalments (full or partial).
 *  1 person approves each payment.
 *
 *  Setup: see production-app/README.md.
 * ===================================================================== */

const SERVER_VERSION = 1;

const SHEET = {
  SETTINGS: 'Settings',
  KARIGARS: 'Karigars',
  STAFF: 'Staff',
  ITEMS: 'Items',
  RATES: 'Rates',
  MATERIALS: 'Materials',
  PRICES: 'Material Prices',
  BOM: 'BOM',
  ORDERS: 'Work Orders',
  MOVES: 'Material Moves',
  BATCHES: 'Batches',
  LINES: 'Batch Lines',
  ADVANCES: 'Advances',
  ADV_PERIODS: 'Advance Periods',
  PAY: 'Payroll',
  PAY_ADJ: 'Pay Adjustments',
  LOG: 'Change Log',
  STORE: 'Store Stock',
  BILLS: 'Purchase Bills',
  TAKES: 'Stock Takes',
  ALERTS: 'Alerts',
  SUPPLIERS: 'Suppliers',
  MACHINES: 'Machines',
  CUTTINGS: 'Cuttings',
  MAT_ORDERS: 'Material Orders',
  PORDERS: 'Purchase Orders',
  CH_SALES: 'Channel Sales',
  SKU_MAP: 'SKU Map',
  PRODUCTS: 'Products',
  PROD_ORDERS: 'Product Orders',
  JP_PLANS: 'Jaipur Plans',
  QTY_REQS: 'Qty Change Requests',
  REPAIRS: 'Repairs',
};

const HEADERS = {};
HEADERS[SHEET.SETTINGS] = ['Setting', 'Value', 'Notes'];
// Gone Home = the day a karigar went home (empty = present): no new machine job and their next job waits. Active = No is
// for a karigar who left (cannot log in, not in the lists).
// Team = the karigar's team for man hours: {"main":1,"helpers":[0.5,0.4]} (a main counts 1, a helper 0.4 / 0.5 / 0.6).
HEADERS[SHEET.KARIGARS] = ['ID', 'Name', 'Phone', 'PIN', 'Active', 'Joined', 'Note', 'Gone Home', 'Team', 'Label No', 'Machines'];
// Label No: the small number label the karigar sticks inside each bag. Machines: how many machines he runs (shown only;
// it does not change the machines he is given). Dec 2026.
HEADERS[SHEET.STAFF] = ['ID', 'Name', 'Phone', 'PIN', 'Role', 'Permissions', 'Active'];
HEADERS[SHEET.ITEMS] = ['Code', 'Name', 'Type', 'Active', 'Selling Price'];
// Karigar ID * = the STANDARD rate (all karigars). A karigar ID = that karigar's own rate for future lots; Rate STD = back to standard.
HEADERS[SHEET.RATES] = ['Karigar ID', 'Item Code', 'Rate', 'From Date', 'Set By', 'Set At', 'Note'];
// Unit = the unit the BOM uses (sq m, inch, pcs …). The price is entered as bought (a roll, a kg, a pack) with how many
// units one purchase gives: cost per unit = Purchase Price ÷ Units Per Purchase.
HEADERS[SHEET.MATERIALS] = ['Code', 'Name', 'Unit', 'Active', 'Purchase Type', 'Purchase Unit', 'Purchase Price', 'Units Per Purchase',
  'Conversion', 'Price Date', 'Color', 'Reorder Level', 'Check', 'Tags', 'Group'];
// Group: e.g. Fabric, Foam, Kunda … (filters in the Material Room).
HEADERS[SHEET.PRICES] = ['Material Code', 'Date', 'Purchase Type', 'Purchase Unit', 'Purchase Price', 'Units Per Purchase', 'Conversion',
  'Cost Per Unit', 'Set By', 'Set At', 'Note'];
HEADERS[SHEET.BOM] = ['Item Code', 'Material Code', 'Qty Per Piece'];
HEADERS[SHEET.ORDERS] = ['ID', 'Date', 'Karigar ID', 'Item Code', 'Qty', 'Status', 'Note', 'By', 'At', 'Rate', 'Rate Source', 'Closed On',
  'Machine', 'Target Date', 'Off Machine', 'Cut Used', 'Cut Late'];
// Cut Late: how many of Cut Used a job took after it had started (its cutting was completed later).
// Cutting Room: cuttings of an SKU in pieces; its CR-tagged materials (BOM × pieces) are listed. Status TODO → DONE
// (cutting completed) or CANCELLED. Completed cutting is used up when a job of that SKU starts, or by the
// jobs already running when the cutting is completed later ('Cut Used').
// Status: DRAFT (new, Dec 2026: no fabric taken yet) → TODAY (cutting today) / TODO (on the table) / PLANNED (Planned Date)
// → DONE (completed on 'Done At'), or CANCELLED (removed: not cut). Fabric is taken from the store at TODAY, TODO and DONE.
// Part of a cutting can be cut: it is split (the rest stays as it was, a new C- row).
HEADERS[SHEET.CUTTINGS] = ['ID', 'Date', 'Item Code', 'Qty', 'Materials', 'Status', 'Note', 'By', 'At', 'Done By', 'Done At', 'Planned Date', 'Priority', 'Opening'];
// Material Room: an order placed with a supplier for a material (date + quantity). The newest row of a material counts;
// Status CLEARED = no order now.
HEADERS[SHEET.MAT_ORDERS] = ['Material Code', 'Status', 'Order Date', 'Qty', 'By', 'At']; // first version: no longer used
// Material Room orders (several per material): Qty in the purchase unit (roll, kg …), Units = in the BOM unit (Qty × units per
// purchase). Purchase bills of the SAME supplier and material, dated on/after the order date, fill the oldest open orders
// first; an order is completed when it has all its units, or by hand (CLOSED, even with less). CANCELLED = removed.
// Closed Bill = the purchase bill it was marked complete with (Stock & bills → bill → "complete with this bill").
// PO App No / Rate = the PO made for it in the PO App (its PDF) and the rate on that PO.
// Expected (14 Dec) = the date the vendor should deliver by (order date + 7 days unless changed): late after it.
HEADERS[SHEET.PORDERS] = ['ID', 'Material Code', 'Supplier', 'Order Date', 'Qty', 'Purchase Unit', 'Units', 'Status', 'Note', 'By', 'At',
  'Closed By', 'Closed At', 'Closed Bill', 'PO App No', 'Rate', 'Expected'];
// Projections: the last upload of each sales channel (sales of the period, per channel SKU), the channel SKU → our SKU
// mapping, each product's source (JAIPUR = made in the Jaipur factory = an item of this app; VENDOR = bought) and man
// minutes per piece, and the orders of finished products placed with other vendors.
HEADERS[SHEET.CH_SALES] = ['Channel', 'Channel SKU', 'Name', 'Qty', 'From', 'To', 'Upload ID', 'File', 'By', 'At'];
HEADERS[SHEET.SKU_MAP] = ['Channel', 'Channel SKU', 'SKU', 'By', 'At'];
HEADERS[SHEET.PRODUCTS] = ['SKU', 'Source', 'Man Minutes', 'Note', 'By', 'At'];
// Finished goods orders (14 Dec): filled by finished goods bills of the same vendor and SKU like the raw material orders
// (oldest first); RECEIVED by hand = completed (with what came). PO App No / Rate / Expected / Closed Bill as above.
HEADERS[SHEET.PROD_ORDERS] = ['ID', 'SKU', 'Vendor', 'Order Date', 'Qty', 'Status', 'Note', 'By', 'At', 'Closed By', 'Closed At',
  'PO App No', 'Rate', 'Expected', 'Closed Bill', 'PO Line'];
// Pieces planned in the Jaipur factory without a machine (Projections → Plan). Type ADD = that many more, SET = what is
// left was changed to Qty. After Order = the last work order number then: later work orders of the SKU use up the plan.
HEADERS[SHEET.JP_PLANS] = ['ID', 'SKU', 'Type', 'Qty', 'After Order', 'By', 'At'];
// A running job's quantity changed (more / fewer pieces given): requested, approved by a different person, then applied.
HEADERS[SHEET.QTY_REQS] = ['ID', 'Work Order', 'Karigar ID', 'Item Code', 'Old Qty', 'New Qty', 'Reason', 'Status', 'By', 'At', 'Decided By', 'Decided At', 'New Item'];
// Machines (M1, M2 …): a work order on a machine has its ID in 'Machine'. 'Off Machine' = when 'Complete job' (count 1)
// freed the machine; the work order is then marked completed at its final count, even with fewer pieces.
// Karigar = the karigar fixed to the machine (with his team of helpers, Karigars & rates) while he is active.
HEADERS[SHEET.MACHINES] = ['ID', 'Name', 'Active', 'Added By', 'At', 'Karigar'];
HEADERS[SHEET.MOVES] = ['ID', 'Date', 'Type', 'Karigar ID', 'Material Code', 'Qty', 'Note', 'Entered By', 'Entered At',
  'Status', 'Confirmed By', 'Confirmed At', 'Work Order', 'Unit Cost'];
HEADERS[SHEET.BATCHES] = ['ID', 'Karigar ID', 'Status', 'Created At', 'Claim', 'Count 1 By', 'Count 1 At', 'Count 1', 'Photo',
  'Count 2 By', 'Count 2 At', 'Count 2', 'Final Date', 'Inventory', 'Inventory Note', 'Earlier Counts', 'Note'];
// Half Made = pieces the karigar handed back unfinished at the count: taken back by the factory (not left with the
// karigar), not paid, not added to the inventory. They are held on the half made ledger (Repairs screen).
HEADERS[SHEET.LINES] = ['Batch ID', 'Karigar ID', 'Karigar', 'Final Date', 'Item Code', 'Type', 'Good', 'Rejected', 'Work Order', 'Half Made'];
// Repairs, found after the count (often days later), and rejections. Type: KARIGAR (given back to the karigar, due in 5 days),
// VENDOR (bought-in stock, with the vendor repair person), PRINTING, REJECTED (out of stock for good), HALF (half made pieces
// of a count, finished: Ref = Batch|Work Order|Item). Logging takes the pieces out of the Inventory App (Stock Out); Done puts
// the good ones back (Stock In). Stock Out / Stock In: DONE, PENDING (retried every 5 minutes) or NONE. No pay either way.
HEADERS[SHEET.REPAIRS] = ['ID', 'Date', 'Type', 'Item Code', 'Qty', 'Karigar ID', 'From', 'Due', 'Status', 'By', 'At', 'Done At', 'Done By',
  'Good', 'Bad', 'Ref', 'Stock Out', 'Stock In', 'Note'];
HEADERS[SHEET.ADVANCES] = ['ID', 'Karigar ID', 'Name', 'Date Given', 'Amount', 'Per Period', 'Start Period', 'Status', 'Note',
  'By', 'At', 'Top-ups'];
HEADERS[SHEET.ADV_PERIODS] = ['Advance ID', 'Karigar ID', 'Period', 'Amount', 'Note', 'By', 'At'];
// Other deductions (gas, rent …) and arrears (money still owed to the karigar), per pay period (Dec 2026).
// Type DEDUCT / ARREAR; Status ACTIVE / REMOVED.
HEADERS[SHEET.PAY_ADJ] = ['ID', 'Karigar ID', 'Name', 'Type', 'Amount', 'Period', 'Note', 'By', 'At', 'Status', 'Removed By'];
// Paid Amount (Dec 2026): what was really paid (blank = the net). Carried: where the difference went (arrears for the
// next pay period when less was paid, an advance when more was paid).
HEADERS[SHEET.PAY] = ['Period', 'Karigar ID', 'Name', 'Earned', 'Advance', 'Net', 'Status', 'Approved By', 'Approved At',
  'Paid Date', 'Paid By', 'Details', 'Paid Amount', 'Carried'];
HEADERS[SHEET.LOG] = ['At', 'By', 'Action', 'Ref', 'Details'];
// Store: the opening stock of each material (the stock you had before purchase bills were entered).
HEADERS[SHEET.STORE] = ['Material Code', 'Opening Qty', 'Date', 'Note', 'By', 'At'];
// Purchase bills: Lines = [{ material, qty (bought, in its purchase unit), price (per purchase unit), units (BOM units), amount }].
// Category (14 Dec): blank / RM = raw material (as before); FG = finished goods bought ready (Lines = [{ sku, qty, price, amount }]),
// added to the Inventory App, never to the raw material store. Inventory = DONE / PENDING / SKIPPED for FG bills.
HEADERS[SHEET.BILLS] = ['ID', 'Date', 'Supplier', 'Bill No', 'Lines', 'Items Total', 'Charges', 'Charges Note', 'Total', 'Note', 'By', 'At', 'Edited', 'Category', 'Inventory', 'WhatsApp Sent', 'Excess / Short', 'Challan No', 'No Bill'];
HEADERS[SHEET.TAKES] = ['ID', 'Date', 'Karigar ID', 'Material Code', 'Expected', 'Counted', 'Difference', 'Note', 'By', 'At'];
HEADERS[SHEET.ALERTS] = ['ID', 'At', 'Type', 'Text', 'Ref'];
// A supplier is saved the first time a bill uses it; renaming one also renames it on all its bills.
HEADERS[SHEET.SUPPLIERS] = ['Name', 'Added By', 'Added At', 'Renamed'];

const DEFAULT_SETTINGS = [
  ['Company', 'Travalate', 'Shown on the login screen and payslips'],
  ['Currency', '₹', ''],
  ['Pay Period Start Day', 5, 'Work counted from this day of the month to the day before it next month (5 → 5th to 4th)'],
  ['Inventory App URL', '', 'The Travalate Inventory web app /exec link'],
  ['Inventory Secret', '', 'Same as SHARED_SECRET in the Inventory App'],
  ['Stay Logged In (days)', 60, ''],
  ['Photo Folder ID', '', 'Filled in by setup'],
  ['Inventory Last Sync', '', 'Filled in by the app'],
  ['Units', '', 'Extra units for materials, added by a super admin (comma-separated)'],
  ['Large Advance Alert', 10000, 'An alert is sent when one advance (or a top-up) is this amount or more'],
  ['Low Margin %', 20, 'Items whose profit margin is below this are marked'],
  ['Next Job Starts At', 'Count 2', 'Machine Dashboard: a machine\'s next job starts at Count 2 (default) or Count 1 of the job before'],
  ['Shift Hours', 13, 'Man hours: hours in one shift'],
  ['Working Days', 26, 'Man hours: working days in a month'],
  ['Blinkit Planner URL', '', 'Projections: the shipment planner web-app link (/exec); the projections come from it'],
  ['PO App URL', '', 'Material Room orders as POs in the PO App (its web-app /exec link)'],
  ['PO App Secret', '', 'Same as the PO App\'s Settings → API Secret. Never put it in GitHub'],
  ['Daily Task Secret', '', 'Same secret as the Daily Task Sheet\'s Admin → Production app (its whiteboard sends cuttings here). Never put it in GitHub'],
  ['Projection Days', 30, 'No longer used: the projections are the shipment planner\'s next 30 days'],
  ['Count 2', 'Paused', 'Paused = count 1 is the final count (the job is completed at count 1). On = a second, blind count. Random = one count out of every 5th to 7th gets a count 2. Super admins switch it in Staff & permissions'],
  ['Vendor Repair Person', 'Mehrun Nisa', 'Who repairs bought-in (vendor) stock: shown on vendor repairs and in the Inventory App'],
];

/* Permissions a super admin can give to staff. */
const PERMS = {
  count: 'Count 1: start a batch and do the first count (with photo)',
  count2: 'Count 2: the second, final count (a different person, blind)',
  issue: 'Enter material issues and returns',
  confirm: 'Confirm material issues and returns',
  orders: 'Work orders',
  approve: 'Approve and pay karigars',
  advances: 'Give advances and set deductions',
  masters: 'Karigars, items, materials, rates',
  reports: 'Dashboard, batches, material balance, payroll (view)',
  store: 'Raw material store: opening stock and purchase bills',
  alerts: 'Receive alerts (counts differ, material short, big advances …)',
  profit: 'See selling prices and profit per item',
  machines: 'Machine Dashboard: start jobs on machines, plan next jobs',
  cutting: 'Cutting Room: enter cuttings and mark them completed',
  machinesetup: 'Add, rename and remove machines; when the next job starts',
  projections: 'Projections: upload channel sales, map SKUs, plan products in Jaipur, order from vendors',
  oldentry: '📅 Old entry (backdated): work orders and counts up to 30 days back (pay changes, no inventory change)',
};

/* ------------------------------------------------------------------ */
/* Web app                                                             */
/* ------------------------------------------------------------------ */

function doGet(e) {
  if (e && e.parameter && e.parameter.ping) {
    return ContentService.createTextOutput(JSON.stringify({ ok: true, app: 'production' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle(getSettings_().company + ' – Production')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

const API_FUNCTIONS = {
  maintStatus, maintImage, publicInfo, login, logout, changePin, getHome,
  myWork, myPayslip, myAdvances,
  adminDashboard, alertList, alertsSeen, storeView, setOpeningStock, saveBill, renameSupplier, stockTake, saveSellingPrice, saveOrders,
  countQueue, startBatch, cancelBatch, saveCount, batchList, batchDetail, batchPhoto, retryInventory,
  correctBatch, moveList, saveMove, decideMove, confirmLot, materialBalance, orderList, saveOrder, setOrderStatus,
  machineView, saveNextOrder, startNextOrder, removeNextOrder, setOrderTarget, machineSave, machineRemove, machineSetting, setKarigarAway,
  addOrderQty, giveOrderMaterial, setCount2, requestQtyChange, decideQtyChange, setCuttingPriority, saveOpeningCuttings, saveOldEntry, setBillNo, projectionSkus, karigarLedger, setMachineKarigar, poAppSync,
  completeShort, holdJob, resumeJob, deleteJobs, saveFgBill, fgBillsOn, fgBillsSent, fgBillAdjust, fgSkuList, repairView, saveRepair, repairDone, halfMadeDone, countedJobs,
  cuttingView, saveCutting, setCuttingStatus, setCuttingActual, editCutting, materialRoom, placeOrder, completeOrder, removeOrder, setMaterialGroup, setKarigarTeam, setManHourSettings, poAppLink, poAppPrefill, createPoForOrders, poAppPdf,
  projectionView, uploadSales, mapSku, setBlinkitLink, setProduct, planJaipur, productOrder, closeProductOrder, setProjectionDays, setMaterialTag,
  payroll, payslip, setPayAdvance, approvePay, unapprovePay, markPaid, advances, saveAdvance, topUpAdvance, setAdvancePeriod,
  setAdvanceStatus, saveAdjustment, removeAdjustment, karigarList, saveKarigar, resetPin, rateList, saveRate, saveStandardRate, setOrderRate, itemList, saveItem, deleteItem, inventorySkus,
  materialList, addUnit, saveMaterial, setMaterialPrice, changeToMeters, setMaterialCheck, saveBom, staffList, saveStaff, changeLog,
  poAppShare, setOrderExpected, vendorReport, materialSuggest, addInventorySku, planProduct, poFormData, poPreview, vendorPos, linkOrderPo,
};

function doPost(e) {
  let json, rid = '';
  Object.keys(TOUCHED).forEach(k => { delete TOUCHED[k]; }); CACHE_VERS = null; // a new request
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    rid = /^[\w-]{8,64}$/.test(String(req.rid || '')) ? 'rid_' + req.rid : '';
    const done = rid ? cGet_(rid) : null;
    if (done) return ContentService.createTextOutput(done).setMimeType(ContentService.MimeType.JSON);
    // req.dt: a call from the Daily Task Sheet's server (checked with the Daily Task Secret), not from a phone.
    const fn = req.dt ? dailyTaskApi_ : Object.prototype.hasOwnProperty.call(API_FUNCTIONS, req.fn) ? API_FUNCTIONS[req.fn] : null;
    if (!fn) throw new Error('Unknown action.');
    const result = req.dt ? dailyTaskApi_(req) : fn.apply(null, Array.isArray(req.args) ? req.args : []);
    json = JSON.stringify({ ok: true, result: result === undefined ? null : result, sv: SERVER_VERSION });
  } catch (err) {
    const msg = String((err && err.message) || err);
    // Google's own storage / service timeouts: the app retries by itself (never "logged out")
    json = JSON.stringify({ ok: false, error: /DEADLINE_EXCEEDED|reading from storage|Service invoked too many times|Service Spreadsheets timed out|STORAGE_BUSY/i.test(msg) ? 'STORAGE_BUSY' : msg });
  }
  touchedDone_();
  if (rid && json.length < 95000 && json.indexOf('{"ok":true') === 0) { // only answers that worked (a retry asks again)
    cPut_(rid, json, 600);
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/** google.script.run entry (page opened from the /exec link): same functions, same answer shape. */
function api(fnName, args) {
  const r = doPost({ postData: { contents: JSON.stringify({ fn: fnName, args: args || [] }) } });
  return r.getContent();
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Production App')
    .addItem('Run setup / repair sheets', 'setup')
    .addItem('Send stock to the Inventory App now', 'syncInventory')
    .addItem('Refresh the app after big changes made here', 'clearCache')
    .addToUi();
}

/** Creates the tabs, headers and default settings, the photo folder and the daily trigger. Safe to run again. */
function setup() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(HEADERS).forEach(name => {
    const sh = sheetOrCreate_(name);
    ensureHeaders_(sh, HEADERS[name]);
  });
  const set = ss.getSheetByName(SHEET.SETTINGS);
  const have = set.getLastRow() > 1 ? set.getRange(2, 1, set.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
  DEFAULT_SETTINGS.forEach(r => { if (have.indexOf(r[0]) < 0) set.appendRow(r); });
  forget_('settings');
  const s = getSettings_();
  if (!s.photoFolder) {
    const f = DriveApp.createFolder(s.company + ' – Production batch photos');
    setSetting_('Photo Folder ID', f.getId());
  }
  // A first super admin so someone can log in (PIN 1234: change it after the first login).
  if (readStaff_().length === 0) {
    sheet_(SHEET.STAFF).appendRow(['S001', 'Owner', '', '1234', 'SUPER', '', true]);
    forget_('staff');
  }
  ['Karigars', 'Staff'].forEach(n => { try { ss.getSheetByName(n).getRange('D:D').setNumberFormat('@'); } catch (e) { /* ignore */ } });
  ensureSyncTrigger_();
  clearCache();
  return 'Setup done';
}

/* ------------------------------------------------------------------ */
/* Login & sessions                                                    */
/* ------------------------------------------------------------------ */

function publicInfo() {
  const s = getSettings_();
  return { company: s.company, sv: SERVER_VERSION };
}

/** Karigars and staff log in with their ID + PIN. IDs are unique across both lists. */
function login(id, pin) {
  id = String(id || '').trim().toUpperCase();
  pin = String(pin || '').trim();
  if (!id || !pin) throw new Error('Enter your ID and PIN.');
  const failKey = 'fail_' + id;
  const fails = Number(cGet_(failKey) || 0);
  if (fails >= 5) throw new Error('Too many wrong attempts. Try again after 15 minutes.');
  const user = findUser_(id);
  if (!user || !user.active || !verifyPin_(user.pin, pin)) {
    cPut_(failKey, String(fails + 1), 900);
    throw new Error('Wrong ID or PIN.');
  }
  cDel_(failKey);
  maintStop_(user.id === MAINT_USER);
  if (!isHashed_(user.pin)) writePin_(user, pin);
  const token = Utilities.getUuid();
  saveSession_(token, user.kind + ':' + user.id);
  return { token: token, profile: profile_(user) };
}

function logout(token) {
  if (token) {
    cDel_('tok_' + token);
    pDel_('tok_' + token);
  }
  return true;
}

function changePin(token, oldPin, newPin) {
  const user = auth_(token);
  if (!verifyPin_(user.pin, String(oldPin || ''))) throw new Error('The current PIN is wrong.');
  if (!/^\d{4,8}$/.test(String(newPin || ''))) throw new Error('The new PIN must be 4 to 8 digits.');
  writePin_(user, String(newPin));
  log_(user, 'CHANGE_PIN', user.id, 'Changed own PIN');
  return true;
}

function profile_(u) {
  return {
    id: u.id, name: u.name, kind: u.kind, role: u.role || '', perms: u.kind === 'S' ? permsOf_(u) : [],
    company: getSettings_().company, currency: getSettings_().currency, permNames: PERMS, count2: getSettings_().count2,
  };
}

function saveSession_(token, who) {
  const days = Number(getSettings_().sessionDays) || 0;
  if (!cPut_('tok_' + token, who, 21600) && !(days > 0)) throw new Error('STORAGE_BUSY');
  if (days > 0 && !pSet_('tok_' + token, JSON.stringify({ w: who, x: Date.now() + days * 86400000 })) && !cGet_('tok_' + token)) throw new Error('STORAGE_BUSY');
}

function sessionWho_(token) {
  if (!token) return null;
  const c = cGetB_('tok_' + token);
  if (c && c !== BUSY) return c;
  const pv = pGetB_('tok_' + token);
  if (pv === BUSY) throw new Error('STORAGE_BUSY'); // Google's storage timed out: not "logged out"
  let v = null;
  try { v = JSON.parse(pv || 'null'); } catch (e) { v = null; }
  if (!v && c === BUSY) throw new Error('STORAGE_BUSY');
  if (!v || !v.w || !(v.x > Date.now())) return null;
  cPut_('tok_' + token, v.w, 21600);
  return v.w;
}

/** The logged-in karigar or staff member, or an error asking to log in again. */
function auth_(token) {
  const who = sessionWho_(token);
  if (!who) throw new Error('SESSION_EXPIRED');
  const kind = who.slice(0, 1), id = who.slice(2);
  const u = kind === 'K' ? readKarigars_().filter(k => k.id === id)[0] : readStaff_().filter(s => s.id === id)[0];
  if (!u || !u.active) throw new Error('SESSION_EXPIRED');
  maintStop_(u.id === MAINT_USER);
  return u;
}

function authKarigar_(token) {
  const u = auth_(token);
  if (u.kind !== 'K') throw new Error('Only for karigars.');
  return u;
}

/** Staff with the permission (any of several, separated by |). Super admins have every permission. */
function authStaff_(token, perm) {
  const u = auth_(token);
  if (u.kind !== 'S') throw new Error('Not allowed.');
  if (!perm || u.role === 'SUPER') return u;
  const mine = permsOf_(u);
  if (!String(perm).split('|').some(p => mine.indexOf(p) >= 0)) throw new Error('You do not have permission for this.');
  return u;
}

function permsOf_(u) {
  if (u.role === 'SUPER') return Object.keys(PERMS).concat(['super']);
  const list = String(u.permissions || '').split(',').map(x => x.trim()).filter(x => PERMS[x]);
  // Count 1 and count 2 were one permission until 14 Dec: until the one-time split has run, count also gives count 2.
  if (list.indexOf('count') >= 0 && list.indexOf('count2') < 0 && !count2Split_()) list.push('count2');
  return list;
}

function count2Split_() { return memo_('count2split', () => pGet_('mig_count2') === '1'); }

/** One time: everyone who could count (count 1 and count 2 were one permission) gets both, Count 1 and Count 2. */
function splitCountPermission_() {
  if (count2Split_()) return;
  withLock_(() => {
    if (pGet_('mig_count2') === '1') return;
    const sh = sheet_(SHEET.STAFF), given = [];
    readStaff_().forEach(s => {
      const list = String(s.permissions || '').split(',').map(x => x.trim()).filter(String);
      if (list.indexOf('count') >= 0 && list.indexOf('count2') < 0) { sh.getRange(s.row, 6).setValue(list.concat(['count2']).join(',')); given.push(s.id + ' ' + s.name); }
    });
    forget_('staff');
    // New columns and tabs of the whiteboard changes (setup is not run by the deploy).
    ensureHeaders_(sheet_(SHEET.LINES), HEADERS[SHEET.LINES]);
    ensureHeaders_(sheet_(SHEET.REPAIRS), HEADERS[SHEET.REPAIRS]);
    ensureHeaders_(sheet_(SHEET.BILLS), HEADERS[SHEET.BILLS]);
    const set = sheet_(SHEET.SETTINGS), have = set.getLastRow() > 1 ? set.getRange(2, 1, set.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
    DEFAULT_SETTINGS.forEach(r => { if (have.indexOf(r[0]) < 0) set.appendRow(r); });
    forget_('settings');
    pSet_('mig_count2', '1');
    delete MEMO.count2split;
    log_(null, 'PERMISSIONS', 'count2', 'Count 1 and Count 2 are separate permissions now. Count 2 given to everyone who could count: ' + (given.join(', ') || 'nobody'));
  });
}

function can_(u, perm) {
  return u.kind === 'S' && (u.role === 'SUPER' || permsOf_(u).indexOf(perm) >= 0);
}

function findUser_(id) {
  return readKarigars_().filter(k => k.id === id)[0] || readStaff_().filter(s => s.id === id)[0] || null;
}

function isHashed_(stored) { return /^sha256\$/.test(String(stored)); }

function hashPin_(pin, salt) {
  salt = salt || Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return 'sha256$' + salt + '$' + bytes.map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
}

function verifyPin_(stored, pin) {
  stored = String(stored || '');
  if (!isHashed_(stored)) return stored !== '' && stored === pin;
  return hashPin_(pin, stored.split('$')[1]) === stored;
}

function writePin_(u, pin) {
  const name = u.kind === 'K' ? SHEET.KARIGARS : SHEET.STAFF;
  sheet_(name).getRange(u.row, 4).setValue(hashPin_(pin));
  forget_(u.kind === 'K' ? 'karigars' : 'staff');
}

/* ------------------------------------------------------------------ */
/* Karigar screens                                                     */
/* ------------------------------------------------------------------ */

/** Home for anyone: karigars get their period so far; staff get the dashboard. */
function getHome(token) {
  const u = auth_(token);
  if (u.kind === 'S') return { profile: profile_(u), unread: canAlerts_(u) ? unreadAlerts_(u) : 0 };
  const per = periodOf_(todayStr_());
  const pay = payFor_(u, per);
  const balances = materialBalances_().filter(b => b.karigarId === u.id && Math.abs(b.balance) > 1e-9);
  const orders = ordersWithProgress_().filter(o => o.karigarId === u.id && o.open);
  const batches = readBatches_().filter(b => b.karigarId === u.id).slice(-8).reverse().map(b => batchSummary_(b, u));
  const adv = readAdvances_().filter(a => a.karigarId === u.id).map(a => advanceState_(a, per));
  return { profile: profile_(u), period: periodInfo_(per), pay: pay, balances: balances, orders: orders, batches: batches,
    advance: { balance: round2_(adv.reduce((n, x) => n + x.balanceBefore, 0)), thisPeriod: round2_(adv.reduce((n, x) => n + x.thisPeriod, 0)) } };
}

/** My work: every locked batch line in a period. */
function myWork(token, period) {
  const u = authKarigar_(token);
  period = validPeriod_(period);
  return { period: periodInfo_(period), pay: payFor_(u, period), batches: readBatches_().filter(b => b.karigarId === u.id &&
    (b.status !== 'LOCKED' || periodOf_(b.finalDate) === period)).reverse().map(b => batchSummary_(b, u)) };
}

function myPayslip(token, period) {
  const u = authKarigar_(token);
  return payslipData_(u, validPeriod_(period));
}

/**
 * My advances (karigar): each advance with what was given (and extra given later), what was cut in each pay
 * period (approved pay = what was really cut; later periods = the planned cut) and what is left.
 */
function myAdvances(token) {
  const u = authKarigar_(token);
  const now = periodOf_(todayStr_());
  const done = {}; readPay_().forEach(p => { if (p.karigarId === u.id) done[p.period] = true; });
  const list = readAdvances_().filter(a => a.karigarId === u.id).map(a => {
    const topUps = a.topUps.map(t => { const m = /^(\d{4}-\d{2}-\d{2})\s+\+([\d.]+)/.exec(t); return m ? { date: m[1], amount: Number(m[2]) } : null; }).filter(Boolean);
    const periods = [];
    let left = a.amount;
    for (let p = a.startPeriod; p <= now && left > 0.004; p = nextYm_(p)) {
      const cut = round2_(advanceDeduction_(a, p, left));
      left = round2_(left - cut);
      if (cut > 0 || done[p]) periods.push({ period: p, label: periodInfo_(p).label, cut: cut, after: Math.max(0, left), done: !!done[p] });
    }
    const st = advanceState_(a, now);
    return { id: a.id, dateGiven: a.dateGiven, amount: a.amount, topUps: topUps, perPeriod: a.perPeriod, status: a.status,
      startLabel: periodInfo_(a.startPeriod).label, periods: periods.reverse(),
      repaid: round2_(a.amount - st.balanceBefore), balance: st.balanceBefore, thisPeriod: st.thisPeriod };
  }).reverse();
  return { period: periodInfo_(now), list: list, balance: round2_(list.reduce((n, a) => n + a.balance, 0)),
    thisPeriod: round2_(list.reduce((n, a) => n + a.thisPeriod, 0)) };
}

/* ------------------------------------------------------------------ */
/* Dashboard                                                           */
/* ------------------------------------------------------------------ */

function adminDashboard(token) {
  const u = authStaff_(token, 'reports');
  const batches = readBatches_();
  const per = periodOf_(todayStr_());
  const kar = readKarigars_().filter(k => k.active);
  let earned = 0, adv = 0, missingRates = 0;
  kar.forEach(k => {
    const p = payFor_(k, per);
    earned += p.earned; adv += p.advance; missingRates += p.missingRates;
  });
  const flags = materialBalances_().filter(b => b.flag);
  const today = todayStr_();
  const todayLines = readLines_().filter(l => l.finalDate === today);
  return {
    period: periodInfo_(per),
    waitCount1: batches.filter(b => b.status === 'COUNT1').length,
    waitCount2: batches.filter(b => b.status === 'COUNT2').length,
    differed: batches.filter(b => b.status === 'LOCKED' && periodOf_(b.finalDate) === per && b.count1.length && !sameCount_(b.count1, b.count2)).length,
    inventoryPending: batches.filter(b => b.inventory === 'PENDING').length,
    movesPending: readMoves_().filter(m => m.status === 'PENDING').length,
    receivedToday: todayLines.reduce((n, l) => n + l.good, 0),
    rejectedToday: todayLines.reduce((n, l) => n + l.rejected, 0),
    earned: round2_(earned), advance: round2_(adv), net: round2_(earned - adv), missingRates: missingRates,
    inProduction: inProductionList_(),
    flags: flags.slice(0, 20),
    karigars: kar.length,
    inventorySync: getSettings_().inventoryLastSync,
    canCount: can_(u, 'count') || can_(u, 'count2'),
    machines: can_(u, 'machines') ? machineSummary_() : null,
    lateOrders: ordersWithProgress_().filter(o => o.late).length,
    nextBlock: nextJobsBlock_(),
    count2: getSettings_().count2,
  };
}

/* ------------------------------------------------------------------ */
/* Counting received goods (2 people, blind, photo, lock)              */
/* ------------------------------------------------------------------ */

/** What is waiting to be counted. Count 1 numbers are never sent to anyone doing count 2. */
function countQueue(token) {
  const u = authStaff_(token, 'count|count2|reports');
  const names = karigarNames_();
  const list = readBatches_().filter(b => ['COUNT1', 'COUNT2'].indexOf(b.status) >= 0).map(b => ({
    id: b.id, karigarId: b.karigarId, karigar: names[b.karigarId] || b.karigarId, status: b.status, createdAt: b.createdAt,
    claim: b.claim, count1By: b.count1By ? staffName_(b.count1By) : '', count1At: b.count1At,
    items: b.status === 'COUNT2' ? b.count1.map(l => l.wo || l.item) : [],
    mine: b.count1By === u.id,
  }));
  // Goods are counted against the work order (W-0008): the open ones of each karigar (+ those already in a count 1).
  const prog = ordersWithProgress_(), wos = {}, inCount1 = {};
  readBatches_().filter(b => b.status === 'COUNT2').forEach(b => b.count1.forEach(l => { if (l.wo) inCount1[l.wo] = b.id; }));
  prog.filter(o => o.open || inCount1[o.id]).forEach(o => (wos[o.karigarId] = wos[o.karigarId] || []).push({ id: o.id, item: o.item, qty: o.qty,
    received: o.received, remaining: o.remaining, date: o.date, inBatch: inCount1[o.id] || '' }));
  // Count only what each karigar is making now: the items of their open work orders.
  const making = {};
  ordersWithProgress_().filter(o => o.open).forEach(o => { (making[o.karigarId] = making[o.karigarId] || []).indexOf(o.item) < 0 && making[o.karigarId].push(o.item); });
  // Pieces still with a karigar from finished jobs (balance) of a product he is not making now: a "balance" line.
  const bal = {};
  readKarigars_().filter(k => k.active).forEach(k => { const b = balanceLines_(k.id, making[k.id]); if (b.length) { bal[k.id] = b; (wos[k.id] = wos[k.id] || []).push.apply(wos[k.id], b); } });
  list.forEach(b => { b.noOrder = !(making[b.karigarId] || []).length && !(bal[b.karigarId] || []).length; });
  return { list: list, karigars: readKarigars_().filter(k => k.active && ((making[k.id] || []).length || (bal[k.id] || []).length)).map(k => ({ id: k.id, name: k.name })),
    items: activeItems_(), making: making, wos: wos, canCount: can_(u, 'count'), canCount2: can_(u, 'count2'), me: u.id, count2: getSettings_().count2,
    count2Mode: getSettings_().count2Mode, canRepairs: can_(u, 'count') || can_(u, 'count2') };
}

/** Count 1: staff start the batch for a karigar (karigars do not enter hand-overs in the app). */
/** A batch waiting for count 1 (nothing counted yet) can be removed, e.g. started by mistake. */
function cancelBatch(token, id) {
  const u = authStaff_(token, 'count');
  const b = readBatches_().filter(x => x.id === id)[0];
  if (!b) throw new Error('Batch not found.');
  const before1 = b.status === 'COUNT1' && !b.count1By;
  if (!before1 && !(b.status === 'COUNT2' && u.role === 'SUPER')) throw new Error(b.status === 'COUNT2' ? 'Only a super admin can remove a batch after count 1.' : 'A final (counted) batch cannot be removed.');
  sheet_(SHEET.BATCHES).getRange(b.row, 3).setValue('CANCELLED');
  forget_('batches');
  // A 'Complete job' count 1 removed: the job goes back on its machine (if the machine has not moved on).
  const wos = (b.count1 || []).map(l => l.wo).filter(String);
  if (wos.length) {
    const st = machineState_(), osh = sheet_(SHEET.ORDERS);
    readOrders_().filter(o => wos.indexOf(o.id) >= 0 && o.offMachine && o.status === 'OPEN').forEach(o => {
      const m = st.filter(x => x.id === o.machine)[0];
      if (m && (!m.job || m.job.karigarId === o.karigarId)) osh.getRange(o.row, 15).setValue('');
    });
    forget_('orders');
  }
  log_(u, 'CANCEL_BATCH', id, (before1 ? 'Removed before count 1' : 'Removed after count 1 (duplicate / mistake): count 1 was ' + JSON.stringify(b.count1)) + ' (' + b.karigarId + ')');
  return countQueue(token);
}

function startBatch(token, karigarId) {
  const u = authStaff_(token, 'count');
  const k = readKarigars_().filter(x => x.id === String(karigarId || '').toUpperCase() && x.active)[0];
  if (!k) throw new Error('Choose the karigar.');
  if (!ordersWithProgress_().some(o => o.open && o.karigarId === k.id) && !balancesOf_(k.id).length) throw new Error(k.name + ' has no running work order. Add a work order first.');
  const waiting = readBatches_().filter(b => b.karigarId === k.id && b.status === 'COUNT1')[0];
  if (waiting) return { id: waiting.id, existing: true }; // one batch at a time: count 1 of the one already waiting
  const id = withLock_(() => {
    const id = nextId_(SHEET.BATCHES, 'P-');
    sheet_(SHEET.BATCHES).appendRow([id, k.id, 'COUNT1', nowStr_(), '', '', '', '', '', '', '', '', '', '', '', '', '']);
    forget_('batches');
    return id;
  });
  log_(u, 'NEW_BATCH', id, 'For ' + k.id + ' ' + k.name);
  return { id: id };
}

/**
 * Saves count 1 (with the photo, required) or count 2 (a different person, who does not see count 1).
 * Count 2 is FINAL: the batch is locked with count 2's numbers, lines are written, work orders are filled and
 * inventory SKUs go to the Inventory App. If count 1 was different, that is kept and flagged (not blocked).
 * data = { lines: [{ item, good, rejected }], photo: 'data:image/jpeg;base64,…' (count 1) }
 */
function saveCount(token, batchId, data) {
  const u = authStaff_(token, 'count|count2');
  data = data || {};
  const b0 = readBatches_().filter(x => x.id === batchId)[0];
  if (!b0) throw new Error('Batch not found.');
  const lines = cleanLines_(data.lines || [], false, b0.karigarId);
  if (!lines.length) throw new Error('Add at least one item with its count.');
  const res = withLock_(() => {
    const b = readBatches_().filter(x => x.id === batchId)[0];
    if (!b) throw new Error('Batch not found.');
    const sh = sheet_(SHEET.BATCHES);
    if (b.status === 'COUNT1') {
      if (!can_(u, 'count')) throw new Error('You do not have permission for count 1.');
      if (!data.photo) throw new Error('Take a photo of the received goods.');
      // Completing a machine job: all its raw material must be given first (pending / partial material blocks it).
      const wantDone = (data.complete || []).map(x => String(x).toUpperCase());
      ordersWithProgress_().filter(o => wantDone.indexOf(o.id) >= 0 && o.status === 'OPEN').forEach(o => {
        const short = orderMaterial_(o).filter(x => x.short > 0);
        if (short.length) throw new Error(o.id + ': give all its raw material first (' + short.map(x => x.name + ' ' + x.short + ' ' + x.unit).join(', ') + ' still pending). Machine Dashboard → ' + (o.machine || 'the machine') + ' → Material.');
      });
      // No double count: a work order already waiting for its final count in another batch cannot be counted again.
      const busy = readBatches_().filter(x => x.id !== b.id && x.karigarId === b.karigarId && x.status === 'COUNT2');
      lines.filter(l => l.wo).forEach(l => {
        const other = busy.filter(x => x.count1.some(y => y.wo === l.wo))[0];
        if (other) throw new Error(l.wo + ' is already counted in ' + other.id + ' (waiting for the final count). Finish or remove ' + other.id + ' first.');
      });
      // An exact repeat of a batch finished in the last 12 hours needs a yes ("another delivery").
      if (!data.repeatOk) {
        const key = ls => ls.map(l => (l.wo || l.item) + ':' + l.good + '/' + l.rejected + '/' + (l.half || 0)).sort().join('|');
        const since = Utilities.formatDate(new Date(Date.now() - 12 * 3600 * 1000), tz_(), 'yyyy-MM-dd HH:mm');
        const same = readBatches_().filter(x => x.id !== b.id && x.karigarId === b.karigarId && x.status === 'LOCKED' && String(x.count2At || '') >= since &&
          key(x.count2 || []) === key(lines))[0];
        if (same) throw new Error('REPEAT:' + same.id);
      }
      const photoId = savePhoto_(b.id + ' ' + (karigarNames_()[b.karigarId] || b.karigarId), data.photo);
      sh.getRange(b.row, 3).setValue('COUNT2');
      sh.getRange(b.row, 6, 1, 4).setValues([[u.id, nowStr_(), JSON.stringify(lines), photoId]]);
      forget_('batches');
      log_(u, 'COUNT_1', b.id, linesText_(lines));
      // 'Complete job' from the Machine Dashboard: the machine is free now; the job is completed at its final count.
      const done = (data.complete || []).map(x => String(x).toUpperCase()).filter(w => lines.some(l => l.wo === w));
      if (done.length) {
        const osh = sheet_(SHEET.ORDERS);
        readOrders_().filter(o => done.indexOf(o.id) >= 0 && o.machine && o.status === 'OPEN' && !o.offMachine)
          .forEach(o => { osh.getRange(o.row, 15).setValue("'" + nowStr_()); log_(u, 'JOB_COMPLETE', o.id, 'Count 1 in ' + b.id + ': ' + o.machine + ' is free'); });
        forget_('orders');
      }
      // Count 2 paused (Staff & permissions): count 1 is the final count, the batch is locked now.
      // Random: one count out of every 5th to 7th gets a count 2 (factory-wide, carried across days).
      const c2 = needCount2_(b.id);
      if (!c2) {
        const b1 = Object.assign({}, b, { count1By: u.id, count1: lines });
        return Object.assign(lockBatch_(u, b1, lines, true), { machines: done.length > 0, random: getSettings_().count2Mode === 'RANDOM' });
      }
      return { status: 'COUNT2', machines: done.length > 0, random: getSettings_().count2Mode === 'RANDOM' };
    }
    if (b.status !== 'COUNT2') throw new Error('This batch is not waiting for a count.');
    if (!can_(u, 'count2')) throw new Error('You do not have permission for count 2.');
    if (b.count1By === u.id) throw new Error('Count 2 must be done by a different person.');
    // Count 2 is for the same work orders as count 1 (the numbers may differ). 19 Dec: count 2 of P-0113 was saved on
    // W-0099 (already final in P-0095) instead of W-0112, so W-0099 went to pay and inventory twice.
    const k1 = {}; (b.count1 || []).forEach(l => { k1[l.wo || l.item] = 1; });
    const k2 = {}; lines.forEach(l => { k2[l.wo || l.item] = 1; });
    const extra = Object.keys(k2).filter(k => !k1[k]), missing = Object.keys(k1).filter(k => !k2[k]);
    if (extra.length) throw new Error(extra.join(', ') + ' is not in count 1 of ' + b.id + '. Count 2 is only for: ' + Object.keys(k1).join(', ') + '.');
    if (missing.length) throw new Error('Count ' + missing.join(', ') + ' too: ' + (missing.length > 1 ? 'they are' : 'it is') + ' in this batch.');
    return lockBatch_(u, b, lines, false);
  });
  if (res.status === 'LOCKED' || res.machines) machineAdvance_(u);
  if (res.status === 'LOCKED') {
    negativeMaterialAlerts_(res.karigarId, res.balancesBefore);
    delete res.balancesBefore;
    const b = readBatches_().filter(x => x.id === batchId)[0];
    res.inventory = pushBatch_(b, u.name);
    pushInProduction_();
  }
  return res;
}

/**
 * Is a count 2 needed after this count 1? On: always. Paused: never. Random: the counts are numbered factory-wide
 * (across days); one of every 5th, 6th or 7th count (picked at random each time) gets a count 2, then it starts again.
 * Called inside the lock of saveCount.
 */
function needCount2_(batchId) {
  const mode = getSettings_().count2Mode;
  if (mode === 'ON') return true;
  if (mode !== 'RANDOM') return false;
  let n = (Number(pGet_('c2_n')) || 0) + 1, at = Number(pGet_('c2_at')) || 0;
  if (at < 5 || at > 7) at = 5 + Math.floor(Math.random() * 3);
  const yes = n >= at;
  if (yes) { n = 0; at = 5 + Math.floor(Math.random() * 3); }
  pSet_('c2_n', String(n)); pSet_('c2_at', String(at));
  log_(null, 'RANDOM_COUNT_2', batchId, yes ? 'Count 2 picked for this batch' : 'No count 2 (count ' + n + ' since the last count 2)');
  return yes;
}

/** The final count: the batch is locked with these lines (count 2, or count 1 while count 2 is paused). */
function lockBatch_(u, b, lines, onlyCount1) {
  const sh = sheet_(SHEET.BATCHES);
  const balancesBefore = materialBalances_().filter(x => x.karigarId === b.karigarId);
  sh.getRange(b.row, 10, 1, 3).setValues([[u.id, nowStr_(), JSON.stringify(lines)]]);
  const differs = onlyCount1 ? [] : mismatchItems_(Object.assign({}, b, { count2: lines }));
  const today = todayStr_();
  sh.getRange(b.row, 3).setValue('LOCKED');
  sh.getRange(b.row, 13).setValue("'" + today);
  forget_('batches');
  writeLines_(Object.assign({}, b, { finalDate: today }), lines);
  // A machine job counted with 'Complete job' is completed now, even with fewer pieces than ordered.
  const counted = lines.map(l => l.wo).filter(String), osh = sheet_(SHEET.ORDERS);
  readOrders_().filter(o => counted.indexOf(o.id) >= 0 && o.offMachine && o.status === 'OPEN')
    .forEach(o => { osh.getRange(o.row, 6).setValue('DONE'); osh.getRange(o.row, 12).setValue("'" + today); log_(u, 'ORDER_DONE', o.id, 'Completed at the final count of ' + b.id); });
  forget_('orders');
  log_(u, onlyCount1 ? 'COUNT_1_FINAL' : 'COUNT_2_FINAL', b.id, linesText_(lines) + (onlyCount1 ? (getSettings_().count2Mode === 'RANDOM' ? ' (no count 2 picked: count 1 is final)' : ' (count 2 paused: count 1 is final)') : '') +
    (differs.length ? ' | count 1 was different on: ' + differs.join(', ') + ' (count 1: ' + linesText_(b.count1) + ')' : ''));
  if (differs.length) alert_('COUNT_DIFFERS', b.id + ' (' + (karigarNames_()[b.karigarId] || b.karigarId) + '): count 1 ≠ final count on ' + differs.join(', ') +
    '. Count 1 by ' + staffName_(b.count1By) + ': ' + linesText_(b.count1) + ' · final by ' + u.name + ': ' + linesText_(lines), b.id);
  return { status: 'LOCKED', differs: differs, karigarId: b.karigarId, balancesBefore: balancesBefore };
}

/** Super admin: pause count 2 (count 1 is final) or resume it. Batches already waiting for count 2 still get it. */
function setCount2(token, on) {
  const u = authStaff_(token, 'super');
  if (u.role !== 'SUPER') throw new Error('Only a super admin can pause or resume count 2.');
  const mode = on === 'RANDOM' ? 'Random' : on ? 'On' : 'Paused';
  setSetting_('Count 2', mode);
  if (mode === 'Random') { pSet_('c2_n', '0'); pSet_('c2_at', String(5 + Math.floor(Math.random() * 3))); }
  log_(u, 'SETTING', 'Count 2', mode === 'Random' ? 'Random: one count out of every 5th to 7th gets a count 2' : on ? 'Resumed: a second, blind count is the final count' : 'Paused: count 1 is the final count');
  return staffList(token);
}

/**
 * Super admin only: changes a locked batch. reason is required. The Inventory App gets only the difference
 * (its ledger is per batch, so this can be done any number of times).
 */
function correctBatch(token, batchId, data) {
  const u = authStaff_(token, 'super');
  if (u.role !== 'SUPER') throw new Error('Only a super admin can change a locked batch.');
  const reason = String((data && data.reason) || '').trim();
  if (reason.length < 5) throw new Error('Write the reason for the change.');
  const b = readBatches_().filter(x => x.id === batchId)[0];
  if (!b || b.status !== 'LOCKED') throw new Error('Only locked batches can be corrected.');
  // Lines may name a work order (this karigar's): its pieces stay on that work order (Dec 2026: ✏️ Change batch).
  const lines = cleanLines_((data && data.lines) || [], false, b.karigarId);
  const per = periodOf_(b.finalDate);
  const pay = readPay_().filter(p => p.period === per && p.karigarId === b.karigarId)[0];
  if (pay) throw new Error('Pay for ' + periodInfo_(per).label + ' is already approved for this karigar. Undo the approval first.');
  const before = linesText_(b.lines);
  withLock_(() => {
    deleteRowsWhere_(SHEET.LINES, r => String(r[0]) === b.id);
    forget_('lines');
    writeLines_(b, lines);
    sheet_(SHEET.BATCHES).getRange(b.row, 17).setValue((b.note ? b.note + '\n' : '') + nowStr_() + ' changed by ' + u.name + ': ' + reason);
    forget_('batches');
  });
  log_(u, 'CORRECT_BATCH', b.id, before + ' → ' + linesText_(lines) + ' | ' + reason);
  alert_('BATCH_CORRECTED', b.id + ' (' + (karigarNames_()[b.karigarId] || b.karigarId) + ') was changed after it was locked by ' + u.name + ': ' + before + ' → ' + linesText_(lines) + '. Reason: ' + reason, b.id);
  const nb = readBatches_().filter(x => x.id === batchId)[0];
  const inv = pushBatch_(nb, u.name);
  pushInProduction_();
  return { inventory: inv };
}

/** Batch lines: good pieces are given to the karigar's oldest open work orders for that item. */
function writeLines_(b, lines) {
  const k = readKarigars_().filter(x => x.id === b.karigarId)[0] || { name: b.karigarId };
  const items = itemMap_();
  const orders = ordersWithProgress_().filter(o => o.karigarId === b.karigarId && o.open);
  const rows = [];
  lines.forEach(l => {
    if (l.wo) { rows.push([b.id, b.karigarId, k.name, "'" + b.finalDate, l.item, (items[l.item] || {}).type || '', l.good, l.rejected, l.wo, l.half || 0]); return; }
    let left = l.good, rej = l.rejected, hf = l.half || 0;
    orders.filter(o => o.item === l.item && o.remaining > 0).forEach(o => {
      if (left <= 0) return;
      const take = Math.min(left, o.remaining);
      o.remaining -= take;
      left -= take;
      rows.push([b.id, b.karigarId, k.name, "'" + b.finalDate, l.item, (items[l.item] || {}).type || '', take, rej, o.id, hf]);
      rej = 0; hf = 0;
    });
    if (left > 0 || rej > 0 || hf > 0 || l.good === 0) rows.push([b.id, b.karigarId, k.name, "'" + b.finalDate, l.item, (items[l.item] || {}).type || '', left, rej, '', hf]);
  });
  if (rows.length) {
    const sh = sheet_(SHEET.LINES);
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  }
  forget_('lines');
}

function cleanLines_(lines, claim, karigarId) {
  const items = itemMap_();
  const by = {}, orders = {};
  readOrders_().forEach(o => { orders[o.id] = o; });
  lines.forEach(l => {
    const wo = String(l.wo || '').trim().toUpperCase();
    if (wo) { // counted against a work order: its item, and it must be this karigar's
      const o = orders[wo];
      if (!o) throw new Error('Unknown work order: ' + wo);
      if (o.status === 'CANCELLED') throw new Error(wo + ' was deleted by an admin: it cannot be counted.');
      if (karigarId && o.karigarId !== karigarId) throw new Error(wo + ' is not this karigar\'s work order.');
      const good = Number(l.good) || 0, rej = Number(l.rejected) || 0, half = Number(l.half) || 0;
      if (good < 0 || rej < 0 || half < 0 || good % 1 || rej % 1 || half % 1) throw new Error('Counts must be whole numbers.');
      if (!good && !rej && !half) return;
      by['#' + wo] = by['#' + wo] || { wo: wo, item: o.item, good: 0, rejected: 0, half: 0 };
      by['#' + wo].good += good; by['#' + wo].rejected += rej; by['#' + wo].half += half;
      return;
    }
    const item = String(l.item || '').trim();
    if (!item) return;
    if (!items[item]) throw new Error('Unknown item: ' + item);
    const good = Number(claim ? l.qty : l.good) || 0, rej = claim ? 0 : Number(l.rejected) || 0, half = claim ? 0 : Number(l.half) || 0;
    if (good < 0 || rej < 0 || half < 0 || good % 1 || rej % 1 || half % 1) throw new Error('Counts must be whole numbers.');
    if (!good && !rej && !half) return;
    by[item] = by[item] || { item: item, good: 0, rejected: 0, half: 0 };
    by[item].good += good;
    by[item].rejected += rej;
    by[item].half += half;
  });
  // half is left out when 0, so older counts (without it) compare the same.
  return Object.keys(by).sort().map(k => { const x = by[k]; if (!x.half) delete x.half; return x; });
}

function sameCount_(a, b) {
  const key = x => x.map(l => l.item + '=' + l.good + '/' + l.rejected + '/' + (l.half || 0)).sort().join(';');
  return key(a) === key(b);
}

function mismatchItems_(b) {
  const m = {};
  (b.count1 || []).forEach(l => { m[l.wo || l.item] = (l.good + '/' + l.rejected + '/' + (l.half || 0)); });
  const out = [];
  (b.count2 || []).forEach(l => { const k = l.wo || l.item; if (m[k] !== l.good + '/' + l.rejected + '/' + (l.half || 0)) out.push(k); delete m[k]; });
  return out.concat(Object.keys(m));
}

function linesText_(lines) {
  return lines.map(l => (l.wo ? l.wo + ' ' : '') + l.item + ' ' + l.good + (l.rejected ? ' (+' + l.rejected + ' rejected)' : '') + (l.half ? ' (+' + l.half + ' half made, taken back)' : '')).join(', ');
}

function savePhoto_(name, dataUrl) {
  const m = /^data:(image\/[a-z]+);base64,(.+)$/.exec(String(dataUrl));
  if (!m) throw new Error('The photo could not be read. Take it again.');
  const blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name + '.jpg');
  const folderId = getSettings_().photoFolder;
  const folder = folderId ? DriveApp.getFolderById(folderId) : DriveApp.getRootFolder();
  return folder.createFile(blob).getId();
}

/** The batch photo as a data URL (the Drive file stays private). */
function batchPhoto(token, batchId) {
  const u = auth_(token);
  const b = readBatches_().filter(x => x.id === batchId)[0];
  if (!b || !b.photo) throw new Error('No photo.');
  if (u.kind === 'K' && b.karigarId !== u.id) throw new Error('Not allowed.');
  if (u.kind === 'S' && !can_(u, 'reports') && !can_(u, 'count') && !can_(u, 'count2')) throw new Error('Not allowed.');
  const blob = DriveApp.getFileById(b.photo).getBlob();
  return 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
}

/* ------------------------------------------------------------------ */
/* Batches list                                                        */
/* ------------------------------------------------------------------ */

function batchList(token, period, karigarId) {
  const u = authStaff_(token, 'reports|count|count2');
  period = validPeriod_(period);
  karigarId = String(karigarId || '').toUpperCase();
  const list = readBatches_().filter(b => (!karigarId || b.karigarId === karigarId) &&
    (b.status === 'LOCKED' ? periodOf_(b.finalDate) === period : true)).reverse().map(b => batchSummary_(b, u));
  return { period: periodInfo_(period), periods: recentPeriods_(), list: list,
    karigars: readKarigars_().map(k => ({ id: k.id, name: k.name })) };
}

function batchDetail(token, batchId) {
  const u = auth_(token);
  const b = readBatches_().filter(x => x.id === batchId)[0];
  if (!b) throw new Error('Batch not found.');
  if (u.kind === 'K' && b.karigarId !== u.id) throw new Error('Not allowed.');
  if (u.kind === 'S' && !can_(u, 'reports') && !can_(u, 'count') && !can_(u, 'count2')) throw new Error('Not allowed.');
  const out = batchSummary_(b, u);
  out.items = activeItems_();
  out.log = u.kind === 'S' ? readLog_().filter(l => l.ref === b.id).reverse() : [];
  if (u.role !== 'SUPER') out.log = out.log.filter(l => !/^(RANDOM_COUNT_2|COUNT_2)/.test(String(l.action))).map(l => /^COUNT_1(_FINAL)?$/.test(String(l.action))
    ? Object.assign({}, l, { action: 'COUNT', details: String(l.details).replace(/ \((count 2 paused|no count 2 picked): count 1 is final\)/, '').replace(/ \| count 1 was different on.*$/, '') }) : l);
  if (out.canCorrect) Object.assign(out, batchEditData_(b));
  return out;
}

/**
 * For ✏️ Change batch (super admin): the karigar's work orders that can be in this batch (open ones, the ones already
 * in it, and the ones of the last 90 days that are not cancelled / next) with what was received WITHOUT this batch, and
 * the rate each would be paid at; plus the rate of each item for lines without a work order. The page shows the new
 * amount as the counts are typed.
 */
function batchEditData_(b) {
  const inThis = {}, from = plusDaysStr_(todayStr_(), -90);
  b.rawLines.forEach(l => { if (l.workOrder) inThis[l.workOrder] = (inThis[l.workOrder] || 0) + l.good + (l.half || 0); });
  const wos = ordersWithProgress_().filter(o => o.karigarId === b.karigarId && !o.next && !o.cancelled && (o.open || o.hold || inThis[o.id] !== undefined || o.date >= from))
    .map(o => {
      const got = round3_(o.received + (o.half || 0) - (inThis[o.id] || 0));
      const rate = o.rate !== null && o.rate !== undefined ? o.rate : rateOn_(b.karigarId, o.item, b.finalDate);
      return { id: o.id, item: o.item, qty: o.qty, date: o.date, received: got, left: Math.max(0, o.qty - got), status: o.status, inBatch: inThis[o.id] !== undefined, rate: rate };
    }).sort((x, y) => (y.inBatch - x.inBatch) || y.date.localeCompare(x.date) || y.id.localeCompare(x.id));
  const rates = {};
  activeItems_().forEach(i => { const c = i.code || i; rates[c] = rateOn_(b.karigarId, c, b.finalDate); });
  return { wos: wos, itemRates: rates,
    editLines: b.rawLines.map(l => ({ wo: l.workOrder || '', item: l.item, good: l.good, half: l.half || 0, rejected: l.rejected })) };
}

function batchSummary_(b, u) {
  const names = karigarNames_();
  const lines = b.status === 'LOCKED' ? groupByRate_(b.rawLines) : [];
  const super_ = u.kind === 'S' && u.role === 'SUPER';
  const showCounts = b.status === 'LOCKED' || super_;
  return {
    id: b.id, karigarId: b.karigarId, karigar: names[b.karigarId] || b.karigarId, status: b.status, createdAt: b.createdAt,
    claim: b.claim, finalDate: b.finalDate, period: b.finalDate ? periodInfo_(periodOf_(b.finalDate)).label : '',
    count1By: b.count1By ? staffName_(b.count1By) : '', count1At: b.count1At,
    // Count 2 is not shown to employees (Dec 2026): only a super admin sees count 2, random picks and count 1 vs count 2.
    hideC2: !super_, count2By: super_ && b.count2By ? staffName_(b.count2By) : '', count2At: super_ ? b.count2At : '',
    count1: showCounts ? b.count1 : null, count2: showCounts && super_ ? b.count2 : null, earlier: super_ ? b.earlier : [],
    lines: lines, good: lines.reduce((n, l) => n + l.good, 0), rejected: lines.reduce((n, l) => n + l.rejected, 0),
    half: lines.reduce((n, l) => n + (l.half || 0), 0),
    amount: round2_(lines.reduce((n, l) => n + (l.amount || 0), 0)), missingRate: lines.some(l => l.rate === null),
    hasPhoto: !!b.photo, inventory: b.inventory, inventoryNote: u.kind === 'S' ? b.inventoryNote : '', note: b.note,
    canCorrect: super_ && b.status === 'LOCKED',
    differs: super_ && b.status === 'LOCKED' && b.count1.length ? mismatchItems_(b) : [],
  };
}

/* The Inventory moves to Cloudflare (the same block in the Shipment Manager, the Production App and the Planner). Until it says
   there that it is live, calls go to the old link; from that moment on to the new one, by themselves. */
const INV_NEW_ = 'https://inventory.travalate.workers.dev';
function invUrl_(url, askNow) {
  if (!/^https:\/\/script\.google\.com\//.test(url)) return url;
  const props = PropertiesService.getScriptProperties(), cache = CacheService.getScriptCache();
  if (props.getProperty('INV_MOVED') === '1') return INV_NEW_ + '/exec';
  if (!askNow && cache.get('inv_old')) return url;
  try {
    const a = JSON.parse(UrlFetchApp.fetch(INV_NEW_ + '/live', { muteHttpExceptions: true }).getContentText());
    if (a.app === 'Inventory' && a.live === true) { props.setProperty('INV_MOVED', '1'); return INV_NEW_ + '/exec'; }
  } catch (e) { /* not reachable: the old link */ }
  cache.put('inv_old', '1', 600);
  return url;
}
/** Like UrlFetchApp.fetch. The closed old app changes nothing, so asking the new one again is safe. */
function invFetch_(url, options) {
  const resp = UrlFetchApp.fetch(invUrl_(url, false), options);
  if (!/^\{"ok":false,"error":"Inventory has moved/.test(resp.getContentText())) return resp;
  const now = invUrl_(url, true);
  return now === url ? resp : UrlFetchApp.fetch(now, options);
}

/* ------------------------------------------------------------------ */
/* Travalate Inventory App link                                        */
/* ------------------------------------------------------------------ */

function inventoryCall_(body) {
  const s = getSettings_();
  if (!s.inventoryUrl || !s.inventorySecret) throw new Error('The Inventory App link is not set up (Settings tab).');
  const res = invFetch_(s.inventoryUrl, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: true,
    payload: JSON.stringify(Object.assign({ secret: s.inventorySecret }, body)),
  });
  let out;
  try { out = JSON.parse(res.getContentText()); } catch (e) { throw new Error('The Inventory App did not answer (HTTP ' + res.getResponseCode() + ').'); }
  if (!out || !out.success) throw new Error((out && out.error) || 'The Inventory App refused the request.');
  return out;
}

/**
 * Adds a locked batch's good inventory-SKU pieces to the Inventory App. The note there reads like
 *   05-Nov 14:20 | Harshit | +40 (In) | Received From Ramesh (P-0012)
 * The Inventory App keeps a ledger per batch, so sending a batch again only applies the difference.
 */
function pushBatch_(b, employee) {
  if (b.inventory === 'MANUAL') return 'MANUAL'; // counted before the link went live (14 Dec): entered in the Inventory App by hand
  inventoryGoLive_(b.id);
  const items = itemMap_();
  const qty = {};
  b.lines.forEach(l => { if ((items[l.item] || {}).type === 'SKU') qty[l.item] = (qty[l.item] || 0) + l.good; });
  const hadPush = b.inventory === 'DONE' || b.inventory === 'PENDING';
  if (!Object.keys(qty).length && !hadPush) { setInventory_(b, 'NONE', 'Only parts: nothing for the inventory'); return 'NONE'; }
  const name = karigarNames_()[b.karigarId] || b.karigarId;
  try {
    // v: 2 = this version of the link; the Inventory App refuses productionIn without it (older versions sent batches
    // that were entered there by hand). The note there reads "118 pieces received from Ehsan" (good pieces only).
    const out = inventoryCall_({ action: 'productionIn', v: 2, batchId: b.id, date: todayStr_(), employee: employee || 'Production',
      note: '{n} pieces received from ' + name, items: qty });
    const skipped = (out.skipped || []).length ? ' | Not in Master_SKU: ' + out.skipped.join(', ') : '';
    setInventory_(b, skipped ? 'PENDING' : 'DONE', nowStr_() + ' added' + skipped);
    return skipped ? 'PENDING' : 'DONE';
  } catch (e) {
    setInventory_(b, 'PENDING', nowStr_() + ' ' + e.message);
    return 'PENDING';
  }
}

/**
 * One time, when the Inventory link goes live (14 Dec): batches counted before it were entered in the Inventory App by
 * hand (the link was not working), so they are marked MANUAL and never sent, and nothing is added twice. exceptId = the
 * batch being sent right now (counted by this version).
 */
function inventoryGoLive_(exceptId) {
  if (pGet_('inv_golive') === '1') return;
  withLock_(() => {
    if (pGet_('inv_golive') === '1') return;
    const sh = sheet_(SHEET.BATCHES), marked = [];
    readBatches_().filter(b => b.status === 'LOCKED' && b.id !== exceptId && (b.inventory === 'PENDING' || b.inventory === '')).forEach(b => {
      sh.getRange(b.row, 14, 1, 2).setValues([['MANUAL', 'Counted before the inventory link went live: entered in the Inventory App by hand' + (b.inventoryNote ? ' | ' + b.inventoryNote : '')]]);
      marked.push(b.id);
    });
    forget_('batches');
    pSet_('inv_golive', '1');
    pSet_('inv_golive_at', nowStr_());
    log_(null, 'INVENTORY_LINK', 'go-live', marked.length + ' earlier batches marked as entered by hand (not sent): ' + (marked.join(', ') || 'none'));
  });
}

function setInventory_(b, status, note) {
  sheet_(SHEET.BATCHES).getRange(b.row, 14, 1, 2).setValues([[status, note]]);
  forget_('batches');
}

function retryInventory(token, batchId) {
  const u = authStaff_(token, 'count|count2|reports');
  const b = readBatches_().filter(x => x.id === batchId)[0];
  if (!b || b.status !== 'LOCKED') throw new Error('Batch not found.');
  if (b.inventory === 'MANUAL') throw new Error(batchId + ' was counted before the inventory link went live and was entered in the Inventory App by hand: it is not sent again.');
  const r = pushBatch_(b, u.name);
  return { inventory: r, note: readBatches_().filter(x => x.id === batchId)[0].inventoryNote };
}

/**
 * Sends the "in production" quantity of every inventory SKU (open work orders not yet received) to the
 * Inventory App, which shows it small and grey in the corner of today's cell in the Inventory Snapshot.
 */
function pushInProduction_() {
  // Saving must not wait for the Inventory App: mark it and let the 5-minute background job send it.
  pSet_('inprod_dirty', '1');
  if (pGet_('sync_every') !== '5') { try { ensureSyncTrigger_(); } catch (e) { /* the hourly job still sends it */ } }
  return true;
}

/** The background job every 5 minutes (replaces the older hourly one). */
function ensureSyncTrigger_() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'syncInventory').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('syncInventory').timeBased().everyMinutes(5).create();
  pSet_('sync_every', '5');
}

function sendInProduction_() {
  try {
    // Names only in the Inventory App: the karigar, his pieces and the completion date of the job (no machine or job numbers).
    const items = {}, parts = {};
    inProductionList_().forEach(x => {
      items[x.item] = x.qty;
      parts[x.item] = x.parts.map(p => ({ who: p.karigar, qty: p.qty, due: p.target || '', late: !!p.late }));
    });
    inventoryCall_({ action: 'setInProduction', items: items, parts: parts, repairs: openRepairsForInventory_() });
    setSetting_('Inventory Last Sync', nowStr_() + ' OK');
    return true;
  } catch (e) {
    try { setSetting_('Inventory Last Sync', nowStr_() + ' ' + e.message); } catch (x) { /* ignore */ }
    return false;
  }
}

function inProductionList_() {
  const items = itemMap_(), names = karigarNames_(), mn = machineNames_();
  const by = {}, parts = {};
  ordersWithProgress_().filter(o => o.live && (items[o.item] || {}).type === 'SKU').forEach(o => {
    by[o.item] = (by[o.item] || 0) + o.remaining;
    (parts[o.item] = parts[o.item] || []).push({ wo: o.id, karigar: names[o.karigarId] || o.karigarId, machine: o.machine ? mn[o.machine] || o.machine : '', qty: o.remaining, late: o.late, target: o.target || '' });
  });
  return Object.keys(by).sort().map(k => ({ item: k, qty: by[k], parts: parts[k] }));
}

/**
 * Background job (every 5 minutes): retries batches the Inventory App did not take yet, sends "in production"
 * when something changed, and once an hour anyway.
 */
function syncInventory() {
  try { splitCountPermission_(); } catch (e) { /* next run */ }
  try { settleCutting_({ id: 'AUTO', name: 'Automatic' }, ''); } catch (e) { /* next run */ }
  inventoryGoLive_('');
  readBatches_().filter(b => b.status === 'LOCKED' && b.inventory === 'PENDING').forEach(b => pushBatch_(b, 'Production (retry)'));
  try { retryRepairStock_(); } catch (e) { /* next run */ }
  try { readFgBills_().filter(b => b.inventory === 'PENDING').forEach(b => fgBillStock_(b, 'Production (retry)')); } catch (e) { /* next run */ }
  try { readFgBills_().filter(b => b.adjPending).forEach(b => fgAdjSync_(b, 'Production (retry)')); } catch (e) { /* next run */ }
  // inprod_ok: the last send reached the Inventory App. Until it does (e.g. the first run after the 14 Dec go-live, when
  // the older Inventory App had refused setInProduction), send on every run instead of waiting an hour.
  const last = Number(pGet_('inprod_at') || 0);
  if (pGet_('inprod_dirty') === '1' || pGet_('inprod_ok') !== '1' || Date.now() - last > 3600000) {
    pDel_('inprod_dirty');
    const ok = sendInProduction_();
    pSet_('inprod_ok', ok ? '1' : '0');
    pSet_('inprod_at', String(Date.now()));
  }
  try { syncPoApp_(true); } catch (e) { /* the PO App can wait */ }
  try { poStatusPush_(); } catch (e) { /* next run */ }
  try { sendPipelineToPlanner_(false); } catch (e) { /* next run */ }
  cleanSessions_();
}

/**
 * Per inventory SKU, what is still to come into Travalate Inventory: Karigar jobs (open, on hold and Next work orders:
 * pieces still to make; and what is planned in Jaipur without a machine yet) and vendor orders (finished goods orders not done: ordered − what their bills brought).
 * The shipment planner shows them under TI in its TI hover card.
 */
function pipelineForPlanner_() {
  const items = itemMap_(), jobs = {}, vendor = {};
  ordersWithProgress_().filter(o => (o.live || o.next) && (items[o.item] || {}).type === 'SKU').forEach(o => {
    const q = o.next ? Math.max(0, o.qty - (o.received || 0) - (o.half || 0)) : o.remaining;
    if (q > 0) jobs[o.item] = (jobs[o.item] || 0) + q;
  });
  const plans = jaipurPlans_(); // planned in Jaipur, not on a machine yet
  Object.keys(plans).forEach(k => { const p = plans[k]; if (p.left > 0) jobs[p.sku] = (jobs[p.sku] || 0) + p.left; });
  fgState_().filter(o => !o.done).forEach(o => { const q = Math.max(0, o.qty - o.received); if (q > 0 && o.sku) vendor[o.sku] = (vendor[o.sku] || 0) + q; });
  return { jobs: jobs, vendor: vendor };
}

/** Sends pipelineForPlanner_ to the shipment planner (Settings → Blinkit Planner URL) when it changed, else hourly. */
function sendPipelineToPlanner_(force) {
  const s = getSettings_(), url = String(s.blinkitUrl || '').trim();
  if (!url || !s.inventorySecret) return false;
  const pipe = pipelineForPlanner_(), body = JSON.stringify(pipe);
  const hash = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, body));
  if (!force && pGet_('pipe_hash') === hash && Date.now() - Number(pGet_('pipe_at') || 0) < 3600000) return true;
  const res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain', muteHttpExceptions: true, followRedirects: true,
    payload: JSON.stringify({ action: 'productionPipeline', secret: s.inventorySecret, jobs: pipe.jobs, vendor: pipe.vendor }) });
  let r = null; try { r = JSON.parse(res.getContentText()); } catch (e) { r = null; }
  if (!r || !r.success) return false;
  pSet_('pipe_hash', hash); pSet_('pipe_at', String(Date.now()));
  return true;
}

/** Inventory SKUs for the Items screen (cached 10 minutes). */
/** Projections search (Dec 2026): every Inventory App SKU, and which are items of this app (can be made in Jaipur). */
function projectionSkus(token) {
  authStaff_(token, 'projections');
  let inv = [], err = '';
  try { inv = invSkuList_(); } catch (e) { err = e.message; }
  const items = itemMap_();
  return { inv: inv, items: Object.keys(items).filter(k => items[k].type !== 'PART'), error: err };
}
function inventorySkus(token) {
  authStaff_(token, 'masters');
  return invSkuList_();
}

/** Every SKU in the Inventory App's Master_SKU (cached 10 minutes). Throws when the Inventory App can't be reached. */
function invSkuList_() {
  const hit = cGet_('inv_skus');
  if (hit) return JSON.parse(hit);
  const out = inventoryCall_({ action: 'getSkuList' });
  const skus = out.skus || [];
  cPut_('inv_skus', JSON.stringify(skus), 600);
  return skus;
}

/** The Inventory App's spelling of a SKU ('' when it isn't there or the Inventory App can't be reached). */
function invSkuName_(sku) {
  const k = String(sku || '').trim().toUpperCase();
  if (!k) return '';
  let list = [];
  try { list = invSkuList_(); } catch (e) { list = []; }
  return String(list.filter(x => String(x).trim().toUpperCase() === k)[0] || '').trim();
}

/**
 * A SKU typed here that is not in the Inventory App yet: added there as a new SKU with 0 stock (its New SKU screen does
 * the same). Staff with store or masters. Returns its spelling there and the fresh SKU list.
 */
function addInventorySku(token, sku) {
  const u = authStaff_(token, 'store|masters');
  const name = String(sku || '').trim().replace(/\s+/g, ' ');
  if (name.length < 2) throw new Error('Type the SKU name.');
  const r = inventoryCall_({ action: 'addSku', sku: name, employee: u.name, comment: 'Added from the Production App by ' + u.name });
  if (!r.sku) throw new Error('The Inventory App did not add the SKU. Is it updated?');
  cDel_('inv_skus');
  log_(u, 'INVENTORY_SKU', r.sku, r.existed ? 'already in the Inventory App' : 'added to the Inventory App (0 stock)');
  return { sku: r.sku, existed: !!r.existed, list: fgSkuList(token) };
}

/**
 * SKUs for a finished goods bill: every SKU in the Inventory App (bought-in goods need not be made here). If the
 * Inventory App can't be reached, the Production app's own SKUs, so a bill can still be entered.
 */
function fgSkuList(token) {
  authStaff_(token, 'store|count|count2|projections'); // also the SKU boxes of repairs and SKU mapping
  const az = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' });
  try {
    return { skus: invSkuList_().slice().sort(az), from: 'inventory' };
  } catch (e) {
    return { skus: activeItems_().filter(i => i.type === 'SKU').map(i => i.code).sort(az), from: 'production', error: e.message };
  }
}

/* ------------------------------------------------------------------ */
/* Material issue (with the work order; 2 people) and balance          */
/* ------------------------------------------------------------------ */

function moveList(token) {
  const u = authStaff_(token, 'issue|confirm|reports');
  const names = karigarNames_(), mats = materialMap_();
  const list = readMoves_().slice(-300).reverse().map(m => Object.assign({}, m, {
    karigar: names[m.karigarId] || m.karigarId, material: (mats[m.materialCode] || {}).name || m.materialCode,
    unit: (mats[m.materialCode] || {}).unit || '', enteredByName: staffName_(m.enteredBy), confirmedByName: m.confirmedBy ? staffName_(m.confirmedBy) : '',
    canDecide: m.status === 'PENDING' && can_(u, 'confirm') && m.enteredBy !== u.id,
  }));
  return { list: list, karigars: readKarigars_().filter(k => k.active).map(k => ({ id: k.id, name: k.name })),
    materials: readMaterials_().filter(m => m.active), canIssue: can_(u, 'issue') };
}

/**
 * EXTRA material only (the material of a work order is issued automatically with it, see saveOrder). There are
 * no returns. data = { karigarId, lines: [{ material, qty }], note } — PENDING until a different person confirms.
 */
function saveMove(token, data) {
  const u = authStaff_(token, 'issue');
  data = data || {};
  const k = readKarigars_().filter(x => x.id === String(data.karigarId || '').toUpperCase() && x.active)[0];
  if (!k) throw new Error('Choose the karigar.');
  const mats = materialMap_();
  const lines = (data.lines || []).filter(l => l.material && Number(l.qty) > 0);
  if (!lines.length) throw new Error('Add at least one material with its quantity.');
  lines.forEach(l => { if (!mats[l.material]) throw new Error('Unknown material: ' + l.material); });
  const before = storeStockMap_();
  addMoves_(u, k, lines, String(data.note || 'Extra material').slice(0, 200), '');
  lowStockAlerts_(before);
  return moveList(token);
}

/** Writes material issues (PENDING: a different person confirms the hand-over). Returns the new IDs. */
function addMoves_(u, k, lines, note, workOrder, date) {
  if (!lines.length) return [];
  const ids = withLock_(() => {
    const sh = sheet_(SHEET.MOVES);
    let n = sh.getLastRow();
    const mats = materialMap_();
    const rows = lines.map(l => ['M-' + ('000' + (n++)).slice(-4), "'" + (date || todayStr_()), 'ISSUE', k.id, l.material, Number(l.qty), note,
      u.id, nowStr_(), workOrder ? 'CONFIRMED' : 'PENDING', workOrder ? u.id + ' (with the work order)' : '', workOrder ? nowStr_() : '', workOrder || '', (mats[l.material] || {}).unitCost === null || !mats[l.material] ? '' : mats[l.material].unitCost]);
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    forget_('moves');
    return rows.map(r => r[0]);
  });
  log_(u, 'ISSUE', ids.join(','), k.id + ' ' + k.name + (workOrder ? ' for ' + workOrder : '') + ': ' + lines.map(l => l.material + ' ' + l.qty).join(', '));
  return ids;
}

/** Confirms every pending material line of one lot at once (a different person than the one who entered them). */
function confirmLot(token, workOrder) {
  const u = authStaff_(token, 'confirm');
  const n = withLock_(() => {
    const list = readMoves_().filter(m => m.workOrder === workOrder && m.status === 'PENDING');
    if (!list.length) throw new Error('Nothing waiting for this lot.');
    if (list.some(m => m.enteredBy === u.id)) throw new Error('A different person must confirm.');
    list.forEach(m => sheet_(SHEET.MOVES).getRange(m.row, 10, 1, 3).setValues([['CONFIRMED', u.id, nowStr_()]]));
    forget_('moves');
    return list.length;
  });
  log_(u, 'CONFIRM_LOT_MATERIAL', workOrder, n + ' material line(s)');
  return moveList(token);
}

/** The second person confirms (or rejects) one material issue. */
function decideMove(token, id, ok) {
  const u = authStaff_(token, 'confirm');
  withLock_(() => {
    const m = readMoves_().filter(x => x.id === id)[0];
    if (!m || m.status !== 'PENDING') throw new Error('Already decided.');
    if (m.enteredBy === u.id) throw new Error('A different person must confirm.');
    sheet_(SHEET.MOVES).getRange(m.row, 10, 1, 3).setValues([[ok ? 'CONFIRMED' : 'REJECTED', u.id, nowStr_()]]);
    forget_('moves');
  });
  log_(u, ok ? 'CONFIRM_MOVE' : 'REJECT_MOVE', id, '');
  return moveList(token);
}

/**
 * Per karigar and material: confirmed issues − confirmed returns − used (good + rejected pieces × BOM).
 * There is no wastage allowance, so anything negative is flagged; so is material still with a karigar who
 * has no open work order.
 */
function materialBalances_() {
  return memo_('balances', () => {
    const bom = bomMap_(), mats = materialMap_(), names = karigarNames_();
    const by = {};
    const get = (kid, mat) => {
      const key = kid + '|' + mat;
      return by[key] = by[key] || { karigarId: kid, karigar: names[kid] || kid, material: mat,
        materialName: (mats[mat] || {}).name || mat, unit: (mats[mat] || {}).unit || '', issued: 0, returned: 0, used: 0, pending: 0, needed: 0 };
    };
    readMoves_().forEach(m => {
      const r = get(m.karigarId, m.materialCode);
      if (m.status === 'CONFIRMED') r[m.type === 'RETURN' ? 'returned' : 'issued'] += m.qty;
      else if (m.status === 'PENDING') r.pending += m.type === 'RETURN' ? -m.qty : m.qty;
    });
    readLines_().forEach(l => {
      (bom[l.item] || []).forEach(x => { get(l.karigarId, x.material).used += (l.good + l.rejected + (l.half || 0)) * x.qty; });
    });
    const openBy = {};
    ordersWithProgress_().filter(o => o.live).forEach(o => {
      openBy[o.karigarId] = true;
      (bom[o.item] || []).forEach(x => { get(o.karigarId, x.material).needed += o.remaining * x.qty; });
    });
    return Object.keys(by).map(k => {
      const r = by[k];
      ['issued', 'returned', 'used', 'pending', 'needed'].forEach(f => { r[f] = round3_(r[f]); });
      r.balance = round3_(r.issued - r.returned - r.used);
      r.toIssue = round3_(Math.max(0, r.needed - Math.max(0, r.balance)));
      r.flag = r.balance < -0.0005 ? 'Used more than was given: check the BOM and the issues'
        : (r.balance > 0.0005 && !openBy[r.karigarId] ? 'Material left with the karigar and no running lot: check' : '');
      return r;
    }).sort((a, b) => (a.karigar + a.material < b.karigar + b.material ? -1 : 1));
  });
}

function materialBalance(token) {
  const u = authStaff_(token, 'reports|issue|confirm|store');
  const last = {};
  readTakes_().forEach(t => { last[t.karigarId + '|' + t.material] = t; });
  return { list: materialBalances_().map(b => Object.assign({}, b, { lastTake: last[b.karigarId + '|' + b.material] || null })),
    canTake: can_(u, 'issue') || can_(u, 'confirm') || can_(u, 'store') };
}

/* ------------------------------------------------------------------ */
/* Machines (Machine Dashboard)                                        */
/* ------------------------------------------------------------------ */
// A machine runs one or more jobs (work orders, several SKUs given to the same karigar); one karigar works on one machine. 'Complete job' = count 1 of
// that work order: the machine is free at once and the job is marked completed at its final count (count 2),
// even with fewer pieces. A machine's next job is a work order with status NEXT (no rate, no material, not
// "in production"); it starts by itself when the machine is free, at count 1 (default) or count 2 (setting).

function readMachines_() {
  return memo_('machines', () => rows_(SHEET.MACHINES).map((r, i) => ({ row: i + 2, id: String(r[0]).trim().toUpperCase(),
    name: String(r[1] || '').trim() || String(r[0]).trim(), active: String(r[2]).trim().toUpperCase() !== 'NO', fixedId: String(r[5] || '').trim().toUpperCase() })).filter(m => m.id));
}

/** The karigar fixed to a machine ('' = none, or he is not active any more) and the machine a karigar is fixed to. */
function fixedMap_() {
  return memo_('fixedmap', () => {
    const act = {}, byM = {}, byK = {};
    readKarigars_().forEach(k => { if (k.active) act[k.id] = true; });
    readMachines_().filter(m => m.active && m.fixedId && act[m.fixedId]).forEach(m => { byM[m.id] = m.fixedId; byK[m.fixedId] = m.id; });
    return { byMachine: byM, byKarigar: byK };
  });
}
/** Fixes a karigar (with his helpers) to a machine, or frees it (karigarId ''). A karigar is fixed to one machine only. */
function setMachineKarigar(token, machineId, karigarId) {
  const u = authStaff_(token, 'machinesetup|masters');
  const m = readMachines_().filter(x => x.id === String(machineId || '').toUpperCase() && x.active)[0];
  if (!m) throw new Error('Machine not found.');
  const kid = String(karigarId || '').toUpperCase();
  const k = kid ? readKarigars_().filter(x => x.id === kid && x.active)[0] : null;
  if (kid && !k) throw new Error('Choose the karigar.');
  const sh = sheet_(SHEET.MACHINES);
  if (String(sh.getRange(1, 6).getValues()[0][0] || '') === '') sh.getRange(1, 6).setValue('Karigar').setFontWeight('bold').setBackground('#e8eefc');
  if (k) readMachines_().filter(x => x.id !== m.id && x.fixedId === k.id).forEach(x => sh.getRange(x.row, 6).setValue('')); // moved from another machine
  sh.getRange(m.row, 6).setValue(kid);
  forget_('machines');
  log_(u, 'MACHINE_KARIGAR', m.id, m.name + ': ' + (k ? 'fixed to ' + k.id + ' ' + k.name : 'not fixed') + (m.fixedId && m.fixedId !== kid ? ' (was ' + m.fixedId + ')' : ''));
  return machineView(token);
}

function machineNames_() {
  const m = {};
  readMachines_().forEach(x => { m[x.id] = x.name; });
  return m;
}

/** The first time: machines M1 … M20. */
function ensureMachines_(u) {
  if (readMachines_().length) return;
  withLock_(() => {
    forget_('machines');
    if (readMachines_().length) return;
    const rows = [];
    for (let i = 1; i <= 20; i++) rows.push(['M' + i, 'M' + i, 'Yes', u ? u.id : '', nowStr_()]);
    sheet_(SHEET.MACHINES).getRange(2, 1, rows.length, 5).setValues(rows);
    forget_('machines');
  });
}

const NEXT_MAX = 3; // next jobs a machine can have waiting (Next-1, Next-2, Next-3)
function machineState_() {
  return memo_('mstate', () => {
    const prog = ordersWithProgress_(), names = karigarNames_(), waiting = {};
    readBatches_().filter(b => b.status === 'COUNT2').forEach(b => b.count1.forEach(l => { if (l.wo) waiting[l.wo] = b; }));
    const view = o => {
      const w = waiting[o.id];
      const rq = readQtyReqs_().filter(x => x.wo === o.id && x.status === 'PENDING')[0];
      return { id: o.id, matShort: o.open ? orderMaterial_(o).filter(x => x.short > 0) : [],
        counted: o.open && readLines_().some(l => l.workOrder === o.id), given: o.open && !o.offMachine ? jobGiven_(o.id) : [], cutUsed: o.cutUsed,
        qtyReq: rq ? { id: rq.id, newQty: rq.newQty, oldQty: rq.oldQty, newItem: rq.newItem && rq.newItem !== o.item ? rq.newItem : '', reason: rq.reason, by: rq.by, byName: staffName_(rq.by), at: rq.at,
          material: o.open && !(rq.newItem && rq.newItem !== o.item) ? qtyChangeMaterial_(o, rq.newQty) : [] } : null, karigarId: o.karigarId, karigar: names[o.karigarId] || o.karigarId, item: o.item, qty: o.qty, received: o.received,
        remaining: o.remaining, extra: o.extra, date: o.date, target: o.target, late: o.late, rate: o.rate, offMachine: o.offMachine,
        batch: w ? w.id : '', count1By: w ? w.count1By : '', count1ByName: w ? staffName_(w.count1By) : '', count1At: w ? w.count1At : '' };
    };
    return readMachines_().map(m => {
      const mine = prog.filter(o => o.machine === m.id);
      // Next jobs: a queue of up to NEXT_MAX per machine (Dec 2026), started in the order they were planned.
      const jobs = mine.filter(o => o.open && !o.offMachine), nexts = mine.filter(o => o.next).sort((a, b) => a.row - b.row), next = nexts[0];
      const jv = jobs.map(view); // several SKUs can run on one machine at once (same karigar); job = the first
      return { id: m.id, name: m.name, active: m.active, job: jv[0] || null, jobs: jv, also: jobs.slice(1).map(o => o.id),
        pending: mine.filter(o => o.open && o.offMachine).map(view), next: next ? view(next) : null, nexts: nexts.map(view),
        hold: mine.filter(o => o.hold).map(o => Object.assign(view(o), { heldOn: o.heldOn, note: o.note })) };
    });
  });
}

/**
 * A work order's material: needed (BOM × qty), given (issued for it) and short. Material can be given short when a
 * job starts (not enough at hand); the rest is given later from the machine window.
 */
function orderMaterial_(o) {
  const given = memo_('givenbywo', () => {
    const g = {};
    readMoves_().forEach(m => {
      if (!m.workOrder || m.status === 'REJECTED' || (m.type === 'RETURN' && m.status !== 'CONFIRMED')) return;
      const k = m.workOrder + '|' + m.materialCode; g[k] = (g[k] || 0) + (m.type === 'RETURN' ? -m.qty : m.qty);
    });
    return g;
  });
  const mats = materialMap_();
  return (bomMap_()[o.item] || []).map(x => {
    const need = round3_(x.qty * o.qty), got = round3_(given[o.id + '|' + x.material] || 0);
    return { code: x.material, name: (mats[x.material] || {}).name || x.material, unit: (mats[x.material] || {}).unit || '', need: need, given: got,
      short: round3_(Math.max(0, need - got)), cr: ((mats[x.material] || {}).tags || []).indexOf('CR') >= 0 };
  });
}

/** issue = { materialCode: qty } typed in the confirmation window; missing codes get the full BOM quantity. */
function issueLines_(item, pieces, issue) {
  return (bomMap_()[item] || []).map(x => {
    const full = round3_(x.qty * pieces);
    const v = issue && Object.prototype.hasOwnProperty.call(issue, x.material) && issue[x.material] !== '' && issue[x.material] !== null ? Number(issue[x.material]) : full;
    if (!(v >= 0)) throw new Error('Enter a valid quantity for ' + x.material + '.');
    return { material: x.material, qty: round3_(v) };
  }).filter(l => l.qty > 0);
}

/** More pieces given to the karigar on a running job: the work order's quantity goes up and the extra material is given. */
function addOrderQty(token, id, extra, issue) {
  const u = authStaff_(token, 'machines|orders');
  if (u.role !== 'SUPER') throw new Error('Only an admin (super admin) can change a running job. Send a change request instead.');
  const n = Number(extra);
  if (!(n > 0) || n % 1) throw new Error('Enter how many more pieces.');
  const o = ordersWithProgress_().filter(x => x.id === id)[0];
  if (!o || o.status !== 'OPEN' || o.offMachine) throw new Error('Only a running job can get more pieces.');
  const k = readKarigars_().filter(x => x.id === o.karigarId)[0] || { id: o.karigarId, name: o.karigarId };
  const lines = issueLines_(o.item, n, issue);
  const before = storeStockMap_();
  sheet_(SHEET.ORDERS).getRange(o.row, 5).setValue(o.qty + n);
  forget_('orders');
  addMoves_(u, k, lines, 'Work order ' + id + ': +' + n + ' pieces', id, todayStr_());
  forget_('givenbywo');
  takeCutting_(id);
  log_(u, 'ORDER_QTY', id, o.item + ': ' + o.qty + ' → ' + (o.qty + n) + ' (+' + n + ' given to ' + k.name + ')');
  lowStockAlerts_(before);
  pushInProduction_();
  return machineView(token);
}

/** Material still short on a running job, given now: lines = { materialCode: qty }. */
function giveOrderMaterial(token, id, lines) {
  const u = authStaff_(token, 'machines|orders');
  const o = readOrders_().filter(x => x.id === id)[0];
  if (!o || o.status !== 'OPEN') throw new Error('Work order not found or not running.');
  const k = readKarigars_().filter(x => x.id === o.karigarId)[0] || { id: o.karigarId, name: o.karigarId };
  const bom = (bomMap_()[o.item] || []).map(x => x.material);
  const give = Object.keys(lines || {}).filter(c => Number(lines[c]) > 0).map(c => {
    if (bom.indexOf(c) < 0) throw new Error(c + ' is not in the BOM of ' + o.item + '.');
    return { material: c, qty: round3_(Number(lines[c])) };
  });
  if (!give.length) throw new Error('Enter the quantity given.');
  const before = storeStockMap_();
  addMoves_(u, k, give, 'Work order ' + id + ': short material given', id, todayStr_());
  forget_('givenbywo');
  lowStockAlerts_(before);
  return machineView(token);
}

/* ------------------------------------------------------------------ */
/* Change of a running job's quantity: requested, then approved         */
/* ------------------------------------------------------------------ */
// More or fewer pieces given to the karigar on a machine job. Someone asks for the new quantity (with a reason); a
// different person (or a super admin) approves it. Then the work order's quantity changes and so does its material:
// more pieces → the extra material is given (store goes down, cut pieces are taken when there are some); fewer pieces →
// the material of the pieces taken back is returned (store goes up; cut pieces go back to the Cutting Room).

function readQtyReqs_() {
  return memo_('qtyreqs', () => rows_(SHEET.QTY_REQS).map((r, i) => ({ row: i + 2, id: String(r[0]), wo: String(r[1]).trim(), karigarId: String(r[2] || ''),
    item: String(r[3] || ''), oldQty: Number(r[4]) || 0, newQty: Number(r[5]) || 0, reason: String(r[6] || ''), status: String(r[7] || 'PENDING').trim().toUpperCase(),
    by: String(r[8] || ''), at: String(r[9] || ''), decidedBy: String(r[10] || ''), decidedAt: String(r[11] || ''),
    newItem: String(r[12] || '').trim() })).filter(x => x.id && x.wo));
}

/** What the change does to the material: per BOM material, + to give / − to return (never more than was given). */
function qtyChangeMaterial_(o, newQty) {
  return orderMaterial_(o).map(x => {
    const per = o.qty ? x.need / o.qty : 0, want = round3_(per * newQty);
    // more: the extra pieces' material (anything still short stays pending as before); fewer: what was given beyond the new need
    return { code: x.code, name: x.name, unit: x.unit, cr: x.cr, change: newQty > o.qty ? round3_(per * (newQty - o.qty)) : -round3_(Math.max(0, x.given - want)) };
  }).filter(x => Math.abs(x.change) > 1e-9);
}

/**
 * Change a running job's quantity and / or product (Dec 2026). A super admin's change is applied at once; anyone else
 * sends a request that a super admin approves or rejects (🔔 alert).
 */
function requestQtyChange(token, wo, newQty, reason, newItem) {
  const u = authStaff_(token, 'machines|orders');
  const o = ordersWithProgress_().filter(x => x.id === wo)[0];
  if (!o || o.status !== 'OPEN') throw new Error('Only a running job can be changed.');
  const n = Number(newQty);
  if (!(n > 0) || n % 1) throw new Error('Enter the new quantity (pieces).');
  newItem = String(newItem || '').trim();
  if (newItem === o.item) newItem = '';
  if (newItem && !itemMap_()[newItem]) throw new Error('Unknown item: ' + newItem);
  if (newItem && (o.received || o.half)) throw new Error(o.received + ' pieces are already counted: the product cannot change. Complete this job and start a new one.');
  if (!newItem && n === o.qty) throw new Error('That is the quantity now.');
  if (n < o.received) throw new Error(o.received + ' pieces are already received: the quantity cannot be less.');
  reason = String(reason || '').trim();
  if (reason.length < 3) throw new Error('Write the reason.');
  if (readQtyReqs_().some(x => x.wo === wo && x.status === 'PENDING')) throw new Error(wo + ' already has a change waiting for approval.');
  const now = u.role === 'SUPER';
  if (now) applyJobChange_(u, wo, n, newItem, '');
  const id = withLock_(() => {
    const sh = sheetOrCreate_(SHEET.QTY_REQS);
    ensureHeaders_(sh, HEADERS[SHEET.QTY_REQS]);
    const id = nextId_(SHEET.QTY_REQS, 'QC-');
    sh.appendRow([id, wo, o.karigarId, o.item, o.qty, n, reason.slice(0, 200), now ? 'APPROVED' : 'PENDING', u.id, nowStr_(), now ? u.id : '', now ? nowStr_() : '', newItem]);
    forget_('qtyreqs');
    return id;
  });
  const what = jobChangeText_(o.item, o.qty, newItem, n);
  log_(u, now ? 'JOB_CHANGED' : 'QTY_REQUEST', id, wo + ' ' + what + ' | ' + reason);
  if (!now) alert_('JOB_CHANGE_REQUEST', u.name + ' asks to change ' + wo + ' (' + (karigarNames_()[o.karigarId] || o.karigarId) + '): ' + what + '. Reason: ' + reason + '. Approve or reject it in the Machine Dashboard.', wo);
  return machineView(token);
}

/* ------------------------------------------------------------------ */
/* Complete short and the wait list (jobs on hold)                     */
/* ------------------------------------------------------------------ */
// Complete short: the karigar gave back fewer pieces (199 of 200) and the rest will not come now. The job is marked
// completed (DONE, like a final count with fewer pieces), the machine is free and the next job starts. The missing
// pieces stay with the karigar as a balance (Karigar ledger), with their material. No count, photo or material check.
// Put on hold: the karigar has to switch to another product (a machine restriction …). The job leaves the machine
// (status HOLD) and keeps its quantity, rate and the material given; what is still to make stays "in production".
// It resumes later on the same machine with the same karigar (Resume, when that machine has no running job).

/** A running machine job that can be completed short or put on hold now (else an error that says why). */
function runningMachineJob_(id) {
  const o = ordersWithProgress_().filter(x => x.id === String(id || '').toUpperCase())[0];
  if (!o || o.status !== 'OPEN' || !o.machine || o.offMachine) throw new Error('Only a job running on a machine can be changed here.');
  const w = readBatches_().filter(b => b.status === 'COUNT2' && b.count1.some(l => l.wo === o.id))[0];
  if (w) throw new Error(o.id + ' is in count ' + w.id + ', waiting for count 2: finish or remove that count first.');
  if (readQtyReqs_().some(x => x.wo === o.id && x.status === 'PENDING')) throw new Error(o.id + ' has a quantity change waiting for approval: decide it first.');
  return o;
}

function addOrderNote_(o, text) {
  sheet_(SHEET.ORDERS).getRange(o.row, 7).setValue(String((o.note ? o.note + ' | ' : '') + text).slice(0, 500));
}

function completeShort(token, id, reason) {
  const u = authStaff_(token, 'machines');
  // Ending a job with fewer pieces works like a final count: only staff who can do count 1 (Dec 2026).
  if (!can_(u, 'count')) throw new Error('Complete short needs the Count 1 permission. Ask someone who counts the goods.');
  reason = String(reason || '').trim();
  if (reason.length < 3) throw new Error('Write the reason.');
  const o = withLock_(() => {
    const o = runningMachineJob_(id), short = o.qty - o.received, sh = sheet_(SHEET.ORDERS);
    sh.getRange(o.row, 6).setValue('DONE');
    sh.getRange(o.row, 12).setValue("'" + todayStr_());
    sh.getRange(o.row, 15).setValue("'" + nowStr_());
    addOrderNote_(o, 'Completed short ' + todayStr_() + ': ' + o.received + ' of ' + o.qty + ' received, ' + short + ' short (' + reason.slice(0, 150) + ')');
    forget_('orders');
    log_(u, 'JOB_COMPLETE_SHORT', o.id, o.item + ': ' + o.received + ' of ' + o.qty + ' received, ' + short + ' short stay with ' + o.karigarId + ' as a balance; ' + o.machine + ' is free | ' + reason);
    return o;
  });
  machineAdvance_(u);
  pushInProduction_();
  return machineView(token);
}

/** All the material a job has now (given − come back), also what is no longer in its item's BOM. */
function jobGiven_(wo) {
  const by = memo_('jobgiven', () => {
    const g = {};
    readMoves_().forEach(m => {
      if (!m.workOrder || m.status === 'REJECTED' || (m.type === 'RETURN' && m.status !== 'CONFIRMED')) return;
      const x = g[m.workOrder] = g[m.workOrder] || {};
      x[m.materialCode] = (x[m.materialCode] || 0) + (m.type === 'RETURN' ? -m.qty : m.qty);
    });
    return g;
  })[wo] || {}, mats = materialMap_();
  return Object.keys(by).map(c => ({ code: c, name: (mats[c] || {}).name || c, unit: (mats[c] || {}).unit || '', qty: round3_(by[c]) })).filter(x => x.qty > 0);
}

/**
 * Super admin: deletes running jobs started by mistake (one or several SKUs of a machine; all of them or none). Everything
 * comes back: the raw material to the store, the cut pieces to the Cutting Room. Not once pieces were counted (they are in
 * pay and inventory). The row stays as CANCELLED (numbers are never used twice), which no list or total shows.
 */
function deleteJobs(token, ids, reason) {
  const u = authStaff_(token, 'machines');
  if (u.role !== 'SUPER') throw new Error('Only an admin (super admin) can delete a running job.');
  ids = (Array.isArray(ids) ? ids : [ids]).map(x => String(x || '').toUpperCase()).filter((x, i, a) => x && a.indexOf(x) === i);
  if (!ids.length) throw new Error('Choose the job to delete.');
  reason = String(reason || '').trim();
  if (reason.length < 3) throw new Error('Write the reason.');
  const jobs = withLock_(() => {
    const list = ids.map(id => {
      const o = runningMachineJob_(id);
      if (readLines_().some(l => l.workOrder === o.id)) throw new Error(o.id + ' already has pieces counted, so it cannot be deleted. Change its quantity to the pieces received instead: the material of the rest comes back.');
      return Object.assign({}, o, { back: jobGiven_(o.id) });
    });
    const sh = sheet_(SHEET.ORDERS);
    list.forEach(o => {
      sh.getRange(o.row, 6).setValue('CANCELLED');
      sh.getRange(o.row, 12).setValue("'" + todayStr_());
      if (o.cutUsed) sh.getRange(o.row, 16).setValue(0);
      if (o.cutLate) sh.getRange(o.row, 17).setValue(0);
      addOrderNote_(o, 'Deleted ' + todayStr_() + ' (' + reason.slice(0, 150) + ')');
    });
    forget_('orders');
    return list;
  });
  jobs.forEach(o => {
    const k = readKarigars_().filter(x => x.id === o.karigarId)[0] || { id: o.karigarId, name: o.karigarId };
    returnMoves_(u, k, o.back.map(x => ({ material: x.code, qty: x.qty })), 'Work order ' + o.id + ' deleted', o.id, todayStr_(), 'job deleted');
    log_(u, 'JOB_DELETED', o.id, o.item + ' × ' + o.qty + ' on ' + o.machine + ' with ' + k.id + ' ' + k.name + ': ' + (o.back.length ? 'all its material came back' : 'no material had been given') +
      (o.cutUsed ? ', ' + o.cutUsed + ' cut pieces back to the Cutting Room' : '') + ' | ' + reason);
  });
  forget_('givenbywo');
  machineAdvance_(u);
  pushInProduction_();
  return machineView(token);
}

function holdJob(token, id, reason) {
  const u = authStaff_(token, 'machines');
  reason = String(reason || '').trim();
  if (reason.length < 3) throw new Error('Write the reason.');
  withLock_(() => {
    const o = runningMachineJob_(id), sh = sheet_(SHEET.ORDERS);
    sh.getRange(o.row, 6).setValue('HOLD');
    sh.getRange(o.row, 12).setValue("'" + todayStr_()); // on hold since
    addOrderNote_(o, 'On hold ' + todayStr_() + ' at ' + o.received + ' of ' + o.qty + ' (' + reason.slice(0, 150) + ')');
    forget_('orders');
    log_(u, 'JOB_HOLD', o.id, o.item + ': on hold at ' + o.received + ' of ' + o.qty + ', ' + o.remaining + ' still to make; ' + o.machine + ' is free | ' + reason);
  });
  machineAdvance_(u);
  return machineView(token);
}

function resumeJob(token, id) {
  const u = authStaff_(token, 'machines');
  withLock_(() => {
    const o = readOrders_().filter(x => x.id === String(id || '').toUpperCase())[0];
    if (!o || o.status !== 'HOLD') throw new Error('This job is not on hold.');
    const m = machineState_().filter(x => x.id === o.machine)[0];
    if (!m || !m.active) throw new Error((o.machine || 'Its machine') + ' is not in use any more.');
    if (m.job && m.job.karigarId !== o.karigarId) throw new Error(m.name + ' is running ' + m.job.id + ' (' + m.job.item + ') with ' + m.job.karigar + ': complete it or put it on hold first.');
    const k = readKarigars_().filter(x => x.id === o.karigarId)[0];
    if (!k || !k.active) throw new Error((k ? k.name : o.karigarId) + ' is not active.');
    const on = karigarMachine_(o.karigarId);
    if (on && on !== o.machine) throw new Error(k.name + ' is working on ' + (machineNames_()[on] || on) + ' now.');
    const sh = sheet_(SHEET.ORDERS);
    sh.getRange(o.row, 6).setValue('OPEN');
    sh.getRange(o.row, 12).setValue('');
    addOrderNote_(o, 'Resumed ' + todayStr_());
    forget_('orders');
    log_(u, 'JOB_RESUME', o.id, o.item + ' back on ' + o.machine + ' with ' + o.karigarId);
  });
  return machineView(token);
}

/**
 * ok = approve (applies it) or reject. Only a super admin approves or rejects (Dec 2026); the person who asked can
 * withdraw their own request.
 */
function decideQtyChange(token, id, ok) {
  const u = authStaff_(token, 'machines|orders');
  const q = readQtyReqs_().filter(x => x.id === id)[0];
  if (!q || q.status !== 'PENDING') throw new Error('This request is not waiting.');
  if (u.role !== 'SUPER' && (ok || q.by !== u.id)) throw new Error('Only an admin (super admin) can ' + (ok ? 'approve' : 'reject') + ' this change.');
  if (ok) applyJobChange_(u, q.wo, q.newQty, q.newItem, id);
  sheet_(SHEET.QTY_REQS).getRange(q.row, 8, 1, 5).setValues([[ok ? 'APPROVED' : 'REJECTED', q.by, q.at, u.id, nowStr_()]]);
  forget_('qtyreqs');
  log_(u, ok ? 'QTY_APPROVED' : q.by === u.id && u.role !== 'SUPER' ? 'QTY_WITHDRAWN' : 'QTY_REJECTED', id, q.wo + ': ' + jobChangeText_(q.item, q.oldQty, q.newItem, q.newQty));
  return machineView(token);
}

function jobChangeText_(item, oldQty, newItem, newQty) {
  return (newItem && newItem !== item ? item + ' × ' + oldQty + ' → ' + newItem + ' × ' + newQty : item + ': ' + oldQty + ' → ' + newQty);
}

/**
 * Changes a running job. Quantity: its raw material follows (more → the extra is given, fewer → what was given
 * beyond the new need comes back). Product (only before any piece is counted): all the material given for the old
 * product comes back to the store, the new product's material is given, its rate is today's karigar / standard rate,
 * and cut pieces of the old product go back to the Cutting Room.
 */
function applyJobChange_(u, wo, newQty, newItem, ref) {
  const o = ordersWithProgress_().filter(x => x.id === wo)[0];
  if (!o || o.status !== 'OPEN') throw new Error(wo + ' is not running any more: reject the request.');
  const itemChange = !!newItem && newItem !== o.item;
  if (itemChange && (o.received || o.half)) throw new Error(wo + ' already has pieces counted: the product cannot change. Complete it and start a new job.');
  if (itemChange && readBatches_().some(b => b.status === 'COUNT2' && b.count1.some(l => l.wo === wo))) throw new Error(wo + ' is being counted: the product cannot change now.');
  if (itemChange && !itemMap_()[newItem]) throw new Error('Unknown item: ' + newItem);
  if (newQty < o.received) throw new Error(o.received + ' pieces are already received: the quantity cannot be less.');
  const k = readKarigars_().filter(x => x.id === o.karigarId)[0] || { id: o.karigarId, name: o.karigarId };
  const before = storeStockMap_(), today = todayStr_(), note = 'Work order ' + o.id + ': ' + jobChangeText_(o.item, o.qty, itemChange ? newItem : '', newQty) + (ref ? ' (' + ref + ')' : '');
  const sh = sheet_(SHEET.ORDERS);
  if (itemChange) {
    const back = orderMaterial_(o).filter(x => x.given > 0).map(x => ({ material: x.code, qty: x.given }));
    const kr = karigarRateOn_(k.id, newItem, today), sr = standardRateOn_(newItem, today);
    const rate = kr !== null ? kr : sr, source = kr !== null ? 'KARIGAR' : sr !== null ? 'STANDARD' : '';
    sh.getRange(o.row, 4, 1, 2).setValues([[newItem, newQty]]);
    sh.getRange(o.row, 10, 1, 2).setValues([[rate === null ? '' : rate, source]]);
    if (o.cutUsed) sh.getRange(o.row, 16).setValue(0);
    if (o.cutLate) sh.getRange(o.row, 17).setValue(0);
    forget_('orders');
    if (back.length) returnMoves_(u, k, back, note, o.id, today);
    addMoves_(u, k, issueLines_(newItem, newQty, null), note, o.id, today);
    forget_('givenbywo');
    takeCutting_(o.id);
  } else {
    if (newQty === o.qty) throw new Error('That is the quantity now.');
    const mat = qtyChangeMaterial_(o, newQty);
    sh.getRange(o.row, 5).setValue(newQty);
    if (newQty < o.qty && o.cutUsed > newQty) sh.getRange(o.row, 16).setValue(newQty); // cut pieces go back
    forget_('orders');
    const give = mat.filter(x => x.change > 0).map(x => ({ material: x.code, qty: x.change }));
    if (give.length) addMoves_(u, k, give, note, o.id, today);
    const back = mat.filter(x => x.change < 0).map(x => ({ material: x.code, qty: -x.change }));
    if (back.length) returnMoves_(u, k, back, note, o.id, today);
    forget_('givenbywo');
    if (newQty > o.qty) takeCutting_(o.id);
  }
  lowStockAlerts_(before);
  pushInProduction_();
}

/** Material taken back from a karigar for a work order (confirmed at once: the store gets it back). */
function returnMoves_(u, k, lines, note, workOrder, date, why) {
  if (!lines.length) return [];
  const ids = withLock_(() => {
    const sh = sheet_(SHEET.MOVES), mats = materialMap_();
    let n = sh.getLastRow();
    const rows = lines.map(l => ['M-' + ('000' + (n++)).slice(-4), "'" + (date || todayStr_()), 'RETURN', k.id, l.material, round3_(Number(l.qty)), note,
      u.id, nowStr_(), 'CONFIRMED', u.id + ' (' + (why || 'quantity change') + ')', nowStr_(), workOrder || '', (mats[l.material] || {}).unitCost === null || !mats[l.material] ? '' : mats[l.material].unitCost]);
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    forget_('moves');
    return rows.map(r => r[0]);
  });
  log_(u, 'RETURN', ids.join(','), k.id + ' ' + k.name + (workOrder ? ' for ' + workOrder : '') + ': ' + lines.map(l => l.material + ' ' + l.qty).join(', '));
  return ids;
}

/** The machine a karigar is working on now ('' if none). */
function karigarMachine_(karigarId) {
  const m = machineState_().filter(x => x.job && x.job.karigarId === karigarId)[0];
  return m ? m.id : '';
}

function machineSummary_() {
  const st = machineState_().filter(m => m.active);
  return { total: st.length, running: st.filter(m => m.job).length, count2: st.filter(m => m.pending.length).length,
    late: st.filter(m => m.jobs.some(j => j.late)).length, idle: st.filter(m => !m.job && !m.pending.length).length };
}

/** Starts the next job of every free machine (count 1 or count 2 of the job before, per the setting). */
function machineAdvance_(u) {
  const mode = getSettings_().nextAt;
  machineState_().filter(m => m.active && !m.job && m.next).forEach(m => {
    if (mode === 'COUNT2' && m.pending.length) return;
    const on = karigarMachine_(m.next.karigarId);
    if (on && on !== m.id) return; // the karigar is still on another machine
    startOrder_(u, m.next.id);
  });
}

/** A planned (NEXT) work order starts: today's date and rate, its material is given to the karigar. */
function startOrder_(u, id, issueIn) {
  const o = readOrders_().filter(x => x.id === id)[0];
  if (!o || o.status !== 'NEXT') throw new Error('This job has already started or was removed.');
  const k = readKarigars_().filter(x => x.id === o.karigarId)[0] || { id: o.karigarId, name: o.karigarId };
  const today = todayStr_();
  const kr = karigarRateOn_(k.id, o.item, today), sr = standardRateOn_(o.item, today);
  const lot = o.rateSource === 'LOT' && o.rate !== null; // special rate given when it was planned
  const rate = lot ? o.rate : kr !== null ? kr : sr, source = lot ? 'LOT' : kr !== null ? 'KARIGAR' : sr !== null ? 'STANDARD' : '';
  const sh = sheet_(SHEET.ORDERS);
  sh.getRange(o.row, 2).setValue("'" + today);
  sh.getRange(o.row, 6).setValue('OPEN');
  sh.getRange(o.row, 10, 1, 2).setValues([[rate === null ? '' : rate, source]]);
  forget_('orders');
  addMoves_(u, k, issueLines_(o.item, o.qty, issueIn), 'Work order ' + id, id, today);
  takeCutting_(id);
  log_(u, 'START_ORDER', id, k.id + ' ' + k.name + ': ' + o.item + ' × ' + o.qty + (o.machine ? ' on ' + o.machine : '') + ' started at ' + (rate === null ? 'no rate' : rate));
  pushInProduction_();
}

function machineView(token) {
  const u = authStaff_(token, 'machines');
  ensureMachines_(u);
  const st = machineState_(), on = {}, fx = fixedMap_(), mn = machineNames_();
  st.forEach(m => { if (m.job) on[m.job.karigarId] = m.name; });
  const making = {};
  ordersWithProgress_().filter(o => o.open).forEach(o => { (making[o.karigarId] = making[o.karigarId] || []).indexOf(o.item) < 0 && making[o.karigarId].push(o.item); });
  return { list: st.filter(m => m.active).map(m => Object.assign({}, m, { fixedId: fx.byMachine[m.id] || '' })),
    karigars: readKarigars_().filter(k => k.active).map(k => ({ id: k.id, name: k.name, on: on[k.id] || '', away: k.away, team: k.team, label: k.label, machines: k.machines,
      fixed: fx.byKarigar[k.id] ? mn[fx.byKarigar[k.id]] || fx.byKarigar[k.id] : '', fixedId: fx.byKarigar[k.id] || '', balances: balanceLines_(k.id, making[k.id]) })),
    items: activeItems_(), nextAt: getSettings_().nextAt, canSetup: can_(u, 'machinesetup'), canCount: can_(u, 'count'), canCount2: can_(u, 'count2'), canRate: can_(u, 'masters'),
    me: u.id, today: todayStr_(), count2: getSettings_().count2, cut: cutReserve_(),
    bom: (() => { const b = bomMap_(), mats = materialMap_(), out = {}; Object.keys(b).forEach(i => { out[i] = b[i].map(x => ({ code: x.material,
      name: (mats[x.material] || {}).name || x.material, unit: (mats[x.material] || {}).unit || '', perPiece: x.qty, cr: ((mats[x.material] || {}).tags || []).indexOf('CR') >= 0 })); }); return out; })(),
    store: (() => { const st = storeStockMap_(), out = {}; Object.keys(st).forEach(c => { if (st[c].tracked) out[c] = round3_(st[c].inStore); }); return out; })() };
}

/** Changes a planned (NEXT) job: data = { karigarId, item, qty, target }. */
function saveNextOrder(token, id, data) {
  const u = authStaff_(token, 'machines|orders');
  data = data || {};
  const o = readOrders_().filter(x => x.id === id)[0];
  if (!o || o.status !== 'NEXT') throw new Error('This job has already started or was removed.');
  const k = readKarigars_().filter(x => x.id === String(data.karigarId || '').toUpperCase() && x.active)[0];
  if (!k) throw new Error('Choose the karigar.');
  const fx = fixedMap_();
  if (o.machine && fx.byMachine[o.machine] && fx.byMachine[o.machine] !== k.id) throw new Error((machineNames_()[o.machine] || o.machine) + ' is fixed to ' + (karigarNames_()[fx.byMachine[o.machine]] || '') + '.');
  if (fx.byKarigar[k.id] && o.machine && fx.byKarigar[k.id] !== o.machine) throw new Error(k.name + ' is fixed to ' + (machineNames_()[fx.byKarigar[k.id]] || '') + '.');
  if (!itemMap_()[data.item]) throw new Error('Choose the item.');
  const q = Number(data.qty);
  if (!(q > 0) || q % 1) throw new Error('Enter the quantity.');
  const target = data.target ? toDateStr_(data.target) : '';
  if (data.lotRate !== undefined && can_(u, 'masters')) {
    const sp = data.lotRate !== '' && data.lotRate !== null;
    if (sp && !(Number(data.lotRate) >= 0)) throw new Error('Enter a valid special rate.');
    sheet_(SHEET.ORDERS).getRange(o.row, 10, 1, 2).setValues([[sp ? Number(data.lotRate) : '', sp ? 'LOT' : '']]);
  }
  sheet_(SHEET.ORDERS).getRange(o.row, 3, 1, 3).setValues([[k.id, data.item, q]]);
  sheet_(SHEET.ORDERS).getRange(o.row, 14).setValue(target ? "'" + target : '');
  forget_('orders');
  log_(u, 'NEXT_ORDER_EDIT', id, o.karigarId + ' ' + o.item + ' × ' + o.qty + ' → ' + k.id + ' ' + data.item + ' × ' + q + (target ? ', target ' + target : ''));
  machineAdvance_(u);
  return true;
}

/** Starts a planned job now (its machine must be free). */
function startNextOrder(token, id, issue) {
  const u = authStaff_(token, 'machines|orders');
  const o = readOrders_().filter(x => x.id === id)[0];
  if (!o || o.status !== 'NEXT') throw new Error('This job has already started or was removed.');
  if (o.machine) {
    const m = machineState_().filter(x => x.id === o.machine)[0];
    if (m && m.job) throw new Error((m.name) + ' is still running ' + m.job.id + '. Complete it first.');
    const on = karigarMachine_(o.karigarId);
    if (on && on !== o.machine) throw new Error((karigarNames_()[o.karigarId] || o.karigarId) + ' is working on ' + (machineNames_()[on] || on) + '. One karigar, one machine.');
  }
  startOrder_(u, id, issue);
  return true;
}

function removeNextOrder(token, id) {
  const u = authStaff_(token, 'machines|orders');
  const o = readOrders_().filter(x => x.id === id)[0];
  if (!o || o.status !== 'NEXT') throw new Error('Only a job that has not started can be removed.');
  sheet_(SHEET.ORDERS).getRange(o.row, 6).setValue('CANCELLED');
  forget_('orders');
  log_(u, 'NEXT_ORDER_REMOVED', id, o.karigarId + ' ' + o.item + ' × ' + o.qty + (o.machine ? ' on ' + o.machine : ''));
  return true;
}

/** Target date of a work order ('' = none). */
function setOrderTarget(token, id, target) {
  const u = authStaff_(token, 'orders|machines');
  const o = readOrders_().filter(x => x.id === id)[0];
  if (!o) throw new Error('Work order not found.');
  const t = target ? toDateStr_(target) : '';
  if (target && !t) throw new Error('Enter a valid date.');
  sheet_(SHEET.ORDERS).getRange(o.row, 14).setValue(t ? "'" + t : '');
  forget_('orders');
  log_(u, 'ORDER_TARGET', id, (o.target || 'none') + ' → ' + (t || 'none'));
  return true;
}

/** Adds a machine (data.id empty) or renames one: data = { id, name }. */
function machineSave(token, data) {
  const u = authStaff_(token, 'machinesetup');
  data = data || {};
  ensureMachines_(u);
  const name = String(data.name || '').trim().slice(0, 40);
  const all = readMachines_();
  if (data.id) {
    const m = all.filter(x => x.id === String(data.id).toUpperCase())[0];
    if (!m) throw new Error('Machine not found.');
    if (!name) throw new Error('Enter the name.');
    if (all.some(x => x.id !== m.id && x.active && x.name.toLowerCase() === name.toLowerCase())) throw new Error('Another machine is called ' + name + '.');
    sheet_(SHEET.MACHINES).getRange(m.row, 2).setValue(name);
    forget_('machines');
    log_(u, 'MACHINE_RENAME', m.id, m.name + ' → ' + name);
    return machineView(token);
  }
  const n = all.reduce((a, x) => Math.max(a, Number((/^M(\d+)$/.exec(x.id) || [])[1]) || 0), 0) + 1, id = 'M' + n;
  const nm = name || id;
  if (all.some(x => x.active && x.name.toLowerCase() === nm.toLowerCase())) throw new Error('Another machine is called ' + nm + '.');
  sheet_(SHEET.MACHINES).appendRow([id, nm, 'Yes', u.id, nowStr_()]);
  forget_('machines');
  log_(u, 'MACHINE_ADD', id, nm);
  return machineView(token);
}

function machineRemove(token, id) {
  const u = authStaff_(token, 'machinesetup');
  const m = machineState_().filter(x => x.id === String(id || '').toUpperCase())[0];
  if (!m) throw new Error('Machine not found.');
  if (m.job || m.pending.length || m.next) throw new Error(m.name + ' has a job. Complete or remove its jobs first.');
  sheet_(SHEET.MACHINES).getRange(readMachines_().filter(x => x.id === m.id)[0].row, 3).setValue('No');
  forget_('machines');
  log_(u, 'MACHINE_REMOVE', m.id, m.name);
  return machineView(token);
}

/** Gone home (away = true) or present again. A karigar who is back gets their waiting next job started. */
function setKarigarAway(token, id, away) {
  const u = authStaff_(token, 'masters|machines');
  const k = readKarigars_().filter(x => x.id === String(id || '').toUpperCase())[0];
  if (!k) throw new Error('Karigar not found.');
  const sh = sheet_(SHEET.KARIGARS);
  if (String(sh.getRange(1, 8).getValues()[0][0] || '') === '') sh.getRange(1, 8).setValue('Gone Home').setFontWeight('bold').setBackground('#e8eefc');
  sh.getRange(k.row, 8).setValue(away ? "'" + todayStr_() : '');
  forget_('karigars');
  log_(u, away ? 'KARIGAR_AWAY' : 'KARIGAR_BACK', k.id, k.name + (away ? ' has gone home' : ' is back'));
  if (!away) machineAdvance_(u);
  return true;
}

/** When a machine's next job starts: 'COUNT2' (default) or 'COUNT1' of the job before. */
function machineSetting(token, at) {
  const u = authStaff_(token, 'machinesetup');
  setSetting_('Next Job Starts At', at === 'COUNT2' ? 'Count 2' : 'Count 1');
  log_(u, 'SETTING', 'Next Job Starts At', at === 'COUNT2' ? 'Count 2' : 'Count 1');
  machineAdvance_(u);
  return machineView(token);
}

/* ------------------------------------------------------------------ */
/* Cutting Room                                                        */
/* ------------------------------------------------------------------ */

const CUT_OPEN = ['DRAFT', 'TODAY', 'TODO', 'PLANNED']; // still to cut (Cutting Required)
function readCuttings_() {
  return memo_('cuttings', () => rows_(SHEET.CUTTINGS).map((r, i) => ({ row: i + 2, id: String(r[0]), date: toDateStr_(r[1]), item: String(r[2]).trim(),
    qty: Number(r[3]) || 0, materials: parseJson_(r[4], []), status: (x => (['DONE', 'CANCELLED', 'PLANNED', 'DRAFT', 'TODAY'].indexOf(x) >= 0 ? x : 'TODO'))(String(r[5]).trim().toUpperCase()),
    note: String(r[6] || ''), by: String(r[7] || ''), at: String(r[8] || ''), doneBy: String(r[9] || ''), doneAt: String(r[10] || ''),
    planned: toDateStr_(r[11]), priority: Number(r[12]) || 0, opening: String(r[13] || '').trim().toUpperCase() === 'YES' })).filter(c => c.id && c.item));
}

/** The CR-tagged materials of an item's BOM (per piece). */
function crMaterials_(item) {
  const mats = materialMap_();
  return (bomMap_()[item] || []).filter(x => mats[x.material] && mats[x.material].tags.indexOf('CR') >= 0)
    .map(x => ({ code: x.material, name: mats[x.material].name, unit: mats[x.material].unit, perPiece: x.qty, perRoll: perRoll_(mats[x.material]) }));
}

/** How much of a material (in its unit) one usual roll gives; 0 if it is not bought in rolls (or the size is not known). */
function perRoll_(m) {
  const c = m.conversion || {}, L = Number(c.length) || 0, W = Number(c.width) || 0, unit = String(m.unit || '').toLowerCase();
  if (m.purchaseType === 'ROLL') return unit === 'm' ? L : m.perPurchase || 0;
  if (m.purchaseType === 'METER' || m.purchaseType === 'SQM') return unit === 'm' ? L : unit === 'sq m' && W ? round4_(L * W) : 0;
  return 0;
}

/** Completed cutting not used yet, per item (pieces). */
function cutAvailable_() {
  const out = {};
  readCuttings_().filter(c => c.status === 'DONE').forEach(c => { out[c.item] = (out[c.item] || 0) + c.qty; });
  readOrders_().forEach(o => { if (o.cutUsed) out[o.item] = (out[o.item] || 0) - o.cutUsed; });
  return out;
}

/** A job (work order) starts: it takes completed cutting of its item, up to its quantity. */
function takeCutting_(id) {
  const o = readOrders_().filter(x => x.id === id)[0];
  if (!o || o.cutUsed >= o.qty) return;
  const take = Math.min(o.qty - o.cutUsed, Math.max(0, cutAvailable_()[o.item] || 0));
  if (!take) return;
  const sh = sheet_(SHEET.ORDERS);
  if (String(sh.getRange(1, 16).getValues()[0][0] || '') === '') sh.getRange(1, 16).setValue('Cut Used').setFontWeight('bold').setBackground('#e8eefc');
  sh.getRange(o.row, 16).setValue(o.cutUsed + take);
  forget_('orders');
}

/** Jobs on a machine or on hold. Old entries never use cutting. */
function cutJobs_(item) {
  return ordersWithProgress_().filter(o => o.live && (!item || o.item === item) && !/^Old entry/.test(o.note));
}

/**
 * Jobs already started when their cutting was completed take it too (Dec 2026): the oldest job first, each up to its
 * quantity, as at the start. item = only that SKU ('' = every SKU: the 5-minute job, for what was missed).
 */
function settleCutting_(u, item) {
  const avail = cutAvailable_();
  cutJobs_(item).sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.row - b.row).forEach(o => {
    const take = Math.min(o.qty - o.cutUsed, avail[o.item] || 0);
    if (!(take > 0)) return;
    const sh = sheet_(SHEET.ORDERS);
    ensureHeaders_(sh, HEADERS[SHEET.ORDERS]);
    sh.getRange(o.row, 16, 1, 2).setValues([[o.cutUsed + take, o.cutLate + take]]);
    avail[o.item] -= take;
    log_(u, 'CUTTING_USED', o.id, o.item + ': ' + take + ' cut pieces taken by the job already running');
  });
  forget_('orders');
}

// Jobs of before this day were made before every job took its cutting: a finished one is never deducted by itself.
const CUT_FROM = '2026-12-19';

/** Finished jobs take up to left cut pieces of the cutting ref, in the order given. */
function deductFinished_(u, list, left, ref) {
  list.forEach(o => {
    const take = Math.min(o.qty - o.cutUsed, left);
    if (!(take > 0)) return;
    const sh = sheet_(SHEET.ORDERS);
    ensureHeaders_(sh, HEADERS[SHEET.ORDERS]);
    sh.getRange(o.row, 16, 1, 2).setValues([[o.cutUsed + take, o.cutLate + take]]);
    left -= take;
    log_(u, 'CUTTING_USED', o.id, o.item + ': ' + take + ' cut pieces of ' + ref + ' deducted (the job was already finished)');
  });
  forget_('orders');
}

/**
 * A job owes its cutting from its start (Jan 2027): one that finished before its cutting was marked completed takes it
 * now, before the running jobs. Only when the cutting was entered (or cut) by the day the job finished; opening stock:
 * the job started after the day the pieces were counted. So a later cutting for stock is not used up by old jobs.
 */
function settleFinished_(u, id) {
  const c = readCuttings_().filter(x => x.id === id && x.status === 'DONE')[0];
  if (!c) return;
  const day = [c.at, c.doneAt].map(x => String(x || '').slice(0, 10)).filter(String).sort()[0] || c.date;
  deductFinished_(u, finishedNoCut_(c.item).filter(o => o.date >= CUT_FROM && (c.opening ? o.date > c.date : o.completedOn >= day)),
    Math.min(c.qty, Math.max(0, cutAvailable_()[c.item] || 0)), c.id);
}

/** Cut pieces per SKU: there (completed, not used) and how many of them are reserved for its Next jobs (and which). */
function cutReserve_() {
  const avail = cutAvailable_(), out = {};
  Object.keys(avail).forEach(i => { if (avail[i] > 0) out[i] = { available: avail[i], reserved: 0, jobs: [] }; });
  readOrders_().filter(o => o.status === 'NEXT' && out[o.item]).forEach(o => { const x = out[o.item]; x.reserved = Math.min(x.available, x.reserved + o.qty); x.jobs.push(o.id); });
  return out;
}

/**
 * A completed cutting had fewer pieces, or was another SKU (an admin corrected it, Jan 2027): the jobs that used those
 * pieces give them back, running ones first, then finished ones, the newest first. Returns [{ id, back }].
 */
function correctCutUsed_(u, item, need, ref) {
  const out = [];
  ordersWithProgress_().filter(o => o.item === item && o.cutUsed > 0)
    .sort((a, b) => (b.live ? 1 : 0) - (a.live ? 1 : 0) || String(b.date).localeCompare(String(a.date)) || b.row - a.row).forEach(o => {
      const back = Math.min(o.cutUsed, need);
      if (!(back > 0)) return;
      const sh = sheet_(SHEET.ORDERS);
      ensureHeaders_(sh, HEADERS[SHEET.ORDERS]);
      sh.getRange(o.row, 16, 1, 2).setValues([[o.cutUsed - back, Math.max(0, o.cutLate - back)]]);
      need -= back;
      out.push({ id: o.id, back: back });
      log_(u, 'CUTTING_USED', o.id, o.item + ': ' + back + ' cut pieces taken off (' + ref + ' was corrected)');
    });
  forget_('orders');
  return out;
}

/** Jobs that took cutting after their start: running ones first, then finished ones, the newest first. */
function lateJobs_(item) {
  return ordersWithProgress_().filter(o => o.item === item && o.cutLate > 0 && !o.cancelled)
    .sort((a, b) => (b.live ? 1 : 0) - (a.live ? 1 : 0) || String(b.date).localeCompare(String(a.date)) || b.row - a.row);
}

/** A completed cutting is undone: the jobs give back what they took late. */
function releaseLateCutting_(u, item, need) {
  lateJobs_(item).forEach(o => {
    const back = Math.min(o.cutLate, need);
    if (!(back > 0)) return;
    sheet_(SHEET.ORDERS).getRange(o.row, 16, 1, 2).setValues([[o.cutUsed - back, o.cutLate - back]]);
    need -= back;
    log_(u, 'CUTTING_USED', o.id, o.item + ': ' + back + ' cut pieces given back (the cutting was undone)');
  });
  forget_('orders');
}

/**
 * Per SKU: its CR materials, completed cutting available, the planned cutting dates (Cutting Room) and Next jobs;
 * OK / SHORT against the Next jobs.
 */
function nextJobsBlock_() {
  const avail = cutAvailable_(), prog = ordersWithProgress_(), names = karigarNames_(), mn = machineNames_(), by = {};
  const row = item => (by[item] = by[item] || { item: item, available: Math.max(0, avail[item] || 0), next: 0, nextJobs: [], planned: [], current: [] });
  // Current jobs (running or on hold): cut = the pieces they took, already off "available"; null = an old entry, which uses none.
  prog.filter(o => o.live).sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id))
    .forEach(o => row(o.item).current.push({ id: o.id, qty: o.qty, cut: /^Old entry/.test(o.note) ? null : o.cutUsed, hold: o.hold, karigar: names[o.karigarId] || o.karigarId, machine: o.machine ? mn[o.machine] || o.machine : '' }));
  prog.filter(o => o.next).sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id))
    .forEach(o => { const r = row(o.item); r.next += o.qty; r.nextJobs.push({ id: o.id, qty: o.qty, date: o.date, karigar: names[o.karigarId] || o.karigarId, machine: o.machine ? mn[o.machine] || o.machine : '' }); });
  Object.keys(avail).forEach(i => { if (avail[i] > 0) row(i); });
  readCuttings_().filter(c => c.status === 'PLANNED' || c.status === 'TODO').forEach(c => {
    const r = row(c.item);
    if (c.status === 'PLANNED' && c.planned) r.planned.push({ id: c.id, date: c.planned, qty: c.qty });
  });
  const cutOf = {}; readCuttings_().filter(c => c.status !== 'CANCELLED').forEach(c => { cutOf[c.item] = true; });
  return Object.keys(by).filter(i => crMaterials_(i).length || cutOf[i]).sort().map(i => { // SKUs cut in the cutting room
    const r = by[i];
    r.cr = crMaterials_(i).map(x => x.name);
    r.planned.sort((a, b) => a.date.localeCompare(b.date));
    r.status = r.next ? (r.available >= r.next ? 'OK' : 'SHORT') : '';
    r.reserved = Math.min(r.available, r.next); // kept for the Next jobs; deducted when they start
    r.free = r.available - r.reserved;
    r.short = r.next > r.available ? r.next - r.available : 0;
    return r;
  }).sort((a, b) => (b.next ? 1 : 0) - (a.next ? 1 : 0) || a.item.localeCompare(b.item));
}

/** The unit a material is bought in, for orders: rolls for fabric priced per meter (× the usual roll length), else the
 * purchase unit of its price (roll, pack, kg …) with how many BOM units one gives, else its own unit. */
function boughtAs_(m) {
  const L = Number((m.conversion || {}).length) || 0;
  if (m.purchaseType === 'METER' && L) return { unit: 'roll', per: perRoll_(m) || L };
  return { unit: m.purchaseUnit || m.unit, per: m.perPurchase || 1 };
}

function readPOrders_() {
  return memo_('porders', () => rows_(SHEET.PORDERS).map((r, i) => ({ row: i + 2, id: String(r[0]), material: String(r[1]).trim().toUpperCase(),
    supplier: String(r[2] || '').trim(), date: toDateStr_(r[3]), qty: Number(r[4]) || 0, purchaseUnit: String(r[5] || ''), units: Number(r[6]) || 0,
    status: (x => (['CLOSED', 'CANCELLED'].indexOf(x) >= 0 ? x : 'OPEN'))(String(r[7]).trim().toUpperCase()), note: String(r[8] || ''),
    by: String(r[9] || ''), at: String(r[10] || ''), closedBy: String(r[11] || ''), closedAt: String(r[12] || ''), closedBill: String(r[13] || ''),
    poNo: String(r[14] || '').trim(), rate: Number(r[15]) > 0 ? Number(r[15]) : null, expected: toDateStr_(r[16]) || '' }))
    .filter(o => o.id && o.material).map(o => Object.assign(o, { expected: o.expected || (o.date ? plusDaysStr_(o.date, 7) : '') })));
}

/**
 * Received on each order, worked out from the purchase bills (so an edited bill is followed): every bill line of a
 * material goes, oldest bill first, to the oldest order of the same supplier and material that was open then
 * (order date ≤ bill date, not closed by hand before the bill was entered, not full yet).
 */
function poState_() {
  return memo_('postate', () => {
    const list = readPOrders_().filter(o => o.status !== 'CANCELLED').map(o => Object.assign({}, o, { received: 0, bills: [], fills: [], filledAt: '' }))
      .sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at));
    const key = (m, sup) => m + '|' + String(sup || '').trim().toLowerCase();
    const by = {};
    list.forEach(o => (by[key(o.material, o.supplier)] = by[key(o.material, o.supplier)] || []).push(o));
    const lines = [];
    readBills_().forEach(b => b.lines.forEach(l => { const m = String(l.material || '').toUpperCase(); if (by[key(m, b.supplier)]) lines.push({ k: key(m, b.supplier), units: Number(l.units) || 0, date: b.date, at: b.at, bill: b.id }); }));
    lines.sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at)).forEach(l => {
      let left = l.units;
      by[l.k].forEach(o => {
        if (left <= 1e-9 || o.date > l.date || (o.status === 'CLOSED' && o.closedAt && o.closedAt < l.at) || o.received >= o.units - 1e-9) return;
        const take = Math.min(left, o.units - o.received);
        o.received = round3_(o.received + take); left -= take;
        if (o.bills.indexOf(l.bill) < 0) o.bills.push(l.bill);
        o.fills.push({ bill: l.bill, units: round3_(take) });
        if (o.received >= o.units - 1e-9) o.filledAt = l.date;
      });
    });
    list.forEach(o => {
      o.kind = 'RM';
      o.done = o.status === 'CLOSED' || o.received >= o.units - 1e-9;
      o.doneHow = o.status === 'CLOSED' && o.received < o.units - 1e-9 ? 'MANUAL' : o.done ? 'RECEIVED' : '';
      o.doneOn = o.status === 'CLOSED' ? String(o.closedAt).slice(0, 10) : o.filledAt;
    });
    return list;
  });
}

/* ------------------------------------------------------------------ */
/* PO App: purchase orders as PDFs, made there with its PO numbers      */
/* ------------------------------------------------------------------ */
// A Material Room order can become a PO in the PO App (its next PO #, its PDF layout). The PO App keeps each vendor's
// products with their Item # (= HSN) and rate: what it already has is not asked again. A PO edited there changes the
// orders here (quantity, rate), read again at most every 10 minutes. Settings: PO App URL + PO App Secret (= the PO
// App's Settings → API Secret).

function poApp_(body) {
  const s = getSettings_();
  if (!s.poAppUrl || !s.poAppSecret) throw new Error('The PO App is not connected (Stock & bills → Orders → connect).');
  const res = UrlFetchApp.fetch(s.poAppUrl, { method: 'post', contentType: 'text/plain', muteHttpExceptions: true, followRedirects: true,
    payload: JSON.stringify(Object.assign({ secret: s.poAppSecret }, body)) });
  let out;
  try { out = JSON.parse(res.getContentText()); } catch (e) { throw new Error('The PO App did not answer (HTTP ' + res.getResponseCode() + '). Is it updated?'); }
  if (!out || !out.success) throw new Error('PO App: ' + ((out && out.error) || 'refused the request.'));
  return out;
}

/** How an order goes on a PO: fabric by the meter in m at ₹ / m, anything else in its purchase unit (roll, pack, kg …). */
function poQtyOf_(o, m) {
  const meter = m && m.purchaseType === 'METER';
  return { qty: meter ? round3_(o.units) : round3_(o.qty), unit: meter ? 'm' : o.purchaseUnit, meter: meter };
}

/** Connects the PO App: its web-app link (/exec) and the shared secret (its Settings → API Secret). '' disconnects. */
function poAppLink(token, url, secret) {
  const u = authStaff_(token, 'store');
  url = String(url || '').trim(); secret = String(secret || '').trim() || getSettings_().poAppSecret;
  if (url && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) throw new Error('Paste the PO App\'s web-app link (https://script.google.com/…/exec).');
  const before = { url: getSettings_().poAppUrl, secret: getSettings_().poAppSecret };
  setSetting_('PO App URL', url); setSetting_('PO App Secret', url ? secret : '');
  if (url) {
    try { poApp_({ action: 'vendorInfo', vendor: '' }); }
    catch (e) { setSetting_('PO App URL', before.url); setSetting_('PO App Secret', before.secret); throw e; }
  }
  log_(u, 'SETTING', 'PO App', url ? 'connected' : 'disconnected');
  return storeView(token);
}

/**
 * Before a PO: per material, its HSN and rate from the PO App (that vendor's products, matched by the material's name);
 * hsnKnown / rateKnown = already there, so not asked. Else the rate starts at the material's last bought price.
 */
function poAppPrefill(token, supplier, codes, skus) {
  authStaff_(token, 'store|cutting|machines|projections');
  const r = poApp_({ action: 'vendorInfo', vendor: cleanSupplier_(supplier) });
  const prods = (r.vendor && r.vendor.products) || [], mats = materialMap_();
  // Finished goods (skus): the PO App's product with the SKU as its description, else the last finished goods bill price
  // of this vendor for it, else of any vendor.
  const sup = cleanSupplier_(supplier).toLowerCase(), fgLast = {};
  readFgBills_().slice().sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at)).forEach(b => b.lines.forEach(l => {
    const k = String(l.sku).toUpperCase();
    if (b.supplier.toLowerCase() === sup || !fgLast[k] || !fgLast[k].mine) fgLast[k] = { price: l.price, mine: b.supplier.toLowerCase() === sup };
  }));
  const hsnOf = x => (x.item && x.item.trim().toLowerCase() !== String(x.description || '').trim().toLowerCase() ? x.item.trim() : '');
  const fgLines = (skus || []).map(k => {
    const same = prods.filter(x => String(x.description || '').trim().toLowerCase() === String(k).trim().toLowerCase());
    const p = same.filter(x => hsnOf(x))[0] || same[0], hsn = p ? hsnOf(p) : '', last = fgLast[String(k).toUpperCase()];
    return { code: k, name: k, unit: 'pcs', hsn: hsn, hsnKnown: !!hsn, rate: p && p.rate > 0 ? p.rate : last ? last.price : '', rateKnown: !!(p && p.rate > 0), fg: true };
  });
  return { nextPoNumber: r.nextPoNumber, vendorKnown: !!r.vendor, whatsapp: (r.vendor && r.vendor.whatsapp) || '', lines: (codes || []).map(c => {
    const m = mats[String(c).toUpperCase()] || {}, name = String(m.name || c);
    // the vendor's product with this name; when it is there twice (with and without an HSN), the one with the HSN
    const hsnOf = x => (x.item && x.item.trim().toLowerCase() !== String(x.description || '').trim().toLowerCase() ? x.item.trim() : '');
    const same = prods.filter(x => String(x.description || '').trim().toLowerCase() === name.toLowerCase());
    const p = same.filter(x => hsnOf(x))[0] || same[0];
    const hsn = p ? hsnOf(p) : '';
    const meter = m.purchaseType === 'METER';
    return { code: m.code || c, name: name, unit: meter ? 'm' : boughtAs_(m).unit, hsn: hsn, hsnKnown: !!hsn, rate: p && p.rate > 0 ? p.rate : (m.price || ''), rateKnown: !!(p && p.rate > 0) };
  }).concat(fgLines) };
}

/**
 * One PO in the PO App for open orders of one vendor: data = { supplier, date, lines: [{ orderId, hsn, rate }] }.
 * Orders can be raw material (PO-…, Material Room) and finished goods (FO-…, Projections) on the same PO. Each order keeps
 * the PO # and the rate; each PO line carries its order id, so the PO App's edits and receipts match it exactly. The
 * order ids also go as the PO's ref: a retry after a timeout gets the PO already made, never a second one.
 * Returns the PO #, its PDF and what the WhatsApp share needs (the vendor's WhatsApp number from the PO App, the text).
 */
function createPoForOrders_(u, data) {
  const form = data.form ? cleanPoForm_(data.form) : null;
  const sup = cleanSupplier_(data.supplier), mats = materialMap_(), pos = poState_(), fgs = fgState_();
  const lines = (data.lines || []).map(l => {
    const fg = /^FO-/i.test(String(l.orderId || ''));
    const o = (fg ? fgs : pos).filter(x => x.id === l.orderId)[0];
    if (!o || o.done) throw new Error(l.orderId + ' is not an open order.');
    if (o.poNo) throw new Error(o.id + ' is already on PO ' + o.poNo + '.');
    const vend = fg ? o.vendor : o.supplier;
    if (vend.toLowerCase() !== sup.toLowerCase()) throw new Error(o.id + ' is an order of ' + vend + '.');
    const rate = Number(l.rate);
    const label = fg ? o.sku : (mats[o.material] || {}).name || o.material;
    if (!(rate > 0)) throw new Error('Enter the rate of ' + label + '.');
    const m = fg ? {} : mats[o.material] || {}, pq = fg ? { qty: o.qty, unit: 'pcs' } : poQtyOf_(o, m);
    return { o: o, fg: fg, m: m, label: label, qty: pq.qty, unit: pq.unit, hsn: String(l.hsn || '').trim().slice(0, 30), rate: rate };
  });
  if (!lines.length) throw new Error('Choose the orders for the PO.');
  ensurePoLinkCols_();
  const ref = 'PROD:' + lines.map(l => l.o.id).sort().join(',');
  const r = poApp_({ action: 'createPO', po: { vendor: sup, date: (form && form.date) || toDateStr_(data.date) || todayStr_(), ref: ref, form: form,
    items: lines.map(l => ({ item: l.hsn, description: l.label, qty: l.qty, price: l.rate, ref: l.o.id })) } });
  const rm = sheet_(SHEET.PORDERS), fo = sheet_(SHEET.PROD_ORDERS);
  lines.forEach(l => (l.fg ? fo.getRange(l.o.row, 12, 1, 2) : rm.getRange(l.o.row, 15, 1, 2)).setValues([["'" + r.poNumber, l.rate]]));
  forget_('porders', 'prodorders');
  log_(u, 'PO_APP_PO', 'PO ' + r.poNumber, sup + ': ' + lines.map(l => l.o.id + ' ' + l.label + ' @ ' + l.rate + (l.hsn ? ' HSN ' + l.hsn : '')).join(', ') + (r.existing ? ' (already made: the earlier request had reached the PO App)' : ''));
  const due = lines.map(l => l.o.expected).filter(String).sort().pop() || '';
  return { poNumber: r.poNumber, fileName: r.fileName, pdfBase64: r.pdfBase64, vendor: sup,
    wa: poWhatsApp_(r.poNumber, r.company, lines.map(l => ({ label: l.label, qty: l.qty, unit: l.unit })), due, r.whatsapp || '') };
}

/**
 * The WhatsApp message for a PO: "*PO 249* · Sethi Industries", one numbered line per item, the total pieces when all
 * are in pcs, the delivery date. number = the vendor's WhatsApp number in the PO App (10 digits get 91 in front); '' =
 * WhatsApp opens its share list and the staff pick the vendor.
 */
function poWhatsApp_(poNumber, company, items, due, number) {
  const allPcs = items.length && items.every(x => x.unit === 'pcs');
  const text = ['*PO ' + poNumber + '*' + (company ? ' · ' + company : ''), '']
    .concat(items.map((x, i) => (i + 1) + '. ' + x.label + ': ' + fmtNum_(x.qty) + ' ' + x.unit))
    .concat(allPcs && items.length > 1 ? ['*Total ' + fmtNum_(items.reduce((n, x) => n + x.qty, 0)) + ' pcs*'] : [])
    .concat(['', (due ? 'Please deliver by ' + dayLabel_(due) + '. ' : '') + 'PO PDF attached.']).join('\n');
  let n = String(number || '').replace(/[^\d]/g, '');
  if (n.length === 10) n = '91' + n;
  return { number: n.length >= 11 ? n : '', text: text };
}
function fmtNum_(n) { return String(Math.round((Number(n) || 0) * 1000) / 1000); }

/** A PO's PDF and WhatsApp message from the PO App (for the 💬 link next to a PO). */
function poAppShare(token, poNumber) {
  authStaff_(token, 'store|cutting|machines|reports|projections');
  poNumber = String(poNumber || '');
  const pdf = poApp_({ action: 'getPdf', poNumber: poNumber });
  const st = (poApp_({ action: 'poStatus', poNumbers: [poNumber] }).pos || [])[0] || {};
  if (st.missing) throw new Error('PO ' + poNumber + ' is not in the PO App any more.');
  const vi = poApp_({ action: 'vendorInfo', vendor: st.vendor || '' });
  const due = poState_().concat(fgState_()).filter(o => o.poNo === poNumber).map(o => o.expected).filter(String).sort().pop() || '';
  const items = (st.items || []).map(x => {
    const o = /^(PO|FO)-/.test(x.ref || '') ? poState_().concat(fgState_()).filter(y => y.id === x.ref)[0] : null;
    return { label: x.description || x.item, qty: x.qty, unit: o && o.kind === 'FG' ? 'pcs' : o ? poQtyOf_(o, materialMap_()[o.material] || {}).unit : '' };
  });
  return { poNumber: poNumber, fileName: pdf.fileName, pdfBase64: pdf.pdfBase64, vendor: st.vendor || '',
    wa: poWhatsApp_(poNumber, vi.company, items, due, (vi.vendor && vi.vendor.whatsapp) || '') };
}
function createPoForOrders(token, data) {
  const u = authStaff_(token, 'store|cutting|machines|projections');
  const po = createPoForOrders_(u, data || {});
  return Object.assign(storeView(token), { po: po });
}

/** The PDF of a PO from the PO App (made again there if its Drive copy was deleted). */
function poAppPdf(token, poNumber) {
  authStaff_(token, 'store|cutting|machines|reports');
  const r = poApp_({ action: 'getPdf', poNumber: String(poNumber || '') });
  return { fileName: r.fileName, pdfBase64: r.pdfBase64 };
}

/** Asked by the page after Material Room / Stock & bills are shown (never slows them): changed = the screen is redrawn. */
function poAppSync(token) {
  authStaff_(token, 'store|cutting|machines|reports');
  const before = JSON.stringify(readPOrders_().map(o => [o.id, o.qty, o.units, o.rate]));
  syncPoApp_(false);
  forget_('porders');
  return { changed: JSON.stringify(readPOrders_().map(o => [o.id, o.qty, o.units, o.rate])) !== before };
}

/**
 * POs changed in the PO App change their orders here: quantity (in the order's unit) and rate, per material (the PO
 * line with the material's name). At most every 10 minutes (force = now), also from the hourly sync.
 */
function syncPoApp_(force) {
  const s = getSettings_();
  if (!s.poAppUrl || !s.poAppSecret) return;
  if (!force && Date.now() - Number(pGet_('poapp_sync') || 0) < 600000) return;
  pSet_('poapp_sync', String(Date.now()));
  const open = poState_().filter(o => !o.done && o.poNo), openFg = fgState_().filter(o => !o.done && o.poNo);
  if (!open.length && !openFg.length) return;
  let r;
  try { r = poApp_({ action: 'poStatus', poNumbers: open.concat(openFg).map(o => o.poNo).filter((x, i, a) => a.indexOf(x) === i) }); } catch (e) { return; }
  const mats = materialMap_(), sh = sheet_(SHEET.PORDERS), fsh = sheet_(SHEET.PROD_ORDERS), by = {};
  (r.pos || []).forEach(p => { by[p.poNumber] = p; });
  // A PO line belongs to an order by its Ref (the order id, POs made from 14 Dec), else by the name (older POs).
  const linesOf = (p, id, name) => { const byRef = p.items.filter(x => x.ref === id); return byRef.length ? byRef : p.items.filter(x => !x.ref && String(x.description || '').trim().toLowerCase() === name); };
  let changed = 0;
  open.forEach(o => {
    const p = by[o.poNo]; if (!p || p.missing) return;
    const m = mats[o.material] || {}, name = String(m.name || o.material).toLowerCase();
    const it = linesOf(p, o.id, name);
    if (!it.length) return;
    const pq = it.reduce((n, x) => n + x.qty, 0), rate = it[0].price, ba = boughtAs_(m), meter = m.purchaseType === 'METER';
    const qty = meter ? round3_(pq / (ba.per || 1)) : round3_(pq), units = meter ? round3_(pq) : round3_(pq * (ba.per || 1));
    if (Math.abs(units - o.units) < 1e-6 && Math.abs(rate - (o.rate || 0)) < 1e-6) return;
    sh.getRange(o.row, 5).setValue(qty); sh.getRange(o.row, 7).setValue(units); sh.getRange(o.row, 16).setValue(rate);
    changed++;
    log_({ id: 'PO-APP', name: 'PO App' }, 'PO_APP_EDIT', o.id, 'PO ' + o.poNo + ' changed there: ' + o.units + ' → ' + units + ' ' + (m.unit || '') + ', rate ' + (o.rate || '–') + ' → ' + rate);
  });
  openFg.forEach(o => {
    const p = by[o.poNo]; if (!p || p.missing) return;
    const it = linesOf(p, o.id, o.sku.toLowerCase());
    if (!it.length) return;
    const qty = Math.round(it.reduce((n, x) => n + x.qty, 0)), rate = it[0].price;
    if (!(qty > 0) || (qty === o.qty && Math.abs(rate - (o.rate || 0)) < 1e-6)) return;
    fsh.getRange(o.row, 5).setValue(qty); fsh.getRange(o.row, 13).setValue(rate);
    changed++;
    log_({ id: 'PO-APP', name: 'PO App' }, 'PO_APP_EDIT', o.id, 'PO ' + o.poNo + ' changed there: ' + o.qty + ' → ' + qty + ' pcs, rate ' + (o.rate || '–') + ' → ' + rate);
  });
  if (changed) forget_('porders', 'prodorders');
}

/* ------------------------------------------------------------------ */
/* Vendor POs (14 Dec): finished goods orders filled by bills, the PO  */
/* status sent back to the PO App, deliver-by dates, bill checks,      */
/* the Vendors screen and the suggested raw material quantities        */
/* ------------------------------------------------------------------ */

/** The new columns (Expected, finished goods PO App No / Rate / Expected / Closed Bill): setup is not run by the deploy. */
function ensurePoLinkCols_() {
  if (pGet_('mig_polink') === '1') return;
  ensureHeaders_(sheet_(SHEET.PORDERS), HEADERS[SHEET.PORDERS]);
  ensureHeaders_(sheet_(SHEET.PROD_ORDERS), HEADERS[SHEET.PROD_ORDERS]);
  pSet_('mig_polink', '1');
}
/** Col 16 'PO Line' of the product orders (Dec 2026): the PO line an order is mapped to. */
function ensurePoLineCol_() {
  if (pGet_('mig_poline') === '1') return;
  ensureHeaders_(sheet_(SHEET.PROD_ORDERS), HEADERS[SHEET.PROD_ORDERS]);
  pSet_('mig_poline', '1');
}

/** Deliver by: the date given (not before the order date), else the order date + 7 days. */
function expectedOf_(day, want) {
  const w = toDateStr_(want);
  if (w && w < day) throw new Error('The deliver-by date cannot be before the order date.');
  return w || plusDaysStr_(day, 7);
}

/** Days late today (0 = not late) for an open order. */
function lateDays_(o) {
  if (o.done || !o.expected) return 0;
  const t = todayStr_();
  return o.expected < t ? Math.round((new Date(t + 'T12:00:00') - new Date(o.expected + 'T12:00:00')) / 86400000) : 0;
}

/** Changes an open order's deliver-by date (raw material PO-… or finished goods FO-…). */
function setOrderExpected(token, id, date) {
  const u = authStaff_(token, 'store|cutting|machines|projections');
  id = String(id || '');
  const fg = /^FO-/.test(id), o = (fg ? fgState_() : poState_()).filter(x => x.id === id)[0];
  if (!o || o.done) throw new Error('This order is not open.');
  const day = toDateStr_(date);
  if (!day) throw new Error('Choose the date.');
  if (day < o.date) throw new Error('The deliver-by date cannot be before the order date (' + o.date + ').');
  ensurePoLinkCols_();
  sheet_(fg ? SHEET.PROD_ORDERS : SHEET.PORDERS).getRange(o.row, fg ? 14 : 17).setValue("'" + day);
  forget_('porders', 'prodorders');
  log_(u, 'ORDER_EXPECTED', id, (fg ? o.sku : o.material) + ' from ' + (fg ? o.vendor : o.supplier) + ': deliver by ' + o.expected + ' → ' + day);
  if (o.poNo) poStatusPushSoon_();
  return { id: id, expected: day };
}

/**
 * Finished goods orders with what came, like poState_: every finished goods bill line goes, oldest bill first, to the
 * oldest order of the same vendor and SKU that was open then (order date ≤ bill date, not marked received by hand before
 * the bill was entered, not full yet). RECEIVED by hand = completed with what came.
 */
function fgState_() {
  return memo_('fgstate', () => {
    const list = readProdOrders_().filter(o => o.status !== 'CANCELLED').map(o => Object.assign({}, o, { kind: 'FG', received: 0, bills: [], fills: [], filledAt: '' }))
      .sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at));
    const key = (sku, v) => String(sku).trim().toUpperCase() + '|' + String(v || '').trim().toLowerCase();
    const by = {};
    list.forEach(o => (by[key(o.sku, o.vendor)] = by[key(o.sku, o.vendor)] || []).push(o));
    const lines = [];
    readFgBills_().forEach(b => b.lines.forEach(l => { const k = key(l.sku, b.supplier); if (by[k]) lines.push({ k: k, qty: Number(l.qty) || 0, date: b.date, at: b.at, bill: b.id }); }));
    lines.sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at)).forEach(l => {
      let left = l.qty;
      by[l.k].forEach(o => {
        if (left <= 1e-9 || o.date > l.date || (o.status === 'RECEIVED' && o.closedAt && o.closedAt < l.at) || o.received >= o.qty - 1e-9) return;
        const take = Math.min(left, o.qty - o.received);
        o.received += take; left -= take;
        if (o.bills.indexOf(l.bill) < 0) o.bills.push(l.bill);
        o.fills.push({ bill: l.bill, units: take });
        if (o.received >= o.qty - 1e-9) o.filledAt = l.date;
      });
    });
    list.forEach(o => {
      o.supplier = o.vendor; o.units = o.qty; // same names as the raw material orders
      o.done = o.status === 'RECEIVED' || o.received >= o.qty - 1e-9;
      o.doneHow = o.status === 'RECEIVED' && o.received < o.qty - 1e-9 ? 'MANUAL' : o.done ? 'RECEIVED' : '';
      o.doneOn = o.status === 'RECEIVED' ? String(o.closedAt).slice(0, 10) : o.filledAt;
    });
    return list;
  });
}

/** An open finished goods order as the pages show it. */
function fgOrderView_(o) {
  return { id: o.id, kind: 'FG', sku: o.sku, name: o.sku, unit: 'pcs', supplier: o.vendor, date: o.date, qty: o.qty, purchaseUnit: 'pcs', units: o.qty,
    received: o.received, left: Math.max(0, o.qty - o.received), note: o.note, bills: o.bills, per: 1, poNo: o.poNo || '', mapped: !!o.poLine, rate: o.rate,
    poQty: o.qty, poUnit: 'pcs', expected: o.expected, late: lateDays_(o) };
}

/**
 * The status of each PO made from here, sent to the PO App (its History shows it): Open, Part received, Received (every
 * line came in full) or Closed (completed by hand with less, or removed). Only changes are sent; at most once a minute
 * from a save (poStatusPushSoon_), and every 5 minutes from the background job.
 */
function poStatusPush_() {
  const s = getSettings_();
  if (!s.poAppUrl || !s.poAppSecret) return;
  const mats = materialMap_(), byPo = {};
  const add = (o, label, unit, ordered, got, removed) => {
    if (!o.poNo) return;
    (byPo[o.poNo] = byPo[o.poNo] || []).push({ o: o, label: label, unit: unit, ordered: ordered, got: got, removed: removed });
  };
  poState_().forEach(o => { const m = mats[o.material] || {}, per = o.units ? o.qty / o.units : 1, pq = poQtyOf_(o, m); add(o, m.name || o.material, pq.unit, pq.qty, pq.meter ? o.received : round3_(o.received * per), false); });
  readPOrders_().filter(o => o.status === 'CANCELLED').forEach(o => add(o, (mats[o.material] || {}).name || o.material, '', 0, 0, true));
  // An order only mapped to a line of a PO already in the PO App (🔗 Existing PO, 'PO Line' set) sends nothing: that PO
  // is not changed from here (Dec 2026). Removing such an order only removes the link; the PO stays as it is.
  fgState_().filter(o => !o.poLine).forEach(o => add(o, o.sku, 'pcs', o.qty, o.received, false));
  readProdOrders_().filter(o => o.status === 'CANCELLED' && !o.poLine).forEach(o => add(o, o.sku, 'pcs', 0, 0, true));
  const sent = parseJson_(pGet_('po_status_sent'), {}), updates = [];
  Object.keys(byPo).forEach(no => {
    const ls = byPo[no], live = ls.filter(x => !x.removed);
    let st, note;
    if (!live.length) { st = 'Closed'; note = 'Order removed in the Production App'; }
    else {
      const allDone = live.every(x => x.o.done), any = live.some(x => x.got > 1e-9), short = live.some(x => x.o.doneHow === 'MANUAL');
      st = allDone ? (short ? 'Closed' : 'Received') : any ? 'Part received' : 'Open';
      const late = live.filter(x => !x.o.done && lateDays_(x.o) > 0).map(x => x.o.expected).sort()[0];
      note = live.map(x => x.label + ' ' + fmtNum_(x.got) + ' of ' + fmtNum_(x.ordered) + (x.unit ? ' ' + x.unit : '')).join(' · ') +
        (short && allDone ? ' · completed with less' : '') + (late ? ' · late, was due ' + dayLabel_(late) : '');
    }
    if (sent[no] !== 'missing' && sent[no] !== st + '|' + note) updates.push({ poNumber: no, status: st, note: note });
  });
  if (!updates.length) return;
  for (let i = 0; i < updates.length; i += 50) {
    const part = updates.slice(i, i + 50);
    const r = poApp_({ action: 'poReceipt', updates: part });
    part.forEach(x => { sent[x.poNumber] = x.status + '|' + x.note; });
    (r.missing || []).forEach(no => { sent[no] = 'missing'; });
  }
  pSet_('po_status_sent', JSON.stringify(sent));
}
/** After a bill or an order changed: the PO App's status now (quietly; the 5-minute job catches anything missed). */
function poStatusPushSoon_() {
  if (Date.now() - Number(pGet_('po_push_at') || 0) < 60000) return;
  pSet_('po_push_at', String(Date.now()));
  try { poStatusPush_(); } catch (e) { /* next run */ }
}

/**
 * What a saved bill did to the vendor's orders, shown after saving (the bill is saved either way): lines not on any
 * order of this vendor, more than ordered, a rate different from the PO, and orders still waiting for the rest.
 * Only for vendors with open orders or orders this bill filled (vendors bought from without orders get no checks).
 */
function billChecks_(kind, billId) {
  const fg = kind === 'FG', b = (fg ? readFgBills_() : readBills_()).filter(x => x.id === billId)[0];
  if (!b) return [];
  const mats = materialMap_(), sup = b.supplier.trim().toLowerCase();
  const orders = (fg ? fgState_() : poState_()).filter(o => o.supplier.trim().toLowerCase() === sup && (!o.done || o.bills.indexOf(billId) >= 0 || o.closedBill === billId));
  if (!orders.length) return [];
  const out = [], seen = {};
  b.lines.forEach(l => {
    const code = fg ? String(l.sku).toUpperCase() : String(l.material).toUpperCase();
    if (seen[code]) return; seen[code] = true;
    const same = b.lines.filter(x => (fg ? String(x.sku).toUpperCase() : String(x.material).toUpperCase()) === code);
    const got = same.reduce((n, x) => n + (Number(fg ? x.qty : x.units) || 0), 0);
    const mine = orders.filter(o => (fg ? o.sku.toUpperCase() : o.material) === code);
    const name = fg ? l.sku : (mats[code] || {}).name || code, unit = fg ? 'pcs' : (mats[code] || {}).unit || '';
    const filled = mine.reduce((n, o) => n + o.fills.filter(f => f.bill === billId).reduce((a, f) => a + f.units, 0), 0);
    if (!mine.length) { out.push({ type: 'notOnPo', text: name + ' is not on any open order of ' + b.supplier + '.' }); return; }
    if (got - filled > 1e-6) out.push({ type: 'extra', text: name + ': ' + fmtNum_(round3_(got - filled)) + ' ' + unit + ' more than was still on order.' });
    const withRate = mine.filter(o => o.rate)[0];
    if (withRate) {
      const m = mats[code] || {}, price = Number(l.price) || 0;
      if (price && Math.abs(price - withRate.rate) > Math.max(0.01, withRate.rate * 0.005))
        out.push({ type: 'rate', text: name + ': bill rate ' + fmtNum_(price) + ', PO ' + withRate.poNo + ' rate ' + fmtNum_(withRate.rate) + (fg ? ' a piece' : m.purchaseType === 'METER' ? ' a m' : '') + '.' });
    }
  });
  orders.filter(o => !o.done && o.bills.indexOf(billId) >= 0).forEach(o => {
    const unit = fg ? 'pcs' : (mats[o.material] || {}).unit || '';
    out.push({ type: 'short', text: o.id + (o.poNo ? ' (PO ' + o.poNo + ')' : '') + ': ' + fmtNum_(o.received) + ' of ' + fmtNum_(o.units) + ' ' + unit + ' received, ' + fmtNum_(round3_(o.units - o.received)) + ' still to come.' });
  });
  return out;
}

/**
 * Stock & bills → Vendors: per vendor, its open orders (what is still to come, how many are late), how it delivered its
 * last 10 orders (on time = complete by the deliver-by date; average days from order to complete; completed with less),
 * the last price of what it sold, and a flag when it is often late or short.
 */
function vendorReport(token) {
  authStaff_(token, 'store|reports|masters|projections');
  const mats = materialMap_(), by = {};
  const get = name => { const k = name.trim().toLowerCase(); return by[k] = by[k] || { name: name.trim(), open: [], done: [], prices: {} }; };
  poState_().concat(fgState_()).forEach(o => { if (!o.supplier) return; const v = get(o.supplier); (o.done ? v.done : v.open).push(o); });
  readAllBills_().slice().sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at)).forEach(b => {
    if (!b.supplier) return;
    const v = get(b.supplier);
    v.lastBill = b.date;
    b.lines.forEach(l => {
      const fg = b.category === 'FG', k = fg ? l.sku : (mats[String(l.material).toUpperCase()] || {}).name || l.material;
      v.prices[k] = { item: k, price: l.price, per: fg ? 'piece' : l.byMeter ? 'm' : l.purchaseUnit || '', date: b.date };
    });
  });
  const days = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
  const list = Object.keys(by).map(k => by[k]).filter(v => v.open.length || v.done.length || Object.keys(v.prices).length).map(v => {
    const last = v.done.filter(o => o.doneOn).sort((a, b) => String(b.doneOn).localeCompare(String(a.doneOn))).slice(0, 10);
    const onTime = last.filter(o => o.expected && o.doneOn <= o.expected).length, short = last.filter(o => o.doneHow === 'MANUAL').length;
    const avg = last.length ? Math.round(last.reduce((n, o) => n + Math.max(0, days(o.date, o.doneOn)), 0) / last.length) : null;
    const late = v.open.filter(o => lateDays_(o) > 0);
    const flags = [];
    if (last.length >= 3 && onTime / last.length < 0.6) flags.push('Often late');
    if (short >= 2) flags.push('Often short');
    if (late.length) flags.push(late.length + ' late now');
    return { name: v.name, openCount: v.open.length, lateCount: late.length,
      open: v.open.map(o => ({ id: o.id, kind: o.kind, name: o.kind === 'FG' ? o.sku : (mats[o.material] || {}).name || o.material, left: fmtNum_(round3_(o.units - o.received)),
        unit: o.kind === 'FG' ? 'pcs' : (mats[o.material] || {}).unit || '', expected: o.expected, late: lateDays_(o), poNo: o.poNo || '' })),
      doneCount: last.length, onTime: onTime, short: short, avgDays: avg, flags: flags,
      prices: Object.keys(v.prices).map(k => v.prices[k]).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8), lastBill: v.lastBill || '' };
  }).sort((a, b) => b.lateCount - a.lateCount || b.openCount - a.openCount || a.name.localeCompare(b.name));
  return { list: list, today: todayStr_() };
}

/**
 * Material Room → Suggest: how much raw material to order for what the projections say to make in Jaipur. Per material:
 * Σ (pieces planned in Jaipur + still to plan of each Jaipur SKU, × its BOM) + Reserved (Next jobs) − Available − still to come on open orders,
 * rounded up to whole purchase units (rolls, packs …). Also the vendor it was last ordered from.
 */
function materialSuggest(token) {
  const u = authStaff_(token, 'cutting|reports|machines|store');
  const pj = projectionData_(u), bom = bomMap_(), need = {}, from = {};
  pj.list.forEach(x => {
    const pcs = x.plan.left + (x.source === 'JAIPUR' ? x.suggest : 0); // planned in Jaipur without a machine yet + still to plan
    if (pcs > 0) (bom[x.sku] || []).forEach(b => {
      need[b.material] = (need[b.material] || 0) + b.qty * pcs;
      (from[b.material] = from[b.material] || []).push({ sku: x.sku, pcs: pcs });
    });
  });
  const mr = materialRoom(token), lastSup = {};
  readPOrders_().forEach(o => { lastSup[o.material] = o.supplier; });
  const list = mr.cr.concat(mr.other).filter(x => need[x.code] || (x.tracked && x.projected < -1e-9)).map(x => {
    const plan = round3_(need[x.code] || 0), avail = x.tracked ? x.available : 0;
    const want = round3_(plan + x.reserved - avail - x.incoming);
    const per = x.perPurchase || 1, qty = want > 1e-9 ? Math.ceil(want / per - 1e-9) : 0;
    return { code: x.code, name: x.name, unit: x.unit, purchaseUnit: x.purchaseUnit, perPurchase: per, plan: plan, reserved: x.reserved,
      available: x.available, tracked: x.tracked, incoming: x.incoming, want: Math.max(0, want), qty: qty, skus: from[x.code] || [], supplier: lastSup[x.code] || '' };
  }).filter(x => x.qty > 0).sort((a, b) => a.name.localeCompare(b.name));
  return { list: list, stockError: pj.stockError, plannerError: pj.planner.error, days: pj.projDays };
}

/**
 * Material Room, per material (CR-tagged and the others): Base stock = in the store + Allocated; Allocated = given to
 * karigars for their running jobs and not made into goods yet; Available = in the store; Reserved = what the Next jobs
 * need (not given yet). Status: SHORT (Reserved > Available), LOW (nothing / below the reorder level), OK, NONE (no store
 * stock entered). Plus the open purchase orders and, per section, the history (completed and removed orders).
 */
function materialRoom(token) {
  const u = authStaff_(token, 'cutting|reports|machines|store');
  const st = storeStockMap_(), prog = ordersWithProgress_(), bom = bomMap_(), alloc = {}, res = {}, open = {};
  prog.filter(o => o.live).forEach(o => orderMaterial_(o).forEach(x => {
    const per = o.qty ? x.need / o.qty : 0;
    alloc[x.code] = (alloc[x.code] || 0) + Math.max(0, Math.min(x.given, per * o.remaining));
  }));
  // Next jobs' need; for CR materials only the pieces the cut pieces on hand do not cover (that fabric already left the
  // store when it was cut), oldest next job first.
  const cutLeft = cutAvailable_(), crTag = {};
  readMaterials_().forEach(x => { if (x.tags.indexOf('CR') >= 0) crTag[x.code] = true; });
  prog.filter(o => o.next).forEach(o => {
    const fromCut = Math.min(o.qty, Math.max(0, cutLeft[o.item] || 0));
    cutLeft[o.item] = (cutLeft[o.item] || 0) - fromCut;
    (bom[o.item] || []).forEach(x => { res[x.material] = (res[x.material] || 0) + x.qty * (crTag[x.material] ? o.qty - fromCut : o.qty); });
  });
  const pos = poState_(), mats = materialMap_(), names = {}, opening = readOpening_();
  pos.filter(o => !o.done).forEach(o => (open[o.material] = open[o.material] || []).push(o));
  const poView = o => ({ id: o.id, supplier: o.supplier, date: o.date, qty: o.qty, purchaseUnit: o.purchaseUnit, units: o.units, received: o.received, poNo: o.poNo || '', rate: o.rate,
    material: o.material, poQty: poQtyOf_(o, mats[o.material]).qty, poUnit: poQtyOf_(o, mats[o.material]).unit,
    note: o.note, bills: o.bills, doneHow: o.doneHow, doneOn: o.doneOn, byName: staffName_(o.by), closedByName: o.closedBy ? staffName_(o.closedBy) : '',
    expected: o.expected, late: lateDays_(o) });
  const rows = readMaterials_().filter(m => m.active).map(m => {
    names[m.code] = m.name;
    const x = st[m.code] || {}, tracked = !!x.tracked, available = tracked ? round3_(x.inStore) : null;
    const allocated = round3_(alloc[m.code] || 0), reserved = round3_(res[m.code] || 0);
    return { code: m.code, name: m.name, unit: m.unit, cr: m.tags.indexOf('CR') >= 0, tracked: tracked,
      purchaseUnit: boughtAs_(m).unit, perPurchase: boughtAs_(m).per,
      base: tracked ? round3_(available + allocated) : null, allocated: allocated, available: available, reserved: reserved,
      status: !tracked ? 'NONE' : reserved > available + 1e-9 ? 'SHORT' : available <= 0 || (m.reorder && available < m.reorder) ? 'LOW' : 'OK',
      short: tracked ? round3_(Math.max(0, reserved - available)) : 0, group: m.group, store: storeRow_(m, st, opening),
      incoming: round3_((open[m.code] || []).reduce((n, o) => n + Math.max(0, o.units - o.received), 0)),
      orders: (open[m.code] || []).map(poView) };
  }).sort((a, b) => a.name.localeCompare(b.name));
  // Projected = Available + still to come on open orders − Reserved for the Next jobs.
  rows.forEach(r => { r.projected = r.tracked ? round3_(r.available + r.incoming - r.reserved) : null; });
  const removed = readPOrders_().filter(o => o.status === 'CANCELLED').map(o => Object.assign({}, o, { received: 0, bills: [], doneHow: 'REMOVED', doneOn: String(o.closedAt).slice(0, 10) }));
  const hist = pos.filter(o => o.done).concat(removed).sort((a, b) => String(b.doneOn).localeCompare(String(a.doneOn))).slice(0, 300)
    .map(o => Object.assign(poView(o), { material: o.material, name: names[o.material] || (mats[o.material] || {}).name || o.material, unit: (mats[o.material] || {}).unit || '',
      cr: ((mats[o.material] || {}).tags || []).indexOf('CR') >= 0 }));
  return { cr: rows.filter(r => r.cr), other: rows.filter(r => !r.cr), historyCr: hist.filter(h => h.cr), historyOther: hist.filter(h => !h.cr),
    suppliers: supplierList_().map(x => x.name), canOrder: can_(u, 'store') || can_(u, 'cutting') || can_(u, 'machines'), today: todayStr_(),
    groups: rows.map(r => r.group).filter((g, i, a) => g && a.indexOf(g) === i).sort(), canStock: can_(u, 'store'),
    poApp: !!(getSettings_().poAppUrl && getSettings_().poAppSecret),
    canGroup: can_(u, 'masters') || can_(u, 'store') || can_(u, 'cutting') };
}

/**
 * A purchase order: data = { material, supplier (a saved one or a new one), date, qty (in the purchase unit), note,
 * expected (deliver by; order date + 7 days when empty), po: { rate, hsn } to also make the PO in the PO App }.
 */
function placeOrder(token, data) {
  const u = authStaff_(token, 'store|cutting|machines');
  data = data || {};
  const m = readMaterials_().filter(x => x.code === String(data.material || '').toUpperCase())[0];
  if (!m) throw new Error('Material not found.');
  const sup = cleanSupplier_(data.supplier);
  if (!sup) throw new Error('Choose or add the vendor.');
  const day = toDateStr_(data.date), q = Number(data.qty);
  if (!day) throw new Error('Choose the date the order was placed.');
  if (!(q > 0)) throw new Error('Enter the quantity ordered.');
  const exp = expectedOf_(day, data.expected);
  ensurePoLinkCols_();
  const ba = boughtAs_(m), name = saveSupplier_(u, sup), per = ba.per, pu = ba.unit, units = round3_(q * per);
  const id = withLock_(() => {
    const id = nextId_(SHEET.PORDERS, 'PO-');
    sheet_(SHEET.PORDERS).appendRow([id, m.code, name, "'" + day, q, pu, units, 'OPEN', String(data.note || '').slice(0, 200), u.id, nowStr_(), '', '', '', '', '', "'" + exp]);
    forget_('porders');
    return id;
  });
  log_(u, 'PURCHASE_ORDER', id, m.name + ': ' + q + ' ' + pu + (pu !== m.unit ? ' (' + units + ' ' + m.unit + ')' : '') + ' from ' + name + ' on ' + day + ', expected by ' + exp);
  if (data.po) { // also a PO in the PO App, with its PDF
    try {
      const po = createPoForOrders_(u, { supplier: name, date: day, lines: [{ orderId: id, hsn: data.po.hsn, rate: data.po.rate }] });
      return Object.assign(materialRoom(token), { po: po });
    } catch (e) { return Object.assign(materialRoom(token), { poError: id + ' is saved, but its PO could not be made: ' + (e.message || e) + ' (Stock & bills → Orders → Create PO)' }); }
  }
  return materialRoom(token);
}

/** Marks an open order completed by hand (e.g. the vendor sent less and nothing more is coming). */
function completeOrder(token, id) {
  const u = authStaff_(token, 'store|cutting|machines');
  const o = poState_().filter(x => x.id === id)[0];
  if (!o || o.done) throw new Error('This order is not open.');
  sheet_(SHEET.PORDERS).getRange(o.row, 8).setValue('CLOSED');
  sheet_(SHEET.PORDERS).getRange(o.row, 12, 1, 2).setValues([[u.id, nowStr_()]]);
  forget_('porders');
  log_(u, 'PURCHASE_ORDER_DONE', id, o.material + ' from ' + o.supplier + ': completed by hand with ' + o.received + ' of ' + o.units + ' received');
  if (o.poNo) poStatusPushSoon_();
  return materialRoom(token);
}

/** Removes an open order (placed by mistake / not coming). It stays in the history as removed. */
function removeOrder(token, id) {
  const u = authStaff_(token, 'store|cutting|machines');
  const o = poState_().filter(x => x.id === id)[0];
  if (!o || o.done) throw new Error('This order is not open.');
  if (o.received > 0) throw new Error('Something was already received on this order: mark it complete instead.');
  sheet_(SHEET.PORDERS).getRange(o.row, 8).setValue('CANCELLED');
  sheet_(SHEET.PORDERS).getRange(o.row, 12, 1, 2).setValues([[u.id, nowStr_()]]);
  forget_('porders');
  log_(u, 'PURCHASE_ORDER_REMOVED', id, o.material + ' from ' + o.supplier + ': ' + o.qty + ' ' + o.purchaseUnit);
  if (o.poNo) poStatusPushSoon_();
  return materialRoom(token);
}

/** Cut material from the rolls: rolls × roll size (the roll size saved with the cutting, else the usual one now). */
function cutActual_(c) {
  const mats = materialMap_();
  return c.materials.map(m => {
    const per = m.perRoll || (mats[m.code] ? perRoll_(mats[m.code]) : 0);
    // Actual cut: typed in (Edit actual cut), else rolls × roll size.
    const actual = m.actual !== undefined && m.actual !== null && m.actual !== '' ? round3_(Number(m.actual)) : m.rolls && per ? round3_(m.rolls * per) : null;
    return Object.assign({}, m, { perRoll: per, actual: actual, diff: actual === null ? null : round3_(actual - m.qty),
      diffPct: actual === null || !m.qty ? null : round2_(100 * (actual - m.qty) / m.qty) });
  });
}

/** '' when the SKU's BOM has a cutting-room (CR) material, else why not (shown with a yellow ⚠ in the Cutting Room). */
function cutSetupGap_(sku) {
  if (crMaterials_(sku).length) return '';
  if (!itemMap_()[sku]) return 'not in Items & rates yet: add it, then its BOM';
  if (!(bomMap_()[sku] || []).length) return 'no BOM yet';
  return 'its BOM has no cutting-room (CR) material';
}

/** Every SKU a cutting can be for: the Inventory App's SKUs and the Production App's active SKU items (Dec 2026). */
function cutSkus_() {
  const seen = {}, out = [];
  const add = c => { c = String(c || '').trim(); if (c && !seen[c.toUpperCase()]) { seen[c.toUpperCase()] = 1; out.push(c); } };
  activeItems_().forEach(i => { if (i.type === 'SKU' || crMaterials_(i.code).length) add(i.code); });
  try { invSkuList_().forEach(add); } catch (e) { /* the Inventory App can't be reached: the Production SKUs only */ }
  return out.sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}

function cuttingView(token) {
  const u = authStaff_(token, 'cutting|reports|machines');
  const items = cutSkus_().map(c => ({ code: c, cr: crMaterials_(c), gap: cutSetupGap_(c) }));
  const since = Utilities.formatDate(new Date(Date.now() - 30 * 864e5), tz_(), 'yyyy-MM-dd');
  // To cut in priority order (1 = cut first; dragged in the Cutting Room), then the ones without a priority, oldest first.
  const open = readCuttings_().filter(c => CUT_OPEN.indexOf(c.status) >= 0)
    .sort((a, b) => (a.priority || 1e9) - (b.priority || 1e9) || a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const list = open.concat(readCuttings_().filter(c => c.status === 'DONE' && String(c.doneAt || c.date).slice(0, 10) >= since).reverse())
    .map(c => Object.assign({}, c, { materials: cutActual_(c.materials.length || c.opening ? c : Object.assign({}, c, { materials: crMaterials_(c.item).map(x => ({ code: x.code, name: x.name, unit: x.unit, qty: round3_(x.perPiece * c.qty) })) })), byName: staffName_(c.by), doneByName: c.doneBy ? staffName_(c.doneBy) : '',
      gap: c.status === 'DONE' || c.materials.length ? '' : cutSetupGap_(c.item) }));
  const names = karigarNames_();
  return { items: items, list: list, block: nextJobsBlock_(), canCut: can_(u, 'cutting'), today: todayStr_(),
    finished: u.role === 'SUPER' ? finishedNoCut_('').map(o => ({ id: o.id, item: o.item, qty: o.qty, short: o.qty - o.cutUsed, date: o.date, done: o.completedOn, karigar: names[o.karigarId] || o.karigarId })) : [], // for ✏️ edit
    crCount: readMaterials_().filter(m => m.active && m.tags.indexOf('CR') >= 0).length };
}

/** data = { item, qty (pieces), note, date, today }: a cutting to be done (a Draft; today = straight into Cutting today). */
function saveCutting(token, data) {
  const u = authStaff_(token, 'cutting');
  data = data || {};
  const item = cutSkuName_(data.item);
  if (!item) throw new Error('Choose the SKU.');
  const cr = crMaterials_(item); // none yet (no BOM): saved anyway, the BOM is set up before it is completed
  const q = Number(data.qty);
  if (!(q > 0) || q % 1) throw new Error('Enter the quantity (pieces).');
  const date = data.date ? toDateStr_(data.date) : todayStr_();
  const rolls = data.rolls || {};
  const mats = cr.map(x => Object.assign({ code: x.code, name: x.name, unit: x.unit, qty: round3_(x.perPiece * q) },
    Number(rolls[x.code]) > 0 ? { rolls: Number(rolls[x.code]), perRoll: x.perRoll } : {}));
  const stockBefore = storeStockMap_();
  const id = withLock_(() => {
    const id = nextId_(SHEET.CUTTINGS, 'C-');
    const sh = sheet_(SHEET.CUTTINGS);
    ensureHeaders_(sh, HEADERS[SHEET.CUTTINGS]);
    const last = readCuttings_().filter(c => CUT_OPEN.indexOf(c.status) >= 0).reduce((n, c) => Math.max(n, c.priority || 0), 0);
    sh.appendRow([id, "'" + date, item, q, JSON.stringify(mats), data.today ? 'TODAY' : 'DRAFT', String(data.note || '').slice(0, 200), u.id, nowStr_(), '', '', '', last + 1]); // last in Cutting Required
    forget_('cuttings');
    return id;
  });
  lowStockAlerts_(stockBefore);
  log_(u, 'CUTTING', id, item + ' × ' + q + (data.today ? ' (straight into Cutting today)' : '') + ': ' + mats.map(m => m.name + ' ' + m.qty + ' ' + m.unit + (m.rolls ? ' (' + m.rolls + ' rolls)' : '')).join(', '));
  return cuttingView(token);
}

/** The SKU's spelling (a Production item or an Inventory App SKU, any case), '' when it is neither. */
function cutSkuName_(sku) {
  const k = String(sku || '').trim().toUpperCase();
  if (!k) return '';
  return cutSkus_().filter(x => x.toUpperCase() === k)[0] || Object.keys(itemMap_()).filter(x => x.toUpperCase() === k)[0] || '';
}

/**
 * Cut pieces that were already there before the app (Dec 2026): saved as completed cuttings marked Opening, so they
 * are available for the jobs at once and never take fabric from the store. lines = [{ item, qty }].
 */
function saveOpeningCuttings(token, data) {
  const u = authStaff_(token, 'cutting');
  data = data || {};
  const items = itemMap_(), date = data.date ? toDateStr_(data.date) : todayStr_(), note = String(data.note || '').trim().slice(0, 200);
  if (!date) throw new Error('Enter a valid date.');
  const lines = (data.lines || []).map(l => ({ item: String(l.item || '').trim(), qty: Number(l.qty) })).filter(l => l.item || l.qty);
  if (!lines.length) throw new Error('Add at least one SKU with its pieces.');
  lines.forEach(l => {
    const name = cutSkuName_(l.item);
    if (!name) throw new Error('Unknown SKU: ' + l.item);
    l.item = name;
    if (!(l.qty > 0) || l.qty % 1) throw new Error('Enter the pieces for ' + l.item + '.');
  });
  const ids = withLock_(() => {
    const sh = sheet_(SHEET.CUTTINGS);
    ensureHeaders_(sh, HEADERS[SHEET.CUTTINGS]);
    return lines.map(l => {
      const id = nextId_(SHEET.CUTTINGS, 'C-');
      const mats = crMaterials_(l.item).map(x => ({ code: x.code, name: x.name, unit: x.unit, qty: round3_(x.perPiece * l.qty) }));
      sh.appendRow([id, "'" + date, l.item, l.qty, JSON.stringify(mats), 'DONE', note || 'Opening stock (cut before the app)', u.id, nowStr_(), u.id, nowStr_(), '', '', 'YES']);
      forget_('cuttings');
      return id;
    });
  });
  log_(u, 'CUTTING_OPENING', ids.join(','), lines.map(l => l.item + ' × ' + l.qty).join(', ') + ' (cut before the app, as of ' + date + ')');
  ids.forEach(id => settleFinished_(u, id));
  lines.map(l => l.item).filter((x, i, all) => all.indexOf(x) === i).forEach(x => settleCutting_(u, x));
  return cuttingView(token);
}

/**
 * The cutting priority (Dec 2026): ids = the cuttings to cut in order (dragged in the Cutting Room); 1 = cut first.
 * Cuttings left out keep no priority (after the others).
 */
function setCuttingPriority(token, ids) {
  const u = authStaff_(token, 'cutting');
  ids = (ids || []).map(String);
  const all = readCuttings_(), open = all.filter(c => CUT_OPEN.indexOf(c.status) >= 0);
  if (ids.some(id => !open.some(c => c.id === id))) throw new Error('The list changed: open the Cutting Room again.');
  withLock_(() => {
    const sh = sheet_(SHEET.CUTTINGS);
    ensureHeaders_(sh, HEADERS[SHEET.CUTTINGS]);
    const col = all.length ? sh.getRange(2, 13, all[all.length - 1].row - 1, 1).getValues() : [];
    open.forEach(c => { col[c.row - 2][0] = ''; });
    ids.forEach((id, i) => { const c = open.filter(x => x.id === id)[0]; col[c.row - 2][0] = i + 1; });
    if (col.length) sh.getRange(2, 13, col.length, 1).setValues(col);
    forget_('cuttings');
  });
  log_(u, 'CUTTING_PRIORITY', '', ids.map((id, i) => (i + 1) + '. ' + id + ' ' + open.filter(x => x.id === id)[0].item).join(', '));
  return cuttingView(token);
}

/** Actual cut of a cutting's CR materials: lines = { code: { rolls, actual } } (blank = not known). */
function setCuttingActual(token, id, lines) {
  const u = authStaff_(token, 'cutting');
  const c = readCuttings_().filter(x => x.id === id)[0];
  if (!c || c.status === 'CANCELLED') throw new Error('Cutting not found.');
  writeCuttingActual_(u, c, lines);
  return cuttingView(token);
}

function writeCuttingActual_(u, c, lines) {
  const id = c.id;
  lines = lines || {};
  const mats = materialMap_();
  const num = v => (v === '' || v === null || v === undefined ? null : Number(v));
  const out = c.materials.map(m => {
    const l = lines[m.code] || {}, r = num(l.rolls), a = num(l.actual);
    if ((r !== null && !(r >= 0)) || (a !== null && !(a >= 0))) throw new Error('Enter valid numbers for ' + m.name + '.');
    const x = Object.assign({}, m);
    delete x.rolls; delete x.actual;
    if (r) { x.rolls = r; x.perRoll = m.perRoll || (mats[m.code] ? perRoll_(mats[m.code]) : 0); }
    if (a !== null) x.actual = round3_(a);
    return x;
  });
  sheet_(SHEET.CUTTINGS).getRange(c.row, 5).setValue(JSON.stringify(out));
  forget_('cuttings');
  log_(u, 'CUTTING_ACTUAL', id, c.item + ' × ' + c.qty + ': ' + out.map(m => m.name + ' ' + (m.actual !== undefined ? m.actual + ' ' + m.unit : m.rolls ? m.rolls + ' rolls' : '–')).join(', '));
}

/**
 * DRAFT = new, TODAY = cutting today, TODO = on the table, PLANNED (date = planned date), DONE = completed (date =
 * completed on), CANCELLED = removed (not
 * getting cut). A completed cutting can only change back while it is not used by a job.
 */
function setCuttingStatus(token, id, status, date, lines, qty, rest) {
  const u = authStaff_(token, 'cutting');
  const c = readCuttings_().filter(x => x.id === id)[0];
  if (!c) throw new Error('Cutting not found.');
  status = String(status || '').toUpperCase();
  if (['DRAFT', 'TODAY', 'TODO', 'PLANNED', 'DONE', 'CANCELLED'].indexOf(status) < 0) throw new Error('Choose the status.');
  if (c.status === 'CANCELLED') throw new Error('This cutting was removed.');
  if (c.opening && status !== 'CANCELLED' && status !== 'DONE') throw new Error(c.id + ' is opening stock (cut before the app): it can only be removed.');
  const day = date ? toDateStr_(date) : '';
  if (date && !day) throw new Error('Enter a valid date.');
  if (status === 'PLANNED' && !day) throw new Error('Choose the planned date.');
  const lacks = c.status === 'DONE' && status !== 'DONE' ? c.qty - (cutAvailable_()[c.item] || 0) : 0; // used by jobs
  if (lacks > lateJobs_(c.item).reduce((n, o) => n + o.cutLate, 0)) throw new Error('This cutting is already used by a job; it cannot be changed.');
  // Only part of it is cut now (Cutting today / Completed with fewer pieces, Dec 2026): this cutting becomes those
  // pieces and the rest stays as it was, as a new cutting (same place in Cutting Required).
  // Fewer pieces: the balance stays to cut, as a new line (completed with fewer, or rest 'DRAFT': a Draft in Cutting
  // Required; else as it was). More pieces than the line (Dec 2026): its quantity is raised.
  const q = qty === undefined || qty === null || qty === '' ? c.qty : Number(qty);
  const open = CUT_OPEN.indexOf(c.status) >= 0 && !c.opening && ['TODAY', 'TODO', 'DONE'].indexOf(status) >= 0;
  if (!(q > 0) || q % 1 || (q > c.qty && !open)) throw new Error('Enter the pieces: 1 to ' + c.qty + '.');
  if (q !== c.qty && !open) throw new Error('Only a cutting still to cut can change its pieces.');
  if (q !== c.qty && status === 'DONE' && !c.materials.length && !crMaterials_(c.item).length) throw new Error('⚠ Update the BOM of ' + c.item + ' first (' + cutSetupGap_(c.item) + '), then complete this cutting.');
  if (q !== c.qty) {
    const scale = (ms, n) => ms.map(m => { const x = Object.assign({}, m, { qty: round3_((Number(m.qty) || 0) * n / c.qty) }); delete x.rolls; delete x.actual; return x; });
    const was = c.qty, left = c.qty - q, sh0 = sheet_(SHEET.CUTTINGS);
    let note = '';
    if (left > 0) { // the balance always stays to cut (Dec 2026): Completed with fewer → back to Cutting Required as a Draft
      const st = rest === 'DRAFT' || status === 'DONE' ? 'DRAFT' : c.status;
      const newId = withLock_(() => {
        const nid = nextId_(SHEET.CUTTINGS, 'C-');
        sh0.appendRow([nid, "'" + c.date, c.item, left, JSON.stringify(scale(c.materials, left)), st, c.note, c.by, c.at, '', '', st === 'PLANNED' && c.planned ? "'" + c.planned : '', c.priority || '']);
        return nid;
      });
      note = ', the other ' + left + ' stay as ' + newId + ' (' + st + ')';
    } else note = ' (was ' + was + ')';
    c.materials = scale(c.materials, q); c.qty = q;
    sh0.getRange(c.row, 4, 1, 2).setValues([[q, JSON.stringify(c.materials)]]);
    forget_('cuttings');
    log_(u, 'CUTTING_QTY', id, c.item + ': ' + q + ' pcs (' + status + ')' + note);
  }
  if (status === 'DONE' && c.status !== 'DONE' && !c.materials.length && !c.opening) {
    const cr = crMaterials_(c.item);
    if (!cr.length) throw new Error('⚠ Update the BOM of ' + c.item + ' first (' + cutSetupGap_(c.item) + '), then complete this cutting.');
    c.materials = cr.map(x => ({ code: x.code, name: x.name, unit: x.unit, qty: round3_(x.perPiece * c.qty) }));
    sheet_(SHEET.CUTTINGS).getRange(c.row, 5).setValue(JSON.stringify(c.materials));
    forget_('cuttings');
  }
  if (status === 'DONE' && lines) writeCuttingActual_(u, c, lines); // rolls / actual cut entered when it is completed (Dec 2026)
  if (lacks > 0) releaseLateCutting_(u, c.item, lacks);
  const sh = sheet_(SHEET.CUTTINGS);
  if (String(sh.getRange(1, 12).getValues()[0][0] || '') === '') sh.getRange(1, 12).setValue('Planned Date').setFontWeight('bold').setBackground('#e8eefc');
  const doneDay = day || todayStr_();
  sh.getRange(c.row, 6).setValue(status);
  sh.getRange(c.row, 10, 1, 3).setValues([[status === 'DONE' ? u.id : '', status === 'DONE' ? "'" + (doneDay === todayStr_() ? nowStr_() : doneDay) : '',
    status === 'PLANNED' ? "'" + day : status === 'DONE' || status === 'CANCELLED' ? (c.planned ? "'" + c.planned : '') : '']]);
  forget_('cuttings');
  log_(u, 'CUTTING_' + status, id, c.item + ' × ' + c.qty + (status === 'TODAY' ? ' cutting today' : status === 'PLANNED' ? ' planned for ' + day : status === 'DONE' ? ' completed on ' + doneDay : '') + ' (was ' + c.status + ')');
  if (status === 'DONE') { if (c.status !== 'DONE') settleFinished_(u, id); settleCutting_(u, c.item); }
  return cuttingView(token);
}

/** Finished jobs (not old entries) that took less cutting than their pieces, of the last 60 days, oldest first. item = '' : every SKU. */
function finishedNoCut_(item) {
  const since = Utilities.formatDate(new Date(Date.now() - 60 * 864e5), tz_(), 'yyyy-MM-dd');
  return ordersWithProgress_().filter(o => o.done && !o.live && (!item || o.item === item) && o.cutUsed < o.qty && o.completedOn >= since && !/^Old entry/.test(o.note))
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.row - b.row);
}

/**
 * Super admin (Jan 2027): corrects the SKU and / or the pieces of a completed cutting or opening stock. What the jobs
 * used of it follows: too much used → taken off the jobs; more pieces or the new SKU → running jobs still short take
 * them. The job's own product, quantity and pay do not change. The actual cut entered stays (of the materials the new
 * SKU has too); the calculation follows the pieces. data = { item, qty, jobs }: jobs = finished jobs of that SKU that
 * were made from these pieces but never took them (the entry had another SKU then); they take them now, before the
 * running jobs. Only the ones the admin ticks: finished jobs of before cutting was deducted stay as they are.
 */
function editCutting(token, id, data) {
  const u = authStaff_(token, 'cutting');
  if (u.role !== 'SUPER') throw new Error('Only an admin (super admin) can edit a completed cutting.');
  data = data || {};
  const before = storeStockMap_();
  withLock_(() => {
    const c = readCuttings_().filter(x => x.id === String(id || ''))[0];
    if (!c || c.status !== 'DONE') throw new Error('Only a completed cutting can be edited here. Open the Cutting Room again.');
    const typed = String(data.item || '').trim(), item = typed.toUpperCase() === c.item.toUpperCase() ? c.item : cutSkuName_(typed), q = Number(data.qty);
    if (!item) throw new Error(typed ? 'Unknown SKU: ' + typed : 'Choose the SKU.');
    if (!(q > 0) || q % 1) throw new Error('Enter the pieces.');
    const other = item !== c.item;
    const pick = (data.jobs || []).map(String), fin = pick.length ? finishedNoCut_(item).filter(o => pick.indexOf(o.id) >= 0) : [];
    if (fin.length < pick.filter((x, i) => pick.indexOf(x) === i).length) throw new Error('A chosen job changed: open the Cutting Room again.');
    const same = !other && q === c.qty;
    if (same && !fin.length) throw new Error('Nothing was changed.');
    if (same && !((cutAvailable_()[item] || 0) > 0)) throw new Error('No cutting of ' + item + ' is available for these jobs.');
    let mats;
    if (other) {
      const cr = crMaterials_(item);
      if (!cr.length && !c.opening) throw new Error('⚠ Update the BOM of ' + item + ' first (' + cutSetupGap_(item) + ').');
      mats = cr.map(x => {
        const m = { code: x.code, name: x.name, unit: x.unit, qty: round3_(x.perPiece * q) }, old = c.materials.filter(y => y.code === x.code)[0] || {};
        ['rolls', 'perRoll', 'actual'].forEach(k => { if (old[k] !== undefined) m[k] = old[k]; });
        return m;
      });
    } else mats = c.materials.map(m => Object.assign({}, m, { qty: round3_((Number(m.qty) || 0) * q / c.qty) }));
    const gone = other ? c.qty : c.qty - q; // pieces this SKU no longer has
    const need = gone > 0 ? gone - Math.max(0, cutAvailable_()[c.item] || 0) : 0;
    sheet_(SHEET.CUTTINGS).getRange(c.row, 3, 1, 3).setValues([[item, q, JSON.stringify(mats)]]);
    forget_('cuttings');
    const jobs = need > 0 ? correctCutUsed_(u, c.item, need, c.id) : [];
    if (!same) log_(u, 'CUTTING_EDIT', c.id, c.item + ' × ' + c.qty + ' → ' + item + ' × ' + q + (c.opening ? ' (opening stock)' : '') +
      (jobs.length ? '; already used, taken off ' + jobs.map(j => j.id + ' ' + j.back).join(', ') : ''));
    deductFinished_(u, fin, Math.max(0, cutAvailable_()[item] || 0), c.id);
    settleCutting_(u, item);
  });
  forget_('orderprog');
  forget_('storemap');
  lowStockAlerts_(before);
  return cuttingView(token);
}

/** A material's group (Fabric, Foam …; '' = none): the Material Room filters by it. */
function setMaterialGroup(token, code, group) {
  const u = authStaff_(token, 'masters|store|cutting');
  const m = readMaterials_().filter(x => x.code === String(code || '').toUpperCase())[0];
  if (!m) throw new Error('Material not found.');
  group = String(group || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  const same = readMaterials_().filter(x => x.group && x.group.toLowerCase() === group.toLowerCase())[0];
  if (same) group = same.group; // the same spelling for the same group
  const sh = sheet_(SHEET.MATERIALS);
  if (String(sh.getRange(1, 15).getValues()[0][0] || '') === '') sh.getRange(1, 15).setValue('Group').setFontWeight('bold').setBackground('#e8eefc');
  sh.getRange(m.row, 15).setValue(group);
  forget_('materials');
  log_(u, 'MATERIAL_GROUP', m.code, m.name + ': ' + (m.group || 'none') + ' → ' + (group || 'none'));
  return { code: m.code, group: group };
}

/** CR (or another tag) on a material: on = true adds it, false removes it. */
function setMaterialTag(token, code, tag, on) {
  const u = authStaff_(token, 'masters');
  const m = readMaterials_().filter(x => x.code === String(code || '').toUpperCase())[0];
  if (!m) throw new Error('Material not found.');
  tag = String(tag || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,8}$/.test(tag)) throw new Error('A tag is 1 to 8 letters or digits.');
  const tags = m.tags.filter(t => t !== tag).concat(on ? [tag] : []);
  const sh = sheet_(SHEET.MATERIALS);
  if (String(sh.getRange(1, 14).getValues()[0][0] || '') === '') sh.getRange(1, 14).setValue('Tags').setFontWeight('bold').setBackground('#e8eefc');
  sh.getRange(m.row, 14).setValue(tags.join(', '));
  forget_('materials');
  log_(u, on ? 'TAG_ADD' : 'TAG_REMOVE', m.code, m.name + ': ' + tag);
  return { code: m.code, tags: tags };
}


/* ------------------------------------------------------------------ */
/* Projections: channel sales → what to make in Jaipur / order outside */
/* ------------------------------------------------------------------ */

const CHANNELS = ['Blinkit', 'Zepto', 'Swiggy', 'Amazon', 'Flipkart']; // the old sales uploads (no longer used)
// Projections come from the shipment planner (Blinkit planner): its "To ship (new) · All · Month" per our SKU.
const PLATFORMS = ['Blinkit', 'Swiggy', 'Zepto', 'Manual'];
const MAP_CHANNELS = ['Planner', 'Swiggy', 'Zepto']; // SKU mapping: planner SKUs and Swiggy / Zepto codes not linked there

/** SKUs compared loosely: spaces, dashes, dots and capitals do not matter (TR-2040 Black = tr2040black). */
function skuLoose_(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

/**
 * The shipment planner's projection (Projections → To ship (new) · All · Month, saved by the planner page when it is
 * opened), asked with the shared secret (the same as the Inventory App's), kept 10 minutes. Rows per our SKU (its
 * Travalate Inventory name): to ship in the next 30 days per platform and in all, Blinkit ROs made but not shipped yet,
 * per day; a Swiggy / Zepto code not linked to our SKU in the planner comes with linked = false and its code.
 */
function plannerProjection_() {
  const url = String(getSettings_().blinkitUrl || '').trim();
  if (!url) return { rows: [], error: 'NOLINK', savedAt: 0 };
  const hit = cGet_('pl_proj');
  if (hit) return JSON.parse(hit);
  let out;
  try {
    const res = UrlFetchApp.fetch(url, { method: 'post', contentType: 'text/plain', muteHttpExceptions: true, followRedirects: true,
      payload: JSON.stringify({ action: 'productionProjection', secret: getSettings_().inventorySecret }) });
    let r; try { r = JSON.parse(res.getContentText()); } catch (e) { throw new Error('The shipment planner did not answer (HTTP ' + res.getResponseCode() + '). Is it updated?'); }
    if (!r || !r.success) throw new Error((r && r.error) || (r && r.ok === false ? 'The shipment planner is not updated yet.' : 'The shipment planner refused the request.'));
    out = { error: '', savedAt: Number(r.savedAt) || 0, savedBy: r.savedBy || '', invAt: r.invAt || '', rows: r.rows || [] };
    cPut_('pl_proj', JSON.stringify(out), 600);
  } catch (e) { out = { rows: [], error: String(e.message || e), savedAt: 0 }; }
  return out;
}

/** The shipment planner's web-app link (/exec), checked before it is saved. */
function setBlinkitLink(token, url) {
  const u = authStaff_(token, 'projections');
  url = String(url || '').trim();
  if (url && !/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) throw new Error('Paste the shipment planner\'s web-app link (https://script.google.com/…/exec).');
  setSetting_('Blinkit Planner URL', url);
  cDel_('pl_proj');
  if (url) { const b = plannerProjection_(); if (b.error) { setSetting_('Blinkit Planner URL', ''); cDel_('pl_proj'); throw new Error(b.error); } }
  log_(u, 'SETTING', 'Blinkit Planner URL', url ? 'set' : 'removed');
  return projectionView(token);
}

function readChannelSales_() {
  return memo_('chsales', () => rows_(SHEET.CH_SALES).map(r => ({ channel: String(r[0]).trim(), csku: String(r[1]).trim(), name: String(r[2] || ''),
    qty: Number(r[3]) || 0, from: toDateStr_(r[4]), to: toDateStr_(r[5]), upload: String(r[6] || ''), file: String(r[7] || ''), by: String(r[8] || ''),
    at: String(r[9] || '') })).filter(x => x.channel && x.csku));
}
function readSkuMap_() {
  return memo_('skumap', () => { const m = {}; rows_(SHEET.SKU_MAP).forEach((r, i) => { const k = String(r[0]).trim() + '|' + String(r[1]).trim().toUpperCase(); if (String(r[1]).trim()) m[k] = { row: i + 2, sku: String(r[2] || '').trim() }; }); return m; });
}
function readProducts_() {
  return memo_('products', () => { const m = {}; rows_(SHEET.PRODUCTS).forEach((r, i) => { const k = String(r[0]).trim(); if (k) m[k.toUpperCase()] = { row: i + 2, sku: k,
    source: String(r[1] || '').trim().toUpperCase(), manMinutes: Number(r[2]) > 0 ? Number(r[2]) : null, note: String(r[3] || '') }; }); return m; });
}
function readProdOrders_() {
  return memo_('prodorders', () => rows_(SHEET.PROD_ORDERS).map((r, i) => ({ row: i + 2, id: String(r[0]), sku: String(r[1]).trim(), vendor: String(r[2] || ''),
    date: toDateStr_(r[3]), qty: Number(r[4]) || 0, status: String(r[5] || 'OPEN').trim().toUpperCase(), note: String(r[6] || ''), by: String(r[7] || ''),
    at: String(r[8] || ''), closedBy: String(r[9] || ''), closedAt: String(r[10] || ''), poNo: String(r[11] || '').trim(),
    rate: Number(r[12]) > 0 ? Number(r[12]) : null, expected: toDateStr_(r[13]) || '', closedBill: String(r[14] || ''), poLine: String(r[15] || '').trim() }))
    .filter(o => o.id).map(o => Object.assign(o, { expected: o.expected || (o.date ? plusDaysStr_(o.date, 7) : '') })));
}

/**
 * Pieces planned in Jaipur per SKU (by its upper case): { sku, planned, put (on machines since), left, by, at }. Every
 * work order of the SKU made after the plan (next, running, on hold or finished) uses it up; a removed one gives it back.
 * Old entries (backdated) were made before the plan and do not count.
 */
function jaipurPlans_() {
  return memo_('jplans', () => {
    const num = id => Number(String(id).replace(/\D/g, '')) || 0, out = {}, jobs = {};
    const plans = rows_(SHEET.JP_PLANS).filter(r => String(r[0]) && String(r[1]).trim());
    if (!plans.length) return out;
    readOrders_().filter(o => o.status !== 'CANCELLED' && !/^Old entry/.test(o.note)).forEach(o => {
      const k = o.item.toUpperCase(); (jobs[k] = jobs[k] || []).push({ n: num(o.id), qty: o.qty });
    });
    const use = (p, k, upTo) => { while ((jobs[k] || []).length && jobs[k][0].n <= upTo) { const q = Math.min(p.left, jobs[k].shift().qty); p.left -= q; p.put += q; } };
    Object.keys(jobs).forEach(k => jobs[k].sort((a, b) => a.n - b.n));
    plans.forEach(r => {
      const sku = String(r[1]).trim(), k = sku.toUpperCase(), q = Number(r[3]) || 0;
      const p = out[k] = out[k] || { sku: sku, planned: 0, put: 0, left: 0 };
      use(p, k, Number(r[4]) || 0);
      if (String(r[2]) === 'SET' || !p.left) { p.planned = p.left = q; p.put = 0; } else { p.planned += q; p.left += q; }
      p.by = String(r[5] || ''); p.at = String(r[6] || '');
    });
    Object.keys(out).forEach(k => use(out[k], k, Infinity));
    return out;
  });
}

/**
 * Projections → Plan → Jaipur Factory: data = { sku, qty } plans that many more pieces in Jaipur; no machine is chosen
 * (the jobs are given on the Machine Dashboard). { sku, qty, set: true } changes what is left to that (0 = removed).
 */
function planJaipur(token, data) {
  const u = authStaff_(token, 'projections');
  data = data || {};
  const sku = String(data.sku || '').trim(), q = data.qty === '' || data.qty === null || data.qty === undefined ? NaN : Number(data.qty);
  if (!sku) throw new Error('Product not found.');
  if (!(q >= (data.set ? 0 : 1)) || q % 1) throw new Error('Enter the total quantity.');
  const id = withLock_(() => {
    const id = nextId_(SHEET.JP_PLANS, 'JP-');
    sheet_(SHEET.JP_PLANS).appendRow([id, sku, data.set ? 'SET' : 'ADD', q, Number(nextId_(SHEET.ORDERS, 'W-').slice(2)) - 1, u.id, nowStr_()]);
    forget_('jplans');
    return id;
  });
  log_(u, 'JAIPUR_PLAN', id, sku + (data.set ? ': left to make changed to ' : ' × ') + q);
  if (!data.set) sourceIs_(token, sku, 'JAIPUR');
  return projectionView(token);
}

/** Where a product was planned last is its source (the filters of Projections and the suggested raw material use it). */
function sourceIs_(token, sku, source) {
  if ((readProducts_()[sku.toUpperCase()] || {}).source !== source) setProduct(token, sku, { source: source, quick: true });
}

/** Finished-goods stock per SKU from the Inventory App (latest value), kept 10 minutes; {} with a note if it cannot be reached. */
function finishedStock_() {
  const hit = cGet_('fg_stock');
  if (hit) return JSON.parse(hit);
  let out;
  try {
    const r = inventoryCall_({ action: 'getStockSnapshot' }), m = {};
    (r.stocks || []).forEach(x => { m[String(x.sku).trim().toUpperCase()] = Number(x.qty) || 0; });
    out = { stock: m, asOf: nowStr_(), error: '' };
    cPut_('fg_stock', JSON.stringify(out), 600);
  } catch (e) { out = { stock: {}, asOf: '', error: String(e.message || e) }; }
  return out;
}

/** Jaipur factory capacity: man hours a day (active karigars' teams) and the work already planned (running + next jobs + planned without a machine). */
function factoryLoad_() {
  const s = getSettings_(), prods = readProducts_();
  const teamF = readKarigars_().filter(k => k.active).reduce((n, k) => n + (k.team.main || 0) + k.team.helpers.reduce((a, h) => a + h, 0), 0);
  let load = 0; const missing = {};
  ordersWithProgress_().filter(o => o.live || o.next).forEach(o => {
    const p = prods[o.item.toUpperCase()], mm = p && p.manMinutes;
    const pcs = o.next ? o.qty : o.remaining;
    if (mm) load += pcs * mm / 60; else if (pcs) missing[o.item] = (missing[o.item] || 0) + pcs;
  });
  const plans = jaipurPlans_();
  Object.keys(plans).forEach(k => {
    const p = plans[k], mm = (prods[k] || {}).manMinutes;
    if (mm) load += p.left * mm / 60; else if (p.left) missing[p.sku] = (missing[p.sku] || 0) + p.left;
  });
  return { dailyManHours: round2_(s.shiftHours * teamF), monthManHours: round2_(s.shiftHours * s.workDays * teamF), workDays: s.workDays,
    shiftHours: s.shiftHours, loadHours: round2_(load), missing: Object.keys(missing).map(k => ({ item: k, pcs: missing[k] })) };
}

function projectionView(token) {
  const u = authStaff_(token, 'projections|reports');
  return projectionData_(u);
}
function projectionData_(u) {
  const s = getSettings_(), items = itemMap_(), prods = readProducts_(), map = readSkuMap_(), names = machineNames_();
  const ourSkus = {};
  Object.keys(items).forEach(c => { if (items[c].type !== 'PART') ourSkus[c.toUpperCase()] = c; });
  Object.keys(prods).forEach(k => { ourSkus[k] = prods[k].sku; });
  let invSkus = [];
  try { invSkus = JSON.parse(cGet_('inv_skus') || 'null') || inventoryCall_({ action: 'getSkuList' }).skus || []; cPut_('inv_skus', JSON.stringify(invSkus), 600); } catch (e) { invSkus = []; }
  invSkus.forEach(x => { const k = String(x).trim().toUpperCase(); if (k && !ourSkus[k]) ourSkus[k] = String(x).trim(); });
  const loose = {};
  Object.keys(ourSkus).forEach(k => { const l = skuLoose_(k); if (l && !loose[l]) loose[l] = ourSkus[k]; });
  const pp = plannerProjection_();
  // The planner's figures per our SKU: a planner SKU (its Travalate Inventory name) equal to one of ours maps by itself;
  // the others, and Swiggy / Zepto codes not linked in the planner, are listed to map here.
  const by = {}, unmapped = [];
  const row = sku => (by[sku] = by[sku] || { sku: sku, sales: {}, toShip: 0, blPlanned: 0, daily: 0 });
  pp.rows.forEach(x => {
    const ch = x.linked ? 'Planner' : x.plat, csku = String(x.linked ? x.sku : x.code || '').trim();
    if (!csku) return;
    const m = map[ch + '|' + csku.toUpperCase()];
    const sku = m ? m.sku : ourSkus[csku.toUpperCase()] || loose[skuLoose_(csku)] || (!x.linked && (ourSkus[String(x.sku).toUpperCase()] || loose[skuLoose_(x.sku)])) || '';
    if (!sku) { unmapped.push({ channel: ch, csku: csku, name: x.linked ? '' : x.sku, qty: (x.toShip || 0) + (x.blPlanned || 0) }); return; }
    const r = row(sku);
    PLATFORMS.forEach(p => { const q = Number(x[p.toLowerCase()]) || 0; if (q) r.sales[p] = (r.sales[p] || 0) + q; });
    r.toShip += Number(x.toShip) || 0; r.blPlanned += Number(x.blPlanned) || 0; r.daily += Number(x.rate) || 0;
  });
  const mapped = Object.keys(map).map(k => ({ channel: k.split('|')[0], csku: k.split('|').slice(1).join('|'), sku: map[k].sku })).filter(x => x.sku);
  // Stock, in production (running jobs still to make), Next jobs and vendor orders on the way.
  const fg = finishedStock_(), inProd = {}, next = {}, onOrder = {}, orders = {};
  ordersWithProgress_().forEach(o => {
    if (o.live) inProd[o.item] = (inProd[o.item] || 0) + o.remaining;
    if (o.next) (next[o.item] = next[o.item] || []).push({ id: o.id, qty: o.qty, machine: o.machine ? names[o.machine] || o.machine : '', target: o.target });
  });
  // On order = still to come on the open vendor orders (what their finished goods bills brought is in the stock already).
  fgState_().filter(o => !o.done).forEach(o => { onOrder[o.sku] = (onOrder[o.sku] || 0) + Math.max(0, o.qty - o.received); (orders[o.sku] = orders[o.sku] || []).push(o); });
  Object.keys(prods).forEach(k => row(prods[k].sku));
  const plans = jaipurPlans_(), noPlan = { planned: 0, put: 0, left: 0 };
  Object.keys(inProd).concat(Object.keys(next), Object.keys(onOrder)).forEach(k => { if (items[k] && items[k].type === 'PART') return; row(k); });
  const list = Object.keys(by).map(sku => {
    const r = by[sku], p = prods[sku.toUpperCase()] || {}, jaipur = !!items[sku];
    const stock = Object.prototype.hasOwnProperty.call(fg.stock, sku.toUpperCase()) ? fg.stock[sku.toUpperCase()] : null;
    const nx = (next[sku] || []).reduce((n, j) => n + j.qty, 0), pl = plans[sku.toUpperCase()] || noPlan;
    const pipe = (stock || 0) + (inProd[sku] || 0) + nx + pl.left + (onOrder[sku] || 0);
    const daily = round2_(r.daily), need = (r.toShip || 0) + (r.blPlanned || 0);
    // Needed = what the planner says to ship in the next 30 days + Blinkit ROs made but not shipped yet (still in our stock).
    return { sku: sku, name: (items[sku] || {}).name || '', sales: r.sales, toShip: r.toShip || 0, blPlanned: r.blPlanned || 0, total: need, daily: daily,
      stock: stock, inProd: inProd[sku] || 0, next: nx, nextJobs: next[sku] || [], onOrder: onOrder[sku] || 0,
      plan: { planned: pl.planned, put: pl.put, left: pl.left, at: pl.at || '', byName: pl.by ? staffName_(pl.by) : '' },
      orders: (orders[sku] || []).map(o => ({ id: o.id, vendor: o.vendor, date: o.date, qty: o.qty, note: o.note, received: o.received, poNo: o.poNo || '', mapped: !!o.poLine,
        expected: o.expected, late: lateDays_(o) })),
      cover: daily > 0 ? Math.floor(pipe / daily) : null, suggest: Math.max(0, Math.ceil(need - pipe)),
      jaipur: jaipur, source: p.source === 'VENDOR' ? 'VENDOR' : jaipur || p.source === 'JAIPUR' ? 'JAIPUR' : 'VENDOR', manMinutes: p.manMinutes || null };
  }).sort((a, b) => (b.suggest > 0) - (a.suggest > 0) || b.daily - a.daily || a.sku.localeCompare(b.sku));
  const st = machineState_().filter(m => m.active);
  const planner = { linked: !!s.blinkitUrl, error: pp.error === 'NOLINK' ? '' : pp.error, savedAt: pp.savedAt || 0, savedBy: pp.savedBy || '',
    invAt: pp.invAt || '', skus: pp.rows.length, pcs: pp.rows.reduce((n, x) => n + (Number(x.toShip) || 0) + (Number(x.blPlanned) || 0), 0) };
  return { channels: PLATFORMS, planner: planner, blinkitLinked: !!s.blinkitUrl, unmapped: unmapped.sort((a, b) => b.qty - a.qty), mapped: mapped,
    list: list, projDays: 30, stockError: fg.error, stockAsOf: fg.asOf, capacity: factoryLoad_(), skus: Object.keys(ourSkus).map(k => ourSkus[k]).sort(),
    machines: st.map(m => ({ id: m.id, name: m.name, job: m.job ? { id: m.job.id, item: m.job.item, karigarId: m.job.karigarId, karigar: m.job.karigar, remaining: m.job.remaining } : null,
      next: m.nexts.length >= NEXT_MAX ? m.next.id : '', nextCount: m.nexts.length, idle: !m.job && !m.pending.length })),
    karigars: readKarigars_().filter(k => k.active).map(k => ({ id: k.id, name: k.name })), suppliers: supplierList_().map(x => x.name),
    canEdit: can_(u, 'projections'), canPlan: can_(u, 'projections') && can_(u, 'machines'), today: todayStr_(),
    poApp: !!(s.poAppUrl && s.poAppSecret) };
}

/** The old sales uploads: the projections now come from the shipment planner (sheet Channel Sales is kept as it was). */
function uploadSales(token) {
  authStaff_(token, 'projections');
  throw new Error('Sales uploads are no longer used: the projections come from the shipment planner.');
}

/** A channel SKU → our SKU ('' removes the mapping). */
function mapSku(token, channel, csku, sku) {
  const u = authStaff_(token, 'projections');
  csku = String(csku || '').trim(); sku = String(sku || '').trim();
  if (!csku || (MAP_CHANNELS.indexOf(channel) < 0 && CHANNELS.indexOf(channel) < 0)) throw new Error('Channel SKU not found.');
  const ex = readSkuMap_()[channel + '|' + csku.toUpperCase()];
  const sh = sheet_(SHEET.SKU_MAP), row = [channel, csku, sku, u.id, nowStr_()];
  if (ex) sh.getRange(ex.row, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  forget_('skumap');
  log_(u, 'SKU_MAP', channel + ' ' + csku, (ex ? ex.sku || 'none' : 'none') + ' → ' + (sku || 'none'));
  return projectionView(token);
}

/** A product's source (JAIPUR / VENDOR) and man minutes per piece: data = { source, manMinutes }. */
function setProduct(token, sku, data) {
  const u = authStaff_(token, 'projections');
  sku = String(sku || '').trim(); data = data || {};
  if (!sku) throw new Error('Product not found.');
  const ex = readProducts_()[sku.toUpperCase()] || {};
  const source = data.source !== undefined ? (data.source === 'JAIPUR' ? 'JAIPUR' : 'VENDOR') : (ex.source || '');
  // Jaipur may be chosen for a SKU not in Items & rates yet: Projections shows a yellow ⚠ until it is added (Dec 2026).
  const mm = data.manMinutes !== undefined ? (data.manMinutes === '' || data.manMinutes === null ? '' : Number(data.manMinutes)) : (ex.manMinutes || '');
  if (mm !== '' && !(mm > 0)) throw new Error('Enter the man minutes per piece.');
  const sh = sheet_(SHEET.PRODUCTS), row = [ex.sku || sku, source, mm, ex.note || '', u.id, nowStr_()];
  if (ex.row) sh.getRange(ex.row, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  forget_('products');
  log_(u, 'PRODUCT', sku, (source ? 'source ' + source : '') + (mm !== '' ? ', ' + mm + ' man minutes per piece' : ''));
  if (data.quick) return { sku: sku, source: source, manMinutes: mm === '' ? null : mm }; // saved in the background: no new view
  return projectionView(token);
}

/**
 * An order of a finished product with another vendor: data = { sku, vendor, date, qty, note, expected (deliver by;
 * order date + 7 days when empty), po: { rate, hsn } to also make the PO in the PO App }.
 */
function productOrder(token, data) {
  const u = authStaff_(token, 'projections');
  data = data || {};
  if (data.poForm && data.poForm.vendor) data.vendor = data.poForm.vendor.name;
  if (data.poMap && !data.poMap.line) throw new Error('Choose the line of the SKU on PO ' + data.poMap.poNumber + '.');
  if (data.poMap) data.qty = Math.round(Number(data.poMap.line.qty) || 0); // mapped: the PO line's quantity is what is ordered
  const sku = String(data.sku || '').trim(), vendor = cleanSupplier_(data.vendor), q = Number(data.qty), day = toDateStr_(data.date) || todayStr_();
  if (data.poForm && !(Number(data.poForm.rate) > 0)) throw new Error('Enter the rate for the PO.');
  if (data.poMap && !String(data.poMap.poNumber || '').trim()) throw new Error('Choose the PO.');
  if (!sku) throw new Error('Product not found.');
  if (!vendor) throw new Error('Choose or add the vendor.');
  if (!(q > 0) || q % 1) throw new Error('Enter the quantity.');
  const exp = expectedOf_(day, data.expected);
  ensurePoLinkCols_();
  const name = saveSupplier_(u, vendor);
  const id = withLock_(() => {
    const id = nextId_(SHEET.PROD_ORDERS, 'FO-');
    sheet_(SHEET.PROD_ORDERS).appendRow([id, sku, name, "'" + day, q, 'OPEN', String(data.note || '').slice(0, 200), u.id, nowStr_(), '', '', '', '', "'" + exp, '']);
    forget_('prodorders');
    return id;
  });
  log_(u, 'PRODUCT_ORDER', id, sku + ' × ' + q + ' from ' + name + ' on ' + day + ', expected by ' + exp);
  sourceIs_(token, sku, 'VENDOR');
  if (data.poForm || data.poMap) { // the PO form (a new PO) or a PO that is already there
    try {
      const po = data.poForm ? createPoForOrders_(u, { supplier: name, date: day, form: data.poForm, lines: [{ orderId: id, hsn: data.poForm.hsn, rate: data.poForm.rate }] })
        : mapOrderPo_(u, id, data.poMap);
      return Object.assign(projectionView(token), { po: po, orderId: id });
    } catch (e) { return Object.assign(projectionView(token), { orderId: id, poError: id + ' is saved, but ' + (data.poMap ? 'it could not be mapped to PO ' + data.poMap.poNumber : 'its PO could not be made') + ': ' + (e.message || e) + ' (tap 🔗 PO next to the order to try again)' }); }
  }
  if (data.po) { // also a PO in the PO App, with its PDF
    try {
      const po = createPoForOrders_(u, { supplier: name, date: day, lines: [{ orderId: id, hsn: data.po.hsn, rate: data.po.rate }] });
      return Object.assign(projectionView(token), { po: po });
    } catch (e) { return Object.assign(projectionView(token), { poError: id + ' is saved, but its PO could not be made: ' + (e.message || e) + ' (Stock & bills → Orders → Create PO)' }); }
  }
  return projectionView(token);
}

/**
 * The PO form's fields, as the PO App takes them: vendor (name and details, saved there), PO # (empty = its next),
 * date, our contact, requisitioner, ship via, F.O.B., terms, tax %, shipping, other, comments.
 */
function cleanPoForm_(f) {
  const t = (x, n) => String(x === undefined || x === null ? '' : x).trim().slice(0, n || 200);
  const v = f.vendor || {};
  const out = { vendor: { name: cleanSupplier_(v.name), contact: t(v.contact), address: t(v.address, 300), city: t(v.city), phone: t(v.phone, 40),
      email: t(v.email), gstin: t(v.gstin, 20).toUpperCase(), whatsapp: t(v.whatsapp, 20) },
    poNumber: t(f.poNumber, 20), date: toDateStr_(f.date) || todayStr_(), contactName: t(f.contactName), contactPhone: t(f.contactPhone, 40),
    requisitioner: t(f.requisitioner), shipVia: t(f.shipVia), fob: t(f.fob), terms: t(f.terms),
    taxPct: f.taxPct === '' || f.taxPct === undefined || f.taxPct === null ? '' : Number(f.taxPct) || 0,
    shipping: Number(f.shipping) || 0, other: Number(f.other) || 0, comments: t(f.comments, 1000) };
  if (!out.vendor.name) throw new Error('Choose or add the vendor.');
  if (out.poNumber && !/^\d{1,10}$/.test(out.poNumber)) throw new Error('PO # must be a number.');
  return out;
}

/** A PO line's product name: older POs have the name in Item # and the HSN in Description. */
function poLineName_(x) {
  const hsn = v => /^\d{4,8}$/.test(String(v || '').trim());
  return hsn(x.description) && x.item ? String(x.item) : String(x.description || x.item || '');
}
/** The key a mapped order keeps of its PO line (col 16 'PO Line'): name × qty @ rate. */
function poLineKey_(x) {
  return poLineName_(x).trim() + ' × ' + (Number(x.qty) || 0) + ' @ ' + (Number(x.price) || 0);
}

/**
 * 🔗 Existing PO (Dec 2026): the order is only MAPPED to a line already on a PO in the PO App, m = { poNumber, line:
 * { item, description, qty, price } }. That quantity is already ordered, so the order takes the line's quantity and
 * rate, and keeps the PO # and the line. Nothing is written to the PO App: the PO, its lines and its PDF stay as they are.
 * A line linked to an order (its Ref in the PO App, or another order here) cannot be mapped again.
 */
function mapOrderPo_(u, orderId, m) {
  const o = fgState_().filter(x => x.id === orderId)[0];
  if (!o || o.done) throw new Error(orderId + ' is not an open order.');
  if (o.poNo) throw new Error(o.id + ' is already on PO ' + o.poNo + '.');
  const no = String(m.poNumber || '').trim();
  if (!no) throw new Error('Choose the PO.');
  if (!m.line) throw new Error('Choose the line of ' + o.sku + ' on PO ' + no + '.');
  ensurePoLinkCols_(); ensurePoLineCol_();
  const r = poApp_({ action: 'vendorPOs', vendor: o.vendor });
  const po = (r.pos || []).filter(p => String(p.poNumber) === no)[0];
  if (!po) throw new Error('PO ' + no + ' is not a PO of ' + o.vendor + ' in the PO App.');
  if (po.status === 'Closed' || po.status === 'Received') throw new Error('PO ' + no + ' is ' + po.status.toLowerCase() + '.');
  const want = poLineKey_(m.line).toLowerCase();
  const line = po.items.filter(x => poLineKey_(x).toLowerCase() === want)[0];
  if (!line) throw new Error('That line is not on PO ' + no + ' any more. Open the PO again.');
  if (line.ref) throw new Error('That line of PO ' + no + ' is already order ' + line.ref + '.');
  const key = poLineKey_(line);
  const taken = readProdOrders_().filter(x => x.status !== 'CANCELLED' && x.id !== o.id && x.poNo === no && x.poLine.toLowerCase() === key.toLowerCase())[0];
  if (taken) throw new Error('That line of PO ' + no + ' is already mapped to ' + taken.id + '.');
  const fsh = sheet_(SHEET.PROD_ORDERS), qty = Math.round(Number(line.qty) || 0);
  fsh.getRange(o.row, 12, 1, 2).setValues([["'" + no, Number(line.price) || '']]);
  fsh.getRange(o.row, 16).setValue(key);
  if (qty > 0 && qty !== o.qty) fsh.getRange(o.row, 5).setValue(qty);
  forget_('prodorders');
  const how = 'mapped to the line ' + key + (qty > 0 && qty !== o.qty ? ' (order ' + o.qty + ' → ' + qty + ' pcs)' : '') + '; the PO is not changed';
  log_(u, 'PO_APP_MAP', o.id, 'PO ' + no + ' (' + o.vendor + '): ' + how);
  return { mapped: true, poNumber: no, vendor: o.vendor, how: how };
}

/** 🔗 PO next to an order without one: a new PO from the PO form (form = …) or onto a PO already there (map = …). */
function linkOrderPo(token, orderId, data) {
  const u = authStaff_(token, 'projections');
  data = data || {};
  const o = fgState_().filter(x => x.id === orderId)[0];
  if (!o || o.done) throw new Error(orderId + ' is not an open order.');
  let po;
  if (data.form) {
    if (cleanSupplier_((data.form.vendor || {}).name).toLowerCase() !== o.vendor.toLowerCase()) throw new Error(o.id + ' is an order of ' + o.vendor + '.');
    po = createPoForOrders_(u, { supplier: o.vendor, date: data.form.date, form: data.form, lines: [{ orderId: o.id, hsn: data.form.hsn, rate: data.form.rate }] });
  } else po = mapOrderPo_(u, o.id, data.map || {});
  return Object.assign(projectionView(token), { po: po });
}

/**
 * For the PO form: the PO App's vendors (details and products), next PO #, defaults, our contacts and ship-to, plus
 * the vendors only known here and, for the SKU, the last finished goods bill price per vendor (to start the rate).
 */
function poFormData(token, sku) {
  authStaff_(token, 'projections|store');
  const r = poApp_({ action: 'poForm' });
  const k = String(sku || '').trim().toUpperCase(), fgLast = {};
  let any = null;
  if (k) readFgBills_().slice().sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at)).forEach(b => b.lines.forEach(l => {
    if (String(l.sku).toUpperCase() !== k || !(Number(l.price) > 0)) return;
    fgLast[b.supplier.toLowerCase()] = Number(l.price); any = Number(l.price);
  }));
  const known = {};
  (r.vendors || []).forEach(v => { known[v.name.trim().toLowerCase()] = 1; });
  return { vendors: r.vendors || [], others: supplierList_().map(x => x.name).filter(n => !known[n.trim().toLowerCase()]), nextPoNumber: r.nextPoNumber,
    taxPct: r.taxPct, comments: r.comments, contacts: r.contacts || [], shipTo: r.shipTo || {}, company: r.company || {}, today: todayStr_(),
    fgLast: fgLast, fgAny: any };
}

/** The PO as it will look (HTML of the PDF; pdf = the PDF too), before it is saved: nothing is saved. */
function poPreview(token, form, line, pdf) {
  authStaff_(token, 'projections|store');
  const f = cleanPoForm_(form || {});
  line = line || {};
  return poApp_({ action: 'previewPO', po: Object.assign({}, f, { pdf: !!pdf,
    items: [{ item: String(line.hsn || '').trim(), description: String(line.description || ''), qty: Number(line.qty) || 0, price: Number(line.rate) || 0 }] }) });
}

/** A vendor's POs in the PO App (newest first), to add an order to one of them. */
function vendorPos(token, vendor) {
  authStaff_(token, 'projections|store');
  const r = poApp_({ action: 'vendorPOs', vendor: cleanSupplier_(vendor) });
  const mapped = {}; // PO # | line key → the order of this app mapped to it (🔗 Existing PO)
  readProdOrders_().forEach(o => { if (o.status !== 'CANCELLED' && o.poNo && o.poLine) mapped[o.poNo + '|' + o.poLine.toLowerCase()] = o.id; });
  (r.pos || []).forEach(p => (p.items || []).forEach(x => { if (!x.ref) x.ref = mapped[String(p.poNumber) + '|' + poLineKey_(x).toLowerCase()] || ''; }));
  return { vendor: r.vendor, pos: r.pos || [] };
}

/**
 * Plan a product in the Jaipur factory on several machines / karigars at once: data = { sku, manMinutes,
 * jobs: [{ machine, karigarId, qty, target }] }. Every line becomes that machine's Next job (an idle machine starts
 * it at once). All lines are checked before any is saved. Not on the page any more (see planJaipur): kept for pages opened before.
 */
function planProduct(token, data) {
  const u = authStaff_(token, 'projections');
  if (!can_(u, 'machines')) throw new Error('Planning in Jaipur needs the "machines" permission too.');
  data = data || {};
  const sku = String(data.sku || '').trim();
  if (!itemMap_()[sku]) throw new Error(sku + ' is not made in the Jaipur factory (not an item of this app).');
  const jobs = (data.jobs || []).filter(j => j && (j.machine || j.karigarId || j.qty));
  if (!jobs.length) throw new Error('Add at least one machine with its karigar and quantity.');
  ensureMachines_(u);
  const st = {}, ks = {}, fx = fixedMap_(), seenM = {}, seenK = {};
  machineState_().forEach(m => { st[m.id] = m; });
  readKarigars_().filter(k => k.active).forEach(k => { ks[k.id] = k; });
  const rows = jobs.map((j, i) => {
    const n = 'Line ' + (i + 1) + ': ';
    const m = st[String(j.machine || '').trim().toUpperCase()], k = ks[String(j.karigarId || '').trim().toUpperCase()], q = Number(j.qty);
    if (!m || !m.active) throw new Error(n + 'choose the machine.');
    if (!k) throw new Error(n + 'choose the karigar.');
    if (!(q > 0) || q % 1) throw new Error(n + 'enter the quantity.');
    seenM[m.id] = (seenM[m.id] || 0) + 1;
    if (m.nexts.length + seenM[m.id] > NEXT_MAX) throw new Error(m.name + ' can have ' + NEXT_MAX + ' next jobs waiting' + (m.nexts.length ? ' (it has ' + m.nexts.length + ')' : '') + '.');
    if (seenK[k.id]) throw new Error(k.name + ' is on two lines.');
    seenK[k.id] = 1;
    const fixedK = fx.byMachine[m.id], fixedM = fx.byKarigar[k.id];
    if (fixedK && fixedK !== k.id) throw new Error(m.name + ' is fixed to ' + (karigarNames_()[fixedK] || fixedK) + '.');
    if (fixedM && fixedM !== m.id) throw new Error(k.name + ' is fixed to ' + (machineNames_()[fixedM] || fixedM) + '.');
    const target = j.target ? toDateStr_(j.target) : '';
    if (j.target && !target) throw new Error(n + 'enter a valid target date.');
    return { m: m, k: k, qty: q, target: target };
  });
  if (data.manMinutes !== undefined && data.manMinutes !== '' && data.manMinutes !== null) {
    const mm = Number(data.manMinutes), ex = readProducts_()[sku.toUpperCase()] || {};
    if (!(mm > 0)) throw new Error('Enter the man minutes per piece.');
    if (mm !== ex.manMinutes) setProduct(token, sku, { manMinutes: mm, quick: true });
  }
  const made = rows.map(r => ({ id: createOrder_(u, r.k, { item: sku, qty: r.qty }, 'Projections', todayStr_(), { machine: r.m.id, target: r.target, next: true }).id,
    machine: r.m.name, karigar: r.k.name, qty: r.qty }));
  machineAdvance_(u);
  log_(u, 'PLAN', sku, made.map(x => x.id + ' ' + x.machine + ' (' + x.karigar + ') × ' + x.qty).join(', '));
  return Object.assign(projectionView(token), { planned: made });
}

/**
 * status RECEIVED (completed: what its finished goods bills brought is in the Inventory App; fewer may have come) or
 * CANCELLED. quiet = from Stock & bills → Orders (no projections returned).
 */
function closeProductOrder(token, id, status, quiet) {
  const u = authStaff_(token, quiet ? 'projections|store' : 'projections');
  const o = readProdOrders_().filter(x => x.id === id)[0];
  if (!o || o.status !== 'OPEN') throw new Error('This order is not open.');
  status = status === 'RECEIVED' ? 'RECEIVED' : 'CANCELLED';
  const st = fgState_().filter(x => x.id === id)[0];
  if (status === 'CANCELLED' && st && st.received > 0) throw new Error('Pieces were already received on this order (bills ' + st.bills.join(', ') + '): mark it received instead.');
  sheet_(SHEET.PROD_ORDERS).getRange(o.row, 6).setValue(status);
  sheet_(SHEET.PROD_ORDERS).getRange(o.row, 10, 1, 2).setValues([[u.id, nowStr_()]]);
  forget_('prodorders');
  log_(u, 'PRODUCT_ORDER_' + status, id, o.sku + ' × ' + o.qty + ' from ' + o.vendor + (o.poLine && status === 'CANCELLED' ? ' (its link to PO ' + o.poNo + ' removed; the PO is not changed)' : ''));
  if (o.poNo && !o.poLine) poStatusPushSoon_();
  return quiet ? { id: id, status: status } : projectionView(token);
}

function setProjectionDays(token, days) {
  const u = authStaff_(token, 'projections');
  days = Number(days);
  if (!(days > 0 && days <= 365)) throw new Error('Enter the days of stock to keep.');
  setSetting_('Projection Days', days);
  log_(u, 'SETTING', 'Projection Days', String(days));
  return projectionView(token);
}

/* ------------------------------------------------------------------ */
/* Karigar ledger: pieces given, handed over, and the balance           */
/* ------------------------------------------------------------------ */
// Pieces given = the quantity of every started job; handed over = every counted piece (good + rejected) of those jobs.
// A job finished with fewer pieces leaves a BALANCE with the karigar (that product, and its material). It is settled by
// pieces above a later job of the same product (counted on that job), or by a "balance" line in a count against the
// old job when the karigar is making another product now.

function pieceLedger_() {
  return memo_('pledger', () => {
    const lines = readLines_(), handedWo = {}, handedItem = {}, items = itemMap_();
    lines.forEach(l => {
      const h = (l.good || 0) + (l.rejected || 0) + (l.half || 0); // half made pieces are taken back too
      if (l.workOrder) handedWo[l.workOrder] = (handedWo[l.workOrder] || 0) + h;
      else { const k = l.karigarId + '|' + l.item; handedItem[k] = (handedItem[k] || 0) + h; }
    });
    const by = {}, row = (kid, item) => (by[kid + '|' + item] = by[kid + '|' + item] || { karigarId: kid, item: item, type: (items[item] || {}).type || '',
      given: 0, handed: handedItem[kid + '|' + item] || 0, toMake: 0, balance: 0, jobs: [] });
    readOrders_().filter(o => ['OPEN', 'HOLD', 'DONE', 'CLOSED'].indexOf(o.status) >= 0).forEach(o => {
      const r = row(o.karigarId, o.item), h = handedWo[o.id] || 0, open = (o.status === 'OPEN' || o.status === 'HOLD') && h < o.qty;
      r.given += o.qty; r.handed += h;
      if (open) r.toMake += o.qty - h;
      r.jobs.push({ id: o.id, date: o.date, qty: o.qty, handed: h, open: open, short: !open && h < o.qty ? o.qty - h : 0, extra: h > o.qty ? h - o.qty : 0 });
    });
    Object.keys(by).forEach(k => { const r = by[k]; r.balance = r.given - r.handed - r.toMake; });
    return by;
  });
}

/** Balance per karigar: [{ item, balance }] where pieces are still with the karigar (balance > 0). */
function balancesOf_(kid) {
  const L = pieceLedger_();
  return Object.keys(L).map(k => L[k]).filter(r => r.karigarId === kid && r.balance > 0);
}

/** Count lines for an old balance: the newest finished job of each product with a balance that the karigar is not making now. */
function balanceLines_(kid, making) {
  return balancesOf_(kid).filter(r => (making || []).indexOf(r.item) < 0).map(r => {
    const j = r.jobs.filter(x => !x.open && x.short > 0).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)))[0] || r.jobs[r.jobs.length - 1];
    return { id: j.id, item: r.item, qty: j.qty, received: j.handed, remaining: r.balance, date: j.date, inBatch: '', balance: true };
  });
}

/** The ledger of one karigar (or all): per product given / handed / making now / balance, the material with them, and the history. */
function karigarLedger(token, karigarId) {
  const u = authStaff_(token, 'reports|masters|count|count2|machines');
  const kar = readKarigars_().filter(k => k.active || !karigarId || k.id === karigarId), names = karigarNames_();
  const L = pieceLedger_(), lines = readLines_(), orders = orderMap_();
  const sel = String(karigarId || '').toUpperCase();
  const summary = Object.keys(L).map(k => L[k]).filter(r => !sel || r.karigarId === sel).map(r => ({ karigarId: r.karigarId, karigar: names[r.karigarId] || r.karigarId,
    item: r.item, type: r.type, given: r.given, handed: r.handed, toMake: r.toMake, balance: r.balance }))
    .sort((a, b) => (b.balance > 0) - (a.balance > 0) || a.karigar.localeCompare(b.karigar) || a.item.localeCompare(b.item));
  let history = [];
  if (sel) {
    const ev = [];
    readOrders_().filter(o => o.karigarId === sel && ['OPEN', 'HOLD', 'DONE', 'CLOSED'].indexOf(o.status) >= 0).forEach(o => {
      ev.push({ date: o.date, t: o.at || o.date, kind: 'GIVEN', item: o.item, wo: o.id, qty: o.qty, text: 'Given: job ' + o.id + (o.machine ? ' on ' + o.machine : '') });
    });
    const bt = {}; readBatches_().forEach(b => { bt[b.id] = b.count2At || b.count1At || b.finalDate; });
    const doneAt = {}; // the count that completed a job: anything counted on it after that is a balance given back
    lines.filter(l => l.karigarId === sel).map(l => Object.assign({}, l, { t: bt[l.batchId] || l.finalDate })).sort((a, b) => String(a.t).localeCompare(String(b.t))).forEach(l => {
      const o = l.workOrder ? orders[l.workOrder] : null, t = l.t;
      const fin = o && o.status !== 'OPEN' && o.status !== 'HOLD';
      const late = fin && doneAt[o.id] && t > doneAt[o.id];
      if (fin && !doneAt[o.id]) doneAt[o.id] = t;
      ev.push({ date: l.finalDate, t: t, kind: 'HANDED', item: l.item, wo: l.workOrder, qty: -((l.good || 0) + (l.rejected || 0) + (l.half || 0)), batch: l.batchId,
        text: (late ? 'Balance given back' : 'Handed over') + ' (' + l.batchId + (l.workOrder ? ', ' + l.workOrder : '') + ')' +
          (l.rejected || l.half ? ': ' + l.good + ' good' + (l.rejected ? ' + ' + l.rejected + ' rejected' : '') + (l.half ? ' + ' + l.half + ' half made (taken back)' : '') : '') });
    });
    const run = {};
    ev.sort((a, b) => String(a.t).localeCompare(String(b.t)) || (a.kind === 'GIVEN' ? -1 : 1));
    history = ev.map(e => { run[e.item] = (run[e.item] || 0) + e.qty; return Object.assign(e, { withKarigar: run[e.item] }); }).reverse();
  }
  const mats = materialBalances_().filter(b => (!sel || b.karigarId === sel) && Math.abs(b.balance) > 0.0005)
    .map(b => ({ karigarId: b.karigarId, karigar: b.karigar, material: b.materialName, unit: b.unit, balance: b.balance, toIssue: b.toIssue, flag: b.flag }));
  // Karigar repairs: pieces found faulty after the count and given back to him to repair (due in 5 days). No pay.
  const today = todayStr_();
  const repairs = readRepairs_().filter(x => x.type === 'KARIGAR' && x.status === 'OPEN' && (!sel || x.karigarId === sel))
    .map(x => ({ id: x.id, date: x.date, karigar: names[x.karigarId] || x.karigarId, item: x.item, qty: x.qty, due: x.due, late: !!(x.due && x.due < today) }));
  return { karigars: kar.filter(k => k.active).map(k => ({ id: k.id, name: k.name })), karigarId: sel, summary: summary, history: history.slice(0, 300), materials: mats, repairs: repairs };
}

/* ------------------------------------------------------------------ */
/* Work orders (what is "in production")                               */
/* ------------------------------------------------------------------ */

function ordersWithProgress_() {
  return memo_('orderprog', () => {
    const got = {}, last = {}, halfOf = {};
    readLines_().forEach(l => {
      if (!l.workOrder) return;
      got[l.workOrder] = (got[l.workOrder] || 0) + l.good;
      if (l.half) halfOf[l.workOrder] = (halfOf[l.workOrder] || 0) + l.half;
      if (String(l.finalDate) > String(last[l.workOrder] || '')) last[l.workOrder] = l.finalDate;
    });
    const today = todayStr_();
    return readOrders_().map(o => {
      const received = got[o.id] || 0, half = halfOf[o.id] || 0; // half made pieces: taken back by the factory, nothing left to make
      const completed = o.status === 'DONE'; // marked completed (a machine job's final count), even with fewer pieces
      const remaining = completed ? 0 : Math.max(0, o.qty - received - half);
      const next = o.status === 'NEXT', cancelled = o.status === 'CANCELLED', hold = o.status === 'HOLD';
      const open = o.status === 'OPEN' && remaining > 0, done = received + half >= o.qty || completed;
      // On hold (wait list): off its machine for now, still to make and still "in production"; resumes on the same machine.
      const live = (open || hold) && remaining > 0;
      // Finished on: the day of the count that completed it (done), else the day it was closed.
      const completedOn = open || next || cancelled || hold ? '' : String(done ? ((completed && o.closedOn) || last[o.id] || o.closedOn || o.date) : (o.closedOn || last[o.id] || o.date)).slice(0, 10);
      return Object.assign({}, o, { received: received, half: half, remaining: remaining, open: open, next: next, cancelled: cancelled, hold: hold, live: live,
        heldOn: hold ? o.closedOn : '',
        done: done && !next && !cancelled, extra: Math.max(0, received - o.qty), completedOn: completedOn,
        short: completed && received + half < o.qty ? o.qty - received - half : 0, late: !!(open && o.target && o.target < today) });
    });
  });
}

/**
 * Cost of a lot: the material issued for it at the cost it was issued at (materials without a price then use
 * today's price) + the lot's rate × pieces. perPiece = for one planned piece.
 */
function lotCost_(o, mats) {
  let material = 0, missing = [];
  readMoves_().filter(m => m.workOrder === o.id && m.status !== 'REJECTED').forEach(m => {
    const c = m.unitCost !== null ? m.unitCost : (mats[m.materialCode] || {}).unitCost;
    if (m.type === 'RETURN' && m.status !== 'CONFIRMED') return;
    if (c === null || c === undefined) missing.push((mats[m.materialCode] || {}).name || m.materialCode); else material += (m.type === 'RETURN' ? -1 : 1) * m.qty * c;
  });
  const rate = o.rate !== null ? o.rate : rateOn_(o.karigarId, o.item, o.date);
  material = round2_(material);
  return { material: material, labour: rate === null ? null : round2_(rate * o.qty), perPiece: o.qty && rate !== null ? round2_(material / o.qty + rate) : null,
    materialPerPiece: o.qty ? round2_(material / o.qty) : 0, total: rate === null ? null : round2_(material + rate * o.qty), missing: missing };
}

/** show: 'ALL' (or true, as before) = every work order; 'DONE' = finished ones, newest finished first; else the open ones. */
function orderList(token, show) {
  const u = authStaff_(token, 'orders|reports|issue');
  const names = karigarNames_(), items = itemMap_(), bom = bomMap_(), mats = materialMap_();
  show = show === true ? 'ALL' : String(show || '').toUpperCase();
  if (['ALL', 'DONE', 'NEXT', 'HOLD'].indexOf(show) < 0) show = 'OPEN';
  const mnames = machineNames_();
  let rows = ordersWithProgress_().filter(o => !o.cancelled && (show === 'ALL' || (show === 'DONE' ? !o.open && !o.next && !o.hold : show === 'NEXT' ? o.next : show === 'HOLD' ? o.hold : o.open))).reverse();
  if (show === 'DONE') rows = rows.sort((a, b) => String(b.completedOn).localeCompare(String(a.completedOn)));
  const list = rows.map(o => Object.assign({}, o, {
    karigar: names[o.karigarId] || o.karigarId, itemName: (items[o.item] || {}).name || '', type: (items[o.item] || {}).type || '',
    machineName: o.machine ? mnames[o.machine] || o.machine : '',
    rateNow: o.rate !== null ? o.rate : rateOn_(o.karigarId, o.item, todayStr_()), standard: standardRateOn_(o.item, todayStr_()),
    material: (bom[o.item] || []).map(x => ({ material: (mats[x.material] || {}).name || x.material, unit: (mats[x.material] || {}).unit || '',
      qty: round3_(x.qty * o.qty) })),
    cost: lotCost_(o, mats),
  }));
  return { list: list, karigars: readKarigars_().filter(k => k.active).map(k => ({ id: k.id, name: k.name })),
    items: activeItems_(), canEdit: can_(u, 'orders'), canRate: can_(u, 'masters'), canMachines: can_(u, 'machines'), inProduction: inProductionList_(),
    oldEntry: can_(u, 'oldentry') ? { oldest: plusDaysStr_(todayStr_(), -30), running: ordersWithProgress_().filter(o => o.open || o.hold).map(o => ({ id: o.id, karigarId: o.karigarId, item: o.item, qty: o.qty, received: o.received, date: o.date })) } : null };
}

/**
 * 📅 Old entry (super admin, or staff with the "Old entry" permission; Dec 2026): work done before it was entered, up to 30 days back. A work order with its
 * old date (or one already running) and, optionally, its count on its old date. The count is a locked batch with that
 * final date: the karigar's pieces balance and pay (that pay period) change. Nothing goes to the Inventory App (the
 * batch is MANUAL) and no raw material is issued or taken from the store, no cutting is used.
 * data = { karigarId, wo (an open work order) | item + qty + woDate, rate (optional special rate),
 *          countDate, good, rejected, complete (mark the work order completed), note }
 */
function saveOldEntry(token, data) {
  const u = authStaff_(token, 'oldentry'); // super admins, and staff given "Old entry (backdated)" (Dec 2026)
  data = data || {};
  const today = todayStr_(), oldest = plusDaysStr_(today, -30);
  const day = (v, what) => {
    const x = toDateStr_(v);
    if (!x) throw new Error('Enter the ' + what + '.');
    if (x > today) throw new Error('The ' + what + ' cannot be in the future.');
    if (x < oldest) throw new Error('The ' + what + ' cannot be more than 30 days old (not before ' + oldest + ').');
    return x;
  };
  const k = readKarigars_().filter(x => x.id === String(data.karigarId || '').toUpperCase())[0];
  if (!k) throw new Error('Choose the karigar.');
  const note = String(data.note || '').trim().slice(0, 200);
  let o = null, woDate, item, qty;
  if (data.wo) {
    o = ordersWithProgress_().filter(x => x.id === String(data.wo).toUpperCase())[0];
    if (!o || o.karigarId !== k.id || ['OPEN', 'HOLD'].indexOf(o.status) < 0) throw new Error('Choose a running work order of ' + k.name + '.');
    woDate = o.date; item = o.item; qty = o.qty;
  } else {
    item = String(data.item || '').trim();
    if (!itemMap_()[item]) throw new Error('Choose the item (Items & rates).');
    qty = Number(data.qty);
    if (!(qty > 0) || qty % 1) throw new Error('Enter the pieces given (whole number).');
    woDate = day(data.woDate, 'work order date');
  }
  const counting = data.countDate || Number(data.good) || Number(data.rejected);
  let countDate = '', good = 0, rej = 0;
  if (counting) {
    countDate = day(data.countDate, 'count date');
    if (countDate < String(woDate).slice(0, 10)) throw new Error('The count date cannot be before the work order date (' + woDate + ').');
    good = Number(data.good) || 0; rej = Number(data.rejected) || 0;
    if (good < 0 || rej < 0 || good % 1 || rej % 1) throw new Error('Counts must be whole numbers.');
    if (!good && !rej) throw new Error('Enter the good (or rejected) pieces counted.');
    const per = periodOf_(countDate);
    if (readPay_().some(p => p.period === per && p.karigarId === k.id)) throw new Error('Pay for ' + periodInfo_(per).label + ' is already approved for ' + k.name + '. Undo the approval first.');
  }
  const special = data.rate !== '' && data.rate !== null && data.rate !== undefined;
  if (special && !(Number(data.rate) >= 0)) throw new Error('Enter a valid rate.');
  const res = withLock_(() => {
    let wo = o ? o.id : '';
    if (!o) {
      const kr = karigarRateOn_(k.id, item, woDate), sr = standardRateOn_(item, woDate);
      const rate = special ? Number(data.rate) : kr !== null ? kr : sr, source = special ? 'LOT' : kr !== null ? 'KARIGAR' : sr !== null ? 'STANDARD' : '';
      wo = nextId_(SHEET.ORDERS, 'W-');
      sheet_(SHEET.ORDERS).appendRow([wo, "'" + woDate, k.id, item, qty, 'OPEN', note ? 'Old entry: ' + note : 'Old entry (backdated)', u.id, nowStr_(), rate === null ? '' : rate, source, '', '', '', '', 0]);
      forget_('orders'); forget_('orderprog');
    }
    let bid = '';
    if (countDate) {
      const at = countDate + ' 12:00', lines = [{ wo: wo, item: item, good: good, rejected: rej, half: 0 }];
      bid = nextId_(SHEET.BATCHES, 'P-');
      sheet_(SHEET.BATCHES).appendRow([bid, k.id, 'LOCKED', at, '', u.id, at, JSON.stringify(lines), '', u.id, at, JSON.stringify(lines), "'" + countDate,
        'MANUAL', 'Old entry (backdated): not sent to the Inventory App', '', 'Old entry made ' + nowStr_() + ' by ' + u.name + (note ? ': ' + note : '')]);
      forget_('batches');
      writeLines_({ id: bid, karigarId: k.id, finalDate: countDate }, lines);
      forget_('orderprog');
      const p = ordersWithProgress_().filter(x => x.id === wo)[0];
      if (p && (data.complete || p.received + (p.half || 0) >= p.qty) && p.status !== 'DONE') {
        const sh = sheet_(SHEET.ORDERS);
        sh.getRange(p.row, 6).setValue('DONE');
        sh.getRange(p.row, 12).setValue("'" + countDate);
        forget_('orders'); forget_('orderprog');
      }
    }
    return { wo: wo, batch: bid };
  });
  log_(u, 'OLD_ENTRY', res.wo + (res.batch ? ' ' + res.batch : ''), k.id + ' ' + k.name + ': ' + (o ? res.wo : res.wo + ' ' + item + ' × ' + qty + ' given ' + woDate) +
    (countDate ? ' · counted ' + countDate + ': ' + good + ' good' + (rej ? ' + ' + rej + ' rejected' : '') + (data.complete ? ' (completed)' : '') : '') + ' · no inventory / store change' + (note ? ' | ' + note : ''));
  return res;
}

/**
 * data = { karigarId, item, qty, note, lotRate (optional special rate for this lot), futureToo (also for this
 * karigar's future lots of the item) }. The lot's rate is fixed when the lot is made: the special rate, else the
 * karigar's own rate, else the standard rate. A later standard rate change asks which running lots it applies to.
 */
function saveOrder(token, data) {
  data = data || {};
  const r = saveOrders(token, { karigarId: data.karigarId, date: data.date, note: data.note, lines: [{ item: data.item, qty: data.qty, lotRate: data.lotRate, futureToo: data.futureToo }] });
  r.added = r.added[0]; // one lot: same answer as before
  return r;
}

/**
 * One karigar, several items at once: data = { karigarId, note, lines: [{ item, qty, lotRate, futureToo }] }.
 * Each line becomes its own lot (work order) with its own rate; the material of every lot is issued with it.
 * Returns the work orders and added = [{ id, item, qty, issued, short }] (short = not enough in the store).
 */
function saveOrders(token, data) {
  data = data || {};
  const u = authStaff_(token, data.machine ? 'machines' : 'orders');
  const k = readKarigars_().filter(x => x.id === String(data.karigarId || '').toUpperCase() && x.active)[0];
  if (!k) throw new Error('Choose the karigar.');
  const lines = (data.lines || []).filter(l => l && (l.item || l.qty));
  if (!lines.length) throw new Error('Add at least one item with its quantity.');
  lines.forEach(l => {
    if (!itemMap_()[l.item]) throw new Error('Choose the item on every line.');
    const q = Number(l.qty);
    if (!(q > 0) || q % 1) throw new Error('Enter the quantity for ' + l.item + '.');
    if (l.lotRate !== '' && l.lotRate !== null && l.lotRate !== undefined) {
      if (!can_(u, 'masters')) throw new Error('Only staff with the "masters" permission can set a special rate.');
      if (!(Number(l.lotRate) >= 0)) throw new Error('Enter a valid special rate for ' + l.item + '.');
    }
  });
  // The work order's date (default today; not in the future): its rate and its material go by this date.
  const date = data.date ? toDateStr_(data.date) : todayStr_();
  if (!date) throw new Error('Enter a valid date.');
  const tomorrow = Utilities.formatDate(new Date(Date.now() + 864e5), tz_(), 'yyyy-MM-dd');
  if (date > tomorrow) throw new Error('The date cannot be in the future.');
  const day = date > todayStr_() ? todayStr_() : date; // a phone a little ahead (or just past midnight): today
  const target = data.target ? toDateStr_(data.target) : '';
  if (data.target && !target) throw new Error('Enter a valid target date.');
  const machine = data.machine ? String(data.machine).trim().toUpperCase() : '';
  if (machine) {
    ensureMachines_(u);
    const st = machineState_().filter(m => m.id === machine)[0];
    if (!st || !st.active) throw new Error('Machine not found.');
    const fx = fixedMap_(), fixedK = fx.byMachine[machine], fixedM = fx.byKarigar[k.id];
    if (fixedK && fixedK !== k.id) throw new Error(st.name + ' is fixed to ' + (karigarNames_()[fixedK] || fixedK) + '.');
    if (fixedM && fixedM !== machine) throw new Error(k.name + ' is fixed to ' + (machineNames_()[fixedM] || fixedM) + '.');
    if (data.next) {
      if (st.nexts.length >= NEXT_MAX) throw new Error(st.name + ' already has ' + NEXT_MAX + ' next jobs waiting (Next-1 to Next-' + NEXT_MAX + '). Change or remove one.');
    } else {
      // More SKUs on a running machine: only for the karigar already on it (several SKUs given to him at once).
      if (st.job && st.job.karigarId !== k.id) throw new Error(st.name + ' is running ' + st.job.id + ' with ' + st.job.karigar + '. Add more SKUs for ' + st.job.karigar + ', or complete that job first.');
      const dup = lines.map(l => l.item).filter((it, i, a) => a.indexOf(it) !== i || st.jobs.some(j => j.item === it))[0];
      if (dup) throw new Error(dup + ' is already running on ' + st.name + ': use "+ more pieces" on that job instead.');
      const on = karigarMachine_(k.id);
      if (on && on !== machine) throw new Error(k.name + ' is already working on ' + (machineNames_()[on] || on) + '. One karigar, one machine.');
    }
  }
  if (data.next) { // a planned job: no rate, no material and not "in production" until it starts
    const id = createOrder_(u, k, lines[0], data.note, day, { machine: machine, target: target, next: true }).id;
    machineAdvance_(u);
    return machine ? machineView(token) : orderList(token, 'NEXT');
  }
  const storeBefore = storeStockMap_();
  // Material typed in the confirmation: per line (several SKUs) or one map for a single line (older pages).
  const added = lines.map(l => createOrder_(u, k, l, data.note, day, { machine: machine, target: l.target ? toDateStr_(l.target) || target : target, issue: machine ? (l.issue || (lines.length === 1 ? data.issue : null)) : null }));
  // Store: what each lot needs against what is in the store (before these lots took it).
  const need = {};
  added.forEach(a => a.issueCodes.forEach(x => { need[x.material] = (need[x.material] || 0) + x.qty; }));
  const mats = materialMap_();
  const short = Object.keys(need).filter(c => storeBefore[c] && storeBefore[c].tracked && storeBefore[c].inStore + 1e-9 < need[c])
    .map(c => ({ material: (mats[c] || {}).name || c, unit: (mats[c] || {}).unit || '', need: round3_(need[c]), inStore: round3_(storeBefore[c].inStore) }));
  lowStockAlerts_(storeBefore);
  pushInProduction_();
  if (machine) return Object.assign(machineView(token), { added: added.map(a => ({ id: a.id, item: a.item, qty: a.qty, issued: a.issued })), short: short });
  return Object.assign(orderList(token), { added: added.map(a => ({ id: a.id, item: a.item, qty: a.qty, issued: a.issued })), short: short });
}

function createOrder_(u, k, l, note, date, opt) {
  opt = opt || {};
  const qty = Number(l.qty);
  if (opt.next) {
    const sp = l.lotRate !== '' && l.lotRate !== null && l.lotRate !== undefined; // a special rate is kept for when it starts
    const nid = withLock_(() => {
      const id = nextId_(SHEET.ORDERS, 'W-');
      sheet_(SHEET.ORDERS).appendRow([id, "'" + (date || todayStr_()), k.id, l.item, qty, 'NEXT', String(note || '').slice(0, 200), u.id, nowStr_(),
        sp ? Number(l.lotRate) : '', sp ? 'LOT' : '', '', opt.machine || '', opt.target ? "'" + opt.target : '', '']);
      forget_('orders');
      return id;
    });
    if (sp && l.futureToo) addKarigarRate_(u, k, l.item, Number(l.lotRate), todayStr_(), 'From lot ' + nid);
    log_(u, 'NEXT_ORDER', nid, k.id + ' ' + k.name + ': ' + l.item + ' × ' + qty + (opt.machine ? ' on ' + opt.machine : '') + (opt.target ? ', target ' + opt.target : '') +
      (sp ? ', special rate ' + l.lotRate + (l.futureToo ? ' (also future lots)' : '') : '') + ' (planned: starts later)');
    return { id: nid };
  }
  const special = l.lotRate !== '' && l.lotRate !== null && l.lotRate !== undefined;
  const today = date || todayStr_();
  const kr = karigarRateOn_(k.id, l.item, today), sr = standardRateOn_(l.item, today);
  const rate = special ? Number(l.lotRate) : kr !== null ? kr : sr;
  const source = special ? 'LOT' : kr !== null ? 'KARIGAR' : sr !== null ? 'STANDARD' : '';
  const id = withLock_(() => {
    const id = nextId_(SHEET.ORDERS, 'W-');
    sheet_(SHEET.ORDERS).appendRow([id, "'" + today, k.id, l.item, qty, 'OPEN', String(note || '').slice(0, 200), u.id, nowStr_(),
      rate === null ? '' : rate, source, '', opt.machine || '', opt.target ? "'" + opt.target : '', '']);
    forget_('orders');
    return id;
  });
  if (special && l.futureToo) addKarigarRate_(u, k, l.item, Number(l.lotRate), today, 'From lot ' + id);
  takeCutting_(id);
  // The lot's material (quantity × material per piece) is issued with it; a different person confirms the hand-over.
  const issue = issueLines_(l.item, qty, opt.issue);
  addMoves_(u, k, issue, 'Work order ' + id, id, today);
  log_(u, 'NEW_ORDER', id, k.id + ' ' + k.name + ': ' + l.item + ' × ' + qty + (opt.machine ? ' on ' + opt.machine : '') + (opt.target ? ', target ' + opt.target : '') + (today !== todayStr_() ? ' (dated ' + today + ')' : '') + ' at ' + (rate === null ? 'no rate' : rate) +
    (source ? ' (' + source.toLowerCase() + ')' : '') + (special && l.futureToo ? ', also for future lots' : ''));
  const mats = materialMap_();
  return { id: id, item: l.item, qty: qty, issueCodes: issue,
    issued: issue.map(x => ({ material: (mats[x.material] || {}).name || x.material, unit: (mats[x.material] || {}).unit || '', qty: x.qty })) };
}

/**
 * Changes the rate of ONE lot (work order) for that karigar. futureToo = also use it for this karigar's future
 * lots of the item (otherwise the next lot gets the standard rate again). Pieces of the lot already paid in an
 * approved period keep their approved amount.
 */
function setOrderRate(token, id, rate, futureToo, note) {
  const u = authStaff_(token, 'masters');
  const o = readOrders_().filter(x => x.id === id)[0];
  if (!o) throw new Error('Work order not found.');
  if (rate === '' || rate === null || !(Number(rate) >= 0)) throw new Error('Enter the rate.');
  rate = Number(rate);
  const k = readKarigars_().filter(x => x.id === o.karigarId)[0] || { id: o.karigarId, name: o.karigarId };
  sheet_(SHEET.ORDERS).getRange(o.row, 10, 1, 2).setValues([[rate, 'LOT']]);
  forget_('orders');
  if (futureToo) addKarigarRate_(u, k, o.item, rate, todayStr_(), 'From lot ' + o.id + (note ? ' | ' + note : ''));
  log_(u, 'LOT_RATE', id, k.id + ' ' + o.item + ': ' + (o.rate === null ? 'none' : o.rate) + ' → ' + rate + (futureToo ? ', also for future lots' : ', this lot only') +
    (note ? ' | ' + String(note).slice(0, 200) : ''));
  return orderList(token, true);
}

/**
 * New STANDARD rate of an item (all karigars). apply = 'new' (only lots made from now on), 'all' (also every
 * running lot that is on the standard rate) or 'selected' (also the running lots in orderIds).
 * data = { item, rate, apply, orderIds: [], note }
 */
function saveStandardRate(token, data) {
  const u = authStaff_(token, 'masters');
  data = data || {};
  if (!itemMap_()[data.item]) throw new Error('Item not found.');
  if (data.rate === '' || data.rate === null || !(Number(data.rate) >= 0)) throw new Error('Enter the rate.');
  const rate = Number(data.rate), today = todayStr_();
  const old = standardRateOn_(data.item, today);
  sheet_(SHEET.RATES).appendRow(['*', data.item, rate, "'" + today, u.id + ' ' + u.name, nowStr_(), String(data.note || '').slice(0, 200)]);
  forget_('rates');
  const running = ordersWithProgress_().filter(o => o.open && o.item === data.item);
  let targets = [];
  if (data.apply === 'all') targets = running.filter(o => o.rateSource === 'STANDARD' || o.rateSource === '');
  else if (data.apply === 'selected') targets = running.filter(o => (data.orderIds || []).indexOf(o.id) >= 0);
  targets.forEach(o => sheet_(SHEET.ORDERS).getRange(o.row, 10, 1, 2).setValues([[rate, 'STANDARD']]));
  forget_('orders');
  log_(u, 'STANDARD_RATE', data.item, (old === null ? 'none' : old) + ' → ' + rate + ' | ' +
    (data.apply === 'all' ? 'all running lots on the standard rate' : data.apply === 'selected' ? 'selected lots' : 'new lots only') +
    (targets.length ? ': ' + targets.map(o => o.id).join(', ') : '') + (data.note ? ' | ' + data.note : ''));
  return itemList(token);
}

function addKarigarRate_(u, k, item, rate, from, note) {
  sheet_(SHEET.RATES).appendRow([k.id, item, rate, "'" + from, u.id + ' ' + u.name, nowStr_(), String(note || '').slice(0, 200)]);
  forget_('rates');
  log_(u, 'KARIGAR_RATE', k.id, item + ': ' + (rate === 'STD' ? 'back to the standard rate' : rate) + ' for future lots from ' + from);
}

/** status OPEN or CLOSED (closing stops the rest being "in production"). */
function setOrderStatus(token, id, status) {
  const u = authStaff_(token, 'orders');
  status = status === 'OPEN' ? 'OPEN' : 'CLOSED';
  const o = readOrders_().filter(x => x.id === id)[0];
  if (!o) throw new Error('Work order not found.');
  const sh = sheet_(SHEET.ORDERS);
  if (String(sh.getRange(1, 12).getValues()[0][0] || '') === '') sh.getRange(1, 12).setValue('Closed On').setFontWeight('bold').setBackground('#e8eefc');
  if (o.status === 'NEXT' || o.status === 'CANCELLED') throw new Error(id + ' has not started yet.');
  sh.getRange(o.row, 6).setValue(status);
  sh.getRange(o.row, 12).setValue(status === 'CLOSED' ? todayStr_() : '');
  // Reopened on a machine that is running another job: it stays a work order without the machine.
  if (status === 'OPEN' && o.machine) {
    const st = machineState_().filter(m => m.id === o.machine)[0];
    if (st && st.job && st.job.id !== id && st.job.karigarId !== o.karigarId) sh.getRange(o.row, 13).setValue('');
  }
  forget_('orders');
  log_(u, 'ORDER_' + status, id, o.status + ' → ' + status);
  machineAdvance_(u);
  pushInProduction_();
  return orderList(token);
}

/* ------------------------------------------------------------------ */
/* Pay periods, payroll, payslips                                      */
/* ------------------------------------------------------------------ */

/**
 * Pay for one karigar and period. An approved period comes from its saved figures (nothing changes it
 * afterwards); an open one is worked out now.
 */
function payFor_(k, period) {
  const saved = readPay_().filter(p => p.period === period && p.karigarId === k.id)[0];
  if (saved) return Object.assign({}, saved.details, { status: saved.status, approvedBy: saved.approvedBy, approvedAt: saved.approvedAt,
    paidDate: saved.paidDate, paidBy: saved.paidBy, net: saved.net,
    paidAmount: saved.status === 'PAID' ? (saved.paidAmount === null ? saved.net : saved.paidAmount) : null, carried: saved.carried });
  const r = periodRange_(period);
  const lines = groupByRate_(readLines_().filter(l => l.karigarId === k.id && l.finalDate >= r.from && l.finalDate <= r.to), true);
  const missing = lines.filter(l => l.rate === null).length;
  const earned = round2_(lines.reduce((n, l) => n + (l.amount || 0), 0));
  const adj = readAdjustments_().filter(a => a.karigarId === k.id && a.period === period && a.status === 'ACTIVE');
  const arrears = adj.filter(a => a.type === 'ARREAR').map(a => ({ id: a.id, amount: a.amount, note: a.note }));
  const arrear = round2_(arrears.reduce((n, a) => n + a.amount, 0));
  let room = round2_(earned + arrear);
  // Other deductions (gas …) come before the advance recovery; never more than what there is to pay.
  const deductions = adj.filter(a => a.type === 'DEDUCT').map(a => {
    const take = round2_(Math.min(a.amount, Math.max(0, room)));
    room = round2_(room - take);
    return { id: a.id, amount: a.amount, deducted: take, note: a.note };
  });
  const deduct = round2_(deductions.reduce((n, a) => n + a.deducted, 0));
  const advs = [];
  readAdvances_().filter(a => a.karigarId === k.id && a.startPeriod <= period).forEach(a => {
    const st = advanceState_(a, period);
    if (st.balanceBefore <= 0 && st.thisPeriod <= 0) return;
    const take = round2_(Math.min(st.thisPeriod, Math.max(0, room)));
    room -= take;
    advs.push({ id: a.id, amount: a.amount, perPeriod: a.perPeriod, note: a.note, balanceBefore: st.balanceBefore, wanted: st.thisPeriod,
      deducted: take, balanceAfter: round2_(st.balanceBefore - take), changed: st.changed, status: a.status });
  });
  const advance = round2_(advs.reduce((n, a) => n + a.deducted, 0));
  return { period: period, label: periodInfo_(period).label, karigarId: k.id, name: k.name, lines: lines, earned: earned,
    good: lines.reduce((n, l) => n + l.good, 0), rejected: lines.reduce((n, l) => n + l.rejected, 0),
    advances: advs, advance: advance, arrears: arrears, arrear: arrear, deductions: deductions, deduct: deduct,
    net: round2_(earned + arrear - deduct - advance), missingRates: missing, status: 'OPEN',
    short: advs.some(a => a.deducted < a.wanted), deductShort: deductions.some(a => a.deducted < a.amount) };
}

function payroll(token, period) {
  const u = authStaff_(token, 'approve|reports');
  period = validPeriod_(period || prevPeriod_(periodOf_(todayStr_())));
  const info = periodInfo_(period);
  const ids = {};
  readLines_().forEach(l => { if (periodOf_(l.finalDate) === period) ids[l.karigarId] = true; });
  readPay_().forEach(p => { if (p.period === period) ids[p.karigarId] = true; });
  const list = readKarigars_().filter(k => k.active || ids[k.id]).map(k => payFor_(k, period))
    .filter(p => p.earned || p.advance || p.status !== 'OPEN' || p.advances.length || (p.arrears || []).length || (p.deductions || []).length);
  const tot = f => round2_(list.reduce((n, p) => n + p[f], 0));
  list.forEach(p => { p.arrear = p.arrear || 0; p.deduct = p.deduct || 0; p.arrears = p.arrears || []; p.deductions = p.deductions || []; });
  return { period: info, nextLabel: periodInfo_(nextYm_(period)).label, periods: recentPeriods_(), list: list, earned: tot('earned'), advance: tot('advance'), net: tot('net'), arrear: tot('arrear'), deduct: tot('deduct'),
    canApprove: can_(u, 'approve') && info.ended, canAdvance: can_(u, 'approve') || can_(u, 'advances'), ended: info.ended, isSuper: u.role === 'SUPER', currency: getSettings_().currency };
}

/** Approves one karigar's pay for a finished period: the figures are saved and no longer change. */
function approvePay(token, period, karigarId) {
  const u = authStaff_(token, 'approve');
  period = validPeriod_(period);
  if (!periodInfo_(period).ended) throw new Error('This pay period has not ended yet.');
  const k = readKarigars_().filter(x => x.id === karigarId)[0];
  if (!k) throw new Error('Karigar not found.');
  withLock_(() => {
    if (readPay_().some(p => p.period === period && p.karigarId === k.id)) throw new Error('Already approved.');
    // Goods still being counted go into the period in which their count is finished.
    const p = payFor_(k, period);
    if (p.missingRates) throw new Error(k.name + ' has items without a rate. Set the rates first.');
    sheet_(SHEET.PAY).appendRow(["'" + period, k.id, k.name, p.earned, p.advance, p.net, 'APPROVED', u.id + ' ' + u.name, nowStr_(), '', '',
      JSON.stringify(p)]);
    forget_('pay');
    log_(u, 'APPROVE_PAY', period + ' ' + k.id, 'Earned ' + p.earned + (p.arrear ? ', arrears ' + p.arrear : '') + (p.deduct ? ', deductions ' + p.deduct : '') + ', advance ' + p.advance + ', net ' + p.net);
  });
  return payroll(token, period);
}

/**
 * At payroll: the advance cut of one karigar for the period (raise, lower or 0). cuts = [{ id, amount }]
 * (amount '' = back to the normal cut). Only before the pay is approved.
 */
function setPayAdvance(token, period, karigarId, cuts, note) {
  const u = authStaff_(token, 'approve|advances');
  period = validPeriod_(period);
  if (readPay_().some(p => p.period === period && p.karigarId === karigarId)) throw new Error('Already approved. Undo the approval first.');
  (cuts || []).forEach(c => {
    const a = readAdvances_().filter(x => x.id === c.id && x.karigarId === karigarId)[0];
    if (!a) throw new Error('Advance not found.');
    setAdvancePeriod(token, a.id, period, c.amount, note || 'Changed at payroll');
    forget_('advperiods');
  });
  log_(u, 'PAYROLL_ADVANCE', period + ' ' + karigarId, (cuts || []).map(c => c.id + ' → ' + (c.amount === '' ? 'normal' : c.amount)).join(', '));
  return payroll(token, period);
}

function unapprovePay(token, period, karigarId) {
  const u = authStaff_(token, 'super');
  if (u.role !== 'SUPER') throw new Error('Only a super admin can undo an approval.');
  const p = readPay_().filter(x => x.period === period && x.karigarId === karigarId)[0];
  if (!p) throw new Error('Not approved.');
  if (p.status === 'PAID') throw new Error('Already paid: it cannot be undone.');
  sheet_(SHEET.PAY).deleteRow(p.row);
  forget_('pay');
  log_(u, 'UNDO_APPROVAL', period + ' ' + karigarId, 'Was net ' + p.net);
  return payroll(token, period);
}

/**
 * Marks an approved pay as paid: data = { amount (what was really paid; blank = the net), perPeriod (cut per pay period
 * of the advance when more was paid), note }. Less than the net → the balance is added to the next pay period as
 * arrears; more → the extra becomes an advance, cut from the next pay period on.
 */
function markPaid(token, period, karigarId, date, data) {
  const u = authStaff_(token, 'approve');
  data = data || {};
  const p = readPay_().filter(x => x.period === period && x.karigarId === karigarId)[0];
  if (!p) throw new Error('Approve the pay first.');
  if (p.status === 'PAID') throw new Error('Already marked as paid.');
  const d = toDateStr_(date) || todayStr_();
  const amount = data.amount === '' || data.amount === undefined || data.amount === null ? p.net : round2_(Number(data.amount));
  if (!(amount >= 0)) throw new Error('Enter the amount paid.');
  const diff = round2_(p.net - amount), next = nextYm_(period), label = periodInfo_(period).label, nextLabel = periodInfo_(next).label;
  const k = readKarigars_().filter(x => x.id === karigarId)[0] || { id: karigarId, name: p.name };
  if (diff && readPay_().some(x => x.period === next && x.karigarId === karigarId)) throw new Error('Pay for ' + nextLabel + ' is already approved: the difference cannot go there.');
  let carried = '';
  withLock_(() => {
    ensureHeaders_(sheet_(SHEET.PAY), HEADERS[SHEET.PAY]);
    if (diff > 0) { // paid less: the balance is still owed, paid with the next pay period
      sheet_(SHEET.PAY_ADJ).appendRow(['J' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(), k.id, k.name, 'ARREAR', diff, "'" + next,
        'Balance of ' + label + ' pay' + (data.note ? ' · ' + String(data.note).slice(0, 100) : ''), u.id + ' ' + u.name, nowStr_(), 'ACTIVE', '']);
      forget_('payadj');
      carried = 'Balance ' + diff + ' → arrears ' + nextLabel;
    } else if (diff < 0) { // paid more: the extra is an advance
      const extra = -diff, per = Number(data.perPeriod) > 0 ? round2_(Math.min(Number(data.perPeriod), extra)) : extra;
      const id = 'A' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
      sheet_(SHEET.ADVANCES).appendRow([id, k.id, k.name, "'" + d, extra, per, "'" + next, 'ACTIVE',
        'Paid extra with ' + label + ' pay' + (data.note ? ' · ' + String(data.note).slice(0, 100) : ''), u.id + ' ' + u.name, nowStr_(), '']);
      forget_('advances');
      carried = 'Extra ' + extra + ' → advance ' + id + ' (cut ' + per + ' a period from ' + nextLabel + ')';
    }
    sheet_(SHEET.PAY).getRange(p.row, 7, 1, 5).setValues([['PAID', p.approvedBy, p.approvedAt, "'" + d, u.id + ' ' + u.name]]);
    sheet_(SHEET.PAY).getRange(p.row, 13, 1, 2).setValues([[amount, carried]]);
    forget_('pay');
  });
  log_(u, 'PAID', period + ' ' + karigarId, 'Net ' + p.net + ', paid ' + amount + ' on ' + d + (carried ? ' · ' + carried : ''));
  return payroll(token, period);
}

function payslip(token, period, karigarId) {
  authStaff_(token, 'approve|reports');
  const k = readKarigars_().filter(x => x.id === karigarId)[0];
  if (!k) throw new Error('Karigar not found.');
  return payslipData_(k, validPeriod_(period));
}

function payslipData_(k, period) {
  const s = getSettings_();
  return { company: s.company, currency: s.currency, karigar: { id: k.id, name: k.name, phone: k.phone },
    period: periodInfo_(period), pay: payFor_(k, period), periods: recentPeriods_() };
}

/* ------------------------------------------------------------------ */
/* Advances (same logic as the attendance app, per pay period)         */
/* ------------------------------------------------------------------ */

function advances(token) {
  const u = authStaff_(token, 'advances|approve');
  const per = periodOf_(todayStr_());
  const names = karigarNames_();
  const changes = readAdvPeriods_();
  const list = readAdvances_().map(a => {
    const st = advanceState_(a, per);
    return Object.assign({}, a, { name: names[a.karigarId] || a.name, thisPeriod: st.thisPeriod, balanceBefore: st.balanceBefore,
      balanceAfter: st.balanceAfter, deductedBefore: st.deductedBefore, changed: st.changed,
      changes: Object.keys(changes).filter(x => x.indexOf(a.id + '|') === 0).map(x => ({ period: x.split('|')[1],
        label: periodInfo_(x.split('|')[1]).label, amount: changes[x].amount, note: changes[x].note })) });
  }).reverse();
  const paid = {};
  readPay_().forEach(p => { paid[p.period + '|' + p.karigarId] = p.status; });
  const adjFrom = prevPeriod_(prevPeriod_(per));
  const adjustments = readAdjustments_().filter(a => a.status === 'ACTIVE' && a.period >= adjFrom)
    .map(a => Object.assign({}, a, { name: names[a.karigarId] || a.name, label: periodInfo_(a.period).label, locked: paid[a.period + '|' + a.karigarId] || '' }))
    .sort((a, b) => b.period.localeCompare(a.period) || a.name.localeCompare(b.name));
  return { period: periodInfo_(per), periods: nextPeriods_(per, 6), adjPeriods: [periodInfo_(prevPeriod_(per))].concat(nextPeriods_(per, 6)), adjustments: adjustments,
    list: list, canEdit: can_(u, 'advances'),
    karigars: readKarigars_().filter(k => k.active).map(k => ({ id: k.id, name: k.name, owed: round2_(list.filter(a => a.karigarId === k.id &&
      a.status !== 'CLOSED').reduce((n, a) => n + a.balanceBefore, 0)) })) };
}

/**
 * Another deduction (gas, rent …) or arrears for a karigar: data = { karigarId, type: DEDUCT / ARREAR, amount, period,
 * repeat (pay periods in a row, 1–12), note }. Not for a pay period already approved for that karigar.
 */
function saveAdjustment(token, data) {
  const u = authStaff_(token, 'advances');
  data = data || {};
  const k = readKarigars_().filter(x => x.id === String(data.karigarId || '').toUpperCase())[0];
  if (!k) throw new Error('Choose the karigar.');
  const type = data.type === 'ARREAR' ? 'ARREAR' : 'DEDUCT', amount = round2_(Number(data.amount));
  if (!(amount > 0)) throw new Error('Enter the amount.');
  const note = String(data.note || '').trim().slice(0, 200);
  if (!note) throw new Error(type === 'ARREAR' ? 'Write what the arrears are for.' : 'Write what the deduction is for (e.g. gas).');
  let per = validPeriod_(data.period || periodOf_(todayStr_()));
  const n = Math.max(1, Math.min(12, Math.floor(Number(data.repeat) || 1))), rows = [], pers = [];
  for (let i = 0; i < n; i++) {
    if (readPay_().some(p => p.period === per && p.karigarId === k.id)) throw new Error('Pay for ' + periodInfo_(per).label + ' is already approved for ' + k.name + '. Choose a later pay period.');
    pers.push(per); per = nextYm_(per);
  }
  withLock_(() => {
    pers.forEach(p => {
      const id = 'J' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
      rows.push([id, k.id, k.name, type, amount, "'" + p, note, u.id + ' ' + u.name, nowStr_(), 'ACTIVE', '']);
    });
    const sh = sheet_(SHEET.PAY_ADJ);
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    forget_('payadj');
  });
  log_(u, type === 'ARREAR' ? 'ADD_ARREARS' : 'ADD_DEDUCTION', k.id, amount + ' · ' + note + ' · ' + pers.map(p => periodInfo_(p).label).join(', '));
  return advances(token);
}

/** Removes a deduction / arrears (kept in the sheet as REMOVED); not once that pay period is approved. */
function removeAdjustment(token, id) {
  const u = authStaff_(token, 'advances');
  const a = readAdjustments_().filter(x => x.id === id && x.status === 'ACTIVE')[0];
  if (!a) throw new Error('Not found.');
  if (readPay_().some(p => p.period === a.period && p.karigarId === a.karigarId)) throw new Error('Pay for ' + periodInfo_(a.period).label + ' is already approved. Undo the approval first.');
  sheet_(SHEET.PAY_ADJ).getRange(a.row, 10, 1, 2).setValues([['REMOVED', u.id + ' ' + u.name + ' ' + nowStr_()]]);
  forget_('payadj');
  log_(u, 'REMOVE_' + (a.type === 'ARREAR' ? 'ARREARS' : 'DEDUCTION'), a.karigarId, a.amount + ' · ' + a.note + ' · ' + periodInfo_(a.period).label);
  return advances(token);
}

function readAdjustments_() {
  return memo_('payadj', () => rows_(SHEET.PAY_ADJ).map((r, i) => ({ row: i + 2, id: String(r[0]), karigarId: String(r[1]).trim().toUpperCase(),
    name: String(r[2]), type: String(r[3]).trim().toUpperCase() === 'ARREAR' ? 'ARREAR' : 'DEDUCT', amount: Number(r[4]) || 0, period: toYm_(r[5]),
    note: String(r[6] || ''), by: String(r[7] || ''), at: String(r[8] || ''), status: String(r[9] || 'ACTIVE').trim().toUpperCase() })).filter(a => a.id && a.karigarId && a.period));
}

/** data = { karigarId, amount, perPeriod, startPeriod, dateGiven, note } */
function saveAdvance(token, data) {
  const u = authStaff_(token, 'advances');
  data = data || {};
  const k = readKarigars_().filter(x => x.id === String(data.karigarId || '').toUpperCase())[0];
  if (!k) throw new Error('Choose the karigar.');
  const amount = Number(data.amount), per = Number(data.perPeriod);
  if (!(amount > 0)) throw new Error('Enter the advance amount.');
  if (!(per > 0)) throw new Error('Enter the deduction per pay period.');
  const start = /^\d{4}-\d{2}$/.test(String(data.startPeriod)) ? data.startPeriod : periodOf_(todayStr_());
  if (readPay_().some(p => p.period === start && p.karigarId === k.id)) throw new Error('Pay for ' + periodInfo_(start).label + ' is already approved. Start later.');
  const id = 'A' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
  sheet_(SHEET.ADVANCES).appendRow([id, k.id, k.name, "'" + (toDateStr_(data.dateGiven) || todayStr_()), amount, per, "'" + start, 'ACTIVE',
    String(data.note || '').slice(0, 200), u.id + ' ' + u.name, nowStr_(), '']);
  forget_('advances');
  log_(u, 'ADD_ADVANCE', k.id, id + ': amount ' + amount + ', per period ' + per + ', from ' + start);
  if (amount >= getSettings_().largeAdvance) alert_('LARGE_ADVANCE', 'Advance of ' + getSettings_().currency + amount + ' given to ' + k.name + ' (' + k.id + ') by ' + u.name + (data.note ? ' · ' + data.note : ''), k.id);
  return advances(token);
}

function topUpAdvance(token, id, data) {
  const u = authStaff_(token, 'advances');
  const a = readAdvances_().filter(x => x.id === id)[0];
  if (!a) throw new Error('Advance not found.');
  const add = Number((data || {}).add);
  if (!(add > 0)) throw new Error('Enter the extra amount given.');
  const date = toDateStr_((data || {}).dateGiven) || todayStr_();
  const line = date + ' +' + add + ((data || {}).note ? ' (' + String(data.note).slice(0, 100) + ')' : '') + ' by ' + u.name;
  const sh = sheet_(SHEET.ADVANCES);
  sh.getRange(a.row, 5).setValue(a.amount + add);
  if (a.status === 'CLOSED') sh.getRange(a.row, 8).setValue('ACTIVE');
  sh.getRange(a.row, 12).setValue(a.topUps.concat([line]).join('\n'));
  forget_('advances');
  log_(u, 'TOPUP_ADVANCE', a.karigarId, a.id + ': ' + a.amount + ' + ' + add);
  if (add >= getSettings_().largeAdvance) alert_('LARGE_ADVANCE', 'Extra advance of ' + getSettings_().currency + add + ' given to ' + (karigarNames_()[a.karigarId] || a.karigarId) + ' by ' + u.name + ' (total now ' + getSettings_().currency + (a.amount + add) + ')', a.karigarId);
  return advances(token);
}

/**
 * The deduction of one advance in one pay period: amount = 'full' (the whole balance), a number (partial; 0 skips
 * the period) or '' to go back to the normal per-period instalment.
 */
function setAdvancePeriod(token, id, period, amount, note) {
  const u = authStaff_(token, 'advances|approve');
  const a = readAdvances_().filter(x => x.id === id)[0];
  if (!a) throw new Error('Advance not found.');
  period = validPeriod_(period);
  if (period < a.startPeriod) throw new Error('This advance starts in ' + periodInfo_(a.startPeriod).label + '.');
  if (readPay_().some(p => p.period === period && p.karigarId === a.karigarId)) throw new Error('Pay for this period is already approved.');
  let value = null;
  if (amount === 'full') value = advanceState_(a, period).balanceBefore;
  else if (amount !== '' && amount !== null && amount !== undefined) {
    value = Number(amount);
    if (!isFinite(value) || value < 0) throw new Error('Enter a valid amount (0 skips this period).');
  }
  const sh = sheet_(SHEET.ADV_PERIODS);
  const ex = readAdvPeriods_()[a.id + '|' + period];
  if (value === null) { if (ex) sh.deleteRow(ex.row); }
  else {
    const row = [a.id, a.karigarId, "'" + period, value, String(note || '').slice(0, 200), u.id + ' ' + u.name, nowStr_()];
    if (ex) sh.getRange(ex.row, 1, 1, row.length).setValues([row]); else sh.appendRow(row);
  }
  forget_('advperiods');
  log_(u, 'ADVANCE_PERIOD', a.karigarId, a.id + ' ' + period + ': ' + (value === null ? 'normal' : value));
  return advances(token);
}

function setAdvanceStatus(token, id, status) {
  const u = authStaff_(token, 'advances');
  status = String(status).toUpperCase();
  if (['ACTIVE', 'PAUSED', 'CLOSED'].indexOf(status) < 0) throw new Error('Invalid status.');
  const a = readAdvances_().filter(x => x.id === id)[0];
  if (!a) throw new Error('Advance not found.');
  sheet_(SHEET.ADVANCES).getRange(a.row, 8).setValue(status);
  forget_('advances');
  log_(u, 'ADVANCE_' + status, a.karigarId, a.id);
  return advances(token);
}

function advanceState_(a, period) {
  let remaining = a.amount, before = 0;
  for (let p = a.startPeriod; p < period && remaining > 0; p = nextYm_(p)) {
    const d = advanceDeduction_(a, p, remaining);
    remaining -= d;
    before += d;
  }
  const thisPeriod = period >= a.startPeriod && remaining > 0 ? advanceDeduction_(a, period, remaining) : 0;
  const change = readAdvPeriods_()[a.id + '|' + period];
  return { deductedBefore: round2_(before), thisPeriod: round2_(thisPeriod), changed: !!change,
    balanceBefore: round2_(Math.max(0, remaining)), balanceAfter: round2_(Math.max(0, remaining - thisPeriod)) };
}

/** Approved period → what was actually deducted; CLOSED → 0; a change for the period → that; else the instalment. */
function advanceDeduction_(a, period, remaining) {
  const saved = readPay_().filter(p => p.period === period && p.karigarId === a.karigarId)[0];
  if (saved) {
    const x = (saved.details.advances || []).filter(y => y.id === a.id)[0];
    return x ? Number(x.deducted) || 0 : 0;
  }
  if (a.status === 'CLOSED') return 0;
  const ch = readAdvPeriods_()[a.id + '|' + period];
  if (ch) return Math.min(ch.amount, remaining);
  return a.status === 'ACTIVE' ? Math.min(a.perPeriod, remaining) : 0;
}

/* ------------------------------------------------------------------ */
/* Masters: karigars, rates, items, materials, BOM, staff              */
/* ------------------------------------------------------------------ */

function karigarList(token) {
  const u = authStaff_(token, 'masters|reports|advances|approve');
  const s = getSettings_();
  const fxm = fixedMap_().byKarigar, mn = machineNames_();
  const list = readKarigars_().map(k => ({ id: k.id, name: k.name, phone: k.phone, active: k.active, joined: k.joined, note: k.note, away: k.away, label: k.label, machines: k.machines,
    team: k.team, manHours: manHours_(k.team, s), machine: fxm[k.id] ? mn[fxm[k.id]] || fxm[k.id] : '' }));
  return { list: list, canEdit: can_(u, 'masters'), shiftHours: s.shiftHours, workDays: s.workDays,
    totalManHours: round2_(list.filter(k => k.active).reduce((n, k) => n + k.manHours, 0)) };
}

/** Man hours a month: shift hours × working days × (mains + Σ helpers' share). */
function manHours_(team, s) {
  return round2_(s.shiftHours * s.workDays * ((team.main || 0) + team.helpers.reduce((n, h) => n + h, 0)));
}

/** A karigar's team: data = { main (number of mains), helpers: [0.4 | 0.5 | 0.6, …] }. */
function setKarigarTeam(token, id, data) {
  const u = authStaff_(token, 'masters');
  const k = readKarigars_().filter(x => x.id === String(id || '').toUpperCase())[0];
  if (!k) throw new Error('Karigar not found.');
  data = data || {};
  const main = Number(data.main);
  if (!(main >= 0) || main % 1) throw new Error('Enter the number of mains.');
  const helpers = (data.helpers || []).map(Number);
  if (helpers.some(h => [0.4, 0.5, 0.6].indexOf(h) < 0)) throw new Error('A helper counts 0.4, 0.5 or 0.6.');
  const sh = sheet_(SHEET.KARIGARS);
  if (String(sh.getRange(1, 9).getValues()[0][0] || '') === '') sh.getRange(1, 9).setValue('Team').setFontWeight('bold').setBackground('#e8eefc');
  sh.getRange(k.row, 9).setValue(JSON.stringify({ main: main, helpers: helpers }));
  forget_('karigars');
  log_(u, 'KARIGAR_TEAM', k.id, k.name + ': ' + main + ' main' + (helpers.length ? ' + helpers ' + helpers.join(', ') : '') + ' (was ' + k.team.main + ' main' + (k.team.helpers.length ? ' + ' + k.team.helpers.join(', ') : '') + ')');
  return karigarList(token);
}

/** Shift hours and working days a month (man hours). */
function setManHourSettings(token, hours, days) {
  const u = authStaff_(token, 'masters');
  hours = Number(hours); days = Number(days);
  if (!(hours > 0 && hours <= 24)) throw new Error('Enter the hours in a shift.');
  if (!(days > 0 && days <= 31)) throw new Error('Enter the working days in a month.');
  setSetting_('Shift Hours', hours); setSetting_('Working Days', days);
  log_(u, 'SETTING', 'Man hours', hours + ' h × ' + days + ' days');
  return karigarList(token);
}

/** data = { id (edit) | new, name, phone, active, note, pin (new only) } */
function saveKarigar(token, data) {
  const u = authStaff_(token, 'masters');
  data = data || {};
  const name = String(data.name || '').trim();
  if (!name) throw new Error('Enter the name.');
  const existing = data.id ? readKarigars_().filter(k => k.id === data.id)[0] : null;
  const label = String(data.label === undefined || data.label === null ? '' : data.label).trim().slice(0, 10);
  const mc = data.machines === '' || data.machines === null || data.machines === undefined ? '' : Number(data.machines);
  if (mc !== '' && (!(mc > 0) || mc % 1)) throw new Error('Machines run: a whole number (or leave it empty).');
  if (label && readKarigars_().some(k => k.active && k.label === label && (!existing || k.id !== existing.id))) throw new Error('Label ' + label + ' is already used by ' + readKarigars_().filter(k => k.active && k.label === label)[0].name + '.');
  if (data.label !== undefined || data.machines !== undefined) ensureHeaders_(sheet_(SHEET.KARIGARS), HEADERS[SHEET.KARIGARS]);
  if (existing) {
    if (data.label !== undefined || data.machines !== undefined) sheet_(SHEET.KARIGARS).getRange(existing.row, 10, 1, 2).setValues([[label, mc]]);
    sheet_(SHEET.KARIGARS).getRange(existing.row, 2, 1, 2).setValues([[name, String(data.phone || '')]]);
    sheet_(SHEET.KARIGARS).getRange(existing.row, 5).setValue(data.active !== false);
    sheet_(SHEET.KARIGARS).getRange(existing.row, 7).setValue(String(data.note || ''));
    log_(u, 'EDIT_KARIGAR', existing.id, name + (data.active === false ? ' (inactive)' : ''));
  } else {
    const id = String(data.newId || '').trim().toUpperCase() || nextKarigarId_();
    if (!/^[A-Z0-9-]{2,12}$/.test(id)) throw new Error('The ID can have letters, digits and - (2 to 12).');
    if (findUser_(id)) throw new Error('The ID ' + id + ' is already used.');
    const pin = String(data.pin || '').trim();
    if (!/^\d{4,8}$/.test(pin)) throw new Error('The PIN must be 4 to 8 digits.');
    sheet_(SHEET.KARIGARS).appendRow([id, name, String(data.phone || ''), hashPin_(pin), true, "'" + todayStr_(), String(data.note || ''), '', '', label, mc]);
    log_(u, 'ADD_KARIGAR', id, name);
  }
  forget_('karigars');
  return karigarList(token);
}

function nextKarigarId_() {
  let n = readKarigars_().length + 1;
  while (findUser_('K' + ('00' + n).slice(-3))) n++;
  return 'K' + ('00' + n).slice(-3);
}

function resetPin(token, id, pin) {
  const u = authStaff_(token, 'masters');
  const target = findUser_(String(id || '').toUpperCase());
  if (!target) throw new Error('Not found.');
  if (target.kind === 'S' && u.role !== 'SUPER') throw new Error('Only a super admin can reset a staff PIN.');
  if (!/^\d{4,8}$/.test(String(pin || ''))) throw new Error('The PIN must be 4 to 8 digits.');
  writePin_(target, String(pin));
  log_(u, 'RESET_PIN', target.id, '');
  return true;
}

/** Rates of one karigar: standard rate, the karigar's own rate for future lots (if any) and the history. */
function rateList(token, karigarId) {
  const u = authStaff_(token, 'masters|reports');
  const today = todayStr_();
  const items = activeItems_();
  const hist = readRates_().filter(r => r.karigarId === karigarId)
    .sort((a, b) => (a.item < b.item ? -1 : a.item > b.item ? 1 : a.from < b.from ? 1 : -1));
  return { karigarId: karigarId, items: items.map(i => ({ code: i.code, name: i.name, type: i.type, standard: standardRateOn_(i.code, today),
    own: karigarRateOn_(karigarId, i.code, today) })), history: hist, canEdit: can_(u, 'masters') };
}

/** The karigar's own rate for FUTURE lots of an item (rate 'STD' = back to the standard rate). data = { karigarId, item, rate, from, note } */
function saveRate(token, data) {
  const u = authStaff_(token, 'masters');
  data = data || {};
  const k = readKarigars_().filter(x => x.id === data.karigarId)[0];
  if (!k) throw new Error('Karigar not found.');
  if (!itemMap_()[data.item]) throw new Error('Choose the item.');
  const std = String(data.rate).toUpperCase() === 'STD';
  const rate = std ? 'STD' : Number(data.rate);
  if (!std && (!(rate >= 0) || data.rate === '' || data.rate === null)) throw new Error('Enter the rate.');
  const from = toDateStr_(data.from) || todayStr_();
  addKarigarRate_(u, k, data.item, rate, from, data.note);
  return rateList(token, k.id);
}

function profitOf_(i, cost) {
  if (i.selling === null) return { selling: null };
  const margin = cost.total === null ? null : round2_(i.selling - cost.total);
  const pct = margin === null || !i.selling ? null : Math.round(margin / i.selling * 1000) / 10;
  return { selling: i.selling, margin: margin, pct: pct, low: pct !== null && pct < getSettings_().lowMargin, incomplete: cost.missing.length > 0 };
}

function itemList(token) {
  const u = authStaff_(token, 'masters|reports|orders|count');
  const canProfit = can_(u, 'profit');
  const bom = bomMap_(), today = todayStr_(), names = karigarNames_();
  const running = ordersWithProgress_().filter(o => o.open);
  return { list: readItems_().map(i => Object.assign({}, i, { bom: bom[i.code] || [], rate: standardRateOn_(i.code, today),
    rateHistory: readRates_().filter(r => r.karigarId === '*' && r.item === i.code).sort((a, b) => (a.from < b.from ? 1 : -1)),
    karigarRates: readKarigars_().map(k => ({ id: k.id, name: k.name, rate: karigarRateOn_(k.id, i.code, today) })).filter(x => x.rate !== null),
    running: running.filter(o => o.item === i.code).map(o => ({ id: o.id, karigar: names[o.karigarId] || o.karigarId, qty: o.qty, remaining: o.remaining,
      rate: o.rate, rateSource: o.rateSource })), cost: pieceCost_(i.code), selling: undefined,
      profit: canProfit ? profitOf_(i, pieceCost_(i.code)) : undefined })),
    materials: readMaterials_().map(m => Object.assign({}, m, { history: priceHistory_(m.code) })), canEdit: can_(u, 'masters'),
    canProfit: canProfit, lowMargin: getSettings_().lowMargin };
}

/** data = { code, name, type: SKU|PART, active }. SKU codes must exist in the Inventory App's Master_SKU. */
function saveItem(token, data) {
  const u = authStaff_(token, 'masters');
  data = data || {};
  const code = String(data.code || '').trim();
  if (!code) throw new Error('Enter the item code.');
  const type = data.type === 'PART' ? 'PART' : 'SKU';
  if (type === 'SKU' && data.checkInventory !== false) {
    let skus = null;
    try { skus = inventorySkus(token); } catch (e) { skus = null; }
    if (skus && !skus.some(s => s.toUpperCase() === code.toUpperCase())) throw new Error(code + ' is not in the Inventory App. Choose it from the list, or make it a part.');
  }
  const ex = readItems_().filter(i => i.code.toUpperCase() === code.toUpperCase())[0];
  const hasRate = data.rate !== '' && data.rate !== null && data.rate !== undefined;
  if (!ex && !hasRate) throw new Error('Enter the standard rate (paid per piece to every karigar).');
  if (hasRate && !(Number(data.rate) >= 0)) throw new Error('Enter a valid standard rate.');
  if (!ex) {
    sheet_(SHEET.RATES).appendRow(['*', code, Number(data.rate), "'" + todayStr_(), u.id + ' ' + u.name, nowStr_(), 'New item']);
    forget_('rates');
  }
  const row = [ex ? ex.code : code, String(data.name || ''), type, data.active !== false];
  if (ex) sheet_(SHEET.ITEMS).getRange(ex.row, 1, 1, 4).setValues([row]); else sheet_(SHEET.ITEMS).appendRow(row);
  forget_('items');
  log_(u, ex ? 'EDIT_ITEM' : 'ADD_ITEM', code, type + (data.active === false ? ' inactive' : ''));
  return itemList(token);
}

/**
 * Deletes an item for good (super admin): only an INACTIVE item that was never used, i.e. no work order (any status),
 * count, repair, cutting or product order has it. Its rates, BOM, product settings and SKU mappings go with it; the
 * Change log keeps what was deleted. An item with history is only deactivated (its records need the code).
 */
function deleteItem(token, code) {
  const u = authStaff_(token, 'masters');
  if (u.role !== 'SUPER') throw new Error('Only a super admin can delete an item.');
  const it = readItems_().filter(i => i.code === String(code || '').trim())[0];
  if (!it) throw new Error('Item not found.');
  if (it.active) throw new Error('Deactivate ' + it.code + ' first.');
  const c = it.code, used = [];
  const wo = readOrders_().filter(o => o.item === c).length;
  if (wo) used.push(wo + ' work order(s)');
  const counted = readBatches_().filter(b => (b.lines || []).concat(b.count1 || [], b.count2 || []).some(l => l && l.item === c)).length +
    rows_(SHEET.LINES).filter(r => String(r[4]).trim() === c).length;
  if (counted) used.push('counts');
  if (readRepairs_().some(r => r.item === c)) used.push('repairs');
  if (readCuttings_().some(x => x.item === c)) used.push('cuttings');
  if (readProdOrders_().some(x => x.sku === c)) used.push('product orders');
  if (used.length) throw new Error(c + ' cannot be deleted: it is used in ' + used.join(', ') + '. Keep it inactive.');
  const rates = readRates_().filter(r => r.item === c), bom = (bomMap_()[c] || []);
  withLock_(() => {
    deleteRowsWhere_(SHEET.RATES, r => String(r[1]).trim() === c);
    deleteRowsWhere_(SHEET.BOM, r => String(r[0]).trim() === c);
    deleteRowsWhere_(SHEET.PRODUCTS, r => String(r[0]).trim() === c);
    deleteRowsWhere_(SHEET.SKU_MAP, r => String(r[2]).trim() === c);
    deleteRowsWhere_(SHEET.ITEMS, r => String(r[0]).trim() === c);
    forget_('items', 'rates', 'bom', 'products', 'skumap');
  });
  log_(u, 'DELETE_ITEM', c, (it.name ? it.name + ', ' : '') + it.type + '; deleted with ' + rates.length + ' rate row(s) (' +
    rates.map(r => (r.karigarId === '*' ? 'standard' : r.karigarId) + ' ' + r.rate + ' from ' + r.from).join(', ') + ') and ' + bom.length + ' BOM line(s)');
  return itemList(token);
}

/** data = { name, unit, active, code (only when editing; a new material gets a code made from its name) } */
function saveMaterial(token, data) {
  const u = authStaff_(token, 'masters');
  data = data || {};
  const baseName = String(data.name || '').trim().replace(/\s+/g, ' ');
  if (!baseName) throw new Error('Enter the material name.');
  const color = String(data.color || '').trim().replace(/\s+/g, ' ').slice(0, 30);
  const name = withColor_(baseName, color);
  const unit = String(data.unit || '').trim();
  if (!unit) throw new Error('Choose the unit used per piece.');
  const all = readMaterials_();
  let code = String(data.code || '').trim().toUpperCase();
  const ex = code ? all.filter(m => m.code === code)[0] : null;
  if (all.some(m => m.name.trim().toLowerCase() === name.toLowerCase() && (!ex || m.code !== ex.code))) throw new Error(name + ' is already in the list.');
  if (!ex && !code) {
    const base = name.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'MAT';
    code = base;
    for (let n = 2; all.some(m => m.code === code); n++) code = base + '-' + n;
  }
  const row = [code, baseName, unit, data.active !== false];
  const reorder = Number(data.reorder) > 0 ? Number(data.reorder) : (ex && data.reorder === undefined ? ex.reorder : 0);
  if (ex) {
    sheet_(SHEET.MATERIALS).getRange(ex.row, 1, 1, 4).setValues([row]);
    sheet_(SHEET.MATERIALS).getRange(ex.row, 11, 1, 2).setValues([[color, reorder || '']]);
    // A roll gives sq m: if the unit is no longer sq m the old roll price cannot be used.
    if (ex.unit !== unit && ex.purchaseType === 'ROLL' && !/^sq\.? ?m/i.test(unit)) sheet_(SHEET.MATERIALS).getRange(ex.row, 5, 1, 6).setValues([['', '', '', '', '', '']]);
  } else sheet_(SHEET.MATERIALS).appendRow(row.concat(['', '', '', '', '', '', color, reorder || '']));
  forget_('materials');
  log_(u, ex ? 'EDIT_MATERIAL' : 'ADD_MATERIAL', code, ex ? [ex.name + ' → ' + name, ex.unit + ' → ' + unit, ex.active !== (data.active !== false) ? (data.active === false ? 'inactive' : 'active') : ''].filter(String).join(', ') : name + ' (' + unit + ')');
  return materialList(token);
}

/**
 * The price of a material as it is bought, and how many BOM units one purchase gives:
 *   ROLL   price per roll, length (m) × width (m)            → sq m per roll      (unit must be sq m)
 *   WEIGHT price per kg, weight of ONE unit in grams          → units per kg = 1000 ÷ grams (e.g. chain: grams per inch)
 *   PACK   price per pack, pieces in a pack (1 = per piece)   → pcs per pack
 *   UNIT   price per unit                                     → 1
 * data = { code, type, price, length, width, grams, count, note }. Issues made from now on use the new cost; earlier
 * issues keep the cost they were issued at.
 */
function setMaterialPrice(token, data) {
  const u = authStaff_(token, 'masters');
  data = data || {};
  const m = readMaterials_().filter(x => x.code === String(data.code || '').toUpperCase())[0];
  if (!m) throw new Error('Material not found.');
  const price = Number(data.price);
  if (!(price > 0)) throw new Error('Enter the price.');
  const type = ['ROLL', 'METER', 'SQM', 'LEN', 'WEIGHT', 'PACK', 'UNIT'].indexOf(data.type) >= 0 ? data.type : 'UNIT';
  let per, purchaseUnit, conv, text;
  if (type === 'LEN') { // used in inch / cm / mm / ft, bought per meter: 1 m = 39.3701 inch …
    const f = perMeter_(m.unit);
    if (!f) throw new Error('"Per m" is for a material used in inch, cm, mm or ft.');
    per = f; purchaseUnit = 'm'; conv = { perM: f };
    text = '1 m = ' + round4_(f) + ' ' + m.unit;
  } else if (type === 'SQM') { // used in m, bought per sq m: 1 m of a W m wide fabric = W sq m, so cost per m = rate × W
    const W = Number(data.width);
    if (!(W > 0) || W > 10) throw new Error('Enter the width of the fabric in meters (e.g. 1.4).');
    if (!/^m$/i.test(String(m.unit).trim())) throw new Error('"Per sq m" is for a material used in m.');
    per = 1 / W; purchaseUnit = 'sq m'; conv = { width: W, length: (m.conversion || {}).length };
    text = 'Per sq m · width ' + W + ' m (1 m = ' + W + ' sq m)';
  } else if (type === 'METER') { // fabric sold by the running meter: rate per m; a roll is just its length
    const L = Number(data.length), W = Number(data.width) || 0;
    if (!(L > 0)) throw new Error('Enter the usual roll length in meters.');
    if (!/^m$/i.test(String(m.unit).trim())) throw new Error('This material is in ' + m.unit + '. Use "Change to meters" first (it changes the BOM, stock and issues to meters).');
    per = 1; purchaseUnit = 'm'; conv = { length: L, width: W || undefined };
    text = 'Roll ' + L + ' m' + (W ? ' (width ' + W + ' m)' : '') + ' · per meter';
  } else if (type === 'ROLL') {
    const L = Number(data.length), W = Number(data.width);
    if (!(L > 0) || !(W > 0)) throw new Error('Enter the roll length and width in meters.');
    if (!/^sq\.? ?m/i.test(m.unit)) throw new Error('A roll is priced per sq m: set this material\'s unit to "sq m" first (and its BOM per piece in sq m).');
    per = round4_(L * W); purchaseUnit = 'roll'; conv = { length: L, width: W };
    text = 'Roll ' + L + ' m × ' + W + ' m = ' + per + ' sq m';
  } else if (type === 'WEIGHT') {
    // A unit that is itself a weight (g / kg) needs no weight per unit: price per kg → per g by itself.
    const u = String(m.unit).trim().toLowerCase(), self = /^(g|gm|gms|gram|grams)$/.test(u) ? 1 : /^(kg|kgs|kilo|kilogram|kilograms)$/.test(u) ? 1000 : 0;
    const g = self || Number(data.grams);
    if (!(g > 0)) throw new Error('Enter the weight of 1 ' + m.unit + ' in grams.');
    per = round4_(1000 / g); purchaseUnit = 'kg'; conv = { grams: g };
    text = self ? '1 kg = ' + per + ' ' + m.unit : '1 ' + m.unit + ' = ' + g + ' g, so 1 kg = ' + per + ' ' + m.unit;
  } else if (type === 'PACK') {
    const n = Number(data.count);
    if (!(n > 0)) throw new Error('Enter how many ' + m.unit + ' are in one pack.');
    per = n; purchaseUnit = n === 1 ? m.unit : 'pack'; conv = { count: n };
    text = n === 1 ? 'Per ' + m.unit : 'Pack of ' + n + ' ' + m.unit;
  } else {
    per = 1; purchaseUnit = m.unit; conv = {}; text = 'Per ' + m.unit;
  }
  const cost = round4_(price / per), today = todayStr_();
  sheet_(SHEET.MATERIALS).getRange(m.row, 5, 1, 6).setValues([[type, purchaseUnit, price, per, JSON.stringify(Object.assign({ text: text }, conv)), "'" + today]]);
  sheet_(SHEET.PRICES).appendRow([m.code, "'" + today, type, purchaseUnit, price, per, text, cost, u.id + ' ' + u.name, nowStr_(), String(data.note || '').slice(0, 200)]);
  forget_('materials');
  log_(u, 'MATERIAL_PRICE', m.code, (m.unitCost === null ? 'none' : m.unitCost) + ' → ' + cost + ' per ' + m.unit + ' (' + text + ', ' + price + ' per ' + purchaseUnit + ')' +
    (data.note ? ' | ' + data.note : ''));
  return materialList(token);
}

/** How many of this length unit make 1 meter (inch 39.3701, cm 100, mm 1000, ft 3.28084); 0 for other units. */
function perMeter_(unit) {
  const u = String(unit || '').trim().toLowerCase();
  return /^(inch|inches|in|")$/.test(u) ? 39.3701 : /^cm$/.test(u) ? 100 : /^mm$/.test(u) ? 1000 : /^(ft|feet|foot)$/.test(u) ? 3.28084 : 0;
}

/**
 * One time, for a fabric bought by the running meter: everything of this material in sq m is changed to m by
 * dividing by the width — unit, BOM per piece, opening stock, bills (what went into the store), material given to
 * karigars, stock-takes, reorder level — and every ₹ per sq m is multiplied by it, so ₹ totals stay the same.
 * apply = false only shows what would change (now → after).
 */
function changeToMeters(token, code, width, apply) {
  const u = authStaff_(token, 'masters');
  const m = readMaterials_().filter(x => x.code === String(code || '').toUpperCase())[0];
  if (!m) throw new Error('Material not found.');
  if (!/^sq\.? ?m/i.test(m.unit)) throw new Error(m.name + ' is in ' + m.unit + ', not sq m.');
  const W = Number(width) || Number((m.conversion || {}).width) || 0;
  if (!(W > 0) || W > 10) throw new Error('Enter the width of the fabric in meters (e.g. 1.47).');
  const d = q => round4_(Number(q) / W), out = [];
  rows_(SHEET.BOM).forEach((r, i) => { if (String(r[1]).trim().toUpperCase() === m.code && Number(r[2]) > 0) out.push({ where: 'BOM · ' + r[0] + ', per piece', now: Number(r[2]), after: d(r[2]), sheet: SHEET.BOM, row: i + 2, col: 3 }); });
  const open = readOpening_()[m.code];
  if (open) out.push({ where: 'Opening stock', now: open.qty, after: d(open.qty), sheet: SHEET.STORE, row: open.row, col: 2 });
  if (m.reorder) out.push({ where: 'Reorder level', now: m.reorder, after: d(m.reorder), sheet: SHEET.MATERIALS, row: m.row, col: 12 });
  let bought = 0, given = 0, takes = 0;
  const bills = readBills_().filter(b => b.lines.some(l => String(l.material).toUpperCase() === m.code));
  bills.forEach(b => b.lines.forEach(l => { if (String(l.material).toUpperCase() === m.code) bought += Number(l.units) || 0; }));
  if (bills.length) out.push({ where: 'Bought on ' + bills.length + ' bill' + (bills.length === 1 ? '' : 's'), now: round3_(bought), after: d(bought) });
  const moves = readMoves_().filter(x => x.materialCode === m.code);
  moves.forEach(x => { given += x.qty; });
  if (moves.length) out.push({ where: 'Material given to karigars (' + moves.length + ' line' + (moves.length === 1 ? '' : 's') + ': balances, lot costs)', now: round3_(given), after: d(given) });
  const tk = rows_(SHEET.TAKES).map((r, i) => ({ r: r, row: i + 2 })).filter(x => String(x.r[3]).toUpperCase() === m.code);
  tk.forEach(x => { takes += Number(x.r[5]) || 0; });
  if (tk.length) out.push({ where: 'Stock-takes (' + tk.length + ')', now: round3_(takes), after: d(takes) });
  const costNow = m.unitCost, costAfter = m.unitCost === null ? null : round4_(m.unitCost * W);
  const L = m.purchaseType === 'ROLL' ? Number((m.conversion || {}).length) || 0 : 0;
  const preview = { code: m.code, name: m.name, width: W, lines: out.map(x => ({ where: x.where, now: x.now, after: x.after })), costNow: costNow, costAfter: costAfter, rollLength: L };
  if (!apply) return preview;
  withLock_(() => {
    out.filter(x => x.sheet).forEach(x => sheet_(x.sheet).getRange(x.row, x.col).setValue(x.after));
    // the material: unit m; a roll priced per roll becomes "per meter" (roll price ÷ length)
    const sh = sheet_(SHEET.MATERIALS);
    sh.getRange(m.row, 3).setValue('m');
    if (m.price !== null) {
      const cv = Object.assign({}, m.conversion || {}, { width: W });
      if (L > 0) { cv.length = L; cv.text = 'Roll ' + L + ' m (width ' + W + ' m) · per meter'; sh.getRange(m.row, 5, 1, 5).setValues([['METER', 'm', round4_(m.price / L), 1, JSON.stringify(cv)]]); }
      else { cv.text = 'Per m'; sh.getRange(m.row, 5, 1, 5).setValues([['UNIT', 'm', costAfter, 1, JSON.stringify(cv)]]); }
    }
    // bills: rolls stay rolls; meters into the store; a roll price becomes a price per meter (same ₹ amount)
    bills.forEach(b => {
      const lines = b.lines.map(l => {
        if (String(l.material).toUpperCase() !== m.code) return l;
        const meters = d(l.units), len = Number(l.qty) > 0 ? round4_(meters / Number(l.qty)) : 0;
        return Object.assign({}, l, { unit: 'm', units: meters, perPurchase: len, length: len, purchaseUnit: 'roll', byMeter: true, price: meters > 0 ? round4_(l.amount / meters) : l.price });
      });
      sheet_(SHEET.BILLS).getRange(b.row, 5).setValue(JSON.stringify(lines));
    });
    // material given: qty ÷ width, cost per unit × width (each lot's ₹ cost stays the same)
    moves.forEach(x => {
      sheet_(SHEET.MOVES).getRange(x.row, 6).setValue(d(x.qty));
      if (x.unitCost !== null) sheet_(SHEET.MOVES).getRange(x.row, 14).setValue(round4_(x.unitCost * W));
    });
    tk.forEach(x => sheet_(SHEET.TAKES).getRange(x.row, 5, 1, 3).setValues([[d(x.r[4]), d(x.r[5]), d(x.r[6])]]));
    // price history in ₹ per m from now on
    rows_(SHEET.PRICES).forEach((r, i) => { if (String(r[0]).trim().toUpperCase() === m.code && Number(r[7]) > 0) sheet_(SHEET.PRICES).getRange(i + 2, 8).setValue(round4_(Number(r[7]) * W)); });
    if (m.price !== null) sheet_(SHEET.PRICES).appendRow([m.code, "'" + todayStr_(), L > 0 ? 'METER' : 'UNIT', 'm', L > 0 ? round4_(m.price / L) : costAfter, 1, 'Changed from sq m to m (width ' + W + ' m)', costAfter, u.id + ' ' + u.name, nowStr_(), 'Change to meters']);
    else { const cv = Object.assign({}, m.conversion || {}, { width: W }); sheet_(SHEET.MATERIALS).getRange(m.row, 9).setValue(JSON.stringify(cv)); } // keep the width for later
    forget_('materials', 'bom', 'bills', 'moves', 'opening', 'takes');
  });
  log_(u, 'CHANGE_TO_METERS', m.code, m.name + ' width ' + W + ' m: ' + out.map(x => x.where + ' ' + x.now + ' → ' + x.after).join('; ') + ' | cost ' + costNow + '/sq m → ' + costAfter + '/m');
  return materialList(token);
}

/**
 * Cost of ONE piece of an item today: material (BOM × cost per unit) + labour (the given rate, or the standard rate).
 * missing = materials without a price.
 */
function pieceCost_(item, labour) {
  const mats = materialMap_();
  const lines = (bomMap_()[item] || []).map(x => {
    const m = mats[x.material] || { name: x.material, unit: '', unitCost: null };
    return { material: m.name || x.material, code: x.material, unit: m.unit, qty: x.qty, unitCost: m.unitCost,
      cost: m.unitCost === null ? null : round2_(x.qty * m.unitCost) };
  });
  const material = round2_(lines.reduce((n, l) => n + (l.cost || 0), 0));
  if (labour === undefined) labour = standardRateOn_(item, todayStr_());
  return { lines: lines, material: material, labour: labour, total: labour === null ? null : round2_(material + labour),
    missing: lines.filter(l => l.unitCost === null).map(l => l.material), noBom: !lines.length };
}

/** Replaces the bill of materials of one item. lines = [{ material, qty }] (per piece). */
function saveBom(token, item, lines) {
  const u = authStaff_(token, 'masters');
  if (!itemMap_()[item]) throw new Error('Item not found.');
  const mats = materialMap_();
  const clean = (lines || []).filter(l => l.material && Number(l.qty) > 0);
  clean.forEach(l => { if (!mats[l.material]) throw new Error('Unknown material: ' + l.material); });
  const before = (bomMap_()[item] || []).map(x => x.material + ' ' + x.qty).join(', ');
  deleteRowsWhere_(SHEET.BOM, r => String(r[0]) === item);
  clean.forEach(l => sheet_(SHEET.BOM).appendRow([item, l.material, Number(l.qty)]));
  forget_('bom');
  log_(u, 'BOM', item, (before || 'none') + ' → ' + (clean.map(l => l.material + ' ' + l.qty).join(', ') || 'none'));
  return itemList(token);
}

function staffList(token) {
  const u = authStaff_(token, 'super');
  if (u.role !== 'SUPER') throw new Error('Only for super admins.');
  return { list: readStaff_().map(s => ({ id: s.id, name: s.name, phone: s.phone, role: s.role, perms: permsOf_(s), active: s.active })), perms: PERMS,
    count2: getSettings_().count2, count2Mode: getSettings_().count2Mode, waitCount2: readBatches_().filter(b => b.status === 'COUNT2').length };
}

/** data = { id (edit) | newId, name, phone, role, perms: [], active, pin (new) } */
function saveStaff(token, data) {
  const u = authStaff_(token, 'super');
  if (u.role !== 'SUPER') throw new Error('Only for super admins.');
  data = data || {};
  const name = String(data.name || '').trim();
  if (!name) throw new Error('Enter the name.');
  const role = data.role === 'SUPER' ? 'SUPER' : 'ADMIN';
  const perms = (data.perms || []).filter(p => PERMS[p]).join(',');
  const ex = data.id ? readStaff_().filter(s => s.id === data.id)[0] : null;
  if (ex) {
    if (ex.id === u.id && (role !== 'SUPER' || data.active === false)) throw new Error('You cannot remove your own super admin access.');
    sheet_(SHEET.STAFF).getRange(ex.row, 2, 1, 2).setValues([[name, String(data.phone || '')]]);
    sheet_(SHEET.STAFF).getRange(ex.row, 5, 1, 3).setValues([[role, perms, data.active !== false]]);
    log_(u, 'EDIT_STAFF', ex.id, role + ' ' + perms + (data.active === false ? ' inactive' : ''));
  } else {
    const id = String(data.newId || '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{2,12}$/.test(id)) throw new Error('Enter an ID (letters, digits and -, 2 to 12).');
    if (findUser_(id)) throw new Error('The ID ' + id + ' is already used.');
    if (!/^\d{4,8}$/.test(String(data.pin || ''))) throw new Error('The PIN must be 4 to 8 digits.');
    sheet_(SHEET.STAFF).appendRow([id, name, String(data.phone || ''), hashPin_(String(data.pin)), role, perms, true]);
    log_(u, 'ADD_STAFF', id, name + ' ' + role + ' ' + perms);
  }
  forget_('staff');
  return staffList(token);
}

/**
 * For Portals (People → Permissions), asked inside Cloudflare only; never add it to API_FUNCTIONS. What this login may do here:
 * { role, perms }, or null when it is gone. set = the new { role, perms }. What is finer than this is kept and checked by the front door
 * (cloud/shared/rights).
 */
function rightsNative_(id, set) {
  const karigar = id.slice(0, 2) === 'K:', p = (karigar ? readKarigars_() : readStaff_()).filter(x => x.id === id.slice(2))[0];
  if (!p) return null;
  if (karigar) return { kind: 'K', role: '', perms: [] };
  if (!set) return { kind: 'S', role: p.role, perms: p.role === 'SUPER' ? [] : permsOf_(p) };
  sheet_(SHEET.STAFF).getRange(p.row, 5, 1, 2).setValues([[set.role, set.perms.join(',')]]);
  log_(null, 'EDIT_STAFF', p.id, 'Portals: ' + set.role + ' ' + set.perms.join(','));
  forget_('staff');
  return set;
}

function changeLog(token, ref) {
  const u = authStaff_(token, 'super');
  if (u.role !== 'SUPER') throw new Error('Only for super admins.');
  return readLog_().filter(l => !ref || l.ref.indexOf(ref) >= 0 || l.details.indexOf(ref) >= 0).slice(-500).reverse();
}

/* ------------------------------------------------------------------ */
/* Alerts (owner, admins and staff with the "alerts" permission)        */
/* ------------------------------------------------------------------ */

function canAlerts_(u) { return u.kind === 'S' && (u.role === 'SUPER' || permsOf_(u).indexOf('alerts') >= 0); }

/** Saves an alert: shown with the 🔔 bell in the app to super admins and staff with the "alerts" permission only. */
function alert_(type, text, ref) {
  try {
    sheet_(SHEET.ALERTS).appendRow(['AL' + Date.now() + Math.floor(Math.random() * 1000), nowStr_(), type, String(text).slice(0, 1000), String(ref || '')]);
  } catch (e) { /* an alert must never stop the work */ }
}
const ALERT_TITLES = { COUNT_DIFFERS: 'count 1 and final count differ', MATERIAL_SHORT: 'material short with a karigar',
  LARGE_ADVANCE: 'large advance', BATCH_CORRECTED: 'locked batch changed', STOCK_TAKE: 'stock-take shortage', LOW_STOCK: 'low store stock',
  JOB_CHANGE_REQUEST: 'machine job change requested' };

function readAlerts_() {
  return rows_(SHEET.ALERTS).map(r => ({ id: String(r[0]), at: String(r[1]), type: String(r[2]), text: String(r[3]), ref: String(r[4]) })).filter(a => a.id);
}
function seenAt_(u) { return pGet_('alerts_seen_' + u.id) || ''; }
function unreadAlerts_(u) { const s = seenAt_(u); return readAlerts_().filter(a => a.at > s).length; }

function alertList(token) {
  const u = authStaff_(token);
  if (!canAlerts_(u)) throw new Error('You do not have permission for this.');
  const seen = seenAt_(u);
  return readAlerts_().slice(-200).reverse().map(a => Object.assign(a, { title: ALERT_TITLES[a.type] || a.type, unread: a.at > seen }));
}
function alertsSeen(token) {
  const u = authStaff_(token);
  pSet_('alerts_seen_' + u.id, nowStr_());
  return true;
}

/** After a count is locked: materials of the karigar that went below zero now. */
function negativeMaterialAlerts_(kid, before) {
  try {
    const was = {};
    (before || []).forEach(b => { was[b.material] = b.balance; });
    forget_('lines');
    materialBalances_().filter(b => b.karigarId === kid && b.balance < -0.0005 && !((was[b.material] || 0) < -0.0005)).forEach(b =>
      alert_('MATERIAL_SHORT', b.karigar + ' has used more ' + b.materialName + ' than was given: ' + b.balance + ' ' + b.unit +
        ' (given ' + b.issued + ', used ' + b.used + ').', kid + '|' + b.material));
  } catch (e) { /* ignore */ }
}

/* ------------------------------------------------------------------ */
/* Raw material store: opening stock + purchase bills − issued         */
/* ------------------------------------------------------------------ */

function readOpening_() {
  return memo_('opening', () => {
    const m = {};
    rows_(SHEET.STORE).forEach((r, i) => { const c = String(r[0]).trim().toUpperCase(); if (c) m[c] = { qty: Number(r[1]) || 0, date: toDateStr_(r[2]), note: String(r[3] || ''), at: String(r[5] || ''), row: i + 2 }; });
    return m;
  });
}

/** Raw material bills only (the store, orders and material prices never see finished goods bills). */
function readBills_() {
  return memo_('bills', () => readAllBills_().filter(b => b.category !== 'FG'));
}
function readFgBills_() {
  return memo_('fgbills', () => readAllBills_().filter(b => b.category === 'FG'));
}
function readAllBills_() {
  return memo_('allbills', () => rows_(SHEET.BILLS).map((r, i) => ({ row: i + 2, id: String(r[0]), date: toDateStr_(r[1]), supplier: String(r[2] || ''),
    billNo: String(r[3] || ''), lines: parseJson_(r[4], []), itemsTotal: Number(r[5]) || 0, charges: Number(r[6]) || 0, chargesNote: String(r[7] || ''),
    total: Number(r[8]) || 0, note: String(r[9] || ''), by: String(r[10] || ''), at: String(r[11] || ''), edited: String(r[12] || ''),
    category: String(r[13] || '').trim().toUpperCase() === 'FG' ? 'FG' : 'RM', inventory: String(r[14] || ''), sent: String(r[15] || ''),
    adj: parseJson_(r[16], []).filter(a => a && !a.removed), adjPending: String(r[16] || '').indexOf('"PENDING"') >= 0,
    challanNo: String(r[17] || ''), noBill: String(r[18] || '').toUpperCase() === 'YES' })).map(b => Object.assign(b, { billPending: !b.billNo && !b.noBill })).filter(b => b.id));
}
/** Every excess / short entry of a bill, also the removed ones (kept until their reversal reached the Inventory App). */
function fgAdjAll_(b) {
  return parseJson_(sheet_(SHEET.BILLS).getRange(b.row, 17).getValue(), []);
}

/**
 * Per material: opening + purchased − issued to karigars − cut in the Cutting Room (issues waiting for confirmation
 * count as issued). The opening stock is what was in the store at the moment it was saved, so only bills, issues and
 * cuttings ENTERED after that count (a material without an opening stock starts with its first bill). tracked = the
 * store is kept for it.
 * Cutting: a cutting on the table or completed takes its fabric (the actual cut, else the calculation) out of the store;
 * planned or removed ones do not. A job then gets cut pieces, so the CR material issued with it is taken from the store
 * only for what its cut pieces do not cover (Cut Used × per piece).
 */
function storeStockMap_() { return memo_('storemap', storeStockCalc_); }
function storeStockCalc_() {
  const open = readOpening_(), m = {}, start = {};
  const get = c => m[c] = m[c] || { opening: 0, purchased: 0, issued: 0, cut: 0, tracked: false };
  Object.keys(open).forEach(c => { get(c).opening = open[c].qty; m[c].tracked = true; start[c] = open[c].at; });
  const bills = readBills_();
  bills.forEach(b => b.lines.forEach(l => { const c = String(l.material).toUpperCase(); if (!(c in start) || b.at < start[c]) { if (!open[c]) start[c] = start[c] && start[c] < b.at ? start[c] : b.at; } }));
  bills.forEach(b => b.lines.forEach(l => {
    const c = String(l.material).toUpperCase();
    if (b.at >= start[c]) { const x = get(c); x.purchased += Number(l.units) || 0; x.tracked = true; }
  }));
  const net = {}; // work order | CR material → net issued (issues − returns) entered after the store started
  const cr = {}; readMaterials_().forEach(x => { if (x.tags.indexOf('CR') >= 0) cr[x.code] = true; });
  readMoves_().forEach(mv => {
    if (mv.status === 'REJECTED' || !(mv.materialCode in start) || mv.enteredAt < start[mv.materialCode]) return;
    const q = mv.type === 'RETURN' ? (mv.status === 'CONFIRMED' ? -mv.qty : 0) : mv.qty;
    if (mv.workOrder && cr[mv.materialCode]) { const k = mv.workOrder + '|' + mv.materialCode; net[k] = (net[k] || 0) + q; return; }
    get(mv.materialCode).issued += q;
  });
  if (Object.keys(net).length) {
    const orders = orderMap_(), bom = bomMap_();
    Object.keys(net).forEach(k => {
      const wo = k.split('|')[0], code = k.split('|').slice(1).join('|'), o = orders[wo];
      const per = o ? ((bom[o.item] || []).filter(x => x.material === code)[0] || {}).qty || 0 : 0;
      const covered = o ? (o.cutUsed || 0) * per : 0;
      get(code).issued += Math.max(0, net[k] - covered);
    });
  }
  // Opening cuttings (cut before the app) never take fabric from the store.
  readCuttings_().filter(c => (c.status === 'TODO' || c.status === 'TODAY' || c.status === 'DONE') && !c.opening).forEach(c => cutActual_(c).forEach(x => {
    const code = String(x.code || '').toUpperCase();
    if (!(code in start) || String(c.at) < start[code]) return;
    get(code).cut += x.actual !== null && x.actual !== undefined ? x.actual : Number(x.qty) || 0;
  }));
  Object.keys(m).forEach(c => { const x = m[c]; x.issued = round3_(x.issued); x.cut = round3_(x.cut); x.inStore = round3_(x.opening + x.purchased - x.issued - x.cut); });
  return m;
}

/** Low-stock alerts for materials that went below their reorder level since "before". */
function lowStockAlerts_(before) {
  try {
    forget_('moves');
    const now = storeStockMap_(), mats = materialMap_();
    Object.keys(now).forEach(c => {
      const mt = mats[c], x = now[c], b = before[c];
      if (!mt || !mt.reorder || !x.tracked) return;
      if (x.inStore < mt.reorder && !(b && b.tracked && b.inStore < mt.reorder))
        alert_('LOW_STOCK', mt.name + ' is low in the store: ' + x.inStore + ' ' + mt.unit + ' left (reorder level ' + mt.reorder + ').', c);
    });
  } catch (e) { /* ignore */ }
}

function storeView(token) {
  const u = authStaff_(token, 'store|reports|masters');
  const st = storeStockMap_(), open = readOpening_();
  const list = readMaterials_().map(m => storeRow_(m, st, open));
  const month = todayStr_().slice(0, 7);
  const bills = readBills_().slice().reverse();
  const mats = materialMap_(), pos = poState_(), fills = {};
  pos.forEach(o => { o.bills.forEach(b => (fills[b] = fills[b] || []).push(o.id)); if (o.closedBill) (fills[o.closedBill] = fills[o.closedBill] || []).indexOf(o.id) < 0 && fills[o.closedBill].push(o.id); });
  const openOrders = pos.filter(o => !o.done).map(o => {
    const m = mats[o.material] || {}, ba = m.code ? boughtAs_(m) : { unit: o.purchaseUnit, per: 1 };
    return { id: o.id, material: o.material, name: m.name || o.material, unit: m.unit || '', supplier: o.supplier, date: o.date, qty: o.qty, purchaseUnit: o.purchaseUnit,
      units: o.units, received: o.received, note: o.note, bills: o.bills, per: ba.per, byMeter: m.purchaseType === 'METER', poNo: o.poNo || '', rate: o.rate,
      poQty: poQtyOf_(o, m).qty, poUnit: poQtyOf_(o, m).unit, kind: 'RM', expected: o.expected, late: lateDays_(o) };
  });
  const fgs = fgState_(), fgFills = {};
  fgs.forEach(o => { o.bills.forEach(b => (fgFills[b] = fgFills[b] || []).push(o.id)); if (o.closedBill) (fgFills[o.closedBill] = fgFills[o.closedBill] || []).indexOf(o.id) < 0 && fgFills[o.closedBill].push(o.id); });
  bills.forEach(b => { b.orders = fills[b.id] || []; b.category = 'RM'; });
  return { list: list, bills: bills.slice(0, 300), openFgOrders: fgs.filter(o => !o.done).map(fgOrderView_),
    fgBills: readFgBills_().slice().reverse().slice(0, 200).map(b => Object.assign({}, b, { orders: fgFills[b.id] || [] })), skus: activeItems_().filter(i => i.type === 'SKU').map(i => i.code), suppliers: supplierList_(), canEdit: can_(u, 'store'), openOrders: openOrders,
    poApp: !!(getSettings_().poAppUrl && getSettings_().poAppSecret), canPo: can_(u, 'store') || can_(u, 'cutting') || can_(u, 'machines'),
    monthCharges: round2_(bills.filter(b => b.date.slice(0, 7) === month).reduce((n, b) => n + b.charges, 0)),
    monthPurchases: round2_(bills.filter(b => b.date.slice(0, 7) === month).reduce((n, b) => n + b.itemsTotal, 0)),
    stockValue: round2_(list.reduce((n, x) => n + (x.tracked && x.value ? x.value : 0), 0)) };
}

/** One material's store figures (Stock & bills, and the opening stock form in the Material Room). */
function storeRow_(m, st, open) {
    const x = st[m.code] || { opening: 0, purchased: 0, issued: 0, inStore: 0, tracked: false };
    return { code: m.code, name: m.name, unit: m.unit, active: m.active, unitCost: m.unitCost, reorder: m.reorder,
      opening: round3_(x.opening), openingDate: (open[m.code] || {}).date || '', purchased: round3_(x.purchased), issued: round3_(x.issued), cut: round3_(x.cut || 0),
      inStore: x.inStore, tracked: x.tracked, value: m.unitCost === null ? null : round2_(x.inStore * m.unitCost),
      low: x.tracked && m.reorder > 0 && x.inStore < m.reorder, negative: x.tracked && x.inStore < -0.0005,
      purchaseType: m.purchaseType, purchaseUnit: m.purchaseUnit, perPurchase: m.perPurchase, price: m.price,
      rollL: (m.conversion || {}).length || null, rollW: (m.conversion || {}).width || null };
}

/** The stock a material had before bills were entered (in its BOM unit). Can be corrected later. */
function setOpeningStock(token, code, qty, note) {
  const u = authStaff_(token, 'store');
  code = String(code || '').toUpperCase();
  const m = materialMap_()[code];
  if (!m) throw new Error('Material not found.');
  if (qty === '' || qty === null || !isFinite(Number(qty)) || Number(qty) < 0) throw new Error('Enter the stock in ' + m.unit + '.');
  qty = Number(qty);
  const ex = readOpening_()[code];
  const row = [code, qty, "'" + todayStr_(), String(note || '').slice(0, 200), u.id + ' ' + u.name, nowStr_()];
  if (ex) sheet_(SHEET.STORE).getRange(ex.row, 1, 1, row.length).setValues([row]); else sheet_(SHEET.STORE).appendRow(row);
  forget_('opening');
  log_(u, 'OPENING_STOCK', code, m.name + ': ' + (ex ? ex.qty + ' → ' : '') + qty + ' ' + m.unit + (note ? ' | ' + note : ''));
  return storeView(token);
}

/**
 * Bill / challan (Dec 2026): goods come with a bill, with only a challan, or with nothing. data.docType = BILL (bill no.
 * needed) | CHALLAN (challan no. needed, bill later) | NONE (bill later). noBill = no bill will ever come (not pending).
 * Without docType (older pages) only the bill no. is used, as before.
 */
function billDoc_(data) {
  const t = String(data.docType || '').toUpperCase();
  let billNo = String(data.billNo || '').trim().slice(0, 50);
  const challan = String(data.challanNo || '').trim().slice(0, 50);
  if (t === 'BILL' && !billNo) throw new Error('Enter the bill number (or choose Challan / Nothing).');
  if (t === 'CHALLAN' && !challan) throw new Error('Enter the challan number.');
  if (t && t !== 'BILL') billNo = '';
  return { billNo: billNo, challan: challan, noBill: !billNo && data.noBill ? 'YES' : '' };
}
/** Bill no. received later for a challan / no-bill entry (or mark that no bill will come). */
function setBillNo(token, id, billNo, noBill) {
  const u = authStaff_(token, 'store');
  const b = readAllBills_().filter(x => x.id === String(id || ''))[0];
  if (!b) throw new Error('Bill not found.');
  billNo = String(billNo || '').trim().slice(0, 50);
  if (!billNo && !noBill) throw new Error('Enter the bill number.');
  const sh = sheet_(SHEET.BILLS);
  ensureHeaders_(sh, HEADERS[SHEET.BILLS]);
  withLock_(() => {
    sh.getRange(b.row, 4).setValue(billNo);
    sh.getRange(b.row, 19).setValue(billNo ? '' : 'YES');
    sh.getRange(b.row, 13).setValue((b.edited ? b.edited + '\n' : '') + nowStr_() + ' ' + u.name);
  });
  forget_('bills', 'fgbills', 'allbills');
  log_(u, 'BILL_NO', id, (b.supplier || '') + (b.challanNo ? ' challan ' + b.challanNo : '') + ': ' + (billNo ? 'bill no. ' + billNo : 'no bill will come'));
  return storeView(token);
}

/**
 * A purchase bill (new, or an edit when data.id is given):
 * data = { id?, date, supplier, billNo, note, charges, chargesNote, lines: [{ material, qty, price }] }
 *   qty and price are per PURCHASE unit (roll / kg / pack / unit, as set in the material's Price).
 *   charges = bilty, loading, unloading …: paid with the bill but NOT part of any material's price.
 * The newest bill of a material also becomes its price.
 */
function saveBill(token, data) {
  const u = authStaff_(token, 'store');
  data = data || {};
  const mats = materialMap_();
  const poBefore = {};
  poState_().forEach(o => { poBefore[o.id] = o.received; });
  const date = toDateStr_(data.date) || todayStr_();
  const lines = (data.lines || []).filter(l => l && l.material).map(l => {
    const m = mats[String(l.material).toUpperCase()];
    if (!m) throw new Error('Unknown material: ' + l.material);
    const qty = Number(l.qty), price = Number(l.price);
    if (!(qty > 0)) throw new Error('Enter the quantity bought of ' + m.name + '.');
    if (!(price >= 0) || l.price === '' || l.price === null) throw new Error('Enter the price of ' + m.name + '.');
    if (m.purchaseType === 'METER') { // rolls × length of each roll = meters; the rate is per meter
      const len = Number(l.length) > 0 ? Number(l.length) : Number((m.conversion || {}).length) || 0;
      if (!(len > 0)) throw new Error('Enter the length of each roll of ' + m.name + '.');
      const meters = round3_(qty * len);
      return { material: m.code, name: m.name, qty: qty, purchaseUnit: 'roll', perPurchase: len, length: len, byMeter: true, units: meters, unit: m.unit,
        price: price, amount: round2_(meters * price) };
    }
    // This bill's own size of one roll / pack / kg (rolls can differ from the usual size); else the material's usual one.
    const L = Number(l.length), W = Number(l.width), own = m.purchaseType === 'ROLL' && L > 0 && W > 0 ? round4_(L * W) : Number(l.per);
    const per = own > 0 ? own : (m.perPurchase || 1), pu = m.purchaseType ? m.purchaseUnit : m.unit;
    const out = { material: m.code, name: m.name, qty: qty, purchaseUnit: pu, perPurchase: per, units: round3_(qty * per), unit: m.unit, price: price, amount: round2_(qty * price) };
    if (m.purchaseType === 'ROLL' && L > 0 && W > 0) { out.length = L; out.width = W; }
    return out;
  });
  if (!lines.length) throw new Error('Add at least one material.');
  const charges = Number(data.charges) || 0;
  if (charges < 0) throw new Error('Charges cannot be negative.');
  const itemsTotal = round2_(lines.reduce((n, l) => n + l.amount, 0));
  const total = round2_(itemsTotal + charges);
  const ex = data.id ? readBills_().filter(b => b.id === data.id)[0] : null;
  if (data.id && !ex) throw new Error('Bill not found.');
  const id = ex ? ex.id : withLock_(() => nextId_(SHEET.BILLS, 'B-'));
  const supplier = saveSupplier_(u, data.supplier);
  const doc = billDoc_(data);
  ensureHeaders_(sheet_(SHEET.BILLS), HEADERS[SHEET.BILLS]);
  const row = [id, "'" + date, supplier, doc.billNo, JSON.stringify(lines), itemsTotal,
    charges, String(data.chargesNote || '').slice(0, 200), total, String(data.note || '').slice(0, 300)];
  if (ex) {
    sheet_(SHEET.BILLS).getRange(ex.row, 1, 1, row.length).setValues([row]);
    sheet_(SHEET.BILLS).getRange(ex.row, 13).setValue((ex.edited ? ex.edited + '\n' : '') + nowStr_() + ' ' + u.name);
    if (data.docType) sheet_(SHEET.BILLS).getRange(ex.row, 18, 1, 2).setValues([[doc.challan, doc.noBill]]); // older pages keep them
    log_(u, 'EDIT_BILL', id, billText_(ex) + ' → ' + billText_({ lines: lines, charges: charges, total: total, supplier: row[2], billNo: row[3], date: date }));
  } else {
    sheet_(SHEET.BILLS).appendRow(row.concat([u.id + ' ' + u.name, nowStr_(), '', '', '', '', '', doc.challan, doc.noBill]));
    log_(u, 'NEW_BILL', id, billText_({ lines: lines, charges: charges, total: total, supplier: row[2], billNo: row[3], date: date }));
  }
  forget_('bills');
  // The newest bill sets the material's price (same way of buying, new price).
  lines.forEach(l => {
    const m = materialMap_()[l.material];
    const newer = readBills_().some(b => b.id !== id && b.date > date && b.lines.some(x => x.material === l.material));
    if (newer || (m.price === l.price && (m.perPurchase || 1) === (l.perPurchase || 1) && m.priceDate >= date)) return;
    if (l.byMeter) { // price per meter; the newest roll length becomes the usual one
      const cv = Object.assign({}, m.conversion || {}, { length: l.length });
      cv.text = 'Roll ' + l.length + ' m' + (cv.width ? ' (width ' + cv.width + ' m)' : '') + ' · per meter';
      if (newer || (m.price === l.price && Number((m.conversion || {}).length) === l.length && m.priceDate >= date)) return;
      sheet_(SHEET.MATERIALS).getRange(m.row, 5, 1, 6).setValues([['METER', 'm', l.price, 1, JSON.stringify(cv), "'" + date]]);
      sheet_(SHEET.PRICES).appendRow([m.code, "'" + date, 'METER', 'm', l.price, 1, cv.text, l.price, u.id + ' ' + u.name, nowStr_(), 'Bill ' + id + (row[3] ? ' (' + row[3] + ')' : '')]);
      forget_('materials');
      return;
    }
    const type = m.purchaseType || 'UNIT', per = l.perPurchase || m.perPurchase || 1;
    const conv = Object.assign({}, m.conversion || {}, l.length ? { length: l.length, width: l.width } : {});
    const sized = per !== (m.perPurchase || 1);
    const text = sized ? (l.length ? 'Per roll (' + l.length + ' m × ' + l.width + ' m = ' + per + ' ' + m.unit + ')' : '1 ' + (m.purchaseUnit || m.unit) + ' = ' + per + ' ' + m.unit)
      : ((m.conversion && m.conversion.text) || ('Per ' + m.unit));
    if (sized && !l.length && type === 'PACK') conv.count = per;
    sheet_(SHEET.MATERIALS).getRange(m.row, 5, 1, 6).setValues([[type, m.purchaseType ? m.purchaseUnit : m.unit, l.price, per,
      JSON.stringify(Object.assign(conv, { text: text })), "'" + date]]);
    sheet_(SHEET.PRICES).appendRow([m.code, "'" + date, type, m.purchaseType ? m.purchaseUnit : m.unit, l.price, per, text, round4_(l.price / per), u.id + ' ' + u.name, nowStr_(),
      'Bill ' + id + (row[3] ? ' (' + row[3] + ')' : '')]);
    forget_('materials');
  });
  // Material Room orders of this supplier filled by the bill (same vendor and material, see poState_).
  forget_('bills');
  // Orders ticked "complete with this bill": closed now, even when less came (nothing more expected on them).
  const want = (data.completeOrders || []).map(String);
  if (want.length) {
    const sh = sheet_(SHEET.PORDERS);
    if (String(sh.getRange(1, 14).getValues()[0][0] || '') === '') sh.getRange(1, 14).setValue('Closed Bill').setFontWeight('bold').setBackground('#e8eefc');
    poState_().filter(o => want.indexOf(o.id) >= 0 && !o.done).forEach(o => {
      if (o.supplier.toLowerCase() !== supplier.toLowerCase()) throw new Error(o.id + ' is an order of ' + o.supplier + ', not of ' + supplier + '.');
      sh.getRange(o.row, 8).setValue('CLOSED');
      sh.getRange(o.row, 12, 1, 3).setValues([[u.id, nowStr_(), id]]);
      log_(u, 'PURCHASE_ORDER_DONE', o.id, o.material + ' from ' + o.supplier + ': completed with bill ' + id);
    });
    forget_('porders');
  }
  const filled = poState_().filter(o => (o.received || 0) !== (poBefore[o.id] || 0) || want.indexOf(o.id) >= 0).map(o => ({ id: o.id, name: (mats[o.material] || {}).name || o.material,
    received: o.received, units: o.units, unit: (mats[o.material] || {}).unit || '', done: o.done }));
  const checks = billChecks_('RM', id);
  if (filled.some(o => (poState_().filter(x => x.id === o.id)[0] || {}).poNo)) poStatusPushSoon_();
  return Object.assign(storeView(token), { ordersFilled: filled, saved: id, checks: checks });
}

/* ---------- suppliers ---------- */
function readSuppliers_() {
  return memo_('suppliers', () => rows_(SHEET.SUPPLIERS).map((r, i) => ({ row: i + 2, name: String(r[0] || '').trim() })).filter(x => x.name));
}
function cleanSupplier_(name) { return String(name || '').trim().replace(/\s+/g, ' ').slice(0, 100); }
/** The name as saved (same spelling for the same supplier, any case); a new name is saved. */
function saveSupplier_(u, name) {
  name = cleanSupplier_(name);
  if (!name) return '';
  const have = readSuppliers_().filter(x => x.name.toLowerCase() === name.toLowerCase())[0];
  if (have) return have.name;
  const fromBills = readBills_().filter(b => b.supplier.toLowerCase() === name.toLowerCase())[0];
  if (fromBills) name = fromBills.supplier; // older bills (before suppliers were saved) keep their spelling
  sheet_(SHEET.SUPPLIERS).appendRow([name, u.id + ' ' + u.name, nowStr_(), '']);
  forget_('suppliers');
  return name;
}
/** Saved suppliers plus any name on an older bill, with how many bills and the last bill date. */
function supplierList_() {
  const m = {};
  const get = n => { const k = n.toLowerCase(); return m[k] = m[k] || { name: n, bills: 0, last: '' }; };
  readSuppliers_().forEach(x => get(x.name));
  readBills_().forEach(b => { if (!b.supplier) return; const x = get(b.supplier); x.bills++; if (b.date > x.last) x.last = b.date; });
  return Object.keys(m).map(k => m[k]).sort((a, b) => a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1);
}
/** Rename a supplier: its saved name and every bill with it. Renaming to another saved supplier joins the two. */
function renameSupplier(token, oldName, newName) {
  const u = authStaff_(token, 'store');
  oldName = cleanSupplier_(oldName); newName = cleanSupplier_(newName);
  if (!oldName) throw new Error('Supplier not found.');
  if (!newName) throw new Error('Type the new name.');
  const lo = oldName.toLowerCase();
  withLock_(() => {
    const sups = readSuppliers_(), other = sups.filter(x => x.name.toLowerCase() === newName.toLowerCase() && x.name.toLowerCase() !== lo)[0];
    if (other) newName = other.name;
    const sh = sheet_(SHEET.SUPPLIERS), mine = sups.filter(x => x.name.toLowerCase() === lo);
    if (other) mine.slice().reverse().forEach(x => sh.deleteRow(x.row));
    else if (mine.length) sh.getRange(mine[0].row, 1).setValue(newName), sh.getRange(mine[0].row, 4).setValue(nowStr_() + ' ' + u.name + ': ' + oldName + ' → ' + newName);
    else sh.appendRow([newName, u.id + ' ' + u.name, nowStr_(), nowStr_() + ' ' + u.name + ': ' + oldName + ' → ' + newName]);
    let n = 0;
    readAllBills_().forEach(b => { if (b.supplier.toLowerCase() === lo) { sheet_(SHEET.BILLS).getRange(b.row, 3).setValue(newName); n++; } });
    readPOrders_().forEach(o => { if (o.supplier.toLowerCase() === lo) sheet_(SHEET.PORDERS).getRange(o.row, 3).setValue(newName); });
    forget_('suppliers'); forget_('bills'); forget_('porders');
    log_(u, 'RENAME_SUPPLIER', newName, oldName + ' → ' + newName + ' (' + n + ' bill' + (n === 1 ? '' : 's') + ')' + (other ? ', joined with the existing supplier' : ''));
  });
  return storeView(token);
}

function billText_(b) {
  return (b.date || '') + ' ' + (b.supplier || '') + (b.billNo ? ' #' + b.billNo : '') + ': ' + b.lines.map(l => l.byMeter ? l.name + ' ' + l.qty + ' rolls × ' + l.length + ' m = ' + l.units + ' m @ ' + l.price + '/m' : l.name + ' ' + l.qty + ' ' + l.purchaseUnit + ' @ ' + l.price).join(', ') +
    (b.charges ? ' + charges ' + b.charges : '') + ' = ' + b.total;
}

/* ------------------------------------------------------------------ */
/* Stock-take at the karigar: counted vs what the app expects          */
/* ------------------------------------------------------------------ */

/** data = { karigarId, note, lines: [{ material, counted }] } — saved; shortages raise an alert. Nothing is deducted. */
function stockTake(token, data) {
  const u = authStaff_(token, 'issue|confirm|store');
  data = data || {};
  const kid = String(data.karigarId || '').toUpperCase();
  const k = readKarigars_().filter(x => x.id === kid)[0];
  if (!k) throw new Error('Choose the karigar.');
  const bal = {};
  materialBalances_().filter(b => b.karigarId === kid).forEach(b => { bal[b.material] = b; });
  const lines = (data.lines || []).filter(l => l && l.material && l.counted !== '' && l.counted !== null && l.counted !== undefined);
  if (!lines.length) throw new Error('Enter at least one counted quantity.');
  const today = todayStr_(), mats = materialMap_();
  const short = [];
  const rows = lines.map((l, n) => {
    const code = String(l.material).toUpperCase(), counted = Number(l.counted);
    if (!(counted >= 0)) throw new Error('Counted quantities must be 0 or more.');
    const expected = bal[code] ? bal[code].balance : 0, diff = round3_(counted - expected);
    if (diff < -0.0005) short.push(((mats[code] || {}).name || code) + ' ' + diff + ' ' + ((mats[code] || {}).unit || '') + ' (expected ' + expected + ', counted ' + counted + ')');
    return ['T' + Date.now() + n, "'" + today, kid, code, expected, counted, diff, String(data.note || '').slice(0, 200), u.id + ' ' + u.name, nowStr_()];
  });
  sheet_(SHEET.TAKES).getRange(sheet_(SHEET.TAKES).getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  forget_('takes');
  log_(u, 'STOCK_TAKE', kid, rows.map(r => r[3] + ' expected ' + r[4] + ', counted ' + r[5]).join('; '));
  if (short.length) alert_('STOCK_TAKE', 'Stock-take at ' + k.name + ' (' + kid + ') by ' + u.name + ': less material than expected: ' + short.join('; '), kid);
  return materialBalance(token);
}

function readTakes_() {
  return memo_('takes', () => rows_(SHEET.TAKES).map(r => ({ date: toDateStr_(r[1]), karigarId: String(r[2]).toUpperCase(), material: String(r[3]).toUpperCase(),
    expected: Number(r[4]) || 0, counted: Number(r[5]) || 0, diff: Number(r[6]) || 0, by: String(r[8] || '').replace(/^\S+ /, '') })));
}

/* ------------------------------------------------------------------ */
/* Profit per item (owner, admins and staff with "profit")             */
/* ------------------------------------------------------------------ */

function saveSellingPrice(token, code, price) {
  const u = authStaff_(token, 'profit');
  const i = readItems_().filter(x => x.code === code)[0];
  if (!i) throw new Error('Item not found.');
  const v = price === '' || price === null ? '' : Number(price);
  if (v !== '' && !(v >= 0)) throw new Error('Enter a valid selling price.');
  sheet_(SHEET.ITEMS).getRange(i.row, 5).setValue(v);
  forget_('items');
  log_(u, 'SELLING_PRICE', code, (i.selling === null ? 'none' : i.selling) + ' → ' + (v === '' ? 'none' : v));
  return itemList(token);
}

/* ------------------------------------------------------------------ */
/* Readers                                                             */
/* ------------------------------------------------------------------ */

/**
 * All data rows of a tab, read once per request (forgotten after any write).
 * Speed: a copy of each tab is kept in the script cache (fast memory), so a screen reads it in one quick call
 * instead of opening the tab. Every write through sheet_() gives the tab a new version (the old copy is never
 * used again), a tab written in this request is always read from the sheet itself, and editing a cell in the
 * Google Sheet by hand (onEdit) also renews it. Copies expire after CACHE_TTL anyway.
 */
function rows_(name) {
  return memo_('rows|' + name, () => {
    const hit = name !== SHEET.LOG && !TOUCHED[name] ? cacheRows_(name) : null;
    if (hit) return hit;
    const sh = MEMO['sh|' + name] || SpreadsheetApp.getActive().getSheetByName(name), last = sh ? sh.getLastRow() : 0;
    // Google Sheets turns written times ('2026-11-12 09:24') into dates: read them back as that same text.
    const rows = last < 2 ? [] : sh.getRange(2, 1, last - 1, HEADERS[name].length).getValues()
      .map(r => r.map(x => (x instanceof Date ? Utilities.formatDate(x, tz_(), 'yyyy-MM-dd HH:mm') : x)));
    if (name !== SHEET.LOG && !TOUCHED[name]) cacheStore_(name, rows);
    return rows;
  });
}

const CACHE_TTL = 1200;          // seconds a copy may be used (20 min) — hand edits that onEdit misses show within this time
const CACHE_CHUNK = 80000;       // characters per cache value (the limit is 100 KB)
const CACHE_MAX_CHUNKS = 40;
const TOUCHED = {};              // tabs written in this request
let CACHE_VERS = null;
function sc_() { try { return CacheService.getScriptCache(); } catch (e) { return null; } }
/*
 * Google's storage (cache, script properties) can time out now and then ("DEADLINE_EXCEEDED"). Every read and write
 * goes through these: one quick retry, then it carries on without (the cache is only for speed).
 */
function tryTwice_(fn, fallback) {
  for (let i = 0; i < 2; i++) { try { return fn(); } catch (e) { if (i === 0) { try { Utilities.sleep(150); } catch (e2) { /* ignore */ } } } }
  return fallback;
}
function cGet_(k) { return tryTwice_(() => CacheService.getScriptCache().get(k), null); }
const BUSY = {};
/** Like cGet_/pGet_ but a storage failure (not just "not there") comes back as BUSY. */
function cGetB_(k) { return tryTwice_(() => CacheService.getScriptCache().get(k), BUSY); }
function pGetB_(k) { return tryTwice_(() => PropertiesService.getScriptProperties().getProperty(k), BUSY); }
function cPut_(k, v, t) { return tryTwice_(() => { CacheService.getScriptCache().put(k, v, t); return true; }, false); }
function cDel_(k) { return tryTwice_(() => { CacheService.getScriptCache().remove(k); return true; }, false); }
function pGet_(k) { return tryTwice_(() => PropertiesService.getScriptProperties().getProperty(k), null); }
function pSet_(k, v) { return tryTwice_(() => { PropertiesService.getScriptProperties().setProperty(k, v); return true; }, false); }
function pDel_(k) { return tryTwice_(() => { PropertiesService.getScriptProperties().deleteProperty(k); return true; }, false); }
/** Once a day (from the 5-minute job): expired login sessions are removed from the script properties. */
function cleanSessions_() {
  if (Number(pGet_('sessions_cleaned') || 0) > Date.now() - 86400000) return;
  tryTwice_(() => {
    const props = PropertiesService.getScriptProperties(), all = props.getProperties(), now = Date.now();
    Object.keys(all).forEach(k => {
      if (k.indexOf('tok_') !== 0) return;
      let v = null; try { v = JSON.parse(all[k]); } catch (e) { v = null; }
      if (!v || !(v.x > now)) props.deleteProperty(k);
    });
    return true;
  }, false);
  pSet_('sessions_cleaned', String(Date.now()));
}
function cacheVersions_() {
  if (CACHE_VERS) return CACHE_VERS;
  const c = sc_(); CACHE_VERS = {};
  if (!c) return CACHE_VERS;
  try { const all = c.getAll(Object.keys(SHEET).map(k => 'ver|' + SHEET[k])); Object.keys(all).forEach(k => { CACHE_VERS[k.slice(4)] = all[k]; }); } catch (e) { /* ignore */ }
  return CACHE_VERS;
}
function cacheRows_(name) {
  const c = sc_(), v = cacheVersions_()[name];
  if (!c || !v) return null;
  try {
    const keys = []; for (let i = 0; i <= CACHE_MAX_CHUNKS; i++) keys.push('d|' + name + '|' + v + '|' + i);
    const got = c.getAll(keys), parts = [];
    for (let i = 0; i <= CACHE_MAX_CHUNKS; i++) {
      const x = got[keys[i]];
      if (x === undefined || x === null) return null;
      if (x === '\u0000end') break;
      parts.push(x);
    }
    const json = parts.join(''), rows = JSON.parse(json);
    return json.indexOf('"$d"') < 0 ? rows : rows.map(r => r.map(x => (x && typeof x === 'object' && '$d' in x ? new Date(x.$d) : x)));
  } catch (e) { return null; }
}
function cacheStore_(name, rows) {
  const c = sc_(); if (!c) return;
  try {
    let v = cacheVersions_()[name];
    if (!v) { v = Utilities.getUuid().slice(0, 8); c.put('ver|' + name, v, 21600); CACHE_VERS[name] = v; }
    const json = JSON.stringify(rows.map(r => r.map(x => (x instanceof Date ? { $d: x.getTime() } : x))));
    if (json.length > CACHE_CHUNK * CACHE_MAX_CHUNKS) return; // too big to keep: read from the sheet
    const put = {};
    let i = 0;
    for (; i * CACHE_CHUNK < json.length; i++) put['d|' + name + '|' + v + '|' + i] = json.slice(i * CACHE_CHUNK, (i + 1) * CACHE_CHUNK);
    put['d|' + name + '|' + v + '|' + i] = '\u0000end';
    c.putAll(put, CACHE_TTL);
  } catch (e) { /* the cache is only for speed */ }
}
/** A tab is being written: its copy is not used any more (new version), and not again in this request. */
function touch_(name) {
  TOUCHED[name] = true;
  const c = sc_(); if (!c) return;
  try { const v = Utilities.getUuid().slice(0, 8); c.put('ver|' + name, v, 21600); if (CACHE_VERS) CACHE_VERS[name] = v; } catch (e) { /* ignore */ }
}
/** End of a request that wrote: renew the versions once more (a reader that slipped in mid-write is never used). */
function touchedDone_() { Object.keys(TOUCHED).forEach(n => { const c = sc_(); try { if (c) c.put('ver|' + n, Utilities.getUuid().slice(0, 8), 21600); } catch (e) { /* ignore */ } }); }
/** Everything is read fresh from the sheet next time (setup, or the menu item after big hand edits). */
function clearCache() { Object.keys(SHEET).forEach(k => touch_(SHEET[k])); }
/** Simple trigger: a cell edited by hand in the Google Sheet renews that tab's copy at once. */
function onEdit(e) { try { if (e && e.range) touch_(e.range.getSheet().getName()); } catch (err) { /* ignore */ } }

function bool_(v) { return !(v === false || /^(false|no|0)$/i.test(String(v).trim())); }

function readKarigars_() {
  return memo_('karigars', () => rows_(SHEET.KARIGARS).map((r, i) => ({ row: i + 2, kind: 'K', id: String(r[0]).trim().toUpperCase(),
    name: String(r[1]).trim(), phone: String(r[2]), pin: String(r[3]), active: bool_(r[4]), joined: toDateStr_(r[5]), note: String(r[6] || ''), away: toDateStr_(r[7]),
    team: (t => ({ main: t && Number(t.main) >= 0 ? Number(t.main) : 1, helpers: (t && Array.isArray(t.helpers) ? t.helpers : []).map(Number).filter(x => x > 0) }))(parseJson_(r[8], null)),
    label: String(r[9] === undefined || r[9] === null ? '' : r[9]).trim(), machines: Number(r[10]) > 0 ? Number(r[10]) : null }))
    .filter(k => k.id));
}

function readStaff_() {
  return memo_('staff', () => rows_(SHEET.STAFF).map((r, i) => ({ row: i + 2, kind: 'S', id: String(r[0]).trim().toUpperCase(),
    name: String(r[1]).trim(), phone: String(r[2]), pin: String(r[3]), role: String(r[4]).trim().toUpperCase() === 'SUPER' ? 'SUPER' : 'ADMIN',
    permissions: String(r[5] || ''), active: bool_(r[6]) })).filter(s => s.id));
}

function readItems_() {
  return memo_('items', () => rows_(SHEET.ITEMS).map((r, i) => ({ row: i + 2, code: String(r[0]).trim(), name: String(r[1] || ''),
    type: String(r[2]).trim().toUpperCase() === 'PART' ? 'PART' : 'SKU', active: bool_(r[3]),
    selling: r[4] === '' || !isFinite(Number(r[4])) ? null : Number(r[4]) })).filter(x => x.code));
}

function itemMap_() {
  return memo_('itemmap', () => { const m = {}; readItems_().forEach(i => { m[i.code] = i; }); return m; });
}

function activeItems_() {
  return readItems_().filter(i => i.active).map(i => ({ code: i.code, name: i.name, type: i.type }));
}

function readMaterials_() {
  return memo_('materials', () => rows_(SHEET.MATERIALS).map((r, i) => {
    const price = r[6] === '' || !isFinite(Number(r[6])) ? null : Number(r[6]);
    const per = Number(r[7]) > 0 ? Number(r[7]) : null;
    const base = String(r[1] || '').trim(), color = String(r[10] || '').trim();
    return { row: i + 2, code: String(r[0]).trim().toUpperCase(), name: withColor_(base, color), baseName: base, color: color,
      reorder: Number(r[11]) > 0 ? Number(r[11]) : 0, unit: String(r[2] || ''), active: bool_(r[3]),
      purchaseType: String(r[4] || ''), purchaseUnit: String(r[5] || ''), price: price, perPurchase: per, conversion: parseJson_(r[8], {}),
      priceDate: toDateStr_(r[9]), unitCost: price !== null && per ? round4_(price / per) : null,
      check: /^[GY]$/.test(String(r[12] || '').trim().toUpperCase()) ? String(r[12]).trim().toUpperCase() : '',
      tags: String(r[13] || '').split(',').map(x => x.trim().toUpperCase()).filter(String), group: String(r[14] || '').trim() };
  }).filter(x => x.code));
}

/** "Niwar (1.00")" + "Black" → "Niwar (1.00") (Black)"; a name that already ends with (Black) is left as it is. */
function withColor_(base, color) {
  if (!color) return base;
  return base.toLowerCase().replace(/\s+$/, '').endsWith('(' + color.toLowerCase() + ')') ? base : base + ' (' + color + ')';
}

function priceHistory_(code) {
  const all = memo_('pricehist', () => {
    const m = {};
    rows_(SHEET.PRICES).forEach(r => {
      const c = String(r[0]).trim().toUpperCase();
      if (!(Number(r[4]) > 0)) return; // a line without a price (e.g. 'Change to meters' of a material with no price yet)
      (m[c] = m[c] || []).push({ date: toDateStr_(r[1]), price: Number(r[4]), purchaseUnit: String(r[3]), text: String(r[6]),
        unitCost: Number(r[7]), by: String(r[8]).replace(/^\S+ /, ''), note: String(r[10] || '') });
    });
    return m;
  });
  return (all[code] || []).slice().reverse().slice(0, 12);
}

/** The Materials screen: every material with its price, cost per unit, price history and the items using it. */
/** A check mark on a material while going through prices: '' (white) → G (green) → Y (yellow). Shared by all staff. */
function setMaterialCheck(token, code, mark) {
  const u = authStaff_(token, 'masters');
  const m = readMaterials_().filter(x => x.code === String(code || '').toUpperCase())[0];
  if (!m) throw new Error('Material not found.');
  mark = /^[GY]$/.test(String(mark || '').toUpperCase()) ? String(mark).toUpperCase() : '';
  const sh = sheet_(SHEET.MATERIALS);
  if (String(sh.getRange(1, 13).getValues()[0][0] || '') === '') sh.getRange(1, 13).setValue('Check').setFontWeight('bold').setBackground('#e8eefc');
  sh.getRange(m.row, 13).setValue(mark);
  forget_('materials');
  return { code: m.code, check: mark };
}

function materialList(token) {
  const u = authStaff_(token, 'masters|reports|issue|confirm');
  const used = {};
  const bom = bomMap_();
  Object.keys(bom).forEach(item => bom[item].forEach(x => { (used[x.material] = used[x.material] || []).push(item); }));
  return { materials: readMaterials_().map(m => Object.assign({}, m, { history: priceHistory_(m.code), usedIn: used[m.code] || [] })),
    canEdit: can_(u, 'masters'), units: unitList_(), canAddUnit: u.role === 'SUPER' };
}

const BASE_UNITS = ['sq m', 'm', 'inch', 'cm', 'pcs', 'g', 'kg'];
function unitList_() {
  const out = BASE_UNITS.slice();
  getSettings_().extraUnits.forEach(x => { if (!out.some(y => y.toLowerCase() === x.toLowerCase())) out.push(x); });
  return out;
}

/** Super admin only: a new unit for materials (e.g. "set"), available to everyone from then on. */
function addUnit(token, unit) {
  const u = authStaff_(token, 'super');
  if (u.role !== 'SUPER') throw new Error('Only a super admin can add units.');
  unit = String(unit || '').trim().replace(/\s+/g, ' ');
  if (!/^[A-Za-z0-9 .\/"'-]{1,15}$/.test(unit)) throw new Error('A unit is 1 to 15 letters or digits (e.g. set, pair, roll).');
  if (unitList_().some(x => x.toLowerCase() === unit.toLowerCase())) throw new Error('"' + unit + '" is already a unit.');
  setSetting_('Units', getSettings_().extraUnits.concat([unit]).join(', '));
  log_(u, 'ADD_UNIT', unit, 'New material unit');
  return materialList(token);
}

/** Material code → material; made once per reading of the Materials tab. */
function materialMap_() {
  const list = readMaterials_();
  if (!list.byCode) { list.byCode = {}; list.forEach(x => { list.byCode[x.code] = x; }); }
  return list.byCode;
}

function bomMap_() {
  return memo_('bom', () => {
    const m = {};
    rows_(SHEET.BOM).forEach(r => {
      const item = String(r[0]).trim(), mat = String(r[1]).trim().toUpperCase(), q = Number(r[2]) || 0;
      if (item && mat && q > 0) (m[item] = m[item] || []).push({ material: mat, qty: q });
    });
    return m;
  });
}

function readRates_() {
  return memo_('rates', () => rows_(SHEET.RATES).map((r, i) => ({ row: i + 2, karigarId: String(r[0]).trim().toUpperCase(),
    item: String(r[1]).trim(), rate: String(r[2]).trim().toUpperCase() === 'STD' ? null : Number(r[2]), from: toDateStr_(r[3]),
    setBy: String(r[4] || ''), setAt: String(r[5] || ''), note: String(r[6] || '') }))
    .filter(x => x.karigarId && x.item && x.from && String(x.rate) !== '' && (x.rate === null || isFinite(x.rate))));
}

/** Latest rate row for (who, item) starting on or before the date ('*' = standard). Later rows win on the same date. */
function latestRate_(who, item, date) {
  let best = null;
  readRates_().forEach(r => {
    if (r.karigarId === who && r.item === item && r.from <= date && (!best || r.from >= best.from)) best = r;
  });
  return best;
}
/**
 * The standard rate on a date. Goods counted before an item's first rate was set (e.g. counted on 16 Dec, the item and
 * its rate made on 17 Dec) take that first rate, instead of no rate.
 */
function standardRateOn_(item, date) {
  const r = latestRate_('*', item, date) || firstRate_('*', item);
  return r ? r.rate : null;
}
function firstRate_(who, item) {
  let best = null;
  readRates_().forEach(r => { if (r.karigarId === who && r.item === item && (!best || r.from < best.from)) best = r; });
  return best;
}
/** The karigar's own rate for future lots (null = none, or set back to the standard rate). */
function karigarRateOn_(karigarId, item, date) { const r = latestRate_(karigarId, item, date); return r ? r.rate : null; }
/** Rate for goods without a lot: the karigar's own rate, else the standard rate (null = no rate). */
function rateOn_(karigarId, item, date) {
  const k = karigarRateOn_(karigarId, item, date);
  return k !== null ? k : standardRateOn_(item, date);
}

/** Rate of a counted line: its lot's rate, else (no lot, or a lot without a rate) the karigar / standard rate. */
function lineRate_(l) {
  const o = l.workOrder ? orderMap_()[l.workOrder] : null;
  if (o && o.rate !== null) return o.rate;
  return rateOn_(l.karigarId, l.item, l.finalDate);
}

/**
 * Batch lines grouped per item and rate: [{ item, type, good, rejected, rate, amount, lots }]. byDate (payslips): also
 * per completion date (the batch's final count date), with date, sorted by date then item.
 */
function groupByRate_(lines, byDate) {
  const group = {};
  lines.forEach(l => {
    const rate = lineRate_(l);
    const key = (byDate ? l.finalDate + '|' : '') + l.item + '|' + rate;
    const g = group[key] = group[key] || { date: byDate ? l.finalDate : '', item: l.item, type: l.type, good: 0, rejected: 0, half: 0, rate: rate, amount: 0, lots: [] };
    g.good += l.good;
    g.rejected += l.rejected;
    g.half += l.half || 0; // not paid
    g.amount = rate === null ? null : round2_(g.good * rate);
    if (l.workOrder && g.lots.indexOf(l.workOrder) < 0) g.lots.push(l.workOrder);
  });
  return Object.keys(group).sort().map(x => group[x]);
}

function orderMap_() {
  return memo_('ordermap', () => { const m = {}; readOrders_().forEach(o => { m[o.id] = o; }); return m; });
}

function readOrders_() {
  return memo_('orders', () => rows_(SHEET.ORDERS).map((r, i) => ({ row: i + 2, id: String(r[0]), date: toDateStr_(r[1]),
    karigarId: String(r[2]).trim().toUpperCase(), item: String(r[3]).trim(), qty: Number(r[4]) || 0,
    status: (x => (['CLOSED', 'DONE', 'NEXT', 'CANCELLED', 'HOLD'].indexOf(x) >= 0 ? x : 'OPEN'))(String(r[5]).trim().toUpperCase()), note: String(r[6] || ''), by: String(r[7] || ''),
    rate: r[9] === '' || r[9] === null || !isFinite(Number(r[9])) ? null : Number(r[9]), rateSource: String(r[10] || '').trim().toUpperCase(), closedOn: toDateStr_(r[11]),
    machine: String(r[12] || '').trim().toUpperCase(), target: toDateStr_(r[13]), offMachine: String(r[14] || '').trim(),
    cutUsed: Number(r[15]) || 0, cutLate: Math.min(Number(r[16]) || 0, Number(r[15]) || 0), at: String(r[8] || '') })).filter(o => o.id));
}

function readMoves_() {
  return memo_('moves', () => rows_(SHEET.MOVES).map((r, i) => ({ row: i + 2, id: String(r[0]), date: toDateStr_(r[1]),
    type: String(r[2]).trim().toUpperCase() === 'RETURN' ? 'RETURN' : 'ISSUE', karigarId: String(r[3]).trim().toUpperCase(),
    materialCode: String(r[4]).trim().toUpperCase(), qty: Number(r[5]) || 0, note: String(r[6] || ''), enteredBy: String(r[7] || ''),
    enteredAt: String(r[8] || ''),
    // Material of a work order is given with it (no confirmation): older lot lines still marked PENDING count as given.
    status: (s => (s === 'PENDING' && String(r[12] || '') ? 'CONFIRMED' : s))(String(r[9] || 'PENDING').trim().toUpperCase()),
    confirmedBy: String(r[10] || '') || (String(r[12] || '') && String(r[9] || 'PENDING').trim().toUpperCase() === 'PENDING' ? 'with the work order' : ''),
    confirmedAt: String(r[11] || ''), workOrder: String(r[12] || ''),
    unitCost: r[13] === '' || r[13] === null || !isFinite(Number(r[13])) ? null : Number(r[13]) })).filter(m => m.id));
}

function parseJson_(v, dflt) {
  if (!v) return dflt; // an empty cell (most of them): no need to try
  try { const x = JSON.parse(String(v || '')); return x === null || x === undefined ? dflt : x; } catch (e) { return dflt; }
}

function readBatches_() {
  return memo_('batches', () => {
    const lines = {};
    readLines_().forEach(l => { (lines[l.batchId] = lines[l.batchId] || []).push(l); });
    return rows_(SHEET.BATCHES).map((r, i) => {
      const id = String(r[0]);
      // Batch lines split across work orders are joined again per item for display.
      const per = {};
      (lines[id] || []).forEach(l => {
        const x = per[l.item] = per[l.item] || { item: l.item, type: l.type, good: 0, rejected: 0, half: 0 };
        x.good += l.good; x.rejected += l.rejected; x.half += l.half || 0;
      });
      return { row: i + 2, id: id, karigarId: String(r[1]).trim().toUpperCase(), status: String(r[2]).trim().toUpperCase(),
        createdAt: String(r[3] || ''), claim: parseJson_(r[4], []), count1By: String(r[5] || ''), count1At: String(r[6] || ''),
        count1: parseJson_(r[7], []), photo: String(r[8] || ''), count2By: String(r[9] || ''), count2At: String(r[10] || ''),
        count2: parseJson_(r[11], []), finalDate: toDateStr_(r[12]), inventory: String(r[13] || ''), inventoryNote: String(r[14] || ''),
        earlier: parseJson_(r[15], []), note: String(r[16] || ''), lines: Object.keys(per).sort().map(k => per[k]), rawLines: lines[id] || [] };
    }).filter(b => b.id && b.status !== 'CANCELLED'); // removed before count 1
  });
}

function readLines_() {
  return memo_('lines', () => rows_(SHEET.LINES).map(r => ({ batchId: String(r[0]), karigarId: String(r[1]).trim().toUpperCase(),
    finalDate: toDateStr_(r[3]), item: String(r[4]).trim(), type: String(r[5] || ''), good: Number(r[6]) || 0, rejected: Number(r[7]) || 0,
    workOrder: String(r[8] || ''), half: Number(r[9]) || 0 })).filter(l => l.batchId && l.finalDate));
}

function readAdvances_() {
  return memo_('advances', () => rows_(SHEET.ADVANCES).map((r, i) => ({ row: i + 2, id: String(r[0]), karigarId: String(r[1]).trim().toUpperCase(),
    name: String(r[2]), dateGiven: toDateStr_(r[3]), amount: Number(r[4]) || 0, perPeriod: Number(r[5]) || 0, startPeriod: toYm_(r[6]),
    status: String(r[7] || 'ACTIVE').trim().toUpperCase(), note: String(r[8] || ''), by: String(r[9] || ''),
    topUps: String(r[11] || '').split('\n').map(x => x.trim()).filter(String) })).filter(a => a.id && a.karigarId && a.startPeriod));
}

function readAdvPeriods_() {
  return memo_('advperiods', () => {
    const m = {};
    rows_(SHEET.ADV_PERIODS).forEach((r, i) => {
      const p = toYm_(r[2]);
      if (String(r[0]) && p && r[3] !== '') m[String(r[0]) + '|' + p] = { amount: Math.max(0, Number(r[3]) || 0), note: String(r[4] || ''), row: i + 2 };
    });
    return m;
  });
}

function readPay_() {
  return memo_('pay', () => rows_(SHEET.PAY).map((r, i) => ({ row: i + 2, period: toYm_(r[0]), karigarId: String(r[1]).trim().toUpperCase(),
    name: String(r[2]), earned: Number(r[3]) || 0, advance: Number(r[4]) || 0, net: Number(r[5]) || 0, status: String(r[6]).trim().toUpperCase(),
    approvedBy: String(r[7] || ''), approvedAt: String(r[8] || ''), paidDate: toDateStr_(r[9]), paidBy: String(r[10] || ''),
    details: parseJson_(r[11], {}), paidAmount: r[12] === '' || r[12] === null || r[12] === undefined ? null : Number(r[12]) || 0,
    carried: String(r[13] || '') })).filter(p => p.period && p.karigarId));
}

function readLog_() {
  return rows_(SHEET.LOG).map(r => ({ at: String(r[0]), by: String(r[1]), action: String(r[2]), ref: String(r[3]), details: String(r[4]) }));
}

/** Karigar ID → name; made once per reading of the Karigars tab. */
function karigarNames_() {
  const list = readKarigars_();
  if (!list.names) { list.names = {}; list.forEach(k => { list.names[k.id] = k.name; }); }
  return list.names;
}

function staffName_(id) {
  const s = readStaff_().filter(x => x.id === id)[0];
  return s ? s.name : id;
}

/* ------------------------------------------------------------------ */
/* Control Room (Dec 2026): cloud/apps/control asks these two, only    */
/* from inside Cloudflare (PortalLink), never from the internet.       */
/* ------------------------------------------------------------------ */

const CONTROL_USER = { id: 'CONTROL', name: 'Control Room', kind: 'S', role: 'SUPER' };

/** Projections (what to make and order), with what a piece costs and sells for. */
function controlData_() {
  const v = projectionData_(CONTROL_USER), items = itemMap_(), rate = {};
  readProdOrders_().slice().sort((a, b) => (a.date < b.date ? -1 : 1)).forEach(o => { if (o.rate !== null) rate[o.sku] = o.rate; });
  return { at: Date.now(), today: v.today, stockError: v.stockError, planner: v.planner, unmapped: v.unmapped.length, list: v.list.map(r => {
    const i = items[r.sku], c = i ? pieceCost_(i.code) : null, own = c && !c.noBom && !c.missing.length && c.total !== null ? c.total : null;
    return { sku: r.sku, name: r.name, ship: r.sales, need: r.total, daily: r.daily, stock: r.stock, inProd: r.inProd, next: r.next, planLeft: r.plan.left, onOrder: r.onOrder,
      suggest: r.suggest, source: r.source, late: r.orders.filter(o => o.late > 0).map(o => ({ id: o.id, vendor: o.vendor, left: Math.max(0, o.qty - o.received), expected: o.expected, late: o.late })),
      cost: r.source === 'VENDOR' ? (rate[r.sku] || null) : own, selling: i && i.selling ? i.selling : null };
  }) };
}

/** Adds pieces to the Jaipur plan of a product, or takes them back (undo). ref: the same approval never counts twice. */
function controlPlan_(sku, qty, ref, undo) {
  sku = String(sku || '').trim(); qty = Number(qty); ref = 'ctl_' + (undo ? 'u' : 'p') + String(ref || '').slice(0, 60);
  if (!(qty >= 1) || qty % 1 || qty > 100000) throw new Error('Enter the total quantity.');
  if (!itemMap_()[sku]) throw new Error('Product not found in Production: ' + sku);
  const id = withLock_(() => {
    if (cGet_(ref)) return '';
    const have = (jaipurPlans_()[sku.toUpperCase()] || { left: 0 }).left, id = nextId_(SHEET.JP_PLANS, 'JP-');
    sheet_(SHEET.JP_PLANS).appendRow([id, sku, undo ? 'SET' : 'ADD', undo ? Math.max(0, have - qty) : qty, Number(nextId_(SHEET.ORDERS, 'W-').slice(2)) - 1, CONTROL_USER.id, nowStr_()]);
    forget_('jplans'); cPut_(ref, id, 21600);
    return id;
  });
  if (id) log_(CONTROL_USER, 'JAIPUR_PLAN', id, sku + (undo ? ': taken back ' : ' × ') + qty + ' from the Control Room');
  return { left: (jaipurPlans_()[sku.toUpperCase()] || { left: 0 }).left };
}

/* ------------------------------------------------------------------ */
/* Daily Task Sheet link (Dec 2026)                                    */
/* ------------------------------------------------------------------ */
/**
 * Called by the Daily Task Sheet's server (doPost with dt: 1), checked with Settings → Daily Task Secret.
 * action 'skus': the SKUs that can be cut. action 'addCuttings': lines [{ sku, qty }] typed with "/" on its
 * whiteboard become cuttings to do in the Cutting Room (TODO, last in the priority), like Cutting Room → New
 * cutting; by = the Daily Task user's name (shown as "Daily Task: <name>"). actions 'inventorySkus' and 'vendorOrders'
 * only read: for the PO tracker on its Whiteboard.
 */
function dailyTaskApi_(req) {
  const secret = getSettings_().dailyTaskSecret;
  if (!secret) {
    const set = sheet_(SHEET.SETTINGS), have = set.getLastRow() > 1 ? set.getRange(2, 1, set.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
    if (have.indexOf('Daily Task Secret') < 0) set.appendRow(DEFAULT_SETTINGS.filter(r => r[0] === 'Daily Task Secret')[0]);
    throw new Error('Not set up: enter the Daily Task Secret in the Production app\'s Settings tab.');
  }
  if (String(req.secret || '') !== secret) throw new Error('Wrong Daily Task Secret.');
  if (req.action === 'skus') return { skus: cutSkus_() };
  if (req.action === 'inventorySkus') return { skus: invSkuList_() };
  if (req.action === 'vendorOrders') { // the PO tracker: a SKU's orders with vendors (Projections → Order), newest first; no rates
    const k = String(req.sku || '').trim().toUpperCase();
    return { orders: fgState_().filter(o => k && o.sku.toUpperCase() === k).reverse()
      .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30).map(o => ({ id: o.id, sku: o.sku, qty: o.qty, date: o.date, poNo: o.poNo, status: o.done ? 'RECEIVED' : 'OPEN',
        vendor: o.vendor, due: o.expected, received: o.received, note: o.note })) };
  }
  if (req.action !== 'addCuttings') throw new Error('Unknown action.');
  const by = 'Daily Task: ' + String(req.by || '').trim().slice(0, 60);
  const note = String(req.note || '').trim().slice(0, 200);
  const lines = (Array.isArray(req.lines) ? req.lines : []).slice(0, 30).map(l => ({ item: cutSkuName_(l.sku), sku: String(l.sku || ''), qty: Number(l.qty) }));
  if (!lines.length) throw new Error('No SKUs.');
  lines.forEach(l => {
    if (!l.item) throw new Error('Unknown SKU: ' + l.sku);
    if (!(l.qty > 0) || l.qty % 1) throw new Error('Enter the pieces for ' + l.item + '.');
  });
  const stockBefore = storeStockMap_();
  const added = withLock_(() => {
    const sh = sheet_(SHEET.CUTTINGS);
    ensureHeaders_(sh, HEADERS[SHEET.CUTTINGS]);
    let last = readCuttings_().filter(c => CUT_OPEN.indexOf(c.status) >= 0).reduce((n, c) => Math.max(n, c.priority || 0), 0);
    return lines.map(l => {
      const mats = crMaterials_(l.item).map(x => ({ code: x.code, name: x.name, unit: x.unit, qty: round3_(x.perPiece * l.qty) }));
      const id = nextId_(SHEET.CUTTINGS, 'C-');
      sh.appendRow([id, "'" + todayStr_(), l.item, l.qty, JSON.stringify(mats), 'DRAFT', note, by, nowStr_(), '', '', '', ++last]);
      forget_('cuttings');
      return { id: id, item: l.item, qty: l.qty };
    });
  });
  lowStockAlerts_(stockBefore);
  log_({ id: 'DT', name: by }, 'CUTTING', added.map(a => a.id).join(', '), added.map(a => a.item + ' × ' + a.qty).join(', ') + (note ? ' | ' + note : ''));
  return { added: added };
}

/* ------------------------------------------------------------------ */
/* Change log, settings, helpers                                       */
/* ------------------------------------------------------------------ */

function log_(u, action, ref, details) {
  sheet_(SHEET.LOG).appendRow([nowStr_(), u ? (u.id + ' ' + u.name) : 'system', action, String(ref || ''), String(details || '')]);
}

function getSettings_() {
  return memo_('settings', () => {
    const m = {};
    rows_(SHEET.SETTINGS).forEach(r => { m[String(r[0]).trim()] = r[1]; });
    return {
      company: String(m['Company'] || 'Travalate'), currency: String(m['Currency'] || '₹'),
      payDay: Math.min(28, Math.max(1, Number(m['Pay Period Start Day']) || 5)),
      inventoryUrl: String(m['Inventory App URL'] || '').trim(), inventorySecret: String(m['Inventory Secret'] || '').trim(),
      sessionDays: Number(m['Stay Logged In (days)']) || 0, photoFolder: String(m['Photo Folder ID'] || '').trim(),
      inventoryLastSync: String(m['Inventory Last Sync'] || ''),
      extraUnits: String(m['Units'] || '').split(',').map(x => x.trim()).filter(String),
      largeAdvance: Number(m['Large Advance Alert']) > 0 ? Number(m['Large Advance Alert']) : 10000,
      lowMargin: m['Low Margin %'] === '' || m['Low Margin %'] === undefined ? 20 : Number(m['Low Margin %']) || 0,
      nextAt: /1/.test(String(m['Next Job Starts At'] || '')) ? 'COUNT1' : 'COUNT2', // default: after count 2
      // Count 2: On (every count), Random (one of every 5th to 7th count) or Paused (count 1 is final; the default).
      count2Mode: /^random/i.test(String(m['Count 2'] || '').trim()) ? 'RANDOM' : /^(on|yes|true|running|resumed)$/i.test(String(m['Count 2'] || '').trim()) ? 'ON' : 'PAUSED',
      count2: /^(on|yes|true|running|resumed|random)/i.test(String(m['Count 2'] || '').trim()),
      vendorRepairer: String(m['Vendor Repair Person'] || '').trim() || 'Mehrun Nisa',
      blinkitUrl: String(m['Blinkit Planner URL'] || '').trim(),
      poAppUrl: String(m['PO App URL'] || '').trim(), poAppSecret: String(m['PO App Secret'] || '').trim(),
      dailyTaskSecret: String(m['Daily Task Secret'] || '').trim(),
      projDays: Number(m['Projection Days']) > 0 ? Number(m['Projection Days']) : 30,
      shiftHours: Number(m['Shift Hours']) > 0 ? Number(m['Shift Hours']) : 13, workDays: Number(m['Working Days']) > 0 ? Number(m['Working Days']) : 26,
    };
  });
}

function setSetting_(name, value) {
  const sh = sheet_(SHEET.SETTINGS);
  const vals = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues() : [];
  for (let i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).trim() === name) { sh.getRange(i + 2, 2).setValue(value); forget_('settings'); return; }
  }
  sh.appendRow([name, value, '']);
  forget_('settings');
}

const MEMO = {};
function memo_(key, fn) {
  if (!Object.prototype.hasOwnProperty.call(MEMO, key)) MEMO[key] = fn();
  return MEMO[key];
}
/** Forgets cached tabs after a write (and everything worked out from them). */
function forget_() {
  for (let i = 0; i < arguments.length; i++) {
    delete MEMO[arguments[i]];
    if (arguments[i] === 'lines') delete MEMO.batches; // batches carry their lines
  }
  ['payadj', 'itemmap', 'orderprog', 'balances', 'ordermap', 'mstate', 'cuttings', 'givenbywo', 'jobgiven', 'postate', 'chsales', 'skumap', 'products', 'prodorders', 'jplans', 'qtyreqs', 'pledger', 'storemap', 'fixedmap', 'repairs', 'allbills', 'fgbills', 'fgstate', 'porderlist'].forEach(k => { delete MEMO[k]; });
  Object.keys(MEMO).forEach(k => { if (k.indexOf('rows|') === 0) delete MEMO[k]; });
}

function sheet_(name) {
  if (!TOUCHED[name]) touch_(name);
  return memo_('sh|' + name, () => sheetOrCreate_(name)); // the tab object once per request
}

function sheetOrCreate_(name) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEADERS[name].length).setValues([HEADERS[name]]).setFontWeight('bold').setBackground('#e8eefc');
    sh.setFrozenRows(1);
  }
  return sh;
}

function ensureHeaders_(sh, headers) {
  const have = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
  headers.forEach((h, i) => { if (have[i] !== h && have.indexOf(h) < 0) sh.getRange(1, i + 1).setValue(h).setFontWeight('bold').setBackground('#e8eefc'); });
}

function deleteRowsWhere_(name, fn) {
  touch_(name);
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return;
  const vals = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  for (let i = vals.length - 1; i >= 0; i--) if (fn(vals[i])) sh.deleteRow(i + 2);
}

/** Next ID like P-0012 (from the last row of the tab). */
function nextId_(name, prefix) {
  const sh = sheet_(name);
  let n = 0;
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(r => {
      const m = new RegExp('^' + prefix + '(\\d+)$').exec(String(r[0]));
      if (m) n = Math.max(n, Number(m[1]));
    });
  }
  return prefix + ('000' + (n + 1)).slice(-4);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('The app is busy. Try again in a moment.');
  try { return fn(); } finally { lock.releaseLock(); }
}

function tz_() {
  return memo_('tz', () => SpreadsheetApp.getActive().getSpreadsheetTimeZone() || Session.getScriptTimeZone());
}
function todayStr_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }
function nowStr_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm'); }

function toDateStr_(v) {
  if (typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v)) return v.slice(0, 10); // already yyyy-MM-dd (with or without a time)
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  const s = String(v || '').trim().replace(/^'/, '');
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return m[1] + '-' + pad2_(m[2]) + '-' + pad2_(m[3]);
  m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s);
  return m ? m[3] + '-' + pad2_(m[2]) + '-' + pad2_(m[1]) : '';
}

function toYm_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), 'yyyy-MM');
  const m = /^(\d{4})-(\d{1,2})/.exec(String(v || '').trim().replace(/^'/, ''));
  return m ? m[1] + '-' + pad2_(m[2]) : '';
}

function nextYm_(ym) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  return m === 12 ? (y + 1) + '-01' : y + '-' + pad2_(m + 1);
}

function prevYm_(ym) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  return m === 1 ? (y - 1) + '-12' : y + '-' + pad2_(m - 1);
}
function prevPeriod_(p) { return prevYm_(p); }

/*
 * Pay periods are named by the month they start in: '2026-11' = 5 Nov 2026 to 4 Dec 2026 (with the start day 5).
 */
function periodOf_(dateStr) {
  const day = Number(dateStr.slice(8, 10));
  const ym = dateStr.slice(0, 7);
  return day >= getSettings_().payDay ? ym : prevYm_(ym);
}

function periodRange_(p) {
  const d = getSettings_().payDay;
  const from = p + '-' + pad2_(d);
  const n = nextYm_(p);
  const to = d === 1 ? lastDay_(p) : n + '-' + pad2_(d - 1);
  return { from: from, to: to };
}

function lastDay_(ym) {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  return ym + '-' + pad2_(new Date(y, m, 0).getDate());
}

const MON_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function dayLabel_(ds) { return Number(ds.slice(8, 10)) + ' ' + MON_[Number(ds.slice(5, 7)) - 1]; }

function periodInfo_(p) {
  const r = periodRange_(p);
  return { key: p, from: r.from, to: r.to, label: dayLabel_(r.from) + ' – ' + dayLabel_(r.to) + ' ' + r.to.slice(0, 4),
    ended: todayStr_() > r.to, current: periodOf_(todayStr_()) === p };
}

function validPeriod_(p) {
  return /^\d{4}-\d{2}$/.test(String(p || '')) ? String(p) : periodOf_(todayStr_());
}

function recentPeriods_() {
  const out = [];
  let p = periodOf_(todayStr_());
  for (let i = 0; i < 13; i++) { out.push(periodInfo_(p)); p = prevYm_(p); }
  return out;
}

function nextPeriods_(p, n) {
  const out = [];
  for (let i = 0; i < n; i++) { out.push(periodInfo_(p)); p = nextYm_(p); }
  return out;
}

function pad2_(n) { return ('0' + n).slice(-2); }
function round2_(n) { return Math.round(n * 100) / 100; }
function round3_(n) { return Math.round(n * 1000) / 1000; }
function round4_(n) { return Math.round(n * 10000) / 10000; }

/* ------------------------------------------------------------------ */
/* Repairs, rejections and the half made ledger (whiteboard, 14 Dec)  */
/* ------------------------------------------------------------------ */

const REPAIR_TYPES = { KARIGAR: 'Karigar repair', VENDOR: 'Vendor repair', PRINTING: 'Printing repair', REJECTED: 'Rejected', HALF: 'Half made' };

function readRepairs_() {
  return memo_('repairs', () => rows_(SHEET.REPAIRS).map((r, i) => ({ row: i + 2, id: String(r[0]), date: toDateStr_(r[1]),
    type: String(r[2]).trim().toUpperCase(), item: String(r[3]).trim(), qty: Number(r[4]) || 0, karigarId: String(r[5] || '').trim().toUpperCase(),
    from: String(r[6] || ''), due: toDateStr_(r[7]), status: String(r[8] || 'OPEN').trim().toUpperCase(), by: String(r[9] || ''), at: String(r[10] || ''),
    doneAt: String(r[11] || ''), doneBy: String(r[12] || ''), good: Number(r[13]) || 0, bad: Number(r[14]) || 0, ref: String(r[15] || ''),
    stockOut: String(r[16] || ''), stockIn: String(r[17] || ''), note: String(r[18] || '') })).filter(x => x.id && REPAIR_TYPES[x.type]));
}

function plusDaysStr_(ds, n) {
  const d = new Date(ds + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd');
}

/** Who has the pieces, by name only (the Inventory App shows names, never machine, repair or job numbers). */
function repairWho_(x, names) {
  if (x.type === 'KARIGAR') return names[x.karigarId] || x.karigarId;
  if (x.type === 'VENDOR') return getSettings_().vendorRepairer;
  if (x.type === 'PRINTING') return 'Printing';
  return '';
}

/** The Inventory App note for a repair's stock move ({n} = pieces). */
function repairNote_(x, dir, names) {
  const who = repairWho_(x, names);
  if (dir === 'In') return x.type === 'HALF' ? '{n} half made pieces finished (' + (names[x.karigarId] || x.karigarId) + ')' : '{n} pieces repaired' + (who && x.type !== 'PRINTING' ? ' (' + who + ')' : x.type === 'PRINTING' ? ' (printing)' : '');
  if (x.type === 'KARIGAR') return '{n} pieces to karigar repair (' + who + ')';
  if (x.type === 'VENDOR') return '{n} pieces to vendor repair (' + who + ')';
  if (x.type === 'PRINTING') return '{n} pieces to printing repair';
  return '{n} pieces rejected' + (x.from ? ' (' + x.from + ')' : '');
}

/** Sends one stock move of a repair to the Inventory App and notes the result on the repair (DONE / PENDING). */
function repairStock_(x, dir, employee) {
  const col = dir === 'Out' ? 17 : 18, qty = dir === 'Out' ? x.qty : x.good;
  const it = itemMap_()[x.item], sku = it ? it.type === 'SKU' : !!invSkuName_(x.item);
  if (!sku || !(qty > 0)) { sheet_(SHEET.REPAIRS).getRange(x.row, col).setValue('NONE'); forget_('repairs'); return 'NONE'; }
  let st = 'DONE';
  try {
    const items = {}; items[x.item] = qty;
    const out = inventoryCall_({ action: 'productionMove', v: 2, ref: x.id + '/' + dir.toUpperCase(), dir: dir, date: todayStr_(),
      employee: employee || 'Production', note: repairNote_(x, dir, karigarNames_()), items: items });
    if ((out.skipped || []).length) st = 'SKIPPED'; // not an Inventory App SKU: nothing to retry
  } catch (e) { st = 'PENDING'; }
  sheet_(SHEET.REPAIRS).getRange(x.row, col).setValue(st);
  forget_('repairs');
  return st;
}

/** From the 5-minute job: stock moves of repairs the Inventory App did not take yet. */
function retryRepairStock_() {
  readRepairs_().forEach(x => {
    if (x.stockOut === 'PENDING') repairStock_(x, 'Out', 'Production (retry)');
    const y = readRepairs_().filter(z => z.id === x.id)[0];
    if (y && y.stockIn === 'PENDING') repairStock_(y, 'In', 'Production (retry)');
  });
}

/** Open repairs per inventory SKU for the Inventory App's green number: { SKU: { qty, parts: [{ who, qty, due, late }] } }. */
function openRepairsForInventory_() {
  const names = karigarNames_(), today = todayStr_(), out = {};
  readRepairs_().filter(x => x.status === 'OPEN' && ['KARIGAR', 'VENDOR', 'PRINTING'].indexOf(x.type) >= 0).forEach(x => {
    const r = out[x.item] = out[x.item] || { qty: 0, parts: [] };
    r.qty += x.qty;
    const who = repairWho_(x, names), same = r.parts.filter(p => p.who === who && p.due === (x.due || ''))[0];
    if (same) same.qty += x.qty; else r.parts.push({ who: who, qty: x.qty, due: x.due || '', late: !!(x.due && x.due < today) });
  });
  return out;
}

/** Half made pieces from the counts (taken back by the factory) and whether they are finished yet. */
function halfMadeLedger_() {
  const names = karigarNames_(), orders = orderMap_(), done = {};
  readRepairs_().filter(x => x.type === 'HALF').forEach(x => { done[x.ref] = x; });
  const by = {};
  readLines_().filter(l => l.half > 0).forEach(l => {
    const key = l.batchId + '|' + (l.workOrder || '') + '|' + l.item;
    const e = by[key] = by[key] || { key: key, batch: l.batchId, date: l.finalDate, karigarId: l.karigarId, karigar: names[l.karigarId] || l.karigarId,
      wo: l.workOrder, item: l.item, given: l.workOrder && orders[l.workOrder] ? orders[l.workOrder].qty : 0, half: 0 };
    e.half += l.half;
  });
  return Object.keys(by).map(k => {
    const e = by[k], d = done[k];
    return Object.assign(e, d ? { status: 'DONE', doneAt: d.doneAt, good: d.good, bad: d.bad } : { status: 'HELD' });
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.karigar.localeCompare(b.karigar));
}

function repairView(token) {
  const u = authStaff_(token, 'count|count2|reports');
  const names = karigarNames_(), today = todayStr_();
  const list = readRepairs_().filter(x => x.type !== 'HALF').slice().reverse().map(x => ({ id: x.id, date: x.date, type: x.type, item: x.item, qty: x.qty,
    karigarId: x.karigarId, karigar: x.karigarId ? names[x.karigarId] || x.karigarId : '', from: x.from, who: repairWho_(x, names), due: x.due,
    late: !!(x.status === 'OPEN' && x.due && x.due < today), status: x.status, doneAt: x.doneAt, good: x.good, bad: x.bad, note: x.note,
    stock: x.stockOut === 'PENDING' || x.stockIn === 'PENDING' ? 'PENDING' : '', byName: staffName_(String(x.by).split(' ')[0]) }));
  return { list: list.slice(0, 400), half: halfMadeLedger_().slice(0, 300), vendorRepairer: getSettings_().vendorRepairer,
    karigars: readKarigars_().filter(k => k.active).map(k => ({ id: k.id, name: k.name })),
    skus: activeItems_().filter(i => i.type === 'SKU').map(i => i.code), canEdit: can_(u, 'count') || can_(u, 'count2') };
}

/**
 * Logs a repair or rejection found after the count. data = { type: KARIGAR | VENDOR | PRINTING | REJECTED, item, qty,
 * karigarId (karigar repair: required; printing / rejected: optional), from (printing / rejected: 'VENDOR' or a karigar, optional), note }.
 * The pieces leave the Inventory App's main number (an Out entry); open repairs show as its small green number.
 */
function saveRepair(token, data) {
  const u = authStaff_(token, 'count|count2');
  data = data || {};
  const type = String(data.type || '').toUpperCase();
  if (['KARIGAR', 'VENDOR', 'PRINTING', 'REJECTED'].indexOf(type) < 0) throw new Error('Choose the kind of repair.');
  // A Production item, or any SKU in the Inventory App (bought-in stock need not be made here), spelt as it is there.
  let item = String(data.item || '').trim();
  if (!itemMap_()[item]) item = invSkuName_(item);
  if (!item) throw new Error('Choose the SKU from the list.');
  const qty = Number(data.qty);
  if (!(qty > 0) || qty % 1) throw new Error('Enter the pieces (a whole number).');
  let kid = String(data.karigarId || '').trim().toUpperCase(), from = '';
  const names = karigarNames_();
  if (type === 'KARIGAR' && !names[kid]) throw new Error('Choose the karigar.');
  if (type === 'VENDOR') kid = '';
  if (type === 'PRINTING' || type === 'REJECTED') {
    const f = String(data.from || '').trim().toUpperCase();
    if (f === 'VENDOR') { from = 'Vendor or bought-in'; kid = ''; }
    else if (names[f]) { from = names[f]; kid = f; }
    else kid = '';
  }
  const today = todayStr_();
  const id = withLock_(() => {
    const id = nextId_(SHEET.REPAIRS, 'R-');
    sheet_(SHEET.REPAIRS).appendRow([id, "'" + today, type, item, qty, kid, from, type === 'KARIGAR' ? "'" + plusDaysStr_(today, 5) : '',
      type === 'REJECTED' ? 'REJECTED' : 'OPEN', u.id + ' ' + u.name, nowStr_(), '', '', '', type === 'REJECTED' ? qty : '', '', '', '', String(data.note || '').slice(0, 200)]);
    forget_('repairs');
    return id;
  });
  const x = readRepairs_().filter(z => z.id === id)[0];
  const st = repairStock_(x, 'Out', u.name);
  log_(u, 'REPAIR', id, REPAIR_TYPES[type] + ': ' + qty + ' ' + item + (repairWho_(x, names) ? ' · with ' + repairWho_(x, names) : '') + (from ? ' · from ' + from : '') + ' · inventory ' + st);
  pushInProduction_(); // the green number
  return Object.assign(repairView(token), { saved: id, stock: st });
}

/** A repair is done: good pieces go back into the Inventory App (In), still-bad ones become rejected (stay out). No pay. */
function repairDone(token, id, good, bad) {
  const u = authStaff_(token, 'count|count2');
  good = Number(good) || 0; bad = Number(bad) || 0;
  const x = readRepairs_().filter(z => z.id === id)[0];
  if (!x || x.type === 'HALF') throw new Error('Repair not found.');
  if (x.status !== 'OPEN') throw new Error(id + ' is already closed.');
  if (good < 0 || bad < 0 || good % 1 || bad % 1 || good + bad !== x.qty) throw new Error('Good now + still bad must be ' + x.qty + ' pieces.');
  withLock_(() => {
    sheet_(SHEET.REPAIRS).getRange(x.row, 9).setValue('DONE');
    sheet_(SHEET.REPAIRS).getRange(x.row, 12, 1, 4).setValues([[nowStr_(), u.id + ' ' + u.name, good, bad]]);
    forget_('repairs');
  });
  const y = readRepairs_().filter(z => z.id === id)[0];
  const st = repairStock_(y, 'In', u.name);
  log_(u, 'REPAIR_DONE', id, x.item + ': ' + good + ' good back in stock' + (bad ? ', ' + bad + ' still bad (rejected)' : '') + ' · inventory ' + st);
  pushInProduction_();
  return Object.assign(repairView(token), { stock: st });
}

/** Half made pieces of a count are finished: the good ones go into the Inventory App (In), bad ones are rejected. No pay. */
function halfMadeDone(token, key, good, bad) {
  const u = authStaff_(token, 'count|count2');
  good = Number(good) || 0; bad = Number(bad) || 0;
  const e = halfMadeLedger_().filter(h => h.key === key)[0];
  if (!e) throw new Error('Half made entry not found.');
  if (e.status !== 'HELD') throw new Error('Already finished.');
  if (good < 0 || bad < 0 || good % 1 || bad % 1 || good + bad !== e.half) throw new Error('Finished good + bad must be ' + e.half + ' pieces.');
  const id = withLock_(() => {
    if (readRepairs_().some(x => x.type === 'HALF' && x.ref === key)) throw new Error('Already finished.');
    const id = nextId_(SHEET.REPAIRS, 'R-');
    sheet_(SHEET.REPAIRS).appendRow([id, "'" + todayStr_(), 'HALF', e.item, e.half, e.karigarId, '', '', 'DONE', u.id + ' ' + u.name, nowStr_(),
      nowStr_(), u.id + ' ' + u.name, good, bad, key, 'NONE', '', 'Half made from ' + e.batch + (e.wo ? ' / ' + e.wo : '')]);
    forget_('repairs');
    return id;
  });
  const y = readRepairs_().filter(z => z.id === id)[0];
  const st = repairStock_(y, 'In', u.name);
  log_(u, 'HALF_MADE_DONE', e.batch, e.item + ' (' + e.karigar + (e.wo ? ', ' + e.wo : '') + '): ' + good + ' finished into stock' + (bad ? ', ' + bad + ' rejected' : '') + ' · inventory ' + st);
  return Object.assign(repairView(token), { stock: st });
}

/** Jobs counted on a day (final counts), for the WhatsApp share: one entry per job (work order) or item. */
function countedJobs(token, day) {
  authStaff_(token, 'count|count2|reports');
  day = /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? String(day) : todayStr_();
  const names = karigarNames_(), orders = orderMap_(), by = {};
  const prog = {}; ordersWithProgress_().forEach(o => { prog[o.id] = o; });
  readLines_().filter(l => l.finalDate === day).forEach(l => {
    // One entry per work order for the day, even when it was counted in more than one batch (part counts).
    const key = l.workOrder ? 'W|' + l.workOrder : l.batchId + '|' + l.item;
    const o = l.workOrder ? orders[l.workOrder] : null;
    const e = by[key] = by[key] || { key: key, batch: l.batchId, karigar: names[l.karigarId] || l.karigarId, item: l.item, wo: l.workOrder,
      given: o ? o.qty : 0, good: 0, half: 0, rejected: 0, repair: 0, done: !!(o && prog[o.id] && prog[o.id].done) };
    e.good += l.good; e.half += l.half || 0; e.rejected += l.rejected;
  });
  // karigar repairs logged the same day for the same karigar and SKU
  readRepairs_().filter(x => x.type === 'KARIGAR' && x.date === day).forEach(x => {
    const e = Object.keys(by).map(k => by[k]).filter(j => names[x.karigarId] === j.karigar && j.item === x.item)[0];
    if (e) e.repair += x.qty;
  });
  // Blocked for review: batches waiting for count 2 (not final, not in pay or inventory yet). Blind: no count 1 numbers.
  const review = readBatches_().filter(b => b.status === 'COUNT2').map(b => ({ batch: b.id, karigar: names[b.karigarId] || b.karigarId,
    lines: (b.count1 || []).map(l => ({ wo: l.wo || '', item: l.item })) }));
  return { day: day, label: dayLabel_(day), list: Object.keys(by).map(k => by[k]).sort((a, b) => a.karigar.localeCompare(b.karigar) || a.item.localeCompare(b.item)), review: review };
}

/* ------------------------------------------------------------------ */
/* Finished goods purchase bills (14 Dec): ready products bought from */
/* a vendor go straight into the Inventory App                        */
/* ------------------------------------------------------------------ */

/** Sends a finished goods bill to the Inventory App (its ledger per bill applies only the difference, so edits never add twice). */
function fgBillStock_(b, employee) {
  const items = {};
  b.lines.forEach(l => { items[l.sku] = (items[l.sku] || 0) + (Number(l.qty) || 0); });
  let st = 'DONE';
  try {
    const out = inventoryCall_({ action: 'productionMove', v: 2, ref: 'BILL-' + b.id, dir: 'In', date: b.date, employee: employee || 'Production',
      note: '{n} pieces received from ' + (b.supplier || 'vendor') + (b.billNo ? ' (bill ' + b.billNo + ')' : ''), items: items });
    if ((out.skipped || []).length) st = 'SKIPPED';
  } catch (e) { st = 'PENDING'; }
  sheet_(SHEET.BILLS).getRange(b.row, 15).setValue(st);
  forget_('bills');
  return st;
}

/**
 * New or edited finished goods bill. data = { id?, date, supplier, billNo, note, charges, chargesNote, lines: [{ sku, qty, price }] }.
 * Pieces are added to each SKU in the Inventory App on the bill date. Nothing goes to the raw material store or material prices.
 */
function saveFgBill(token, data) {
  const u = authStaff_(token, 'store');
  data = data || {};
  const items = itemMap_(), date = toDateStr_(data.date) || todayStr_();
  if (date > todayStr_()) throw new Error('The bill date cannot be in the future.');
  // Any SKU in the Inventory App, spelt as it is there; the Production app's own SKUs when it can't be reached.
  let inv = null;
  try { inv = invSkuList_(); } catch (e) { inv = null; }
  const invMap = {};
  (inv || []).forEach(k => { invMap[String(k).trim().toUpperCase()] = String(k).trim(); });
  const lines = (data.lines || []).filter(l => l && String(l.sku || '').trim()).map(l => {
    const sku = String(l.sku).trim(), it = items[sku] || items[sku.toUpperCase()];
    const code = invMap[sku.toUpperCase()] || (it && it.type === 'SKU' ? it.code : '');
    if (!code) throw new Error(inv ? sku + ' is not in the Inventory App. Choose it from the list.' : 'Unknown SKU: ' + sku);
    const qty = Number(l.qty), price = Number(l.price);
    if (!(qty > 0) || qty % 1) throw new Error('Enter the pieces of ' + code + ' (a whole number).');
    if (l.price === '' || l.price === null || !(price >= 0)) throw new Error('Enter the rate of ' + code + '.');
    return { sku: code, qty: qty, price: price, amount: round2_(qty * price) };
  });
  if (!lines.length) throw new Error('Add at least one SKU.');
  if (!String(data.supplier || '').trim()) throw new Error('Enter the supplier.');
  const charges = Number(data.charges) || 0;
  if (charges < 0) throw new Error('Charges cannot be negative.');
  const itemsTotal = round2_(lines.reduce((n, l) => n + l.amount, 0)), total = round2_(itemsTotal + charges);
  const ex = data.id ? readFgBills_().filter(b => b.id === data.id)[0] : null;
  if (data.id && !ex) throw new Error('Bill not found.');
  const supplier = saveSupplier_(u, data.supplier);
  const doc = billDoc_(data);
  ensureHeaders_(sheet_(SHEET.BILLS), HEADERS[SHEET.BILLS]);
  const text = (sup, no, ls) => sup + (no ? ' bill ' + no : '') + ': ' + ls.map(l => l.sku + ' ' + l.qty + ' @ ' + l.price).join(', ');
  const id = withLock_(() => {
    const id = ex ? ex.id : nextId_(SHEET.BILLS, 'B-');
    const row = [id, "'" + date, supplier, doc.billNo, JSON.stringify(lines), itemsTotal,
      charges, String(data.chargesNote || '').slice(0, 200), total, String(data.note || '').slice(0, 300)];
    if (ex) {
      sheet_(SHEET.BILLS).getRange(ex.row, 1, 1, row.length).setValues([row]);
      sheet_(SHEET.BILLS).getRange(ex.row, 13, 1, 3).setValues([[(ex.edited ? ex.edited + '\n' : '') + nowStr_() + ' ' + u.name, 'FG', 'PENDING']]);
      if (data.docType) sheet_(SHEET.BILLS).getRange(ex.row, 18, 1, 2).setValues([[doc.challan, doc.noBill]]); // older pages keep them
    } else {
      sheet_(SHEET.BILLS).appendRow(row.concat([u.id + ' ' + u.name, nowStr_(), '', 'FG', 'PENDING', '', '', doc.challan, doc.noBill]));
    }
    forget_('bills');
    return id;
  });
  log_(u, ex ? 'EDIT_BILL' : 'NEW_BILL', id, 'Finished goods · ' + (ex ? text(ex.supplier, ex.billNo, ex.lines) + ' → ' : '') + text(supplier, doc.billNo || (doc.challan ? 'challan ' + doc.challan : ''), lines));
  const b = readFgBills_().filter(x => x.id === id)[0];
  const st = fgBillStock_(b, u.name);
  // Finished goods orders ticked "complete with this bill": received now, even when fewer came.
  const want = (data.completeOrders || []).map(String);
  if (want.length) {
    ensurePoLinkCols_();
    const sh = sheet_(SHEET.PROD_ORDERS);
    fgState_().filter(o => want.indexOf(o.id) >= 0 && !o.done).forEach(o => {
      if (o.vendor.toLowerCase() !== supplier.toLowerCase()) throw new Error(o.id + ' is an order of ' + o.vendor + ', not of ' + supplier + '.');
      sh.getRange(o.row, 6).setValue('RECEIVED');
      sh.getRange(o.row, 10, 1, 2).setValues([[u.id, nowStr_()]]);
      sh.getRange(o.row, 15).setValue(id);
      log_(u, 'PRODUCT_ORDER_RECEIVED', o.id, o.sku + ' from ' + o.vendor + ': completed with bill ' + id + ' (' + o.received + ' of ' + o.qty + ' pcs)');
    });
    forget_('prodorders');
  }
  const checks = billChecks_('FG', id);
  if (fgState_().some(o => o.poNo && o.bills.indexOf(id) >= 0)) poStatusPushSoon_();
  return Object.assign(storeView(token), { saved: id, inventory: st, checks: checks });
}

/**
 * Excess or short pieces found on a finished goods bill after it was entered (14 Dec). Each entry is its own move in the
 * Inventory App on the day it is entered (excess In, short Out), separate from the bill's own entry on the bill date.
 * a = { n, date, lines: [{ sku, qty (+ excess / − short) }], note, removed? }. A removed entry sends nothing, which takes
 * its pieces back out (the Inventory App's ledger per ref applies only the difference).
 */
function fgAdjStock_(b, a, employee) {
  const exc = {}, sho = {};
  if (!a.removed) (a.lines || []).forEach(l => { const q = Number(l.qty) || 0; if (q > 0) exc[l.sku] = (exc[l.sku] || 0) + q; else if (q < 0) sho[l.sku] = (sho[l.sku] || 0) - q; });
  const from = (b.supplier || 'vendor') + (b.billNo ? ' (bill ' + b.billNo + ')' : ''), ref = 'BILL-' + b.id;
  try {
    const o1 = inventoryCall_({ action: 'productionMove', v: 2, ref: ref + '/EXCESS-' + a.n, dir: 'In', date: a.date, employee: employee || 'Production',
      note: '{n} pieces excess received from ' + from, items: exc });
    const o2 = inventoryCall_({ action: 'productionMove', v: 2, ref: ref + '/SHORT-' + a.n, dir: 'Out', date: a.date, employee: employee || 'Production',
      note: '{n} pieces short received from ' + from, items: sho });
    return (o1.skipped || []).length || (o2.skipped || []).length ? 'SKIPPED' : 'DONE';
  } catch (e) { return 'PENDING'; }
}
function fgAdjWrite_(b, list) {
  sheet_(SHEET.BILLS).getRange(b.row, 17).setValue(list.length ? JSON.stringify(list) : '');
  forget_('bills');
}

/**
 * Enters excess or short pieces on a finished goods bill: data = { date, note, lines: [{ sku, qty }] } with qty + for
 * excess and − for short, or { remove: n } to take an entry back out. Returns the store view.
 */
function fgBillAdjust(token, id, data) {
  const u = authStaff_(token, 'store');
  data = data || {};
  const b0 = readFgBills_().filter(x => x.id === id)[0];
  if (!b0) throw new Error('Bill not found.');
  const sh = sheet_(SHEET.BILLS);
  ensureHeaders_(sh, HEADERS[SHEET.BILLS]); // the Excess / Short column is new (14 Dec)
  let a, text;
  if (data.remove) {
    a = withLock_(() => {
      const b = readFgBills_().filter(x => x.id === id)[0], list = fgAdjAll_(b);
      const x = list.filter(y => Number(y.n) === Number(data.remove) && !y.removed)[0];
      if (!x) throw new Error('That entry is not there any more.');
      x.removed = nowStr_() + ' ' + u.name; x.inv = 'PENDING';
      fgAdjWrite_(b, list);
      return x;
    });
    text = 'Removed excess / short entry ' + a.n + ' of ' + a.date;
  } else {
    const date = toDateStr_(data.date) || todayStr_();
    if (date > todayStr_()) throw new Error('The date cannot be in the future.');
    if (date < b0.date) throw new Error('The date cannot be before the bill date (' + b0.date + ').');
    const skus = {};
    b0.lines.forEach(l => { skus[String(l.sku).toUpperCase()] = l.sku; });
    const lines = (data.lines || []).map(l => ({ sku: skus[String((l && l.sku) || '').trim().toUpperCase()], qty: Number(l && l.qty) })).filter(l => l.qty);
    lines.forEach(l => {
      if (!l.sku) throw new Error('Only the SKUs of this bill can have excess or short pieces.');
      if (l.qty % 1) throw new Error('Enter whole pieces for ' + l.sku + '.');
    });
    if (!lines.length) throw new Error('Enter the excess (+) or short (−) pieces of at least one SKU.');
    a = withLock_(() => {
      const b = readFgBills_().filter(x => x.id === id)[0], list = fgAdjAll_(b);
      const x = { n: list.reduce((m, y) => Math.max(m, Number(y.n) || 0), 0) + 1, date: date, lines: lines, note: String(data.note || '').slice(0, 200),
        by: u.id + ' ' + u.name, at: nowStr_(), inv: 'PENDING' };
      list.push(x);
      fgAdjWrite_(b, list);
      return x;
    });
    text = date + ': ' + lines.map(l => l.sku + ' ' + (l.qty > 0 ? '+' + l.qty + ' excess' : l.qty + ' short')).join(', ') + (a.note ? ' · ' + a.note : '');
  }
  const b = readFgBills_().filter(x => x.id === id)[0];
  fgAdjSync_(b, u.name);
  log_(u, 'FG_BILL_ADJUST', id, text);
  return storeView(token);
}
/** Sends a bill's excess / short entries that are not in the Inventory App yet; drops removed ones once reversed. */
function fgAdjSync_(b, employee) {
  const list = fgAdjAll_(b);
  if (!list.some(a => a.inv === 'PENDING')) return;
  list.forEach(a => { if (a.inv === 'PENDING') a.inv = fgAdjStock_(b, a, employee); });
  withLock_(() => {
    const now = fgAdjAll_(b); // written again only for the entries sent here (another save may have added one)
    now.forEach(y => { const x = list.filter(z => z.n === y.n)[0]; if (x && y.inv === 'PENDING' && !!y.removed === !!x.removed) y.inv = x.inv; });
    fgAdjWrite_(b, now.filter(y => !(y.removed && y.inv !== 'PENDING')));
  });
}

/** Finished goods bills of a day, for the WhatsApp share. */
function fgBillsOn(token, day) {
  authStaff_(token, 'store|reports|masters');
  day = /^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) ? String(day) : todayStr_();
  return { day: day, label: dayLabel_(day), list: readFgBills_().filter(b => b.date === day).map(b => ({ id: b.id, supplier: b.supplier, billNo: b.billNo, lines: b.lines, inventory: b.inventory, sent: b.sent, adj: b.adj })) };
}

/** Marks finished goods bills as shared on WhatsApp (undo = clear the mark), so they are not ticked again next time. */
function fgBillsSent(token, day, ids, undo) {
  const u = authStaff_(token, 'store|reports|masters');
  ids = (Array.isArray(ids) ? ids : []).map(String);
  if (!ids.length) throw new Error('Pick at least one bill.');
  const sh = sheet_(SHEET.BILLS);
  ensureHeaders_(sh, HEADERS[SHEET.BILLS]); // the WhatsApp Sent column is new (14 Dec)
  const stamp = undo ? '' : nowStr_() + ' ' + u.name;
  const done = withLock_(() => {
    const hit = readFgBills_().filter(b => ids.indexOf(b.id) >= 0);
    hit.forEach(b => sh.getRange(b.row, 16).setValue(stamp));
    forget_('bills');
    return hit.map(b => b.id);
  });
  log_(u, undo ? 'FG_SHARE_UNDO' : 'FG_SHARED', done.join(', '), undo ? 'Marked as not sent on WhatsApp' : 'Shared on WhatsApp');
  return fgBillsOn(token, day);
}

/* ------------------------------------------------------------------ */
/* Maintenance Mode (the same block in every Travalate app)            */
/* ------------------------------------------------------------------ */
/*
 * One switch for all the apps: cell B1 (ON / OFF) of the "Travalate Maintenance" Google Sheet. Pramil turns it on and
 * off in TravalBook → Admin → Maintenance (or types ON / OFF in the cell). While it is ON, only Pramil can use the
 * apps: every other request is refused here on the server, whatever page or phone it comes from. The answer is kept
 * for 30 seconds, so a change reaches every app within that time. Automatic jobs (midnight stock, auto check-out …)
 * and calls between the apps go on.
 */
const MAINT_SHEET_ID = '1aL2hPLcdkyyVrNqZQy6SLeavQXAhzdj4GUJJT9JUHA4'; // private to Pramil's Google account
const MAINT_MSG = 'Maintenance Mode On – Mark 8 in Production';
function maintOn_() {
  if (!MAINT_SHEET_ID) return false;
  let cache = null, v = null;
  try { cache = CacheService.getScriptCache(); v = cache.get('maint_on'); } catch (e) { /* read the sheet */ }
  if (v === null || v === undefined) {
    const props = PropertiesService.getScriptProperties();
    try {
      v = /^(on|yes|true|1)$/i.test(String(SpreadsheetApp.openById(MAINT_SHEET_ID).getSheets()[0].getRange(1, 2).getValue()).trim()) ? '1' : '0';
      if ((props.getProperty('MAINT_LAST') || '0') !== v) props.setProperty('MAINT_LAST', v);
    } catch (e) { v = props.getProperty('MAINT_LAST') || '0'; } // sheet not reachable: as it last was
    try { cache.put('maint_on', v, 30); } catch (e) { /* ignore */ }
  }
  return v === '1';
}
/** For the pages: is Maintenance Mode on? */
function maintStatus() { return maintOn_(); }
/** For the pages: the picture Pramil uploaded for the maintenance screen (a data: link), or '' for the built-in one. Row 3 of the sheet. */
function maintImage() {
  if (!MAINT_SHEET_ID) return '';
  const cache = CacheService.getScriptCache(), hit = cache.get('maint_img');
  if (hit !== null && hit !== undefined) return hit === '-' ? '' : hit;
  let v = '';
  try { v = SpreadsheetApp.openById(MAINT_SHEET_ID).getSheets()[0].getRange(3, 2, 1, 3).getValues()[0].map(x => String(x).replace(/^~/, '')).join(''); } catch (e) { return ''; }
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(v)) v = '';
  try { cache.put('maint_img', v || '-', 600); } catch (e) { /* ignore */ }
  return v;
}
const MAINT_USER = 'S002'; // Pramil's staff ID
/** Stops everyone but Pramil while Maintenance Mode is on. */
function maintStop_(isPramil) { if (!isPramil && maintOn_()) throw new Error(MAINT_MSG); }
