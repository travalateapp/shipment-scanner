/**
 * Purchase Order App — Google Apps Script
 *
 * 1. Create a Google Sheet → Extensions → Apps Script.
 * 2. Paste this file as Code.gs and Index.html as an HTML file named "Index".
 * 3. Run setup() once (authorise when asked), then check the Settings tab.
 * 4. Deploy → New deployment → Web app
 *      Execute as: Me      Who has access: Anyone
 *    Nobody needs a Google account or access to your Drive: every PDF is downloaded straight to the
 *    phone/computer. Set "App PIN" in Settings so only people who know the PIN can use the app.
 *
 * The first PO for a vendor saves the vendor's full details in the Vendors tab and its items/rates
 * in the Vendor Products tab. From then on, picking the vendor fills everything in automatically.
 */

const SHEET = {
  SETTINGS: 'Settings',
  VENDORS: 'Vendors',
  POS: 'Purchase Orders',
  ITEMS: 'PO Items',
  PRODUCTS: 'Vendor Products',
};

const VENDOR_HEADERS = ['Vendor ID', 'Vendor Name', 'Contact Person', 'Address', 'City / State', 'Phone',
  'Email', 'GSTIN', 'Created At', 'Updated At', 'WhatsApp'];
const PO_HEADERS = ['PO #', 'Date', 'Vendor ID', 'Vendor Name', 'Requisitioner', 'Ship Via', 'F.O.B.',
  'Shipping Terms', 'Subtotal', 'Tax %', 'Tax', 'Shipping', 'Other', 'Total', 'Comments', 'PDF Link',
  'PDF File ID', 'Created By', 'Created At', 'Our Contact Name', 'Our Contact Phone',
  // Set by the Production App as bills come in: Open, Part received, Received, Closed. Source Ref = its order ids.
  'Status', 'Status Note', 'Source Ref'];
const ITEM_HEADERS = ['PO #', 'Vendor ID', 'Item #', 'Description', 'Qty', 'Unit Price', 'Total', 'Ref'];
/** Each vendor's products and current rate. Updated by every PO and by the Vendors screen. */
const PRODUCT_HEADERS = ['Vendor ID', 'Item #', 'Description', 'Rate', 'Last Ordered', 'Updated At'];

/** Settings tab: one row per setting. Edit the values in the Sheet, not here. */
const SETTING_DEFAULTS = [
  ['Company Name', 'Sethi Industries'],
  ['Company Address', 'H-1177, Sitapura Industrial Area'],
  ['Company City / State', 'Jaipur, Rajasthan'],
  ['Company Phone', '9660598669'],
  ['Company GSTIN', ''],
  ['Ship To Name', 'Sethi Industries'],
  ['Ship To Contact', 'Sethi Industries'],
  ['Ship To Address', 'H-1177, Sitapura Industrial Area'],
  ['Ship To City / State', 'Jaipur, Rajasthan'],
  ['Ship To Phone', '9660598669'],
  // Default "please contact" person. Each PO can use another person; the form remembers the last one used.
  ['Contact Person', 'Pramil'],
  ['Contact Phone', '9660598669'],
  ['Default Comments', 'Thank you for your business.'],
  ['Default Tax %', 5],
  ['Next PO Number', 211],
  ['PDF Folder ID', ''],
  // Leave empty for no PIN. When set, the app asks for it once on each phone/computer.
  ['App PIN', ''],
  // Shared secret for the Production App (it creates POs here and downloads their PDFs). Empty = no other app can.
  ['API Secret', ''],
  // Opens the app for Pramil during Maintenance Mode (this app has no users). Empty = nobody.
  ['Maintenance PIN', ''],
];

const PDF_MIN_ROWS = 15; // empty rows keep the item table the same height as the template

// ---------------------------------------------------------------- setup / web app

function setup() {
  const ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, SHEET.VENDORS, VENDOR_HEADERS);
  ensureSheet_(ss, SHEET.POS, PO_HEADERS);
  ensureSheet_(ss, SHEET.ITEMS, ITEM_HEADERS);
  const prod = ensureSheet_(ss, SHEET.PRODUCTS, PRODUCT_HEADERS);
  if (prod.getLastRow() < 2) seedProductsFromHistory_();

  const st = ensureSheet_(ss, SHEET.SETTINGS, ['Setting', 'Value']);
  const have = st.getLastRow() > 1
    ? st.getRange(2, 1, st.getLastRow() - 1, 1).getValues().map(r => String(r[0]))
    : [];
  SETTING_DEFAULTS.forEach(([k, v]) => { if (have.indexOf(k) < 0) st.appendRow([k, v]); });
  st.autoResizeColumns(1, 2);

  const s = getSettings_();
  if (!s['PDF Folder ID'] || !folderExists_(s['PDF Folder ID'])) {
    const folder = DriveApp.createFolder('Purchase Orders (PDF)');
    setSetting_('PDF Folder ID', folder.getId());
  }
  const del = ss.getSheetByName('Sheet1');
  if (del && del.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(del);
}

function doGet(e) {
  const t = HtmlService.createTemplateFromFile('Index');
  t.company = getSettings_()['Company Name'] || 'Purchase Orders';
  const pass = String((e && e.parameter && e.parameter.portal) || '');
  t.portal = portalPassOk_(pass) ? pass : ''; // opened from portals.travalate.workers.dev: no PIN is asked
  return t.evaluate()
    .setTitle(t.company + ' – Purchase Orders')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL); // Portals shows it as a tab inside its own page
}

// ---------------------------------------------------------------- API used by Index.html
// Every function the page calls takes the App PIN as its last argument.

/** Throws PIN_REQUIRED (the page then asks for the PIN) when Settings has an App PIN and it doesn't match. */
function checkPin_(pin) {
  const want = String(getSettings_()['App PIN'] || '').trim();
  if (want && String(pin || '').trim() !== want && !portalPassOk_(pin)) throw new Error('PIN_REQUIRED');
}

/**
 * Portals (portals.travalate.workers.dev) opens this app without asking for the PIN: the Production App, which has the API
 * Secret, asks for a pass (doPost, action portalPass) and it comes back in the link as ?portal=. The page then sends it
 * in the place of the PIN. A pass ends 6 hours after it was last used.
 */
function portalPass_() {
  const pass = 'P' + (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  CacheService.getScriptCache().put('portal_' + pass, '1', 21600);
  return pass;
}
function portalPassOk_(pass) {
  pass = String(pass || '');
  if (!/^P[0-9a-f]{64}$/.test(pass)) return false;
  const cache = CacheService.getScriptCache();
  if (!cache.get('portal_' + pass)) return false;
  cache.put('portal_' + pass, '1', 21600);
  return true;
}

function getInitData(pin) {
  maint_();
  checkPin_(pin);
  ensureSchema_();
  return initData_();
}

/**
 * setup() isn't run on deploy, so new columns (Vendors → WhatsApp, PO status, item Ref) get their headers the first
 * time the app or the Production App uses this version. Runs once per schema version.
 */
const SCHEMA_VERSION = '2';
function ensureSchema_() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('Schema') === SCHEMA_VERSION) return;
  const ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, SHEET.VENDORS, VENDOR_HEADERS);
  ensureSheet_(ss, SHEET.POS, PO_HEADERS);
  ensureSheet_(ss, SHEET.ITEMS, ITEM_HEADERS);
  props.setProperty('Schema', SCHEMA_VERSION);
}

