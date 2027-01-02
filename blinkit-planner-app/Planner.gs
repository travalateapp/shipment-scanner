/**
 * Blinkit Shipment Planner — server side.
 *
 * This file (Planner.gs) sits in the Blinkit Google Sheet's Apps Script project next to the daily inventory
 * updater (Code.gs + UploadDialog.html) and is deployed as a web app. It shares no names with that script and
 * needs no other permissions than the spreadsheet access the project already has.
 * The page (Index.html) reads the two Blinkit downloads in the browser, works out the plan and calls the
 * functions below to keep the RO Log and the month tabs (columns D–H) of this sheet up to date.
 *
 * It only ever writes to the RO columns (D–H, plus any it added when they were full) and the RO heading cell above
 * them of a month tab, inserts a row for an item that is missing from a warehouse block, inserts an RO column when
 * all are used, and creates a new month tab by copying the last one. The columns after the RO columns are never
 * written to.
 */
const SERVER_VERSION = 2;

const TAB = {
  SETTINGS: 'Planner Settings',
  SKUS: 'Planner SKUs',
  USERS: 'Planner Users',
  LOG: 'RO Log',
  SNAP: 'Planner Snapshot',
};

const LOG_HEAD = ['RO Key', 'Batch', 'Created At', 'Created By', 'RO Date', 'Warehouse', 'Group', 'Item ID', 'SKU',
  'Item Name', 'Qty', 'Status', 'Appointment Date', 'Blinkit RO No.', 'Source', 'Month Tab', 'Notes', 'Updated At',
  'Updated By', 'Tab Refs', 'Blinkit Created At', 'Merged RO', 'Dispatch Date', 'Delivered On', 'Removed From Tab', 'Dispatch Fixed',
  'Shipped Qty', 'GRN Base', 'Shipped On', 'Ship Sync Until', 'Short Note', 'GRN Base Date'];
const L = {}; LOG_HEAD.forEach((h, i) => { L[h] = i; });

// 'TI SKU' = the SKU's name in the Travalate Inventory (TI) app, when it differs from 'SKU' (blank = same as SKU).
const SKU_HEAD = ['Item ID', 'SKU', 'Item Name', 'Group', 'Tier', 'Active', 'TI SKU'];
const USER_HEAD = ['User ID', 'Name', 'PIN', 'Role', 'Active'];
// 'Blinkit Incoming' + 'RO Log Incoming' = 'Planned' (its two parts, for the Dashboard's Planned breakdown).
const SNAP_HEAD = ['Warehouse', 'Item ID', 'Item Name', 'Group', 'Status', 'Daily Rate', 'Stock + Incoming',
  'Days Cover', 'Suggested', 'Locked', 'Has', 'Planned', 'Blinkit Incoming', 'RO Log Incoming', 'Delivered (awaiting GRN)',
  'Warehouse Stock']; // Warehouse Stock = the W of W/D (Has − it = dark stores + in-between)

// Delivered: asks for the delivery date; 2 days later the RO's quantities and heading are removed from the month tab.
const STATUSES = ['Planned', 'Created', 'Delivered', 'Cancelled'];
const DELIVERED_KEEP_DAYS = 5; // without Blinkit's stock showing it, a delivered RO leaves the month tab 5 days after delivery
const DELIVERED_MIN_DAYS = 1; // on Blinkit's GRN an RO leaves the month tab no sooner than 1 day after its delivery day
const OPEN_STATUSES = ['Planned', 'Created'];
// Super Admin: everything an Admin does, plus Maintenance (Settings) and still working while it is on.
const ROLES = ['Super Admin', 'Admin', 'Planner', 'Viewer'];
const GROUPS = ['TBI', 'TBO', 'TBG'];
const GROUP_NAMES = { TBI: 'TBI – Travalate Bags Inhouse', TBO: 'TBO – Travalate Bags Outsourced', TBG: 'TBG' };
// A warehouse without a block for a group (e.g. no "-TBG" block yet) gets that group's ROs in the next block here.
const GROUP_FALLBACK = { TBG: ['TBO', 'TBI'] };

const DEFAULT_SETTINGS = [
  ['Company', 'Travalate', 'Shown at the top of the app'],
  ['Cover Days', 26, 'Days of stock each plan should cover, counted from the day you plan'],
  ['Min Line Qty', 10, 'Smallest quantity worth sending for one item'],
  ['Round To', 5, 'Quantities are rounded up to a multiple of this'],
  ['Shipping Address', 'H-1177, SITAPURA INDUSTRIAL AREA, Jaipur', 'Must match an address in the Blinkit file dropdown'],
  ['New Listing Starters', 'No', 'Yes = also suggest a small starter qty where an item is not live at a warehouse yet'],
  ['Carry Over Days', 5, 'When a new month tab starts, open ROs from this many last days of the old month are copied in (0 = none)'],
  ['Dispatch Capacity', 2800, 'Most units that can be dispatched in one day (the calendar\'s load bar)'],
  ['Dispatch Days', 'Mon,Tue,Wed,Thu,Fri,Sat', 'Days on which shipments are dispatched'],
  ['Lead Days', 15, 'Days from packing start to arrival at a warehouse (incl. packing)'],
  ['Short Lead Days', 4, 'Lead days for the warehouses listed in Short Lead Warehouses'],
  ['Short Lead Warehouses', 'Faridabad, Kundli, Jaipur', 'Warehouses with the short lead time (names or parts of names, comma separated)'],
  ['Packing Days', 2, 'Days of packing before dispatch (part of the lead days)'],
  ['Swiggy City Map', 'ahmedabad: vadodara, rajkot, anand, udaipur, indore, ujjain, surat\nbangalore: mysore, mangaluru, shivamogga, manipal, anantapur, tumakuru, hosur, davanagere, madanapalle\ncentral goa: belgaum, hubli\nchandigarh: ludhiana, sri ganganagar, dehradun, patiala, ambala, saharanpur, amritsar, jalandhar, bathinda\nchennai: vellore, pondicherry, kanchipuram, tirupati, ongole, nellore, cuddalore, thiruvallur\ncoimbatore: tirupur, thanjavur, madurai, karaikkudi, trichy, palakkad, karur, salem, dindigul\ndelhi: moradabad, faridabad, gwalior, aligarh, panipat, agra, meerut, roorkee, bareilly, karnal, mathura, rohtak, sonipat, rudrapur\nguwahati: silchar, siliguri, dibrugarh\nhyderabad: guntur, vijayawada, warangal, khammam, karimnagar, latur, kurnool, nanded, nizamabad\njaipur: ajmer, kota, jodhpur, bikaner\nkochi: thiruvananthapuram, kozhikode, thrissur, kottayam, kollam, alappuzha, thiruvalla, kannur\nkolkata: bhubaneswar, patna, ranchi, jamshedpur, cuttack, muzaffarpur\nlucknow: varanasi, kanpur, allahabad, gorakhpur\nmumbai: nashik, vapi\nnagpur: bhopal, raipur, bhilai, bilaspur\npune: kolhapur, aurangabad, lonavla\nvizag: kakinada, rajahmundry, vizianagaram, bhimavaram, berhampur', 'Swiggy: sales in a city without a Swiggy warehouse count under the warehouse city before the colon (one line per warehouse city: "bangalore: mysore, mangaluru")'],
  ['Zepto City Map', 'MUM: Mumbai, Pune, Nashik, Surat, Ahmedabad, Vadodra, Rajkot, Nagpur, Indore, Chatrapati Sambhaji Nagar\nBLR: Bengaluru, Mysuru, Hubballi, Belgavi, Davanagere\nCHN: Chennai, Coimbatore, Madurai, Vellore, Puducherry, Kochi, Palakkad, Hyderabad, Vijayawada, Guntur, Warangal, Karimnagar\nGUR: Delhi, Gurugram, Noida, Ghaziabad, Lucknow, Jaipur, SAS Nagar, Chandigarh, Dehradun, Amritsar, Jalandhar, Ludhiana, Meerut, Kanpur, Agra, Varanasi, Prayagraj, Gorakhpur, Haridwar, Panipat, Karnal, Ambala, Patiala, Jammu, Bareilly, Kurukshetra, Sonipat, Udaipur, Kolkata, Jamshedpur', 'Zepto: the cities each Zepto warehouse (MUM, BLR, CHN, GUR) serves; their stock and sales count under it (one line per warehouse: "MUM: Mumbai, Pune")'],
  ['Lock RO Columns', 'Yes', 'Yes = values typed, pasted or deleted in the month tabs\' RO columns (D to the last RO column) are put back at once (colours stay free); needs the guardRoEdits trigger. No = off'],
];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const MONTH_TAB_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
const BLOCK_RE = /^(.+)-(TBI|TBO|TBG)$/;
const FIRST_RO_COL = 4; // D
const BASE_RO_COLS = 5;  // D–H
// When D–H (and any added ones) are full, the planner inserts one more RO column and marks it with this note in row 1;
// a tab's RO columns are D plus 5 + the number of marked columns (a marked column deleted by hand is simply not counted).
const RO_COL_NOTE = 'Blinkit Planner: RO column added (D–H were full)';
const SESSION_DAYS = 30;
// "Month Tab" of an RO that was already typed into the month tab by hand: never written there by the app.
const LOG_ONLY = 'Log only';
// The daily inventory updater (Code.gs) pastes Blinkit's Inventory download here, starting at C1.
const FORMULA_SHEET = 'Formula Sheet';
const FORMULA_FIRST_COL = 3; // C
const FORMULA_COLS = 27;     // C:AC

/* ---------------- Web app entry points ---------------- */

function doGet(e) {
  if (e && e.parameter && e.parameter.ping) {
    return ContentService.createTextOutput(JSON.stringify({ ok: true, app: 'blinkit-planner', v: SERVER_VERSION }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Blinkit Shipment Planner')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** Functions the hosted page (GitHub Pages) may call through doPost. */
const API_FUNCTIONS = {
  maintStatus, maintImage, publicInfo, login, logout, changePin, getBoot, getSheetInventory, saveSnapshot, getDashboard, createROs, listROs, updateROLine,
  updateBatch, moveRo, importPdfRO, saveSettings, saveSkus, setMaintenance, listUsers, saveUser, resetUserPin, startMonth, syncMonthTabs, addWarehouseBlock, orderWarehouseBlocks,
  groupsFromMonthTab, getTiStock, getTiLink, saveTiLink, setDispatchDates, getShipLink, saveShipLink, syncShipments,
  compactMonthTabs, tidyIfDue, getSmApi, saveSmApi, dummyRoInvoice, poToShipmentManager, poBalance, getQc, saveQcSnapshot, getQcSales, saveQcSkus, importQcPo, removeQcPo, setQcDates, setQcPlan, dueCheck, tidyPending,
  saveManualPlan, updateManualPlan, deleteManualPlan, saveProdProjection, previewGroupMove, applyGroupMove,
};

/** Request body (sent as text/plain): { "fn": "getBoot", "args": [token, ...], "rid": "<retry id>" } */
function doPost(e) {
  const t0 = Date.now();
  let json, rid = '';
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    // The Production App's Projections ask for Blinkit's sales with the shared secret (no login).
    if (req.action === 'productionSales') return ContentService.createTextOutput(JSON.stringify(productionSales_(req.secret))).setMimeType(ContentService.MimeType.JSON);
    // Moving to Cloudflare: the settings that are not in the Sheet. Never logins, keys or links.
    if (req.action === 'moveSettings') return ContentService.createTextOutput(JSON.stringify(moveSettings_(req.secret))).setMimeType(ContentService.MimeType.JSON);
    if (req.action === 'productionProjection') return ContentService.createTextOutput(JSON.stringify(productionProjection_(req.secret))).setMimeType(ContentService.MimeType.JSON);
    // The Production App sends its Karigar jobs and vendor orders per SKU (for the TI hover card).
    if (req.action === 'productionPipeline') return ContentService.createTextOutput(JSON.stringify(productionPipeline_(req))).setMimeType(ContentService.MimeType.JSON);
    // A retried request carries the same id and gets the first answer, so an RO is never logged twice.
    rid = /^[\w-]{8,64}$/.test(String(req.rid || '')) ? 'rid_' + req.rid : '';
    const done = rid ? CacheService.getScriptCache().get(rid) : null;
    if (done) return ContentService.createTextOutput(done).setMimeType(ContentService.MimeType.JSON);
    const fn = Object.prototype.hasOwnProperty.call(API_FUNCTIONS, req.fn) ? API_FUNCTIONS[req.fn] : null;
    if (!fn) throw new Error('Unknown action.');
    const result = fn.apply(null, Array.isArray(req.args) ? req.args : []);
    json = JSON.stringify({ ok: true, result: result === undefined ? null : result, ms: Date.now() - t0 });
  } catch (err) {
    json = JSON.stringify({ ok: false, error: String((err && err.message) || err), ms: Date.now() - t0 });
  }
  if (rid && json.length < 95000) {
    try { CacheService.getScriptCache().put(rid, json, 600); } catch (err) { /* ignore */ }
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------- Setup ---------------- */

/**
 * Run once from the Apps Script editor (and again after an update; it never deletes anything).
 * Creates the planner tabs, fills the SKU list from the newest month tab and makes the first admin.
 */
function setup() {
  const ss = SpreadsheetApp.getActive();
  ensureSheet_(TAB.SETTINGS, ['Setting', 'Value', 'What it does']);
  const st = ss.getSheetByName(TAB.SETTINGS);
  const have = st.getLastRow() > 1 ? st.getRange(2, 1, st.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
  DEFAULT_SETTINGS.forEach(row => { if (have.indexOf(row[0]) < 0) st.appendRow(row); });

  ensureSheet_(TAB.SKUS, SKU_HEAD);
  ensureSheet_(TAB.USERS, USER_HEAD);
  const log = ensureSheet_(TAB.LOG, LOG_HEAD);
  log.getRange('E:E').setNumberFormat('dd-mmm-yyyy');
  log.getRange('M:M').setNumberFormat('dd-mmm-yyyy');
  log.getRange('C:C').setNumberFormat('dd-mmm-yyyy hh:mm');
  log.getRange('R:R').setNumberFormat('dd-mmm-yyyy hh:mm');
  log.getRange('U:U').setNumberFormat('dd-mmm-yyyy hh:mm');
  ensureSheet_(TAB.SNAP, SNAP_HEAD);

  const added = seedSkus_();
  const users = ss.getSheetByName(TAB.USERS);
  let adminMsg = '';
  if (users.getLastRow() < 2) {
    users.appendRow(['admin', 'Admin', hashPin_('1234'), 'Admin', 'Yes']);
    adminMsg = ' First login: User ID "admin", PIN "1234" — change it in the app (Account → Change PIN).';
  }
  const msg = 'Setup done. SKUs added from the month tabs: ' + added + '.' + adminMsg;
  Logger.log(msg);
  return msg;
}

function ensureSheet_(name, head) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name, ss.getSheets().length);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#1f4e78').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  } else {
    // Add columns a newer version needs, never remove any.
    const cur = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(String);
    head.forEach(h => {
      if (cur.indexOf(h) < 0) { sh.getRange(1, cur.length + 1).setValue(h).setFontWeight('bold'); cur.push(h); }
    });
  }
  return sh;
}

/** Adds every item found under a TBI/TBO/TBG block of the month tabs (newest first) to the SKU list. */
function seedSkus_() {
  const sh = sheet_(TAB.SKUS);
  const known = {};
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(r => { known[String(r[0])] = 1; });
  const add = [];
  monthTabs_().forEach(t => {
    const v = t.sheet.getRange(1, 1, Math.max(1, t.sheet.getLastRow()), 3).getValues();
    let group = '';
    v.forEach(r => {
      const a = r[0];
      if (typeof a === 'string' && BLOCK_RE.test(a.trim())) group = a.trim().match(BLOCK_RE)[2];
      else if (group && typeof a === 'number' && a > 1000 && !known[String(a)]) {
        known[String(a)] = 1;
        add.push([a, r[1] === '' ? '' : String(r[1]), '', group, r[2] === '' ? '' : String(r[2]), 'Yes', '']);
      }
    });
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, SKU_HEAD.length).setValues(add);
  return add.length;
}

/* ---------------- Helpers ---------------- */

/** The RO Log tab, with any heading a newer version needs (checked at most every 6 hours, not on every save). */
function ensureLog_() {
  const cache = CacheService.getScriptCache(), key = 'loghead_' + LOG_HEAD.length;
  if (cache.get(key)) return sheet_(TAB.LOG);
  const sh = ensureSheet_(TAB.LOG, LOG_HEAD);
  cache.put(key, '1', 21600);
  return sh;
}

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('The tab "' + name + '" is missing. Run setup in Apps Script once.');
  return sh;
}

/** Warehouse names compared ignoring spaces and capitals. */
function whNorm_(s) { return String(s || '').toLowerCase().replace(/\s+/g, ''); }

let TZ_ = '';
function tz_() { return TZ_ || (TZ_ = SpreadsheetApp.getActive().getSpreadsheetTimeZone() || Session.getScriptTimeZone()); }
function fmtDate_(d) { return d instanceof Date && !isNaN(d) ? Utilities.formatDate(d, tz_(), 'yyyy-MM-dd') : ''; }
function fmtStamp_(d) { return d instanceof Date && !isNaN(d) ? d.getTime() : null; }
function parseDate_(s) {
  if (s instanceof Date) return s;
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}
function shortDate_(d) { return Utilities.formatDate(d, tz_(), 'd MMM'); }

function getSettings_() {
  const sh = sheet_(TAB.SETTINGS), out = {};
  DEFAULT_SETTINGS.forEach(r => { out[r[0]] = r[1]; });
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(r => { if (r[0]) out[String(r[0])] = r[1]; });
  return {
    company: String(out['Company'] || 'Travalate'),
    coverDays: Number(out['Cover Days']) || 26,
    minLine: Number(out['Min Line Qty']) || 10,
    roundTo: Number(out['Round To']) || 5,
    address: String(out['Shipping Address'] || ''),
    starters: /^y/i.test(String(out['New Listing Starters'])),
    carryDays: out['Carry Over Days'] === '' || isNaN(Number(out['Carry Over Days'])) ? 5 : Number(out['Carry Over Days']),
    dispatchCap: Number(out['Dispatch Capacity']) || 2800,
    dispatchDays: String(out['Dispatch Days'] || 'Mon,Tue,Wed,Thu,Fri,Sat'),
    leadDays: Number(out['Lead Days']) || 15,
    shortLeadDays: Number(out['Short Lead Days']) || 4,
    shortLeadWh: String(out['Short Lead Warehouses'] || ''),
    packDays: out['Packing Days'] === '' || isNaN(Number(out['Packing Days'])) ? 2 : Number(out['Packing Days']),
    lockRo: !/^n/i.test(String(out['Lock RO Columns'] == null ? 'Yes' : out['Lock RO Columns'])),
    swiggyMap: String(out['Swiggy City Map'] || ''),
    zeptoMap: String(out['Zepto City Map'] || ''),
  };
}

function getSkus_() {
  const sh = sheet_(TAB.SKUS);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, SKU_HEAD.length).getValues()
    .filter(r => r[0] !== '')
    .map(r => ({ item: Number(r[0]), sku: String(r[1]), name: String(r[2]), group: String(r[3]).toUpperCase(),
      tier: String(r[4]), active: !/^n/i.test(String(r[5])), tiSku: String(r[6] == null ? '' : r[6]).trim() }));
}

/* ---------------- Users & sessions ---------------- */

function hashPin_(pin, salt) {
  salt = salt || Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin, Utilities.Charset.UTF_8);
  return 'sha256$' + salt + '$' + bytes.map(b => ('0' + ((b + 256) % 256).toString(16)).slice(-2)).join('');
}

function verifyPin_(stored, pin) {
  stored = String(stored || '');
  if (!/^sha256\$/.test(stored)) return stored !== '' && stored === String(pin);
  return hashPin_(String(pin), stored.split('$')[1]) === stored;
}

function users_() {
  const sh = sheet_(TAB.USERS);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, USER_HEAD.length).getValues().map((r, i) => ({
    row: i + 2, id: String(r[0]).trim(), name: String(r[1]), pin: String(r[2]),
    role: ROLES.indexOf(String(r[3])) >= 0 ? String(r[3]) : 'Viewer', active: !/^n/i.test(String(r[4])),
  })).filter(u => u.id);
}

function findUser_(id) {
  id = String(id || '').trim().toLowerCase();
  return users_().filter(u => u.id.toLowerCase() === id)[0] || null;
}

function publicInfo() {
  return { company: getSettings_().company, version: SERVER_VERSION };
}

function login(userId, pin) {
  const key = 'bp_fail_' + String(userId || '').toLowerCase();
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get(key) || 0);
  if (fails >= 5) throw new Error('Too many wrong PINs. Try again in 15 minutes.');
  const u = findUser_(userId);
  if (!u || !u.active || !verifyPin_(u.pin, pin)) {
    cache.put(key, String(fails + 1), 900);
    throw new Error('Wrong User ID or PIN.');
  }
  cache.remove(key);
  maintenanceBlock_(u);
  const token = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty('tok_' + token,
    JSON.stringify({ u: u.id, x: Date.now() + SESSION_DAYS * 864e5 }));
  return { token: token, boot: getBoot(token) };
}

function logout(token) {
  if (token) {
    try { PropertiesService.getScriptProperties().deleteProperty('tok_' + token); } catch (e) { /* ignore */ }
    CacheService.getScriptCache().remove('tok_' + token);
  }
  return true;
}

/* ---------------- Maintenance ---------------- */
/*
 * A Super Admin can put the planner in Maintenance (Settings): then only Super Admins can log in or do anything, and
 * the planner's automatic jobs (delivered RO clean-up, month-tab tidy, Shipment Manager sync, the RO cell guard) pause
 * until it is turned off. Kept in Script Properties as { on, msg, by, at }.
 */
function maintenance_() {
  try { const m = JSON.parse(PropertiesService.getScriptProperties().getProperty('MAINTENANCE') || 'null'); return m && m.on ? m : null; } catch (e) { return null; }
}
/** Everyone but a Super Admin is stopped while Maintenance is on (the page shows the "under maintenance" screen). */
function maintenanceBlock_(u) {
  maintStop_(String((u && u.id) || '').toLowerCase() === MAINT_USER); // all the apps closed: only Pramil
  if (u && u.role === 'Super Admin') return;
  const m = maintenance_();
  if (m) throw new Error('MAINTENANCE|' + JSON.stringify({ msg: m.msg || '', by: m.by || '', at: m.at || '' }));
}
/** Settings → Maintenance (Super Admin): on = true / false, msg = what the others see. */
function setMaintenance(token, on, msg) {
  const u = auth_(token, 'Super Admin');
  const props = PropertiesService.getScriptProperties();
  if (on) props.setProperty('MAINTENANCE', JSON.stringify({ on: true, msg: String(msg || '').slice(0, 300), by: u.name || u.id, at: new Date().toISOString() }));
  else props.deleteProperty('MAINTENANCE');
  return maintenance_();
}

/** The signed-in user, or an error the page turns into "please log in again". */
function auth_(token, minRole) {
  if (!token) throw new Error('SESSION_EXPIRED');
  const cache = CacheService.getScriptCache();
  let id = cache.get('tok_' + token);
  if (!id) {
    let v = null;
    try { v = JSON.parse(PropertiesService.getScriptProperties().getProperty('tok_' + token) || 'null'); } catch (e) { v = null; }
    if (!v || v.x < Date.now()) throw new Error('SESSION_EXPIRED');
    id = v.u;
    cache.put('tok_' + token, id, 21600);
  }
  let u = null;
  try { u = JSON.parse(cache.get('usr_' + String(id).toLowerCase()) || 'null'); } catch (e) { u = null; }
  if (!u) {
    u = findUser_(id);
    if (u) cache.put('usr_' + String(id).toLowerCase(), JSON.stringify({ row: u.row, id: u.id, name: u.name, role: u.role, active: u.active }), 300);
  }
  if (!u || !u.active) throw new Error('SESSION_EXPIRED');
  maintenanceBlock_(u);
  if (minRole && ROLES.indexOf(u.role) > ROLES.indexOf(minRole)) {
    throw new Error('You do not have permission for this. Ask an admin.');
  }
  return u;
}

function changePin(token, oldPin, newPin) {
  const u = findUser_(auth_(token).id); // with its PIN
  if (!verifyPin_(u.pin, oldPin)) throw new Error('The current PIN is wrong.');
  if (!/^\d{4,8}$/.test(String(newPin))) throw new Error('The new PIN must be 4 to 8 digits.');
  sheet_(TAB.USERS).getRange(u.row, 3).setValue(hashPin_(String(newPin)));
  return true;
}

function listUsers(token) {
  auth_(token, 'Admin');
  return users_().map(u => ({ id: u.id, name: u.name, role: u.role, active: u.active }));
}

/**
 * For Portals (People → Permissions), asked inside Cloudflare only; never add it to API_FUNCTIONS. What this login may do here:
 * { role, perms }, or null when it is gone. set = the new { role, perms }. What is finer than this is kept and checked by the front door
 * (cloud/shared/rights).
 */
function rightsNative_(id, set) {
  const u = findUser_(id);
  if (!u) return null;
  if (!set) return { role: u.role, perms: [] };
  if (u.role === 'Super Admin' && set.role === 'Admin') return { role: u.role, perms: [] };
  sheet_(TAB.USERS).getRange(u.row, 4).setValue(set.role);
  CacheService.getScriptCache().remove('usr_' + u.id.toLowerCase());
  return set;
}

function saveUser(token, data) {
  const me = auth_(token, 'Admin');
  const id = String(data.id || '').trim();
  if (!/^[\w.-]{2,30}$/.test(id)) throw new Error('User ID: 2–30 letters, digits, dot, dash or underscore.');
  const role = ROLES.indexOf(data.role) >= 0 ? data.role : 'Viewer';
  const existing = findUser_(id);
  const sh = sheet_(TAB.USERS);
  if (me.role !== 'Super Admin' && (role === 'Super Admin' || (existing && existing.role === 'Super Admin'))) throw new Error('Only a Super Admin can give or change Super Admin access.');
  if (existing) {
    if (existing.id === me.id && (ROLES.indexOf(role) > ROLES.indexOf(me.role) || data.active === false)) throw new Error('You cannot lower or remove your own access.');
    sh.getRange(existing.row, 2).setValue(String(data.name || ''));
    sh.getRange(existing.row, 4, 1, 2).setValues([[role, data.active === false ? 'No' : 'Yes']]);
    CacheService.getScriptCache().remove('usr_' + existing.id.toLowerCase());
    return { created: false };
  }
  const pin = String(data.pin || '');
  if (!/^\d{4,8}$/.test(pin)) throw new Error('Give the new user a PIN of 4 to 8 digits.');
  sh.appendRow([id, String(data.name || ''), hashPin_(pin), role, 'Yes']);
  return { created: true };
}

function resetUserPin(token, id, pin) {
  const me = auth_(token, 'Admin');
  const u = findUser_(id);
  if (u && u.role === 'Super Admin' && me.role !== 'Super Admin') throw new Error('Only a Super Admin can change a Super Admin\'s PIN.');
  if (!u) throw new Error('No such user.');
  if (!/^\d{4,8}$/.test(String(pin))) throw new Error('The PIN must be 4 to 8 digits.');
  sheet_(TAB.USERS).getRange(u.row, 3).setValue(hashPin_(String(pin)));
  return true;
}

/* ---------------- Boot data ---------------- */

/** Everything the page needs after login: who you are, settings, SKUs, warehouses and the open ROs. */
/**
 * ROs marked Delivered leave the month tab (quantities and RO heading; the RO Log keeps them, "Removed From Tab" =
 * when): the whole RO once Blinkit's stock (daily Inventory, Formula Sheet) shows any of its SKUs was added
 * (grnSeen_) and at least 1 day has passed since the delivery day, and at the latest 2 days after it. Right after, the month tabs are tidied (RO columns move
 * left, empty ones go). Runs when the planner is opened (at most every 30 minutes) and from cleanupDeliveredROs.
 */
function cleanupDelivered_(logRows) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const all = logRows || readLog_();
  try { recordStockHistory_(all); } catch (e) { /* the GRN check works without it */ }
  // Lines marked Delivered (last 7 days, log-only ones too) without a stock reading from before the delivery day
  // — none, or one with no stock date / one dated the delivery day or later (marked late, or the GRN was already in
  // that day's stock): one from the stock history (a day before delivery), else from the month tab's own daily stock
  // columns (up to the day before delivery). A base already there is replaced only by a lower reading (one
  // taken after the GRN is higher than the stock before it), so a right one is never undone.
  const weekAgo = Date.now() - 8 * 864e5;
  try {
    const miss = all.filter(r => r.status === 'Delivered' && r.deliveredOn instanceof Date && !r.removedAt && r.deliveredOn.getTime() >= weekAgo &&
      (r.grnBase == null || !r.grnBaseDate || r.grnBaseDate >= ymd_(r.deliveredOn)));
    const hist = miss.length ? stockHistory_() : {}, logSh = miss.length ? ensureLog_() : null;
    miss.forEach(r => {
      const h = (hist[whLoose_(r.wh) + '|' + Number(r.item)] || []).filter(x => x.date < ymd_(r.deliveredOn)).pop()
        || tabStockOn_(r, addDaysYmd_(ymd_(r.deliveredOn), -1)); // else the month tab's own daily stock columns
      if (!h) return;
      r.grnBase = r.grnBase == null ? h.stock : Math.min(r.grnBase, h.stock); r.grnBaseDate = h.date;
      logSh.getRange(r.row, L['GRN Base'] + 1).setValue(r.grnBase);
      logSh.getRange(r.row, L['GRN Base Date'] + 1).setValue(parseDate_(h.date));
    });
  } catch (e) { /* checked again next time */ }
  const delivered = all.filter(r => r.status === 'Delivered' && r.deliveredOn instanceof Date && !r.removedAt && r.refs.length);
  if (!delivered.length) return 0;
  // An RO leaves as soon as Blinkit's stock shows any of its SKUs arrived (GRN), else 2 days after its delivery day.
  const roKey = r => r.merged ? 'M' + r.merged + whNorm_(r.wh) : r.roNo ? 'N' + r.roNo + whNorm_(r.wh) : 'B' + r.batch;
  const grn = {};
  let inv = null;
  try { inv = invNow_(); } catch (e) { inv = null; }
  if (inv && inv.stockDate) delivered.forEach(r => { if (grnSeen_(r, inv)) grn[roKey(r)] = 1; });
  // Whole days since the delivery day (the stored time of day — e.g. 12:00 — does not count).
  const ymdToday = ymd_(today), p = s => { const a = s.split('-'); return Date.UTC(+a[0], +a[1] - 1, +a[2]); };
  const due = delivered.filter(r => {
    const days = Math.round((p(ymdToday) - p(ymd_(r.deliveredOn))) / 864e5);
    return (grn[roKey(r)] && days >= DELIVERED_MIN_DAYS) || days >= DELIVERED_KEEP_DAYS;
  });
  if (!due.length) return 0;
  const log = ensureLog_(), now = new Date(), cols = {};
  due.forEach(r => {
    r.refs.forEach(ref => {
      const sh = SpreadsheetApp.getActive().getSheetByName(ref.t);
      if (!sh) return;
      adjustCell_(sh, r.wh, r.group, r.item, r.sku, ref.c, -r.qty);
      cols[ref.t + '|' + r.wh + '|' + r.group + '|' + ref.c] = { sh: sh, wh: r.wh, group: r.group, c: ref.c };
    });
    log.getRange(r.row, L['Removed From Tab'] + 1).setValue(now);
  });
  clearEmptyHeads_(cols);
  tidyAfterRemoval_();
  return due.length;
}
/** A column left without quantities in its block also loses its RO heading. cols: { any key: { sh, wh, group, c } }. */
function clearEmptyHeads_(cols) {
  Object.keys(cols).forEach(k => {
    const x = cols[k], ci = roCols_(x.sh).indexOf(x.c), v = tabValues_(x.sh), b = blockFor_(v, x.wh, x.group);
    if (!b || ci < 0) return;
    const c = FIRST_RO_COL - 1 + ci;
    const empty = Object.keys(b.items).every(it => { const val = v[b.items[it]][c]; return val === '' || val === null || Number(val) === 0; });
    if (empty) { x.sh.getRange(b.headRow + 1, c + 1).clearContent(); v[b.headRow][c] = ''; }
  });
}
/**
 * After an RO left a month tab (delivered or cancelled): the tidy-up is due. It is only noted here (saves stay quick,
 * several in a row are tidied once); the page runs it right after its saves (tidyPending), and so do the opening and
 * the triggers.
 */