/** Everything the form needs on load. */
function initData_() {
  const s = getSettings_();
  return {
    company: s['Company Name'],
    nextPoNumber: nextPoNumber_(s),
    taxPct: Number(s['Default Tax %']) || 0,
    comments: s['Default Comments'] || '',
    shipTo: shipTo_(s),
    vendors: getVendors_(),
    recent: getRecentPos_(25),
    contacts: getContacts_(s),
    today: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'),
  };
}

/**
 * Checks the form data and works out the totals. Used by savePO and updatePO.
 * Adds or updates the vendor (as before), so call it inside the script lock.
 */
function buildPo_(po, s, dry) {
  const poNumber = String(po.poNumber || '').trim();
  if (!poNumber) throw new Error('PO # is required.');
  if (!po.date) throw new Error('Date is required.');

  const items = (po.items || [])
    .map(it => ({
      item: String(it.item || '').trim(),
      description: String(it.description || '').trim(),
      qty: Number(it.qty) || 0,
      price: Number(it.price) || 0,
      ref: String(it.ref || '').trim(),
    }))
    .filter(it => it.item || it.description);
  if (!items.length) throw new Error('Add at least one item.');
  items.forEach(it => { it.total = round2_(it.qty * it.price); });

  const vendor = dry ? previewVendor_(po.vendor || {}) : upsertVendor_(po.vendor || {});

  const subtotal = round2_(items.reduce((a, it) => a + it.total, 0));
  const taxPct = Number(po.taxPct) || 0;
  const tax = round2_(subtotal * taxPct / 100);
  const shipping = Number(po.shipping) || 0;
  const other = Number(po.other) || 0;
  const total = round2_(subtotal + tax + shipping + other);

  const date = parseDate_(po.date);
  return {
    poNumber: poNumber,
    date: date,
    dateText: Utilities.formatDate(date, Session.getScriptTimeZone(), 'dd/MM/yyyy'),
    vendor: vendor,
    shipTo: shipTo_(s),
    contactName: String(po.contactName || '').trim(),
    contactPhone: String(po.contactPhone || '').trim(),
    requisitioner: String(po.requisitioner || '').trim(),
    shipVia: String(po.shipVia || '').trim(),
    fob: String(po.fob || '').trim(),
    terms: String(po.terms || '').trim(),
    items: items,
    subtotal: subtotal, taxPct: taxPct, tax: tax, shipping: shipping, other: other, total: total,
    comments: String(po.comments || '').trim(),
    settings: s,
  };
}

/**
 * The Purchase Orders row for a PO. Created By / Created At and [Status, Status Note, Source Ref] are passed in so an
 * edit keeps them.
 */
function poRow_(d, file, createdBy, createdAt, keep) {
  keep = keep || ['Open', '', ''];
  return ["'" + d.poNumber, d.date, d.vendor.id, d.vendor.name, d.requisitioner, d.shipVia, d.fob, d.terms,
    d.subtotal, d.taxPct, d.tax, d.shipping, d.other, d.total, d.comments, file.getUrl(), file.getId(),
    createdBy, createdAt, d.contactName, "'" + d.contactPhone, keep[0] || 'Open', keep[1] || '', keep[2] || ''];
}

function appendItems_(d) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.ITEMS);
  const rows = d.items.map(it => ["'" + d.poNumber, d.vendor.id, it.item, it.description, it.qty, it.price, it.total, it.ref || '']);
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, ITEM_HEADERS.length).setValues(rows);
}

/**
 * Saves the PO, adds or updates the vendor, creates the PDF (a copy is kept in the owner's Drive).
 * Returns the PDF itself (base64) so the page downloads it to the device, plus the refreshed lists.
 */
function savePO(po, pin) {
  maint_();
  checkPin_(pin);
  return savePO_(po);
}
function savePO_(po) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const s = getSettings_();
    if (!String(po.poNumber || '').trim()) po.poNumber = String(nextPoNumber_(s)); // the next number (Production App)
    // A retry from the Production App with the same order ids gets the PO already made (no second PO).
    if (po.sourceRef) {
      const had = SpreadsheetApp.getActive().getSheetByName(SHEET.POS).getDataRange().getValues()
        .find((r, i) => i > 0 && String(r[23] || '') === String(po.sourceRef));
      if (had) return { poNumber: String(had[0]), total: Number(had[13]) || 0, existing: true };
    }
    const poNumber = String(po.poNumber || '').trim();
    if (poNumber && poExists_(poNumber)) throw new Error('PO # ' + poNumber + ' already exists. Use another number.');
    const d = buildPo_(po, s);

    const file = createPdf_(d);
    SpreadsheetApp.getActive().getSheetByName(SHEET.POS).appendRow(poRow_(d, file, userEmail_(), new Date(), ['Open', '', po.sourceRef || '']));
    appendItems_(d);

    // Move the counter past this number (also when a higher number was typed by hand).
    const n = Number(d.poNumber);
    if (isFinite(n) && n >= (Number(s['Next PO Number']) || 0)) setSetting_('Next PO Number', n + 1);

    // The PO is already saved: a problem with the vendor's product list must not report it as failed
    // (that made people save again and create the same PO twice).
    try { upsertProducts_(d.vendor.id, d.items, d.date); } catch (e) { console.error('upsertProducts_: ' + e); }

    return Object.assign(pdfResult_(file), { poNumber: d.poNumber, total: d.total, init: initData_() });
  } finally {
    lock.releaseLock();
  }
}

/** Everything about a saved PO, to open it on the New PO screen for editing. */
function getPo(poNumber, pin) {
  maint_();
  checkPin_(pin);
  return getPo_(poNumber);
}
function getPo_(poNumber) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.POS);
  const r = sh.getDataRange().getValues().find((x, k) => k > 0 && String(x[0]) === String(poNumber));
  if (!r) throw new Error('PO # ' + poNumber + ' not found.');
  const date = r[1] instanceof Date ? r[1] : new Date(r[1]);
  return {
    poNumber: String(r[0]),
    date: isNaN(date) ? '' : Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM-dd'),
    vendorId: String(r[2]), vendorName: String(r[3]),
    requisitioner: String(r[4]), shipVia: String(r[5]), fob: String(r[6]), terms: String(r[7]),
    taxPct: r[9] === '' ? '' : Number(r[9]) || 0,
    shipping: Number(r[11]) || '', other: Number(r[12]) || '',
    comments: String(r[14]), contactName: String(r[19] || ''), contactPhone: String(r[20] || ''),
    status: String(r[21] || 'Open'),
    items: poItems_(poNumber),
  };
}
function poItems_(poNumber) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.ITEMS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, ITEM_HEADERS.length).getValues()
    .filter(r => String(r[0]) === String(poNumber))
    .map(r => ({ item: String(r[2]), description: String(r[3]), qty: Number(r[4]) || 0, price: Number(r[5]) || 0, ref: String(r[7] || '') }));
}

/**
 * Saves changes to an existing PO: replaces its row and items, makes a new PDF (the old one goes to the bin)
 * and returns the new PDF like savePO. The PO # stays the same.
 */
function updatePO(po, pin) {
  maint_();
  checkPin_(pin);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return updatePO_(po);
  } finally {
    lock.releaseLock();
  }
}
/** updatePO inside the script lock (also used by addToPO). */
function updatePO_(po) {
  {
    const ss = SpreadsheetApp.getActive();
    const sh = ss.getSheetByName(SHEET.POS);
    const vals = sh.getDataRange().getValues();
    const poNumber = String(po.poNumber || '').trim();
    const i = vals.findIndex((r, k) => k > 0 && String(r[0]) === poNumber);
    if (i < 0) throw new Error('PO # ' + poNumber + ' not found. It may have been deleted.');
    const old = vals[i];

    const d = buildPo_(po, getSettings_());
    const file = createPdf_(d);
    sh.getRange(i + 1, 1, 1, PO_HEADERS.length).setValues([poRow_(d, file, old[17], old[18], [old[21], old[22], old[23]])]);

    // Replace the PO's item rows (bottom up, so row numbers stay right while deleting).
    const items = ss.getSheetByName(SHEET.ITEMS);
    const ivals = items.getDataRange().getValues();
    // A line keeps its Production App order id (Ref) when its description stays the same.
    const refOf = {};
    ivals.forEach((r, k) => { if (k > 0 && String(r[0]) === poNumber && r[7]) refOf[String(r[3]).trim().toLowerCase()] = String(r[7]); });
    d.items.forEach(it => { if (!it.ref) it.ref = refOf[it.description.toLowerCase()] || ''; });
    for (let k = ivals.length - 1; k > 0; k--) {
      if (String(ivals[k][0]) !== poNumber) continue;
      let top = k;
      while (top - 1 > 0 && String(ivals[top - 1][0]) === poNumber) top--;
      items.deleteRows(top + 1, k - top + 1);
      k = top;
    }
    appendItems_(d);

    const oldId = String(old[16] || '');
    if (oldId && oldId !== file.getId()) { try { DriveApp.getFileById(oldId).setTrashed(true); } catch (e) { /* already gone */ } }

    try { upsertProducts_(d.vendor.id, d.items, d.date); } catch (e) { console.error('upsertProducts_: ' + e); }

    return Object.assign(pdfResult_(file), { poNumber: d.poNumber, total: d.total, items: d.items, init: initData_() });
  }
}

/** Makes the PDF again for an existing PO (e.g. after changing Settings or vendor details) and returns it. */
function regeneratePdf(poNumber, pin) {
  maint_();
  checkPin_(pin);
  return pdfResult_(regenerate_(poNumber));
}

/** The PDF of an existing PO for download. Made again if the Drive copy was deleted. */
function getPdf(poNumber, pin) {
  maint_();
  checkPin_(pin);
  return getPdf_(poNumber);
}
function getPdf_(poNumber) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.POS);
  const row = sh.getDataRange().getValues().find((r, k) => k > 0 && String(r[0]) === String(poNumber));
  if (!row) throw new Error('PO # ' + poNumber + ' not found.');
  let file = null;
  try {
    file = row[16] ? DriveApp.getFileById(String(row[16])) : null;
    if (file && file.isTrashed()) file = null;
  } catch (e) { file = null; }
  return pdfResult_(file || regenerate_(poNumber));
}

function pdfResult_(file) {
  return { fileName: file.getName(), pdfBase64: Utilities.base64Encode(file.getBlob().getBytes()) };
}

function regenerate_(poNumber) {
  const ss = SpreadsheetApp.getActive();
  const s = getSettings_();
  const sh = ss.getSheetByName(SHEET.POS);
  const vals = sh.getDataRange().getValues();
  const i = vals.findIndex((r, k) => k > 0 && String(r[0]) === String(poNumber));
  if (i < 0) throw new Error('PO # ' + poNumber + ' not found.');
  const r = vals[i];
  const vendor = getVendors_().find(v => v.id === String(r[2])) || { name: r[3] };
  const items = ss.getSheetByName(SHEET.ITEMS).getDataRange().getValues().slice(1)
    .filter(x => String(x[0]) === String(poNumber))
    .map(x => ({ item: x[2], description: x[3], qty: x[4], price: x[5], total: x[6] }));
  const file = createPdf_({
    poNumber: String(poNumber),
    dateText: Utilities.formatDate(new Date(r[1]), Session.getScriptTimeZone(), 'dd/MM/yyyy'),
    vendor: vendor, shipTo: shipTo_(s),
    requisitioner: r[4], shipVia: r[5], fob: r[6], terms: r[7], items: items,
    subtotal: r[8], taxPct: r[9], tax: r[10], shipping: r[11], other: r[12], total: r[13],
    comments: r[14], contactName: String(r[19] || ''), contactPhone: String(r[20] || ''), settings: s,
  });
  const oldId = String(r[16] || '');
  if (oldId) { try { DriveApp.getFileById(oldId).setTrashed(true); } catch (e) { /* already gone */ } }
  sh.getRange(i + 1, 16, 1, 2).setValues([[file.getUrl(), file.getId()]]);
  return file;
}


// ---------------------------------------------------------------- Production App (doPost, shared secret)
//
// The Production App's Material Room creates POs here (with the next PO #), downloads their PDFs and reads them back,
// so a PO edited here changes there too. Every request carries Settings → "API Secret"; empty = nothing is allowed.
// Request (text/plain JSON): { secret, action: 'vendorInfo' | 'createPO' | 'getPdf' | 'poStatus' | 'poReceipt', … }