function tidyAfterRemoval_() {
  PropertiesService.getScriptProperties().setProperty('TIDY_PENDING', '1');
}
/** The tidy-up when one is due (an RO left a month tab). Call with the script lock held. */
function runPendingTidy_() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TIDY_PENDING')) return null;
  props.deleteProperty('TIDY_PENDING');
  try { return compactMonthTabs_(); } catch (e) { props.setProperty('TIDY_PENDING', '1'); return null; }
}
/** From the page, after its saves are done: the tidy-up if an RO left a month tab. */
function tidyPending(token) {
  auth_(token);
  if (!PropertiesService.getScriptProperties().getProperty('TIDY_PENDING')) return null;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return null; // busy: the next opening tries again
  try { return runPendingTidy_(); } finally { lock.releaseLock(); }
}
/**
 * Blinkit's stock now (Formula Sheet, filled by the daily Inventory upload): { stockDate, by: { 'wh|item': { stock,
 * s7, s15, s30 } } }. Its "generated at" date counts the stock of the day before (the stock date).
 */
let INV_NOW_ = undefined; // read once per run
function invNow_() {
  if (INV_NOW_ !== undefined) return INV_NOW_;
  return (INV_NOW_ = invNowRead_());
}
function invNowRead_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(FORMULA_SHEET);
  if (!sh || sh.getLastRow() < 3) return null;
  const v = sh.getRange(1, FORMULA_FIRST_COL, sh.getLastRow(), FORMULA_COLS).getValues();
  const g = String(v[0][0] || '').match(/generated at\s+(\d{4}-\d{2}-\d{2})/i);
  if (!g) return null;
  let h = -1;
  for (let i = 0; i < Math.min(10, v.length); i++) if (v[i].indexOf('Item ID') >= 0 && v[i].indexOf('Total sellable') >= 0) { h = i; break; }
  if (h < 0) return null;
  const col = n => v[h].indexOf(n), ci = col('Item ID'), cw = col('Warehouse Facility Name'), cs = col('Total sellable');
  const c7 = col('Last 7 days'), c15 = col('Last 15 days'), c30 = col('Last 30 days'), by = {};
  for (let i = h + 1; i < v.length; i++) {
    const it = Number(v[i][ci]); if (!it) continue;
    const k = whLoose_(v[i][cw]) + '|' + it, x = by[k] = by[k] || { stock: 0, s7: 0, s15: 0, s30: 0 };
    x.stock += Number(v[i][cs]) || 0;
    if (c7 >= 0) x.s7 += Number(v[i][c7]) || 0; if (c15 >= 0) x.s15 += Number(v[i][c15]) || 0; if (c30 >= 0) x.s30 += Number(v[i][c30]) || 0;
  }
  return { stockDate: addDaysYmd_(g[1], -1), by: by };
}
/**
 * The GRN base for an RO marked Delivered: Blinkit's stock per warehouse | item from BEFORE its delivery day —
 * { key: { stock, date } }, from, in turn: the Formula Sheet now (when its stock date is before the delivery day), the
 * stock history (latest day before it), the last plan's (Dashboard snapshot). A reading dated the delivery day itself
 * is not used: Blinkit can take the goods in that same day (e.g. Kolkata K6, RO 48287510111030: delivered 21 Dec,
 * stock dated 21 Dec already 387 with the 300 sent, 101 on 20 Dec). A key with none: the stock can't confirm it
 * (5-day fallback).
 */
function grnBases_(deliveredOn, keys) {
  const dOn = ymd_(deliveredOn instanceof Date ? deliveredOn : new Date()), by = {};
  const inv = invNow_();
  if (inv && inv.stockDate && inv.stockDate < dOn) Object.keys(inv.by).forEach(k => { by[k] = { stock: inv.by[k].stock, date: inv.stockDate }; });
  const hist = stockHistory_(), want = (keys || []).filter(k => !by[k]);
  want.forEach(k => { const h = (hist[k] || []).filter(x => x.date < dOn).pop(); if (h) by[k] = { stock: h.stock, date: h.date }; });
  if (want.some(k => !by[k])) {
    const meta = snapshotMeta_(), g = meta && String(meta.inventoryAt || '').match(/(\d{4}-\d{2}-\d{2})/), sd = g ? addDaysYmd_(g[1], -1) : '';
    if (sd && sd < dOn) {
      const sh = SpreadsheetApp.getActive().getSheetByName(TAB.SNAP);
      if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, SNAP_HEAD.length).getValues().forEach(r => {
        const k = whLoose_(r[0]) + '|' + Number(r[1]);
        if (!by[k] && r[10] !== '' && r[10] != null) by[k] = { stock: Number(r[10]) || 0, date: sd }; // Has = Blinkit stock
      });
    }
  }
  return by;
}
/**
 * The daily stock a month tab itself keeps for the RO line's warehouse block + item (the columns after the RO ones,
 * a stock date in row 1 or 2): the latest day on or before ymd with a number — { stock, date } or null.
 */
let TAB_FULL_ = {};
function tabStockOn_(r, ymd) {
  const parse = x => {
    if (x instanceof Date && !isNaN(x)) return fmtDate_(x);
    const m = String(x || '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : '';
  };
  // The RO's own tabs, else (log-only lines) the month tab of that day, then the next month's (it starts a few days back).
  const names = r.refs.map(x => x.t), d = r.deliveredOn instanceof Date ? r.deliveredOn : null;
  if (d) [0, 1].forEach(m => { const t = monthTabFor_(new Date(d.getFullYear(), d.getMonth() + m, 1)); if (t && names.indexOf(t.name) < 0) names.push(t.name); });
  for (let n = 0; n < names.length; n++) {
    const sh = SpreadsheetApp.getActive().getSheetByName(names[n]); if (!sh) continue;
    const k = sh.getName();
    const v = TAB_FULL_[k] || (TAB_FULL_[k] = sh.getRange(1, 1, Math.max(2, sh.getLastRow()), Math.max(1, sh.getLastColumn())).getValues());
    const b = blockFor_(v, r.wh, r.group), i = b ? b.items[r.item] : undefined; if (i === undefined) continue;
    let best = null;
    for (let c = FIRST_RO_COL - 1 + roColCount_(sh); c < v[0].length; c++) {
      const d = parse(v[0][c]) || parse(v[1] && v[1][c]), x = v[i][c];
      if (!d || d > ymd || x === '' || x == null || isNaN(Number(x))) continue;
      if (!best || d > best.date) best = { stock: Number(x), date: d };
    }
    if (best) return best;
  }
  return null;
}
/* ---- Blinkit stock history: the SKUs of open and delivered ROs, one reading per Inventory day, kept 21 days ---- */
const TAB_STOCK_HIST = 'Planner Stock History';
const STOCK_HIST_HEAD = ['Stock Date', 'Warehouse', 'Item ID', 'Stock'];
let STOCK_HIST_ = null;
/** { 'wh|item': [{ date, stock }] } oldest first. */
function stockHistory_() {
  if (STOCK_HIST_) return STOCK_HIST_;
  const out = {}, sh = SpreadsheetApp.getActive().getSheetByName(TAB_STOCK_HIST);
  if (sh && sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(r => {
    const d = r[0] instanceof Date ? fmtDate_(r[0]) : String(r[0] || '').slice(0, 10); if (!d) return;
    (out[String(r[1]) + '|' + Number(r[2])] = out[String(r[1]) + '|' + Number(r[2])] || []).push({ date: d, stock: Number(r[3]) || 0 });
  });
  Object.keys(out).forEach(k => out[k].sort((a, b) => a.date < b.date ? -1 : 1));
  return (STOCK_HIST_ = out);
}
/** The stock date of the Formula Sheet now (its row 1 only), or ''. */
function formulaStockDate_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(FORMULA_SHEET); if (!sh) return '';
  const g = String(sh.getRange(1, FORMULA_FIRST_COL).getValue() || '').match(/generated at\s+(\d{4}-\d{2}-\d{2})/i);
  return g ? addDaysYmd_(g[1], -1) : '';
}
/** Once per new Inventory day: the stock of every SKU on an open or delivered (not yet removed) RO is noted. */
function recordStockHistory_(logRows) {
  const props = PropertiesService.getScriptProperties(), sd = formulaStockDate_();
  if (!sd || props.getProperty('STOCK_HIST_LAST') === sd) return 0;
  const inv = invNow_(); if (!inv || inv.stockDate !== sd) return 0;
  const keys = {};
  logRows.forEach(r => {
    if (r.removedAt instanceof Date || !r.refs.length) return;
    if (OPEN_STATUSES.indexOf(r.status) < 0 && r.status !== 'Delivered') return;
    keys[whLoose_(r.wh) + '|' + Number(r.item)] = 1;
  });
  const rows = Object.keys(keys).filter(k => inv.by[k]).map(k => { const i = k.lastIndexOf('|'); return [parseDate_(sd), k.slice(0, i), Number(k.slice(i + 1)), inv.by[k].stock]; });
  const sh = ensureSheet_(TAB_STOCK_HIST, STOCK_HIST_HEAD);
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, 4).setValues(rows);
  // Kept 21 days (rows are added in date order: the old ones are at the top).
  const cut = addDaysYmd_(sd, -21), n = sh.getLastRow() - 1;
  if (n > 0) {
    const d = sh.getRange(2, 1, n, 1).getValues();
    let old = 0; while (old < d.length && (d[old][0] instanceof Date ? fmtDate_(d[old][0]) : String(d[old][0]).slice(0, 10)) < cut) old++;
    if (old) sh.deleteRows(2, old);
  }
  props.setProperty('STOCK_HIST_LAST', sd);
  STOCK_HIST_ = null;
  return rows.length;
}
/**
 * Did Blinkit's stock take in this delivered line? Only with an Inventory whose stock date is on or after the
 * delivery day, and the stock saved when it was marked Delivered (GRN base): the stock now is compared with what it
 * would be without the delivery (base − sold per day × days since) — above that by at least half of what was sent
 * means the goods were added.
 */
function grnSeen_(r, inv) {
  if (r.grnBase == null) return false;
  const dOn = ymd_(r.deliveredOn);
  if (inv.stockDate < dOn) return false;
  const x = inv.by[whLoose_(r.wh) + '|' + Number(r.item)]; if (!x) return false;
  const sent = r.shippedQty != null ? Number(r.shippedQty) : Math.max(0, r.qty - shortOf_(r));
  if (!(sent > 0)) return false;
  const rate = 0.5 * x.s7 / 7 + 0.3 * x.s15 / 15 + 0.2 * x.s30 / 30;
  const p = s => { const a = s.split('-'); return Date.UTC(+a[0], +a[1] - 1, +a[2]); };
  // Sales since the base's own stock date (older lines without one: the day before delivery).
  const days = Math.max(0, Math.round((p(inv.stockDate) - p(r.grnBaseDate || addDaysYmd_(dOn, -1))) / 864e5));
  return x.stock > r.grnBase - rate * days + 0.5 * sent;
}

/** For a time-driven trigger (Apps Script → Triggers → cleanupDeliveredROs, daily). */
function cleanupDeliveredROs() {
  if (maintenance_()) return null; // paused during Maintenance
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const n = cleanupDelivered_();
    try { if (!maybeDailyTidy_()) runPendingTidy_(); } catch (e) { /* tried again next time */ }
    return n;
  } finally { lock.releaseLock(); }
}

const TIDY_HOUR = 10; // the month tabs are tidied once a day, from 10 AM (sheet's time zone)
/**
 * The daily tidy-up: once a day, at or after 10 AM — run by the dailyTidy trigger (Apps Script → Triggers →
 * dailyTidy, Day timer, 10am to 11am), or else by the first opening of the planner after 10 AM.
 */
function maybeDailyTidy_() {
  const props = PropertiesService.getScriptProperties(), now = new Date();
  const day = ymd_(now), hour = Number(Utilities.formatDate(now, tz_(), 'H'));
  if (hour < TIDY_HOUR || props.getProperty('TIDY_DAY') === day) return null;
  props.setProperty('TIDY_DAY', day);
  return compactMonthTabs_();
}
/** From the page, in the background after it opened: the daily tidy if it is due (after 10 AM, not done today). */
function tidyIfDue(token) {
  auth_(token);
  if (maintenance_()) return null; // paused during Maintenance
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return null; // busy: the next opening tries again
  try { return maybeDailyTidy_() || runPendingTidy_(); } finally { lock.releaseLock(); }
}
/** For a time-driven trigger: Apps Script → Triggers → dailyTidy, Day timer, 10am to 11am. */
function dailyTidy() {
  if (maintenance_()) return null; // paused during Maintenance
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try { return maybeDailyTidy_(); } finally { lock.releaseLock(); }
}

/** Settings → "Tidy month tabs now" (Admin): the same tidy-up at once. */
function compactMonthTabs(token) {
  auth_(token, 'Admin');
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try { return compactMonthTabs_(); } finally { lock.releaseLock(); }
}

/**
 * Tidies the current and the previous month tab (any tab still holding open ROs is one of these):
 *  1. In every warehouse block (TBI / TBO / TBG), RO columns move left into empty RO columns before them, in order,
 *     with their quantities, heading, red "not sent" marks and notes; the RO Log follows (Month Tab / Tab Refs).
 *  2. RO columns added by the planner (from I on) that are then empty in every block are deleted, so the tab
 *     doesn't keep growing; D–H always stay. The daily updater's "Undo Last Upload" letters move along.
 * Returns { tab: { moved, deleted } } for the tabs that changed.
 */
function compactMonthTabs_() {
  const now = new Date(), out = {};
  const keys = [now.getFullYear() * 12 + now.getMonth(), now.getFullYear() * 12 + now.getMonth() - 1];
  monthTabs_().filter(x => keys.indexOf(x.key) >= 0 && !isFrozen_(x.name)).forEach(x => {
    const r = compactTab_(x.sheet);
    try { r.rowsFixed = repairItemRows_(x.sheet); } catch (e) { r.rowsFixed = 0; }
    if (r.moved || r.deleted || r.rowsFixed || r.cleaned) out[x.name] = r;
  });
  return out;
}

function compactTab_(sh) {
  const name = sh.getName();
  delete TABV_[name]; delete RO_N_[name];
  const n = roColCount_(sh), v = readBlockValues_(sh);
  const filled = x => x !== '' && x !== null && x !== undefined;
  const all = readLog_();
  // Every warehouse block and, per block, which RO columns hold an RO (any quantity; a heading alone is left over).
  const blocks = [];
  v.forEach((row, i) => {
    const a = typeof row[0] === 'string' ? row[0].trim() : '', m = a.match(BLOCK_RE);
    if (!m) return;
    const b = findBlock_(v, m[1].trim(), m[2]);
    if (!b || b.start !== i) return;
    b.wh = m[1].trim(); b.group = m[2];
    b.itemRows = Object.keys(b.items).map(it => b.items[it]).filter((x, k, arr) => arr.indexOf(x) === k).sort((p, q) => p - q);
    b.rows = [b.headRow].concat(b.itemRows.filter(x => x !== b.headRow)).sort((p, q) => p - q);
    b.used = [];
    for (let k = 0; k < n; k++) b.used.push(b.itemRows.some(rr => filled(v[rr][FIRST_RO_COL - 1 + k])));
    blocks.push(b);
  });
  // When each RO column's RO was made: its RO Log lines' RO date (then when they were saved); else the date in its
  // heading ("RO 21 NOV"); else it keeps its place after the dated ones.
  const when = {};
  const live = r => r.status !== 'Cancelled' && !r.removedAt; // lines whose quantities are in the tab
  all.forEach(r => r.refs.forEach(ref => {
    if (ref.t !== name || !(r.roDate instanceof Date) || !live(r)) return;
    const b = blockFor_(v, r.wh, r.group); if (!b) return;
    const k = b.start + '|' + ref.c, d = r.roDate.getTime(), c = r.createdAt instanceof Date ? r.createdAt.getTime() : 0;
    if (!when[k] || d < when[k].d || (d === when[k].d && c < when[k].c)) when[k] = { d: d, c: c };
  }));
  const tabKey = (monthTabs_().filter(x => x.name === name)[0] || {}).key;
  const headDate = label => {
    const m = String(label || '').match(/^\s*RO\s+(\d{1,2})\s+([A-Za-z]{3})/i); if (!m) return null;
    const mi = MONTHS.findIndex(x => x.slice(0, 3).toLowerCase() === m[2].toLowerCase()); if (mi < 0) return null;
    let y = tabKey ? Math.floor(tabKey / 12) : new Date().getFullYear();
    if (tabKey && mi > tabKey % 12 + 1) y--; // e.g. a December RO carried into the January tab
    return new Date(y, mi, Number(m[1])).getTime();
  };
  const temp = [];   // the RO columns being re-placed are parked here (same rows) while their block is rewritten
  let tempSh = null;
  const remap = []; // { b: block, from: letter, to: letter }
  let moved = 0;
  blocks.forEach(b => {
    const usedCols = [];
    for (let k = 0; k < n; k++) if (b.used[k]) usedCols.push(k);
    const key = k => {
      const w = when[b.start + '|' + colLetter_(FIRST_RO_COL + k)];
      if (w) return [w.d, w.c, k];
      const hd = headDate(v[b.headRow][FIRST_RO_COL - 1 + k]);
      return [hd == null ? Infinity : hd, 0, k];
    };
    const order = usedCols.slice().sort((p, q) => { const a = key(p), c = key(q); return a[0] - c[0] || a[1] - c[1] || a[2] - c[2]; });
    const inPlace = order.every((k, p) => k === p);
    // Leftovers: a heading (or note / colour) in a column with no quantities in this block.
    const leftovers = [];
    for (let k = order.length; k < n; k++) if (filled(v[b.headRow][FIRST_RO_COL - 1 + k])) leftovers.push(k);
    if (inPlace && !leftovers.length) return;
    if (!inPlace) {
      if (!tempSh) tempSh = tempSheet_();
      const runs = runsOf_(b.rows);
      // 1. Park every RO column of the block (values, formats, notes) in the temp sheet, in the new order.
      order.forEach((k, p) => runs.forEach(run => {
        sh.getRange(run[0] + 1, FIRST_RO_COL + k, run.length, 1).copyTo(tempSh.getRange(run[0] + 1, p + 1, run.length, 1));
        const notes = sh.getRange(run[0] + 1, FIRST_RO_COL + k, run.length, 1).getNotes();
        tempSh.getRange(run[0] + 1, p + 1, run.length, 1).setNotes(notes);
      }));
      // 2. Empty the block's RO cells, 3. bring them back left to right: earliest RO first.
      clearRoCells_(sh, b, 0, n);
      order.forEach((k, p) => runs.forEach(run => {
        const src = tempSh.getRange(run[0] + 1, p + 1, run.length, 1), dst = sh.getRange(run[0] + 1, FIRST_RO_COL + p, run.length, 1);
        src.copyTo(dst); dst.setNotes(src.getNotes());
      }));
      tempSh.getRange(1, 1, tempSh.getMaxRows(), Math.max(1, order.length)).clearNote();
      tempSh.clear();
      order.forEach((k, p) => {
        if (k !== p) { remap.push({ b: b, from: colLetter_(FIRST_RO_COL + k), to: colLetter_(FIRST_RO_COL + p) }); moved++; }
      });
      for (let k = 0; k < n; k++) b.used[k] = k < order.length;
    } else {
      leftovers.forEach(k => clearRoCells_(sh, b, k, 1));
    }
    temp.push(b);
  });
  if (remap.length) {
    // The RO Log follows: a line's reference to this tab moves when its block's column moved (all at once).
    const log = ensureLog_();
    readLog_().forEach(r => {
      if (!live(r)) return; // a cancelled / delivered-and-removed line no longer owns a column
      let ch = false;
      r.refs.forEach(ref => {
        if (ref.t !== name) return;
        const b = blockFor_(v, r.wh, r.group);
        const mv = b && remap.filter(x => x.b.start === b.start && x.from === ref.c)[0];
        if (mv) { ref.c = mv.to; ch = true; }
      });
      if (!ch) return;
      log.getRange(r.row, L['Month Tab'] + 1).setValue(refsText_(r.refs));
      log.getRange(r.row, L['Tab Refs'] + 1).setValue(JSON.stringify(r.refs));
    });
  }
  // Added RO columns (beyond D–H) empty in every block: deleted from the right end of the RO columns.
  const isMark = x => String(x || '').indexOf(RO_COL_NOTE) === 0;
  const base = n - sh.getRange(1, FIRST_RO_COL, 1, n).getNotes()[0].filter(isMark).length; // the tab's own RO columns (D–H, or fewer)
  const keep = Math.max(base, blocks.reduce((mx, b) => Math.max(mx, b.used.lastIndexOf(true) + 1), 0));
  let deleted = 0;
  for (let k = n - 1; k >= keep; k--) {
    const col = FIRST_RO_COL + k;
    sh.deleteColumn(col);
    deleted++;
    shiftUndoMeta_(name, col);
  }
  if (deleted) {
    // Row 1 marks the added columns: keep exactly (RO columns − the tab's own) marks.
    const notes = sh.getRange(1, FIRST_RO_COL, 1, keep).getNotes()[0];
    let marks = notes.filter(x => String(x || '').indexOf(RO_COL_NOTE) === 0).length;
    for (let k = keep - 1; k >= 0 && marks > keep - base; k--) {
      if (String(notes[k] || '').indexOf(RO_COL_NOTE) === 0) { sh.getRange(1, FIRST_RO_COL + k).clearNote(); marks--; }
    }
    for (let k = keep - 1; k >= base && marks < keep - base; k--) { // (a mark removed by hand: put one back)
      if (String(notes[k] || '').indexOf(RO_COL_NOTE) !== 0) { sh.getRange(1, FIRST_RO_COL + k).setNote(RO_COL_NOTE); marks++; }
    }
  }
  delete TABV_[name];
  if (deleted) RO_N_[name] = keep; else delete RO_N_[name];
  return { moved: moved, deleted: deleted, cleaned: temp.length };
}

/**
 * Empties RO columns k0 … k0+cnt−1 of a block: item cells lose their value, note and formatting; the heading cell
 * loses its value, note and font colour / bold (the heading row keeps its own background and borders).
 */
function clearRoCells_(sh, b, k0, cnt) {
  runsOf_(b.itemRows).forEach(run => {
    const r = sh.getRange(run[0] + 1, FIRST_RO_COL + k0, run.length, cnt);
    r.clearContent(); r.clearNote(); r.clearFormat();
  });
  const h = sh.getRange(b.headRow + 1, FIRST_RO_COL + k0, 1, cnt);
  h.clearContent(); h.clearNote(); h.setFontColor(null).setFontWeight(null);
}

/** A hidden scratch tab where RO columns are parked while a block is rewritten (emptied after each use). */
function tempSheet_() {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName('_PlannerTemp');
  if (!sh) { sh = ss.insertSheet('_PlannerTemp', ss.getSheets().length); try { sh.hideSheet(); } catch (e) { /* shown is fine too */ } }
  return sh;
}

/** Sorted row numbers → runs of consecutive rows. */
function runsOf_(rows) {
  const out = [];
  rows.forEach(r => { const last = out[out.length - 1]; if (last && r === last[last.length - 1] + 1) last.push(r); else out.push([r]); });
  return out;
}

/** A column of this tab was deleted: the daily updater's remembered Undo columns right of it move one left. */
function shiftUndoMeta_(name, col) {
  try {
    const dp = PropertiesService.getDocumentProperties(), raw = dp.getProperty('BLINKIT_UNDO_META');
    if (!raw) return;
    const um = JSON.parse(raw);
    if (!um || um.mainSheetName !== name) return;
    ['sourceCol', 'targetCol'].forEach(k => { if (um[k] && colNumber_(um[k]) > col) um[k] = colLetter_(colNumber_(um[k]) - 1); });
    dp.setProperty('BLINKIT_UNDO_META', JSON.stringify(um));
  } catch (e) { /* the column is deleted either way */ }
}

function getBoot(token) {
  const u = auth_(token);
  const cache = CacheService.getScriptCache();
  // Keyed by the Formula Sheet's stock date: the first opening after a new Inventory upload always checks delivered
  // ROs again (before, a check from up to 30 minutes earlier, on the old stock, held it back). Right after, the tidy
  // runs too (the daily one if due, else the one a removal left pending), so a delivered RO leaves the month tab and
  // its column closes up in the same opening.
  const delivKey = 'deliv_clean_' + formulaStockDate_(), maint = maintenance_();
  if (!maint && !cache.get(delivKey)) { // (paused during Maintenance)
    cache.put(delivKey, '1', 1800);
    try {
      const lock = LockService.getScriptLock(); lock.waitLock(30000);
      try {
        cleanupDelivered_();
        try { if (!maybeDailyTidy_()) runPendingTidy_(); } catch (e) { /* the page's tidyIfDue tries again */ }
      } finally { lock.releaseLock(); }
    } catch (e) { /* never blocks opening the planner */ }
  }
  const tabs = monthTabs_(), latest = tabs[0], bootLog = readLog_();
  return {
    user: { id: u.id, name: u.name, role: u.role },
    version: SERVER_VERSION,
    maintenance: maint, // on: only Super Admins get this far
    settings: getSettings_(),
    skus: getSkus_(),
    groups: GROUP_NAMES,
    warehouses: latest ? blockWarehouses_(latest.sheet) : [],
    months: tabs.slice(0, 6).map(t => t.name),
    thisMonthTab: !!monthTabFor_(new Date()), // Settings → Start new month offers this month until its tab exists
    frozenTabs: frozenTabs_(),
    openROs: openROsOf_(bootLog),
    delivered: recentDeliveredOf_(bootLog),
    shipLinked: !!PropertiesService.getScriptProperties().getProperty('SHIP_SHEET_ID'), // Shipped = found there
    snapshot: snapshotMeta_(),
    manual: manualPlans_(),
  };
}

function blockWarehouses_(sh) {
  const out = [];
  sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 1).getValues().forEach(r => {
    const a = typeof r[0] === 'string' ? r[0].trim() : '';
    const m = a.match(BLOCK_RE);
    if (m && out.indexOf(m[1].trim()) < 0) out.push(m[1].trim());
  });
  return out;
}

/* ---------------- Inventory from "Formula Sheet" ---------------- */

/**
 * The Blinkit Inventory download that the daily inventory updater pasted into "Formula Sheet" (C:AC), as rows,
 * the same as reading the downloaded file itself. Saves uploading the Inventory file a second time.
 */
function getSheetInventory(token) {
  auth_(token);
  const sh = SpreadsheetApp.getActive().getSheetByName(FORMULA_SHEET);
  if (!sh) throw new Error('There is no "' + FORMULA_SHEET + '" tab. Upload the Inventory file instead.');
  const last = sh.getLastRow();
  if (last < 4) throw new Error('"' + FORMULA_SHEET + '" is empty. Run 📦 Blinkit Inventory → Upload Today\'s Inventory in the sheet first.');
  const v = sh.getRange(1, FORMULA_FIRST_COL, last, FORMULA_COLS).getValues();
  let width = 0;
  v.forEach(r => { for (let c = r.length - 1; c >= width; c--) if (r[c] !== '' && r[c] !== null) { width = c + 1; break; } });
  return v.map(r => r.slice(0, width).map(x => (x instanceof Date ? fmtDate_(x) : x)));
}

/* ---------------- Snapshot (for the dashboard) ---------------- */

/** Saves the newest plan's per warehouse × item figures, and the names / new items for the SKU list. */
function saveSnapshot(token, rows, meta) {
  const u = auth_(token, 'Planner');
  if (!Array.isArray(rows)) throw new Error('No data.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = ensureSheet_(TAB.SNAP, SNAP_HEAD); // adds the Has / Planned headings to an existing tab
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, SNAP_HEAD.length).clearContent();
    const vals = rows.slice(0, 5000).map(r => SNAP_HEAD.map((h, i) => (r[i] === null || r[i] === undefined ? '' : r[i])));
    if (vals.length) sh.getRange(2, 1, vals.length, SNAP_HEAD.length).setValues(vals);
    PropertiesService.getScriptProperties().setProperty('snap_meta', JSON.stringify({
      at: Date.now(), by: u.name || u.id, inventoryAt: String((meta && meta.inventoryAt) || ''),
      bulkAt: (meta && meta.bulkAt) || null, units: (meta && meta.units) || 0, lines: (meta && meta.lines) || 0,
    }));
    // Item names and new items for the SKU list.
    const skuSh = sheet_(TAB.SKUS);
    const skus = skuSh.getLastRow() > 1 ? skuSh.getRange(2, 1, skuSh.getLastRow() - 1, 3).getValues() : [];
    const at = {};
    skus.forEach((r, i) => { at[String(r[0])] = i; });
    const names = {};
    ((meta && meta.items) || []).forEach(it => { names[String(it.item)] = it; });
    Object.keys(names).forEach(id => {
      const it = names[id];
      if (at[id] === undefined) {
        skuSh.appendRow([Number(id), '', it.name || '', '', '', 'Yes']);
      } else if (!skus[at[id]][2] && it.name) {
        skuSh.getRange(at[id] + 2, 3).setValue(it.name);
      }
    });
  } finally {
    lock.releaseLock();
  }
  return snapshotMeta_();
}

function snapshotMeta_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('snap_meta') || 'null'); } catch (e) { return null; }
}

function getDashboard(token) {
  auth_(token);
  const sh = sheet_(TAB.SNAP);
  const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, SNAP_HEAD.length).getValues() : [];
  const all = readLog_();
  return {
    meta: snapshotMeta_(),
    rows: rows.map(r => r.map(v => (v instanceof Date ? fmtDate_(v) : v))),
    openROs: openROsOf_(all),
    // ROs delivered in the last 45 days: shown on their delivery day in the calendar, and moved from Planned to Has
    // on the Dashboard when they were marked delivered after the last plan.
    delivered: recentDeliveredOf_(all),
    // Swiggy / Zepto: their POs (from their tabs) and the last stock / sales read (for the Dashboard and calendar).
    qc: qcData_(),
    manual: manualPlans_(),
  };
}

/* ---------------- Manual plans (a new platform, planned by hand) ---------------- */
/*
 * New Plan → ➕ Manual plan: products planned by hand for a platform other than Blinkit / Swiggy / Zepto (any name).
 * One row per SKU in the "Planner Manual Plans" tab; the rows of one plan share its Plan ID. Status: Planned →
 * Shipped (Shipped On) → Delivered (Delivered On); deleting removes its rows. The page shows them in the Calendar,
 * Projections (platform "Manual"), RO Log (chip "Manual"), Ask and the 🔔.
 */
const TAB_MANUAL = 'Planner Manual Plans';
const MANUAL_HEAD = ['Plan ID', 'Platform', 'Warehouse', 'Ref No.', 'SKU', 'Item ID', 'Qty', 'Dispatch Date', 'Appointment Date',
  'Status', 'Shipped On', 'Delivered On', 'Notes', 'Created By', 'Created At', 'Updated By', 'Updated At'];
function manualSheet_() { return ensureSheet_(TAB_MANUAL, MANUAL_HEAD); }
/** Plans not delivered, and delivered ones of the last 45 days. */
function manualPlans_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB_MANUAL);
  if (!sh || sh.getLastRow() < 2) return [];
  const since = addDaysYmd_(ymd_(new Date()), -45);
  return sh.getRange(2, 1, sh.getLastRow() - 1, MANUAL_HEAD.length).getValues().map(r => ({
    id: String(r[0]), platform: String(r[1]), wh: String(r[2]), no: String(r[3]), sku: String(r[4]), item: Number(r[5]) || 0, qty: Number(r[6]) || 0,
    dispatch: fmtDate_(r[7]), appt: fmtDate_(r[8]), status: String(r[9] || 'Planned'), shippedOn: fmtDate_(r[10]), deliveredOn: fmtDate_(r[11]),
    notes: String(r[12] || ''), createdBy: String(r[13] || ''), createdAt: fmtDate_(r[14])
  })).filter(x => x.id && x.qty > 0 && !(x.status === 'Delivered' && x.deliveredOn && x.deliveredOn < since));
}
function saveManualPlan(token, plan) {
  const u = auth_(token, 'Planner');
  plan = plan || {};
  const platform = String(plan.platform || '').trim(), lines = (plan.lines || []).filter(l => String(l.sku || '').trim() && Number(l.qty) > 0);
  if (!platform) throw new Error('Enter the platform name.');
  if (/^(blinkit|swiggy|zepto)$/i.test(platform)) throw new Error(platform + ' has its own plan (New Plan / its tab); a manual plan is for another platform.');
  if (!lines.length) throw new Error('Add at least one SKU with a quantity.');
  if (!plan.dispatch && !plan.appt) throw new Error('Enter the dispatch date or the appointment.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = manualSheet_(), now = new Date(), id = 'MP-' + Utilities.formatDate(now, tz_(), 'yyMMdd-HHmmss') + '-' + Utilities.getUuid().slice(0, 3);
    const rows = lines.map(l => [id, platform, String(plan.wh || '').trim(), String(plan.no || '').trim(), String(l.sku).trim(), Number(l.item) || '',
      Math.round(Number(l.qty)), parseDate_(plan.dispatch) || '', parseDate_(plan.appt) || '', 'Planned', '', '', String(plan.notes || ''),
      u.name || u.id, now, '', '']);
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, MANUAL_HEAD.length).setValues(rows);
    return { id: id, manual: manualPlans_() };
  } finally { lock.releaseLock(); }
}
/** ch: { status, shippedOn, deliveredOn, dispatch, appt } — only the fields given change. */
function updateManualPlan(token, id, ch) {
  const u = auth_(token, 'Planner');
  ch = ch || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = manualSheet_(), n = sh.getLastRow() - 1;
    if (n < 1) throw new Error('Plan ' + id + ' not found.');
    const v = sh.getRange(2, 1, n, MANUAL_HEAD.length).getValues();
    let hit = 0;
    v.forEach(r => {
      if (String(r[0]) !== String(id)) return;
      hit++;
      if (ch.status) r[9] = ['Planned', 'Shipped', 'Delivered'].indexOf(ch.status) >= 0 ? ch.status : r[9];
      if (ch.shippedOn !== undefined) r[10] = parseDate_(ch.shippedOn) || '';
      if (ch.deliveredOn !== undefined) r[11] = parseDate_(ch.deliveredOn) || '';
      if (ch.dispatch !== undefined) r[7] = parseDate_(ch.dispatch) || '';
      if (ch.appt !== undefined) r[8] = parseDate_(ch.appt) || '';
      r[15] = u.name || u.id; r[16] = new Date();
    });
    if (!hit) throw new Error('Plan ' + id + ' not found.');
    sh.getRange(2, 1, n, MANUAL_HEAD.length).setValues(v);
    return manualPlans_();
  } finally { lock.releaseLock(); }
}
function deleteManualPlan(token, id) {
  auth_(token, 'Planner');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = manualSheet_();
    const ids = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues() : [];
    for (let i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === String(id)) sh.deleteRow(i + 2);
    return manualPlans_();
  } finally { lock.releaseLock(); }
}

/* ---------------- Swiggy / Zepto ---------------- */

/*
 * Swiggy and Zepto raise their own POs, so nothing is created here: the app reads their POs from the "Swiggy
 * Planning" and "Zepto" tabs (one column per PO: row 1 warehouse, 2 PO no., 3 release date, 4 shipping date,
 * 5 appointment date; from row 7 one row per SKU with its name in A and its Swiggy item code / Zepto SKU code in B)
 * and keeps the last stock / sales read from their report files (worked out in the page) in the "Planner QC Snapshot"
 * tab, so the Dashboard can show how many days each warehouse's stock lasts and which PO lines matter most.
 */
const QC_TABS = { swiggy: 'Swiggy Planning', zepto: 'Zepto' };
const QC_SNAP = 'Planner QC Snapshot';
const QC_SNAP_HEAD = ['Platform', 'Warehouse', 'Code', 'SKU', 'Daily Rate', 'Stock'];
// Sales history per day and city: a report uploaded later that repeats days already read replaces those days (no
// double counting) and adds the new ones. Kept for QC_SALES_KEEP days.
const QC_SALES = 'Planner QC Sales';
const QC_SALES_HEAD = ['Platform', 'Date', 'City', 'Code', 'Units'];
const QC_SALES_KEEP = 90;
// Swiggy / Zepto code → our SKU (as in Travalate Inventory): their codes differ from Blinkit's and new ones appear.
const QC_SKUS = 'Planner QC SKUs';
const QC_SKUS_HEAD = ['Platform', 'Code', 'Name', 'Our SKU'];

/** A tab by name, ignoring capitals and spaces at the ends ("Swiggy Planning " has a trailing space). */
function qcTab_(name) {
  const want = String(name).trim().toLowerCase();
  return SpreadsheetApp.getActive().getSheets().filter(s => s.getName().trim().toLowerCase() === want)[0] || null;
}
function qcDate_(v) {
  if (v instanceof Date) return fmtDate_(v);
  const s = String(v == null ? '' : v).trim();
  const m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/); // 28/12/2026, typed as text
  const d = m ? new Date(Number(m[3].length === 2 ? '20' + m[3] : m[3]), Number(m[2]) - 1, Number(m[1]), 12) : qcDayMonth_(s) || parseDate_(s);
  return d && !isNaN(d) ? fmtDate_(d) : '';
}
/** "9th jan", "21st Nov", "9 January 2027" typed as text. Without a year: the one that is nearest to today. */
function qcDayMonth_(s) {
  const m = s.match(/^(\d{1,2})\s*(?:st|nd|rd|th)?[\s\-]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:[\s\-,]+(\d{4}|\d{2}))?$/i);
  if (!m) return null;
  const mo = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[2].toLowerCase()) / 3, now = new Date(), y0 = now.getFullYear();
  const at = y => { const d = new Date(y, mo, Number(m[1]), 12); return d.getMonth() === mo ? d : null; }; // not 31 Feb
  if (m[3]) return at(Number(m[3].length === 2 ? '20' + m[3] : m[3]));
  return [y0 - 1, y0, y0 + 1].map(at).filter(d => d).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0] || null;
}
/*
 * A planned day (calendar → Move to, Plan → All → No date) is in the note of the PO number (row 2, "Dispatch planned yyyy-mm-dd") and
 * in the Shipping Date (row 4). While both are the same day, the PO is planned, not shipped, also once that day has come. Its real
 * date from the Shipment Manager (syncQcShipDates_), or one given by hand, takes the plan's place.
 */
const QC_PLAN_NOTE = 'Planned in the Planner, not shipped yet';
function qcPlanOf_(note) { const m = String(note || '').match(/Dispatch planned (\d{4}-\d{2}-\d{2})/); return m ? m[1] : ''; }
function qcNoPlan_(note) { return String(note || '').replace(/ · Dispatch planned \d{4}-\d{2}-\d{2}/g, '').replace(/^Dispatch planned \d{4}-\d{2}-\d{2}( · )?/, ''); }
/** The mark on a planned Shipping Date, for who reads the Sheet; somebody else's note there stays. */
function qcPlanMark_(cell, on) { const n = String(cell.getNote() || ''); if (on ? !n : n === QC_PLAN_NOTE) cell.setNote(on ? QC_PLAN_NOTE : ''); }
/** The PO is not planned any more: its note and the mark go. */
function qcPlanDone_(sh, col) {
  const c = sh.getRange(2, col), n = String(c.getNote() || '');
  if (qcPlanOf_(n)) c.setNote(qcNoPlan_(n));
  qcPlanMark_(sh.getRange(4, col), false);
}
/**
 * Whether a row of a Swiggy / Zepto tab is a SKU row: Swiggy's column B holds its item code (a number); Zepto's holds
 * its SKU code (a long id like 8df84582-b2d2-…) or, failing that, column E its material code (a number). Notes,
 * dates, PO numbers and a Total row below the SKU list are not SKU rows.
 */
function qcIsItem_(platform, a, b, e) {
  if (/^total\b/i.test(String(a).trim())) return false;
  if (platform === 'swiggy') return /^\d{3,10}$/.test(String(b).trim());
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(b).trim()) || (!String(b).trim() && /^\d{5,10}$/.test(String(e).trim()));
}
/** The POs in a Swiggy / Zepto tab: every column from F on with a PO number in row 2. */
function qcPOs_(platform) {
  const sh = qcTab_(QC_TABS[platform]);
  if (!sh) return { found: false, pos: [], items: [] };
  const v = sh.getDataRange().getValues();
  if (v.length < 7) return { found: true, pos: [], items: [] };
  const notes = sh.getRange(2, 1, 1, v[0].length).getNotes()[0];
  // Lines shipped short (marked by syncQcShort_): the cell holds what was shipped; its note says what was ordered and why.
  const cellNotes = v.length > 6 ? sh.getRange(7, 1, v.length - 6, v[0].length).getNotes() : [];
  const items = [];
  for (let i = 6; i < v.length; i++) {
    const name = String(v[i][0]).trim(), code = String(v[i][1]).trim();
    if (!qcIsItem_(platform, v[i][0], v[i][1], v[i][4] == null ? '' : v[i][4])) continue;
    items.push({ row: i + 1, name: name, code: code, code2: String(v[i][4] == null ? '' : v[i][4]).trim() });
  }
  const pos = [];
  for (let c = 5; c < v[0].length; c++) {
    const po = String(v[1][c]).trim();
    if (!po) continue;
    const lines = [];
    items.forEach(it => {
      const q = Number(v[it.row - 1][c]) || 0, n = String((cellNotes[it.row - 7] || [])[c] || '');
      const m = n.match(/^Ordered (\d+) — shipped (\d+), (\d+) not sent/);
      if (m) lines.push({ code: it.code, name: it.name, qty: q, ordered: Number(m[1]), shipped: Number(m[2]), short: Number(m[3]), why: (n.match(/\nWhy: ([^\n]*)/) || [])[1] || '' });
      else if (q > 0) lines.push({ code: it.code, name: it.name, qty: q });
    });
    const ex = String(notes[c] || '').match(/Expiry\s*(\d{4}-\d{2}-\d{2})/i);
    const plan = qcPlanOf_(notes[c]), ship = qcDate_(v[3][c]); // ship = the real one: a planned day in row 4 is not
    pos.push({ col: colLetter_(c + 1), wh: String(v[0][c]).trim(), po: po, release: qcDate_(v[2][c]), ship: plan && ship === plan ? '' : ship,
      appt: qcDate_(v[4][c]), expiry: ex ? ex[1] : '', plan: plan, lines: lines, units: lines.reduce((s, l) => s + l.qty, 0) });
  }
  return { found: true, tab: sh.getName(), pos: pos, items: items };
}
function qcSnapSheet_() {
  return SpreadsheetApp.getActive().getSheetByName(QC_SNAP) || ensureSheet_(QC_SNAP, QC_SNAP_HEAD);
}
/** POs, the last stock / sales read and the city maps of both platforms. Never throws (the Dashboard must load). */
function qcData_() {
  const out = {};
  const props = PropertiesService.getScriptProperties();
  let snapRows = [];
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(QC_SNAP);
    if (sh && sh.getLastRow() > 1) snapRows = sh.getRange(2, 1, sh.getLastRow() - 1, QC_SNAP_HEAD.length).getValues();
  } catch (e) { /* no snapshot yet */ }
  Object.keys(QC_TABS).forEach(p => {
    let x;
    try { x = qcPOs_(p); } catch (e) { x = { found: false, pos: [], items: [], error: e.message }; }
    let meta = null;
    try { meta = JSON.parse(props.getProperty('QC_META_' + p) || 'null'); } catch (e) { meta = null; }
    x.meta = meta;
    x.snap = snapRows.filter(r => r[0] === p).map(r => ({ wh: String(r[1]), code: String(r[2]), sku: String(r[3]), rate: Number(r[4]) || 0, stock: Number(r[5]) || 0 }));
    out[p] = x;
  });
  out.skus = [];
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(QC_SKUS);
    if (sh && sh.getLastRow() > 1) out.skus = sh.getRange(2, 1, sh.getLastRow() - 1, QC_SKUS_HEAD.length).getValues()
      .filter(r => r[0] && r[1] !== '').map(r => ({ p: String(r[0]), code: String(r[1]).trim(), name: String(r[2]), our: String(r[3]).trim() }));
  } catch (e) { /* none yet */ }
  return out;
}
function getQc(token) {
  auth_(token, 'Viewer');
  return qcData_();
}
/**
 * Saves one platform's stock / sales read: rows [{ wh, code, sku, rate, stock }] replace that platform's rows;
 * meta { salesFrom, salesTo, stockAt, facilities: { facility name: warehouse city } } is kept with who saved it when.
 */
function saveQcSnapshot(token, platform, rows, meta, sales) {
  const u = auth_(token, 'Planner');
  if (!QC_TABS[platform]) throw new Error('Unknown platform.');
  rows = (rows || []).filter(r => r && r.wh && r.code);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = qcSnapSheet_();
    const keep = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, QC_SNAP_HEAD.length).getValues().filter(r => r[0] && r[0] !== platform) : [];
    const all = keep.concat(rows.map(r => [platform, String(r.wh), String(r.code), String(r.sku || ''), Math.round((Number(r.rate) || 0) * 100) / 100, Number(r.stock) || 0]));
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, QC_SNAP_HEAD.length).clearContent();
    if (all.length) sh.getRange(2, 1, all.length, QC_SNAP_HEAD.length).setValues(all);
    if (sales) {
      // The page sends the whole merged history of this platform (old days not in the new report + the new report).
      const ss = SpreadsheetApp.getActive().getSheetByName(QC_SALES) || ensureSheet_(QC_SALES, QC_SALES_HEAD);
      const other = ss.getLastRow() > 1 ? ss.getRange(2, 1, ss.getLastRow() - 1, QC_SALES_HEAD.length).getValues().filter(r => r[0] && r[0] !== platform) : [];
      const mine = sales.filter(r => r && /^\d{4}-\d{2}-\d{2}$/.test(String(r[0]))).map(r => [platform, "'" + r[0], String(r[1]), String(r[2]), Number(r[3]) || 0]);
      const allS = other.map(r => [r[0], "'" + (r[1] instanceof Date ? fmtDate_(r[1]) : String(r[1])), r[2], r[3], r[4]]).concat(mine);
      if (ss.getLastRow() > 1) ss.getRange(2, 1, ss.getLastRow() - 1, QC_SALES_HEAD.length).clearContent();
      if (allS.length) ss.getRange(2, 1, allS.length, QC_SALES_HEAD.length).setValues(allS);
    }
    const m = Object.assign({}, meta || {}, { at: Date.now(), by: u.name || u.id });
    let json = JSON.stringify(m);
    if (json.length > 8500) { delete m.facilities; json = JSON.stringify(m); }
    PropertiesService.getScriptProperties().setProperty('QC_META_' + platform, json);
  } finally { lock.releaseLock(); }
  return qcData_();
}
/** The sales history of one platform: [[yyyy-mm-dd, city, code, units]]. */
function getQcSales(token, platform) {
  auth_(token, 'Planner');
  const sh = SpreadsheetApp.getActive().getSheetByName(QC_SALES);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, QC_SALES_HEAD.length).getValues().filter(r => r[0] === platform)
    .map(r => [r[1] instanceof Date ? fmtDate_(r[1]) : String(r[1]).replace(/^'/, ''), String(r[2]), String(r[3]), Number(r[4]) || 0]);
}
/*
 * Writing POs into the Swiggy Planning / Zepto tabs (like the RO columns of the Blinkit month tabs): each PO from its
 * PDF gets a column — row 1 warehouse, 2 PO no. (its expiry date in the cell's note), 3 release date, from row 7 the
 * quantity on each SKU's row. A new PO goes after the last PO column, one empty column after it when its release date
 * differs (the tabs group POs by release date). A PO already in the tab is updated in its own column. A SKU not in the
 * tab yet gets a new row at the end of the SKU list (name in A, Swiggy item code / Zepto SKU code in B, Zepto material
 * code in E). Rows 4 (shipping date) and 5 (appointment date) are set from the app or the Shipment Manager.
 */
function qcTabForWrite_(platform) {
  if (!QC_TABS[platform]) throw new Error('Unknown platform.');
  const sh = qcTab_(QC_TABS[platform]);
  if (!sh) throw new Error('The tab "' + QC_TABS[platform] + '" is missing in the sheet.');
  return sh;
}
function qcFindPoCol_(sh, po) {
  const last = sh.getLastColumn();
  if (last < 6) return 0;
  const row2 = sh.getRange(2, 1, 1, last).getValues()[0];
  for (let c = 5; c < last; c++) if (String(row2[c]).trim() === String(po).trim()) return c + 1;
  return 0;
}
/** po: { po, wh, release, expiry, lines: [{ code, code2, qty, name }] }. Returns what was written. */
function importQcPo(token, platform, po) { return importQcPo_(auth_(token, 'Planner'), platform, po); }
function importQcPo_(u, platform, po, from) {
  if (!po || !po.po || !(po.lines || []).length) throw new Error('Nothing to write: no PO number or no lines.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = qcTabForWrite_(platform);
    const lastRow = Math.max(sh.getLastRow(), 6), lastCol = Math.max(sh.getLastColumn(), 6);
    const v = sh.getRange(1, 1, lastRow, lastCol).getValues();
    // SKU rows: by Swiggy item code / Zepto SKU code (B), or Zepto material code (E).
    const rowOf = {}; let lastItemRow = 6;
    for (let i = 6; i < v.length; i++) {
      const b = String(v[i][1]).trim(), e = String(v[i][4] == null ? '' : v[i][4]).trim();
      if (!qcIsItem_(platform, v[i][0], b, e)) continue;
      lastItemRow = i + 1;
      if (b) rowOf[b.toLowerCase()] = i + 1;
      if (platform === 'zepto' && e) rowOf['e:' + e] = i + 1;
    }
    const added = [];
    po.lines.forEach(l => {
      const k = String(l.code || '').trim().toLowerCase();
      if ((l.code2 && rowOf['e:' + String(l.code2).trim()]) || (k && rowOf[k])) return; // material code first: it is read from the row's own line
      // A new row right under the last SKU row: notes / totals kept below the SKU list move down, never overwritten.
      const r = lastItemRow + 1;
      sh.insertRowsAfter(lastItemRow, 1);
      if (lastItemRow >= 7) sh.getRange(lastItemRow, 1, 1, sh.getMaxColumns()).copyTo(sh.getRange(r, 1, 1, sh.getMaxColumns()), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
      const name = String(l.name || '').trim() || (QC_TABS[platform] + ' ' + (l.code2 || l.code));
      sh.getRange(r, 1, 1, 2).setValues([[name, String(l.code || l.code2 || '')]]);
      if (platform === 'zepto' && l.code2) sh.getRange(r, 5).setValue(String(l.code2));
      if (k) rowOf[k] = r; if (l.code2) rowOf['e:' + String(l.code2).trim()] = r;
      lastItemRow = r; added.push(name);
    });
    let col = qcFindPoCol_(sh, po.po), created = false;
    if (!String(po.wh || '').trim() && !col) throw new Error('PO ' + po.po + ': no warehouse — pick it on its card before writing.');
    if (!col) {
      created = true;
      let lastPo = 0;
      for (let c = 5; c < v[0].length; c++) if (String(v[1][c]).trim()) lastPo = c + 1;
      if (!lastPo) col = 6;
      else {
        const prevRel = qcDate_(v[2][lastPo - 1]);
        col = lastPo + (prevRel && po.release && prevRel !== po.release ? 2 : 1);
      }
      if (col > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), col - sh.getMaxColumns());
      if (lastPo) sh.getRange(1, lastPo, sh.getMaxRows(), 1).copyTo(sh.getRange(1, col, sh.getMaxRows(), 1), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
    }
    // The column: header rows, then this PO's quantity on each SKU row (other rows emptied).
    // Row 1 = warehouse (kept as it is when this upload has none), row 2 = PO number, row 3 = release date.
    const wh1 = String(po.wh || '').trim() || String(sh.getRange(1, col).getValue() || '');
    sh.getRange(1, col, 3, 1).setValues([[wh1], [String(po.po)], [po.release ? parseDate_(po.release) : '']]);
    const plan0 = qcPlanOf_(sh.getRange(2, col).getNote()), keepPlan = plan0 ? ' · Dispatch planned ' + plan0 : '';
    sh.getRange(2, col).setNote((po.expiry ? 'Expiry ' + po.expiry + ' · added by ' + (u.name || u.id) + (from || ' from the PO PDF') : 'Added by ' + (u.name || u.id) + (from || ' from the PO PDF')) + keepPlan);
    // Only the SKU rows of this column change (this PO's quantity, or empty); other rows (notes, totals) stay as they are.
    const rows = Math.max(lastItemRow, 7), q = sh.getRange(7, col, rows - 6, 1).getValues();
    const itemRows = {}; Object.keys(rowOf).forEach(k => { itemRows[rowOf[k]] = 1; });
    Object.keys(itemRows).forEach(r => { q[r - 7][0] = ''; });
    po.lines.forEach(l => {
      const r = (l.code2 && rowOf['e:' + String(l.code2).trim()]) || rowOf[String(l.code || '').trim().toLowerCase()]; // Zepto: material code first, SKU code only as a fallback
      if (r) q[r - 7][0] = (Number(q[r - 7][0]) || 0) + (Number(l.qty) || 0);
    });
    sh.getRange(7, col, q.length, 1).setValues(q);
    // Rewritten from the PDF: a short mark (red, note) on its SKU rows no longer applies; the next sync sets it again.
    Object.keys(itemRows).forEach(r => { const cell = sh.getRange(Number(r), col); if (cell.getNote()) cell.setFontColor(null).setFontWeight(null).setNote(''); });
    return { tab: sh.getName(), col: colLetter_(col), created: created, newRows: added, qc: qcData_() };
  } finally { lock.releaseLock(); }
}
/** Takes a PO out of its tab (its column is emptied; the column itself stays). */
function removeQcPo(token, platform, poNo) {
  auth_(token, 'Planner');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = qcTabForWrite_(platform), col = qcFindPoCol_(sh, poNo);
    if (!col) throw new Error('PO ' + poNo + ' is not in the ' + sh.getName() + ' tab.');
    // Rows 1–5 and the SKU rows of its column; notes / totals below the SKU list stay.
    sh.getRange(1, col, 5, 1).clearContent();
    qcPlanDone_(sh, col);
    sh.getRange(2, col).clearNote();
    const v = sh.getRange(1, 1, Math.max(sh.getLastRow(), 7), Math.max(sh.getLastColumn(), 5)).getValues();
    for (let i = 6; i < v.length; i++) if (qcIsItem_(platform, v[i][0], v[i][1], v[i][4])) sh.getRange(i + 1, col).clearContent();
    return qcData_();
  } finally { lock.releaseLock(); }
}
/** Shipping date (row 4) and appointment date (row 5) of a PO; '' empties one, undefined leaves it. */
function setQcDates(token, platform, poNo, ship, appt) {
  auth_(token, 'Planner');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = qcTabForWrite_(platform), col = qcFindPoCol_(sh, poNo);
    if (!col) throw new Error('PO ' + poNo + ' is not in the ' + sh.getName() + ' tab.');
    if (ship !== undefined && ship !== null) {
      // The page shows a planned day as "not shipped", with an empty box: saving that leaves the plan as it is.
      const plan = qcPlanOf_(sh.getRange(2, col).getNote());
      if (ship || !plan || qcDate_(sh.getRange(4, col).getValue()) !== plan) { sh.getRange(4, col).setValue(ship ? parseDate_(ship) : ''); if (ship) qcPlanDone_(sh, col); }
    }
    if (appt !== undefined && appt !== null) sh.getRange(5, col).setValue(appt ? parseDate_(appt) : '');
    return qcData_();
  } finally { lock.releaseLock(); }
}
/**
 * Calendar → Move to and Plan → All → No date, for a Swiggy / Zepto PO not shipped yet: its planned dispatch day, in the
 * note of its PO number (row 2) and as its Shipping Date (row 4), see QC_PLAN_NOTE. A Shipping Date that has come and is
 * not a plan is the real one, and other text there is somebody's own: neither is changed. An empty day clears it (the dispatch day then follows the appointment).
 */
function setQcPlan(token, platform, poNo, day) {
  auth_(token, 'Planner');
  if (day && !/^\d{4}-\d{2}-\d{2}$/.test(String(day))) throw new Error('Bad date: ' + day);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = qcTabForWrite_(platform), col = qcFindPoCol_(sh, poNo);
    if (!col) throw new Error('PO ' + poNo + ' is not in the ' + sh.getName() + ' tab.');
    const cell = sh.getRange(2, col), old = qcPlanOf_(cell.getNote()), note = qcNoPlan_(cell.getNote());
    const c4 = sh.getRange(4, col), v4 = c4.getValue(), d4 = qcDate_(v4), planned = !!d4 && d4 === old;
    if (v4 === '' || planned || (day && d4 > ymd_(new Date()))) { c4.setValue(day ? parseDate_(day) : ''); qcPlanMark_(c4, !!day); }
    cell.setNote(day ? (note ? note + ' · ' : '') + 'Dispatch planned ' + day : note);
    return qcData_();
  } finally { lock.releaseLock(); }
}
/**
 * Shipping dates from the Shipment Manager: a Swiggy / Zepto PO in its tab with no shipping date gets the 🚚 Dispatch
 * Date of its shipment there (the shipment's date for shipments entered before DISPATCH_DATE_FROM). A date already in
 * the tab is never changed, except a planned one: the real date takes its place.
 */
function syncQcShipDates_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHIP_SHEET_ID');
  if (!id) return 0;
  const want = {};
  Object.keys(QC_TABS).forEach(p => {
    const sh = qcTab_(QC_TABS[p]); if (!sh || sh.getLastColumn() < 6) return;
    const v = sh.getRange(1, 1, 4, sh.getLastColumn()).getValues(), notes = sh.getRange(2, 1, 1, v[0].length).getNotes()[0];
    for (let c = 5; c < v[0].length; c++) {
      const po = String(v[1][c]).trim(), plan = qcPlanOf_(notes[c]);
      if (po && (v[3][c] === '' || (plan && qcDate_(v[3][c]) === plan))) want[po] = { sh: sh, col: c + 1, p: p };
    }
  });
  if (!Object.keys(want).length) return 0;
  const shSh = openSm_(id).getSheetByName('SHIPMENTS');
  if (!shSh || shSh.getLastRow() < 2) return 0;
  const sv = smShipRows_(shSh), today = ymd_(new Date());
  let n = 0;
  sv.forEach(r => {
    const po = String(r[5] || '').trim(), w = want[po]; if (!w) return;
    if (!(w.p === 'swiggy' ? /swiggy|instamart/i : /zepto/i).test(String(r[4] || ''))) return;
    if (r[10] === true || String(r[10]).toUpperCase() === 'TRUE') return;
    const entered = r[1] instanceof Date ? ymd_(r[1]) : String(r[1] || '').slice(0, 10);
    const dd = r[13] instanceof Date ? r[13] : (r[13] ? parseDate_(String(r[13]).slice(0, 10)) : null);
    let d;
    if (dd) d = dd; // the 🚚 Dispatch Date whenever one is set
    else if (entered && entered >= DISPATCH_DATE_FROM) d = null;
    else d = r[7] instanceof Date ? r[7] : parseDate_(String(r[7] || '').slice(0, 10));
    if (!d || ymd_(d) > today) return;
    w.sh.getRange(4, w.col).setValue(d); qcPlanDone_(w.sh, w.col); delete want[po]; n++;
  });
  return n;
}
/**
 * Swiggy / Zepto lines shipped short, from the Shipment Manager (like Blinkit's): once a PO has a shipment there,
 * each line of its SWIGGY_PO / ZEPTO_PO sheet with Shipped < PO qty gets, in the Swiggy Planning / Zepto tab, what was
 * shipped in red bold with the note "Ordered X — shipped Y, Z not sent (Shipment Manager)…" and "Why: …" (the reason
 * asked on Box Details / JPG there). A line shipped in full again goes back to the ordered quantity. POs released in
 * the last 60 days are checked.
 */
function syncQcShort_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHIP_SHEET_ID');
  if (!id) return 0;
  const ss = openSm_(id), shSh = ss.getSheetByName('SHIPMENTS');
  const shipped = {};
  if (shSh && shSh.getLastRow() > 1) {
    smShipRows_(shSh).forEach(r => {
      if (r[10] === true || String(r[10]).toUpperCase() === 'TRUE') return;
      const po = String(r[5] || '').trim(); if (po) shipped[po] = 1;
    });
  }
  const since = addDaysYmd_(ymd_(new Date()), -60);
  let n = 0;
  Object.keys(QC_TABS).forEach(p => {
    const sh = qcTab_(QC_TABS[p]); if (!sh || sh.getLastColumn() < 6 || sh.getLastRow() < 7) return;
    const pSh = ss.getSheetByName(p === 'swiggy' ? 'SWIGGY_PO' : 'ZEPTO_PO'); if (!pSh || pSh.getLastRow() < 2) return;
    const lines = {};
    pSh.getRange(2, 1, pSh.getLastRow() - 1, Math.min(pSh.getLastColumn(), 17)).getValues().forEach(r => {
      const po = String(r[0] || '').trim(); if (!po || !shipped[po]) return;
      if (String(r[13] || '').trim().toUpperCase() === 'CANCELLED') return;
      const code = String(r[6] || r[5] || '').trim(); if (!code) return;
      const L = ((lines[po] = lines[po] || {})[code] = lines[po][code] || { q: 0, s: 0, why: '' });
      L.q += parseInt(r[11], 10) || 0; L.s += parseInt(r[12], 10) || 0;
      if (r.length > 15 && String(r[15] || '').trim()) L.why = String(r[15]).trim();
    });
    if (!Object.keys(lines).length) return;
    const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
    const notes = sh.getRange(7, 1, v.length - 6, v[0].length).getNotes();
    const rows = [];
    for (let i = 6; i < v.length; i++) if (qcIsItem_(p, v[i][0], v[i][1], v[i][4])) rows.push({ i: i, b: String(v[i][1]).trim(), e: String(v[i][4] == null ? '' : v[i][4]).trim() });
    for (let c = 5; c < v[0].length; c++) {
      const po = String(v[1][c]).trim(), L0 = lines[po]; if (!L0) continue;
      const rel = qcDate_(v[2][c]); if (rel && rel < since) continue;
      rows.forEach(rw => {
        const L = L0[rw.b] || L0[rw.e]; const note = String(notes[rw.i - 6][c] || ''), cell = sh.getRange(rw.i + 1, c + 1);
        if (L && L.q > 0 && L.s < L.q) {
          const want = 'Ordered ' + L.q + ' — shipped ' + L.s + ', ' + (L.q - L.s) + ' not sent (Shipment Manager). The planner counts only what was shipped.' + (L.why ? '\nWhy: ' + L.why : '');
          if (note !== want || Number(v[rw.i][c]) !== L.s) { cell.setValue(L.s).setFontColor('#d00000').setFontWeight('bold').setNote(want); n++; }
        } else if (/^Ordered \d+ — shipped/.test(note)) {
          const ord = L ? L.q : Number((note.match(/^Ordered (\d+)/) || [])[1]) || '';
          cell.setValue(ord).setFontColor(null).setFontWeight(null).setNote(''); n++;
        }
      });
    }
  });
  return n;
}

/** Saves the Swiggy / Zepto SKU mapping: [{ p, code, name, our }] replaces the whole list. */
function saveQcSkus(token, list) {
  auth_(token, 'Planner');
  const rows = (list || []).filter(x => x && QC_TABS[x.p] && String(x.code || '').trim())
    .map(x => [x.p, "'" + String(x.code).trim(), String(x.name || ''), String(x.our || '').trim()]);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(QC_SKUS) || ensureSheet_(QC_SKUS, QC_SKUS_HEAD);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, QC_SKUS_HEAD.length).clearContent();
    if (rows.length) sh.getRange(2, 1, rows.length, QC_SKUS_HEAD.length).setValues(rows);
  } finally { lock.releaseLock(); }
  return qcData_();
}

/* ---------------- RO Log ---------------- */