function doPost(e) {
  let out;
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const want = String(getSettings_()['API Secret'] || '').trim();
    if (!want || String(req.secret || '') !== want) throw new Error('Unauthorized.');
    ensureSchema_();
    if (req.action === 'portalPass') out = { pass: portalPass_() };
    else if (req.action === 'vendorInfo') out = apiVendorInfo_(req.vendor);
    else if (req.action === 'createPO') out = apiCreatePo_(req.po || {});
    else if (req.action === 'getPdf') out = getPdf_(String(req.poNumber || ''));
    else if (req.action === 'poStatus') out = apiPoStatus_(req.poNumbers || []);
    else if (req.action === 'poReceipt') out = apiPoReceipt_(req.updates || []);
    else if (req.action === 'poForm') out = apiPoForm_();
    else if (req.action === 'previewPO') out = apiPreviewPo_(req.po || {});
    else if (req.action === 'vendorPOs') out = apiVendorPos_(req.vendor);
    else if (req.action === 'addToPO') out = apiAddToPo_(req);
    else throw new Error('Unknown action.');
    out = Object.assign({ success: true }, out);
  } catch (err) {
    out = { success: false, error: String((err && err.message) || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** A vendor (by name, any case) with its products: Item # (the HSN code) and rate. */
function apiVendorInfo_(name) {
  const k = String(name || '').trim().toLowerCase();
  const v = k ? getVendors_().find(x => x.name.trim().toLowerCase() === k) : null;
  const s = getSettings_();
  return { vendor: v ? { id: v.id, name: v.name, whatsapp: v.whatsapp, phone: v.phone, products: v.products } : null,
    nextPoNumber: nextPoNumber_(s), taxPct: Number(s['Default Tax %']) || 0, company: s['Company Name'] || '' };
}

/**
 * A new PO from the Production App: po = { date, vendor: name, items: [{ item (HSN), description, qty, price, ref }],
 * comments, ref }. An existing vendor keeps its details; a new one is added by name (fill in its details on the Vendors
 * screen). ref = the Production App's order ids: a retry with the same ref (e.g. after a timeout) gets the PO that was
 * already made instead of a second one.
 */
function apiCreatePo_(p) {
  const s = getSettings_();
  if (p.form && p.form.vendor && p.form.vendor.name) p.vendor = p.form.vendor.name;
  const k = String(p.vendor || '').trim().toLowerCase();
  const v = getVendors_().find(x => x.name.trim().toLowerCase() === k);
  const extra = { company: s['Company Name'] || '', whatsapp: v ? v.whatsapp : '', phone: v ? v.phone : '' };
  const r = apiCreatePoNow_(p, s, v, String(p.ref || '').trim());
  if (r.existing) return Object.assign(r, getPdf_(r.poNumber), extra);
  return Object.assign(r, extra);
}
function apiCreatePoNow_(p, s, v, ref) {
  const contacts = getContacts_(s);
  if (p.form) { // everything typed in the Production App's PO form; the vendor's details are saved (added when new)
    const f = p.form;
    const r = savePO_({ sourceRef: ref, poNumber: String(f.poNumber || '').trim(), date: f.date || p.date || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'),
      vendor: Object.assign({}, f.vendor, { id: v ? v.id : '' }), items: p.items || [],
      taxPct: f.taxPct === '' || f.taxPct === undefined ? Number(s['Default Tax %']) || 0 : f.taxPct, shipping: f.shipping, other: f.other,
      comments: f.comments === undefined ? s['Default Comments'] || '' : f.comments,
      contactName: f.contactName || '', contactPhone: f.contactPhone || '', requisitioner: f.requisitioner || 'Production App',
      shipVia: f.shipVia || '', fob: f.fob || '', terms: f.terms || '' });
    return { poNumber: r.poNumber, total: r.total, fileName: r.fileName, pdfBase64: r.pdfBase64, existing: !!r.existing };
  }
  const r = savePO_({ sourceRef: ref,
    poNumber: '', date: p.date || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd'),
    vendor: v ? { id: v.id, name: v.name, contact: v.contact, address: v.address, city: v.city, phone: v.phone, email: v.email, gstin: v.gstin } : { name: String(p.vendor || '').trim() },
    items: p.items || [], taxPct: p.taxPct === undefined ? Number(s['Default Tax %']) || 0 : p.taxPct,
    comments: p.comments || s['Default Comments'] || '', contactName: (contacts[0] || {}).name || '', contactPhone: (contacts[0] || {}).phone || '',
    requisitioner: 'Production App',
  });
  return { poNumber: r.poNumber, total: r.total, fileName: r.fileName, pdfBase64: r.pdfBase64, existing: !!r.existing };
}

/** The POs as they are now (so edits made here reach the Production App); a deleted one comes back as missing. */
function apiPoStatus_(nums) {
  const ss = SpreadsheetApp.getActive(), tz = Session.getScriptTimeZone();
  const pos = ss.getSheetByName(SHEET.POS).getDataRange().getValues().slice(1);
  const items = ss.getSheetByName(SHEET.ITEMS).getDataRange().getValues().slice(1);
  return { pos: nums.map(n => {
    const r = pos.find(x => String(x[0]) === String(n));
    if (!r) return { poNumber: String(n), missing: true };
    return { poNumber: String(n), date: r[1] instanceof Date ? Utilities.formatDate(r[1], tz, 'yyyy-MM-dd') : String(r[1]), vendor: String(r[3]), total: Number(r[13]) || 0,
      status: String(r[21] || 'Open'),
      items: items.filter(x => String(x[0]) === String(n)).map(x => ({ item: String(x[2]), description: String(x[3]), qty: Number(x[4]) || 0, price: Number(x[5]) || 0, ref: String(x[7] || '') })) };
  }) };
}

/**
 * The Production App reports how much has come in: updates = [{ poNumber, status, note }].
 * status: Open, Part received, Received or Closed. Shown in History; the PO itself is not changed.
 */
function apiPoReceipt_(updates) {
  const ok = ['Open', 'Part received', 'Received', 'Closed'];
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.POS);
    const nums = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
    let n = 0;
    const missing = [];
    updates.forEach(u => {
      const i = nums.indexOf(String(u.poNumber || ''));
      if (i < 0) { missing.push(String(u.poNumber || '')); return; }
      const st = ok.indexOf(String(u.status)) >= 0 ? String(u.status) : 'Open';
      sh.getRange(i + 2, 22, 1, 2).setValues([[st, String(u.note || '').slice(0, 300)]]);
      n++;
    });
    return { updated: n, missing: missing };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Everything the Production App's PO form needs: the vendors with their details and products (Item # = HSN, rate),
 * the next PO #, default tax and comments, our contacts and the ship-to block.
 */
function apiPoForm_() {
  const s = getSettings_();
  return { vendors: getVendors_(), nextPoNumber: nextPoNumber_(s), taxPct: Number(s['Default Tax %']) || 0, comments: s['Default Comments'] || '',
    contacts: getContacts_(s), shipTo: shipTo_(s), company: { name: s['Company Name'] || '', address: s['Company Address'] || '',
      city: s['Company City / State'] || '', phone: s['Company Phone'] || '', gstin: s['Company GSTIN'] || '' },
    today: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd') };
}

/** A vendor as typed in a preview: nothing is saved. A saved vendor's details fill what was left empty. */
function previewVendor_(v) {
  const name = String(v.name || '').trim();
  if (!name) throw new Error('Vendor name is required.');
  const had = getVendors_().find(x => x.name.trim().toLowerCase() === name.toLowerCase()) || {};
  const out = { id: had.id || '', name: name };
  ['contact', 'address', 'city', 'phone', 'email', 'gstin'].forEach(k => { out[k] = v[k] === undefined ? String(had[k] || '') : String(v[k] || '').trim(); });
  return out;
}

/**
 * The PO as it will look, before it is saved: po = the same fields as createPO's form plus items. Nothing is saved and
 * no PO # is used up. pdf = true: the PDF too (else only the HTML the PDF is made from, quicker to show on a phone).
 */
function apiPreviewPo_(p) {
  const s = getSettings_();
  const d = buildPo_(Object.assign({}, p, { poNumber: String(p.poNumber || '').trim() || String(nextPoNumber_(s)),
    date: p.date || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd') }), s, true);
  const out = { poNumber: d.poNumber, total: d.total, html: poHtml_(d), taken: poExists_(d.poNumber) };
  if (p.pdf) { const b = pdfBlob_(d); out.fileName = b.getName(); out.pdfBase64 = Utilities.base64Encode(b.getBytes()); }
  return out;
}

/** A vendor's POs (newest first, at most 40) with their items, to add an order to one of them. */
function apiVendorPos_(name) {
  const k = String(name || '').trim().toLowerCase();
  if (!k) throw new Error('Choose the vendor.');
  const v = getVendors_().find(x => x.name.trim().toLowerCase() === k);
  const ss = SpreadsheetApp.getActive(), tz = Session.getScriptTimeZone();
  const rows = ss.getSheetByName(SHEET.POS).getDataRange().getValues().slice(1)
    .filter(r => r[0] !== '' && ((v && String(r[2]) === v.id) || String(r[3]).trim().toLowerCase() === k));
  const items = ss.getSheetByName(SHEET.ITEMS).getDataRange().getValues().slice(1);
  return { vendor: v ? v.name : String(name).trim(), pos: rows.slice(-40).reverse().map(r => ({
    poNumber: String(r[0]), date: r[1] instanceof Date ? Utilities.formatDate(r[1], tz, 'yyyy-MM-dd') : String(r[1]), total: Number(r[13]) || 0,
    status: String(r[21] || 'Open'), statusNote: String(r[22] || ''),
    items: items.filter(x => String(x[0]) === String(r[0])).map(x => ({ item: String(x[2]), description: String(x[3]), qty: Number(x[4]) || 0, price: Number(x[5]) || 0, ref: String(x[7] || '') })),
  })) };
}

/**
 * Adds Production App orders to a PO that already exists: req = { poNumber, vendor, items: [{ item, description, qty,
 * price, ref, newLine }] }. A line of the PO with the same description and no Ref yet is linked to the order (its quantity
 * and rate stay) unless newLine; otherwise the line is added. A ref already on the PO is skipped (a retry). The PO gets a new PDF (same PO #).
 */
function apiAddToPo_(req) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const po = getPo_(String(req.poNumber || '').trim());
    if (req.vendor && po.vendorName.trim().toLowerCase() !== String(req.vendor).trim().toLowerCase()) throw new Error('PO # ' + po.poNumber + ' is a PO of ' + po.vendorName + '.');
    if (po.status === 'Closed' || po.status === 'Received') throw new Error('PO # ' + po.poNumber + ' is ' + po.status.toLowerCase() + ': make a new PO.');
    const linked = [], added = [];
    (req.items || []).forEach(it => {
      const ref = String(it.ref || '').trim(), desc = String(it.description || '').trim();
      if (!desc) throw new Error('Item description is required.');
      if (ref && po.items.some(x => x.ref === ref)) return;
      const same = it.newLine ? null : po.items.filter(x => !x.ref && x.description.trim().toLowerCase() === desc.toLowerCase())[0];
      if (same) { same.ref = ref; linked.push(ref); return; }
      if (!(Number(it.price) > 0)) throw new Error('Enter the rate of ' + desc + '.');
      po.items.push({ item: String(it.item || '').trim() || desc, description: desc, qty: Number(it.qty) || 0, price: Number(it.price) || 0, ref: ref });
      added.push(ref);
    });
    const vendor = getVendors_().find(x => x.id === po.vendorId) || { name: po.vendorName };
    const r = updatePO_(Object.assign({}, po, { vendor: vendor }));
    return { poNumber: r.poNumber, total: r.total, fileName: r.fileName, pdfBase64: r.pdfBase64, linked: linked, added: added,
      items: r.items.map(x => ({ item: x.item, description: x.description, qty: x.qty, price: x.price, ref: x.ref })),
      company: getSettings_()['Company Name'] || '', whatsapp: vendor.whatsapp || '', phone: vendor.phone || '' };
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------- vendors

/** Vendors with their products (item, description, rate) and their last PO #. */
function getVendors_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.VENDORS);
  if (!sh || sh.getLastRow() < 2) return [];
  const products = getProducts_();
  const lastPo = {};
  const po = SpreadsheetApp.getActive().getSheetByName(SHEET.POS);
  if (po && po.getLastRow() > 1) {
    po.getRange(2, 1, po.getLastRow() - 1, 3).getValues().forEach(r => { if (r[0] !== '') lastPo[String(r[2])] = String(r[0]); });
  }
  return sh.getRange(2, 1, sh.getLastRow() - 1, VENDOR_HEADERS.length).getValues()
    .filter(r => r[0] && r[1])
    .map(r => {
      const id = String(r[0]);
      return {
        id: id, name: String(r[1]), contact: String(r[2]), address: String(r[3]),
        city: String(r[4]), phone: String(r[5]), email: String(r[6]), gstin: String(r[7]), whatsapp: String(r[10] || ''),
        products: products.filter(p => p.vendorId === id).map(p => ({ item: p.item, description: p.description, rate: p.rate })),
        lastPo: lastPo[id] || '',
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Vendors screen: saves the vendor's details and its full product list (rows not sent are removed).
 * payload = { vendor: {...}, products: [{item, description, rate}] }
 */
function saveVendor(payload, pin) {
  maint_();
  checkPin_(pin);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const vendor = upsertVendor_(payload.vendor || {});
    const seen = {};
    const rows = (payload.products || [])
      .map(p => ({
        item: String(p.item || '').trim() || String(p.description || '').trim(),
        description: String(p.description || '').trim(),
        rate: Number(p.rate) || 0,
      }))
      .filter(p => {
        const k = productKey_(p.item, p.description);
        if (!k || seen[k]) return false;
        seen[k] = true;
        return true;
      });

    const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.PRODUCTS);
    const vals = sh.getDataRange().getValues();
    const old = {};
    vals.slice(1).forEach(r => { if (String(r[0]) === vendor.id) old[productKey_(r[1], r[2])] = r; });
    const now = new Date();
    const keep = vals.slice(1).filter(r => r[0] !== '' && String(r[0]) !== vendor.id);
    rows.forEach(p => {
      const o = old[productKey_(p.item, p.description)];
      const changed = !o || String(o[2]) !== p.description || Number(o[3]) !== p.rate;
      keep.push([vendor.id, p.item, p.description, p.rate, o ? o[4] : '', changed ? now : o[5]]);
    });
    rewriteRows_(sh, PRODUCT_HEADERS.length, keep);
    return { vendorId: vendor.id, init: initData_() };
  } finally {
    lock.releaseLock();
  }
}

/** Items of an existing PO, used by "Repeat last order". */
function getPoItems(poNumber, pin) {
  maint_();
  checkPin_(pin);
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.ITEMS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, ITEM_HEADERS.length).getValues()
    .filter(r => String(r[0]) === String(poNumber))
    .map(r => ({ item: String(r[2]), description: String(r[3]), qty: Number(r[4]) || 0, price: Number(r[5]) || 0 }));
}

/** New vendor → new row. Existing vendor → its row is updated when details were changed in the form. */
function upsertVendor_(v) {
  const clean = {
    id: String(v.id || '').trim(),
    name: String(v.name || '').trim(),
    contact: String(v.contact || '').trim(),
    address: String(v.address || '').trim(),
    city: String(v.city || '').trim(),
    phone: String(v.phone || '').trim(),
    email: String(v.email || '').trim(),
    gstin: String(v.gstin || '').trim().toUpperCase(),
  };
  // Only the Vendors screen and the New PO vendor form send WhatsApp; other callers leave it as it is.
  const wa = v.whatsapp === undefined ? null : String(v.whatsapp || '').replace(/[^\d+]/g, '');
  if (!clean.name) throw new Error('Vendor name is required.');

  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.VENDORS);
  const vals = sh.getDataRange().getValues();
  const now = new Date();
  const rowOf = clean.id
    ? vals.findIndex((r, k) => k > 0 && String(r[0]) === clean.id)
    : vals.findIndex((r, k) => k > 0 && String(r[1]).trim().toLowerCase() === clean.name.toLowerCase());

  if (rowOf > 0) {
    clean.id = String(vals[rowOf][0]);
    const next = [clean.name, clean.contact, clean.address, clean.city, clean.phone, clean.email, clean.gstin];
    const prev = vals[rowOf].slice(1, 8).map(String);
    const waChanged = wa !== null && wa !== String(vals[rowOf][10] || '');
    if (next.some((x, k) => x !== prev[k]) || waChanged) {
      sh.getRange(rowOf + 1, 2, 1, 7).setValues([next]);
      if (waChanged) sh.getRange(rowOf + 1, 11).setValue("'" + wa);
      sh.getRange(rowOf + 1, 10).setValue(now);
    }
    clean.whatsapp = wa !== null ? wa : String(vals[rowOf][10] || '');
    return clean;
  }

  let max = 0;
  vals.slice(1).forEach(r => { const m = /^V(\d+)$/.exec(String(r[0])); if (m) max = Math.max(max, Number(m[1])); });
  clean.id = 'V' + String(max + 1).padStart(3, '0');
  clean.whatsapp = wa || '';
  sh.appendRow([clean.id, clean.name, "'" + clean.contact, clean.address, clean.city, "'" + clean.phone,
    clean.email, clean.gstin, now, now, clean.whatsapp ? "'" + clean.whatsapp : '']);
  return clean;
}

// ---------------------------------------------------------------- history

/**
 * Company people who can be the PO contact: the Settings default plus everyone used on earlier POs
 * (latest phone per name). The first entry is the person used on the most recent PO.
 */
function getContacts_(s) {
  const out = [];
  const add = (name, phone) => {
    name = String(name || '').trim(); phone = String(phone || '').trim();
    if (!name && !phone) return;
    const i = out.findIndex(c => c.name.toLowerCase() === name.toLowerCase());
    if (i >= 0) out.splice(i, 1);
    out.unshift({ name: name, phone: phone });
  };
  add(s['Contact Person'], s['Contact Phone']);
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.POS);
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 20, sh.getLastRow() - 1, 2).getValues().forEach(r => add(r[0], r[1]));
  }
  return out;
}

/** "Name - Phone" for the PDF footer; old POs without a contact use the Settings default. */
function contactLine_(d, s) {
  let name = d.contactName, phone = d.contactPhone;
  if (!name && !phone) {
    name = String(s['Contact Person'] || '').trim();
    phone = String(s['Contact Phone'] || '').trim();
    if (!name && !phone) return String(s['Questions Contact'] || '');
  }
  return [name, phone].filter(Boolean).join(' - ');
}

function getProducts_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.PRODUCTS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, PRODUCT_HEADERS.length).getValues()
    .filter(r => r[0] !== '' && String(r[1]).trim())
    .map(r => ({ vendorId: String(r[0]), item: String(r[1]).trim(), description: String(r[2]), rate: Number(r[3]) || 0 }))
    .sort((a, b) => a.item.localeCompare(b.item));
}