function readLog_() {
  const sh = ensureLog_(); // a newer heading (e.g. Short Note) is added before reading that many columns
  if (sh.getLastRow() < 2) return [];
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, LOG_HEAD.length).getValues();
  return v.map((r, i) => ({
    row: i + 2, key: String(r[L['RO Key']]), batch: String(r[L['Batch']]), createdAt: r[L['Created At']],
    createdBy: String(r[L['Created By']]), roDate: r[L['RO Date']], wh: String(r[L['Warehouse']]),
    group: String(r[L['Group']]), item: Number(r[L['Item ID']]), sku: String(r[L['SKU']]),
    name: String(r[L['Item Name']]), qty: Number(r[L['Qty']]) || 0, status: String(r[L['Status']]),
    appt: r[L['Appointment Date']], roNo: String(r[L['Blinkit RO No.']]), source: String(r[L['Source']]),
    notes: String(r[L['Notes']]), refs: parseRefs_(r[L['Tab Refs']]), logOnly: String(r[L['Month Tab']]) === LOG_ONLY,
    blinkitAt: r[L['Blinkit Created At']], merged: String(r[L['Merged RO']] == null ? '' : r[L['Merged RO']]),
    dispatch: r[L['Dispatch Date']], deliveredOn: r[L['Delivered On']], removedAt: r[L['Removed From Tab']],
    dispatchFixed: String(r[L['Dispatch Fixed']] || '') === 'Yes', updatedAt: r[L['Updated At']], updatedBy: String(r[L['Updated By']] || ''),
    shippedQty: r[L['Shipped Qty']] === '' || r[L['Shipped Qty']] == null ? null : Number(r[L['Shipped Qty']]),
    grnBase: r[L['GRN Base']] === '' || r[L['GRN Base']] == null ? null : Number(r[L['GRN Base']]),
    grnBaseDate: r[L['GRN Base Date']] instanceof Date ? fmtDate_(r[L['GRN Base Date']]) : String(r[L['GRN Base Date']] || '').slice(0, 10),
    shippedOn: r[L['Shipped On']], shipSyncUntil: r[L['Ship Sync Until']], // a dispatch day set by hand: used even with an appointment
    shortNote: String(r[L['Short Note']] == null ? '' : r[L['Short Note']]), // why the not-sent part was not sent
  })).filter(r => r.key);
}

function parseRefs_(s) {
  try { const v = JSON.parse(String(s || '[]')); return Array.isArray(v) ? v.map(x => mkRef_(x.t, x.c)) : []; } catch (e) { return []; }
}

/** Units of the RO line the Shipment Manager says were not sent (0 until it has a shipment for it). */
function shortOf_(r) {
  return r.shippedOn instanceof Date && r.shippedQty != null && r.status !== 'Cancelled' ? Math.max(0, r.qty - r.shippedQty) : 0;
}

function publicRo_(r) {
  return {
    key: r.key, batch: r.batch, createdAt: fmtStamp_(r.createdAt), createdBy: r.createdBy, roDate: fmtDate_(r.roDate),
    wh: r.wh, group: r.group, item: r.item, sku: r.sku, name: r.name, qty: r.qty, status: r.status,
    appt: fmtDate_(r.appt), roNo: r.roNo, source: r.source, notes: r.notes, blinkitAt: fmtStamp_(r.blinkitAt), merged: r.merged, dispatch: fmtDate_(r.dispatch), dispatchFixed: !!r.dispatchFixed, updatedAt: fmtStamp_(r.updatedAt),
    shippedQty: r.shippedQty, grnBase: r.grnBase, grnBaseDate: r.grnBaseDate || '', shippedOn: fmtDate_(r.shippedOn),
    shortQty: shortOf_(r), shortNote: r.shortNote || '', updatedBy: r.updatedBy || '',
    deliveredOn: fmtDate_(r.deliveredOn), removedAt: fmtDate_(r.removedAt),
    tabs: r.logOnly ? LOG_ONLY : r.refs.map(x => x.t + ' (' + x.c + ')').join(', '),
  };
}

function listROs(token, filter) {
  auth_(token);
  filter = filter || {};
  const from = parseDate_(filter.from), to = parseDate_(filter.to);
  if (to) to.setHours(23, 59, 59);
  return readLog_().filter(r => {
    const d = r.roDate instanceof Date ? r.roDate : null;
    if (from && d && d < from) return false;
    if (to && d && d > to) return false;
    if (filter.wh && r.wh !== filter.wh) return false;
    if (filter.status && r.status !== String(filter.status).split(':')[0]) return false; // 'Created:planned' / 'Created:shipped': the page splits them
    return true;
  }).slice(-3000).map(publicRo_);
}

/**
 * Logs ROs and writes them into the month tab.
 * data = { lines: [{ wh, item, sku, name, group, qty }], roDate: 'yyyy-mm-dd', status: 'Created'|'Planned',
 *          source: 'Plan'|'Manual'|'PDF', appt, roNo, notes }
 * All lines of one warehouse + group become one RO (one column in that warehouse's block).
 */
function createROs(token, data) {
  const u = auth_(token, 'Planner');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return createROs_(u, data);
  } finally {
    lock.releaseLock();
  }
}

/** createROs without the lock, for callers that already hold it. */
function createROs_(u, data) {
  data = data || {};
  const lines = (data.lines || []).filter(l => l && l.wh && Number(l.item) && Number(l.qty) > 0);
  if (!lines.length) throw new Error('Nothing to save: no line has a quantity.');
  const status = OPEN_STATUSES.indexOf(data.status) >= 0 ? data.status : 'Created';
  const roDate = parseDate_(data.roDate) || new Date();
  const appt = parseDate_(data.appt);
  const skuMap = {};
  getSkus_().forEach(s => { skuMap[s.item] = s; });

  {
    const now = new Date();
    const batches = {};
    lines.forEach(l => {
      const s = skuMap[Number(l.item)] || {};
      const group = GROUPS.indexOf(String(l.group || s.group || '').toUpperCase()) >= 0 ? String(l.group || s.group).toUpperCase() : '';
      if (!group) throw new Error('Item ' + l.item + ' (' + (l.name || l.sku || '') + ') has no group. Set TBI or TBO for it in Settings → SKUs first.');
      const k = l.wh + '|' + group;
      (batches[k] = batches[k] || { wh: l.wh, group: group, lines: [] }).lines.push({
        item: Number(l.item), sku: String(l.sku || s.sku || ''), name: String(l.name || s.name || ''), qty: Math.round(Number(l.qty)),
      });
    });

    const tab = writeTabFor_(roDate);
    const out = { batches: [], warnings: [] };
    // Created with one merged Blinkit file: the group batches of a warehouse are one RO, shown as one in the RO Log.
    // (Each group still gets its own batch, because each goes into its own TBI / TBO / TBG block of the month tab.)
    const mergedId = data.merged ? Utilities.formatDate(now, tz_(), 'yyMMdd-HHmmss') + '-M' + Utilities.getUuid().slice(0, 4) : '';
    const rows = [], written = []; // written: the month tab columns filled, undone if the RO Log can't be saved
    const sameRo = data.merged || String(data.roNo || '').trim() ? {} : null; // its group batches are one Blinkit RO
    Object.keys(batches).forEach(k => {
      const b = batches[k];
      const batchId = Utilities.formatDate(now, tz_(), 'yyMMdd-HHmmss') + '-' + Utilities.getUuid().slice(0, 4);
      let ref = null;
      if (data.logOnly) {
        // Already typed into the month tab by hand: only logged.
      } else if (tab) {
        const w = writeBatch_(tab.sheet, b.wh, b.group, b.lines, roLabel_(roDate, data.roNo, appt, b.wh, null), sameRo);
        if (w.col) { ref = mkRef_(tab.name, w.col); written.push({ sh: tab.sheet, wh: b.wh, group: b.group, lines: b.lines, col: w.col }); }
        w.warnings.forEach(x => out.warnings.push(b.wh + ' ' + b.group + ': ' + x));
      } else {
        out.warnings.push('No month tab for ' + MONTHS[roDate.getMonth()] + ' ' + roDate.getFullYear() +
          ' yet. The RO is saved in the RO Log; use Settings → Start new month, then it is written in.');
      }
      b.lines.forEach((l, i) => {
        const r = new Array(LOG_HEAD.length).fill(''); // every RO Log column, also ones added later (e.g. Short Note)
        r[L['RO Key']] = batchId + '-' + (i + 1);
        r[L['Batch']] = batchId;
        r[L['Created At']] = now;
        r[L['Created By']] = u.name || u.id;
        r[L['RO Date']] = roDate;
        r[L['Warehouse']] = b.wh;
        r[L['Group']] = b.group;
        r[L['Item ID']] = l.item;
        r[L['SKU']] = l.sku;
        r[L['Item Name']] = l.name;
        r[L['Qty']] = l.qty;
        r[L['Status']] = status;
        r[L['Appointment Date']] = appt || '';
        r[L['Blinkit RO No.']] = String(data.roNo || '');
        r[L['Source']] = ['Manual', 'PDF'].indexOf(data.source) >= 0 ? data.source : 'Plan';
        r[L['Month Tab']] = ref; // filled in below (a column added for a later batch can move this one)
        r[L['Notes']] = String(data.notes || '');
        r[L['Updated At']] = now;
        r[L['Updated By']] = u.name || u.id;
        r[L['Tab Refs']] = ref;
        r[L['Blinkit Created At']] = data.blinkitAt instanceof Date ? data.blinkitAt : '';
        r[L['Merged RO']] = mergedId;
        r[L['Dispatch Date']] = ''; // set right after by the planner (spread over the next working days)
        r[L['Delivered On']] = '';
        r[L['Removed From Tab']] = '';
        r[L['Dispatch Fixed']] = '';
        r[L['Shipped Qty']] = '';
        r[L['GRN Base']] = '';
        r[L['Shipped On']] = '';
        r[L['Ship Sync Until']] = '';
        rows.push(r);
      });
      out.batches.push({ batch: batchId, wh: b.wh, group: b.group, units: b.lines.reduce((s, l) => s + l.qty, 0),
        lines: b.lines.length, ref: ref });
    });
    rows.forEach(r => {
      const ref = r[L['Tab Refs']];
      r[L['Month Tab']] = ref ? refsText_([ref]) : (data.logOnly ? LOG_ONLY : '');
      r[L['Tab Refs']] = JSON.stringify(ref ? [ref] : []);
    });
    out.batches.forEach(b => { b.tab = b.ref ? refsText_([b.ref]) : ''; delete b.ref; });
    const log = ensureLog_(); // adds a column a newer version needs (e.g. "Merged RO") by itself
    try {
      log.getRange(log.getLastRow() + 1, 1, rows.length, LOG_HEAD.length).setValues(rows);
    } catch (e) {
      // Not in the RO Log: take the quantities and headings back out of the month tab, so no column is left that
      // belongs to no RO (and a retry doesn't fill a second one).
      const undone = undoTabWrites_(written);
      throw new Error('The RO could not be saved in the RO Log (' + e.message + '). ' +
        (undone ? 'What was written in the month tab was taken out again; try again.' : 'Check the month tab for a column with this RO and clear it.'));
    }
    out.openROs = openROsOf_(readLog_());
    return out;
  }
}

/**
 * Saves an RO read from a Blinkit R.O. PDF (parsed in the browser).
 * pdf = { roNo, roDate: 'yyyy-mm-dd', roAt: ms (Blinkit's R.O. date and time), expiry: 'yyyy-mm-dd', wh, lines: [{ item, qty }] }
 * matchBatches = batch ids of the planner's RO(s) this PDF is (same warehouse, no RO number yet, same items).
 *   Given → those lines get the RO number and the PDF's quantities (the month tab follows); nothing new is added.
 *   Empty → saved as a new RO (status Created, source PDF).
 * same = true: the user said this PDF is that planner RO although its items differ. Items that are not in the PDF are
 *   cancelled in the RO; items only in the PDF are added to it.
 * An RO number that is already in the RO Log is never saved twice.
 * logOnly = the RO is already typed into the month tab by hand: it is only logged, the tab is not changed.
 */
function importPdfRO(token, pdf, matchBatches, logOnly, same) {
  const u = auth_(token, 'Planner');
  pdf = pdf || {};
  const roNo = String(pdf.roNo || '').trim();
  if (!/^\d{6,20}$/.test(roNo)) throw new Error('The PDF has no valid R.O. Number.');
  if (!pdf.wh) throw new Error('Choose the warehouse for RO ' + roNo + '.');
  const want = {};
  (pdf.lines || []).forEach(l => { if (Number(l.item) && Number(l.qty) > 0) want[Number(l.item)] = (want[Number(l.item)] || 0) + Math.round(Number(l.qty)); });
  if (!Object.keys(want).length) throw new Error('RO ' + roNo + ' has no items.');
  const expiry = parseDate_(pdf.expiry);
  const notes = expiry ? 'R.O. expiry ' + Utilities.formatDate(expiry, tz_(), 'd MMM yyyy') : '';
  // When Blinkit created the RO (printed on the PDF). The planner compares this, not the upload time, with the
  // Bulk RO file's download time, so an older RO that Blinkit's file already shows as incoming is not added again.
  const roAt = Number(pdf.roAt) > 0 ? new Date(Number(pdf.roAt)) : null;

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    ensureLog_();
    const log = readLog_();
    if (log.some(r => r.roNo === roNo && r.status !== 'Cancelled')) {
      return { skipped: true, message: 'RO ' + roNo + ' is already in the RO Log.' };
    }
    const out = { roNo: roNo, matched: false, warnings: [], changes: [] };
    if (matchBatches && matchBatches.length) {
      const rows = log.filter(r => matchBatches.indexOf(r.batch) >= 0 && r.status !== 'Cancelled');
      const ok = rows.length && rows.every(r => whNorm_(r.wh) === whNorm_(pdf.wh) && OPEN_STATUSES.indexOf(r.status) >= 0 && !r.roNo);
      const items = {};
      rows.forEach(r => { items[r.item] = 1; });
      const exact = Object.keys(items).length === Object.keys(want).length && Object.keys(want).every(i => items[i]);
      if (!ok || !(exact || (same === true && Object.keys(want).some(i => items[i])))) throw new Error('The planner RO for RO ' + roNo + ' changed meanwhile. Reload and try again.');
      const skus = {};
      getSkus_().forEach(s => { skus[s.item] = s; });
      const extra = Object.keys(want).filter(i => !items[i]), noGroup = extra.filter(i => GROUPS.indexOf(String((skus[i] || {}).group || '')) < 0);
      if (noGroup.length) throw new Error('Item ' + noGroup.join(', ') + ' has no group. Set TBI or TBO for it in Settings → SKUs first.');
      const sh = sheet_(TAB.LOG), now = new Date(), left = Object.assign({}, want);
      rows.forEach(r => {
        const q = left[r.item] || 0;
        delete left[r.item];
        if (q !== r.qty) {
          r.refs.forEach(ref => {
            const tsh = SpreadsheetApp.getActive().getSheetByName(ref.t);
            const w = tsh ? adjustCell_(tsh, r.wh, r.group, r.item, r.sku, ref.c, q - r.qty) : '';
            if (w) out.warnings.push(w);
          });
          out.changes.push((r.sku || r.item) + ': ' + r.qty + ' → ' + q);
          sh.getRange(r.row, L['Qty'] + 1).setValue(q || r.qty);
          if (!q) { sh.getRange(r.row, L['Status'] + 1).setValue('Cancelled'); r.status = 'Cancelled'; }
        }
        if (q) sh.getRange(r.row, L['Status'] + 1).setValue('Created');
        sh.getRange(r.row, L['Blinkit RO No.'] + 1).setValue(roNo);
        if (roAt) sh.getRange(r.row, L['Blinkit Created At'] + 1).setValue(roAt);
        if (notes) sh.getRange(r.row, L['Notes'] + 1).setValue(r.notes ? r.notes + '; ' + notes : notes);
        sh.getRange(r.row, L['Updated At'] + 1, 1, 2).setValues([[now, u.name || u.id]]);
      });
      // The RO heading in the month tab gets the RO number.
      rows.forEach(r => { r.roNo = roNo; });
      const live = rows.filter(r => r.status !== 'Cancelled');
      refreshHeadings_(live);
      if (extra.length) addToRo_(u, live, extra.map(i => ({ item: Number(i), sku: skus[i].sku, name: skus[i].name, group: skus[i].group, qty: want[i] })), { now: now, notes: notes, roAt: roAt }, out);
      if (live.length < rows.length) tidyAfterRemoval_();
      out.matched = true;
    } else {
      const skuMap = {};
      getSkus_().forEach(s => { skuMap[s.item] = s; });
      const res = createROs_(u, {
        lines: Object.keys(want).map(i => ({ wh: pdf.wh, item: Number(i), qty: want[i],
          sku: (skuMap[i] || {}).sku, name: (skuMap[i] || {}).name, group: (skuMap[i] || {}).group })),
        roDate: pdf.roDate, status: 'Created', source: 'PDF', roNo: roNo, notes: notes, logOnly: !!logOnly, blinkitAt: roAt,
      });
      out.batches = res.batches;
      out.warnings = res.warnings;
      out.openROs = res.openROs;
      return out;
    }
    out.openROs = openROsOf_(readLog_());
    return out;
  } finally {
    lock.releaseLock();
  }
}

/**
 * Adds items to an RO that is already in the RO Log (live = its open lines, with their RO number). An item of a group the RO
 * has goes into that group's batch and month tab column; one of another group gets its own batch, linked to the same RO.
 */
function addToRo_(u, live, lines, o, out) {
  const other = [];
  lines.forEach(l => {
    out.changes.push((l.sku || l.item) + ': 0 → ' + l.qty);
    const home = live.filter(r => r.group === l.group)[0];
    if (!home) { other.push(Object.assign({ wh: live[0].wh }, l)); return; }
    home.refs.forEach(ref => {
      const tsh = SpreadsheetApp.getActive().getSheetByName(ref.t);
      const w = tsh ? adjustCell_(tsh, home.wh, home.group, l.item, l.sku, ref.c, l.qty) : '';
      if (w) out.warnings.push(w);
    });
    const log = sheet_(TAB.LOG), r = log.getRange(home.row, 1, 1, LOG_HEAD.length).getValues()[0];
    const n = readLog_().reduce((m, x) => x.batch === home.batch ? Math.max(m, Number(x.key.slice(home.batch.length + 1)) || 0) : m, 0);
    r[L['RO Key']] = home.batch + '-' + (n + 1);
    r[L['Created At']] = o.now; r[L['Created By']] = u.name || u.id;
    r[L['Item ID']] = l.item; r[L['SKU']] = l.sku; r[L['Item Name']] = l.name; r[L['Qty']] = l.qty;
    r[L['Source']] = 'PDF'; r[L['Notes']] = o.notes;
    ['Shipped Qty', 'GRN Base', 'GRN Base Date', 'Short Note'].forEach(k => { r[L[k]] = ''; });
    log.getRange(log.getLastRow() + 1, 1, 1, LOG_HEAD.length).setValues([r]);
  });
  if (!other.length) return;
  const f = live[0], res = createROs_(u, { lines: other, roDate: fmtDate_(f.roDate), status: 'Created', source: 'PDF', appt: fmtDate_(f.appt),
    roNo: f.roNo, notes: o.notes, logOnly: f.logOnly, blinkitAt: o.roAt });
  res.warnings.forEach(w => out.warnings.push(w));
  const ids = res.batches.map(b => b.batch), log = sheet_(TAB.LOG), added = readLog_().filter(r => ids.indexOf(r.batch) >= 0);
  added.forEach(r => {
    log.getRange(r.row, L['Merged RO'] + 1).setValue(f.merged);
    log.getRange(r.row, L['Dispatch Date'] + 1).setValue(f.dispatch || '');
    log.getRange(r.row, L['Dispatch Fixed'] + 1).setValue(f.dispatchFixed ? 'Yes' : '');
    r.dispatch = f.dispatch; r.dispatchFixed = f.dispatchFixed;
  });
  refreshHeadings_(added);
}

/* ---------------- Control Room (POs read from the portals) ---------------- */

/*
 * The Control Room (cloud/apps/control) asks these two over Cloudflare's inside connection; no web page can call them.
 * They enter a PO of Zepto or Swiggy exactly as its PDF would (importQcPo_), but never touch one that is already here.
 * Blinkit's ROs are not entered from there (Pramil, 30 Dec 2026): they are made in the Planner itself.
 */
const CONTROL_USER = { id: 'Control Room', name: 'Control Room' };
/** Which POs are here: { Zepto: { number: 'in' }, Swiggy: … }. */
function controlPos_() {
  const out = { Zepto: {}, Swiggy: {} };
  ['Zepto', 'Swiggy'].forEach(p => {
    const sh = qcTabForWrite_(p.toLowerCase()), last = sh.getLastColumn();
    if (last > 5) sh.getRange(2, 6, 1, last - 5).getValues()[0].forEach(v => { const po = String(v).trim(); if (po) out[p][po] = 'in'; });
  });
  return out;
}
/**
 * One PO from a portal: x = { portal, po, location, released, expires, wh (chosen by hand), lines: [{ code, code2, qty, name }] }.
 * write = false only says what would happen: { state, wh, whs, guess, tab, newRows, problem }. write = true enters it.
 */
function controlPo_(x, write) {
  const po = String(x.po || '').trim(), p = String(x.portal), out = { portal: p, po: po, problem: '', newRows: [] };
  if (p !== 'Zepto' && p !== 'Swiggy') throw new Error('Only POs of Zepto and Swiggy are entered from the Control Room.');
  out.state = controlPos_()[p][po] || '';
  if (out.state) return out;
  const stop = m => { if (write) throw new Error(m); out.problem = m; return out; };
  const lines = (x.lines || []).filter(l => Number(l.qty) > 0), chosen = String(x.wh || '').trim(), loc = String(x.location || '').trim();
  if (!lines.length) return stop('Its items were not read yet.');
  if (!x.released || !parseDate_(x.released)) return stop('Its release date was not read yet.');
  const plat = p.toLowerCase(), sh = qcTabForWrite_(plat), v = sh.getDataRange().getValues();
  out.tab = sh.getName().trim();
  // The warehouse as this tab writes it: Zepto by the city code its places begin with, Swiggy by the letters its PO numbers begin with.
  const begin = s => String(s).replace(/PO\d+$/i, '').toUpperCase(), names = {};
  let wh = '';
  for (let c = 5; c < (v[0] || []).length; c++) {
    const w = String(v[0][c]).trim(), no = String(v[1][c]).trim(); if (!w || !no) continue;
    names[w] = 1;
    if (plat === 'zepto' ? /^[A-Z]{3}\b/i.test(loc) && w.slice(0, 3).toUpperCase() === loc.slice(0, 3).toUpperCase() && !/^\w/.test(w.slice(3)) : /PO\d+$/i.test(po) && begin(no) === begin(po)) wh = w; // the newest one
  }
  out.whs = Object.keys(names).sort(); out.wh = chosen || wh; out.guess = !out.wh && plat === 'swiggy' ? loc : '';
  const known = {};
  for (let i = 6; i < v.length; i++) {
    const b = String(v[i][1]).trim(), e = String(v[i][4] == null ? '' : v[i][4]).trim(); if (!qcIsItem_(plat, v[i][0], b, e)) continue;
    if (b) known[b.toLowerCase()] = 1; if (plat === 'zepto' && e) known['e:' + e] = 1;
  }
  const fresh = lines.filter(l => !((l.code2 && known['e:' + l.code2]) || (l.code && known[String(l.code).toLowerCase()])));
  // A new row has to be one that this tab recognises as a SKU afterwards (Zepto: its long id in column B).
  const bad = fresh.filter(l => !qcIsItem_(plat, 'x', l.code || l.code2, l.code2 || '')); // as importQcPo_ writes it
  if (bad.length) return stop('Not in the ' + out.tab + ' tab yet, and its code is not known: ' + bad.map(l => l.name || l.code2 || l.code).join(', ') + '. Upload the PDF of this PO in the Planner.');
  out.newRows = fresh.map(l => l.name || l.code2 || l.code);
  if (!write) return out;
  if (!out.wh) throw new Error('Choose the warehouse.');
  importQcPo_(CONTROL_USER, plat, { po: po, wh: out.wh, release: x.released, expiry: x.expires, lines: lines }, ', read from the portal');
  out.state = 'in'; return out;
}

/**
 * Heading written above an RO column (centred), e.g.
 *   RO 21 NOV
 *   4999612345      ← the Blinkit RO number (font size 7)
 *   23/11 - 30/11   ← dispatch day - appointment ("23/11 -" until there is an appointment)
 * The dispatch day is the one set by hand ("Dispatch Fixed"), else it comes from the appointment (appointment −
 * shipping days, on a dispatch day), else the day set for the RO (RO Log "Dispatch Date"). A line is left out while its value is not known yet.
 */
function roLabel_(roDate, roNo, appt, wh, dispatch, fixed) {
  let s = 'RO ' + Utilities.formatDate(roDate, tz_(), 'd MMM').toUpperCase();
  const no = String(roNo || '').replace(/\s+/g, '');
  if (no) s += '\n' + no;
  const ap = appt instanceof Date ? ymd_(appt) : '';
  const disp = dispatchDay_(wh, ap, dispatch instanceof Date ? ymd_(dispatch) : '', fixed);
  if (disp) s += '\n' + dm_(disp) + ' -' + (ap ? ' ' + dm_(ap) : '');
  return s;
}

/** The heading of an RO Log line's RO. */
function roLabelOf_(r) {
  return roLabel_(r.roDate instanceof Date ? r.roDate : new Date(), r.roNo, r.appt instanceof Date ? r.appt : null, r.wh, r.dispatch, r.dispatchFixed);
}

/* Dispatch days on the server, the same way the page works them out (Settings → Dispatch). Dates as 'yyyy-MM-dd'. */
function ymd_(d) { return Utilities.formatDate(d, tz_(), 'yyyy-MM-dd'); }
function dm_(s) { const p = s.split('-'); return p[2] + '/' + p[1]; }
function addDaysYmd_(s, n) { const p = s.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n)).toISOString().slice(0, 10); }
let DISPATCH_CONF_CACHE_ = null;
function dispatchConfOf_() {
  if (!DISPATCH_CONF_CACHE_) DISPATCH_CONF_CACHE_ = getSettings_();
  return DISPATCH_CONF_CACHE_;
}
function isDispatchDay_(s) {
  const p = s.split('-');
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()];
  return String(dispatchConfOf_().dispatchDays).toLowerCase().indexOf(dow.toLowerCase()) >= 0;
}
function transitDays_(wh) {
  const c = dispatchConfOf_(), k = String(wh || '').toLowerCase().replace(/\s+/g, '');
  const isShort = String(c.shortLeadWh || '').split(',').map(x => x.trim().toLowerCase().replace(/\s+/g, '')).filter(Boolean).some(x => k.indexOf(x) >= 0);
  return Math.max(0, (isShort ? c.shortLeadDays : c.leadDays) - c.packDays);
}
function dispatchDay_(wh, appt, dispatch, fixed) {
  if (fixed && dispatch) return dispatch; // set by hand: wins over the appointment
  if (!appt) return dispatch || '';
  let d = addDaysYmd_(appt, -transitDays_(wh));
  for (let i = 0; i < 14 && !isDispatchDay_(d); i++) d = addDaysYmd_(d, -1);
  return d;
}

/**
 * Rewrites the month-tab headings of these RO Log lines' ROs (one per batch and tab), reading each tab once.
 * Returns how many headings were written.
 */
function refreshHeadings_(records) {
  const byTab = {}, seen = {};
  records.forEach(r => {
    r.refs.forEach(ref => {
      const id = r.batch + '|' + ref.t + '|' + ref.c;
      if (seen[id]) return;
      seen[id] = 1;
      (byTab[ref.t] = byTab[ref.t] || []).push({ r: r, c: ref.c });
    });
  });
  let n = 0;
  Object.keys(byTab).forEach(t => {
    const sh = SpreadsheetApp.getActive().getSheetByName(t);
    if (!sh) return;
    const v = tabValues_(sh);
    byTab[t].forEach(x => {
      const ci = roCols_(sh).indexOf(x.c), b = blockFor_(v, x.r.wh, x.r.group);
      if (ci < 0 || !b) return;
      setTabLabel_(sh, b.headRow, FIRST_RO_COL - 1 + ci, roLabelOf_(x.r));
      n++;
    });
  });
  return n;
}

/** An RO heading cell: the text, centred across and down; the RO number line (2nd line, digits only) in font size 7. */
function writeLabel_(range, label) {
  range.setValue(label).setHorizontalAlignment('center').setVerticalAlignment('middle');
  const parts = String(label).split('\n');
  if (parts.length > 1 && /^\d{5,}$/.test(parts[1])) {
    const start = parts[0].length + 1;
    range.setRichTextValue(SpreadsheetApp.newRichTextValue().setText(label)
      .setTextStyle(start, start + parts[1].length, SpreadsheetApp.newTextStyle().setFontSize(7).build()).build());
  }
}

/**
 * Sets the planned dispatch day of ROs: dates = { batchId: 'yyyy-mm-dd' or '' (none) }. All lines of each batch get
 * it. (A RO with an appointment is dispatched by its appointment; this day is used while it has none.)
 */
function setDispatchDates(token, dates) {
  auth_(token, 'Planner');
  dates = dates || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const log = ensureLog_(); // adds the "Dispatch Date" heading to an older RO Log
    const all = readLog_();
    // Rows to change, written run by run (a batch's lines sit on consecutive rows), not cell by cell.
    const rows = [], changed = [], fixedRows = [];
    all.forEach(r => {
      if (!Object.prototype.hasOwnProperty.call(dates, r.batch)) return;
      const d = dates[r.batch] ? parseDate_(dates[r.batch]) : null;
      if (dates[r.batch] && !d) throw new Error('Bad date: ' + dates[r.batch]);
      rows.push({ row: r.row, v: d || '' });
      r.dispatch = d || '';
      // With an appointment, a day given here is set by hand: it is kept instead of the one from the appointment.
      r.dispatchFixed = !!(d && r.appt instanceof Date);
      fixedRows.push({ row: r.row, v: r.dispatchFixed ? 'Yes' : '' });
      if (r.status !== 'Cancelled') changed.push(r);
    });
    // The month-tab headings show the dispatch day: rewrite those of the ROs that changed (tabs are read first,
    // then everything is written in one go).
    try { refreshHeadings_(changed); } catch (e) { /* the dates are saved either way */ }
    writeRuns_(log, rows, L['Dispatch Date']);
    writeRuns_(log, fixedRows, L['Dispatch Fixed']);
    return { lines: rows.length, openROs: openROsOf_(all) };
  } finally {
    lock.releaseLock();
  }
}

/** Writes one column for many rows ({ row, v }), one setValues per run of consecutive rows. */
function writeRuns_(sh, rows, colIdx) {
  rows.sort((a, b) => a.row - b.row);
  for (let i = 0; i < rows.length;) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1].row === rows[j].row + 1) j++;
    sh.getRange(rows[i].row, colIdx + 1, j - i + 1, 1).setValues(rows.slice(i, j + 1).map(x => [x.v]));
    i = j + 1;
  }
}

/** ROs delivered in the last 45 days (calendar, Dashboard, and "Delivered, awaiting GRN" in the plan). */
function recentDeliveredOf_(all) {
  return all.filter(r => r.status === 'Delivered' && r.deliveredOn instanceof Date && r.deliveredOn.getTime() >= Date.now() - 45 * 864e5).map(publicRo_);
}

/** Open ROs (Planned / Created) for the page, from RO Log records already read. */
function openROsOf_(all) {
  return all.filter(r => OPEN_STATUSES.indexOf(r.status) >= 0).map(publicRo_);
}

/** Changes one line: qty, status or notes. The month tab follows (a cancelled line is taken out of it). */
/**
 * RO lines that are open again (marked Delivered by mistake, then set back to Planned / Shipped) after they had already
 * left the month tab: "Removed From Tab" is cleared and the RO is written into its month tab again (next free column of
 * its block, with its heading; a short-shipped line shows what was shipped). Log-only lines only get the date cleared.
 */
function restoreToTab_(lines) {
  const back = lines.filter(r => OPEN_STATUSES.indexOf(r.status) >= 0 && r.removedAt instanceof Date);
  if (!back.length) return [];
  const log = ensureLog_(), byTab = {}, warnings = [];
  back.forEach(r => {
    r.removedAt = '';
    log.getRange(r.row, L['Removed From Tab'] + 1).setValue('');
    if (r.logOnly) return;
    r.refs = [];
    log.getRange(r.row, L['Month Tab'] + 1).setValue('');
    log.getRange(r.row, L['Tab Refs'] + 1).setValue('[]');
    const tab = writeTabFor_(r.roDate instanceof Date ? r.roDate : new Date());
    if (!tab) { warnings.push('RO ' + (r.roNo || r.batch) + ': no month tab to put it back in.'); return; }
    const t = byTab[tab.name] = byTab[tab.name] || { tab: tab, todo: {} };
    (t.todo[r.batch] = t.todo[r.batch] || []).push(r);
  });
  Object.keys(byTab).forEach(k => { warnings.push.apply(warnings, writeBatchesToTab_(byTab[k].tab, byTab[k].todo)); });
  back.forEach(r => {
    const short = shortOf_(r);
    if (short > 0 && r.refs.length) { try { markShort_(r, short, r.shippedQty, r.qty); } catch (e) { /* the cell keeps the RO quantity */ } }
  });
  return warnings;
}