/**
 * A vendor product is identified by Item # and Description together: several products can share
 * one Item # (e.g. an HSN code such as 42033000 for different articles).
 */
function productKey_(item, description) {
  const d = String(description || '').trim().toLowerCase();
  return (String(item || '').trim().toLowerCase() || d) + '|' + d;
}

/** After a PO: add new items to the vendor's list and store the rate just used as the vendor's rate. */
function upsertProducts_(vendorId, items, date) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.PRODUCTS);
  const vals = sh.getDataRange().getValues();
  const idx = {};
  vals.forEach((r, i) => { if (i > 0 && String(r[0]) === vendorId) idx[productKey_(r[1], r[2])] = i; });
  const now = new Date();
  items.forEach(it => {
    const key = productKey_(it.item, it.description);
    const i = idx[key];
    if (i === undefined) {
      const row = [vendorId, it.item || it.description, it.description, it.price, date, now];
      sh.appendRow(row);
      vals.push(row);
      idx[key] = vals.length - 1;
      return;
    }
    const r = vals[i];
    const changed = Number(r[3]) !== it.price;
    const next = [r[2], it.price, date, changed ? now : r[5]];
    sh.getRange(i + 1, 3, 1, 4).setValues([next]);
    vals[i] = r.slice(0, 2).concat(next);
  });
}

/** One-time fill of Vendor Products from earlier POs (latest rate per vendor + item). */
function seedProductsFromHistory_() {
  const ss = SpreadsheetApp.getActive();
  const items = ss.getSheetByName(SHEET.ITEMS);
  if (!items || items.getLastRow() < 2) return;
  const map = {};
  items.getRange(2, 1, items.getLastRow() - 1, ITEM_HEADERS.length).getValues().forEach(r => {
    const name = String(r[2]).trim() || String(r[3]).trim();
    if (!r[1] || !name) return;
    map[r[1] + '|' + productKey_(r[2], r[3])] = [String(r[1]), name, String(r[3]), Number(r[5]) || 0, '', new Date()];
  });
  const rows = Object.keys(map).map(k => map[k]);
  if (rows.length) ss.getSheetByName(SHEET.PRODUCTS).getRange(2, 1, rows.length, PRODUCT_HEADERS.length).setValues(rows);
}

function getRecentPos_(limit) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.POS);
  if (!sh || sh.getLastRow() < 2) return [];
  const tz = Session.getScriptTimeZone();
  return sh.getRange(2, 1, sh.getLastRow() - 1, PO_HEADERS.length).getValues()
    .filter(r => r[0] !== '')
    .slice(-limit).reverse()
    .map(r => ({
      poNumber: String(r[0]),
      date: r[1] instanceof Date ? Utilities.formatDate(r[1], tz, 'dd/MM/yyyy') : String(r[1]),
      vendorId: String(r[2]),
      vendor: String(r[3]),
      total: Number(r[13]) || 0,
      status: String(r[21] || ''),
      statusNote: String(r[22] || ''),
    }));
}