function updateROLine(token, key, changes) {
  const u = auth_(token, 'Planner');
  changes = changes || {};
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const all = readLog_();
    const r = all.filter(x => x.key === key)[0];
    if (!r) throw new Error('This RO line was not found. Reload the RO Log.');
    const log = sheet_(TAB.LOG);
    const warnings = [];
    const oldEff = r.status === 'Cancelled' ? 0 : r.qty;
    let qty = r.qty, status = r.status;
    if (changes.qty !== undefined) {
      qty = Math.round(Number(changes.qty));
      if (!(qty > 0)) throw new Error('Quantity must be more than 0. To remove a line, cancel it.');
    }
    if (changes.status !== undefined) {
      if (STATUSES.indexOf(changes.status) < 0) throw new Error('Unknown status.');
      status = changes.status;
    }
    const newEff = status === 'Cancelled' ? 0 : qty;
    const leftTab = newEff === 0 && oldEff > 0 && r.refs.length > 0; // cancelled: it leaves the month tab
    if (newEff !== oldEff) {
      r.refs.forEach(ref => {
        const sh = SpreadsheetApp.getActive().getSheetByName(ref.t);
        if (!sh) { warnings.push('Tab ' + ref.t + ' no longer exists.'); return; }
        const w = adjustCell_(sh, r.wh, r.group, r.item, r.sku, ref.c, newEff - oldEff);
        if (w) warnings.push(w);
      });
    }
    log.getRange(r.row, L['Qty'] + 1).setValue(qty);
    log.getRange(r.row, L['Status'] + 1).setValue(status);
    if (changes.notes !== undefined) log.getRange(r.row, L['Notes'] + 1).setValue(String(changes.notes));
    log.getRange(r.row, L['Updated At'] + 1, 1, 2).setValues([[new Date(), u.name || u.id]]);
    const wasDelivered = r.status === 'Delivered' && status !== 'Delivered';
    if (wasDelivered) { log.getRange(r.row, L['Delivered On'] + 1).setValue(''); r.deliveredOn = ''; }
    r.qty = qty; r.status = status;
    // Delivered by mistake and already out of the month tab: it goes back in.
    if (wasDelivered) { try { warnings.push.apply(warnings, restoreToTab_([r])); } catch (e) { warnings.push('It could not be put back into the month tab: ' + e.message + ' (Settings → Sync month tabs tries again).'); } }
    // A short-shipped line shows what was shipped in the month tab: after a quantity change it is set again.
    if (changes.qty !== undefined && shortOf_(r) > 0 && !r.removedAt) { try { markShort_(r, shortOf_(r), r.shippedQty, r.qty); } catch (e) { /* the cell keeps the sum */ } }
    if (changes.notes !== undefined) r.notes = String(changes.notes);
    if (changes.shortNote !== undefined) {
      // Why the not-sent part was not sent: kept in the RO Log and shown in the red cell's note in the month tab.
      r.shortNote = String(changes.shortNote || '').trim().slice(0, 500);
      log.getRange(r.row, L['Short Note'] + 1).setValue(r.shortNote);
      const short = shortOf_(r);
      if (short > 0 && !r.removedAt) {
        try { markShort_(r, short, r.shippedQty, r.qty); } catch (e) { warnings.push('The note could not be added to the month tab: ' + e.message); }
      }
    }
    if (status === 'Delivered' && changes.status === 'Delivered') { try { cleanupDelivered_(all); } catch (e) { /* the next opening tries again */ } }
    if (leftTab) tidyAfterRemoval_();
    return { warnings: warnings, rows: [publicRo_(r)], openROs: openROsOf_(all) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Changes a whole RO: all lines of one batch, or of several (batch = an id or a list of ids — a merged RO is one
 * batch per group): status, appointment date, Blinkit RO number, dispatch day. The month tab follows, and the RO
 * heading is rewritten. One request does it all; the answer carries the changed lines and the open ROs, so the
 * page does not have to read everything again.
 */
function updateBatch(token, batch, changes) {
  const u = auth_(token, 'Planner');
  changes = Object.assign({}, changes || {});
  // "Shipped (on a date)" from the RO Log: an open RO marked shipped by hand (status Planned on Blinkit, with its
  // Shipped On and dispatch day set to that date). Choosing "Planned (on Blinkit)" for a shipped RO un-ships it.
  let shipOn = null;
  if (changes.status === 'Shipped') {
    shipOn = parseDate_(changes.shippedOn);
    if (!shipOn) throw new Error('Enter the date it was shipped.');
    changes.status = 'Created';
    changes.dispatch = fmtDate_(shipOn);
  }
  const ids = Array.isArray(batch) ? batch.map(String) : [String(batch)];
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const all = readLog_();
    const lines = all.filter(x => ids.indexOf(x.batch) >= 0);
    if (!lines.length) throw new Error('This RO was not found. Reload the RO Log.');
    const log = changes.status !== undefined || changes.dispatch !== undefined || changes.appt !== undefined ? ensureLog_() : sheet_(TAB.LOG);
    const warnings = [];
    const now = new Date();
    if (changes.status !== undefined && STATUSES.indexOf(changes.status) < 0) throw new Error('Unknown status.');
    const delivered = changes.status === 'Delivered' ? parseDate_(changes.deliveredOn) : null;
    if (changes.status === 'Delivered' && !delivered) throw new Error('Enter the delivery date.');
    const dispatch = changes.dispatch !== undefined ? (changes.dispatch ? parseDate_(changes.dispatch) : '') : undefined;
    if (changes.dispatch && !dispatch) throw new Error('Bad date: ' + changes.dispatch);
    // Marked Delivered: Blinkit shows the goods in its stock only after its GRN (2–3 days). Until then the plan counts
    // them as "Delivered": the quantity actually shipped (Shipment Manager) and, to see when Blinkit has them, the
    // item's stock on Blinkit now (Formula Sheet), its "GRN base".
    let grnBase = {}, shipped = {};
    if (changes.status === 'Delivered') {
      try { grnBase = grnBases_(delivered, lines.map(r => whLoose_(r.wh) + '|' + Number(r.item))); } catch (e) { grnBase = {}; }
      try { shipped = shippedQtyMap_(lines.map(r => changes.roNo !== undefined ? String(changes.roNo) : r.roNo).filter(Boolean)); } catch (e) { warnings.push('Shipped quantities could not be read from the Shipment Manager (' + e.message + '); the RO quantities are used.'); }
    }
    const first = {}; // per batch: its first line (appointment / RO number when not changed)
    lines.forEach(r => { if (!first[r.batch]) first[r.batch] = r; });

    // 1. The month tab (read once per tab, written in one go).
    let leftTab = false; // an RO cancelled: it leaves the month tab, and the tidy-up runs at the end
    lines.forEach(r => {
      if (changes.status === undefined || changes.status === r.status) return;
      const oldEff = r.status === 'Cancelled' ? 0 : r.qty, newEff = changes.status === 'Cancelled' ? 0 : r.qty;
      if (newEff === oldEff) return;
      if (newEff === 0 && r.refs.length) leftTab = true;
      r.refs.forEach(ref => {
        const sh = SpreadsheetApp.getActive().getSheetByName(ref.t);
        const w = sh ? adjustCell_(sh, r.wh, r.group, r.item, r.sku, ref.c, newEff - oldEff) : 'Tab ' + ref.t + ' no longer exists.';
        if (w) warnings.push(w);
      });
    });

    // 2. The RO Log lines.
    lines.forEach(r => {
      const f = first[r.batch];
      const appt = changes.appt !== undefined ? parseDate_(changes.appt) : (f.appt instanceof Date ? f.appt : null);
      const roNo = changes.roNo !== undefined ? String(changes.roNo) : f.roNo;
      if (changes.status !== undefined && (changes.status === 'Delivered' || r.status === 'Delivered')) {
        // Delivered: keep the date (the quantities leave the month tab 2 days later); un-delivered: clear it.
        log.getRange(r.row, L['Delivered On'] + 1).setValue(changes.status === 'Delivered' ? delivered : '');
        const sq = changes.status === 'Delivered' ? shipped[String(changes.roNo !== undefined ? changes.roNo : r.roNo).trim() + '|' + r.item] : undefined;
        const gbx = changes.status === 'Delivered' ? grnBase[whLoose_(r.wh) + '|' + Number(r.item)] : undefined, gb = gbx ? gbx.stock : undefined;
        r.shippedQty = sq === undefined ? null : sq; r.grnBase = gb === undefined ? null : gb;
        log.getRange(r.row, L['Shipped Qty'] + 1, 1, 2).setValues([[r.shippedQty == null ? '' : r.shippedQty, r.grnBase == null ? '' : r.grnBase]]);
        r.grnBaseDate = r.grnBase == null ? '' : gbx.date;
        log.getRange(r.row, L['GRN Base Date'] + 1).setValue(r.grnBaseDate ? parseDate_(r.grnBaseDate) : '');
        r.deliveredOn = changes.status === 'Delivered' ? delivered : '';
      }
      if (changes.status !== undefined && changes.status !== r.status) {
        log.getRange(r.row, L['Status'] + 1).setValue(changes.status);
        r.status = changes.status;
      }
      if (shipOn) {
        // Set by hand: no sync window, so the sync keeps it until the Shipment Manager has a Dispatch Date.
        r.shippedOn = shipOn; r.shipSyncUntil = '';
        log.getRange(r.row, L['Shipped On'] + 1).setValue(shipOn);
        log.getRange(r.row, L['Ship Sync Until'] + 1).setValue('');
      } else if (changes.status === 'Created' && r.shippedOn instanceof Date) {
        r.shippedOn = ''; r.shipSyncUntil = '';
        log.getRange(r.row, L['Shipped On'] + 1).setValue('');
        log.getRange(r.row, L['Ship Sync Until'] + 1).setValue('');
      }
      const apptChanged = changes.appt !== undefined && fmtDate_(appt) !== fmtDate_(r.appt);
      if (dispatch !== undefined) {
        // A dispatch day given for an RO with an appointment is set by hand (kept instead of the appointment's);
        // an empty one follows the appointment again.
        r.dispatch = dispatch; r.dispatchFixed = !!(dispatch && (appt || shipOn));
        log.getRange(r.row, L['Dispatch Date'] + 1).setValue(dispatch);
        log.getRange(r.row, L['Dispatch Fixed'] + 1).setValue(r.dispatchFixed ? 'Yes' : '');
      } else if (apptChanged && r.dispatchFixed) {
        // A new appointment: the dispatch day follows it again.
        r.dispatchFixed = false;
        log.getRange(r.row, L['Dispatch Fixed'] + 1).setValue('');
      }
      log.getRange(r.row, L['Appointment Date'] + 1, 1, 2).setValues([[appt || '', roNo]]);
      log.getRange(r.row, L['Updated At'] + 1, 1, 2).setValues([[now, u.name || u.id]]);
      r.appt = appt || ''; r.roNo = roNo;
    });

    // Delivered by mistake and set back to Planned / Shipped after it had left the month tab: it goes back in.
    if (changes.status !== undefined && changes.status !== 'Delivered') {
      try { warnings.push.apply(warnings, restoreToTab_(lines)); } catch (e) { warnings.push('The RO could not be put back into the month tab: ' + e.message + ' (Settings → Sync month tabs tries again).'); }
    }
    // 3. The RO headings (RO number, dispatch day - appointment).
    if (changes.appt !== undefined || changes.roNo !== undefined || changes.dispatch !== undefined) {
      try { refreshHeadings_(lines.filter(r => r.status !== 'Cancelled')); } catch (e) { warnings.push('The RO heading in the month tab could not be updated: ' + e.message); }
    }
    // Marked Delivered: the delivered clean-up runs at once (a delivery 2+ days ago, or already in Blinkit's stock, leaves the tab now).
    // (the log read above, already up to date, is reused; the open ROs don't change when a delivered one leaves the tab)
    if (changes.status === 'Delivered') { try { cleanupDelivered_(all); } catch (e) { /* the next opening tries again */ } return { warnings: warnings, rows: lines.map(publicRo_), openROs: openROsOf_(all) }; }
    if (leftTab) tidyAfterRemoval_();
    return { warnings: warnings, rows: lines.map(publicRo_), openROs: openROsOf_(all) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Blinkit closed a warehouse and moved an RO, often already shipped, to another one under a new RO number, with the same
 * quantities. One call moves it everywhere: the Shipment Manager first (its PO, shipment, invoice record and POD), then the
 * RO Log and the month tab. Status, dates and shipped quantities stay.
 * o = { roNo, newNo, wh, smWh, okGst }. When the Shipment Manager has a question ({ ask: 'warehouse' | 'gst' }) nothing is
 * changed anywhere; the page asks again with smWh / okGst.
 */
function moveRo(token, o) {
  const u = auth_(token, 'Planner');
  o = o || {};
  const from = String(o.roNo || '').trim(), to = String(o.newNo || '').replace(/\s+/g, '');
  if (!from) throw new Error('This RO has no RO number yet.');
  if (!/^\d{6,20}$/.test(to)) throw new Error('Enter the new RO number, digits only.');
  if (to === from) throw new Error('The new RO number is the same as the old one.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const all = readLog_(), lines = all.filter(r => r.roNo.trim() === from && r.status !== 'Cancelled');
    if (!lines.length) throw new Error('RO ' + from + ' was not found. Reload the page.');
    if (lines.some(r => OPEN_STATUSES.indexOf(r.status) < 0)) throw new Error('RO ' + from + ' is already delivered, so it cannot be moved.');
    const there = all.filter(r => r.roNo.trim() === to && r.status !== 'Cancelled');
    if (there.length) throw new Error('RO ' + to + ' is already in Orders (' + there[0].wh + '). Cancel that one first, then move this RO.');
    const newest = monthTabs_()[0], wh = newest ? blockWarehouses_(newest.sheet).filter(w => whNorm_(w) === whNorm_(o.wh))[0] : '';
    if (!wh) throw new Error('Choose a warehouse that is in the Blinkit Sheet\'s month tab. A new one is added in Settings, Blinkit Sheet.');
    const old = lines[0].wh;
    if (lines.some(r => whNorm_(r.wh) === whNorm_(wh))) throw new Error('RO ' + from + ' is already at ' + wh + '.');

    // The Shipment Manager, before anything is written here (this function may start again while it is asked, so no try around it).
    const sm = smCall_({ op: 'move', from: from, to: to, warehouse: wh, warehouseName: String(o.smWh || ''), okGst: !!o.okGst, by: (u.name || u.id) + ' (Planner)' });
    if (sm.ask) return { ask: sm.ask, warehouses: sm.warehouses || [], message: sm.message || '' };
    if (!sm.success || !sm.moved) throw new Error('Nothing was moved. ' + (sm.message || 'The Shipment Manager does not know this request yet. Try again in a few minutes.'));

    const log = ensureLog_(), now = new Date(), warnings = (sm.warnings || []).slice(), cols = {}, todo = {};
    const note = 'Moved from ' + old + ', RO ' + from;
    // 1. Out of the old warehouse's block.
    lines.forEach(r => r.refs.forEach(ref => {
      const sh = isFrozen_(ref.t) ? null : SpreadsheetApp.getActive().getSheetByName(ref.t);
      if (!sh || r.logOnly) return;
      adjustCell_(sh, r.wh, r.group, r.item, r.sku, ref.c, -r.qty);
      cols[ref.t + '|' + r.group + '|' + ref.c] = { sh: sh, wh: r.wh, group: r.group, c: ref.c };
    }));
    clearEmptyHeads_(cols);
    // 2. The RO Log.
    lines.forEach(r => {
      r.wh = wh; r.roNo = to; r.notes = r.notes ? r.notes + '; ' + note : note; r.updatedAt = now; r.updatedBy = u.name || u.id;
      log.getRange(r.row, L['Warehouse'] + 1).setValue(wh);
      log.getRange(r.row, L['Blinkit RO No.'] + 1).setValue(to);
      log.getRange(r.row, L['Notes'] + 1).setValue(r.notes);
      log.getRange(r.row, L['Updated At'] + 1, 1, 2).setValues([[now, r.updatedBy]]);
      if (r.logOnly) return;
      r.refs = [];
      log.getRange(r.row, L['Month Tab'] + 1).setValue('');
      log.getRange(r.row, L['Tab Refs'] + 1).setValue('[]');
      (todo[r.batch] = todo[r.batch] || []).push(r);
    });
    // 3. Into the new warehouse's block; a line shipped short shows what was shipped, as before.
    const tab = writeTabFor_(lines[0].roDate instanceof Date ? lines[0].roDate : now);
    if (tab) warnings.push.apply(warnings, writeBatchesToTab_(tab, todo));
    lines.forEach(r => { if (shortOf_(r) > 0 && r.refs.length) markShort_(r, shortOf_(r), r.shippedQty, r.qty); });
    if (Object.keys(cols).length) tidyAfterRemoval_();
    return { ok: true, wh: wh, smWh: sm.warehouse || '', shipments: sm.shipments || 0, warnings: warnings, rows: lines.map(publicRo_), openROs: openROsOf_(all) };
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- Month tabs ---------------- */

/** Month tabs such as "Oct 2026", "Sept 2026", "January 2026", newest first. */
let MONTH_TABS_ = null;
function monthTabs_() {
  if (MONTH_TABS_) return MONTH_TABS_;
  const out = [];
  SpreadsheetApp.getActive().getSheets().forEach(sh => {
    const m = sh.getName().trim().match(/^([A-Za-z]+)[\s-]*(\d{4})$/);
    if (!m) return;
    const word = m[1].slice(0, 3).toLowerCase();
    const mi = MONTHS.findIndex(n => n.slice(0, 3).toLowerCase() === word);
    if (mi < 0) return;
    out.push({ name: sh.getName(), sheet: sh, key: Number(m[2]) * 12 + mi });
  });
  MONTH_TABS_ = out.sort((a, b) => b.key - a.key);
  return MONTH_TABS_;
}

function monthTabFor_(d) {
  const key = d.getFullYear() * 12 + d.getMonth();
  return monthTabs_().filter(t => t.key === key)[0] || null;
}

/** Rows of a warehouse block: title row, heading row, item rows by item ID, and the block's last row. */
function findBlock_(values, wh, group) {
  const title = (wh + '-' + group).toLowerCase().replace(/\s+/g, ' ');
  let start = -1, end = values.length - 1;
  for (let i = 0; i < values.length; i++) {
    const a = typeof values[i][0] === 'string' ? values[i][0].trim() : '';
    if (start < 0) {
      if (a && a.toLowerCase().replace(/\s+/g, ' ') === title) start = i;
    } else if (a && BLOCK_RE.test(a)) { end = i - 1; break; }
  }
  if (start < 0) return null;
  const items = {};
  let firstItem = -1, lastItem = -1;
  for (let i = start + 1; i <= end; i++) {
    const a = values[i][0];
    if (typeof a === 'number' && a > 1000) {
      if (items[a] === undefined) items[a] = i;
      if (firstItem < 0) firstItem = i;
      lastItem = i;
    }
  }
  // The RO headings sit on the title row in some blocks and on the rows below it in others.
  let headRow = start;
  let titleHasHeads = false;
  for (let c = FIRST_RO_COL - 1; c < values[start].length; c++) if (String(values[start][c] || '') !== '') titleHasHeads = true;
  if (!titleHasHeads) headRow = firstItem > start + 1 ? firstItem - 1 : start;
  return { start: start, end: end, items: items, firstItem: firstItem, lastItem: lastItem, headRow: headRow };
}

/** findBlock_, but a missing group block falls back to GROUP_FALLBACK (b.group = the block actually used). */
function blockFor_(values, wh, group) {
  const tries = [group].concat(GROUP_FALLBACK[group] || []);
  for (let i = 0; i < tries.length; i++) {
    const b = findBlock_(values, wh, tries[i]);
    if (b) { b.group = tries[i]; return b; }
  }
  return null;
}

function readBlockValues_(sh) {
  return sh.getRange(1, 1, Math.max(1, sh.getLastRow()), FIRST_RO_COL - 1 + roColCount_(sh)).getValues();
}

/** Column letter of a 1-based column number (4 → D, 27 → AA). */
function colLetter_(n) { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }
function colNumber_(letters) { let n = 0; String(letters).toUpperCase().split('').forEach(ch => { n = n * 26 + ch.charCodeAt(0) - 64; }); return n; }

/** How many RO columns a month tab has: D–H, plus every column the planner added (marked in row 1). */
let RO_N_ = {};
function roColCount_(sh) {
  const k = sh.getName();
  if (RO_N_[k]) return RO_N_[k];
  const width = Math.max(0, Math.min(80, sh.getMaxColumns() - FIRST_RO_COL + 1));
  const notes = width ? sh.getRange(1, FIRST_RO_COL, 1, width).getNotes()[0] : [];
  const marked = BASE_RO_COLS + notes.filter(n => String(n || '').indexOf(RO_COL_NOTE) === 0).length;
  return (RO_N_[k] = Math.min(marked, colsBeforeFormulas_(sh, marked)));
}
/**
 * How many of the first n columns from D on come before the sheet's own formula columns (days with ROs, D A, stock out
 * days). RO cells hold typed quantities, so a column where most item rows have a formula is never an RO column: it must
 * not be moved, emptied or written into, even when the tab has fewer RO columns than D–H.
 */
function colsBeforeFormulas_(sh, n) {
  const rows = sh.getLastRow(), w = Math.min(n, sh.getMaxColumns() - FIRST_RO_COL + 1);
  if (rows < 1 || w < 1) return n;
  const ids = sh.getRange(1, 1, rows, 1).getValues(), forms = sh.getRange(1, FIRST_RO_COL, rows, w).getFormulas();
  const items = forms.filter((f, i) => typeof ids[i][0] === 'number' && ids[i][0] > 1000);
  for (let c = 0; c < w; c++) if (items.filter(f => f[c]).length > items.length / 2) return Math.max(1, c);
  return n;
}
/** The tab's RO column letters: D, E, F, G, H (+ added ones). */
function roCols_(sh) {
  const out = [];
  for (let i = 0; i < roColCount_(sh); i++) out.push(colLetter_(FIRST_RO_COL + i));
  return out;
}

/*
 * Tab references ({ t: tab, c: column letter }) of RO Log lines read or made in this request. When a column is
 * inserted, the ones at or right of it move one column right, in memory and in the RO Log.
 */
let REF_OBJS_ = [];
function mkRef_(t, c) { const r = { t: t, c: c }; REF_OBJS_.push(r); return r; }
function refsText_(refs) { return refs.map(x => x.t + ' (' + x.c + ')').join(', '); }

/**
 * Every RO column of the tab is used in a block: insert one more. It goes in just before the last RO column (so a
 * formula over D:H grows to take it in), formatted like it and marked in row 1; the RO in the old last column moves
 * one column right (the RO Log follows). Returns the new column's 0-based index among the RO columns.
 */
function addRoColumn_(sh) {
  const n = roColCount_(sh), last = FIRST_RO_COL + n - 1, name = sh.getName();
  const fromLetter = colLetter_(last);
  sh.insertColumnBefore(last);              // new empty column at `last`; the old last RO column moves to last + 1
  const rows = sh.getMaxRows();
  sh.getRange(1, last + 1, rows, 1).copyTo(sh.getRange(1, last, rows, 1), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false);
  sh.setColumnWidth(last, sh.getColumnWidth(last + 1));
  sh.getRange(1, last).setNote(RO_COL_NOTE);
  RO_N_[name] = n + 1;
  delete TABV_[name];
  // The daily inventory updater (same project) remembers the columns of its last upload by letter for "Undo Last
  // Upload". Columns at or right of the insert moved one to the right: move its letters along.
  try {
    const dp = PropertiesService.getDocumentProperties(), raw = dp.getProperty('BLINKIT_UNDO_META');
    if (raw) {
      const um = JSON.parse(raw);
      if (um && um.mainSheetName === name) {
        ['sourceCol', 'targetCol'].forEach(k => { if (um[k] && colNumber_(um[k]) >= last) um[k] = colLetter_(colNumber_(um[k]) + 1); });
        dp.setProperty('BLINKIT_UNDO_META', JSON.stringify(um));
      }
    }
  } catch (e) { /* the RO column is added either way */ }
  // References to columns at or right of the insert move one column right:
  const log = sheet_(TAB.LOG), fresh = readLog_(); // (its references join REF_OBJS_)
  const moved = new Set();
  REF_OBJS_.forEach(ref => {                         // …everything read or made in this request…
    if (!moved.has(ref) && ref.t === name && colNumber_(ref.c) >= last) { ref.c = colLetter_(colNumber_(ref.c) + 1); moved.add(ref); }
  });
  fresh.forEach(r => {                               // …and the RO Log as saved.
    if (!r.refs.some(x => moved.has(x))) return;
    log.getRange(r.row, L['Month Tab'] + 1).setValue(refsText_(r.refs));
    log.getRange(r.row, L['Tab Refs'] + 1).setValue(JSON.stringify(r.refs));
  });
  return n - 1;
}

/*
 * Columns A–H of a month tab, read once per request and kept in step with what this request writes, so many RO
 * changes in one save cost one read of the tab (a read in between writes makes Sheets apply them one by one).
 */
let TABV_ = {};
function tabValues_(sh) {
  const k = sh.getName();
  return TABV_[k] || (TABV_[k] = readBlockValues_(sh));
}
/** Writes a value into the tab (row i, column c, both 0-based as in tabValues_) and into the copy. */
function setTabValue_(sh, i, c, v) {
  sh.getRange(i + 1, c + 1).setValue(v);
  const vals = TABV_[sh.getName()];
  if (vals && vals[i]) vals[i][c] = v;
}
/** An RO heading into the tab (centred, RO number small) and into the copy. */
function setTabLabel_(sh, i, c, label) {
  writeLabel_(sh.getRange(i + 1, c + 1), label);
  const vals = TABV_[sh.getName()];
  if (vals && vals[i]) vals[i][c] = label;
}

/**
 * Writes one RO (several items) into the next free RO column (D–H, plus added ones) of the warehouse block; when all
 * are used, a new RO column is added to the tab (addRoColumn_).
 * A column is free when no item row of the block has a quantity in it. A missing item gets its own row,
 * copied from the item row above so the formulas in columns I onwards keep working.
 */
/**
 * same (optional): one object per RO, shared by its group batches. When a batch lands in a block where another batch
 * of the same RO already took a column (e.g. TBG falling back into the TBO block), it goes into that column too —
 * one RO = one column per block — as long as its own rows there are empty.
 */
function writeBatch_(sh, wh, group, lines, label, same) {
  const warnings = [];
  let v = tabValues_(sh);
  let b = blockFor_(v, wh, group);
  if (!b) return { col: '', warnings: ['No block "' + wh + '-' + group + '" in tab ' + sh.getName() + '. Saved in the RO Log only.'] };
  if (b.group !== group) warnings.push('No "' + wh + '-' + group + '" block in ' + sh.getName() + ', so it went into the ' + b.group + ' block.');

  const missing = lines.filter(l => b.items[l.item] === undefined);
  if (missing.length) {
    missing.forEach(l => { insertItemRow_(sh, b, l.item, l.sku); v = tabValues_(sh); b = blockFor_(v, wh, group); });
    warnings.push('Added a row for ' + missing.map(l => l.sku || l.item).join(', ') + ' (it was not in this block).');
  }

  let col = -1;
  const nCols = roColCount_(sh), sameKey = sh.getName() + '|' + whNorm_(wh) + '|' + b.group;
  if (same && same[sameKey]) {
    const c0 = roCols_(sh).indexOf(same[sameKey]), ci0 = FIRST_RO_COL - 1 + c0;
    if (c0 >= 0 && lines.every(l => { const x = v[b.items[l.item]][ci0]; return x === '' || x === null; })) col = c0;
  }
  for (let c = 0; c < nCols && col < 0; c++) {
    const ci = FIRST_RO_COL - 1 + c;
    let used = false;
    for (let i = b.start + 1; i <= b.end; i++) {
      const a = v[i][0];
      if (typeof a === 'number' && a > 1000 && v[i][ci] !== '' && v[i][ci] !== null) { used = true; break; }
    }
    if (!used) { col = c; break; }
  }
  if (col < 0) {
    // Every RO column of this block is used: the tab gets one more (for every block), and the RO goes in it.
    col = addRoColumn_(sh);
    v = tabValues_(sh); b = blockFor_(v, wh, group);
    warnings.push('Columns ' + colLetter_(FIRST_RO_COL) + '–' + colLetter_(FIRST_RO_COL + col) + ' were full, so a new RO column ' +
      colLetter_(FIRST_RO_COL + col) + ' was added to ' + sh.getName() + ' (the RO that was in ' + colLetter_(FIRST_RO_COL + col) + ' is now in ' + colLetter_(FIRST_RO_COL + col + 1) + ').');
  }
  const ci = FIRST_RO_COL - 1 + col;
  lines.forEach(l => { setTabValue_(sh, b.items[l.item], ci, l.qty); });
  setTabLabel_(sh, b.headRow, ci, label);
  if (same) same[sameKey] = colLetter_(FIRST_RO_COL + col);
  return { col: colLetter_(FIRST_RO_COL + col), warnings: warnings };
}

/** Clears RO columns just written by writeBatch_ (quantities and heading). Returns true when all were cleared. */
function undoTabWrites_(written) {
  let ok = true;
  written.forEach(w => {
    try {
      delete TABV_[w.sh.getName()];
      const ci = roCols_(w.sh).indexOf(w.col), b = blockFor_(tabValues_(w.sh), w.wh, w.group);
      if (ci < 0 || !b) { ok = false; return; }
      const c = FIRST_RO_COL - 1 + ci;
      w.lines.forEach(l => { if (b.items[l.item] !== undefined) setTabValue_(w.sh, b.items[l.item], c, ''); });
      setTabLabel_(w.sh, b.headRow, c, '');
    } catch (e) { ok = false; }
  });
  return ok;
}

function insertItemRow_(sh, b, item, sku) {
  delete TABV_[sh.getName()]; // rows move: read the tab again next time
  const after = (b.lastItem >= 0 ? b.lastItem : b.headRow) + 1; // 1-based row to insert after
  sh.insertRowAfter(after);
  if (b.lastItem >= 0) fillNewItemRow_(sh, after, after + 1);
  sh.getRange(after + 1, 1, 1, 2).setValues([[item, sku || '']]);
  const n = roColCount_(sh), ro = sh.getRange(after + 1, FIRST_RO_COL, 1, n);
  ro.clearContent(); ro.clearNote(); ro.setFontColor(null).setFontWeight(null);
}

// A day column's heading (rows above the first block): a date, or text such as "26/11", "26-11-2026", "26 Nov".
const DAY_HEAD_RE = /^\s*\d{1,2}\s*[\/\-. ]\s*(\d{1,2}|[A-Za-z]{3,})/;
/**
 * The columns right of the RO columns: which are day columns (their heading is a date) and which day column is the
 * current one (the rightmost day column the row `srcRow` has something in — where the daily updater's formula is).
 */
function dayLayout_(sh, srcRow) {
  const width = sh.getLastColumn(), roEnd = FIRST_RO_COL + roColCount_(sh) - 1; // 1-based last RO column
  const headRows = Math.max(1, Math.min(5, srcRow - 1));
  const head = sh.getRange(1, 1, headRows, width).getValues();
  const isDay = c => head.some(r => { const v = r[c - 1]; return v instanceof Date || DAY_HEAD_RE.test(String(v == null ? '' : v)); });
  const src = sh.getRange(srcRow, 1, 1, width), vals = src.getValues()[0], forms = src.getFormulas()[0];
  let current = 0, anyDay = false;
  for (let c = roEnd + 1; c <= width; c++) {
    if (!isDay(c)) continue;
    anyDay = true;
    if (forms[c - 1] || (vals[c - 1] !== '' && vals[c - 1] !== null)) current = c;
  }
  if (!anyDay) for (let c = width; c > roEnd; c--) if (forms[c - 1]) { current = c; break; } // no dated headings: the last formula
  return { width: width, roEnd: roEnd, isDay: isDay, anyDay: anyDay, current: current, forms: forms };
}

/**
 * A new item row (`row`, just inserted under `srcRow`, the item row above) gets the row above's layout: formats and
 * formulas copied like a normal copy-paste (so they keep working), then: every earlier day 0, the current day the
 * formula from the row above, later days empty; other columns keep only formulas (no copied numbers of the other
 * item). Anything still showing an error (except the current day) becomes 0.
 */
function fillNewItemRow_(sh, srcRow, row) {
  const L0 = dayLayout_(sh, srcRow), w = L0.width;
  sh.getRange(srcRow, 1, 1, w).copyTo(sh.getRange(row, 1, 1, w));
  const out = sh.getRange(row, 1, 1, w), vals = out.getValues()[0], forms = out.getFormulas()[0];
  const next = vals.map((v, i) => forms[i] ? null : v); // null = keep the copied formula
  for (let c = 3; c <= w; c++) {
    if (c >= FIRST_RO_COL && c <= L0.roEnd) { next[c - 1] = ''; continue; }        // RO columns: cleared
    const day = L0.anyDay ? L0.isDay(c) : (c > L0.roEnd && c < L0.current);
    if (day && L0.current && c < L0.current) next[c - 1] = 0;                        // earlier days: 0
    else if (day && c > L0.current) next[c - 1] = '';                                // later days: empty
    else if (c === L0.current) next[c - 1] = null;                                   // the current day: formula
    else if (!forms[c - 1]) next[c - 1] = '';                                        // other columns: no copied numbers
  }
  // One write: a kept formula is written back as its (already adjusted) formula text.
  out.setValues([next.map((v, i) => v === null ? forms[i] : v)]);
  SpreadsheetApp.flush();
  // Safety net: an error left in any column but the current day becomes 0.
  const shown = sh.getRange(row, 1, 1, w).getDisplayValues()[0];
  shown.forEach((s, i) => { if (i + 1 > L0.roEnd && i + 1 !== L0.current && /^#[A-Z0-9\/!?]+/.test(String(s))) sh.getRange(row, i + 1).setValue(0); });
}

/**
 * Once per month tab: item rows added earlier whose day columns show an error (#ERROR!, #N/A, #REF!…) — earlier days
 * become 0, and the current day (and a total-type column) with an error gets the formula of the item row above again.
 */
function repairItemRows_(sh) {
  const props = PropertiesService.getScriptProperties(), key = 'ROWFIX1_' + sh.getName();
  if (props.getProperty(key)) return 0;
  const last = sh.getLastRow(), w = sh.getLastColumn();
  if (last < 2) return 0;
  const vals = sh.getRange(1, 1, last, w).getValues(), shown = sh.getRange(1, 1, last, w).getDisplayValues();
  const isErr = s => /^#[A-Z0-9\/!?]+/.test(String(s));
  let fixed = 0, layout = null;
  for (let i = 1; i < last; i++) {
    if (!(typeof vals[i][0] === 'number' && vals[i][0] > 1000)) continue;
    if (!shown[i].some((s, c) => c >= FIRST_RO_COL && isErr(s))) continue;
    // The nearest item row above without errors gives the layout and the current day's formula.
    let src = -1;
    for (let k = i - 1; k >= 1; k--) if (typeof vals[k][0] === 'number' && vals[k][0] > 1000 && !shown[k].some(isErr)) { src = k; break; }
    if (src < 0) continue;
    layout = dayLayout_(sh, src + 1);
    for (let c = layout.roEnd + 1; c <= w; c++) {
      if (!isErr(shown[i][c - 1])) continue;
      // The current day, and a non-day column with a formula above (e.g. a total): that formula again; a day: 0.
      const dayCol = layout.anyDay ? layout.isDay(c) : c < layout.current;
      if (c === layout.current || (!dayCol && layout.forms[c - 1])) sh.getRange(src + 1, c).copyTo(sh.getRange(i + 1, c));
      else sh.getRange(i + 1, c).setValue(0);
    }
    fixed++;
  }
  props.setProperty(key, String(new Date().getTime()));
  return fixed;
}

/** Adds delta to an item's cell in an RO column (to change or cancel a line). Returns a warning or ''. */
function adjustCell_(sh, wh, group, item, sku, colLetter, delta) {
  const ci = roCols_(sh).indexOf(colLetter);
  if (ci < 0 || !delta) return '';
  let v = tabValues_(sh);
  let b = blockFor_(v, wh, group);
  if (!b) return 'Block ' + wh + '-' + group + ' not found in ' + sh.getName() + '.';
  if (b.items[item] === undefined) {
    if (delta < 0) return '';
    insertItemRow_(sh, b, item, sku);
    v = tabValues_(sh); b = blockFor_(v, wh, group);
  }
  const i = b.items[item], c = FIRST_RO_COL - 1 + ci;
  const next = (Number(v[i][c]) || 0) + delta;
  setTabValue_(sh, i, c, next > 0 ? next : '');
  if (!(next > 0)) { const cell = sh.getRange(i + 1, c + 1); cell.clearNote(); cell.clearFormat(); } // the RO left this cell: no mark or formatting left
  return '';
}

/**
 * The RO's cell for this item in its month tab(s) when the Shipment Manager has its shipment: not all sent → the
 * cell shows the quantity actually shipped (0 when nothing went), red and bold, with a note "Ordered Y — shipped X,
 * Z not sent" (+ "Why: …" when noted in the RO Log). All sent again → back to the ordered quantity, normal.
 */
function markShort_(r, short, shipped, ordered) {
  r.refs.forEach(ref => {
    const sh = SpreadsheetApp.getActive().getSheetByName(ref.t); if (!sh) return;
    const ci = roCols_(sh).indexOf(ref.c), v = tabValues_(sh), b = blockFor_(v, r.wh, r.group);
    if (ci < 0 || !b || b.items[r.item] === undefined) return;
    const i = b.items[r.item], c = FIRST_RO_COL - 1 + ci, cell = sh.getRange(i + 1, c + 1);
    if (short > 0) {
      setTabValue_(sh, i, c, Math.max(0, Number(shipped) || 0));
      cell.setFontColor('#d00000').setFontWeight('bold').setNote('Ordered ' + ordered + ' — shipped ' + (Number(shipped) || 0) + ', ' + short +
        ' not sent (Shipment Manager). The planner counts only what was shipped.' + (r.shortNote ? '\nWhy: ' + r.shortNote : ''));
    } else if (cell.getNote()) {
      // Was marked short before: the ordered quantity again.
      setTabValue_(sh, i, c, ordered > 0 ? ordered : '');
      cell.setFontColor(null).setFontWeight(null).setNote('');
    }
  });
}

/*
 * RO columns locked (Settings "Lock RO Columns", default Yes). For an installable trigger: Apps Script → Triggers →
 * add → function guardRoEdits, event source "From spreadsheet", event type "On edit". When someone types, pastes or
 * deletes a value in a month tab's RO columns (D up to the last RO column), it is put back at once; colours, borders
 * and other formatting stay as they made them (formatting does not fire "On edit"). The planner's own writes and the
 * daily updater's are not edits by a person, so they are never touched.
 *  - One cell: its value before the edit comes back (an RO heading with its small RO number).
 *  - Several cells (paste, fill, delete): each cell is rebuilt from the RO Log (quantity, or what was shipped when it
 *    was shipped short; the RO heading). A cell the RO Log knows nothing about is emptied.
 */
function guardRoEdits(e) {
  if (!e || !e.range) return;
  if (maintenance_()) return; // paused during Maintenance: the Super Admin may fix RO cells by hand
  const rg = e.range, sh = rg.getSheet(), name = sh.getName();
  if (!/^[A-Za-z]+[\s-]*\d{4}$/.test(name.trim()) || !monthTabs_().some(x => x.name === name) || isFrozen_(name)) return;
  const first = FIRST_RO_COL, last = FIRST_RO_COL + roColCount_(sh) - 1;
  const c1 = Math.max(rg.getColumn(), first), c2 = Math.min(rg.getLastColumn(), last);
  if (c1 > c2) return;
  if (!getSettings_().lockRo) return;
  const r1 = rg.getRow(), r2 = rg.getLastRow();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let fixed = 0;
  try {
    if (rg.getNumRows() === 1 && rg.getNumColumns() === 1) {
      const cell = sh.getRange(r1, c1), old = e.oldValue;
      if (old === undefined || old === null || old === '') cell.clearContent();
      else if (/^RO \d{1,2} [A-Z]{3}/i.test(String(old))) writeLabel_(cell, String(old));
      else cell.setValue(old);
      fixed = 1;
    } else {
      const want = expectedRoCells_(sh);
      const cur = sh.getRange(r1, c1, r2 - r1 + 1, c2 - c1 + 1).getValues();
      for (let i = 0; i < cur.length; i++) {
        for (let j = 0; j < cur[i].length; j++) {
          const row = r1 + i, col = c1 + j, w = want[row + '|' + col], now = cur[i][j], cell = sh.getRange(row, col);
          if (w === undefined) { if (now !== '') { cell.clearContent(); fixed++; } continue; }
          if (w && w.label !== undefined) { if (String(now) !== w.label) { writeLabel_(cell, w.label); fixed++; } continue; }
          if (Number(now) !== w || now === '') { cell.setValue(w); fixed++; }
        }
      }
    }
  } finally { lock.releaseLock(); }
  if (fixed) {
    try {
      SpreadsheetApp.getActive().toast('The RO columns are locked, so that change was put back. Colours are fine. Change ROs in the Blinkit Planner.', '🔒 RO columns', 6);
    } catch (err) { /* the value is back either way */ }
  }
}

/** What the RO Log says the RO columns of a month tab hold: { 'row|col' (1-based): quantity, or { label } for a heading }. */
function expectedRoCells_(sh) {
  const name = sh.getName(), v = readBlockValues_(sh), cols = roCols_(sh), want = {};
  readLog_().forEach(r => {
    if (r.status === 'Cancelled' || r.removedAt instanceof Date || r.logOnly) return;
    r.refs.forEach(ref => {
      if (ref.t !== name) return;
      const ci = cols.indexOf(ref.c), b = ci < 0 ? null : blockFor_(v, r.wh, r.group);
      if (!b) return;
      const col = FIRST_RO_COL + ci;
      want[(b.headRow + 1) + '|' + col] = { label: roLabelOf_(r) };
      if (b.items[r.item] === undefined) return;
      const k = (b.items[r.item] + 1) + '|' + col, q = shortOf_(r) > 0 ? Math.max(0, Number(r.shippedQty) || 0) : r.qty;
      want[k] = (typeof want[k] === 'number' ? want[k] : 0) + q;
    });
  });
  return want;
}

/**
 * Once: cells marked short before the month tab showed the shipped quantity (they still show the ordered one) get
 * the shipped quantity now. Runs with the Shipment Manager sync; a Script Property remembers it was done.
 */
function refreshShortCells_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('SHORT_CELLS_V2')) return 0;
  let n = 0;
  readLog_().forEach(r => {
    const short = shortOf_(r);
    if (short > 0 && !r.removedAt && r.refs.length) { try { markShort_(r, short, r.shippedQty, r.qty); n++; } catch (e) { /* next time */ } }
  });
  props.setProperty('SHORT_CELLS_V2', String(new Date().getTime()));
  return n;
}

function setBatchLabel_(sh, wh, group, colLetter, label) {
  const ci = roCols_(sh).indexOf(colLetter);
  if (ci < 0) return;
  const b = blockFor_(tabValues_(sh), wh, group);
  if (b) setTabLabel_(sh, b.headRow, FIRST_RO_COL - 1 + ci, label);
}

/**
 * Starts a month: creates its tab by copying the newest month tab (columns D–H emptied, everything else kept)
 * if it does not exist yet, then copies in the open ROs of the last "Carry Over Days" of the previous month and
 * writes any RO of this month that is not in a tab yet.  month = 'yyyy-mm'.
 */
function startMonth(token, month) {
  auth_(token, 'Admin');
  const m = String(month || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) throw new Error('Pick a month.');
  const y = Number(m[1]), mi = Number(m[2]) - 1;
  const first = new Date(y, mi, 1, 12);
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const out = { created: false, tab: '', carried: 0, written: 0, warnings: [] };
    let tab = monthTabFor_(first);
    if (!tab) {
      const src = monthTabs_()[0];
      if (!src) throw new Error('There is no month tab to copy from.');
      const ss = SpreadsheetApp.getActive();
      const name = MONTH_TAB_NAMES[mi] + ' ' + y;
      // 1. An exact copy: every column (D–H with its ROs too), formulas, notes and formatting.
      const copy = src.sheet.copyTo(ss).setName(name);
      ss.setActiveSheet(copy);
      ss.moveActiveSheet(src.sheet.getIndex() + 1);
      MONTH_TABS_ = null;
      tab = { name: name, sheet: copy };
      // 2. The old tab is frozen: its formulas become their values, and editing it warns.
      freezeTab_(src.sheet);
      // 3. Every RO in the old tab now lives in the new one (same column): all later changes go there.
      out.moved = moveRefs_(src.name, name);
      out.created = true;
      out.frozen = src.name;
      out.warnings.push('Created "' + name + '" as an exact copy of "' + src.name + '" (its ROs, formulas and columns I onwards too). ' +
        '"' + src.name + '" is frozen: values only, no formulas. ' + out.moved + ' RO line(s) now follow in "' + name + '".');
    }
    out.tab = tab.name;
    const s = getSettings_();
    const carryFrom = new Date(first.getTime() - s.carryDays * 864e5);
    const nextFirst = new Date(y, mi + 1, 1, 12);
    const log = readLog_();
    const todo = {};
    log.forEach(r => {
      if (OPEN_STATUSES.indexOf(r.status) < 0 || !(r.roDate instanceof Date) || r.logOnly) return;
      if (r.refs.some(x => x.t === tab.name)) return;
      if (out.created && r.refs.length) return; // in a tab already (moved along with the copy)
      const inMonth = r.roDate >= new Date(y, mi, 1) && r.roDate < nextFirst;
      const carry = r.roDate >= carryFrom && r.roDate < new Date(y, mi, 1);
      if (!inMonth && !carry) return;
      (todo[r.batch] = todo[r.batch] || []).push(r);
      if (carry) out.carried++; else out.written++;
    });
    out.warnings = out.warnings.concat(writeBatchesToTab_(tab, todo));
    return out;
  } finally {
    lock.releaseLock();
  }
}

/* ---- Frozen month tabs (the month before, once Start new month made the next one) ---- */
function frozenTabs_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('FROZEN_TABS') || '[]'); } catch (e) { return []; } }
function isFrozen_(name) { return frozenTabs_().indexOf(String(name)) >= 0; }
/** Formulas → their values (the whole tab), a warning when someone edits it, and listed as frozen (left alone by the planner). */
function freezeTab_(sh) {
  const rg = sh.getDataRange();
  rg.setValues(rg.getValues());
  try { sh.protect().setDescription('Frozen by the planner (Start new month): values only').setWarningOnly(true); } catch (e) { /* the values are frozen either way */ }
  const list = frozenTabs_(); if (list.indexOf(sh.getName()) < 0) list.push(sh.getName());
  PropertiesService.getScriptProperties().setProperty('FROZEN_TABS', JSON.stringify(list));
}
/** RO Log lines in tab `from`: their place becomes the same column in tab `to` (other, older tabs dropped). Returns how many. */
function moveRefs_(from, to) {
  const log = ensureLog_(), n = log.getLastRow() - 1;
  if (n < 1) return 0;
  const rMt = log.getRange(2, L['Month Tab'] + 1, n, 1), rTr = log.getRange(2, L['Tab Refs'] + 1, n, 1);
  const mt = rMt.getValues(), tr = rTr.getValues();
  let moved = 0;
  tr.forEach((row, i) => {
    const refs = parseRefs_(row[0]), hit = refs.filter(x => x.t === from)[0];
    if (!hit) return;
    const nr = [{ t: to, c: hit.c }];
    tr[i][0] = JSON.stringify(nr); mt[i][0] = refsText_(nr); moved++;
  });
  if (moved) { rTr.setValues(tr); rMt.setValues(mt); }
  return moved;
}
/**
 * The month tab an RO is written into: the newest tab when the RO's month is that one or earlier (so once a new month
 * tab exists, everything goes there, never into a frozen tab), else its own month's tab (a later month made early).
 */
function writeTabFor_(d) {
  const newest = monthTabs_()[0];
  if (!newest) return null;
  const key = d.getFullYear() * 12 + d.getMonth();
  return key <= newest.key ? newest : monthTabFor_(d);
}

/** Empties the RO quantities and headings (columns D–H) of every warehouse block. */
function clearRoColumns_(sh) {
  const v = readBlockValues_(sh);
  let inBlock = false;
  for (let i = 0; i < v.length; i++) {
    const a = v[i][0];
    if (typeof a === 'string' && BLOCK_RE.test(a.trim())) inBlock = true;
    if (!inBlock) continue;
    if (v[i].slice(FIRST_RO_COL - 1).some(x => x !== '' && x !== null)) {
      sh.getRange(i + 1, FIRST_RO_COL, 1, roColCount_(sh)).clearContent();
    }
  }
}

/** Writes RO Log batches into a tab and stores where they went. Returns warnings. */
function writeBatchesToTab_(tab, todo) {
  const warnings = [];
  const log = sheet_(TAB.LOG), sameBy = {};
  Object.keys(todo).forEach(batch => {
    const rs = todo[batch], r0 = rs[0];
    const appt = r0.appt instanceof Date ? r0.appt : null;
    // The group batches of one RO (merged, or the same RO number) share their column where they share a block.
    const rk = r0.merged ? 'M' + r0.merged : String(r0.roNo || '').trim() ? 'N' + String(r0.roNo).trim() : '';
    const same = rk ? (sameBy[rk] = sameBy[rk] || {}) : null;
    const w = writeBatch_(tab.sheet, r0.wh, r0.group,
      rs.map(r => ({ item: r.item, sku: r.sku, qty: r.qty })), roLabel_(r0.roDate, r0.roNo, appt, r0.wh, r0.dispatch, r0.dispatchFixed), same);
    w.warnings.forEach(x => warnings.push(r0.wh + ' ' + r0.group + ': ' + x));
    if (!w.col) return;
    rs.forEach(r => {
      const refs = r.refs.concat([mkRef_(tab.name, w.col)]);
      log.getRange(r.row, L['Month Tab'] + 1).setValue(refsText_(refs));
      log.getRange(r.row, L['Tab Refs'] + 1).setValue(JSON.stringify(refs));
      r.refs = refs;
    });
  });
  return warnings;
}

/**
 * The RO cells of open ROs (Planned / Created) compared with the RO Log: a cell that is empty or holds another number
 * than the RO Log's quantity (the shipped quantity when shipped short) gets the RO Log's. Only cells of open ROs are
 * looked at; other cells (log-only ROs typed in the tab, notes) are never touched. Returns what was fixed.
 */
function repairRoCells_(all) {
  const open = all.filter(r => OPEN_STATUSES.indexOf(r.status) >= 0 && !r.logOnly && !(r.removedAt instanceof Date));
  const tabs = {}; open.forEach(r => r.refs.forEach(ref => { tabs[ref.t] = 1; }));
  const out = [];
  Object.keys(tabs).forEach(name => {
    if (isFrozen_(name)) return;
    const sh = SpreadsheetApp.getActive().getSheetByName(name); if (!sh) return;
    const want = expectedRoCells_(sh), v = readBlockValues_(sh), cols = roCols_(sh), mine = {};
    // Only the cells of open ROs in this tab.
    open.forEach(r => r.refs.forEach(ref => {
      if (ref.t !== name) return;
      const ci = cols.indexOf(ref.c), b = ci < 0 ? null : blockFor_(v, r.wh, r.group);
      if (!b || b.items[r.item] === undefined) return;
      mine[(b.items[r.item] + 1) + '|' + (FIRST_RO_COL + ci)] = r;
    }));
    Object.keys(mine).forEach(k => {
      const w = want[k]; if (typeof w !== 'number') return;
      const p = k.split('|').map(Number), cell = sh.getRange(p[0], p[1]), now = cell.getValue();
      if (now !== '' && Number(now) === w) return;
      cell.setValue(w);
      const r = mine[k];
      out.push(name + ' ' + colLetter_(p[1]) + p[0] + ' · ' + String(r.wh).replace(/ - Feeder( Warehouse)?| Feeder$/, '') + ' · ' + (r.sku || r.item) + ': ' + (now === '' ? 'empty' : now) + ' → ' + w);
    });
  });
  return out;
}

/** Writes every open RO that is not in its month's tab yet (for example, the tab was created later). */
function syncMonthTabs(token) {
  auth_(token, 'Planner');
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const byTab = {}, all = readLog_();
    // Open ROs that had left the tab as delivered (set back from Delivered before this was done by itself) go back in.
    let restored = [];
    try { restored = restoreToTab_(all); } catch (e) { restored = ['Putting un-delivered ROs back failed: ' + e.message]; }
    all.forEach(r => {
      if (OPEN_STATUSES.indexOf(r.status) < 0 || !(r.roDate instanceof Date) || r.logOnly) return;
      const tab = writeTabFor_(r.roDate);
      if (!tab || r.refs.length) return; // already in a tab (a frozen one's ROs were moved on when the next tab was made)
      const t = byTab[tab.name] = byTab[tab.name] || { tab: tab, todo: {} };
      (t.todo[r.batch] = t.todo[r.batch] || []).push(r);
    });
    let warnings = restored, n = 0;
    Object.keys(byTab).forEach(k => {
      n += Object.keys(byTab[k].todo).length;
      warnings = warnings.concat(writeBatchesToTab_(byTab[k].tab, byTab[k].todo));
    });
    // Every open RO's heading in the current layout (RO date / last 6 digits / dispatch - appointment).
    const heads = refreshHeadings_(all.filter(r => OPEN_STATUSES.indexOf(r.status) >= 0 && !r.logOnly));
    // Cells of open ROs that do not hold what the RO Log says (emptied or changed by hand in the sheet) are rewritten.
    let fixed = [];
    try { fixed = repairRoCells_(all); } catch (e) { warnings.push('Checking the RO cells failed: ' + e.message); }
    return { ros: n, headings: heads, warnings: warnings, fixed: fixed };
  } finally {
    lock.releaseLock();
  }
}

/**
 * A new Blinkit warehouse (e.g. "Farukhnagar F3 - Feeder") gets its own blocks in the newest month tab, so its ROs are
 * written there instead of the RO Log only. data = { wh: the warehouse's name exactly as in Blinkit's files,
 * from: an existing warehouse whose blocks are copied, groups: ['TBI', 'TBO', 'TBG'] }.
 * Each group's block of `from` is copied to the bottom of the tab (title, headings, item rows, formats, formulas), then:
 * the title becomes "<wh>-<group>", the warehouse name inside the formulas ("<from>"&A12 → "<wh>"&A12) is swapped so
 * the stock lookups read the new warehouse, the RO columns are emptied, and the day columns start over (earlier days 0,
 * today's formula kept, later days empty), the same as a new item row. Open ROs of the warehouse that are in the RO
 * Log only are written in afterwards.
 */
function addWarehouseBlock(token, data) {
  auth_(token, 'Admin');
  data = data || {};
  const wh = String(data.wh || '').replace(/\s+/g, ' ').trim(), from = String(data.from || '').trim();
  const groups = GROUPS.filter(g => (data.groups || []).map(x => String(x).toUpperCase()).indexOf(g) >= 0);
  if (!wh) throw new Error('Type the new warehouse\'s name, exactly as in Blinkit\'s files.');
  if (/["]/.test(wh) || BLOCK_RE.test(wh)) throw new Error('"' + wh + '" cannot be a warehouse name (no quotes, and no -TBI / -TBO / -TBG at the end).');
  if (!from) throw new Error('Choose a warehouse to copy the blocks from.');
  if (!groups.length) throw new Error('Tick at least one group.');
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const tab = monthTabs_()[0];
    if (!tab) throw new Error('There is no month tab yet.');
    const sh = tab.sheet, out = { tab: tab.name, added: [], skipped: [], warnings: [], ros: 0 };
    groups.forEach(g => {
      delete TABV_[sh.getName()];
      const v = tabValues_(sh);
      if (findBlock_(v, wh, g)) { out.skipped.push(g + ': already in ' + tab.name); return; }
      const src = findBlock_(v, from, g);
      if (!src || src.firstItem < 0) { out.skipped.push(g + ': ' + from + ' has no ' + g + ' block with items to copy'); return; }
      const n = src.lastItem - src.start + 1, w = sh.getLastColumn();
      const dest = sh.getLastRow() + 2; // one empty row between blocks
      if (dest + n - 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), dest + n - 1 - sh.getMaxRows());
      const L0 = dayLayout_(sh, src.firstItem + 1); // the day columns and today's column, from the first item row
      sh.getRange(src.start + 1, 1, n, w).copyTo(sh.getRange(dest, 1, n, w));
      const rg = sh.getRange(dest, 1, n, w), vals = rg.getValues(), forms = rg.getFormulas();
      // The warehouse name as the stock formulas spell it: VLOOKUP(("Faridabad - Feeder"&A4), …).
      let lit = '';
      forms.some(r => r.some(f => { const m = String(f).match(/"([^"]+)"\s*&\s*\$?A\$?\d+/); if (m) lit = m[1]; return !!m; }));
      const swap = f => lit ? f.split('"' + lit + '"').join('"' + wh + '"') : f;
      const next = vals.map((row, i) => {
        const isItem = typeof row[0] === 'number' && row[0] > 1000;
        return row.map((x, ci) => {
          const c = ci + 1, f = forms[i][ci];
          if (c === 1) return i === 0 ? wh + '-' + g : (f ? swap(f) : x);
          if (c === 2) return f ? swap(f) : x;
          if (c >= FIRST_RO_COL && c <= L0.roEnd) return '';                          // RO columns: empty
          const day = L0.anyDay ? L0.isDay(c) : (c > L0.roEnd && c < L0.current);
          if (day && L0.current && c < L0.current) return isItem ? 0 : '';           // earlier days: start over
          if (day && c > L0.current) return '';                                       // later days: empty
          if (f) return swap(f);                                                      // formulas: kept, warehouse swapped
          if (c === L0.current) return isItem ? 0 : '';
          return isItem ? '' : x;                                                     // item rows: no copied numbers; headings stay
        });
      });
      rg.setValues(next);
      const ro = sh.getRange(dest, FIRST_RO_COL, n, L0.roEnd - FIRST_RO_COL + 1);
      ro.clearNote();
      SpreadsheetApp.flush();
      const items = vals.filter(r => typeof r[0] === 'number' && r[0] > 1000).length;
      out.added.push({ group: g, row: dest, items: items });
      if (!lit) out.warnings.push(g + ': no warehouse name was found in the copied formulas — check columns I onwards of row ' + (dest + 1) + '.');
    });
    delete TABV_[sh.getName()];
    if (out.added.length) {
      // ROs of this warehouse saved while it had no block: written in now.
      const todo = {}, k = whNorm_(wh);
      readLog_().forEach(r => {
        if (OPEN_STATUSES.indexOf(r.status) < 0 || !(r.roDate instanceof Date) || r.logOnly || r.refs.length) return;
        if (whNorm_(r.wh) !== k) return;
        const t = writeTabFor_(r.roDate);
        if (!t || t.name !== tab.name) return;
        (todo[r.batch] = todo[r.batch] || []).push(r);
      });
      out.ros = Object.keys(todo).length;
      if (out.ros) out.warnings = out.warnings.concat(writeBatchesToTab_(tab, todo));
    }
    return out;
  } finally {
    lock.releaseLock();
  }
}

/**
 * The warehouse blocks of the newest month tab, in the order of the New Plan's warehouse chips: each warehouse's
 * blocks together, TBI first, then TBO, then TBG. order = warehouse names, first to last; warehouses not in it keep
 * their order after those that are. Rows are moved with Sheets' own row move, so formulas, formats, notes and
 * references from other tabs follow them; the RO Log points at columns, not rows, so it needs no change.
 * A block is its title row down to the row before the next title (its empty rows under it go along).
 */
function orderWarehouseBlocks(token, order) {
  auth_(token, 'Planner');
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const tab = monthTabs_()[0];
    if (!tab) throw new Error('There is no month tab yet.');
    const sh = tab.sheet, out = { tab: tab.name, moved: 0, warnings: [] };
    const last = sh.getLastRow(), a = sh.getRange(1, 1, Math.max(1, last), 1).getValues().map(r => r[0]);
    const cur = [];
    a.forEach((x, i) => {
      const m = (typeof x === 'string' ? x.trim() : '').match(BLOCK_RE);
      if (m) cur.push({ wh: m[1].trim(), group: m[2], start: i + 1 });
    });
    if (cur.length < 2) { out.order = blockWarehouses_(sh); return out; }
    cur.forEach((b, i) => { b.size = (i + 1 < cur.length ? cur[i + 1].start : last + 1) - b.start; });
    // The last block ends at its last filled row in column A, so anything under it stays at the bottom.
    const lb = cur[cur.length - 1];
    let end = lb.start;
    for (let r = lb.start; r <= last; r++) if (a[r - 1] !== '' && a[r - 1] !== null) end = r;
    lb.size = end - lb.start + 1;

    // Wanted order: the chips' warehouses, then the rest as they are now; per warehouse TBI, TBO, TBG.
    const rank = {};
    (order || []).forEach((w, i) => { const k = whNorm_(w); if (rank[k] === undefined) rank[k] = i; });
    const firstAt = {};
    cur.forEach((b, i) => { const k = whNorm_(b.wh); if (firstAt[k] === undefined) firstAt[k] = i; });
    const whRank = b => { const k = whNorm_(b.wh); return rank[k] !== undefined ? rank[k] : 1e6 + firstAt[k]; };
    const want = cur.map((b, i) => ({ b: b, i: i })).sort((x, y) =>
      whRank(x.b) - whRank(y.b) || GROUPS.indexOf(x.b.group) - GROUPS.indexOf(y.b.group) || x.i - y.i).map(x => x.b);
    if (want.every((b, i) => b === cur[i])) { out.order = blockWarehouses_(sh); return out; }

    // The last block moves up: it takes an empty row along, so it doesn't touch the block under it.
    if (want[want.length - 1] !== lb) { sh.insertRowAfter(lb.start + lb.size - 1); lb.size++; }
    const base = cur[0].start;
    const rowOf = j => cur.slice(0, j).reduce((s, b) => s + b.size, base);
    for (let i = 0; i < want.length; i++) {
      if (cur[i] === want[i]) continue;
      const j = cur.indexOf(want[i]);
      let k = 1; // blocks already in the wanted order move together (a whole warehouse is one move)
      while (i + k < want.length && j + k < cur.length && cur[j + k] === want[i + k]) k++;
      const from = rowOf(j), size = cur.slice(j, j + k).reduce((s, b) => s + b.size, 0);
      sh.moveRows(sh.getRange(from, 1, size, 1), rowOf(i));
      cur.splice(i, 0, ...cur.splice(j, k));
      out.moved++;
      i += k - 1;
    }
    SpreadsheetApp.flush();
    delete TABV_[sh.getName()];
    // The daily inventory updater's "Undo Last Upload" puts a column back row by row: after rows moved it would
    // put formulas into another warehouse's rows, so it is switched off until the next upload.
    try {
      const dp = PropertiesService.getDocumentProperties(), raw = dp.getProperty('BLINKIT_UNDO_META');
      const um = raw ? JSON.parse(raw) : null;
      if (um && um.mainSheetName === sh.getName()) {
        dp.deleteProperty('BLINKIT_UNDO_META');
        out.warnings.push('"Undo Last Upload" of the inventory is not available until the next upload (rows moved).');
      }
    } catch (e) { /* the order is saved either way */ }
    out.order = blockWarehouses_(sh);
    return out;
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- Travalate Inventory (TI) stock ---------------- */

// The Travalate Inventory app's web app (same link the Shipment Manager uses). Its shared secret is never kept in
// the repo: an admin enters it once in Settings → Travalate Inventory, and it is stored in this script's Script
// Properties (TI_SECRET). The link can be changed there too (TI_URL).
const TI_DEFAULT_URL = 'https://script.google.com/macros/s/AKfycbwyU5NATMoqY3La_piZ7XG34HohF5qhKsxJwUDOHdYOFdSBShtBmmIqrPJBgTvxhXx9/exec';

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

function tiCall_(url, secret) {
  const resp = invFetch_(url, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({ secret: secret, action: 'getStockSnapshot' }),
  });
  let res;
  try { res = JSON.parse(resp.getContentText()); } catch (e) {
    throw new Error('Travalate Inventory did not answer properly (HTTP ' + resp.getResponseCode() + '). Check its link in Settings.');
  }
  if (!res || !res.success) throw new Error('Travalate Inventory: ' + ((res && res.error) || 'no data') + (res && res.error === 'Unauthorized.' ? ' Check the shared secret in Settings.' : ''));
  return res;
}

/** Current company stock per SKU from Travalate Inventory: { ok, updatedAt, monthLabel, stocks: [{ sku, qty, asOf }] }. */
function getTiStock(token) {
  auth_(token, 'Viewer');
  const p = PropertiesService.getScriptProperties();
  const secret = p.getProperty('TI_SECRET');
  if (!secret) return { ok: false, setup: true, error: 'Travalate Inventory is not connected yet. An admin enters its shared secret in Settings → Travalate Inventory.' };
  const cache = CacheService.getScriptCache();
  const hit = cache.get('ti_stock');
  if (hit) { const o = JSON.parse(hit); o.pipe = productionPipelineNow_(); return o; }
  const res = tiCall_(p.getProperty('TI_URL') || TI_DEFAULT_URL, secret);
  const out = { ok: true, updatedAt: res.updatedAt, monthLabel: res.monthLabel,
    stocks: (res.stocks || []).map(x => ({ sku: String(x.sku), qty: Number(x.qty) || 0, asOf: String(x.asOf || '') })) };
  const json = JSON.stringify(out);
  if (json.length < 90000) cache.put('ti_stock', json, 120); // 2 minutes: quick reloads don't call Inventory again
  out.pipe = productionPipelineNow_(); // Karigar jobs + vendor orders from the Production App (not cached here)
  return out;
}

function getTiLink(token) {
  auth_(token, 'Admin');
  const p = PropertiesService.getScriptProperties();
  return { url: p.getProperty('TI_URL') || TI_DEFAULT_URL, hasSecret: !!p.getProperty('TI_SECRET') };
}

/** Saves the TI link / shared secret (secret '' = keep the saved one) after checking they work. */
function saveTiLink(token, url, secret) {
  auth_(token, 'Admin');
  const p = PropertiesService.getScriptProperties();
  url = String(url || '').trim() || TI_DEFAULT_URL;
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw new Error('The link must be the Inventory web app link ending in /exec.');
  secret = String(secret || '') || p.getProperty('TI_SECRET') || '';
  if (!secret) throw new Error('Enter the shared secret.');
  const res = tiCall_(url, secret); // throws with the reason if it doesn't work; nothing is saved then
  p.setProperty('TI_URL', url);
  p.setProperty('TI_SECRET', secret);
  CacheService.getScriptCache().remove('ti_stock');
  return { ok: true, skus: (res.stocks || []).length, monthLabel: res.monthLabel };
}


/** For the move to Cloudflare: settings that are kept outside the Sheet, for whoever knows the apps' shared secret. */
function moveSettings_(secret) {
  const p = PropertiesService.getScriptProperties().getProperties();
  if (!p.TI_SECRET || String(secret || '') !== p.TI_SECRET) return { success: false, error: 'Unauthorized.' };
  const out = {};
  Object.keys(p).forEach(k => { if (/^(snap_meta|FROZEN_TABS|STOCK_HIST_LAST|TIDY_DAY|TIDY_PENDING|SHIP_SHEET_ID|SHORT_CELLS_V2|PROD_PIPE|PROD_PROJ_META|QC_META_\w+|ROWFIX1_.+)$/.test(k)) out[k] = p[k]; });
  return { success: true, settings: out };
}

/* ---------------- Blinkit sales for the Production App ---------------- */

/**
 * Blinkit's sales per item (all warehouses together) from the Inventory upload in the Formula Sheet: last 7 / 15 / 30
 * days, with the item's SKU and its Travalate Inventory name. Asked by the Production App's Projections with the
 * same shared secret as Travalate Inventory (Settings → Travalate Inventory); nothing else is given out.
 */
function productionSales_(secret) {
  const s = PropertiesService.getScriptProperties().getProperty('TI_SECRET');
  if (!s || String(secret || '') !== s) return { success: false, error: 'Unauthorized.' };
  const sh = SpreadsheetApp.getActive().getSheetByName(FORMULA_SHEET);
  if (!sh || sh.getLastRow() < 3) return { success: true, asOf: '', items: [] };
  const v = sh.getRange(1, FORMULA_FIRST_COL, sh.getLastRow(), FORMULA_COLS).getValues();
  let h = -1;
  for (let i = 0; i < Math.min(10, v.length); i++) if (v[i].indexOf('Item ID') >= 0 && v[i].indexOf('Last 30 days') >= 0) { h = i; break; }
  if (h < 0) return { success: true, asOf: '', items: [] };
  const col = n => v[h].indexOf(n), ci = col('Item ID'), cn = col('Item Name'), c7 = col('Last 7 days'), c15 = col('Last 15 days'), c30 = col('Last 30 days');
  const m = String(v[0][0] || '').match(/generated at\s+(.+)$/i), by = {};
  for (let i = h + 1; i < v.length; i++) {
    const it = Number(v[i][ci]); if (!it) continue;
    const x = by[it] = by[it] || { itemId: it, name: cn >= 0 ? String(v[i][cn] || '') : '', s7: 0, s15: 0, s30: 0 };
    x.s7 += Number(v[i][c7]) || 0; x.s15 += c15 >= 0 ? Number(v[i][c15]) || 0 : 0; x.s30 += Number(v[i][c30]) || 0;
  }
  const skus = {};
  getSkus_().forEach(k => { skus[k.item] = k; });
  return { success: true, asOf: m ? m[1].trim() : '', items: Object.keys(by).map(k => {
    const x = by[k], sk = skus[x.itemId] || {};
    return Object.assign(x, { sku: sk.sku || '', tiSku: sk.tiSku || '', name: x.name || sk.name || '' });
  }) };
}

/* ---------------- Projections for the Production App ---------------- */

/*
 * The Production App's Projections come from this planner: Projections → To ship (new) · All · Month, per our SKU
 * (Travalate Inventory name). The page works those figures out (as on its Projections screen) and saves them here
 * whenever they change, and at least every few hours; the Production App reads the last save with the shared secret.
 * One row per SKU: what to ship in the next 30 days per platform, their total, and Blinkit's ROs made but not shipped
 * yet (still in our stock, so the Production App counts them as needed too).
 */
const TAB_PROD_PROJ = 'Planner Production Projection';
const PROD_PROJ_HEAD = ['SKU', 'Linked', 'Platform Code', 'Item ID', 'Blinkit', 'Swiggy', 'Zepto', 'Manual', 'To Ship 30 Days',
  'Blinkit ROs Not Shipped', 'Per Day', 'Sold 30 Days', 'Platforms', 'Saved At', 'Saved By'];

/** rows: [{ sku, linked, plat, code, item, blinkit, swiggy, zepto, manual, toShip, blPlanned, rate, sale30, names }]; meta: { invAt }. */
function saveProdProjection(token, rows, meta) {
  const u = auth_(token);
  rows = Array.isArray(rows) ? rows.slice(0, 2000) : [];
  const n = v => Math.max(0, Math.round(Number(v) || 0)), now = new Date();
  const out = rows.filter(r => r && String(r.sku || r.code || '').trim()).map(r => [String(r.sku || '').slice(0, 120), r.linked ? 'Yes' : 'No',
    r.linked ? '' : String(r.plat || '') + ':' + String(r.code || '').slice(0, 80), Number(r.item) || '', n(r.blinkit), n(r.swiggy), n(r.zepto), n(r.manual),
    n(r.toShip), n(r.blPlanned), Math.round((Number(r.rate) || 0) * 100) / 100, n(r.sale30), String(r.names || '').slice(0, 120), now, u.name || u.id]);
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sh = ensureSheet_(TAB_PROD_PROJ, PROD_PROJ_HEAD);
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, PROD_PROJ_HEAD.length).clearContent();
    if (out.length) sh.getRange(2, 1, out.length, PROD_PROJ_HEAD.length).setValues(out);
    PropertiesService.getScriptProperties().setProperty('PROD_PROJ_META', JSON.stringify({ at: now.getTime(), by: u.name || u.id,
      invAt: String((meta && meta.invAt) || '').slice(0, 60) }));
  } finally { lock.releaseLock(); }
  return { saved: out.length, at: now.getTime() };
}

/**
 * Karigar jobs (pieces still to make) and vendor orders (still to come) per inventory SKU, sent by the Production App
 * every few minutes when they change (same shared secret as Travalate Inventory). Shown under TI in the TI hover card.
 */
function productionPipeline_(req) {
  const p = PropertiesService.getScriptProperties(), s = p.getProperty('TI_SECRET');
  if (!s || String(req.secret || '') !== s) return { success: false, error: 'Unauthorized.' };
  const clean = o => { const out = {}; Object.keys(o || {}).forEach(k => { const q = Number(o[k]) || 0; if (String(k).trim() && q > 0) out[String(k).trim()] = q; }); return out; };
  const json = JSON.stringify({ at: Date.now(), jobs: clean(req.jobs), vendor: clean(req.vendor) });
  if (json.length > 8500) return { success: false, error: 'Too much data.' };
  p.setProperty('PROD_PIPE', json);
  return { success: true };
}
function productionPipelineNow_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('PROD_PIPE') || 'null'); } catch (e) { return null; }
}