function poExists_(poNumber) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.POS);
  if (sh.getLastRow() < 2) return false;
  return sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().some(r => String(r[0]) === poNumber);
}

function nextPoNumber_(s) {
  let n = Number(s['Next PO Number']) || 1;
  while (poExists_(String(n))) n++;
  return n;
}

// ---------------------------------------------------------------- PDF

function createPdf_(d) {
  return pdfFolder_().createFile(pdfBlob_(d));
}
function pdfBlob_(d) {
  const name = 'PO ' + d.poNumber + ' - ' + d.vendor.name + '.pdf';
  return Utilities.newBlob(poHtml_(d), 'text/html', 'po.html').getAs(MimeType.PDF).setName(name);
}

/** Same layout as the Vertex42 purchase order template the company uses. */
function poHtml_(d) {
  const s = d.settings;
  const e = esc_;
  const blue = '#3b4e87';
  const head = 'background:' + blue + ';color:#fff;font-weight:bold;font-size:9pt;padding:4px 6px;';
  const cell = 'border:1px solid #9aa3b5;padding:3px 6px;font-size:9pt;height:14px;';
  const line = (t) => t ? '<div>' + e(t) + '</div>' : '';
  const phone = (t) => t ? '<div>Phone: ' + e(t) + '</div>' : '';

  const v = d.vendor;
  const vendorBlock = line(v.name) + line(v.contact) + line(v.address) + line(v.city) + phone(v.phone)
    + (v.gstin ? '<div>GSTIN: ' + e(v.gstin) + '</div>' : '');
  const st = d.shipTo;
  const shipBlock = line(st.name) + line(st.contact) + line(st.address) + line(st.city) + line(st.phone);

  // Item table: every line stays on one line. Columns get the width their longest text needs, and the
  // font gets smaller only when the whole row would not fit across the page.
  const texts = d.items.map(it => [String(it.item || ''), String(it.description || ''), fmtQty_(it.qty),
    fmtMoney_(it.price), fmtMoney_(it.total)]);
  const fit = fitColumns_(['ITEM #', 'DESCRIPTION', 'QTY', 'UNIT PRICE', 'TOTAL'], texts, [18, 40, 10, 15, 17]);
  const icell = 'border:1px solid #9aa3b5;padding:3px 4px;font-size:' + fit.font + 'pt;height:14px;white-space:nowrap;';
  const ihead = 'background:' + blue + ';color:#fff;font-weight:bold;font-size:' + Math.min(9, fit.font) +
    'pt;padding:4px 4px;text-align:center;white-space:nowrap;';
  const align = ['', '', 'text-align:center;', 'text-align:right;', 'text-align:right;background:#eef0f5;'];
  let itemRows = texts.map(t => '<tr>' + t.map((x, c) => '<td style="' + icell + align[c] + '">' + e(x) + '</td>').join('') + '</tr>').join('');
  for (let i = d.items.length; i < PDF_MIN_ROWS; i++) {
    itemRows += '<tr>' + align.map(a => '<td style="' + icell + a + '">&nbsp;</td>').join('') + '</tr>';
  }

  const tot = (label, value, extra) =>
    '<tr><td style="font-size:9pt;padding:3px 6px;' + (extra || '') + '">' + label + '</td>' +
    '<td style="font-size:9pt;padding:3px 6px;text-align:right;border:1px solid #9aa3b5;' + (extra || '') + '">' +
    value + '</td></tr>';

  return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>' +
    'body{font-family:Arial,Helvetica,sans-serif;color:#000;font-size:9pt;margin:0}' +
    'table{border-collapse:collapse;width:100%}td,th{vertical-align:top;font-size:9pt}' +
    '</style></head><body>' +

    // Header
    '<table><tr>' +
    '<td style="width:55%"><div style="font-size:15pt;margin-bottom:6px">' + e(s['Company Name']) + '</div>' +
    line(s['Company Address']) + line(s['Company City / State']) + phone(s['Company Phone']) +
    (s['Company GSTIN'] ? '<div>GSTIN: ' + e(s['Company GSTIN']) + '</div>' : '') + '</td>' +
    '<td style="text-align:right"><div style="font-size:22pt;font-weight:bold;color:#7189c4;margin-bottom:6px">PURCHASE ORDER</div>' +
    '<table style="width:auto;margin-left:auto">' +
    '<tr><td style="padding:2px 8px;font-size:9pt">DATE</td><td style="border:1px solid #9aa3b5;padding:2px 8px;text-align:center;width:90px">' + e(d.dateText) + '</td></tr>' +
    '<tr><td style="padding:2px 8px;font-size:9pt">PO #</td><td style="border:1px solid #9aa3b5;padding:2px 8px;text-align:center">' + e(d.poNumber) + '</td></tr>' +
    '</table></td></tr></table>' +

    // Vendor / Ship to
    '<table style="margin-top:28px"><tr>' +
    '<td style="width:47%"><div style="' + head + '">VENDOR</div><div style="padding:4px 2px;line-height:1.45">' + vendorBlock + '</div></td>' +
    '<td style="width:6%"></td>' +
    '<td style="width:47%"><div style="' + head + '">SHIP TO</div><div style="padding:4px 2px;line-height:1.45">' + shipBlock + '</div></td>' +
    '</tr></table>' +

    // Requisitioner row
    '<table style="margin-top:18px"><tr>' +
    ['REQUISITIONER', 'SHIP VIA', 'F.O.B.', 'SHIPPING TERMS'].map(h => '<td style="' + head + 'text-align:center">' + h + '</td>').join('') +
    '</tr><tr>' +
    [d.requisitioner, d.shipVia, d.fob, d.terms].map(x => '<td style="' + cell + 'text-align:center">' + e(x) + '</td>').join('') +
    '</tr></table>' +

    // Items
    '<table style="margin-top:18px"><tr>' +
    ['ITEM #', 'DESCRIPTION', 'QTY', 'UNIT PRICE', 'TOTAL'].map((h, c) =>
      '<td style="' + ihead + 'width:' + fit.widths[c] + '%">' + h + '</td>').join('') + '</tr>' +
    itemRows + '</table>' +

    // Comments + totals
    '<table style="margin-top:6px"><tr>' +
    '<td style="width:55%;padding-top:16px"><table style="border:1px solid #9aa3b5"><tr>' +
    '<td style="height:78px;vertical-align:bottom;text-align:left;padding:4px 6px;white-space:pre-wrap">' +
    e(d.comments) + '</td></tr></table></td>' +
    '<td style="width:12%"></td>' +
    '<td style="width:33%"><table>' +
    tot('SUBTOTAL', e(fmtMoney_(d.subtotal)), 'background:#eef0f5') +
    tot('TAX' + (d.taxPct ? ' (' + e(fmtQty_(d.taxPct)) + '%)' : ''), e(d.tax ? fmtMoney_(d.tax) : '')) +
    tot('SHIPPING', e(d.shipping ? fmtMoney_(d.shipping) : '')) +
    tot('OTHER', e(d.other ? fmtMoney_(d.other) : '')) +
    tot('<b>TOTAL</b>', '<b>' + e(fmtMoney_(d.total)) + '</b>', 'background:#b4c0e4;border-top:2px solid #000') +
    '</table></td></tr></table>' +

    // Footer
    '<div style="text-align:center;margin-top:24px;line-height:1.5">' +
    'If you have any questions about this purchase order, please contact<br>' + e(contactLine_(d, s)) + '</div>' +
    '</body></html>';
}