/** The last saved projection, for the Production App (same shared secret as Travalate Inventory). */
function productionProjection_(secret) {
  const s = PropertiesService.getScriptProperties().getProperty('TI_SECRET');
  if (!s || String(secret || '') !== s) return { success: false, error: 'Unauthorized.' };
  let meta = {};
  try { meta = JSON.parse(PropertiesService.getScriptProperties().getProperty('PROD_PROJ_META') || '{}') || {}; } catch (e) { meta = {}; }
  const sh = SpreadsheetApp.getActive().getSheetByName(TAB_PROD_PROJ);
  const v = sh && sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, PROD_PROJ_HEAD.length).getValues() : [];
  const rows = v.filter(r => String(r[0]).trim() || String(r[2]).trim()).map(r => {
    const pc = String(r[2] || ''), i = pc.indexOf(':');
    return { sku: String(r[0]).trim(), linked: String(r[1]) === 'Yes', plat: i > 0 ? pc.slice(0, i) : '', code: i > 0 ? pc.slice(i + 1) : '', item: Number(r[3]) || 0,
      blinkit: Number(r[4]) || 0, swiggy: Number(r[5]) || 0, zepto: Number(r[6]) || 0, manual: Number(r[7]) || 0, toShip: Number(r[8]) || 0,
      blPlanned: Number(r[9]) || 0, rate: Number(r[10]) || 0, sale30: Number(r[11]) || 0, names: String(r[12] || '') };
  });
  return { success: true, savedAt: meta.at || 0, savedBy: meta.by || '', invAt: meta.invAt || '', rows: rows };
}

/* ---------------- Delivered, awaiting GRN ---------------- */

/** Warehouse names compared loosely: "Pune P3 - Feeder Warehouse" = "Pune P3 Feeder" = "pune p3". */
function whLoose_(s) { return String(s || '').toLowerCase().replace(/feeder|warehouse/g, '').replace(/[^a-z0-9]/g, ''); }

/** Stock on Blinkit now ("Total sellable" of the Inventory in the Formula Sheet), per loose warehouse name | item. */
function invStockMap_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(FORMULA_SHEET);
  if (!sh || sh.getLastRow() < 3) return {};
  const v = sh.getRange(1, FORMULA_FIRST_COL, sh.getLastRow(), FORMULA_COLS).getValues();
  let h = -1;
  for (let i = 0; i < Math.min(10, v.length); i++) if (v[i].indexOf('Item ID') >= 0 && v[i].indexOf('Total sellable') >= 0) { h = i; break; }
  if (h < 0) return {};
  const ci = v[h].indexOf('Item ID'), cw = v[h].indexOf('Warehouse Facility Name'), cs = v[h].indexOf('Total sellable');
  const out = {};
  for (let i = h + 1; i < v.length; i++) {
    const it = Number(v[i][ci]); if (!it) continue;
    const k = whLoose_(v[i][cw]) + '|' + it;
    out[k] = (out[k] || 0) + (Number(v[i][cs]) || 0);
  }
  return out;
}

/**
 * Quantities actually shipped per Blinkit RO (PO) number | item, from the Shipment Manager's BLINKIT_PO tab
 * (PO_NUMBER, ITEM_CODE, …, SHIPPED_QTY). Empty when its link is not set in Settings.
 */
function shippedQtyMap_(roNos) {
  const m = poLinesMap_(roNos), out = {};
  Object.keys(m).forEach(k => { out[k] = m[k].shipped; });
  return out;
}
/** BLINKIT_PO lines per RO (PO) number | item: { ordered: PO_QTY, shipped: SHIPPED_QTY }. */
function poLinesMap_(roNos) {
  const id = PropertiesService.getScriptProperties().getProperty('SHIP_SHEET_ID');
  if (!id || !roNos.length) return {};
  const want = {}; roNos.forEach(n => { want[String(n).trim()] = 1; });
  const sh = openSm_(id).getSheetByName('BLINKIT_PO');
  if (!sh) throw new Error('no BLINKIT_PO tab in the Shipment Manager sheet');
  // A … N, and P SHORT_REASON (why a line was shipped short, asked on the Shipment Manager's Box Details / JPG).
  const v = sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), Math.max(14, Math.min(16, sh.getLastColumn()))).getValues();
  const out = {};
  v.forEach(r => {
    const po = String(r[0] || '').trim(); if (!want[po]) return;
    if (String(r[13] || '').trim().toUpperCase() === 'CANCELLED') return;
    const k = po + '|' + Number(r[5]);
    const x = out[k] = out[k] || { ordered: 0, shipped: 0, reason: '' };
    x.ordered += parseInt(r[11], 10) || 0; x.shipped += parseInt(r[12], 10) || 0;
    const why = String(r[15] == null ? '' : r[15]).trim();
    if (why && x.reason.indexOf(why) < 0) x.reason = x.reason ? x.reason + '; ' + why : why;
  });
  return out;
}

/*
 * Shipment Manager → RO Log. Once a Blinkit shipment exists in the Shipment Manager for an RO (SHIPMENTS: PO_NUMBER =
 * the RO number, not deleted):
 *  - its dispatch day becomes the shipment's DATE (set as fixed: it is what really happened);
 *  - its quantities become the quantities actually shipped (BLINKIT_PO → SHIPPED_QTY); the month tab follows, and an
 *    item not shipped at all is cancelled;
 *  - and it is checked again on every run for 2 days after it was first found (edits / adjustments there), then no more.
 * Runs at most every 30 minutes (in the background when the planner is opened), from Settings → Sync now, or from
 * a time-driven trigger on syncFromShipmentManager.
 */
const SHIP_SYNC_DAYS = 2;
// Shipments entered in the Shipment Manager from this day on count as shipped only once their 🚚 Dispatch Date is set
// (and has come): that date is the shipped day. Older shipments keep their DATE as before.
const DISPATCH_DATE_FROM = '2026-11-26';
function syncShipments_() {
  const id = PropertiesService.getScriptProperties().getProperty('SHIP_SHEET_ID');
  if (!id) return { skipped: 'Shipment Manager link not set (Settings).' };
  const now = new Date(), log = ensureLog_(), all = readLog_();
  const NOT_SHIPPED = 'Not shipped (Shipment Manager)';
  // Lines shipped short stay checked after the 2 days too: a reason given later in the Shipment Manager, or an edit
  // that sends the rest, still reaches the RO Log and the month tab.
  // Log-only ROs too (typed into the month tab by hand): they get their shipped day and quantities in the RO Log;
  // having no month-tab cells of their own, nothing is written there for them.
  const due = all.filter(r => r.roNo && (r.status !== 'Cancelled' || String(r.notes).indexOf(NOT_SHIPPED) >= 0) &&
    (shortOf_(r) > 0 || !(r.shipSyncUntil instanceof Date && r.shipSyncUntil.getTime() < now.getTime())) &&
    r.roDate instanceof Date && r.roDate.getTime() >= now.getTime() - 60 * 864e5);
  // Already shipped ROs of the last 60 days (also past the 2 days, and delivered ones): their shipped day is corrected
  // when the Shipment Manager's date differs (e.g. its Dispatch Date was set or changed later).
  const inDue = {}; due.forEach(r => { inDue[r.row] = 1; });
  const dateOnly = all.filter(r => !inDue[r.row] && r.roNo && r.status !== 'Cancelled' && r.shippedOn instanceof Date &&
    r.roDate instanceof Date && r.roDate.getTime() >= now.getTime() - 60 * 864e5);
  if (!due.length && !dateOnly.length) return { ros: 0, qty: 0, dates: 0 };
  const ss = openSm_(id);
  // Shipments by RO (PO) number: their date.
  const shSh = ss.getSheetByName('SHIPMENTS');
  if (!shSh) throw new Error('no SHIPMENTS tab in the Shipment Manager sheet');
  const want = {}; due.concat(dateOnly).forEach(r => { want[String(r.roNo).trim()] = 1; });
  // A ID, B TIMESTAMP (entered), … E PLATFORM, F PO_NUMBER, … H DATE, … K DELETED, … N DISPATCH_DATE
  const sv = smShipRows_(shSh);
  const today = ymd_(now), shipDate = {}, waiting = {};
  sv.forEach(r => {
    const po = String(r[5] || '').trim(); if (!want[po]) return;
    if (!/blinkit/i.test(String(r[4] || ''))) return;
    if (r[10] === true || String(r[10]).toUpperCase() === 'TRUE') return;
    const entered = r[1] instanceof Date ? ymd_(r[1]) : String(r[1] || '').slice(0, 10);
    // Shipped on its 🚚 Dispatch Date whenever one is set (once that day has come), for any shipment. Without one:
    // shipments entered before DISPATCH_DATE_FROM keep their DATE; later ones are not shipped yet.
    const dd = r[13] instanceof Date ? r[13] : (r[13] ? parseDate_(String(r[13]).slice(0, 10)) : null);
    let d = null;
    if (dd) { if (ymd_(dd) <= today) d = dd; else { waiting[po] = 1; return; } }
    else if (entered && entered >= DISPATCH_DATE_FROM) { waiting[po] = 1; return; }
    else d = r[7] instanceof Date ? r[7] : parseDate_(String(r[7] || '').slice(0, 10));
    if (d) shipDate[po] = d;
  });
  // ROs the sync marked shipped from a shipment that has no dispatch date yet (e.g. by the DATE, before this change):
  // not shipped after all. Shipped On / Shipped Qty / the 2-day window are cleared and red "not sent" marks undone;
  // the dispatch day then moves on each day (rollOverdueDispatch_) until the Dispatch Date is set. A shipped day set
  // by hand in the RO Log (no sync window) is kept until the Shipment Manager has a Dispatch Date, which then wins.
  const out = { ros: 0, qty: 0, dates: 0, short: 0, reverted: 0, waiting: Object.keys(waiting).filter(po => !shipDate[po]).length, warnings: [] };
  const changedRos = [], seenRo = {};
  due.forEach(r => {
    const po = String(r.roNo).trim();
    if (!waiting[po] || shipDate[po] || !(r.shippedOn instanceof Date) || !(r.shipSyncUntil instanceof Date)) return;
    r.shippedOn = ''; r.shipSyncUntil = '';
    log.getRange(r.row, L['Shipped On'] + 1).setValue('');
    log.getRange(r.row, L['Ship Sync Until'] + 1).setValue('');
    if (r.shippedQty != null) {
      r.shippedQty = null;
      log.getRange(r.row, L['Shipped Qty'] + 1).setValue('');
      if (!r.removedAt) { try { markShort_(r, 0, 0, r.qty); } catch (e) { /* the RO Log is cleared either way */ } }
    }
    log.getRange(r.row, L['Updated At'] + 1, 1, 2).setValues([[now, 'Shipment Manager']]);
    out.reverted++; changedRos.push(r);
  });
  // The shipped day of already shipped ROs (outside the re-check): only the date follows the Shipment Manager.
  dateOnly.forEach(r => {
    const d = shipDate[String(r.roNo).trim()]; if (!d || fmtDate_(r.shippedOn) === fmtDate_(d)) return;
    r.shippedOn = d; r.dispatch = d; r.dispatchFixed = true;
    log.getRange(r.row, L['Shipped On'] + 1).setValue(d);
    log.getRange(r.row, L['Dispatch Date'] + 1).setValue(d);
    log.getRange(r.row, L['Dispatch Fixed'] + 1).setValue('Yes');
    out.dates++;
    if (OPEN_STATUSES.indexOf(r.status) >= 0 && !(r.removedAt instanceof Date)) changedRos.push(r);
  });
  const found = Object.keys(shipDate).filter(po => due.some(r => String(r.roNo).trim() === po));
  if (!found.length) {
    try { refreshHeadings_(changedRos); } catch (e) { /* the RO Log is updated either way */ }
    return out;
  }
  const poLines = poLinesMap_(found);
  due.forEach(r => {
    const po = String(r.roNo).trim(), d = shipDate[po]; if (!d) return;
    if (!seenRo[po]) { seenRo[po] = 1; out.ros++; }
    // First time found: the 2-day re-check window starts.
    const firstFound = !(r.shipSyncUntil instanceof Date);
    if (firstFound) {
      r.shipSyncUntil = new Date(now.getTime() + SHIP_SYNC_DAYS * 864e5);
      log.getRange(r.row, L['Ship Sync Until'] + 1).setValue(r.shipSyncUntil);
    }
    // Dispatch day = the shipment's date.
    if (fmtDate_(r.shippedOn) !== fmtDate_(d) || fmtDate_(r.dispatch) !== fmtDate_(d) || !r.dispatchFixed) {
      r.shippedOn = d; r.dispatch = d; r.dispatchFixed = true;
      log.getRange(r.row, L['Dispatch Date'] + 1).setValue(d);
      log.getRange(r.row, L['Dispatch Fixed'] + 1).setValue('Yes');
      log.getRange(r.row, L['Shipped On'] + 1).setValue(d);
      out.dates++; changedRos.push(r);
    }
    // Quantities: the RO keeps its RO quantity (BLINKIT_PO → PO_QTY) and gets the quantity actually shipped
    // (SHIPPED_QTY). What was not sent stays in the month tab, in red with a note, and the planner leaves it out
    // (Blinkit still lists it as incoming until the RO closes). Lines an earlier version lowered or cancelled as
    // "Not shipped" get their RO quantity back.
    const pl = poLines[po + '|' + r.item];
    if (!pl) return;
    const sq = pl.shipped, ordered = pl.ordered > 0 ? pl.ordered : r.qty, revive = r.status === 'Cancelled';
    let touched = false;
    if (r.shippedQty !== sq) { r.shippedQty = sq; log.getRange(r.row, L['Shipped Qty'] + 1).setValue(sq); touched = true; }
    if (revive || ordered !== r.qty) {
      const delta = ordered - (revive ? 0 : r.qty);
      if (delta && !r.removedAt) { // (a delivered RO already taken out of the month tab is left there)
        r.refs.forEach(ref => {
          const tsh = SpreadsheetApp.getActive().getSheetByName(ref.t);
          const w = tsh ? adjustCell_(tsh, r.wh, r.group, r.item, r.sku, ref.c, delta) : '';
          if (w) out.warnings.push(w);
        });
      }
      log.getRange(r.row, L['Qty'] + 1).setValue(ordered);
      r.qty = ordered; out.qty++;
      if (revive) {
        r.status = 'Created'; r.notes = String(r.notes).split('; ').filter(x => x !== NOT_SHIPPED).join('; ');
        log.getRange(r.row, L['Status'] + 1).setValue('Created');
        log.getRange(r.row, L['Notes'] + 1).setValue(r.notes);
      }
      touched = true;
    }
    // Why it was shipped short: the reason given in the Shipment Manager (Box Details / JPG popup) becomes the RO
    // Log's Short Note and the month-tab cell's note; a reason typed in the planner stays when the Shipment Manager
    // has none. Shipped in full (e.g. after an edit): the note goes.
    const shortNow = Math.max(0, ordered - sq), why = shortNow > 0 ? String(pl.reason || '') : '';
    if (shortNow > 0 ? (why && why !== r.shortNote) : !!r.shortNote) {
      r.shortNote = why.slice(0, 500);
      log.getRange(r.row, L['Short Note'] + 1).setValue(r.shortNote);
      touched = true;
    }
    if (!touched && !firstFound) return;
    if (!r.removedAt) markShort_(r, Math.max(0, ordered - sq), sq, ordered);
    if (sq < ordered) out.short = (out.short || 0) + 1;
    log.getRange(r.row, L['Updated At'] + 1, 1, 2).setValues([[now, 'Shipment Manager']]);
    changedRos.push(r);
  });
  try { refreshHeadings_(changedRos.filter(r => r.status !== 'Cancelled')); } catch (e) { /* the RO Log is updated either way */ }
  return out;
}

/**
 * An RO's balance in the Shipment Manager (the same as its 📊 Balance there), for the hover on an RO number: each PO
 * line (BLINKIT_PO: item, PO qty, packed = shipped qty, short from the shipment's Adjustments, remaining, why it was
 * shipped short) and the RO's shipments (date, boxes, invoice, 🚚 Dispatch Date).
 */
function poBalance(token, roNo, platform) {
  auth_(token);
  const po = String(roNo || '').trim();
  // Swiggy / Zepto POs are in the Shipment Manager's SWIGGY_PO / ZEPTO_PO (same columns as BLINKIT_PO).
  const plat = /^(swiggy|zepto)$/.test(String(platform || '')) ? String(platform) : 'blinkit';
  const poSheet = { blinkit: 'BLINKIT_PO', swiggy: 'SWIGGY_PO', zepto: 'ZEPTO_PO' }[plat];
  if (!po) throw new Error('No RO number.');
  const id = PropertiesService.getScriptProperties().getProperty('SHIP_SHEET_ID');
  if (!id) return { po: po, linked: false };
  // Kept for 2 minutes for everyone, so hovers (by any user) do not open the Shipment Manager's sheet each time.
  const cache = CacheService.getScriptCache(), ck = 'pobal_' + (plat === 'blinkit' ? '' : plat + '_') + po.replace(/[^\w-]/g, '').slice(0, 60);
  const hit = cache.get(ck);
  if (hit) { try { return JSON.parse(hit); } catch (e) { /* read again */ } }
  const ss = openSm_(id);
  const out = { po: po, platform: plat, linked: true, wh: '', lines: [], shipments: [] };
  const pSh = ss.getSheetByName(poSheet);
  if (pSh && pSh.getLastRow() > 1) {
    const w = Math.max(14, Math.min(16, pSh.getLastColumn()));
    pSh.getRange(2, 1, pSh.getLastRow() - 1, w).getValues().forEach(r => {
      if (String(r[0] || '').trim() !== po) return;
      if (String(r[13] || '').trim().toUpperCase() === 'CANCELLED') return;
      if (!out.wh) out.wh = String(r[1] || '');
      const q = parseInt(r[11], 10) || 0, s = parseInt(r[12], 10) || 0;
      out.lines.push({ item: Number(r[5]) || String(r[5] || ''), code: String(r[6] || r[5] || '').trim(), desc: String(r[7] || ''),
        poQty: q, packed: s, status: String(r[13] || ''), reason: String(r[15] == null ? '' : r[15]).trim() });
    });
  }
  const sSh = ss.getSheetByName('SHIPMENTS');
  const short = {};
  if (sSh && sSh.getLastRow() > 1) {
    const w = Math.max(11, Math.min(14, sSh.getLastColumn()));
    sSh.getRange(2, 1, sSh.getLastRow() - 1, w).getValues().forEach(r => {
      if (String(r[5] || '').trim() !== po) return;
      if (r[10] === true || String(r[10]).toUpperCase() === 'TRUE') return;
      let boxes = 0; try { boxes = (JSON.parse(r[9] || '[]') || []).length; } catch (e) { /* not counted */ }
      try { (JSON.parse(r[12] || '[]') || []).forEach(a => { const k = String(a.itemCode || '').trim(); if (k) short[k] = (short[k] || 0) + (parseInt(a.qty, 10) || 0); }); } catch (e) { /* none */ }
      const d = r[7] instanceof Date ? fmtDate_(r[7]) : String(r[7] || '').slice(0, 10);
      const dd = r.length > 13 && r[13] ? (r[13] instanceof Date ? fmtDate_(r[13]) : String(r[13]).slice(0, 10)) : '';
      out.shipments.push({ date: d, dispatch: dd, boxes: boxes, invoice: String(r[6] || ''), by: String(r[2] || '') });
    });
  }
  out.lines.forEach(l => { l.short = short[l.code] || short[String(l.item)] || 0; });
  try { const js = JSON.stringify(out); if (js.length < 90000) cache.put(ck, js, 120); } catch (e) { /* not kept */ }
  return out;
}

/** For a time-driven trigger (Apps Script → Triggers → syncFromShipmentManager, e.g. every 3 hours). */
function syncFromShipmentManager() {
  if (maintenance_()) return { skipped: 'maintenance' }; // paused during Maintenance
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const res = syncShipments_();
    if (!res.skipped) res.moved = rollOverdueDispatch_();
    try { res.qcShip = syncQcShipDates_(); } catch (e) { /* tried again next sync */ }
    try { res.qcShort = syncQcShort_(); } catch (e) { /* tried again next sync */ }
    return res;
  } finally { lock.releaseLock(); }
}

/**
 * From the page: in the background after opening (at most every 3 hours; force = Settings → Sync now). Answers with
 * what changed and, when something did, the open ROs.
 */
function syncShipments(token, force) {
  auth_(token, force ? 'Admin' : undefined);
  const cache = CacheService.getScriptCache();
  if (!force && cache.get('ship_sync')) return { skipped: 'recent' };
  if (!force && maintenance_()) return { skipped: 'maintenance' }; // only "Sync now" runs during Maintenance
  cache.put('ship_sync', '1', 30 * 60); // at most every 30 minutes
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const res = syncShipments_();
    try { res.cells = refreshShortCells_(); } catch (e) { /* tried again next sync */ }
    try { res.qcShip = syncQcShipDates_(); } catch (e) { /* tried again next sync */ }
    try { res.qcShort = syncQcShort_(); } catch (e) { /* tried again next sync */ }
    if (!res.skipped) { try { res.moved = rollOverdueDispatch_(); } catch (e) { /* tried again next sync */ } }
    if (res.dates || res.qty || res.short || res.moved || res.reverted) {
      const all = readLog_();
      res.openROs = openROsOf_(all); res.delivered = recentDeliveredOf_(all);
    }
    return res;
  } finally { lock.releaseLock(); }
}

/**
 * Open ROs (Draft / Planned) whose dispatch day has passed but that the Shipment Manager has no shipment for: they
 * were not sent, so their dispatch day moves to today (or the next dispatch day, Settings → Dispatch) and the
 * month-tab heading follows. Runs right after a successful Shipment Manager sync, so an RO shipped late is picked up
 * there first (its real shipment date then replaces the moved day). Returns how many ROs moved.
 */
function rollOverdueDispatch_() {
  if (!PropertiesService.getScriptProperties().getProperty('SHIP_SHEET_ID')) return 0; // without it "Shipped" = dispatch day passed
  const today = ymd_(new Date());
  let target = today;
  for (let i = 0; i < 14 && !isDispatchDay_(target); i++) target = addDaysYmd_(target, 1);
  const all = readLog_(), rows = [], fixedRows = [], changed = [], batches = {};
  all.forEach(r => {
    if (OPEN_STATUSES.indexOf(r.status) < 0 || r.logOnly || r.shippedOn instanceof Date) return;
    const appt = r.appt instanceof Date ? ymd_(r.appt) : '', cur = dispatchDay_(r.wh, appt, r.dispatch instanceof Date ? ymd_(r.dispatch) : '', r.dispatchFixed);
    if (!cur || cur >= today) return;
    const d = parseDate_(target);
    r.dispatch = d; r.dispatchFixed = !!appt; // with an appointment the moved day is kept instead of the appointment's
    rows.push({ row: r.row, v: d }); fixedRows.push({ row: r.row, v: r.dispatchFixed ? 'Yes' : '' });
    changed.push(r); batches[r.batch] = 1;
  });
  if (!rows.length) return 0;
  const log = ensureLog_();
  writeRuns_(log, rows, L['Dispatch Date']);
  writeRuns_(log, fixedRows, L['Dispatch Fixed']);
  try { refreshHeadings_(changed); } catch (e) { /* the dates are saved either way */ }
  return Object.keys(batches).length;
}

/**
 * 🔔 What is due: for RO / PO numbers, what the Shipment Manager has — { linked, by: { po: { shipments, date, dispatch,
 * platform } } } (date = shipment entered for; dispatch = its 🚚 Dispatch Date). Its SHIPMENTS tab is read once for
 * everyone every 2 minutes at most.
 */
function dueCheck(token, pos) {
  auth_(token);
  const id = PropertiesService.getScriptProperties().getProperty('SHIP_SHEET_ID');
  if (!id) return { linked: false, by: {} };
  const cache = CacheService.getScriptCache();
  let all = null;
  const hit = cache.get('due_ship');
  if (hit) { try { all = JSON.parse(hit); } catch (e) { all = null; } }
  if (!all) {
    all = {};
    const sh = openSm_(id).getSheetByName('SHIPMENTS');
    if (sh && sh.getLastRow() > 1) {
      const w = Math.max(11, Math.min(14, sh.getLastColumn()));
      sh.getRange(2, 1, sh.getLastRow() - 1, w).getValues().forEach(r => {
        if (r[10] === true || String(r[10]).toUpperCase() === 'TRUE') return;
        const po = String(r[5] || '').trim(); if (!po) return;
        const d = r[7] instanceof Date ? ymd_(r[7]) : String(r[7] || '').slice(0, 10);
        const dd = r.length > 13 && r[13] ? (r[13] instanceof Date ? ymd_(r[13]) : String(r[13]).slice(0, 10)) : '';
        const x = all[po] = all[po] || { shipments: 0, date: '', dispatch: '', platform: String(r[4] || '') };
        x.shipments++; if (d > x.date) x.date = d; if (dd > x.dispatch) x.dispatch = dd;
      });
    }
    try { const js = JSON.stringify(all); if (js.length < 90000) cache.put('due_ship', js, 120); } catch (e) { /* not kept */ }
  }
  const by = {};
  (pos || []).forEach(p => { p = String(p || '').trim(); if (p && all[p]) by[p] = all[p]; });
  return { linked: true, by: by };
}

/** The Shipment Manager's spreadsheet, opened once per run (a sync used to open it 3–4 times, ~1 s each). */
const SM_SS_ = {};
function openSm_(id) { return SM_SS_[id] || (SM_SS_[id] = SpreadsheetApp.openById(id)); }
/** Its SHIPMENTS rows (from row 2, columns A–N), read once per run: a sync used to read the whole tab three times. */
let SM_SHIP_ROWS_ = null;
function smShipRows_(shSh) {
  if (SM_SHIP_ROWS_) return SM_SHIP_ROWS_;
  const width = Math.max(11, Math.min(14, shSh.getLastColumn()));
  return (SM_SHIP_ROWS_ = shSh.getLastRow() > 1 ? shSh.getRange(2, 1, shSh.getLastRow() - 1, width).getValues() : []);
}

function getShipLink(token) {
  auth_(token, 'Admin');
  const id = PropertiesService.getScriptProperties().getProperty('SHIP_SHEET_ID');
  return { url: id ? 'https://docs.google.com/spreadsheets/d/' + id + '/edit' : '' };
}

/**
 * Saves the Shipment Manager sheet link after checking it can be read, and fills in the shipped quantities of ROs
 * delivered in the last 10 days that do not have them yet.
 */
function saveShipLink(token, url) {
  auth_(token, 'Admin');
  const m = String(url || '').match(/\/d\/([\w-]{20,})/) || String(url || '').match(/^([\w-]{20,})$/);
  if (!m) throw new Error('Paste the Shipment Manager Google Sheet link.');
  let tab;
  try { tab = SpreadsheetApp.openById(m[1]).getSheetByName('BLINKIT_PO'); }
  catch (e) { throw new Error('The planner cannot open that sheet: ' + e.message + ' (the Google account the planner runs as needs access to it).'); }
  if (!tab) throw new Error('That sheet has no BLINKIT_PO tab.');
  const p = PropertiesService.getScriptProperties();
  p.setProperty('SHIP_SHEET_ID', m[1]);
  // Back-fill: recently delivered ROs without a shipped quantity.
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const log = ensureLog_(), all = readLog_();
    const due = all.filter(r => r.status === 'Delivered' && r.roNo && r.shippedQty == null && r.deliveredOn instanceof Date && r.deliveredOn.getTime() >= Date.now() - 10 * 864e5);
    const sm = shippedQtyMap_(due.map(r => r.roNo));
    let n = 0;
    due.forEach(r => { const q = sm[String(r.roNo).trim() + '|' + r.item]; if (q === undefined) return; log.getRange(r.row, L['Shipped Qty'] + 1).setValue(q); n++; });
    return { ok: true, filled: n, pos: tab.getLastRow() - 1 };
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- Dummy RO Invoice (made by the Shipment Manager) ---------------- */

// The key the Shipment Manager expects from the Planner (its Script Property PLANNER_API_SECRET) is kept only in this script's
// Script Properties: SM_API_SECRET. It is asked at its own address: the Google link saved in SM_WEBAPP_URL answered with old rules
// after the move to Cloudflare (28 Dec 2026), so it is no longer used.
const SM_NEW_URL_ = 'https://shipment.travalate.workers.dev/exec';
const SM_URL_RE_ = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]{20,}\/exec$/;

function getSmApi(token) {
  auth_(token, 'Admin');
  const p = PropertiesService.getScriptProperties();
  return { url: p.getProperty('SM_WEBAPP_URL') || '', hasKey: !!p.getProperty('SM_API_SECRET') };
}

/** Saves the link (and key, when given) and checks the Shipment Manager answers with that key. */
function saveSmApi(token, url, key) {
  auth_(token, 'Admin');
  url = String(url || '').trim();
  if (url && !SM_URL_RE_.test(url)) throw new Error('Paste the Shipment Manager web-app link: https://script.google.com/macros/s/…/exec');
  const p = PropertiesService.getScriptProperties();
  if (url) p.setProperty('SM_WEBAPP_URL', url);
  if (key) p.setProperty('SM_API_SECRET', String(key).trim());
  if (!p.getProperty('SM_API_SECRET')) throw new Error('Enter the Planner key too.');
  // A test with no RO: a working setup answers "could not read the RO PDF".
  const r = smCall_({ rawText: '' });
  if (/did not accept/i.test(r.message || '')) throw new Error(r.message);
  if (r.notHooked) throw new Error(r.message);
  return { ok: true };
}

function smCall_(extra) {
  const key = PropertiesService.getScriptProperties().getProperty('SM_API_SECRET');
  if (!key) return { success: false, message: 'Set the Planner key in Settings → Shipment Manager first.' };
  const resp = UrlFetchApp.fetch(SM_NEW_URL_, {
    method: 'post', contentType: 'text/plain', muteHttpExceptions: true, followRedirects: true,
    payload: JSON.stringify(Object.assign({ action: 'plannerDummyRoInvoice', secret: key }, extra || {})),
  });
  let res;
  try { res = JSON.parse(resp.getContentText()); } catch (e) {
    return { success: false, notHooked: true, message: 'The Shipment Manager did not answer (HTTP ' + resp.getResponseCode() + '). Try again in a minute.' };
  }
  // An answer without our fields: the Shipment Manager's doPost does not pass this request on yet.
  if (!res || res.from !== 'plannerDummyRo') return { success: false, notHooked: true, message: 'The Shipment Manager does not know this request yet: its automatic deploy has not run yet (GitHub → Actions → Deploy Shipment Manager).' };
  return res;
}

/** RO PDF text → the Shipment Manager makes a Dummy RO Invoice (SI/2026-27/D001…) and returns it for the PDF. */
function dummyRoInvoice(token, rawText) {
  auth_(token, 'Planner');
  if (!String(rawText || '').trim()) throw new Error('The RO PDF had no text.');
  const r = smCall_({ rawText: String(rawText) });
  if (!r.success) throw new Error(r.message || 'The Shipment Manager could not make the invoice.');
  return { invoice: r.invoice, warehouse: r.warehouse || '', boxCount: r.boxCount || 0, leftOut: r.leftOut || [], aiUsed: !!r.aiUsed };
}

/**
 * Orders → Upload POs: a PO PDF's text → the Shipment Manager, where it can be packed. o = { platform, text, wh, check };
 * check: only ask what it reads and whether it has this PO already.
 */
function poToShipmentManager(token, o) {
  const u = auth_(token, 'Planner');
  o = o || {};
  if (!String(o.text || '').trim()) throw new Error('The PDF had no text.');
  const r = smCall_({ op: 'po', platform: String(o.platform || ''), poText: String(o.text), warehouseName: String(o.wh || ''), check: !!o.check, uploadedBy: (u.name || u.id) + ' (Planner)' });
  if (r.success && !r.po) throw new Error('The Shipment Manager does not know this request yet. Try again in a few minutes.');
  if (!r.success) throw new Error(r.message || 'The Shipment Manager did not take the PO.');
  return r;
}

/* ---------------- Settings & SKUs ---------------- */

function saveSettings(token, s) {
  auth_(token, 'Admin');
  s = s || {};
  const map = {
    'Company': s.company, 'Cover Days': s.coverDays, 'Min Line Qty': s.minLine, 'Round To': s.roundTo,
    'Shipping Address': s.address, 'New Listing Starters': s.starters === undefined ? undefined : (s.starters ? 'Yes' : 'No'),
    'Carry Over Days': s.carryDays,
    'Dispatch Capacity': s.dispatchCap, 'Dispatch Days': s.dispatchDays, 'Lead Days': s.leadDays,
    'Short Lead Days': s.shortLeadDays, 'Short Lead Warehouses': s.shortLeadWh, 'Packing Days': s.packDays,
    'Swiggy City Map': s.swiggyMap, 'Zepto City Map': s.zeptoMap,
  };
  if (map['Dispatch Capacity'] !== undefined && !(Number(map['Dispatch Capacity']) >= 1)) throw new Error('Dispatch Capacity must be a number above 0.');
  ['Lead Days', 'Short Lead Days'].forEach(k => {
    if (map[k] !== undefined && !(Number(map[k]) >= 1 && Number(map[k]) <= 60)) throw new Error(k + ' must be a number from 1 to 60.');
  });
  if (map['Packing Days'] !== undefined && !(Number(map['Packing Days']) >= 0 && Number(map['Packing Days']) <= 10)) throw new Error('Packing Days must be a number from 0 to 10.');
  ['Cover Days', 'Min Line Qty', 'Round To'].forEach(k => {
    if (map[k] !== undefined && !(Number(map[k]) >= 1 && Number(map[k]) <= 120)) throw new Error(k + ' must be a number from 1 to 120.');
  });
  if (map['Carry Over Days'] !== undefined && !(Number(map['Carry Over Days']) >= 0 && Number(map['Carry Over Days']) <= 31)) {
    throw new Error('Carry Over Days must be a number from 0 to 31 (0 = do not carry over).');
  }
  const sh = sheet_(TAB.SETTINGS);
  const keys = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
  Object.keys(map).forEach(k => {
    if (map[k] === undefined) return;
    const i = keys.indexOf(k);
    const val = typeof map[k] === 'string' ? map[k] : Number(map[k]);
    if (i >= 0) sh.getRange(i + 2, 2).setValue(val);
    else sh.appendRow([k, val, '']);
  });
  // Lead / packing / dispatch days move the dispatch day shown in the month-tab RO headings: rewrite them.
  if (['Dispatch Days', 'Lead Days', 'Short Lead Days', 'Short Lead Warehouses', 'Packing Days'].some(k => map[k] !== undefined)) {
    DISPATCH_CONF_CACHE_ = null;
    try { refreshHeadings_(readLog_().filter(r => OPEN_STATUSES.indexOf(r.status) >= 0 && !r.logOnly)); } catch (e) { /* settings are saved either way */ }
  }
  return getSettings_();
}

/**
 * Reads the newest month tab that has items and compares it with the SKU list:
 *  - Group = the block (TBI / TBO / TBG) the item sits in; Tier = column C of its rows (L1–L4 …). When an item
 *    differs between warehouses, the value it has most often wins (a tie keeps the SKU list's value).
 *  - Clashes = an item listed in two different group blocks of the SAME warehouse (fix those in the sheet).
 * apply = false only lists the changes; apply = true also saves them.
 */
function groupsFromMonthTab(token, apply) {
  auth_(token, 'Admin');
  const tabs = monthTabs_();
  let tab = null, seen = null;
  for (let t = 0; t < tabs.length && !tab; t++) {
    const sh = tabs[t].sheet;
    const v = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 3).getValues();
    const c = {};
    let group = '', wh = '';
    v.forEach(r => {
      const a = typeof r[0] === 'string' ? r[0].trim() : r[0];
      const m = typeof a === 'string' ? a.match(BLOCK_RE) : null;
      if (m) { wh = m[1].trim(); group = m[2]; return; }
      if (!group || typeof a !== 'number' || a <= 1000) return;
      const k = String(a);
      const x = c[k] = c[k] || { groups: {}, tiers: {}, sku: '', where: {} };
      if (!x.sku && r[1] !== '') x.sku = String(r[1]);
      x.groups[group] = (x.groups[group] || 0) + 1;
      const tier = String(r[2] == null ? '' : r[2]).trim();
      if (tier) x.tiers[tier] = (x.tiers[tier] || 0) + 1;
      (x.where[wh] = x.where[wh] || []).indexOf(group) < 0 && x.where[wh].push(group);
    });
    if (Object.keys(c).length) { tab = tabs[t]; seen = c; }
  }
  if (!tab) return { tab: '', changes: [], clashes: [] };

  const pick = (counts, cur) => {
    let best = '';
    Object.keys(counts).forEach(k => { if (!best || counts[k] > counts[best]) best = k; });
    return cur && counts[cur] && counts[cur] === counts[best] ? cur : best;
  };
  const byItem = {};
  getSkus_().forEach(s => { byItem[String(s.item)] = s; });
  const changes = [], clashes = [];
  Object.keys(seen).sort().forEach(k => {
    const x = seen[k], s = byItem[k];
    const curG = s ? s.group : '', curT = s ? String(s.tier || '').trim() : '';
    const g = pick(x.groups, curG) || curG, t = pick(x.tiers, curT) || curT;
    Object.keys(x.where).forEach(w => {
      if (x.where[w].length > 1) clashes.push({ item: Number(k), sku: s ? s.sku : x.sku, wh: w, groups: x.where[w].join(' + ') });
    });
    if (g === curG && t === curT && s) return;
    changes.push({
      item: Number(k), sku: s ? s.sku : x.sku, from: curG, to: g, fromTier: curT, toTier: t,
      where: GROUPS.filter(q => x.groups[q]).map(q => q + ' ×' + x.groups[q]).join(', ') +
        (Object.keys(x.tiers).length > 1 ? ' · tiers ' + Object.keys(x.tiers).map(q => q + ' ×' + x.tiers[q]).join(', ') : ''),
      row: s ? { item: s.item, sku: s.sku, name: s.name, group: g, tier: t, active: s.active }
             : { item: Number(k), sku: x.sku, name: '', group: g, tier: t, active: true },
    });
  });
  if (apply && changes.length) saveSkus(token, changes.map(x => x.row));
  return {
    tab: tab.name, applied: !!apply, clashes: clashes, skus: apply ? getSkus_() : undefined,
    changes: changes.map(x => ({ item: x.item, sku: x.sku, from: x.from, to: x.to, fromTier: x.fromTier, toTier: x.toTier, where: x.where })),
  };
}

/* ---------------- Group change: the item's row and its RO quantities move to the new group's block ---------------- */
/*
 * When an SKU's group changes (e.g. Vaccum TBO → TBG), its row in the newest month tab moves, in every warehouse,
 * from its old block to the new group's block: the whole row (stock days, D A, formulas, notes on the row), copied
 * into a row inserted inside the new block, then the old row is deleted. Its RO quantities (columns D–H, plus added
 * ones) go under their own RO in the new block: the RO's column there (same RO), else the column with the same heading
 * (ROs typed by hand), else a free column that gets the RO's heading. The RO Log lines follow (group, column, and the
 * RO's batch for that group). Frozen tabs are never changed.
 */
const roKeyOf_ = r => r.merged ? 'M' + r.merged + whNorm_(r.wh) : r.roNo ? 'N' + r.roNo + whNorm_(r.wh) : 'B' + r.batch;
const headKey_ = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();

/** The month tab a group change moves rows in: the newest one, unless it is frozen. */
function groupMoveTab_() { const t = monthTabs_()[0]; return t && !isFrozen_(t.name) ? t : null; }

/**
 * What moving `item` into group `to` does at warehouse `wh` of a tab (values v = tabValues_): null when the item has no
 * row there outside the `to` block; else { wh, from, S, T (blocks), src (0-based row), dst (its existing row in the new
 * block, or -1), at (0-based row a new one is inserted before), moves: [{ c, c2, qty, head, isNew, lines }], needCol }
 * or { wh, from, skip } when the warehouse has no block for the new group.
 */
function groupMovePlan_(sh, v, wh, item, to, all) {
  let S = null, from = '';
  GROUPS.forEach(g => { if (!S && g !== to) { const b = findBlock_(v, wh, g); if (b && b.items[item] !== undefined) { S = b; from = g; } } });
  if (!S) return null;
  const T = findBlock_(v, wh, to), name = sh.getName();
  if (!T) return { wh: wh, from: from, skip: 'no ' + to + ' block' };
  const src = S.items[item], cols = roCols_(sh), n = cols.length, base = FIRST_RO_COL - 1;
  const dst = T.items[item] !== undefined ? T.items[item] : -1;
  // A new row goes right under the block's first item: inside any total over the block (the warehouse's day totals
  // sum a fixed range, which may stop before the rows added at the end of a block).
  const at = T.firstItem >= 0 ? T.firstItem + 1 : T.headRow + 1;
  const used = c => {
    for (let i = T.start + 1; i <= T.end; i++) { const a = v[i][0]; if (typeof a === 'number' && a > 1000 && v[i][base + c] !== '' && v[i][base + c] !== null) return true; }
    return false;
  };
  const taken = {}, moves = [];
  let needCol = false;
  for (let c = 0; c < n; c++) {
    const qty = v[src][base + c];
    if (qty === '' || qty === null) continue;
    const head = String(v[S.headRow][base + c] || '');
    const lines = all.filter(r => r.item === item && whNorm_(r.wh) === whNorm_(wh) && r.status !== 'Cancelled' && !(r.removedAt instanceof Date) &&
      r.refs.some(f => f.t === name && f.c === cols[c]));
    let c2 = -1, isNew = false;
    if (lines.length) { // the same RO's column in the new block
      const rk = roKeyOf_(lines[0]);
      all.forEach(r => {
        if (c2 >= 0 || roKeyOf_(r) !== rk || r.group !== to || r.status === 'Cancelled' || r.removedAt instanceof Date) return;
        const f = r.refs.filter(x => x.t === name)[0]; if (f) c2 = cols.indexOf(f.c);
      });
    }
    if (c2 < 0 && headKey_(head)) for (let k = 0; k < n && c2 < 0; k++) if (headKey_(v[T.headRow][base + k]) === headKey_(head)) c2 = k;
    if (c2 < 0) {
      for (let k = 0; k < n && c2 < 0; k++) if (!taken[k] && !used(k) && !headKey_(v[T.headRow][base + k])) c2 = k;
      isNew = true;
      if (c2 < 0) needCol = true; // the block has no free RO column: one is added when moving (c2 -1 in the preview)
    }
    if (c2 >= 0) taken[c2] = 1;
    moves.push({ c: c, c2: c2, qty: qty, head: head, isNew: isNew, lines: lines });
  }
  return { wh: wh, from: from, S: S, T: T, src: src, dst: dst, at: at, moves: moves, needCol: needCol };
}

/**
 * Today's stock column of an item row (1-based): the rightmost day column holding a formula (the daily updater's);
 * notes typed in later day columns don't count. 0 when none is found.
 */
function todayCol_(sh, row1) {
  const L0 = dayLayout_(sh, row1);
  for (let c = L0.width; c > L0.roEnd; c--) if (L0.isDay(c) && L0.forms[c - 1]) return c;
  return L0.current;
}
/** Does the item's row hold anything right of today's stock column (notes, small tables)? */
function rowSideNotes_(sh, row0) {
  try {
    const cur = todayCol_(sh, row0 + 1), w = sh.getLastColumn();
    if (!cur || cur >= w) return false;
    return sh.getRange(row0 + 1, cur + 1, 1, w - cur).getValues()[0].some(x => x !== '' && x !== null);
  } catch (e) { return false; }
}
/** Cells right of today's stock column over 0-based rows lo..hi: their content and look, to put back after rows move. */
function snapSide_(sh, col, lo, hi) {
  const w = sh.getLastColumn();
  if (!col || col >= w || hi < lo) return null;
  const r = sh.getRange(lo + 1, col + 1, hi - lo + 1, w - col), f = r.getFormulas();
  return {
    col: col, lo: lo, w: w - col, vals: r.getValues().map((row, i) => row.map((x, j) => f[i][j] || x)), notes: r.getNotes(),
    bg: r.getBackgrounds(), fc: r.getFontColors(), fw: r.getFontWeights(), nf: r.getNumberFormats(),
  };
}
function putSide_(sh, s) {
  if (!s) return;
  const r = sh.getRange(s.lo + 1, s.col + 1, s.vals.length, s.w);
  r.setValues(s.vals); r.setNotes(s.notes); r.setBackgrounds(s.bg); r.setFontColors(s.fc); r.setFontWeights(s.fw); r.setNumberFormats(s.nf);
}

/** Changed groups among the rows sent from Settings → SKUs: [{ item, sku, from, to }] (an item with no group yet is not moved). */
function groupChanges_(rows) {
  const cur = {}; getSkus_().forEach(s => { cur[s.item] = s; });
  return (rows || []).map(r => {
    const s = cur[Number(r.item)], to = String(r.group || '').toUpperCase();
    return s && s.group && to && GROUPS.indexOf(to) >= 0 && s.group !== to ? { item: Number(r.item), sku: s.sku || r.sku || '', from: s.group, to: to } : null;
  }).filter(Boolean);
}

/** Settings → SKUs, before saving a group change: what would move in the newest month tab (nothing is changed). */
function previewGroupMove(token, rows) {
  auth_(token, 'Admin');
  const tab = groupMoveTab_(), changes = groupChanges_(rows);
  if (!tab || !changes.length) return { tab: tab ? tab.name : '', items: [] };
  const sh = tab.sheet, v = readBlockValues_(sh), all = readLog_(), whs = blockWarehouses_(sh), cols = roCols_(sh);
  return {
    tab: tab.name,
    items: changes.map(ch => ({
      item: ch.item, sku: ch.sku, from: ch.from, to: ch.to,
      warehouses: whs.map(wh => {
        const p = groupMovePlan_(sh, v, wh, ch.item, ch.to, all);
        if (!p) return null;
        if (p.skip) return { wh: wh, from: p.from, skip: p.skip };
        return {
          wh: wh, from: p.from, merge: p.dst >= 0, sideNotes: rowSideNotes_(sh, p.src), needCol: p.needCol,
          moves: p.moves.map(m => ({ qty: m.qty, head: m.head, col: m.c2 >= 0 ? cols[m.c2] : '', isNew: m.isNew, typed: !m.lines.length })),
        };
      }).filter(Boolean),
    })),
  };
}

/** Moves one warehouse's row of `item` into the `to` block (see above). Returns what moved, or null. */
function moveItemRow_(sh, wh, item, to, all, log, who) {
  const name = sh.getName();
  let p = null;
  for (let tries = 0; tries < 4; tries++) { // no free RO column in the new block: the tab gets one more, then again
    delete TABV_[name];
    p = groupMovePlan_(sh, tabValues_(sh), wh, item, to, all);
    if (!p || p.skip || !p.needCol) break;
    addRoColumn_(sh);
  }
  if (!p || p.skip) return p;
  const cols = roCols_(sh), n = cols.length, width = sh.getLastColumn(), base = FIRST_RO_COL - 1, v = tabValues_(sh);
  // The RO cells' notes and red "not sent" marks go with their quantities.
  const srcRo = sh.getRange(p.src + 1, FIRST_RO_COL, 1, n);
  const notes = srcRo.getNotes()[0], colors = srcRo.getFontColors()[0], weights = srcRo.getFontWeights()[0];
  // An RO column of the old block that has no other quantity there loses its heading (the tidy closes the gap).
  const emptied = p.moves.filter(m => {
    for (let i = p.S.start + 1; i <= p.S.end; i++) { const a = v[i][0]; if (i !== p.src && typeof a === 'number' && a > 1000 && v[i][base + m.c] !== '' && v[i][base + m.c] !== null) return false; }
    return true;
  });
  const ins = p.dst < 0, shift = r => r + (ins && r >= p.at ? 1 : 0); // rows at or below the insert move one down
  // Only columns A to today's stock column move: what is typed right of it (notes, small tables) stays where it is.
  // Rows between the old and the new place shift by one, so their cells over there are put back afterwards.
  const side = ins ? snapSide_(sh, todayCol_(sh, p.src + 1), Math.min(p.src, p.at), p.src < p.at ? p.at - 1 : p.src) : null;
  let src = p.src, dst = p.dst;
  if (ins) {
    // A row inserted inside the new block (just above its last item, so totals over the block take it in), then the
    // whole old row copied into it: its formulas follow the row like a copy-paste.
    sh.insertRowBefore(p.at + 1);
    src = shift(p.src); dst = p.at;
    sh.getRange(src + 1, 1, 1, width).copyTo(sh.getRange(dst + 1, 1, 1, width));
    const ro = sh.getRange(dst + 1, FIRST_RO_COL, 1, n);
    ro.clearContent(); ro.clearNote(); ro.setFontColor(null).setFontWeight(null);
  }
  const done = [];
  p.moves.forEach(m => {
    const cell = sh.getRange(dst + 1, FIRST_RO_COL + m.c2), had = ins ? '' : v[p.dst][base + m.c2];
    cell.setValue(had !== '' && had !== null ? (Number(had) || 0) + (Number(m.qty) || 0) : m.qty);
    if (notes[m.c]) cell.setNote(notes[m.c]);
    if (colors[m.c] && colors[m.c] !== '#000000') cell.setFontColor(colors[m.c]);
    if (weights[m.c] === 'bold') cell.setFontWeight('bold');
    if (m.isNew && m.head) writeLabel_(sh.getRange(shift(p.T.headRow) + 1, FIRST_RO_COL + m.c2), m.head);
    done.push({ qty: m.qty, head: m.head, from: cols[m.c], col: cols[m.c2], isNew: m.isNew, typed: !m.lines.length });
  });
  emptied.forEach(m => { sh.getRange(shift(p.S.headRow) + 1, FIRST_RO_COL + m.c).clearContent(); });
  sh.deleteRow(src + 1);
  putSide_(sh, side);
  delete TABV_[name]; delete TAB_FULL_[name];
  // The RO Log: these lines are now in the new group, in their RO's column there and in that RO's batch for the group.
  const now = new Date();
  p.moves.forEach(m => m.lines.forEach(r => {
    const sib = all.filter(x => x !== r && roKeyOf_(x) === roKeyOf_(r) && x.group === to && x.status !== 'Cancelled')[0];
    const oldBatch = r.batch;
    if (!r.merged && !String(r.roNo || '').trim() && all.some(x => x.batch === oldBatch && x !== r)) { // no RO number: its two group batches are linked as one RO
      all.filter(x => x.batch === oldBatch).forEach(x => { x.merged = oldBatch; log.getRange(x.row, L['Merged RO'] + 1).setValue(oldBatch); });
    }
    r.batch = sib ? sib.batch : oldBatch + '-' + to;
    r.group = to;
    r.refs = r.refs.map(f => f.t === name && f.c === cols[m.c] ? mkRef_(name, cols[m.c2]) : f);
    log.getRange(r.row, L['Batch'] + 1).setValue(r.batch);
    log.getRange(r.row, L['Group'] + 1).setValue(to);
    log.getRange(r.row, L['Month Tab'] + 1).setValue(refsText_(r.refs));
    log.getRange(r.row, L['Tab Refs'] + 1).setValue(JSON.stringify(r.refs));
    log.getRange(r.row, L['Updated At'] + 1, 1, 2).setValues([[now, who]]);
  }));
  return { wh: wh, from: p.from, merged: p.dst >= 0, moves: done };
}

/**
 * Settings → SKUs, "Save and move": saves the SKU rows, then for every changed group moves the item's row and its RO
 * quantities in the newest month tab (all warehouses), and tidies the month tabs.
 */
function applyGroupMove(token, rows) {
  const u = auth_(token, 'Admin');
  const lock = LockService.getScriptLock();
  lock.waitLock(60000);
  try {
    const changes = groupChanges_(rows), tab = groupMoveTab_(), out = [], warnings = [];
    saveSkuRows_(rows);
    if (tab && changes.length) {
      const sh = tab.sheet, all = readLog_(), log = ensureLog_(), whs = blockWarehouses_(sh);
      changes.forEach(ch => whs.forEach(wh => {
        try {
          const r = moveItemRow_(sh, wh, ch.item, ch.to, all, log, u.name || u.id);
          if (r && r.skip) warnings.push(ch.sku + ' · ' + wh + ': not moved (' + r.skip + ').');
          else if (r) out.push(Object.assign({ item: ch.item, sku: ch.sku, to: ch.to }, r));
        } catch (e) { warnings.push(ch.sku + ' · ' + wh + ': ' + e.message); }
      }));
      try { compactMonthTabs_(); } catch (e) { tidyAfterRemoval_(); }
    }
    return { tab: tab ? tab.name : '', moved: out, warnings: warnings, skus: getSkus_() };
  } finally {
    lock.releaseLock();
  }
}

/** rows = [{ item, sku, name, group, tier, active }] — adds or updates by Item ID. */
function saveSkus(token, rows) {
  auth_(token, 'Admin');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { saveSkuRows_(rows); } finally { lock.releaseLock(); }
  return getSkus_();
}
/** Writes SKU rows into Planner SKUs (call with the script lock held). */
function saveSkuRows_(rows) {
  const sh = ensureSheet_(TAB.SKUS, SKU_HEAD); // adds the "TI SKU" heading to an older tab
  {
    const cur = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
    (rows || []).forEach(r => {
      const id = Number(r.item);
      if (!id) return;
      const group = String(r.group || '').toUpperCase();
      if (group && GROUPS.indexOf(group) < 0) throw new Error('Group must be ' + GROUPS.join(', ') + '.');
      const vals = [id, String(r.sku || ''), String(r.name || ''), group, String(r.tier || ''), r.active === false ? 'No' : 'Yes'];
      const i = cur.indexOf(String(id));
      // TI SKU is only changed when the caller sends it (e.g. "Take groups & tiers" leaves it as it is).
      const ti = r.tiSku === undefined ? undefined : String(r.tiSku || '').trim();
      if (i >= 0) {
        sh.getRange(i + 2, 1, 1, vals.length).setValues([vals]);
        if (ti !== undefined) sh.getRange(i + 2, vals.length + 1).setValue(ti);
      } else { sh.appendRow(vals.concat([ti || ''])); cur.push(String(id)); }
    });
  }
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
const MAINT_USER = 'pramil'; // Pramil's User ID, in small letters
/** Stops everyone but Pramil while Maintenance Mode is on. */
function maintStop_(isPramil) { if (!isPramil && maintOn_()) throw new Error(MAINT_MSG); }