/**
 * Column widths (% of the table) and font size (pt) so no item cell wraps.
 * Text width is estimated from its length (Arial: about 0.56 × font size per character, capitals a bit more).
 * Columns keep the template's widths when their text fits; a column that needs more takes it from the others' spare room.
 */
function fitColumns_(headers, rows, template) {
  const PAGE_PT = 530;   // usable page width in points
  const PAD_PT = 10;     // cell padding + borders, per column
  const BASE = 9, MIN = 5.5;
  const chars = headers.map((h, c) => Math.max(h.length * 1.2, ...rows.map(r => r[c].length), 1));
  const need = f => chars.map(n => n * 0.56 * f + PAD_PT);       // points per column at font f
  const sum = a => a.reduce((x, y) => x + y, 0);

  let font = BASE;
  if (sum(need(BASE)) > PAGE_PT) {
    // Solve sum(chars) * 0.56 * f + PAD * cols = PAGE for f.
    font = Math.max(MIN, Math.floor((PAGE_PT - PAD_PT * chars.length) / (0.56 * sum(chars)) * 10) / 10);
  }
  const needPct = need(font).map(p => p / PAGE_PT * 100);
  let widths = template.map((t, c) => Math.max(t, needPct[c]));
  const over = sum(widths) - 100;
  if (over > 0) {
    const slack = widths.map((w, c) => Math.max(0, w - needPct[c]));
    const total = sum(slack);
    widths = total >= over
      ? widths.map((w, c) => w - over * slack[c] / total)
      : needPct.map(p => p * 100 / sum(needPct));
  }
  return { font: font, widths: widths.map(w => Math.round(w * 10) / 10) };
}

function pdfFolder_() {
  const id = getSettings_()['PDF Folder ID'];
  if (id && folderExists_(id)) return DriveApp.getFolderById(id);
  const folder = DriveApp.createFolder('Purchase Orders (PDF)');
  setSetting_('PDF Folder ID', folder.getId());
  return folder;
}

// ---------------------------------------------------------------- helpers

function ensureSheet_(ss, name, headers) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else {
    const have = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(String);
    headers.forEach((h, i) => { if (!have[i]) sh.getRange(1, i + 1).setValue(h).setFontWeight('bold'); });
  }
  return sh;
}

/** Replaces all data rows (keeps the header). */
function rewriteRows_(sh, width, rows) {
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(width, sh.getLastColumn())).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, width).setValues(rows);
}

function getSettings_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.SETTINGS);
  const out = {};
  SETTING_DEFAULTS.forEach(([k, v]) => { out[k] = v; });
  if (sh && sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().forEach(r => { if (r[0]) out[String(r[0])] = r[1]; });
  }
  return out;
}

function setSetting_(key, value) {
  const sh = SpreadsheetApp.getActive().getSheetByName(SHEET.SETTINGS);
  const keys = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0])) : [];
  const i = keys.indexOf(key);
  if (i < 0) sh.appendRow([key, value]);
  else sh.getRange(i + 2, 2).setValue(value);
}

function shipTo_(s) {
  return {
    name: String(s['Ship To Name'] || ''), contact: String(s['Ship To Contact'] || ''),
    address: String(s['Ship To Address'] || ''), city: String(s['Ship To City / State'] || ''),
    phone: String(s['Ship To Phone'] || ''),
  };
}

function folderExists_(id) {
  try { return !DriveApp.getFolderById(id).isTrashed(); } catch (e) { return false; }
}

function parseDate_(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd));
  if (!m) throw new Error('Invalid date.');
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function userEmail_() {
  try { return Session.getActiveUser().getEmail() || ''; } catch (e) { return ''; }
}

function round2_(n) { return Math.round((Number(n) || 0) * 100) / 100; }

/** 97650 → "97,650.00" (Indian grouping: 1,23,45,678.00). */
function fmtMoney_(n) {
  const neg = n < 0;
  const parts = Math.abs(round2_(n)).toFixed(2).split('.');
  let x = parts[0];
  if (x.length > 3) x = x.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + x.slice(-3);
  return (neg ? '-' : '') + x + '.' + parts[1];
}

function fmtQty_(n) {
  const v = Number(n) || 0;
  return String(Math.round(v * 1000) / 1000);
}

function esc_(t) {
  return String(t == null ? '' : t)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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
/*
 * This app's functions do not carry a login, so Pramil opens it with his PIN on the maintenance screen: that gives his
 * page a pass (6 hours), and its calls come through maintCall. maint_() is the first line of every function the page
 * can call. MAINT_PASS_ is set for this one request only.
 */
let MAINT_PASS_ = false;
function maint_() { if (!MAINT_PASS_ && maintOn_()) throw new Error(MAINT_MSG); }
function maintUnlock(pin) {
  const cache = CacheService.getScriptCache(), fails = Number(cache.get('maint_fail') || 0);
  if (fails >= 5) throw new Error('Too many wrong PINs. Try again in 15 minutes.');
  if (!String(pin || '').trim() || !maintPinOk_(String(pin).trim())) { cache.put('maint_fail', String(fails + 1), 900); throw new Error('Wrong PIN.'); }
  cache.remove('maint_fail');
  const pass = Utilities.getUuid();
  cache.put('maint_pass_' + pass, '1', 21600);
  return pass;
}
function maintCall(pass, fn, args) {
  if (maintOn_() && !(pass && CacheService.getScriptCache().get('maint_pass_' + pass))) throw new Error(MAINT_MSG);
  const f = Object.prototype.hasOwnProperty.call(MAINT_FNS_(), fn) ? MAINT_FNS_()[fn] : null;
  if (!f) throw new Error('Unknown action.');
  MAINT_PASS_ = true;
  try { return f.apply(null, Array.isArray(args) ? args : []); } finally { MAINT_PASS_ = false; }
}
function MAINT_FNS_() { return { getInitData, savePO, getPo, updatePO, regeneratePdf, getPdf, saveVendor, getPoItems }; }
function maintPinOk_(pin) { const want = String(getSettings_()['Maintenance PIN'] || '').trim(); return !!want && pin === want; }
