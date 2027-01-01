// ============================================================
// SHIPMENT MANAGER - Apps Script
// Blinkit / Swiggy / Zepto Box Entry System
// Admins: Pramil (4015), Venu (2486)
// ============================================================

// ── SHEET NAMES ──────────────────────────────────────────────
const SHEET_SKU       = "SKU_MASTER";   // INVENTORY_SKU | SKU | AMAZON_SKU | AMAZON | BLINKIT | SWIGGY | ZEPTO | WEIGHT_PER_UNIT
const SHEET_EMPLOYEES = "EMPLOYEES";    // NAME | PIN | ROLE | STATUS | MODULES
const SHEET_LOG       = "SHIPMENT_LOG"; // flat audit trail of all submitted line items
const SHEET_SHIPMENTS = "SHIPMENTS";    // structured shipment records (one row per shipment)
const SHEET_WAREHOUSES = "BLINKIT_WAREHOUSES"; // NAME | ADDRESS | GST_NUMBER — Blinkit only
const SHEET_RO_SETTINGS = "RO_SETTINGS";       // single-row settings: seller + consignee details, reused on every RO Invoice
const SHEET_RO_INVOICES = "RO_INVOICES";       // one row per shipment that has had an RO Invoice created — enforces "one ever" + unique invoice numbers
const SHEET_CANCELLED_INVOICES = "CANCELLED_INVOICE_NUMBERS"; // permanent record of every invoice number that's ever been superseded (Edit RO) or voided (shipment deleted) — never reusable, on any shipment, ever again
const SHEET_BLINKIT_PO  = "BLINKIT_PO";        // PO_NUMBER|WAREHOUSE|UPLOAD_DATE|EXPIRY_DATE|UPLOADED_BY|ITEM_CODE|UPC|DESCRIPTION|MRP|LANDING_RATE|GST_PCT|PO_QTY|SHIPPED_QTY|STATUS
const SHEET_ZEPTO_PO    = "ZEPTO_PO";          // same 14-column layout as BLINKIT_PO — see PO_PLATFORM_CONFIG below
const SHEET_SWIGGY_PO   = "SWIGGY_PO";         // same 14-column layout as BLINKIT_PO/ZEPTO_PO — see PO_PLATFORM_CONFIG below

// ── MODULE DEFINITIONS ────────────────────────────────────────
// Canonical module IDs and their display names. These are stored as a
// comma-separated list in the MODULES column of EMPLOYEES. Admins
// always have access to everything; Finance and Viewer are restricted
// to their assigned modules; Employee gets a sensible default below.
// Keep in sync with MODULE_DEFS in ShipmentManagerIndex.html.
const ALL_MODULES = [
  { id: "SHIPMENT_CREATION",    label: "New Shipment (Complete Form)" },
  { id: "SKU_MASTER",           label: "SKU Master" },
  { id: "SKU_MASTER_DELETE",    label: "Delete" },            // secondary — nested under SKU Master
  { id: "SHIPMENTS_VIEW",       label: "Shipments (Complete)" },
  { id: "SHIPMENT_BOX_DETAILS", label: "Box Details & JPG" }, // secondary — nested under Shipments
  { id: "SHIPMENT_LABELS",      label: "Labels & PDF" },      // secondary — nested under Shipments
  { id: "SHIPMENT_EDIT",        label: "Edit" },              // secondary — nested under Shipments
  { id: "SHIPMENT_BALANCE",     label: "Balance" },           // secondary — nested under Shipments
  { id: "SHIPMENT_POD",         label: "Upload POD" },        // secondary — nested under Shipments
  { id: "SHIPMENT_ADJUST",      label: "Adjustment" },        // secondary — nested under Shipments
  { id: "RO_INVOICE",           label: "RO Invoice" },        // secondary — nested under Shipments
  { id: "TALLY_EXCEL",          label: "Tally Excel" },       // secondary — nested under Shipments
  { id: "RO_EWAYBILL",          label: "E-way Bill / DP" },   // secondary — nested under Shipments
  { id: "RO_EDIT",              label: "Edit RO" },           // secondary — nested under Shipments
  { id: "SHIPMENT_DELETE",      label: "Delete Shipment" },   // secondary — nested under Shipments
  { id: "SHIPMENT_GRN_DN",      label: "GRN & DN Check" },    // secondary — nested under Shipments (see GRN & DN CHECK below)
  { id: "PORTAL_UPDATE",        label: "Update from Portals" }, // secondary — nested under Shipments: reads the portals and saves GRNs and DNs
  { id: "DN_TALLY_ENTRY",       label: "DN Tally Entry" },    // secondary — nested under Shipments: enters a DN's Tally number
  { id: "WAREHOUSES",           label: "Warehouses" },
  { id: "EXTENDED_SESSION_TIMEOUT", label: "Extended Logout Timing (Admin-style)" },
  { id: "SKU_LABEL_PRINT",      label: "SKU Labels (Print)" }
];
const ALL_MODULE_IDS = ALL_MODULES.map(m => m.id);

// ── VALID ROLES ───────────────────────────────────────────────
const VALID_ROLES = ["admin", "employee", "finance", "viewer"];

// ── TRAVALATE INVENTORY INTEGRATION ───────────────────────────
// Set INVENTORY_WEBAPP_URL to your Travalate Inventory script's
// deployed /exec Web App URL. INVENTORY_SHARED_SECRET must match
// SHIPMENT_SYNC.SHARED_SECRET in the Inventory script exactly.
const INVENTORY_WEBAPP_URL    = "https://script.google.com/macros/s/AKfycbwyU5NATMoqY3La_piZ7XG34HohF5qhKsxJwUDOHdYOFdSBShtBmmIqrPJBgTvxhXx9/exec";
const INVENTORY_SHARED_SECRET = "XXXX";

// ── WEB APP ENTRY POINT ──────────────────────────────────────
function doGet(e) {
  // The daily QC portal scrape opens ?archiveDnPdfs=1 right after it writes new debit
  // notes, so their PDFs are copied while the portal's download links still work.
  if (e && e.parameter && e.parameter.archiveDnPdfs === "1") {
    const archived = archiveQcDnPdfs();
    // The scrape opens this link right after writing the portal tabs: refresh the cached copy now,
    // so the GRN & DN check shows the new data at once.
    try { qcPortalTabs_(true); } catch (err) { archived.cacheError = err.message; }
    return ContentService.createTextOutput(JSON.stringify(archived)).setMimeType(ContentService.MimeType.JSON);
  }
  const page = e.parameter.page || "login";
  const template = HtmlService.createTemplateFromFile("Index");
  template.page = page;
  return template.evaluate()
    .setTitle("Travalate Shipment Manager")
    .addMetaTag("viewport", "width=device-width, initial-scale=1")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// ── AUTH ──────────────────────────────────────────────────────
/** Shared by loginEmployee (after a PIN match) and getEmployeeSession
 *  (refreshing an already-authenticated browser session on reload, no
 *  PIN involved) — one place deriving the {role, modules} shape from
 *  an EMPLOYEES row, so the two paths can never drift apart. */
function deriveSessionFromEmployeeRow_(row) {
  const rawRole    = (row[2] || "employee").toString().trim().toLowerCase();
  const status     = (row[3] || "enabled").toString().trim().toLowerCase();
  const modulesRaw = (row[4] || "").toString().trim();
  if (status === "disabled") {
    return { success: false, message: "Your account has been disabled. Please contact an admin." };
  }
  const role = VALID_ROLES.includes(rawRole) ? rawRole : "employee";
  // Admins always get all modules; others get exactly what's assigned.
  const modules = role === "admin"
    ? ALL_MODULE_IDS
    : modulesRaw ? modulesRaw.split(",").map(s=>s.trim()).filter(Boolean)
                 : (role === "employee" ? ["SHIPMENT_CREATION", "SHIPMENTS_VIEW", "SHIPMENT_EDIT"] : []);
  return { success: true, name: row[0], role, status, modules };
}

function loginEmployee(name, pin) {
  maint_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_EMPLOYEES);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_EMPLOYEES);
    sheet.appendRow(["NAME", "PIN", "ROLE", "STATUS", "MODULES"]);
  }

  // PERFORMANCE: read EMPLOYEES once and reuse it both to ensure at
  // least one admin exists AND to check the login credentials, instead
  // of two separate full-sheet reads (this used to happen on every
  // single login attempt).
  //
  // This is a lockout safety net ONLY — it seeds Pramil/Venu the very
  // first time this sheet is ever used (when it has zero admins at
  // all), so whoever deploys the app always has a way in. It must NOT
  // assume any specific name or PIN has to keep existing forever: an
  // earlier version checked for the literal name "pramil", which broke
  // when that account was renamed; a later version checked for the
  // literal PIN "4015", which broke the same way when that PIN was
  // changed too (to 4012) as part of the same rename. Checking "is
  // there at least one admin row, period" is the only version of this
  // that survives an admin freely renaming themselves AND changing
  // their PIN, while still protecting against a genuinely empty sheet.
  let data = sheet.getDataRange().getValues();
  const hasAnyAdmin = data.slice(1).some(r => (r[2] || "").toString().trim().toLowerCase() === "admin");
  if (!hasAnyAdmin) {
    sheet.appendRow(["Pramil", "4015", "admin", "enabled", ""]);
    sheet.appendRow(["Venu",   "2486", "admin", "enabled", ""]);
    data = sheet.getDataRange().getValues(); // only re-read if we actually added rows
  }

  const nameLower = name.trim().toLowerCase();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0].toString().trim().toLowerCase() === nameLower &&
        data[i][1].toString().trim() === pin.toString().trim()) {
      return deriveSessionFromEmployeeRow_(data[i]);
    }
  }
  return { success: false, message: "Invalid name or PIN." };
}

/** Refreshes an ALREADY-authenticated session after a page reload — no
 *  PIN involved, since the person already proved who they are at
 *  original login; this only re-derives their current role/modules and
 *  confirms they're still enabled. Called from restoreSessionIfAny_ in
 *  the HTML (see there for why sessionStorage/refresh doesn't need a
 *  fresh PIN) — never used to authenticate someone for the first time,
 *  and callers must not treat a bare name match here as proof of
 *  identity the way a successful loginEmployee() call is. */
function getEmployeeSession(name) {
  maint_();
  const sheet = ensureEmployeesSheet_();
  const data = sheet.getDataRange().getValues();
  const nameLower = (name || "").toString().trim().toLowerCase();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0].toString().trim().toLowerCase() === nameLower) {
      return deriveSessionFromEmployeeRow_(data[i]);
    }
  }
  return { success: false, message: "Account not found." };
}

// ── EMPLOYEE MANAGEMENT (admin only) ─────────────────────────
function ensureEmployeesSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_EMPLOYEES);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_EMPLOYEES);
    sheet.appendRow(["NAME", "PIN", "ROLE", "STATUS", "MODULES"]);
  } else {
    // Migrate: ensure STATUS and MODULES columns exist on older sheets.
    const hdr = sheet.getRange(1, 1, 1, Math.max(5, sheet.getLastColumn())).getValues()[0];
    if ((hdr[3] || "").toString().trim().toUpperCase() !== "STATUS")  sheet.getRange(1, 4).setValue("STATUS");
    if ((hdr[4] || "").toString().trim().toUpperCase() !== "MODULES") sheet.getRange(1, 5).setValue("MODULES");
  }
  return sheet;
}

function getEmployees() {
  maint_();
  const sheet = ensureEmployeesSheet_();
  const data = sheet.getDataRange().getValues();
  return data.slice(1).map(r => ({
    name:    (r[0] || "").toString(),
    pin:     (r[1] || "").toString(),
    role:    (r[2] || "employee").toString().trim().toLowerCase(),
    status:  (r[3] || "enabled").toString().trim().toLowerCase() || "enabled",
    modules: (r[4] || "").toString().trim()
  }));
}

function addEmployee(name, pin, role, modules, requesterName, requesterRole) {
  maint_();
  if (!isRequesterAdmin_(requesterName)) {
    return { success: false, message: "You do not have permission to add employees." };
  }
  const sheet = ensureEmployeesSheet_();
  const safeRole = VALID_ROLES.includes((role||"").toLowerCase()) ? role.toLowerCase() : "employee";
  const safeMods = (modules || "").toString().trim();
  sheet.appendRow([name.trim(), pin.toString().trim(), safeRole, "enabled", safeMods]);
  return { success: true };
}

/** Update an existing employee's role, module assignments, and/or PIN.
 *  Admin-only — enforced here now, not just hidden client-side.
 *  Unlike updateOwnProfile(), this is an ADMIN OVERRIDE — no current-PIN
 *  reauthentication is required, since the admin is resetting someone
 *  else's forgotten/compromised PIN, not proving their own identity. */
function updateEmployee(name, updates, requesterName, requesterRole) {
  maint_();
  try {
    if (!isRequesterAdmin_(requesterName)) {
      return { success: false, message: "You do not have permission to update employees." };
    }
    const sheet = ensureEmployeesSheet_();
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (data[i][0].toString().trim().toLowerCase() === (name||"").trim().toLowerCase()) {
        if (updates.role    !== undefined) {
          const safeRole = VALID_ROLES.includes((updates.role||"").toLowerCase()) ? updates.role.toLowerCase() : "employee";
          sheet.getRange(i + 1, 3).setValue(safeRole);
        }
        if (updates.modules !== undefined) sheet.getRange(i + 1, 5).setValue((updates.modules||"").toString().trim());
        if (updates.pin) {
          const cleanPin = updates.pin.toString().trim();
          if (!/^\d{4,6}$/.test(cleanPin)) return { success: false, message: "PIN must be 4–6 digits." };
          sheet.getRange(i + 1, 2).setValue(cleanPin);
        }
        return { success: true };
      }
    }
    return { success: false, message: "Employee not found." };
  } catch (err) { return { success: false, message: err.message }; }
}

/** Self-service profile update, callable by ANY logged-in employee for
 *  their own account (unlike updateEmployee(), which is admin-only and
 *  only touches role/modules). Always requires the CURRENT pin as
 *  reauthentication, whether only the name, only the PIN, or both are
 *  being changed — the PIN is this app's sole auth factor, so any
 *  change to the account needs it re-proven.
 *
 *  currentName: the name the employee is currently logged in as.
 *  currentPin:  required, must match what's on file.
 *  newName:     required, the (possibly unchanged) name to save.
 *  newPin:      optional — pass null/'' to keep the existing PIN. */
function updateOwnProfile(currentName, currentPin, newName, newPin) {
  maint_();
  try {
    const sheet = ensureEmployeesSheet_();
    const data = sheet.getDataRange().getValues();
    const curNameLower = (currentName || "").trim().toLowerCase();
    let rowIdx = -1;
    for (let i = 1; i < data.length; i++) {
      if (data[i][0].toString().trim().toLowerCase() === curNameLower) { rowIdx = i; break; }
    }
    if (rowIdx === -1) return { success: false, message: "Account not found. Please log in again." };

    const storedPin = data[rowIdx][1].toString().trim();
    if (storedPin !== (currentPin || "").toString().trim()) {
      return { success: false, message: "Current PIN is incorrect." };
    }

    const cleanNewName = (newName || "").toString().trim();
    if (!cleanNewName) return { success: false, message: "Name cannot be empty." };

    // If renaming, make sure no OTHER employee already has that name.
    if (cleanNewName.toLowerCase() !== curNameLower) {
      for (let i = 1; i < data.length; i++) {
        if (i !== rowIdx && data[i][0].toString().trim().toLowerCase() === cleanNewName.toLowerCase()) {
          return { success: false, message: "Another employee already has that name." };
        }
      }
    }

    if (newPin) {
      const cleanNewPin = newPin.toString().trim();
      if (!/^\d{4,6}$/.test(cleanNewPin)) {
        return { success: false, message: "New PIN must be 4–6 digits." };
      }
      sheet.getRange(rowIdx + 1, 2).setValue(cleanNewPin);
    }
    sheet.getRange(rowIdx + 1, 1).setValue(cleanNewName);

    return { success: true, name: cleanNewName };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Enable or disable an employee account. Admins cannot be disabled. */
function toggleEmployeeStatus(name, newStatus, requesterName, requesterRole) {
  maint_();
  try {
    if (!isRequesterAdmin_(requesterName)) {
      return { success: false, message: "You do not have permission to enable/disable employees." };
    }
    const sheet = ensureEmployeesSheet_();
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (data[i][0].toString().trim().toLowerCase() === (name||"").trim().toLowerCase()) {
        const role = (data[i][2] || "").toString().trim().toLowerCase();
        if (role === "admin" && newStatus === "disabled") {
          return { success: false, message: "Admin accounts cannot be disabled." };
        }
        sheet.getRange(i + 1, 4).setValue(newStatus === "disabled" ? "disabled" : "enabled");
        return { success: true };
      }
    }
    return { success: false, message: "Employee not found." };
  } catch (err) { return { success: false, message: err.message }; }
}

function deleteEmployee(name, requesterName, requesterRole) {
  maint_();
  if (!isRequesterAdmin_(requesterName)) {
    return { success: false, message: "You do not have permission to delete employees." };
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_EMPLOYEES);
  if (!sheet) return { success: false };
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0].toString().trim().toLowerCase() === name.trim().toLowerCase()) {
      // Re-verified here, not just hidden in the UI: NO admin account —
      // core (Pramil/Venu) or otherwise — can ever be deleted through
      // this app. Admin accounts are removable only by directly editing
      // the EMPLOYEES sheet in Google Sheets.
      const role = (data[i][2] || "employee").toString().trim().toLowerCase();
      if (role === "admin") return { success: false, message: "Admin accounts can't be deleted from this panel." };
      sheet.deleteRow(i + 1);
      return { success: true };
    }
  }
  return { success: false, message: "Employee not found." };
}

// ── SKU MASTER EDITOR (admin only) ────────────────────────────
function getSkuMasterFull() {
  maint_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_SKU);
  if (!sheet) return { headers: [], rows: [] };
  const data = sheet.getDataRange().getValues();
  if (data.length < 1) return { headers: [], rows: [] };
  const headers = data[0].map(h => h.toString());
  const rows = data.slice(1).map((r, i) => ({
    rowIndex: i + 2,
    cells: r.map(c => c.toString())
  }));
  return { headers, rows };
}

/** Writes an entire SKU_MASTER row in one batch call — backs the
 *  Add/Edit SKU popup form (see saveSkuForm_ in the HTML), so editing
 *  several fields (Landing Price, UPC, etc.) commits them all in one
 *  explicit action/round-trip with visible "Saving…" feedback. Every
 *  place that reads a SKU's data — RO Invoice/Tally Excel, Box
 *  Details, Labels, the New Shipment form — already looks SKU_MASTER
 *  up fresh (or via the client's skuData, refreshed right after this
 *  call succeeds — see saveSkuForm_), so writing here is all it takes
 *  for the change to be live everywhere. */
function updateSkuRow(rowIndex, cells, requesterName, requesterRole) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SKU_MASTER")) {
      return { success: false, message: "You do not have permission to edit SKU Master." };
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_SKU);
    if (!sheet) return { success: false, message: "SKU_MASTER sheet not found." };
    if (rowIndex < 2) return { success: false, message: "Cannot update the header row." };
    if (!Array.isArray(cells) || !cells.length) return { success: false, message: "No data to update." };
    const dupMsg = findDuplicateSkuRow_(sheet, cells, rowIndex);
    if (dupMsg) return { success: false, message: dupMsg };
    sheet.getRange(rowIndex, 1, 1, cells.length).setValues([cells]);
    return { success: true };
  } catch (err) { return { success: false, message: err.message }; }
}

/** Delete a row from SKU_MASTER by its 1-based sheet row index.
 *  Requires the SKU_MASTER_DELETE module specifically (not just
 *  SKU_MASTER) — enforced here now, not just hidden client-side. */
function deleteSkuRow(rowIndex, requesterName, requesterRole) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SKU_MASTER_DELETE")) {
      return { success: false, message: "You do not have permission to delete SKU rows." };
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_SKU);
    if (!sheet) return { success: false, message: "SKU_MASTER sheet not found." };
    if (rowIndex < 2) return { success: false, message: "Cannot delete the header row." };
    sheet.deleteRow(rowIndex);
    return { success: true };
  } catch (err) { return { success: false, message: err.message }; }
}

function addSkuRow(cells, requesterName, requesterRole) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SKU_MASTER")) {
      return { success: false, message: "You do not have permission to add SKU rows." };
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_SKU);
    if (!sheet) return { success: false, message: "SKU_MASTER sheet not found." };
    const dupMsg = findDuplicateSkuRow_(sheet, cells, null);
    if (dupMsg) return { success: false, message: dupMsg };
    sheet.appendRow(cells);
    return { success: true, rowIndex: sheet.getLastRow() };
  } catch (err) { return { success: false, message: err.message }; }
}

/** A duplicate SKU row (same SKU text saved twice) silently breaks
 *  every lookup that keys off SKU_MASTER by SKU — getSkuData()'s
 *  skuByCode/mapBySku-style maps just overwrite on each repeated key,
 *  so whichever row happens to come LAST in the sheet wins, even if an
 *  earlier, fully-mapped row for that same SKU already exists (this is
 *  exactly what caused an RO Invoice to wrongly report a SKU as "not
 *  mapped" despite a correctly-mapped row for it being right there).
 *  Mirrors the Warehouse NAME/CODE uniqueness check — case-insensitive,
 *  trimmed, compared against the SKU column by its actual header
 *  position (getSkuHeaderMap_, not an assumed fixed index).
 *  excludeRowIndex (1-based, or null) lets updateSkuRow skip comparing
 *  a row against itself when the SKU value wasn't actually changed. */
function findDuplicateSkuRow_(sheet, cells, excludeRowIndex) {
  const hm = getSkuHeaderMap_();
  const skuCol = hm['SKU'] !== undefined ? hm['SKU'] : 1;
  const newSku = String(cells[skuCol] || "").trim();
  if (!newSku || sheet.getLastRow() < 2) return null;
  const existing = sheet.getRange(2, skuCol + 1, sheet.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < existing.length; i++) {
    const rowIndex = i + 2;
    if (rowIndex === excludeRowIndex) continue;
    if (String(existing[i][0] || "").trim().toUpperCase() === newSku.toUpperCase()) {
      return 'SKU "' + newSku + '" already exists in SKU Master (row ' + rowIndex + ') — edit that row instead of adding a duplicate.';
    }
  }
  return null;
}

/** Reads SKU_MASTER's header row and returns {HEADER_NAME_UPPER: colIndex0based}.
 *  Used so column lookups go by NAME rather than assumed fixed position —
 *  a real column-position mismatch already happened once (a pre-existing
 *  CASE_PACK_SIZE column at O meant migrateSkuMasterAddPlatformItemIdColumns'
 *  old fixed-index check silently skipped adding SWIGGY_ITEM_ID there), so
 *  every column touched by name below is now resilient to whatever other
 *  columns you've added to the sheet, in whatever order. */
function getSkuHeaderMap_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_SKU);
  if (!sheet) return {};
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) return {};
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const map = {};
  headers.forEach((h, i) => {
    const key = (h || "").toString().trim().toUpperCase();
    if (key && map[key] === undefined) map[key] = i; // first occurrence wins on accidental dupes
  });
  return map;
}

// ── SKU DATA ──────────────────────────────────────────────────
function getSkuData() {
  maint_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_SKU);
  if (!sheet) return { skus: [], data: [] };
  const data = sheet.getDataRange().getValues();
  if (data.length < 1) return [];
  const hm = {};
  data[0].forEach((h, i) => {
    const key = (h || "").toString().trim().toUpperCase();
    if (key && hm[key] === undefined) hm[key] = i;
  });
  // Core columns are looked up by name with a fallback to their original
  // fixed position (0-7) in case an older sheet is somehow missing a
  // header cell — the RO/platform-item-id columns further right have NO
  // positional fallback, since those are exactly the columns that can
  // shift around other custom columns you've added (e.g. CASE_PACK_SIZE).
  const c = {
    inventorySku: hm['INVENTORY_SKU'] !== undefined ? hm['INVENTORY_SKU'] : 0,
    sku:          hm['SKU'] !== undefined ? hm['SKU'] : 1,
    amazonSku:    hm['AMAZON_SKU'] !== undefined ? hm['AMAZON_SKU'] : 2,
    amazon:       hm['AMAZON'] !== undefined ? hm['AMAZON'] : 3,
    blinkit:      hm['BLINKIT'] !== undefined ? hm['BLINKIT'] : 4,
    swiggy:       hm['SWIGGY'] !== undefined ? hm['SWIGGY'] : 5,
    zepto:        hm['ZEPTO'] !== undefined ? hm['ZEPTO'] : 6,
    weight:       hm['WEIGHT_PER_UNIT'] !== undefined ? hm['WEIGHT_PER_UNIT'] : 7,
    blinkitItemId:hm['BLINKIT_ITEM_ID'],
    description:  hm['DESCRIPTION'],
    mrp:          hm['MRP'],
    hsn:          hm['HSN'],
    tax:          hm['TAX'],
    blinkitLandingPrice: hm['BLINKIT_LANDING_PRICE'],
    swiggyItemId: hm['SWIGGY_ITEM_ID'],
    zeptoItemId:  hm['ZEPTO_ITEM_ID'],
    zeptoLandingPrice: hm['ZEPTO_LANDING_PRICE'],
    swiggyLandingPrice: hm['SWIGGY_LANDING_PRICE'],
    // Product Label printing fields (see migrateSkuMasterAddLabelColumns
    // and generateSkuLabelTspl_impl_) — physical product attributes, so
    // deliberately ONE value per SKU rather than per-platform like the
    // barcode/MRP columns above.
    mfgDate:      hm['MFG_DATE'],
    productType:  hm['PRODUCT_TYPE'],
    color:        hm['COLOR'],
    country:      hm['COUNTRY'],
    packQty:      hm['PACK_QTY']
  };
  const str_ = (r, idx) => idx === undefined ? "" : (r[idx] || "").toString().trim();
  const num_ = (r, idx) => idx === undefined ? 0 : (parseFloat(r[idx]) || 0);
  // MFG_DATE specifically: Sheets auto-converts date-looking typed text
  // (e.g. "Aug-26") into a real Date cell — plain str_ above would then
  // print that Date object's full JS toString() ("Wed Aug 26 2026
  // 00:00:00 GMT+0530...") straight onto the label. Format it down to
  // "AUG-26" whenever the cell holds (or contains text that reads like)
  // a date; left alone only if it's genuinely unparseable as one.
  // Checks BOTH forms since either can turn up here: a true Date object
  // (the normal case — Sheets auto-converted what was typed), or a
  // plain STRING that already reads like Date.toString() output (e.g.
  // pasted in from elsewhere as unformatted text, or the column was set
  // to "Plain text" format before typing, which stops Sheets' own
  // auto-conversion from ever happening) — the first fix only caught
  // the former.
  const MFG_DATE_STRING_PATTERN_ = /^\w{3}\s+\w{3}\s+\d{1,2}\s+\d{4}\s+\d{1,2}:\d{2}(:\d{2})?/;
  const dateStr_ = (r, idx) => {
    if (idx === undefined) return "";
    const v = r[idx];
    if (!v) return "";
    let d = null;
    if (Object.prototype.toString.call(v) === "[object Date]") {
      d = v;
    } else if (MFG_DATE_STRING_PATTERN_.test(v.toString().trim())) {
      const parsed = new Date(v.toString().trim());
      if (!isNaN(parsed.getTime())) d = parsed;
    }
    if (d) {
      return Utilities.formatDate(d, Session.getScriptTimeZone() || "Etc/UTC", "MMM-yy").toUpperCase();
    }
    return v.toString().trim();
  };
  // A row is kept if it has EITHER a normal SKU (col B) or an Amazon SKU
  // (col C) — some rows exist only to carry an extra Amazon listing for
  // a product that already has its own row under its normal SKU, so col
  // B is intentionally blank on those rows.
  const rows = data.slice(1).filter(r => r[c.sku] || r[c.amazonSku]);
  const result = rows.map(r => ({
    inventorySku: str_(r, c.inventorySku), // mapping to Travalate Inventory's Master_SKU; blank = unmapped
    sku:        str_(r, c.sku),
    amazonSku:  str_(r, c.amazonSku),
    amazon:     r[c.amazon] || "",
    blinkit:    r[c.blinkit] || "",
    swiggy:     r[c.swiggy] || "",
    zepto:      r[c.zepto] || "",
    weight:     num_(r, c.weight),   // weight per single unit in kg
    blinkitItemId: str_(r, c.blinkitItemId),
    description:   str_(r, c.description),
    mrp:           num_(r, c.mrp),
    hsn:           str_(r, c.hsn),
    tax:           num_(r, c.tax),      // percentage, e.g. 18 for 18%
    // Each platform has its own landing price — Blinkit's is Blinkit's
    // own tax-inclusive rate; Zepto's is what Zepto's own PO calls
    // "Unit Base Cost". Kept as two separate columns since the same SKU
    // can legitimately cost different amounts on each platform.
    blinkitLandingPrice: num_(r, c.blinkitLandingPrice),
    zeptoLandingPrice:   num_(r, c.zeptoLandingPrice),
    swiggyLandingPrice:  num_(r, c.swiggyLandingPrice),
    swiggyItemId:  str_(r, c.swiggyItemId),
    zeptoItemId:   str_(r, c.zeptoItemId),
    mfgDate:       dateStr_(r, c.mfgDate),
    productType:   str_(r, c.productType),
    color:         str_(r, c.color),
    country:       str_(r, c.country),
    packQty:       str_(r, c.packQty)
  }));
  return result;
}

/** ONE-TIME SETUP — run this once from the Apps Script editor (select
 *  migrateSkuMasterAddPlatformItemIdColumns in the function dropdown, then
 *  ▶ Run) after deploying this update. It only touches the HEADER row,
 *  and looks everything up by NAME rather than a fixed column position —
 *  so it works correctly no matter what other columns (e.g. CASE_PACK_SIZE)
 *  you've already added to the sheet, and in whatever order:
 *   - Renames the "ITEM_ID" header to "BLINKIT_ITEM_ID" (only if
 *     BLINKIT_ITEM_ID doesn't already exist elsewhere).
 *   - Appends "SWIGGY_ITEM_ID" and "ZEPTO_ITEM_ID" as brand-new columns at
 *     the true end of the sheet, only if each doesn't already exist
 *     somewhere in the header row.
 *   - Renames "LANDING_PRICE" to "BLINKIT_LANDING_PRICE" (same rule as
 *     ITEM_ID above), then INSERTS "ZEPTO_LANDING_PRICE" as a real new
 *     column immediately after it — a true sheet-column insertion (not
 *     an append), so it always ends up sitting right next to Blinkit's
 *     landing price regardless of what else you've added to the right
 *     of it. Every other column shifts right to make room, but since
 *     every lookup in this file goes by header NAME, nothing else needs
 *     to change.
 *  No existing data in any row is modified or moved. Safe to re-run —
 *  running it again after it's already fully applied is a no-op. */
function migrateSkuMasterAddPlatformItemIdColumns() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_SKU);
  if (!sheet) return { success: false, message: "SKU_MASTER sheet not found." };

  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const upper = headers.map(h => (h || "").toString().trim().toUpperCase());
  const notes = [];

  const itemIdIdx = upper.indexOf("ITEM_ID");
  const blinkitIdx = upper.indexOf("BLINKIT_ITEM_ID");
  if (blinkitIdx === -1 && itemIdIdx !== -1) {
    sheet.getRange(1, itemIdIdx + 1).setValue("BLINKIT_ITEM_ID");
    upper[itemIdIdx] = "BLINKIT_ITEM_ID";
    notes.push("Renamed column " + columnLetter_(itemIdIdx + 1) + " from ITEM_ID to BLINKIT_ITEM_ID.");
  } else if (blinkitIdx !== -1) {
    notes.push("BLINKIT_ITEM_ID already present in column " + columnLetter_(blinkitIdx + 1) + " — left as-is.");
  } else {
    notes.push("No ITEM_ID or BLINKIT_ITEM_ID header found — add one manually (used for Blinkit PO matching) if you need it.");
  }

  // Append at the true end of the sheet, one at a time, re-deriving "end"
  // after each addition so the two new columns never land on top of each
  // other or an existing column.
  ["SWIGGY_ITEM_ID", "ZEPTO_ITEM_ID"].forEach(name => {
    if (upper.indexOf(name) !== -1) {
      notes.push(name + " already present in column " + columnLetter_(upper.indexOf(name) + 1) + " — left as-is.");
      return;
    }
    const nextCol = sheet.getLastColumn() + 1;
    sheet.getRange(1, nextCol).setValue(name);
    upper.push(name);
    notes.push("Added " + name + " at column " + columnLetter_(nextCol) + ".");
  });

  // Rename LANDING_PRICE -> BLINKIT_LANDING_PRICE, then INSERT (not
  // append) ZEPTO_LANDING_PRICE immediately after it, so the two sit
  // side by side for easy comparison regardless of what's elsewhere in
  // the sheet (e.g. the ITEM_ID columns appended above, or CASE_PACK_SIZE).
  const landingIdx = upper.indexOf("LANDING_PRICE");
  const blinkitLandingIdx = upper.indexOf("BLINKIT_LANDING_PRICE");
  let resolvedBlinkitLandingIdx = blinkitLandingIdx;
  if (blinkitLandingIdx === -1 && landingIdx !== -1) {
    sheet.getRange(1, landingIdx + 1).setValue("BLINKIT_LANDING_PRICE");
    upper[landingIdx] = "BLINKIT_LANDING_PRICE";
    resolvedBlinkitLandingIdx = landingIdx;
    notes.push("Renamed column " + columnLetter_(landingIdx + 1) + " from LANDING_PRICE to BLINKIT_LANDING_PRICE.");
  } else if (blinkitLandingIdx !== -1) {
    notes.push("BLINKIT_LANDING_PRICE already present in column " + columnLetter_(blinkitLandingIdx + 1) + " — left as-is.");
  } else {
    notes.push("No LANDING_PRICE or BLINKIT_LANDING_PRICE header found — add one manually (Blinkit's tax-inclusive landing cost) if you need it.");
  }

  if (upper.indexOf("ZEPTO_LANDING_PRICE") !== -1) {
    notes.push("ZEPTO_LANDING_PRICE already present in column " + columnLetter_(upper.indexOf("ZEPTO_LANDING_PRICE") + 1) + " — left as-is.");
  } else if (resolvedBlinkitLandingIdx !== -1) {
    sheet.insertColumnAfter(resolvedBlinkitLandingIdx + 1); // 1-based column number
    const newCol = resolvedBlinkitLandingIdx + 2;
    sheet.getRange(1, newCol).setValue("ZEPTO_LANDING_PRICE");
    notes.push("Inserted ZEPTO_LANDING_PRICE right after BLINKIT_LANDING_PRICE, at column " + columnLetter_(newCol) + ".");
  } else {
    notes.push("Could not place ZEPTO_LANDING_PRICE next to a Blinkit landing price column since none was found — add ZEPTO_LANDING_PRICE manually.");
  }

  return { success: true, message: notes.join(" ") };
}

/** ONE-TIME SETUP — run this once from the Apps Script editor (select
 *  migrateSkuMasterAddSwiggyLandingPriceColumn in the function dropdown,
 *  then ▶ Run) to add Swiggy's own landing price column, needed now that
 *  Swiggy has its own PO-driven flow (mirroring Blinkit/Zepto). Looks up
 *  everything by header NAME, same as migrateSkuMasterAddPlatformItemIdColumns
 *  above — works no matter what other columns already exist or what order
 *  they're in. Inserts (not appends) SWIGGY_LANDING_PRICE immediately after
 *  ZEPTO_LANDING_PRICE if present, else immediately after
 *  BLINKIT_LANDING_PRICE, so the three landing-price columns end up sitting
 *  side by side for easy comparison. No existing data is modified or
 *  moved. Safe to re-run — a no-op if the column already exists. */
function migrateSkuMasterAddSwiggyLandingPriceColumn() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_SKU);
  if (!sheet) return { success: false, message: "SKU_MASTER sheet not found." };

  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const upper = headers.map(h => (h || "").toString().trim().toUpperCase());

  if (upper.indexOf("SWIGGY_LANDING_PRICE") !== -1) {
    return { success: true, message: "SWIGGY_LANDING_PRICE already present in column " + columnLetter_(upper.indexOf("SWIGGY_LANDING_PRICE") + 1) + " — left as-is." };
  }

  const zeptoLandingIdx = upper.indexOf("ZEPTO_LANDING_PRICE");
  const blinkitLandingIdx = upper.indexOf("BLINKIT_LANDING_PRICE");
  const anchorIdx = zeptoLandingIdx !== -1 ? zeptoLandingIdx : blinkitLandingIdx;
  if (anchorIdx === -1) {
    return { success: false, message: "Could not place SWIGGY_LANDING_PRICE next to a landing price column since neither BLINKIT_LANDING_PRICE nor ZEPTO_LANDING_PRICE was found — add SWIGGY_LANDING_PRICE manually." };
  }
  sheet.insertColumnAfter(anchorIdx + 1); // 1-based column number
  const newCol = anchorIdx + 2;
  sheet.getRange(1, newCol).setValue("SWIGGY_LANDING_PRICE");
  return { success: true, message: "Inserted SWIGGY_LANDING_PRICE at column " + columnLetter_(newCol) + "." };
}

/** ONE-TIME SETUP — run this once from the Apps Script editor (select
 *  migrateSkuMasterAddLabelColumns in the function dropdown, then ▶ Run)
 *  to add the columns Product Label printing needs (see
 *  generateSkuLabelTspl_impl_ in the PRODUCT LABEL PRINTING section
 *  below): MFG_DATE, PRODUCT_TYPE, COLOR, COUNTRY, PACK_QTY. These are
 *  physical product attributes — deliberately ONE column each (not
 *  split per platform like BLINKIT/SWIGGY/ZEPTO), since a product's
 *  color/type/origin/manufacture date don't change depending on which
 *  platform sells it; only its barcode and MRP do, and those columns
 *  already exist. Appended at the true end of the sheet, one at a
 *  time, same idempotent by-NAME pattern as the migrations above — safe
 *  to re-run, a no-op for any column that already exists. Once added,
 *  they show up automatically in the SKU Master tab's editor grid (it
 *  reads the sheet's own header row) — nothing else to wire up. */
function migrateSkuMasterAddLabelColumns() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(SHEET_SKU);
  if (!sheet) return { success: false, message: "SKU_MASTER sheet not found." };

  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const upper = headers.map(h => (h || "").toString().trim().toUpperCase());
  const notes = [];

  ["MFG_DATE", "PRODUCT_TYPE", "COLOR", "COUNTRY", "PACK_QTY"].forEach(name => {
    if (upper.indexOf(name) !== -1) {
      notes.push(name + " already present in column " + columnLetter_(upper.indexOf(name) + 1) + " — left as-is.");
      return;
    }
    const nextCol = sheet.getLastColumn() + 1;
    sheet.getRange(1, nextCol).setValue(name);
    upper.push(name);
    notes.push("Added " + name + " at column " + columnLetter_(nextCol) + ".");
  });

  return { success: true, message: notes.join(" ") };
}

/** Converts a 1-based column number to its A1 letter (1→A, 27→AA, etc). */
function columnLetter_(col) {
  let s = "";
  while (col > 0) {
    const rem = (col - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    col = Math.floor((col - 1) / 26);
  }
  return s;
}


// Called when an employee maps a Shipment Manager SKU to an
// Inventory (Travalate) SKU from the dropdown in the entry form,
// either because it was blank or needed correcting. `sku` may be either
// a normal SKU (column B) or an Amazon SKU (column C) — whichever list
// the employee was actually choosing from.
function setInventorySkuMapping(sku, inventorySku) {
  maint_();
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_SKU);
    if (!sheet) return { success: false, message: "SKU_MASTER sheet not found." };

    const data = sheet.getDataRange().getValues();
    const skuTrim = sku.toString().trim();
    for (let i = 1; i < data.length; i++) {
      const normalMatch = (data[i][1] || "").toString().trim() === skuTrim;
      const amazonMatch = (data[i][2] || "").toString().trim() === skuTrim;
      if (normalMatch || amazonMatch) {
        sheet.getRange(i + 1, 1).setValue(inventorySku.toString().trim());
        return { success: true };
      }
    }
    return { success: false, message: "SKU not found in SKU_MASTER: " + skuTrim };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ── SET RO INVOICE FIELDS FOR A SKU ───────────────────────────
// Updates the Blinkit RO Invoice fields for one SKU row — BLINKIT_ITEM_ID,
// DESCRIPTION, MRP, HSN, TAX, BLINKIT_LANDING_PRICE — resolving each column
// by header NAME (via getSkuHeaderMap_) rather than an assumed fixed
// position, so this keeps working correctly regardless of any other
// columns (e.g. CASE_PACK_SIZE) you've added to the sheet. `sku` may be
// either a normal SKU or an Amazon SKU, same lookup pattern as
// setInventorySkuMapping. fields is a partial object — only the keys
// actually present are updated, so this works both for the full
// "Map Now" flow (all 6 at once) and for editing just one field later.
function setRoFieldsForSku(sku, fields) {
  maint_();
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_SKU);
    if (!sheet) return { success: false, message: "SKU_MASTER sheet not found." };

    const hm = getSkuHeaderMap_();
    const colFor = { blinkitItemId: hm['BLINKIT_ITEM_ID'], description: hm['DESCRIPTION'], mrp: hm['MRP'], hsn: hm['HSN'], tax: hm['TAX'], blinkitLandingPrice: hm['BLINKIT_LANDING_PRICE'] };

    const data = sheet.getDataRange().getValues();
    const skuTrim = sku.toString().trim();
    for (let i = 1; i < data.length; i++) {
      const normalMatch = (data[i][1] || "").toString().trim() === skuTrim;
      const amazonMatch = (data[i][2] || "").toString().trim() === skuTrim;
      if (!normalMatch && !amazonMatch) continue;

      const row = i + 1;
      if (fields.blinkitItemId      !== undefined && colFor.blinkitItemId      !== undefined) sheet.getRange(row, colFor.blinkitItemId + 1).setValue(fields.blinkitItemId);
      if (fields.description        !== undefined && colFor.description       !== undefined) sheet.getRange(row, colFor.description + 1).setValue(fields.description);
      if (fields.mrp                !== undefined && colFor.mrp               !== undefined) sheet.getRange(row, colFor.mrp + 1).setValue(Number(fields.mrp) || 0);
      if (fields.hsn                !== undefined && colFor.hsn               !== undefined) sheet.getRange(row, colFor.hsn + 1).setValue(fields.hsn);
      if (fields.tax                !== undefined && colFor.tax               !== undefined) sheet.getRange(row, colFor.tax + 1).setValue(Number(fields.tax) || 0);
      if (fields.blinkitLandingPrice !== undefined && colFor.blinkitLandingPrice !== undefined) sheet.getRange(row, colFor.blinkitLandingPrice + 1).setValue(Number(fields.blinkitLandingPrice) || 0);
      return { success: true };
    }
    return { success: false, message: "SKU not found in SKU_MASTER: " + skuTrim };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ── FETCH INVENTORY SKU LIST (for mapping dropdown) ───────────
// Calls the Travalate Inventory Web App to pull its current
// Master_SKU list, so an employee can pick the correct match
// instead of typing it by hand.
function getInventorySkuListFromInventory() {
  maint_();
  try {
    const res = callInventoryWebApp_({ action: "getSkuList" });
    if (!res.success) return { success: false, message: res.error || "Failed to fetch Inventory SKU list." };
    return { success: true, skus: res.skus || [] };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ── FETCH CURRENT STOCK FOR A SKU (live, shown next to Qty) ───
// Looks up this Shipment Manager SKU's INVENTORY_SKU mapping, then
// asks Travalate Inventory for its current stock level. `sku` may be
// either a normal SKU or an Amazon SKU. Returns stock:null (not an
// error) when the SKU has no mapping yet, or when Inventory has no row
// for it — the UI just shows "—" in that case.
function getInventoryStockForSku(sku) {
  try {
    const skuRows = getSkuData();
    const skuKey = String(sku).trim().toUpperCase();
    const match = skuRows.find(r =>
      String(r.sku).trim().toUpperCase() === skuKey ||
      String(r.amazonSku).trim().toUpperCase() === skuKey
    );
    const inventorySku = match ? (match.inventorySku || "").trim() : "";
    if (!inventorySku) return { success: true, stock: null, unmapped: true };

    const res = callInventoryWebApp_({ action: "getStock", sku: inventorySku });
    if (!res.success) return { success: false, message: res.error || "Failed to fetch stock." };
    return { success: true, stock: res.stock };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ── CURRENT STOCK FOR MANY SKUs AT ONCE ───────────────────────
// The box rows of a shipment (and the Suggest Boxes popup) used to call
// getInventoryStockForSku once per row: opening or editing a shipment with
// many SKUs started dozens of script runs at the same moment (each one also
// calling the Inventory web app), which hit Google's limit of ~30 runs at a
// time for the account and stopped every app. This answers all of a
// screen's SKUs in ONE run with ONE Inventory call (its getStockSnapshot,
// the same "latest non-blank value" as getStock), kept 30 s in the script
// cache. Returns JSON { sku: { success, stock, unmapped } }.
function getInventoryStockForSkus(skus) {
  maint_();
  const out = {};
  const list = (Array.isArray(skus) ? skus : []).map(s => String(s || "").trim()).filter(Boolean);
  if (!list.length) return JSON.stringify(out);
  try {
    const skuRows = getSkuData();
    const invOf = {};
    skuRows.forEach(r => {
      if (r.sku) invOf[String(r.sku).trim().toUpperCase()] = (r.inventorySku || "").trim();
      if (r.amazonSku) invOf[String(r.amazonSku).trim().toUpperCase()] = (r.inventorySku || "").trim();
    });
    const cache = CacheService.getScriptCache();
    let stockOf = null;
    const hit = cache.get("inv_stock_snap");
    if (hit) { try { stockOf = JSON.parse(hit); } catch (e) { stockOf = null; } }
    if (!stockOf) {
      const snap = callInventoryWebApp_({ action: "getStockSnapshot" });
      if (!snap || !snap.success) {
        const msg = (snap && (snap.error || snap.message)) || "Failed to fetch stock.";
        list.forEach(s => { out[s] = { success: false, message: msg }; });
        return JSON.stringify(out);
      }
      stockOf = {};
      (snap.stocks || []).forEach(x => { stockOf[String(x.sku).trim().toUpperCase()] = x.qty; });
      try { const js = JSON.stringify(stockOf); if (js.length < 95000) cache.put("inv_stock_snap", js, 30); } catch (e) { /* not kept */ }
    }
    list.forEach(s => {
      const inv = invOf[s.toUpperCase()] || "";
      if (!inv) { out[s] = { success: true, stock: null, unmapped: true }; return; }
      const v = stockOf[inv.toUpperCase()];
      out[s] = { success: true, stock: v === undefined ? null : v };
    });
  } catch (err) {
    list.forEach(s => { out[s] = { success: false, message: err.message }; });
  }
  return JSON.stringify(out);
}

// ── ADD / UPDATE UPC FOR A SKU+PLATFORM ───────────────────────
// platform must be one of: blinkit, swiggy, zepto, amazon (case-insensitive)
// For amazon, `sku` is the AMAZON SKU (column C) — the employee searches
// and picks from Amazon's own SKU list when Amazon is the platform, so
// by the time this is called, `sku` already IS an Amazon SKU, not the
// normal column-B SKU.
function addUpc(sku, platform, upc) {
  maint_();
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_SKU);
    if (!sheet) return { success: false, message: "SKU_MASTER sheet not found." };

    const platformKey = platform.toLowerCase().trim();
    const platformCol = { blinkit: 5, swiggy: 6, zepto: 7 }[platformKey];
    const isAmazon = platformKey === "amazon";
    if (!platformCol && !isAmazon) return { success: false, message: "Unknown platform: " + platform };

    const data = sheet.getDataRange().getValues();
    const skuTrim = sku.toString().trim();
    // Amazon's own UPC lives in column D, matched against column C
    // (AMAZON_SKU). Every other platform matches against column B (SKU)
    // as before.
    const matchCol = isAmazon ? 2 : 1;
    const writeCol = isAmazon ? 4 : platformCol;
    for (let i = 1; i < data.length; i++) {
      if ((data[i][matchCol] || "").toString().trim() === skuTrim) {
        sheet.getRange(i + 1, writeCol).setValue(upc.toString().trim());
        return { success: true };
      }
    }
    return { success: false, message: "SKU not found in SKU_MASTER: " + skuTrim };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ── TRAVALATE INVENTORY INTEGRATION HELPERS ───────────────────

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

/** Low-level POST to the Inventory Web App. Returns the parsed JSON
 *  response, or { success:false, error: "..." } on any failure
 *  (network error, non-200, bad JSON). Never throws. */
function callInventoryWebApp_(body) {
  try {
    if (!INVENTORY_WEBAPP_URL || INVENTORY_WEBAPP_URL.indexOf("PASTE_YOUR") === 0) {
      return { success: false, error: "Inventory Web App URL is not configured yet." };
    }
    const fullBody = Object.assign({ secret: INVENTORY_SHARED_SECRET }, body);
    const resp = invFetch_(INVENTORY_WEBAPP_URL, {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify(fullBody),
      muteHttpExceptions: true
    });
    const text = resp.getContentText();
    try {
      return JSON.parse(text);
    } catch (parseErr) {
      return { success: false, error: "Inventory returned a non-JSON response (HTTP " + resp.getResponseCode() + ")." };
    }
  } catch (err) {
    return { success: false, error: "Could not reach Inventory: " + err.message };
  }
}

/** Public: live company-wide current-stock-per-SKU pull straight from
 *  the Travalate Inventory Management system's own running stock
 *  register. Backs the "Inventory Snapshot" nav tab and the
 *  topbar stock widget — see loadInventoryLiveSnapshot_ in
 *  ShipmentManagerIndex.html. Reuses callInventoryWebApp_'s existing
 *  auth (INVENTORY_SHARED_SECRET) against Inventory's own new
 *  getCurrentStockSnapshot() (action "getStockSnapshot" in its doPost). */
function getInventoryStockSnapshot() {
  maint_();
  return callInventoryWebApp_({ action: "getStockSnapshot" });
}

/** Builds a { "INVENTORY_SKU": totalQty } map from a shipment's boxes,
 *  using each line item's Shipment Manager SKU mapped through
 *  SKU_MASTER's INVENTORY_SKU column. A line item's `sku` may be either
 *  a normal SKU (column B) or an Amazon SKU (column C) — both resolve
 *  through the same lookup since a product can have several different
 *  Amazon SKUs (or rows) that all ultimately map to the SAME
 *  INVENTORY_SKU; quantities are summed across all of them below.
 *  Items with no mapping are returned separately under "unmapped" so
 *  the caller can decide whether to block or warn. */
function buildInventoryQtyMap_(boxes, skuRowsOverride) {
  // PERFORMANCE: submitShipment() reads SKU_MASTER once and passes it in
  // via skuRowsOverride so this doesn't re-read the whole sheet a second
  // time in the same request (validateAndUpdatePoShipped_ needs its own
  // copy too). Falls back to a fresh read for any other/older caller.
  const skuRows = skuRowsOverride || getSkuData(); // [{ inventorySku, sku, amazonSku, ... }]
  const mapBySku = {};
  skuRows.forEach(r => {
    if (r.sku)       mapBySku[String(r.sku).trim().toUpperCase()]       = r.inventorySku;
    if (r.amazonSku) mapBySku[String(r.amazonSku).trim().toUpperCase()] = r.inventorySku;
  });

  const qtyMap = {};
  const unmapped = [];
  (boxes || []).forEach(box => {
    (box.items || []).forEach(item => {
      const skuKey = String(item.sku).trim().toUpperCase();
      const inventorySku = (mapBySku[skuKey] || "").trim();
      if (!inventorySku) {
        if (unmapped.indexOf(item.sku) === -1) unmapped.push(item.sku);
        return;
      }
      const key = inventorySku.trim().toUpperCase();
      qtyMap[key] = (qtyMap[key] || 0) + (parseInt(item.qty, 10) || 0);
    });
  });
  return { qtyMap, unmapped };
}

/** Builds the cell-note comment Inventory will show on each stock cell,
 *  matching the existing manual-entry note style:
 *    23-Jun 10:36 | Karamveer | -100 (Out) | BLINKIT - BENGALURU  (49990010044810)
 *  i.e. "PLATFORM - CITY  (PO NUMBER)", uppercase platform/city, with the
 *  timestamp/employee/qty portion added automatically by Inventory itself.
 *  Box numbers are intentionally omitted (a SKU can span multiple boxes).
 *
 *  suffix (optional) is appended after a " | " separator — used for the
 *  delete/reversal case to add "Shipment Deleted" at the end, e.g.:
 *    BLINKIT - BENGALURU  (49990010044810) | Shipment Deleted */
function buildShipmentComment_(platform, city, poNumber, suffix) {
  const platformPart = (platform || "").toString().trim().toUpperCase();
  const cityPart      = (city || "").toString().trim().toUpperCase();
  const poPart         = (poNumber || "").toString().trim();
  const base = platformPart + " - " + cityPart + (poPart ? "  (" + poPart + ")" : "");
  return suffix ? base + " | " + suffix : base;
}

/** Pushes a shipment's current box/item state into Inventory as an
 *  Outward stock deduction (diffed against whatever was previously
 *  synced for this shipment ID — see syncShipmentToInventory on the
 *  Inventory side for the idempotency logic).
 *
 *  Called after create AND after every edit, with the shipment's
 *  FULL current box list (not just the changed lines) — Inventory
 *  computes the delta itself.
 *
 *  Returns { success, unmapped, message } — unmapped SKUs are
 *  reported but never block the shipment save itself. */
function syncShipmentInventory_(shipmentId, boxes, date, employee, platform, city, poNumber, skuRowsOverride) {
  const { qtyMap, unmapped } = buildInventoryQtyMap_(boxes, skuRowsOverride);
  const comment = buildShipmentComment_(platform, city, poNumber);
  let invResult = { success: true, applied: [], skipped: [] };
  if (Object.keys(qtyMap).length || unmapped.length === 0) {
    invResult = callInventoryWebApp_({ action: "sync", shipmentId, items: qtyMap, date, employee, comment });
  }
  return {
    success: invResult.success !== false,
    unmapped: unmapped,
    skippedByInventory: invResult.skipped || [],
    message: invResult.success === false ? invResult.error : ""
  };
}

/** Fully reverses a shipment's inventory impact (used on delete). */
function reverseShipmentInventory_(shipmentId, date, employee, platform, city, poNumber) {
  const comment = buildShipmentComment_(platform, city, poNumber, "Shipment Deleted");
  return callInventoryWebApp_({ action: "reverse", shipmentId, date, employee, comment });
}

// ── SUBMIT SHIPMENT ───────────────────────────────────────────
function submitShipment(payload) {
  maint_();
  /*
  payload = {
    employee, platform, poNumber, date, city,
    boxes: [
      { boxNumber, items: [{ sku, upc, qty, weightPerUnit }] }
    ]
  }
  */
  try {
    const dupCheck = findDuplicateShipmentField_(payload.poNumber, payload.invoiceNumber, null);
    if (dupCheck.poDuplicate) {
      return { success: false, message: "PO Number \"" + payload.poNumber + "\" is already used by another shipment. Please use a unique PO Number." };
    }
    if (dupCheck.invoiceDuplicate) {
      return { success: false, message: "Invoice Number \"" + payload.invoiceNumber + "\" is already used by another shipment. Please use a unique Invoice Number." };
    }

    // PO-driven platforms only (Blinkit, Zepto): validate against the PO's
    // remaining balance and update its SHIPPED_QTY/STATUS — this is the
    // ONLY place a PO's line items ever transition to FULFILLED (and so
    // the only place a fully-used PO ever automatically drops out of its
    // "open POs" dropdown list). Runs BEFORE anything is persisted, so an
    // over-limit submission is rejected outright rather than saved and
    // silently left unreflected in the PO sheet.
    // PERFORMANCE: SKU_MASTER is read ONCE here and shared with both
    // validateAndUpdatePoShipped_ and syncShipmentInventory_ below,
    // instead of each independently re-reading the whole sheet.
    const sharedSkuRows = getSkuData();

    const submitPlatform = (payload.platform || "").toString().trim().toLowerCase();
    if (poPlatformConfig_(submitPlatform) && payload.poNumber) {
      const poUpdate = validateAndUpdatePoShipped_(submitPlatform, payload.poNumber, payload.boxes, null, false, sharedSkuRows);
      if (!poUpdate.success) {
        return { success: false, message: poUpdate.errors.join(" ") };
      }
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    let logSheet = ss.getSheetByName(SHEET_LOG);
    if (!logSheet) {
      logSheet = ss.insertSheet(SHEET_LOG);
      logSheet.appendRow([
        "TIMESTAMP","EMPLOYEE","PLATFORM","PO NUMBER","DATE","CITY",
        "BOX NO","SKU","UPC","QTY","NET WEIGHT (kg)","BOX WEIGHT (kg)","TOTAL WEIGHT (kg)"
      ]);
    }

    const ts = new Date();
    const BOX_WEIGHT = 1; // 1 kg per box

    // PERFORMANCE: build every row in memory first, then write them all
    // in ONE call instead of one appendRow() round-trip per item/box —
    // a 5-box, 2-item shipment used to mean 15 separate API calls here.
    const logRows = [];
    for (const box of payload.boxes) {
      let boxNetWeight = 0;
      for (const item of box.items) {
        const netW = parseFloat(item.weightPerUnit) * parseInt(item.qty);
        boxNetWeight += netW;
        logRows.push([
          ts,
          payload.employee,
          payload.platform,
          payload.poNumber,
          payload.date,
          payload.city,
          box.boxNumber,
          item.sku,
          item.upc,
          item.qty,
          netW.toFixed(3),
          "",
          ""
        ]);
      }
      // Summary row per box (box weight + grand total for that box)
      logRows.push([
        ts, payload.employee, payload.platform, payload.poNumber, payload.date, payload.city,
        box.boxNumber + " TOTAL", "", "", "",
        boxNetWeight.toFixed(3),
        BOX_WEIGHT,
        (boxNetWeight + BOX_WEIGHT).toFixed(3)
      ]);
    }
    if (logRows.length) {
      logSheet.getRange(logSheet.getLastRow() + 1, 1, logRows.length, logRows[0].length).setValues(logRows);
    }

    // NOTE: Box Details / Label HTML are generated entirely client-side
    // (the browser already has generateBoxDetailsHtml/generateLabelHtml
    // and calls them itself) — generating them again here would be pure
    // wasted server CPU on every submission, so we don't.

    // Persist the structured record so every employee can view it later,
    // across logins/devices, including after the invoice number is added.
    const saveRes = saveShipment({
      employee: payload.employee,
      role: payload.role,
      platform: payload.platform,
      poNumber: payload.poNumber,
      invoiceNumber: payload.invoiceNumber || "",
      date: payload.date,
      city: payload.city,
      boxes: payload.boxes
    });
    if (!saveRes.success) {
      return { success: false, message: "Saved log but failed to store shipment record: " + saveRes.message };
    }

    // Push the deduction into Travalate Inventory. This never blocks
    // or rolls back the shipment save — the PO record is the source
    // of truth; if Inventory is unreachable we surface a warning so
    // it can be retried (e.g. by re-saving the shipment from Admin).
    const invSync = syncShipmentInventory_(saveRes.id, payload.boxes, payload.date, payload.employee, payload.platform, payload.city, payload.poNumber, sharedSkuRows);
    const inventoryWarning = !invSync.success
      ? "Inventory sync failed: " + invSync.message
      : invSync.unmapped.length
        ? "Not deducted from Inventory (no SKU mapping): " + invSync.unmapped.join(", ")
        : "";

    // Zepto and Swiggy: silently create a lightweight background invoice
    // record — same RO_INVOICES mechanism Blinkit's RO Invoice feature
    // uses, and the SAME "BLINKIT-SALE" Tally mapping template, just
    // never exposed as a UI feature for either (no Create/Edit RO
    // Invoice buttons, no PDF). It exists purely so the Shipments tab's
    // Tally Excel button has something to read. Uses today's date and
    // the PO Number as its own R.O. Number (mirroring
    // autoCreateRoInvoice_'s existing Blinkit defaults) — invoice number
    // is prefixed "ZI-" (Zepto) or "SW-" (Swiggy) so neither can ever
    // collide with Blinkit's own "SI/2026-27/…" numbering, or with each
    // other. Never blocks or warns on the shipment response if it can't
    // be created (e.g. unmapped SKUs) — Tally Excel just won't be
    // available for that one shipment until the SKU mapping is fixed,
    // same as Blinkit's existing silent-no-op behavior for
    // autoCreateRoInvoice_.
    if (submitPlatform === 'zepto') {
      autoCreateRoInvoice_(saveRes.id, 'ZI-' + (payload.poNumber || '').toString().trim(), payload.employee);
    } else if (submitPlatform === 'swiggy') {
      autoCreateRoInvoice_(saveRes.id, 'SW-' + (payload.poNumber || '').toString().trim(), payload.employee);
    }

    return { success: true, id: saveRes.id, ts: saveRes.ts, inventoryWarning };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ── STRUCTURED SHIPMENT STORAGE ────────────────────────────────
// Columns: ID | TIMESTAMP | EMPLOYEE | ROLE | PLATFORM | PO_NUMBER |
//          INVOICE_NUMBER | DATE | CITY | BOXES_JSON | DELETED | EDITED_TS |
//          ADJUSTMENTS_JSON
const SHIP_COLS = {
  ID: 1, TIMESTAMP: 2, EMPLOYEE: 3, ROLE: 4, PLATFORM: 5, PO_NUMBER: 6,
  INVOICE_NUMBER: 7, DATE: 8, CITY: 9, BOXES_JSON: 10, DELETED: 11, EDITED_TS: 12,
  ADJUSTMENTS_JSON: 13,
  DISPATCH_DATE: 14 // the day the shipment actually left (🚚 Dispatch Date button); the Blinkit Planner's shipped day
};

function ensureShipmentsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_SHIPMENTS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_SHIPMENTS);
    sheet.appendRow([
      "ID","TIMESTAMP","EMPLOYEE","ROLE","PLATFORM","PO_NUMBER",
      "INVOICE_NUMBER","DATE","CITY","BOXES_JSON","DELETED","EDITED_TS","ADJUSTMENTS_JSON"
    ]);
  } else if (sheet.getLastColumn() < SHIP_COLS.ADJUSTMENTS_JSON) {
    // Migration for sheets created before the Adjustment feature existed —
    // just backfill the missing header; existing rows simply read as
    // "no adjustments yet" (blank) until they get their first one.
    sheet.getRange(1, SHIP_COLS.ADJUSTMENTS_JSON).setValue("ADJUSTMENTS_JSON");
  }
  if (sheet.getLastColumn() < SHIP_COLS.DISPATCH_DATE) {
    // Dispatch Date feature: header backfilled; existing rows read as "no dispatch date yet".
    if (sheet.getMaxColumns() < SHIP_COLS.DISPATCH_DATE) sheet.insertColumnsAfter(sheet.getMaxColumns(), SHIP_COLS.DISPATCH_DATE - sheet.getMaxColumns());
    sheet.getRange(1, SHIP_COLS.DISPATCH_DATE).setValue("DISPATCH_DATE");
  }
  return sheet;
}

/** 🚚 Dispatch Date: the day a shipment actually left. ymd = 'yyyy-mm-dd', or '' to clear it. The Blinkit Planner
 *  counts an RO as shipped on this day (for shipments entered from 26-11-2026 on), not on the shipment's DATE. */
function setShipmentDispatchDate(id, ymd, employee) {
  maint_();
  const v = String(ymd || '').trim();
  if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return { success: false, message: 'Pick a date.' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = ensureShipmentsSheet_();
    const ids = sheet.getRange(2, SHIP_COLS.ID, Math.max(1, sheet.getLastRow() - 1), 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      if (String(ids[i][0]) !== String(id)) continue;
      const cell = sheet.getRange(i + 2, SHIP_COLS.DISPATCH_DATE);
      if (v) { const p = v.split('-'); cell.setValue(new Date(+p[0], +p[1] - 1, +p[2])).setNumberFormat('yyyy-mm-dd'); }
      else cell.clearContent();
      return { success: true, dispatchDate: v, by: String(employee || '') };
    }
    return { success: false, message: 'Shipment not found.' };
  } finally { lock.releaseLock(); }
}

/** Parses a shipment row's ADJUSTMENTS_JSON into an array of
 *  { sku, itemCode, qty, employee, ts } entries — each entry is one
 *  Adjustment Block submission's line for one SKU. Multiple entries can
 *  exist for the same SKU if it was adjusted more than once; callers
 *  that need a per-SKU total should sum them. Never throws — returns
 *  [] for blank/invalid JSON (e.g. rows saved before this feature). */
function parseShipmentAdjustments_(rawJson) {
  if (!rawJson) return [];
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) { return []; }
}

/** Sums adjustment quantities per SKU from a parsed adjustments array. */
function sumAdjustmentsBySku_(adjustments) {
  const map = {};
  (adjustments || []).forEach(a => {
    const key = String(a.sku || "").trim().toUpperCase();
    if (!key) return;
    map[key] = (map[key] || 0) + (parseInt(a.qty, 10) || 0);
  });
  return map;
}

/** Sums the ORIGINAL (pre-adjustment) packed quantity per SKU from a
 *  shipment's boxes — i.e. exactly what getPackedQtyMapForShipment_
 *  computes client-side, mirrored here server-side for validation. */
function sumPackedBySkuFromBoxes_(boxes) {
  const map = {};
  (boxes || []).forEach(box => {
    (box.items || []).forEach(item => {
      const key = String(item.sku || "").trim().toUpperCase();
      if (!key) return;
      map[key] = (map[key] || 0) + (parseInt(item.qty, 10) || 0);
    });
  });
  return map;
}

/** THE ADJUSTMENT BLOCK — Blinkit, Zepto, and Swiggy (any PO-driven
 *  platform; see poPlatformConfig_ — Amazon has no PO/Balance concept
 *  to adjust against, so it's excluded). Lets an employee record that
 *  fewer units of a SKU actually went out than what was originally
 *  packed/invoiced for this shipment (e.g. a shortage discovered after
 *  the RO Invoice was already generated). Deliberately does NOT touch
 *  BOXES_JSON — the RO Invoice, Tally Excel export, and the PO's own
 *  Remaining-balance tracking all read straight from BOXES_JSON (or the
 *  PO_MASTER sheet, which this never writes to either), so none of them
 *  are affected. The adjustment is purely an additional ledger, visible
 *  only in the Balance popup's "Short" column, and pushed back to
 *  Travalate Inventory as a stock-in so the warehouse's on-hand count
 *  reflects reality again.
 *
 *  adjustments: [{ sku, itemCode, reduceBy }, ...] — reduceBy must be a
 *  positive integer no greater than what's still reducible for that SKU
 *  (originally packed, minus whatever was already adjusted before this
 *  submission). All-or-nothing: if ANY line fails validation, NOTHING
 *  is saved and no Inventory call is made.
 *
 *  Admins only: a line may instead carry increaseBy, which takes back
 *  (part of) an earlier reduction for that SKU — at most what is
 *  currently reduced, so the SKU never goes above what was packed. It is
 *  saved as an entry with a NEGATIVE qty, so every per-SKU sum of the
 *  ledger (Balance "Short", GRN check, delete reversal, edit check)
 *  nets out by itself, and the units are taken out of Travalate
 *  Inventory again ("reverseAdjustment", the stock-out counterpart of
 *  the stock-in the reduction made). A line cannot have both. */
function adjustShipmentQuantities(shipmentId, adjustments, requesterName, requesterRole) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_ADJUST")) {
      return { success: false, message: "You do not have permission to adjust shipments." };
    }
    if (!Array.isArray(adjustments) || !adjustments.length) {
      return { success: false, message: "No adjustment lines were submitted." };
    }
    const sheet = ensureShipmentsSheet_();
    const data = sheet.getDataRange().getValues();
    let rowIdx = -1;
    for (let i = 1; i < data.length; i++) {
      if (data[i][SHIP_COLS.ID - 1] === shipmentId) { rowIdx = i; break; }
    }
    if (rowIdx === -1) return { success: false, message: "Shipment not found." };
    const row = data[rowIdx];
    if ((row[SHIP_COLS.DELETED - 1] || "") === true || row[SHIP_COLS.DELETED - 1] === "TRUE") {
      return { success: false, message: "This shipment has been deleted." };
    }
    const platform = (row[SHIP_COLS.PLATFORM - 1] || "").toString().trim().toLowerCase();
    if (!poPlatformConfig_(platform)) {
      return { success: false, message: "The Adjustment Block is only available for Blinkit, Zepto, and Swiggy shipments." };
    }

    let boxes = [];
    try { boxes = JSON.parse(row[SHIP_COLS.BOXES_JSON - 1] || "[]"); } catch (e) { boxes = []; }
    const packedBySku = sumPackedBySkuFromBoxes_(boxes);
    const existingAdjustments = parseShipmentAdjustments_(row[SHIP_COLS.ADJUSTMENTS_JSON - 1]);
    const alreadyAdjustedBySku = sumAdjustmentsBySku_(existingAdjustments);

    // ── Validate every line BEFORE saving anything (all-or-nothing) ──
    const newEntries = [];
    const increaseEntries = [];
    let requesterIsAdmin = null; // resolved from EMPLOYEES only if a line asks to increase
    for (const line of adjustments) {
      const skuKey = String(line.sku || "").trim().toUpperCase();
      const reduceBy = parseInt(line.reduceBy, 10) || 0;
      const increaseBy = parseInt(line.increaseBy, 10) || 0;
      if (!skuKey) return { success: false, message: "An adjustment line is missing its SKU." };
      if (reduceBy > 0 && increaseBy > 0) {
        return { success: false, message: skuKey + ": enter either Reduce By or Increase By, not both." };
      }
      if (increaseBy > 0) {
        if (requesterIsAdmin === null) requesterIsAdmin = isRequesterAdmin_(requesterName);
        if (!requesterIsAdmin) return { success: false, message: "Only admins can increase an adjusted quantity." };
        const reducedNow = alreadyAdjustedBySku[skuKey] || 0;
        if (increaseBy > reducedNow) {
          return {
            success: false,
            message: skuKey + ": cannot increase by " + increaseBy + " — only " + reducedNow + " is currently reduced (it cannot go above the " + (packedBySku[skuKey] || 0) + " packed)."
          };
        }
        const entry = {
          sku: line.sku,
          itemCode: line.itemCode || "",
          qty: -increaseBy,
          employee: requesterName || "",
          ts: new Date().toISOString()
        };
        newEntries.push(entry);
        increaseEntries.push(entry);
        continue;
      }
      if (reduceBy <= 0) continue; // zero/blank lines are simply skipped, not errors
      const packed = packedBySku[skuKey] || 0;
      const alreadyAdjusted = alreadyAdjustedBySku[skuKey] || 0;
      const available = packed - alreadyAdjusted;
      if (reduceBy > available) {
        return {
          success: false,
          message: skuKey + ": cannot reduce by " + reduceBy + " — only " + available + " available to adjust (packed " + packed + ", already adjusted " + alreadyAdjusted + ")."
        };
      }
      newEntries.push({
        sku: line.sku,
        itemCode: line.itemCode || "",
        qty: reduceBy,
        employee: requesterName || "",
        ts: new Date().toISOString()
      });
    }
    if (!newEntries.length) {
      return { success: false, message: "Enter at least one quantity to change." };
    }

    // ── Save ──
    const updatedAdjustments = existingAdjustments.concat(newEntries);
    sheet.getRange(rowIdx + 1, SHIP_COLS.ADJUSTMENTS_JSON).setValue(JSON.stringify(updatedAdjustments));

    // ── Push the shortage back into Travalate Inventory as a stock-IN,
    //    so the warehouse's on-hand count reflects what actually shipped.
    //    This is intentionally NOT the same "sync" action used for the
    //    original deduction (that action diffs against this shipment's
    //    own last-synced total, and re-running it here would risk the
    //    NEXT real edit re-deducting this same adjustment). It's a
    //    standalone additive stock-in call instead. ──
    const comment = buildShipmentComment_(
      row[SHIP_COLS.PLATFORM - 1], row[SHIP_COLS.CITY - 1], row[SHIP_COLS.PO_NUMBER - 1]
    );
    const warnings = [];
    const reduceEntries = newEntries.filter(e => e.qty > 0);
    if (reduceEntries.length) {
      const invSync = pushAdjustmentToInventory_(shipmentId, reduceEntries, requesterName, comment);
      if (!invSync.success) warnings.push("Inventory sync failed: " + invSync.message);
    }
    if (increaseEntries.length) {
      const increasedBySku = {};
      increaseEntries.forEach(e => {
        const k = String(e.sku || "").trim().toUpperCase();
        increasedBySku[k] = (increasedBySku[k] || 0) - e.qty;
      });
      const incComment = buildShipmentComment_(
        row[SHIP_COLS.PLATFORM - 1], row[SHIP_COLS.CITY - 1], row[SHIP_COLS.PO_NUMBER - 1], "Adjustment Increased"
      );
      const invRev = reverseAdjustmentFromInventory_(shipmentId, increasedBySku, requesterName, incComment);
      if (!invRev.success) warnings.push("Inventory sync failed: " + invRev.message);
    }

    return {
      success: true,
      applied: newEntries,
      inventoryWarning: warnings.join(" ")
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Standalone additive stock-IN push for the Adjustment Block — resolves
 *  each adjusted SKU to its Travalate Inventory SKU (same mapping
 *  buildInventoryQtyMap_ uses) and sends a positive quantity meaning
 *  "add this many units back."
 *
 *  ⚠️ REQUIRES a corresponding handler on the Travalate Inventory side:
 *  action "adjustmentIn" isn't the same as the existing "sync"/"reverse"
 *  actions Inventory already supports, so this needs a small addition
 *  over there — a simple stock-IN by the given amount per SKU, logging
 *  a cell comment in Inventory's existing manual-entry style (it already
 *  knows how to render "{date} {time} | {employee} | +{qty} (In) |
 *  {comment}" for other +qty/In movements, so this should just be
 *  the same formatting path fed a new source). */
function pushAdjustmentToInventory_(shipmentId, entries, employee, comment) {
  const skuRows = getSkuData();
  const mapBySku = {};
  skuRows.forEach(r => {
    if (r.sku)       mapBySku[String(r.sku).trim().toUpperCase()]       = r.inventorySku;
    if (r.amazonSku) mapBySku[String(r.amazonSku).trim().toUpperCase()] = r.inventorySku;
  });
  const qtyMap = {};
  const unmapped = [];
  entries.forEach(e => {
    const skuKey = String(e.sku).trim().toUpperCase();
    const inventorySku = (mapBySku[skuKey] || "").trim();
    if (!inventorySku) { if (unmapped.indexOf(e.sku) === -1) unmapped.push(e.sku); return; }
    const key = inventorySku.toUpperCase();
    qtyMap[key] = (qtyMap[key] || 0) + (parseInt(e.qty, 10) || 0);
  });
  if (!Object.keys(qtyMap).length) {
    return { success: unmapped.length === 0, message: unmapped.length ? "No Inventory mapping for: " + unmapped.join(", ") : "" };
  }
  const today = new Date().toISOString().split("T")[0];
  const result = callInventoryWebApp_({
    action: "adjustmentIn",
    shipmentId: shipmentId,
    items: qtyMap,
    date: today,
    employee: employee || "",
    comment: comment
  });
  return {
    success: result.success !== false,
    message: result.success === false ? result.error : (unmapped.length ? "No Inventory mapping for: " + unmapped.join(", ") : "")
  };
}

/** Compensating counterpart to pushAdjustmentToInventory_ — called on
 *  shipment delete for whatever this shipment already had returned
 *  via the Adjustment Block, so that quantity isn't credited to stock
 *  a second time by the full reversal in deleteShipmentRecord. The
 *  adjustment's own stock-IN (pushAdjustmentToInventory_) deliberately
 *  never touched Inventory's sync ledger, so the full reversal has no
 *  way to know about it on its own — see
 *  reverseShipmentAdjustmentFromInventory on the Inventory side for
 *  the full explanation. */
function reverseAdjustmentFromInventory_(shipmentId, adjustedBySku, employee, comment) {
  const skuRows = getSkuData();
  const mapBySku = {};
  skuRows.forEach(r => {
    if (r.sku)       mapBySku[String(r.sku).trim().toUpperCase()]       = r.inventorySku;
    if (r.amazonSku) mapBySku[String(r.amazonSku).trim().toUpperCase()] = r.inventorySku;
  });
  const qtyMap = {};
  const unmapped = [];
  Object.keys(adjustedBySku || {}).forEach(skuKey => {
    const inventorySku = (mapBySku[skuKey] || "").trim();
    if (!inventorySku) { if (unmapped.indexOf(skuKey) === -1) unmapped.push(skuKey); return; }
    const key = inventorySku.toUpperCase();
    qtyMap[key] = (qtyMap[key] || 0) + (parseInt(adjustedBySku[skuKey], 10) || 0);
  });
  if (!Object.keys(qtyMap).length) {
    return { success: unmapped.length === 0, message: unmapped.length ? "No Inventory mapping for: " + unmapped.join(", ") : "" };
  }
  const today = new Date().toISOString().split("T")[0];
  const result = callInventoryWebApp_({
    action: "reverseAdjustment",
    shipmentId: shipmentId,
    items: qtyMap,
    date: today,
    employee: employee || "",
    comment: comment
  });
  return {
    success: result.success !== false,
    message: result.success === false ? result.error : (unmapped.length ? "No Inventory mapping for: " + unmapped.join(", ") : "")
  };
}

// ════════════════════════════════════════════════════════════════
//  BLINKIT WAREHOUSES
//  Each warehouse also carries its own Consignee + Billed-To details,
//  since these always depend on which warehouse a shipment goes to —
//  NOT a single global value (unlike Seller details, which stay the
//  same regardless of warehouse and live in RO_SETTINGS instead).
// ════════════════════════════════════════════════════════════════
function ensureWarehousesSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_WAREHOUSES);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_WAREHOUSES);
    sheet.appendRow([
      "NAME", "ADDRESS", "GST_NUMBER",
      "CONSIGNEE_NAME", "CONSIGNEE_GST", "CONSIGNEE_ADDRESS",
      "BILLED_TO_NAME", "BILLED_TO_ADDRESS", "STATE", "ADDRESS_TYPE", "PINCODE",
      "PLATFORMS", "CODE", "WHATSAPP_NUMBER"
    ]);
  } else {
    // Migration: older sheets predate the STATE column (9th), the
    // ADDRESS_TYPE column (10th), the PINCODE column (11th, used by
    // the Tally Excel export's "Address Type" / "Buyer/Supplier -
    // Pincode" columns), the PLATFORMS column (12th, a comma-
    // separated list e.g. "BLINKIT,ZEPTO" — which platform(s) this
    // warehouse should appear under in the New Shipment / PO Upload /
    // Edit Shipment warehouse dropdowns; blank means "show for every
    // platform", so pre-existing warehouses keep working exactly as
    // before until someone explicitly tags them), the CODE column
    // (13th — a short unique warehouse code, e.g. "CHE1", used to tell
    // apart warehouses that legitimately share the same NAME, mainly
    // seen on Swiggy. When CODE is set, "NAME (CODE)" becomes the
    // effective identifier shown/selected everywhere and stored as a
    // shipment's City / a PO's Warehouse value — see getWarehouseByName_
    // for how both the bare and composite forms are matched), and the
    // WHATSAPP_NUMBER column (14th — formerly an optional saved contact
    // number for the Snapshot tab's WhatsApp Share feature, which has
    // since been removed entirely; this column is no longer read or
    // written anywhere and is kept only so existing sheets/column
    // positions aren't disturbed for anyone with data already in it).
    // Add any missing headers so existing warehouses keep working;
    // existing rows simply have a blank value for any newly-added
    // column until edited.
    const lastCol = Math.max(14, sheet.getLastColumn());
    const header = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    const expected = ["NAME","ADDRESS","GST_NUMBER","CONSIGNEE_NAME","CONSIGNEE_GST","CONSIGNEE_ADDRESS","BILLED_TO_NAME","BILLED_TO_ADDRESS","STATE","ADDRESS_TYPE","PINCODE","PLATFORMS","CODE","WHATSAPP_NUMBER"];
    expected.forEach((name, idx) => {
      if ((header[idx] || "").toString().trim().toUpperCase() !== name) {
        sheet.getRange(1, idx + 1).setValue(name);
      }
    });
  }
  return sheet;
}

/** The identifier actually used everywhere a warehouse is selected or
 *  referenced (dropdown option value/label, a shipment's City, a PO's
 *  Warehouse value) — plain NAME when there's no Code, or "NAME (CODE)"
 *  when there is, so warehouses sharing a NAME stay distinguishable and
 *  selectable as genuinely different entities. */
function warehouseDisplayKey_(w) {
  return w.code ? (w.name + " (" + w.code + ")") : w.name;
}

/** Returns every saved Blinkit warehouse, for the City dropdown AND
 *  for looking up Consignee/Billed-To details when generating an RO
 *  Invoice. */
function getBlinkitWarehouses() {
  maint_();
  const sheet = ensureWarehousesSheet_();
  const data = sheet.getDataRange().getValues();
  return data.slice(1)
    .filter(r => r[0])
    .map(r => ({
      name: (r[0]||"").toString().trim(),
      address: (r[1]||"").toString().trim(),
      gst: (r[2]||"").toString().trim(),
      consigneeName: (r[3]||"").toString().trim(),
      consigneeGst: (r[4]||"").toString().trim(),
      consigneeAddress: (r[5]||"").toString().trim(),
      billedToName: (r[6]||"").toString().trim(),
      billedToAddress: (r[7]||"").toString().trim(),
      state: (r[8]||"").toString().trim(),
      addressType: (r[9]||"").toString().trim(),
      pincode: (r[10]||"").toString().trim(),
      // Comma-separated list of platforms this warehouse is mapped to
      // (e.g. ["BLINKIT","ZEPTO"]) — blank/empty means "every platform"
      // for backward compatibility with warehouses saved before this
      // column existed. Client-side dropdowns filter on this.
      platforms: (r[11]||"").toString().split(",").map(s => s.trim().toUpperCase()).filter(Boolean),
      // Short code disambiguating warehouses that share the same NAME
      // (mainly a Swiggy thing) — see warehouseDisplayKey_.
      code: (r[12]||"").toString().trim()
    }));
}

/** Looks up a single warehouse — used when generating an RO Invoice to
 *  pull that shipment's Consignee/Billed-To details from whichever
 *  warehouse its City value matches, and when validating a PO upload's
 *  chosen warehouse exists.
 *
 *  Matches (case-insensitive) against EITHER a warehouse's composite
 *  "NAME (CODE)" key OR its bare NAME, in that order. The composite
 *  match handles every current dropdown selection once a warehouse has
 *  a Code; the bare-NAME fallback keeps every shipment/PO created
 *  BEFORE a Code was ever added to a warehouse resolving correctly —
 *  adding a Code to an existing warehouse later never orphans anything
 *  that already referenced it by its old bare name. */
function getWarehouseByName_(name) {
  const nameTrim = (name || "").toString().trim().toLowerCase();
  if (!nameTrim) return null;
  const all = getBlinkitWarehouses();
  return all.find(w => warehouseDisplayKey_(w).toLowerCase() === nameTrim)
      || all.find(w => w.name.toLowerCase() === nameTrim)
      || null;
}

/** Adds a new Blinkit warehouse, including its Consignee/Billed-To
 *  details and State (used to decide CGST+SGST vs IGST on RO Invoices).
 *
 *  `extra` (optional) = { addressType, pincode, platforms, code } —
 *  addressType is a short free-text label used only in the Tally Excel
 *  export's "Address Type" column (e.g. a short address/pincode
 *  summary); pincode is the warehouse's own PIN code, used in the Tally
 *  Excel export's "Buyer/Supplier - Pincode" column. platforms is an
 *  array of platform keys (e.g. ["blinkit","zepto"]) this warehouse is
 *  mapped to — required, at least one — so the New Shipment / PO
 *  Upload / Edit Shipment warehouse dropdowns only show it under the
 *  platform(s) it actually applies to. addressType/pincode/code stay
 *  optional — left blank if not supplied.
 *
 *  Duplicate handling: a Code, if given, must be globally unique across
 *  every warehouse (case-insensitive) — it's what disambiguates
 *  warehouses that legitimately share the same NAME (seen on Swiggy).
 *  If a Code IS given, the NAME is allowed to repeat (the Code makes it
 *  a distinct, separately-selectable warehouse — see
 *  warehouseDisplayKey_). If NO Code is given, NAME must be unique on
 *  its own, exactly as before this feature existed, so the simple
 *  single-warehouse-per-name case needs no extra steps. */
function addBlinkitWarehouse(name, address, gst, consignee, state, extra, requesterName, requesterRole) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "WAREHOUSES")) {
      return { success: false, message: "You do not have permission to add warehouses." };
    }
    const nameTrim = (name || "").toString().trim();
    if (!nameTrim) return { success: false, message: "Warehouse name is required." };
    const c = consignee || {};
    const x = extra || {};
    const stateTrim = (state || "").toString().trim();
    const platforms = Array.isArray(x.platforms) ? x.platforms.map(p => (p||"").toString().trim().toUpperCase()).filter(Boolean) : [];
    const codeTrim = (x.code || "").toString().trim();
    // All fields are mandatory. Consignee/Billed-To values are derived
    // on the client from the four typed fields, so if any is blank here
    // it means a required field was left empty.
    if (!(address || "").toString().trim() ||
        !(gst || "").toString().trim() ||
        !(c.consigneeName || "").toString().trim() ||
        !stateTrim) {
      return { success: false, message: "All fields are required." };
    }
    if (!platforms.length) return { success: false, message: "Select at least one platform this warehouse applies to." };
    const sheet = ensureWarehousesSheet_();
    const data = sheet.getDataRange().getValues();
    if (codeTrim) {
      const codeExists = data.slice(1).some(r => (r[12]||"").toString().trim().toLowerCase() === codeTrim.toLowerCase());
      if (codeExists) return { success: false, message: "A warehouse with Code \"" + codeTrim + "\" already exists." };
    } else {
      const nameExists = data.slice(1).some(r => (r[0]||"").toString().trim().toLowerCase() === nameTrim.toLowerCase());
      if (nameExists) return { success: false, message: "A warehouse named \"" + nameTrim + "\" already exists. If this is a different warehouse that legitimately shares this name, give it a Code to tell them apart." };
    }
    sheet.appendRow([
      nameTrim, (address||"").toString().trim(), (gst||"").toString().trim(),
      (c.consigneeName||"").toString().trim(), (c.consigneeGst||"").toString().trim(), (c.consigneeAddress||"").toString().trim(),
      (c.billedToName||"").toString().trim(), (c.billedToAddress||"").toString().trim(), stateTrim,
      (x.addressType||"").toString().trim(), (x.pincode||"").toString().trim(),
      platforms.join(","), codeTrim, ""
    ]);
    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Index in `data` (the sheet's values, header first) of the warehouse
 *  being edited, or -1 if there is none or it can't be told which.
 *  Pages from before originalCode existed don't send it: for those, only
 *  a NAME used once, or an unchanged Code, identifies the row. */
function findWarehouseRow_(data, name, fields) {
  const norm = v => (v || "").toString().trim().toLowerCase();
  const sameName = data.map((r, i) => i).filter(i => i > 0 && norm(data[i][0]) === norm(name));
  const withCode = code => sameName.filter(i => norm(data[i][12]) === norm(code));
  let hits;
  if (fields.originalCode !== undefined) hits = withCode(fields.originalCode);
  else if (sameName.length > 1 && norm(fields.code)) hits = withCode(fields.code);
  else hits = sameName;
  return hits.length === 1 ? hits[0] : -1;
}

/** Updates an existing warehouse's details (including Consignee/
 *  Billed-To, State, Address Type, Pincode, Platforms, and Code) by
 *  name. Used if these need correcting after the fact — including
 *  attaching a Code to a warehouse that was created before this feature
 *  existed, which is always safe: NAME itself is never touched here, so
 *  every shipment/PO that already referenced this warehouse by its old
 *  bare name keeps resolving correctly (see getWarehouseByName_'s
 *  bare-NAME fallback).
 *
 *  Several warehouses can share a NAME, so the row is found by NAME plus
 *  fields.originalCode (the Code it had when the form was opened, "" if
 *  none). See findWarehouseRow_. */
function updateBlinkitWarehouse(name, fields, requesterName, requesterRole) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "WAREHOUSES")) {
      return { success: false, message: "You do not have permission to edit warehouses." };
    }
    const nameTrim = (name || "").toString().trim();
    if (!nameTrim) return { success: false, message: "Warehouse name is required." };
    if (fields.platforms !== undefined) {
      const platforms = Array.isArray(fields.platforms) ? fields.platforms.map(p => (p||"").toString().trim().toUpperCase()).filter(Boolean) : [];
      if (!platforms.length) return { success: false, message: "Select at least one platform this warehouse applies to." };
    }
    const sheet = ensureWarehousesSheet_();
    const data = sheet.getDataRange().getValues();
    const i = findWarehouseRow_(data, nameTrim, fields);
    if (i > 0) {
      const row = i + 1;
      if (fields.code !== undefined) {
        const codeTrim = (fields.code || "").toString().trim();
        // Without a Code, two warehouses of the same NAME can't be told apart.
        if (!codeTrim && (data[i][12]||"").toString().trim() && data.some((r, ri) => ri > 0 && ri !== i &&
            (r[0]||"").toString().trim().toLowerCase() === nameTrim.toLowerCase() && !(r[12]||"").toString().trim())) {
          return { success: false, message: "Another warehouse named \"" + nameTrim + "\" has no Code, so this one needs to keep a Code." };
        }
        if (codeTrim) {
          const codeExists = data.some((r, ri) => ri !== i && (r[12]||"").toString().trim().toLowerCase() === codeTrim.toLowerCase());
          if (codeExists) return { success: false, message: "A warehouse with Code \"" + codeTrim + "\" already exists." };
        }
      }
      if (fields.address           !== undefined) sheet.getRange(row, 2).setValue(fields.address);
      if (fields.gst               !== undefined) sheet.getRange(row, 3).setValue(fields.gst);
      if (fields.consigneeName     !== undefined) sheet.getRange(row, 4).setValue(fields.consigneeName);
      if (fields.consigneeGst      !== undefined) sheet.getRange(row, 5).setValue(fields.consigneeGst);
      if (fields.consigneeAddress  !== undefined) sheet.getRange(row, 6).setValue(fields.consigneeAddress);
      if (fields.billedToName      !== undefined) sheet.getRange(row, 7).setValue(fields.billedToName);
      if (fields.billedToAddress   !== undefined) sheet.getRange(row, 8).setValue(fields.billedToAddress);
      if (fields.state             !== undefined) sheet.getRange(row, 9).setValue(fields.state);
      if (fields.addressType       !== undefined) sheet.getRange(row, 10).setValue(fields.addressType);
      if (fields.pincode           !== undefined) sheet.getRange(row, 11).setValue(fields.pincode);
      if (fields.platforms         !== undefined) {
        const platforms = Array.isArray(fields.platforms) ? fields.platforms.map(p => (p||"").toString().trim().toUpperCase()).filter(Boolean) : [];
        sheet.getRange(row, 12).setValue(platforms.join(","));
      }
      if (fields.code               !== undefined) sheet.getRange(row, 13).setValue((fields.code||"").toString().trim());
      return { success: true };
    }
    return { success: false, message: "Could not tell which \"" + nameTrim + "\" warehouse to update, so nothing was changed. Refresh the page and try again." };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ════════════════════════════════════════════════════════════════
//  RO INVOICE — SELLER SETTINGS (one-time, admin-edit)
//  Seller details stay the same regardless of which warehouse a
//  shipment goes to, unlike Consignee/Billed-To (which live per
//  warehouse instead — see BLINKIT WAREHOUSES above).
// ════════════════════════════════════════════════════════════════
const RO_SETTINGS_FIELDS = ["SELLER_NAME", "SELLER_GST", "SELLER_ADDRESS"];

function ensureRoSettingsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_RO_SETTINGS);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_RO_SETTINGS);
    sheet.appendRow(["FIELD", "VALUE"]);
    RO_SETTINGS_FIELDS.forEach(f => sheet.appendRow([f, ""]));
    sheet.hideSheet();
  }
  return sheet;
}

/** Returns the current Seller settings as a flat object, e.g.
 *  { sellerName: "...", sellerGst: "...", sellerAddress: "..." }.
 *  Visible to everyone (read-only for non-admins, enforced
 *  client-side same as other admin-gated screens — see
 *  updateRoSettings for the actual write-side guard). */
function getRoSettings() {
  maint_();
  const sheet = ensureRoSettingsSheet_();
  const data = sheet.getDataRange().getValues();
  const map = {};
  data.slice(1).forEach(r => { map[r[0]] = r[1] || ""; });
  return {
    sellerName: map["SELLER_NAME"] || "",
    sellerGst: map["SELLER_GST"] || "",
    sellerAddress: map["SELLER_ADDRESS"] || ""
  };
}

/** Updates the Seller settings. Admin-only — verified via PIN, same
 *  pattern as other admin-gated actions elsewhere in this project
 *  (the client never trusts its own role flag for a write like this;
 *  the PIN is re-checked here). */
function updateRoSettings(adminPin, settings) {
  maint_();
  try {
    const employees = getEmployees();
    const admin = employees.find(e =>
      String(e.role || "").toLowerCase() === "admin" &&
      String(e.pin || "").trim() === String(adminPin || "").trim()
    );
    if (!admin) return { success: false, message: "Invalid admin PIN." };

    const sheet = ensureRoSettingsSheet_();
    const data = sheet.getDataRange().getValues();
    const rowByField = {};
    for (let i = 1; i < data.length; i++) rowByField[data[i][0]] = i + 1;

    const writes = {
      SELLER_NAME: settings.sellerName, SELLER_GST: settings.sellerGst, SELLER_ADDRESS: settings.sellerAddress
    };
    Object.keys(writes).forEach(field => {
      if (writes[field] === undefined) return;
      const row = rowByField[field];
      if (row) sheet.getRange(row, 2).setValue(writes[field]);
    });
    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** The "Create RO Invoice" button only appears on shipments created
 *  AFTER this feature was first deployed — never retroactively on
 *  older shipments. Rather than requiring you to pick and hard-code a
 *  date, the cutoff is captured automatically: the very first time
 *  this function runs in production, it stamps "right now" as the
 *  permanent cutoff and never changes it again. Every call after that
 *  just returns the already-stored value. */
// Fixed cutoff for RO Invoice eligibility — only shipments created on or
// after this exact moment are eligible. This used to be set dynamically
// ("the first time this code ever runs, stamp right now"), but that was
// a real bug: the cutoff only got stamped at the moment someone actually
// clicked "Create RO Invoice," which is always AFTER the shipment itself
// was created — so literally the first-ever click was guaranteed to
// fail, no matter how recently the shipment was made. A fixed, hardcoded
// timestamp avoids that timing trap entirely.
const RO_ELIGIBILITY_CUTOFF = new Date("2026-06-30T11:45:33.000Z");

function ensureRoEligibilityCutoff_() {
  return RO_ELIGIBILITY_CUTOFF;
}

// ════════════════════════════════════════════════════════════════
//  RO INVOICES — one row per shipment that has had an RO Invoice
//  created. Enforces: (1) only ONE RO Invoice per shipment, ever,
//  (2) RO Invoice Numbers are globally unique — checked against both
//  other RO Invoices AND every regular shipment's own Invoice Number,
//  since both are "an invoice number" in the same numbering universe
//  even though they're stored in different sheets.
// ════════════════════════════════════════════════════════════════
const RO_COLS = {
  SHIPMENT_ID: 1, RO_INVOICE_NUMBER: 2, RO_NUMBER: 3, INVOICE_DATE: 4,
  DELIVERY_DATE: 5, EWAY_BILL_NUMBER: 6, DELIVERY_PARTNER: 7,
  CREATED_BY: 8, CREATED_TS: 9
};

function ensureRoInvoicesSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_RO_INVOICES);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_RO_INVOICES);
    sheet.appendRow([
      "SHIPMENT_ID", "RO_INVOICE_NUMBER", "RO_NUMBER", "INVOICE_DATE",
      "DELIVERY_DATE", "EWAY_BILL_NUMBER", "DELIVERY_PARTNER",
      "CREATED_BY", "CREATED_TS"
    ]);
  }
  return sheet;
}

/** True if this shipment already has an RO Invoice (enforces "one
 *  ever" — once created, the button/flow should be treated as already
 *  used for that shipment). */
function shipmentHasRoInvoice_(shipmentId) {
  const sheet = ensureRoInvoicesSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  const ids = sheet.getRange(2, RO_COLS.SHIPMENT_ID, lastRow - 1, 1).getValues();
  return ids.some(r => r[0] === shipmentId);
}

/** Checks an RO Invoice Number for uniqueness against BOTH existing RO
 *  Invoices and every regular shipment's own Invoice Number field —
 *  these are both "invoice numbers" in the same real-world numbering
 *  space, so a collision between the two would be just as much a
 *  problem as a collision within RO Invoices alone. */
function ensureCancelledInvoicesSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_CANCELLED_INVOICES);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_CANCELLED_INVOICES);
    sheet.appendRow(["INVOICE_NUMBER", "SHIPMENT_ID", "REASON", "CANCELLED_AT", "CANCELLED_BY"]);
  }
  return sheet;
}

/** Records that an invoice number is no longer attached to the
 *  shipment it was on — either because that shipment was deleted
 *  entirely (reason "SHIPMENT_DELETED"), or because an RO Invoice edit
 *  moved that shipment onto a different number (reason
 *  "RO_INVOICE_EDITED"). Whether this actually BLOCKS the number from
 *  being reused elsewhere depends on which of those two reasons it
 *  was — see isInvoiceNumberCancelled_. No-op if the number is blank
 *  or this exact (number, reason) combination is already recorded. */
function recordCancelledInvoiceNumber_(invoiceNumber, shipmentId, reason, cancelledBy) {
  const trim = (invoiceNumber || "").toString().trim();
  if (!trim) return;
  if (isInvoiceNumberCancelled_(trim)) return; // already permanently blocked — no need to log again
  const sheet = ensureCancelledInvoicesSheet_();
  sheet.appendRow([trim, shipmentId || "", reason || "", new Date(), cancelledBy || ""]);
}

/** True if this invoice number has ever been superseded by an RO
 *  Invoice EDIT — used everywhere an invoice number's uniqueness gets
 *  checked, so a superseded number is treated exactly like one that's
 *  already in active use.
 *
 *  Deliberately does NOT block a number that was voided purely by a
 *  shipment DELETE (see the REASON column, recorded by
 *  recordCancelledInvoiceNumber_) — once the shipment that used it is
 *  gone entirely, nothing in the system still references that number,
 *  so re-issuing it is safe. This matters most for the common
 *  "created the wrong shipment, deleted it, recreated it correctly
 *  with the same PO" correction — the person naturally wants to reuse
 *  the same invoice number, not skip it forever. An EDITED number is
 *  different and stays blocked: the ORIGINAL shipment is still active,
 *  just now under a NEW number, so letting the old one be reused
 *  elsewhere risks two different documents ever sharing one number. */
function isInvoiceNumberCancelled_(invoiceNumber) {
  const trim = (invoiceNumber || "").toString().trim().toLowerCase();
  if (!trim) return false;
  const sheet = ensureCancelledInvoicesSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return false;
  const values = sheet.getRange(2, 1, lastRow - 1, 3).getValues(); // INVOICE_NUMBER, SHIPMENT_ID, REASON
  for (const r of values) {
    if ((r[0] || "").toString().trim().toLowerCase() !== trim) continue;
    const reason = (r[2] || "").toString().trim().toUpperCase();
    if (reason !== "SHIPMENT_DELETED") return true; // still permanently blocked (e.g. RO_INVOICE_EDITED)
  }
  return false; // every recorded cancellation of this number was a plain delete — safe to reuse
}

/** Admin-only: every invoice number that's STILL actually blocking reuse
 *  right now (i.e. excludes plain SHIPMENT_DELETED rows, which already
 *  don't block anything — see isInvoiceNumberCancelled_ above) so the
 *  Admin tab's list only shows numbers someone might genuinely want
 *  restored, not routine delete history. Newest first. */
function getCancelledInvoiceNumbers() {
  maint_();
  const sheet = ensureCancelledInvoicesSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, 5).getValues();
  const out = [];
  values.forEach(r => {
    const invoiceNumber = (r[0] || "").toString().trim();
    const reason = (r[2] || "").toString().trim().toUpperCase();
    if (!invoiceNumber || reason === "SHIPMENT_DELETED") return;
    out.push({
      invoiceNumber: invoiceNumber,
      shipmentId: r[1] || "",
      reason: reason,
      cancelledAt: r[3] ? toDateString_(r[3]) : "",
      cancelledBy: r[4] || ""
    });
  });
  out.reverse();
  return out;
}

/** Admin-only: removes every recorded block on this exact invoice
 *  number, freeing it up for reuse on a different shipment. Deliberately
 *  clears ALL matching rows (not just the newest), so a number blocked
 *  more than once in its history is fully unblocked, not just partially.
 *  Re-checked server-side against the live EMPLOYEES sheet — the
 *  client's claimed role is never trusted for this, same pattern as
 *  deleteShipmentRecord. */
function restoreCancelledInvoiceNumber(invoiceNumber, requesterName, requesterRole) {
  maint_();
  try {
    if (!isRequesterAdmin_(requesterName)) {
      return { success: false, message: "Only an admin can restore a cancelled invoice number." };
    }
    const trim = (invoiceNumber || "").toString().trim().toLowerCase();
    if (!trim) return { success: false, message: "Missing invoice number." };
    const sheet = ensureCancelledInvoicesSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return { success: true };
    const values = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = values.length - 1; i >= 0; i--) {
      if ((values[i][0] || "").toString().trim().toLowerCase() === trim) {
        sheet.deleteRow(i + 2);
      }
    }
    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

function findDuplicateRoInvoiceNumber_(roInvoiceNumber, excludeShipmentId) {
  const trim = (roInvoiceNumber || "").toString().trim().toLowerCase();
  if (!trim) return false;

  if (isInvoiceNumberCancelled_(roInvoiceNumber)) return true; // permanently voided — no exclusion, not even for its original shipment

  const roSheet = ensureRoInvoicesSheet_();
  const roLastRow = roSheet.getLastRow();
  if (roLastRow >= 2) {
    const rows = roSheet.getRange(2, 1, roLastRow - 1, RO_COLS.RO_INVOICE_NUMBER).getValues();
    for (const r of rows) {
      // Skip this shipment's OWN RO row — otherwise editing an RO
      // Invoice (keeping the same number) or syncing the unified number
      // would falsely flag the shipment against itself.
      if (excludeShipmentId && r[RO_COLS.SHIPMENT_ID - 1] === excludeShipmentId) continue;
      if ((r[RO_COLS.RO_INVOICE_NUMBER - 1] || "").toString().trim().toLowerCase() === trim) return true;
    }
  }

  // Also unique against SHIPMENTS' invoice numbers — but exclude this
  // shipment's own row, since the unified invoice number is stored on
  // BOTH the shipment and its RO Invoice (same value, same shipment).
  const dup = findDuplicateShipmentField_(null, roInvoiceNumber, excludeShipmentId || null);
  return !!dup.invoiceDuplicate;
}

/** Returns the RO Invoice row for a shipment, if one exists (used to
 *  show "already created" state / let the employee re-download the
 *  same PDF rather than re-enter everything). */
function getRoInvoiceForShipment(shipmentId) {
  const sheet = ensureRoInvoicesSheet_();
  const data = sheet.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (data[i][RO_COLS.SHIPMENT_ID - 1] === shipmentId) {
      const rawEway = data[i][RO_COLS.EWAY_BILL_NUMBER - 1];
      const rawDp = data[i][RO_COLS.DELIVERY_PARTNER - 1];
      return {
        roInvoiceNumber: data[i][RO_COLS.RO_INVOICE_NUMBER - 1],
        roNumber: data[i][RO_COLS.RO_NUMBER - 1],
        invoiceDate: data[i][RO_COLS.INVOICE_DATE - 1],
        deliveryDate: data[i][RO_COLS.DELIVERY_DATE - 1],
        // Always strings — Sheets stores a purely-numeric E-way Bill
        // Number cell as a number type, and every caller of this
        // function eventually feeds it into client code (.replace(),
        // string concatenation for the PDF) that assumes text.
        ewayBillNumber: (rawEway === undefined || rawEway === null) ? "" : String(rawEway),
        deliveryPartner: (rawDp === undefined || rawDp === null) ? "" : String(rawDp)
      };
    }
  }
  return null;
}

/** Core RO Invoice creation function. Validates everything, computes
 *  the full aggregated/tax-calculated row data, writes the RO_INVOICES
 *  record, and returns everything the client needs to render the PDF
 *  (so the client never has to re-derive the math itself).
 *
 *  params = {
 *    shipmentId, roInvoiceNumber, roNumber, invoiceDate, deliveryDate,
 *    ewayBillNumber, deliveryPartner, employee
 *  }
 *  All fields are REQUIRED — every one is validated below.
 */
/** RO Invoice / Tally Excel eligibility and field resolution is shared
 *  across Blinkit (full UI feature), Zepto, and Swiggy (both of which
 *  only ever reach this silently via autoCreateRoInvoice_, backing
 *  their Tally Excel export — no Create/Edit RO Invoice buttons for
 *  either). Single place mapping platform → its own SKU_MASTER
 *  item-id/landing-price column, so every caller stays generic instead
 *  of repeating a platform ternary that's easy to forget to extend when
 *  a new PO-driven platform is added. */
function roFieldsForPlatform_(platform) {
  const p = (platform || '').toString().trim().toLowerCase();
  // upcField points at the SAME getSkuData() field the UPC-adding tool
  // (addUpc) writes into for that platform — i.e. the live, current UPC
  // on file in SKU_MASTER, not whatever was snapshotted onto a box item
  // back when the shipment was first entered.
  if (p === 'zepto')  return { itemIdField: 'zeptoItemId',  landingPriceField: 'zeptoLandingPrice',  upcField: 'zepto' };
  if (p === 'swiggy') return { itemIdField: 'swiggyItemId', landingPriceField: 'swiggyLandingPrice', upcField: 'swiggy' };
  return { itemIdField: 'blinkitItemId', landingPriceField: 'blinkitLandingPrice', upcField: 'blinkit' };
}

/** Shared validation + aggregation logic used by both getRoEligibility()
 *  (a lightweight pre-check the client calls BEFORE showing the manual
 *  entry form, so unmapped SKUs are caught early) and createRoInvoice()
 *  itself (which reuses this exact same result rather than recomputing
 *  it, so the two can never disagree).
 *
 *  Returns either { success:false, ... } for any blocking condition, or
 *  { success:true, shipmentRow, agg, skuByCode } with everything the
 *  caller needs to proceed. */
function checkRoEligibility_(shipmentId, opts) {
  opts = opts || {};
  const shSheet = ensureShipmentsSheet_();
  const shData = shSheet.getDataRange().getValues();
  let shipmentRow = null;
  for (let i = 1; i < shData.length; i++) {
    if (shData[i][SHIP_COLS.ID - 1] === shipmentId) { shipmentRow = shData[i]; break; }
  }
  if (!shipmentRow) return { success: false, message: "Shipment not found." };

  const platform = String(shipmentRow[SHIP_COLS.PLATFORM - 1] || "").trim().toLowerCase();
  // Blinkit's RO Invoice is a full user-facing feature; Zepto and Swiggy
  // never expose RO Invoice/Tally Excel buttons in the UI at all — their
  // shipments only ever reach this via autoCreateRoInvoice_, called
  // silently from submitShipment purely to back the Tally Excel export.
  // All three still share this exact same eligibility/aggregation logic,
  // just keyed to each platform's own SKU_MASTER item-id column — see
  // roFieldsForPlatform_.
  const roFields = roFieldsForPlatform_(platform);
  const roItemIdField = roFields.itemIdField;
  const roLandingPriceField = roFields.landingPriceField;
  if (!poPlatformConfig_(platform)) {
    return { success: false, message: "RO Invoice is only available for Blinkit/Zepto/Swiggy shipments." };
  }

  const createdTs = shipmentRow[SHIP_COLS.TIMESTAMP - 1];
  const cutoff = ensureRoEligibilityCutoff_();
  if (!(createdTs instanceof Date) || createdTs < cutoff) {
    return { success: false, message: "This shipment was created before RO Invoice support was added, so it isn't eligible." };
  }

  // When editing an existing RO Invoice (allowExisting), skip the
  // "only one per shipment" guard — we WANT to operate on the existing one.
  if (!opts.allowExisting && shipmentHasRoInvoice_(shipmentId)) {
    return { success: false, message: "This shipment already has an RO Invoice. Only one can ever be created per shipment." };
  }

  let boxes = [];
  try { boxes = JSON.parse(shipmentRow[SHIP_COLS.BOXES_JSON - 1] || "[]"); } catch (e) { boxes = []; }
  if (!boxes.length) return { success: false, message: "This shipment has no boxes." };

  const skuRows = getSkuData();
  const skuByCode = {};
  skuRows.forEach(r => {
    if (r.sku) skuByCode[r.sku.toUpperCase()] = r;
    if (r.amazonSku) skuByCode[r.amazonSku.toUpperCase()] = r;
  });

  const agg = {};
  boxes.forEach(box => {
    (box.items || []).forEach(item => {
      const key = String(item.sku).trim().toUpperCase();
      if (!agg[key]) agg[key] = { sku: item.sku, upc: item.upc, boxNumbers: new Set(), totalQty: 0, perBoxQty: [] };
      agg[key].boxNumbers.add(box.boxNumber);
      agg[key].totalQty += (parseInt(item.qty, 10) || 0);
      agg[key].perBoxQty.push(parseInt(item.qty, 10) || 0);
    });
  });

  // Blinkit: the PO's own landing price per Item Code (from the R.O. PDF)
  // wins over SKU_MASTER's, and counts as the Landing Price mapping.
  const poRates = poLandingRates_(platform, shipmentRow[SHIP_COLS.PO_NUMBER - 1]);
  const unmapped = [];
  Object.values(agg).forEach(a => {
    const master = skuByCode[String(a.sku).trim().toUpperCase()];
    const hasPrice = master && (master[roLandingPriceField] || poRates[String(master[roItemIdField] || '').trim()]);
    if (!master || !master[roItemIdField] || !master.mrp || !master.hsn || !master.tax || !hasPrice) {
      unmapped.push(a.sku);
    }
  });
  if (unmapped.length) {
    return { success: false, unmapped: true, unmappedSkus: unmapped,
      message: "The following SKU(s) are not fully mapped for RO Invoice (Item ID / MRP / HSN / Tax / Landing Price): " + unmapped.join(", ") };
  }

  return { success: true, shipmentRow, agg, skuByCode, itemIdField: roItemIdField, landingPriceField: roLandingPriceField, upcField: roFields.upcField, poRates };
}

/** Lightweight check the client calls BEFORE showing the manual-entry
 *  form — catches "not Blinkit", "not eligible", "already has an RO
 *  Invoice", and "unmapped SKUs" early, so an employee never fills in
 *  all 6 required fields only to be blocked at the very end. */
function getRoEligibility(shipmentId) {
  maint_();
  const result = checkRoEligibility_(shipmentId);
  if (!result.success) return result;
  return { success: true };
}

/** Shared row-building + reverse tax-math logic, used by both
 *  createRoInvoice() (first creation) and redownloadRoInvoice()
 *  (regenerating an already-created invoice's PDF later) — so both
 *  always compute identical numbers from the same shipment data. */
function buildRoInvoiceRows_(agg, skuByCode, itemIdField, landingPriceField, upcField, poRates) {
  itemIdField = itemIdField || 'blinkitItemId';
  landingPriceField = landingPriceField || 'blinkitLandingPrice';
  poRates = poRates || {}; // Item Code → landing price on the PO (poLandingRates_); falls back to SKU_MASTER
  let grossTotal = 0, igstTotal = 0, finalTotal = 0, totalBoxesSum = 0, totalUnitsSum = 0;
  const rows = Object.values(agg).map(a => {
    const master = skuByCode[String(a.sku).trim().toUpperCase()];
    const boxCount = a.boxNumbers.size;
    const isEven = a.perBoxQty.every(q => q === a.perBoxQty[0]);
    const unitsInBox = isEven ? Math.round((a.totalQty / boxCount) * 100) / 100 : a.totalQty;

    const landingPrice = poRates[String(master[itemIdField] || '').trim()] || master[landingPriceField];
    const taxPct = master.tax;
    const basePrice = landingPrice / (1 + taxPct / 100);
    const taxAmt = landingPrice - basePrice;

    const rowTotalInclusive = landingPrice * a.totalQty;     // shown in "Total Amt INR" column, matches spec
    const rowBaseTotal      = basePrice * a.totalQty;        // contributes to Gross Total
    const rowTaxTotal       = taxAmt * a.totalQty;           // contributes to IGST

    grossTotal += rowBaseTotal;
    igstTotal  += rowTaxTotal;
    finalTotal += rowTotalInclusive;
    totalBoxesSum += boxCount;
    totalUnitsSum += a.totalQty;

    return {
      sku: a.sku,
      // Live UPC on file in SKU_MASTER for this platform right now —
      // not the value that was on the box item back when the shipment
      // was first entered, which is what a.upc holds and which only
      // ever gets stale over time as SKU_MASTER changes. Falls back to
      // that snapshotted value only if SKU_MASTER genuinely has no UPC
      // for this SKU/platform at all.
      upc: (upcField && master[upcField]) ? master[upcField] : a.upc,
      // Field kept named "blinkitItemId" regardless of platform — it's
      // purely an internal data-carrier key consumed by
      // buildRoInvoiceTallyExcel_ client-side, never shown as a label,
      // so there's no need for callers to branch on platform to read it.
      blinkitItemId: master[itemIdField],
      description: master.description,
      hsn: master.hsn,
      mrp: master.mrp,
      box: boxCount,
      unitsInBox: unitsInBox,
      totalUnits: a.totalQty,
      gstRatePct: taxPct,
      landingPrice: landingPrice,
      totalAmtInr: Math.round(rowTotalInclusive * 100) / 100
    };
  });

  // Round off: a single adjustment so Gross + IGST + RoundOff == finalTotal exactly
  const grossRounded = Math.round(grossTotal * 100) / 100;
  const igstRounded  = Math.round(igstTotal * 100) / 100;
  const finalRounded = Math.round(finalTotal * 100) / 100;
  const roundOff = Math.round((finalRounded - grossRounded - igstRounded) * 100) / 100;

  // CGST + SGST split, for intra-state (Rajasthan → Rajasthan) shipments —
  // simply half of the same IGST total each, per standard GST rules.
  // sgstRounded absorbs any odd paisa left after rounding cgst down, so
  // cgst + sgst always equals igstRounded exactly (same pattern as
  // roundOff above, which keeps Gross + IGST + RoundOff == finalTotal).
  const cgstRounded = Math.round((igstRounded / 2) * 100) / 100;
  const sgstRounded = Math.round((igstRounded - cgstRounded) * 100) / 100;

  return {
    rows,
    totals: {
      box: totalBoxesSum,
      unitsInBox: "",
      totalUnits: totalUnitsSum,
      grossTotal: grossRounded,
      igst: igstRounded,
      cgst: cgstRounded,
      sgst: sgstRounded,
      roundOff: roundOff,
      total: finalRounded
    },
    totalQuantity: totalUnitsSum,
    itemCount: rows.length
  };
}

/** Regenerates the full PDF data for an RO Invoice that was ALREADY
 *  created earlier — used by the "Download" button on shipments that
 *  already have one, so it never needs to be recreated from scratch.
 *  Re-aggregates the shipment's boxes against CURRENT SKU_MASTER values
 *  (so if HSN/Tax/Landing Price were corrected after the fact, the
 *  re-download reflects the correction) but does NOT re-check
 *  eligibility/uniqueness/unmapped-SKU status, since this invoice
 *  already exists and was already validated once. */
/** Merges the global Seller settings with the Consignee/Billed-To
 *  details of whichever warehouse this shipment's City matches —
 *  Consignee/Billed-To always depend on the destination warehouse, so
 *  they're never a single global value the way Seller details are. */
function buildRoInvoiceSettings_(city) {
  const seller = getRoSettings();
  const warehouse = getWarehouseByName_(city) || {};
  return {
    sellerName: seller.sellerName,
    sellerGst: seller.sellerGst,
    sellerAddress: seller.sellerAddress,
    consigneeName: warehouse.consigneeName || "",
    consigneeGst: warehouse.consigneeGst || "",
    consigneeAddress: warehouse.consigneeAddress || "",
    billedToName: warehouse.billedToName || "",
    billedToAddress: warehouse.billedToAddress || "",
    // Older warehouses have their own name saved as State ("Mumbai M12"),
    // which Tally rejects, so the GSTIN decides and State is the fallback.
    state: stateFromGstin_(warehouse.consigneeGst) || warehouse.state || "",
    // Tally Excel export only — short free-text label for the "Address
    // Type" column, and the warehouse's Pincode (see addBlinkitWarehouse).
    addressType: warehouse.addressType || "",
    pincode: warehouse.pincode || ""
  };
}

/** State names by GST state code (the first 2 digits of a GSTIN), spelled
 *  as in the Warehouse form's State list. */
const GST_STATES_ = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh"
};

/** GST state code of a well-formed GSTIN, or "" if it isn't one. */
function gstStateCode_(gstin) {
  return (/^\d{2}(?=[A-Z0-9]{13}$)/.exec((gstin || "").toString().trim().toUpperCase()) || [""])[0];
}

function stateFromGstin_(gstin) {
  return GST_STATES_[gstStateCode_(gstin)] || "";
}

/** Decides how GST is presented on the RO Invoice. The seller is based
 *  in Rajasthan, so a shipment to a Rajasthan warehouse is an
 *  intra-state supply → tax splits into CGST + SGST (half each).
 *  Anything else is inter-state → a single IGST line, as before.
 *  Compared by GSTIN state code (first 2 digits; 08 = Rajasthan), because
 *  a warehouse's State often holds its own name ("Jaipur J3"). State is
 *  only the fallback for a warehouse with no valid GSTIN. */
function roTaxType_(settings) {
  const buyer = gstStateCode_(settings.consigneeGst);
  const intraState = buyer
    ? buyer === (gstStateCode_(settings.sellerGst) || "08")
    : (settings.state || "").toString().trim().toLowerCase() === "rajasthan";
  return intraState
    ? "CGST_SGST"
    : "IGST";
}

function redownloadRoInvoice_impl_(shipmentId) {
  try {
    const existing = getRoInvoiceForShipment(shipmentId);
    if (!existing) return { success: false, message: "No RO Invoice found for this shipment." };

    const shSheet = ensureShipmentsSheet_();
    const shData = shSheet.getDataRange().getValues();
    let shipmentRow = null;
    for (let i = 1; i < shData.length; i++) {
      if (shData[i][SHIP_COLS.ID - 1] === shipmentId) { shipmentRow = shData[i]; break; }
    }
    if (!shipmentRow) return { success: false, message: "Shipment not found." };

    let boxes = [];
    try { boxes = JSON.parse(shipmentRow[SHIP_COLS.BOXES_JSON - 1] || "[]"); } catch (e) { boxes = []; }

    const skuRows = getSkuData();
    const skuByCode = {};
    skuRows.forEach(r => {
      if (r.sku) skuByCode[r.sku.toUpperCase()] = r;
      if (r.amazonSku) skuByCode[r.amazonSku.toUpperCase()] = r;
    });

    const agg = {};
    boxes.forEach(box => {
      (box.items || []).forEach(item => {
        const key = String(item.sku).trim().toUpperCase();
        if (!agg[key]) agg[key] = { sku: item.sku, upc: item.upc, boxNumbers: new Set(), totalQty: 0, perBoxQty: [] };
        agg[key].boxNumbers.add(box.boxNumber);
        agg[key].totalQty += (parseInt(item.qty, 10) || 0);
        agg[key].perBoxQty.push(parseInt(item.qty, 10) || 0);
      });
    });

    const roFields = roFieldsForPlatform_(shipmentRow[SHIP_COLS.PLATFORM - 1]);
    const poRates = poLandingRates_(shipmentRow[SHIP_COLS.PLATFORM - 1], shipmentRow[SHIP_COLS.PO_NUMBER - 1]);
    const built = buildRoInvoiceRows_(agg, skuByCode, roFields.itemIdField, roFields.landingPriceField, roFields.upcField, poRates);
    const settings = buildRoInvoiceSettings_(shipmentRow[SHIP_COLS.CITY - 1]);

    return {
      success: true,
      invoice: {
        roInvoiceNumber: existing.roInvoiceNumber,
        roNumber: existing.roNumber,
        invoiceDate: existing.invoiceDate,
        deliveryDate: existing.deliveryDate,
        ewayBillNumber: (existing.ewayBillNumber === undefined || existing.ewayBillNumber === null) ? "" : String(existing.ewayBillNumber),
        deliveryPartner: (existing.deliveryPartner === undefined || existing.deliveryPartner === null) ? "" : String(existing.deliveryPartner),
        totalQuantity: built.totalQuantity,
        itemCount: built.itemCount,
        platform: shipmentRow[SHIP_COLS.PLATFORM - 1],
        city: shipmentRow[SHIP_COLS.CITY - 1],
        poNumber: shipmentRow[SHIP_COLS.PO_NUMBER - 1],
        rows: built.rows,
        totals: built.totals,
        settings: settings,
        taxType: roTaxType_(settings)
      }
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Public wrapper: Apps Script's automatic client-server serialization is
 *  unreliable for complex nested objects like this one (the invoice's
 *  `rows` array in particular has been observed coming back client-side
 *  as a broken Java toString() dump — e.g. "rows=[Ljava.lang.Object;@..."
 *  — instead of real JSON, causing google.script.run's success handler
 *  to receive null even though the server computed everything correctly).
 *  Explicitly JSON.stringify-ing here and JSON.parse-ing on the client
 *  bypasses that broken pathway entirely by sending a single plain string
 *  instead of a nested object graph. */
function redownloadRoInvoice(shipmentId) {
  maint_();
  return JSON.stringify(redownloadRoInvoice_impl_(shipmentId));
}

function createRoInvoice_impl_(params) {
  try {
    const check = checkRoEligibility_(params.shipmentId);
    if (!check.success) return check; // already shaped correctly (incl. unmapped list) for the client
    const { shipmentRow, agg, skuByCode, itemIdField, landingPriceField, upcField, poRates } = check;

    // ── Validate required fields (E-way Bill & Delivery Partner are
    //    OPTIONAL — often only known after dispatch, fillable later) ──
    const required = ["roInvoiceNumber", "roNumber", "invoiceDate", "deliveryDate"];
    for (const f of required) {
      if (!params[f] || !String(params[f]).trim()) {
        return { success: false, message: "Missing required field: " + f };
      }
    }

    // ── Validate RO Invoice Number uniqueness, and reserve it, as one
    //    atomic step ──
    // Without a lock, two people creating an RO Invoice with the same
    // (often sequential, manually-typed) number at nearly the same
    // moment could both pass findDuplicateRoInvoiceNumber_'s check
    // before either one's appendRow runs — two shipments would end up
    // sharing one invoice number. Holding the script lock across
    // exactly the check-then-write window (and nothing more — the tax
    // math below doesn't touch this sheet, so it doesn't need the lock)
    // closes that race. A locked-out caller gets a clear, retryable
    // message rather than a raw timeout error.
    const roLock = LockService.getScriptLock();
    try {
      roLock.waitLock(10000);
    } catch (lockErr) {
      return { success: false, message: "Another invoice is being created right now — please try again in a moment." };
    }
    try {
      if (findDuplicateRoInvoiceNumber_(params.roInvoiceNumber, params.shipmentId)) {
        return { success: false, message: "Invoice Number \"" + params.roInvoiceNumber + "\" is already in use. Please use a unique number." };
      }

      // ── Persist the RO Invoice record ──
      const roSheet = ensureRoInvoicesSheet_();
      roSheet.appendRow([
        params.shipmentId, params.roInvoiceNumber, params.roNumber, params.invoiceDate,
        params.deliveryDate, params.ewayBillNumber, params.deliveryPartner,
        params.employee || "", new Date()
      ]);
    } finally {
      roLock.releaseLock();
    }

    // ── Build rows with full tax math ──
    const built = buildRoInvoiceRows_(agg, skuByCode, itemIdField, landingPriceField, upcField, poRates);

    // ── Unified invoice number: mirror it onto the shipment so Box
    //    Labels are immediately "completed" with the same number. ──
    updateShipment(params.shipmentId, { invoiceNumber: params.roInvoiceNumber });

    // ── Return everything the client needs to render the PDF ──
    const settings = buildRoInvoiceSettings_(shipmentRow[SHIP_COLS.CITY - 1]);
    return {
      success: true,
      invoice: {
        roInvoiceNumber: params.roInvoiceNumber,
        roNumber: params.roNumber,
        invoiceDate: params.invoiceDate,
        deliveryDate: params.deliveryDate,
        ewayBillNumber: params.ewayBillNumber,
        deliveryPartner: params.deliveryPartner,
        totalQuantity: built.totalQuantity,
        itemCount: built.itemCount,
        platform: shipmentRow[SHIP_COLS.PLATFORM - 1],
        city: shipmentRow[SHIP_COLS.CITY - 1],
        poNumber: shipmentRow[SHIP_COLS.PO_NUMBER - 1],
        rows: built.rows,
        totals: built.totals,
        settings: settings,
        taxType: roTaxType_(settings)
      }
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Public wrapper — see redownloadRoInvoice's wrapper comment above for
 *  why this explicitly JSON.stringify's instead of returning the object
 *  directly. */
function createRoInvoice(params) {
  maint_();
  return JSON.stringify(createRoInvoice_impl_(params));
}

// ════════════════════════════════════════════════════════════════
//  DUMMY ORDER RO INVOICE — Blinkit only. A "Dummy Order" is a PO
//  uploaded purely to get an RO Invoice out of the system (no real
//  fulfillment behind it) — flagged at upload time via the "Dummy
//  Order" checkbox in the Upload PO popup (see uploadBlinkitPo's
//  IS_DUMMY column). A shipment built against a dummy PO is never
//  saved anywhere: submitShipment/syncShipmentInventory_ are never
//  called for it (see submitForm's currentPoIsDummy_ branch in
//  ShipmentManagerIndex.html) — the whole thing lives in the browser
//  tab's memory only, for exactly as long as that tab stays open, and
//  touches Inventory, the Shipments sheet, and the RO_INVOICES sheet
//  nowhere at all. The functions below are the ONLY server-side
//  involvement a dummy shipment ever has: computing an RO Invoice's
//  numbers from boxes handed to it directly (never a stored shipment
//  ID, since none exists), same tax math as a real one, but nothing
//  written down — not even an invoice-number-uniqueness check against
//  real invoices on file, since nothing here is meant to be traceable
//  or reusable afterward.
// ════════════════════════════════════════════════════════════════

/** Same aggregation + unmapped-SKU-mapping check as checkRoEligibility_
 *  above, but operating directly on a raw boxes array instead of
 *  looking up a shipment by ID. Deliberately NOT shared with
 *  checkRoEligibility_ itself (a little duplication here is a much
 *  smaller risk than the real RO Invoice flow ever being affected by a
 *  change made for the dummy path). */
function checkDummyRoEligibility_(boxes, platform) {
  platform = (platform || 'blinkit').toString().trim().toLowerCase();
  if (platform !== 'blinkit') return { success:false, message:"Dummy Order RO Invoice is only available for Blinkit." };
  if (!boxes || !boxes.length) return { success:false, message:"No boxes to invoice." };

  const roFields = roFieldsForPlatform_(platform);
  const skuRows = getSkuData();
  const skuByCode = {};
  skuRows.forEach(r => {
    if (r.sku) skuByCode[r.sku.toUpperCase()] = r;
    if (r.amazonSku) skuByCode[r.amazonSku.toUpperCase()] = r;
  });

  const agg = {};
  boxes.forEach(box => {
    (box.items || []).forEach(item => {
      const key = String(item.sku).trim().toUpperCase();
      if (!agg[key]) agg[key] = { sku: item.sku, upc: item.upc, boxNumbers: new Set(), totalQty: 0, perBoxQty: [] };
      agg[key].boxNumbers.add(box.boxNumber);
      agg[key].totalQty += (parseInt(item.qty, 10) || 0);
      agg[key].perBoxQty.push(parseInt(item.qty, 10) || 0);
    });
  });

  const unmapped = [];
  Object.values(agg).forEach(a => {
    const master = skuByCode[String(a.sku).trim().toUpperCase()];
    if (!master || !master[roFields.itemIdField] || !master.mrp || !master.hsn || !master.tax || !master[roFields.landingPriceField]) {
      unmapped.push(a.sku);
    }
  });
  if (unmapped.length) {
    return { success:false, unmapped:true, unmappedSkus:unmapped,
      message: "The following SKU(s) are not fully mapped for RO Invoice (Item ID / MRP / HSN / Tax / Landing Price): " + unmapped.join(", ") };
  }

  return { success:true, agg, skuByCode, itemIdField: roFields.itemIdField, landingPriceField: roFields.landingPriceField, upcField: roFields.upcField };
}

/** Lightweight pre-check for the Dummy Order RO Invoice form — mirrors
 *  getRoEligibility() but takes the boxes straight from the client's
 *  in-memory dummy shipment instead of looking one up by ID. */
function getDummyRoEligibility(boxes, platform) {
  maint_();
  const result = checkDummyRoEligibility_(boxes, platform);
  if (!result.success) return result;
  return { success:true };
}

/** Dummy-Order counterpart to createRoInvoice_impl_ above — computes and
 *  returns the exact same `invoice` shape (so the client's existing PDF
 *  renderer, buildRoInvoiceHtml_, works completely unchanged) but
 *  deliberately skips everything that writes anywhere: no RO_INVOICES
 *  row, no invoice-number lock/uniqueness check, no updateShipment call
 *  (there's no saved shipment to update). Nothing here touches
 *  Inventory, the Shipments sheet, or the RO_INVOICES sheet. */
function createDummyRoInvoice_impl_(params) {
  try {
    const platform = (params.platform || 'blinkit').toString().trim().toLowerCase();
    const check = checkDummyRoEligibility_(params.boxes, platform);
    if (!check.success) return check;
    const { agg, skuByCode, itemIdField, landingPriceField, upcField } = check;

    const required = ["roInvoiceNumber", "roNumber", "invoiceDate", "deliveryDate"];
    for (const f of required) {
      if (!params[f] || !String(params[f]).trim()) {
        return { success: false, message: "Missing required field: " + f };
      }
    }

    const built = buildRoInvoiceRows_(agg, skuByCode, itemIdField, landingPriceField, upcField, poLandingRates_(platform, params.poNumber));
    const settings = buildRoInvoiceSettings_(params.city);
    return {
      success: true,
      invoice: {
        roInvoiceNumber: params.roInvoiceNumber,
        roNumber: params.roNumber,
        invoiceDate: params.invoiceDate,
        deliveryDate: params.deliveryDate,
        ewayBillNumber: params.ewayBillNumber,
        deliveryPartner: params.deliveryPartner,
        totalQuantity: built.totalQuantity,
        itemCount: built.itemCount,
        platform: platform,
        city: params.city,
        poNumber: params.poNumber,
        rows: built.rows,
        totals: built.totals,
        settings: settings,
        taxType: roTaxType_(settings),
        isDummy: true
      }
    };
  } catch (err) { return { success: false, message: err.message }; }
}

/** Public wrapper — JSON.stringify'd for the same reason as
 *  createRoInvoice's wrapper (see redownloadRoInvoice's comment). */
function createDummyRoInvoice(params) {
  maint_();
  return JSON.stringify(createDummyRoInvoice_impl_(params));
}

/** Voids the PO a Dummy Order shipment was built against, called when
 *  that shipment is deleted (see deleteShipment's dummy branch in
 *  ShipmentManagerIndex.html — dummy shipments are never saved, so
 *  they never go through deleteShipmentRecord, which is what does this
 *  for a real shipment). Reuses the exact same fullyCancelPo_ a real
 *  delete uses, so a used-and-discarded dummy PO drops out of the PO
 *  dropdown the same way — otherwise nothing ever would, since dummy
 *  shipments never touch SHIPPED_QTY. Only ever cancels a PO actually
 *  flagged IS_DUMMY, as a guard against this path voiding a real one. */
function cancelDummyPo(platform, poNumber) {
  maint_();
  try {
    platform = (platform || 'blinkit').toString().trim().toLowerCase();
    if (platform !== 'blinkit') return { success: false, message: "Dummy Order is only available for Blinkit." };
    poNumber = (poNumber || '').toString().trim();
    if (!poNumber) return { success: false, message: "No PO Number given." };
    const sheet = ensurePoSheet_(platform);
    const data = sheet.getDataRange().getValues();
    const isDummyPo = data.slice(1).some(r =>
      (r[PO_COLS.PO_NUMBER - 1] || "").toString().trim() === poNumber &&
      (r[PO_COLS.IS_DUMMY - 1] === true || r[PO_COLS.IS_DUMMY - 1] === "TRUE")
    );
    if (!isDummyPo) return { success: false, message: "PO " + poNumber + " is not a Dummy Order — refusing to cancel it." };
    fullyCancelPo_(platform, poNumber);
    return { success: true };
  } catch (err) { return { success: false, message: err.message }; }
}

// ════════════════════════════════════════════════════════════════
//  DUMMY RO INVOICE FOR THE BLINKIT PLANNER (one click, from an RO PDF)
// ════════════════════════════════════════════════════════════════
// The Blinkit Planner (a separate Apps Script app) sends an RO PDF's text here
// and gets back a Dummy RO Invoice, built exactly like the Dummy Order flow in
// this app: the RO is added as a Dummy Order PO (unless it is already uploaded
// here), boxes come from packing history (Suggest Boxes, AI or statistical) —
// items with no packing history are left out — the invoice is made with the next
// dummy number SI/2026-27/D001, D002, … and the dummy PO is cancelled again. No
// shipment is saved and nothing touches Inventory.
//
// Called through this app's web-app doPost, which is defined just below (this
// project had no doPost before). If doPost ever moves, keep its first line:
//   const __p = plannerDummyRoFromPost_(e); if (__p) return __p;
// The Planner's key is Script Property PLANNER_API_SECRET (same value in the
// Planner's Settings → Shipment Manager); never in GitHub.
const DUMMY_RO_PREFIX_ = 'SI/2026-27/D';
const DUMMY_RO_SEQ_PROP_ = 'DUMMY_RO_INVOICE_SEQ';

/** doPost hook: answers only the Planner's action; returns null for every other request. */
function plannerDummyRoFromPost_(e) {
  let body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return null; }
  if (!body || body.action !== 'plannerDummyRoInvoice') return null;
  MAINT_PASS_ = true; // the Planner, with its key: goes on during Maintenance Mode
  const out = plannerDummyRoInvoice_(body);
  out.from = 'plannerDummyRo'; // tells the Planner this hook answered (not some other web app)
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

// ─────────────────────────────────────────────────────────────
//  ANDROID APP API  —  the Shipment Manager page bundled in the APK
//  (shipment-android/) cannot use google.script.run, so it POSTs
//  {fn, args, rid} here instead. Only the functions the page itself
//  already calls through google.script.run are allowed (the same ones
//  anybody with the web-app link can already call), so this opens
//  nothing new. rid (request id): a retried request returns the first
//  answer from the cache instead of saving a shipment twice.
// ─────────────────────────────────────────────────────────────
const PAGE_API_ = {
  maintStatus, maintImage, maintUnlock, maintCall,
  addBlinkitWarehouse, addDnNote, addEmployee, addSkuRow, addUpc, adjustShipmentQuantities, cancelDummyPo,
  createDummyRoInvoice, createRoInvoice, deleteEmployee, deleteShipmentRecord, deleteSkuRow,
  generateSkuLabelTspl, getAiSuggestedBoxLayout, getBlinkitShortLines, getBlinkitWarehouses,
  getCancelledInvoiceNumbers, getDashboardStats, getDnPdf, getDummyRoEligibility, getEmployeeSession, getEmployees,
  getGrnDnForShipments, getUnlinkedDns,
  getInventorySkuListFromInventory, getInventoryStockForSkus, getInventoryStockSnapshot, getOpenBlinkitPos,
  getOpenSwiggyPos, getOpenZeptoPos, getPoFulfillmentMap, getPoLineItems, getPod, getPodShare, getPodCheckList, getPodStatusMap,
  checkPod, checkSavedPod,
  getQzCertificate, getRoEligibility, recordDnReturn, retryDnReturn, getRoInvoiceDetails, getRoSettings, getShipments, getSkuData,
  getSkuMasterFull, getSwiggyPoFulfillmentMap, getSwiggyPoLineItems, getZeptoPoFulfillmentMap,
  getZeptoPoLineItems, loginEmployee, parsePoPdfBytes, parseSwiggyPoPdfBytes, parseZeptoPoPdfBytes,
  redownloadRoInvoice, restoreCancelledInvoiceNumber, saveBlinkitShortReasons, setInventorySkuMapping,
  setInvoiceNumberAndSyncRo, setRoFieldsForSku, setShipmentDispatchDate, signQzRequest, submitShipment,
  syncRoInvoiceNumber, toggleEmployeeStatus, updateBlinkitWarehouse, updateEmployee, updateOwnProfile,
  updateRoInvoice, updateRoInvoiceDetails, updateRoSettings, updateShipment, updateSkuRow, uploadBlinkitPo,
  uploadPod, uploadSwiggyPo, uploadZeptoPo,
  getPicklistAccessories, savePicklistAccessories, getGrnDnDashboard, setPoNote, getGrnDnNotes,
  getPortalKnown, savePortalData,
};

function pageApiCall_(body) {
  const rid = /^[\w-]{8,64}$/.test(String(body.rid || "")) ? "rid_" + body.rid : "";
  const cache = CacheService.getScriptCache();
  let json = rid ? cache.get(rid) : null;
  if (!json) {
    try {
      const fn = Object.prototype.hasOwnProperty.call(PAGE_API_, body.fn) ? PAGE_API_[body.fn] : null;
      if (!fn) throw new Error("Unknown action.");
      const result = fn.apply(null, Array.isArray(body.args) ? body.args : []);
      json = JSON.stringify({ ok: true, result: result === undefined ? null : result });
    } catch (err) {
      json = JSON.stringify({ ok: false, error: String((err && err.message) || err) });
    }
    if (rid && json.length < 95000) {
      try { cache.put(rid, json, 600); } catch (err) { /* too big / cache busy: fine */ }
    }
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

/** The Android app's {fn, args, rid} request, or null for any other POST. */
function pageApiFromPost_(e) {
  let body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { return null; }
  return body && typeof body.fn === 'string' ? pageApiCall_(body) : null;
}

/** Web-app POST entry point: the Blinkit Planner's Dummy RO Invoice, then the Android app. */
function doPost(e) {
  const __p = plannerDummyRoFromPost_(e); if (__p) return __p;
  const __a = pageApiFromPost_(e); if (__a) return __a;
  return ContentService.createTextOutput(JSON.stringify({ success: false, message: 'Unknown request.' }))
    .setMimeType(ContentService.MimeType.JSON);
}

/** "Dec 1, 2026" / a date / "2026-12-01" → "2026-12-01" ('' when it can't be read). */
function dummyRoYmd_(v) {
  if (!v) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return String(v);
  const d = v instanceof Date ? v : new Date(String(v).replace(/\./g, ''));
  return isNaN(d) ? '' : toDateString_(d);
}

/**
 * "Upload POs" in the Blinkit Planner (Orders): a real PO of Blinkit, Swiggy or Zepto, saved exactly like PO Upload here,
 * so it can be packed. body = { platform, poText, warehouseName, uploadedBy, check }. check: only read the PO, save nothing.
 * It comes with the action and key of the Dummy RO Invoice (op: 'po'), the one request the old Google address passes on.
 */
function plannerPo_(body) {
  const platform = String(body.platform || '');
  const F = { blinkit: [parsePoPdfBytes, uploadBlinkitPo], swiggy: [parseSwiggyPoPdfBytes, uploadSwiggyPo], zepto: [parseZeptoPoPdfBytes, uploadZeptoPo] }[platform];
  if (!F) return { success: false, message: 'Unknown platform.' };
  const lock = LockService.getScriptLock();
  if (!body.check && !lock.tryLock(30000)) return { success: false, message: 'The Shipment Manager is busy. Try again in a moment.' };
  try {
    const text = String(body.poText || ''), parsed = F[0](text);
    if (!parsed.success) return { success: false, message: parsed.message || 'Could not read the PO.' };
    const det = parsed.detectedWarehouse || {}, dup = checkPoAlreadyUploaded_(ensurePoSheet_(platform), parsed.poNumber, platform);
    const wh = body.warehouseName && getWarehouseByName_(body.warehouseName) ? String(body.warehouseName) : (det.matched ? det.warehouseKey : '');
    const out = {
      success: true, po: true, poNumber: parsed.poNumber, items: parsed.rows.length, units: parsed.rows.reduce((a, r) => a + (Number(r.qty) || 0), 0),
      already: dup.duplicate ? dup.label : '', warehouse: wh, facility: det.facilityCode || '', unmapped: parsed.unmappedItemCodes || [], skipped: parsed.skippedItemCodes || [],
      warehouses: getBlinkitWarehouses().filter(w => !w.platforms.length || w.platforms.indexOf(platform.toUpperCase()) >= 0).map(warehouseDisplayKey_),
    };
    // Already uploaded and still open: only lines that are missing are added (as in PO Upload here).
    const lines = dup.duplicate ? existingOpenPoLines_(ensurePoSheet_(platform), parsed.poNumber, dup) : null;
    out.missing = lines ? parsed.rows.filter(r => !lines.codes.has(r.itemCode)).length : 0;
    if (body.check || (dup.duplicate && dup.label !== 'Uploaded')) return out;
    if (!wh && !dup.duplicate) return { success: false, message: 'Choose the Shipment Manager\'s warehouse for PO ' + parsed.poNumber + '.' };
    if (lines && !out.missing) return out;
    const up = F[1]({ rawText: text, warehouseName: wh || (lines && lines.warehouse), uploadedBy: String(body.uploadedBy || 'Blinkit Planner').slice(0, 80) });
    if (!up.success) return { success: false, message: up.message || 'The PO could not be saved.' };
    out.added = up.rowsAdded; return out;
  } catch (err) {
    return { success: false, message: err.message };
  } finally {
    if (!body.check) lock.releaseLock();
  }
}

/**
 * "Moved to another warehouse" in the Blinkit Planner: Blinkit closed a warehouse and moved an RO to another one under a new
 * number, with the same quantities. The PO lines, the shipment, its RO Invoice record, the POD and the PO's note get the new
 * number and warehouse. Quantities, boxes, the invoice number and the stock taken in Inventory stay as they are.
 * body = { from, to, warehouse (the Planner's name), warehouseName (this app's, when picked by hand), okGst, by }.
 * Answers { success, moved, … }, or { success: false, ask: 'warehouse' | 'gst', message } with nothing changed.
 */
function plannerMovePo_(body) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, message: 'The Shipment Manager is busy. Try again in a moment.' };
  try {
    const from = String(body.from || '').trim(), to = String(body.to || '').trim(), norm = s => String(s || '').toLowerCase().replace(/feeder|warehouse/g, '').replace(/[^a-z0-9]/g, '');
    if (!from || !/^\d{6,20}$/.test(to) || from === to) return { success: false, message: 'The old or the new RO number is missing.' };
    const poSheet = ensurePoSheet_('blinkit'), po = poSheet.getDataRange().getValues(), shSheet = ensureShipmentsSheet_(), sh = shSheet.getDataRange().getValues();
    const linesOf = no => po.map((r, i) => ({ row: i + 1, r: r })).slice(1).filter(x => String(x.r[PO_COLS.PO_NUMBER - 1] || '').trim() === no && String(x.r[PO_COLS.STATUS - 1] || '').trim().toUpperCase() !== 'CANCELLED');
    const shipsOf = no => sh.map((r, i) => ({ row: i + 1, r: r })).slice(1).filter(x => String(x.r[SHIP_COLS.PO_NUMBER - 1] || '').trim() === no && String(x.r[SHIP_COLS.PLATFORM - 1] || '').trim().toLowerCase() === 'blinkit' && String(x.r[SHIP_COLS.DELETED - 1]).toUpperCase() !== 'TRUE');
    const lines = linesOf(from), ships = shipsOf(from), newLines = linesOf(to), newShips = shipsOf(to);
    // Not here (never uploaded), or moved by an earlier try whose answer got lost.
    if (!lines.length && !ships.length) return { success: true, moved: true, shipments: newShips.length, warnings: newLines.length || newShips.length ? [] : ['RO ' + from + ' is not in the Shipment Manager, so nothing was changed there.'] };
    if (newShips.length || newLines.some(x => (parseInt(x.r[PO_COLS.SHIPPED_QTY - 1], 10) || 0) > 0)) return { success: false, message: 'RO ' + to + ' already has its own shipment in the Shipment Manager.' };

    const list = getBlinkitWarehouses().filter(w => !w.platforms.length || w.platforms.indexOf('BLINKIT') >= 0), keys = list.map(warehouseDisplayKey_);
    const hit = body.warehouseName ? list.filter(w => warehouseDisplayKey_(w) === String(body.warehouseName)) : list.filter(w => norm(w.name) === norm(body.warehouse));
    if (hit.length !== 1) return { success: false, ask: 'warehouse', warehouses: keys, message: 'Which warehouse is ' + String(body.warehouse || 'this') + ' in the Shipment Manager? If it is not in the list, add it there first.' };
    const key = warehouseDisplayKey_(hit[0]), was = getWarehouseByName_(ships.length ? ships[0].r[SHIP_COLS.CITY - 1] : lines[0].r[PO_COLS.WAREHOUSE - 1]);
    const invoiced = ships.some(x => String(x.r[SHIP_COLS.INVOICE_NUMBER - 1] || '').trim());
    if (invoiced && was && was.consigneeGst !== hit[0].consigneeGst && !body.okGst) return { success: false, ask: 'gst', message: 'The new warehouse has another GST number (' + (hit[0].consigneeGst || 'none saved') + ', before ' + (was.consigneeGst || 'none saved') + '). The invoice already made was for the old one, so ask your accountant if a new invoice is needed.' };

    const warnings = [];
    if (newLines.length) { // the new RO's PDF was uploaded too: that copy was never packed
      newLines.forEach(x => poSheet.getRange(x.row, PO_COLS.STATUS).setValue('CANCELLED'));
      const sum = a => { const m = {}; a.forEach(x => { const k = String(x.r[PO_COLS.ITEM_CODE - 1]).trim(); m[k] = (m[k] || 0) + (parseInt(x.r[PO_COLS.PO_QTY - 1], 10) || 0); }); return JSON.stringify(Object.keys(m).sort().map(k => [k, m[k]])); };
      if (sum(lines) !== sum(newLines)) warnings.push('RO ' + to + ' was uploaded in the Shipment Manager with other quantities. The quantities of RO ' + from + ' were kept; please compare them.');
    }
    lines.forEach(x => poSheet.getRange(x.row, PO_COLS.PO_NUMBER, 1, 2).setValues([[to, key]]));
    const ids = {};
    ships.forEach(x => {
      ids[x.r[SHIP_COLS.ID - 1]] = 1;
      shSheet.getRange(x.row, SHIP_COLS.PO_NUMBER).setValue(to);
      shSheet.getRange(x.row, SHIP_COLS.CITY).setValue(key);
      shSheet.getRange(x.row, SHIP_COLS.EDITED_TS).setValue(new Date());
    });
    const inv = ensureRoInvoicesSheet_();
    inv.getDataRange().getValues().forEach((r, i) => { if (i && ids[r[RO_COLS.SHIPMENT_ID - 1]] && String(r[RO_COLS.RO_NUMBER - 1]).trim() === from) inv.getRange(i + 1, RO_COLS.RO_NUMBER).setValue(to); });
    const pod = ensurePodSheet_(), podRow = findPodRow_(pod, 'blinkit', from);
    if (podRow > 0) pod.getRange(podRow, POD_COLS.PO_NUMBER).setValue(to);
    // The PO's note goes along and says where the RO came from: the papers in the boxes carry the old number.
    const note = poNotesIndex_()[qcKey_('blinkit', from)], text = 'Moved by Blinkit from ' + (was ? warehouseDisplayKey_(was) : 'another warehouse') + ', RO ' + from + '.';
    ensurePoNotesSheet_().appendRow(['blinkit', to, (text + (note ? ' ' + note.text : '')).slice(0, PO_NOTE_MAX_LEN_), String(body.by || 'Blinkit Planner').slice(0, 80), new Date()]);
    invalidateOpenPosCache_('blinkit');
    return { success: true, moved: true, warehouse: key, lines: lines.length, shipments: ships.length, warnings: warnings };
  } catch (err) {
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}

function plannerDummyRoInvoice_(body) {
  const key = PropertiesService.getScriptProperties().getProperty('PLANNER_API_SECRET');
  if (!key || String(body.secret || '') !== key) return { success: false, message: 'The Shipment Manager did not accept the Planner\'s key (Script Property PLANNER_API_SECRET).' };
  if (body.op === 'po') return plannerPo_(body);
  if (body.op === 'move') return plannerMovePo_(body);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { success: false, message: 'The Shipment Manager is busy — try again in a moment.' };
  try {
    const rawText = String(body.rawText || '');
    const parsed = parseBlinkitRoPdf_(rawText);
    if (!parsed.success) return { success: false, message: parsed.message || 'Could not read the RO PDF.' };
    const det = parsed.detectedWarehouse || {};
    const wh = (body.warehouseName && getWarehouseByName_(body.warehouseName)) ? body.warehouseName : (det.matched ? det.name : '');
    if (!wh) return { success: false, message: 'Could not tell which Blinkit warehouse this RO is for (' + (det.facilityCode || 'no facility line') + '). Add it in the Shipment Manager\'s warehouses first.' };
    const poNumber = parsed.poNumber;
    // 1. The RO as a Dummy Order PO — unless it is already uploaded here (then that PO is used as it is).
    let addedDummy = false;
    const dup = checkPoAlreadyUploaded_(ensurePoSheet_('blinkit'), poNumber, 'blinkit');
    if (!dup.duplicate) {
      const up = uploadBlinkitPo({ rawText: rawText, warehouseName: wh, uploadedBy: 'Blinkit Planner (dummy RO invoice)', isDummy: true });
      if (!up.success) return { success: false, message: up.message || 'Could not add the RO as a Dummy Order.' };
      addedDummy = true;
    }
    try {
      // 2. Boxes from packing history ("Suggest Boxes" → apply); items with no history are left out.
      const sug = getAiSuggestedBoxLayout(poNumber, 'blinkit');
      if (!sug || !sug.success) return { success: false, message: 'No boxes could be suggested: ' + ((sug && sug.message) || 'no packing history for these items.') };
      const boxes = (sug.boxes || []).filter(b => (b.items || []).some(it => Number(it.qty) > 0));
      if (!boxes.length) return { success: false, message: 'None of this RO\'s items has packing history, so no box could be made.' };
      // 3. The Dummy RO Invoice with the next dummy number (only used up when the invoice is made).
      const props = PropertiesService.getScriptProperties();
      const n = (Number(props.getProperty(DUMMY_RO_SEQ_PROP_)) || 0) + 1;
      const invNo = DUMMY_RO_PREFIX_ + String(n).padStart(3, '0');
      const today = toDateString_(new Date());
      const res = createDummyRoInvoice_impl_({
        platform: 'blinkit', boxes: boxes, city: wh, poNumber: poNumber, roNumber: poNumber,
        roInvoiceNumber: invNo, invoiceDate: today, deliveryDate: dummyRoYmd_(parsed.expiryDate) || today
      });
      if (!res.success) return res;
      props.setProperty(DUMMY_RO_SEQ_PROP_, String(n));
      res.warehouse = wh;
      res.boxCount = boxes.length;
      res.leftOut = (sug.unassigned || []).map(u => ({ sku: u.sku || u.itemCode || '', qty: u.qty || 0 }));
      res.aiUsed = !!sug.aiUsed;
      return res;
    } finally {
      // 4. The dummy PO goes again (a PO that was already here is left alone).
      if (addedDummy) { try { cancelDummyPo('blinkit', poNumber); } catch (e) { /* stays as a cancelled-able dummy PO */ } }
    }
  } catch (err) {
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}

/** Lightweight fetch of just the E-way Bill Number and Delivery
 *  Partner for an already-created RO Invoice — used to pre-fill the
 *  "Edit E-way Bill / Delivery Partner" modal from the shipments list,
 *  without re-running the full aggregation/tax math that
 *  redownloadRoInvoice() does. */
function getRoInvoiceDetails_impl_(shipmentId) {
  try {
    const existing = getRoInvoiceForShipment(shipmentId);
    if (!existing) return { success: false, message: "No RO Invoice found for this shipment." };
    return {
      success: true,
      roInvoiceNumber: existing.roInvoiceNumber,
      roNumber: existing.roNumber,
      // Explicitly stringified — a raw Date object returned to the client
      // has been part of what triggers Apps Script's broken serialization
      // (see the wrapper comment on redownloadRoInvoice for the full story).
      invoiceDate: existing.invoiceDate instanceof Date ? toDateString_(existing.invoiceDate) : (existing.invoiceDate || ""),
      deliveryDate: existing.deliveryDate instanceof Date ? toDateString_(existing.deliveryDate) : (existing.deliveryDate || ""),
      // Always a string — Sheets stores a purely-numeric E-way Bill
      // Number cell as a number type, and the client calls .replace()
      // on this value assuming it's text.
      ewayBillNumber: (existing.ewayBillNumber === undefined || existing.ewayBillNumber === null) ? "" : String(existing.ewayBillNumber),
      deliveryPartner: (existing.deliveryPartner === undefined || existing.deliveryPartner === null) ? "" : String(existing.deliveryPartner)
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Public wrapper — see redownloadRoInvoice's wrapper comment for why
 *  this explicitly JSON.stringify's instead of returning the object
 *  directly (Apps Script's automatic serialization has been observed
 *  silently corrupting moderately complex return values into garbage,
 *  which the client then receives as a bare null). */
function getRoInvoiceDetails(shipmentId) {
  maint_();
  return JSON.stringify(getRoInvoiceDetails_impl_(shipmentId));
}

/** Updates the E-way Bill Number and/or Delivery Partner on an
 *  already-created RO Invoice. These two fields are often only known
 *  for certain after dispatch — well after the invoice itself was
 *  generated — so employees need to be able to correct them later from
 *  the shipments list, without touching invoice numbering, dates, or
 *  any of the tax-calculated line items. */
function updateRoInvoiceDetails(shipmentId, ewayBillNumber, deliveryPartner) {
  maint_();
  try {
    ewayBillNumber = (ewayBillNumber || "").toString().trim();
    deliveryPartner = (deliveryPartner || "").toString().trim();
    // Both are optional — blanks are allowed (fields are typically
    // filled in only after dispatch, and may legitimately be cleared).

    const sheet = ensureRoInvoicesSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return { success: false, message: "No RO Invoice found for this shipment." };

    const ids = sheet.getRange(2, RO_COLS.SHIPMENT_ID, lastRow - 1, 1).getValues();
    let rowIndex = -1;
    for (let i = 0; i < ids.length; i++) {
      if (ids[i][0] === shipmentId) { rowIndex = i + 2; break; }
    }
    if (rowIndex === -1) return { success: false, message: "No RO Invoice found for this shipment." };

    sheet.getRange(rowIndex, RO_COLS.EWAY_BILL_NUMBER).setValue(ewayBillNumber);
    sheet.getRange(rowIndex, RO_COLS.DELIVERY_PARTNER).setValue(deliveryPartner);

    return { success: true };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Edit an existing RO Invoice: re-aggregates the shipment's CURRENT
 *  box details (so any changes since creation are picked up), lets the
 *  invoice number / dates / E-way / Delivery Partner be changed, then
 *  UPDATES the existing RO_INVOICES row in place (rather than creating
 *  a second one) and mirrors the number onto the shipment. Returns the
 *  same invoice object as createRoInvoice so the client can regenerate
 *  the PDF. */
function updateRoInvoice_impl_(params) {
  try {
    const check = checkRoEligibility_(params.shipmentId, { allowExisting: true });
    if (!check.success) return check; // includes unmapped-SKU shape for the client
    const { shipmentRow, agg, skuByCode, itemIdField, landingPriceField, upcField, poRates } = check;

    const required = ["roInvoiceNumber", "roNumber", "invoiceDate", "deliveryDate"];
    for (const f of required) {
      if (!params[f] || !String(params[f]).trim()) {
        return { success: false, message: "Missing required field: " + f };
      }
    }

    // Locate this shipment's existing RO row.
    const roSheet = ensureRoInvoicesSheet_();
    const lastRow = roSheet.getLastRow();
    let rowIndex = -1;
    if (lastRow >= 2) {
      const ids = roSheet.getRange(2, RO_COLS.SHIPMENT_ID, lastRow - 1, 1).getValues();
      for (let i = 0; i < ids.length; i++) {
        if (ids[i][0] === params.shipmentId) { rowIndex = i + 2; break; }
      }
    }
    if (rowIndex === -1) return { success: false, message: "No RO Invoice found to edit for this shipment." };

    // Unique invoice number, excluding this shipment's own rows — and
    // the void-old-number + actual writes below, all as one atomic
    // step under the script lock, same reasoning as createRoInvoice_impl_.
    const roLock = LockService.getScriptLock();
    try {
      roLock.waitLock(10000);
    } catch (lockErr) {
      return { success: false, message: "Another invoice is being created or edited right now — please try again in a moment." };
    }
    try {
      if (findDuplicateRoInvoiceNumber_(params.roInvoiceNumber, params.shipmentId)) {
        return { success: false, message: "Invoice Number \"" + params.roInvoiceNumber + "\" is already in use. Please use a unique number." };
      }

      // The number is about to be overwritten below — permanently void the
      // OLD one first if it's actually changing, so it can never be reused
      // on any other shipment (or accidentally reapplied to this one).
      const oldInvoiceNumber = (roSheet.getRange(rowIndex, RO_COLS.RO_INVOICE_NUMBER).getValue() || "").toString().trim();
      if (oldInvoiceNumber && oldInvoiceNumber.toLowerCase() !== String(params.roInvoiceNumber).trim().toLowerCase()) {
        recordCancelledInvoiceNumber_(oldInvoiceNumber, params.shipmentId, "RO_INVOICE_EDITED", params.employee);
      }

      // Update the existing RO row in place (keep CREATED_BY / CREATED_TS).
      roSheet.getRange(rowIndex, RO_COLS.RO_INVOICE_NUMBER).setValue(params.roInvoiceNumber);
      roSheet.getRange(rowIndex, RO_COLS.RO_NUMBER).setValue(params.roNumber);
      roSheet.getRange(rowIndex, RO_COLS.INVOICE_DATE).setValue(params.invoiceDate);
      roSheet.getRange(rowIndex, RO_COLS.DELIVERY_DATE).setValue(params.deliveryDate);
      roSheet.getRange(rowIndex, RO_COLS.EWAY_BILL_NUMBER).setValue(params.ewayBillNumber || "");
      roSheet.getRange(rowIndex, RO_COLS.DELIVERY_PARTNER).setValue(params.deliveryPartner || "");
    } finally {
      roLock.releaseLock();
    }

    // Re-aggregate current boxes → fresh line items / totals (read-only —
    // doesn't need the lock).
    const built = buildRoInvoiceRows_(agg, skuByCode, itemIdField, landingPriceField, upcField, poRates);

    // Keep the unified number in sync on the shipment too.
    updateShipment(params.shipmentId, { invoiceNumber: params.roInvoiceNumber });

    const settings = buildRoInvoiceSettings_(shipmentRow[SHIP_COLS.CITY - 1]);
    return {
      success: true,
      invoice: {
        roInvoiceNumber: params.roInvoiceNumber,
        roNumber: params.roNumber,
        invoiceDate: params.invoiceDate,
        deliveryDate: params.deliveryDate,
        ewayBillNumber: params.ewayBillNumber || "",
        deliveryPartner: params.deliveryPartner || "",
        totalQuantity: built.totalQuantity,
        itemCount: built.itemCount,
        platform: shipmentRow[SHIP_COLS.PLATFORM - 1],
        city: shipmentRow[SHIP_COLS.CITY - 1],
        poNumber: shipmentRow[SHIP_COLS.PO_NUMBER - 1],
        rows: built.rows,
        totals: built.totals,
        settings: settings,
        taxType: roTaxType_(settings)
      }
    };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Public wrapper — see redownloadRoInvoice's wrapper comment above for
 *  why this explicitly JSON.stringify's instead of returning the object
 *  directly. */
function updateRoInvoice(params) {
  maint_();
  return JSON.stringify(updateRoInvoice_impl_(params));
}

/** Internal: does an RO row already exist for this shipment? Returns the
 *  1-based sheet row index, or -1. */
function findRoRowIndex_(shipmentId) {
  const roSheet = ensureRoInvoicesSheet_();
  const lastRow = roSheet.getLastRow();
  if (lastRow < 2) return -1;
  const ids = roSheet.getRange(2, RO_COLS.SHIPMENT_ID, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (ids[i][0] === shipmentId) return i + 2;
  }
  return -1;
}

/** Internal: auto-create an RO Invoice record for a Blinkit or Zepto
 *  shipment using the given invoice number and sensible defaults (today's dates, blank
 *  E-way/Delivery Partner — both optional). Silently no-ops (with a
 *  reason) if the shipment isn't eligible (e.g. unmapped SKUs) so the
 *  calling flow — setting the invoice number — still succeeds. */
function autoCreateRoInvoice_(shipmentId, invoiceNumber, employee) {
  const check = checkRoEligibility_(shipmentId);
  if (!check.success) {
    return { created: false, reason: check.unmapped ? "unmapped SKUs" : (check.message || "not eligible") };
  }
  const { shipmentRow } = check;
  const today = toDateString_(new Date());
  const roSheet = ensureRoInvoicesSheet_();
  roSheet.appendRow([
    shipmentId, invoiceNumber, shipmentRow[SHIP_COLS.PO_NUMBER - 1], today,
    today, "", "", employee || "", new Date()
  ]);
  return { created: true };
}

/** Public: set the unified invoice number on a shipment and propagate
 *  it. Called by the Box Labels invoice modal. For Blinkit shipments it
 *  ALSO completes the RO Invoice step automatically — updating the
 *  existing RO row's number, or auto-creating one if none exists yet.
 *  Returns hasRoInvoice + an optional warning if RO couldn't be
 *  auto-created (the invoice number is still saved either way). */
function setInvoiceNumberAndSyncRo(shipmentId, invoiceNumber, platform, employee) {
  maint_();
  try {
    invoiceNumber = (invoiceNumber || "").toString().trim();
    if (!invoiceNumber) return { success: false, message: "Invoice Number is required." };

    // Enforce global uniqueness of the unified number (excluding self).
    if (findDuplicateRoInvoiceNumber_(invoiceNumber, shipmentId)) {
      return { success: false, message: "Invoice Number \"" + invoiceNumber + "\" is already in use. Please use a unique number." };
    }

    const setRes = updateShipment(shipmentId, { invoiceNumber: invoiceNumber });
    if (!setRes.success) return setRes;

    const result = { success: true, hasRoInvoice: false, roCreated: false, warning: "" };
    // Keep the RO Invoice record's number in step with whatever real
    // invoice number the person just entered, for ANY PO-driven
    // platform (Blinkit/Zepto/Swiggy) — not just Blinkit. Zepto/Swiggy
    // shipments get their RO row auto-created at submit time with a
    // placeholder number (ZI-<PO>/SW-<PO> — see autoCreateRoInvoice_'s
    // call sites in saveShipment), purely so a Tally Excel export has
    // something to read before a real invoice number ever exists. If
    // that placeholder is never synced to the REAL number once one is
    // entered here, Tally Excel keeps showing the placeholder as the
    // Voucher Number forever — wrong, and inconsistent with Blinkit,
    // where this sync already worked correctly.
    if (poPlatformConfig_((platform || "").toString().trim().toLowerCase())) {
      const roRow = findRoRowIndex_(shipmentId);
      if (roRow !== -1) {
        ensureRoInvoicesSheet_().getRange(roRow, RO_COLS.RO_INVOICE_NUMBER).setValue(invoiceNumber);
        result.hasRoInvoice = true;
      } else {
        const ac = autoCreateRoInvoice_(shipmentId, invoiceNumber, employee);
        if (ac.created) { result.hasRoInvoice = true; result.roCreated = true; }
        else { result.warning = "Invoice Number saved, but the RO Invoice could not be auto-created (" + ac.reason + ")."; }
      }
    }
    return result;
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Public: keep the RO Invoice's number in step with the shipment's
 *  invoice number after an Edit Shipment save. Same behaviour as the
 *  Box Labels sync (update existing RO, or auto-create), but tolerant
 *  of a blank number (nothing to sync). Applies to any PO-driven
 *  platform (Blinkit/Zepto/Swiggy) — see setInvoiceNumberAndSyncRo's
 *  comment for why this can't be Blinkit-only. */
function syncRoInvoiceNumber(shipmentId, invoiceNumber, platform, employee) {
  maint_();
  try {
    invoiceNumber = (invoiceNumber || "").toString().trim();
    const result = { success: true, hasRoInvoice: false, roCreated: false, warning: "" };
    if (!invoiceNumber) return result;
    if (!poPlatformConfig_((platform || "").toString().trim().toLowerCase())) return result;

    const roRow = findRoRowIndex_(shipmentId);
    if (roRow !== -1) {
      ensureRoInvoicesSheet_().getRange(roRow, RO_COLS.RO_INVOICE_NUMBER).setValue(invoiceNumber);
      result.hasRoInvoice = true;
    } else {
      const ac = autoCreateRoInvoice_(shipmentId, invoiceNumber, employee);
      if (ac.created) { result.hasRoInvoice = true; result.roCreated = true; }
      else { result.warning = "RO Invoice could not be auto-created (" + ac.reason + ")."; }
    }
    return result;
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Checks the PO Number and/or Invoice Number against every non-deleted
 *  shipment (excluding excludeId, e.g. the shipment currently being
 *  edited, so saving a shipment unchanged doesn't flag itself).
 *  Returns { poDuplicate: bool, invoiceDuplicate: bool } so the caller
 *  can build a precise error message. Comparison is case-insensitive
 *  and trims whitespace; blank values are never treated as duplicates
 *  (an empty invoice number is normal before the Box Labels step). */
function findDuplicateShipmentField_(poNumber, invoiceNumber, excludeId) {
  const sheet = ensureShipmentsSheet_();
  const lastRow = sheet.getLastRow();
  const result = { poDuplicate: false, invoiceDuplicate: false };

  const poTrim  = (poNumber || "").toString().trim().toLowerCase();
  const invTrim = (invoiceNumber || "").toString().trim().toLowerCase();
  if (!poTrim && !invTrim) return result;

  if (invTrim && isInvoiceNumberCancelled_(invoiceNumber)) result.invoiceDuplicate = true;
  if (lastRow < 2) return result;

  const data = sheet.getRange(2, 1, lastRow - 1, 11).getValues(); // through DELETED col
  for (const row of data) {
    if (excludeId && row[SHIP_COLS.ID - 1] === excludeId) continue;
    const deleted = row[SHIP_COLS.DELETED - 1];
    if (deleted === true || deleted === "TRUE") continue;

    if (poTrim) {
      const rowPo = (row[SHIP_COLS.PO_NUMBER - 1] || "").toString().trim().toLowerCase();
      if (rowPo && rowPo === poTrim) result.poDuplicate = true;
    }
    if (invTrim) {
      const rowInv = (row[SHIP_COLS.INVOICE_NUMBER - 1] || "").toString().trim().toLowerCase();
      if (rowInv && rowInv === invTrim) result.invoiceDuplicate = true;
    }
  }
  return result;
}

// Save a brand-new shipment record. Returns the generated id.
function saveShipment(payload) {
  /*
  payload = {
    employee, role, platform, poNumber, invoiceNumber, date, city,
    boxes: [{ boxNumber, items: [{ sku, upc, qty, weightPerUnit }] }]
  }
  */
  try {
    const sheet = ensureShipmentsSheet_();
    const id = "S" + Date.now() + Math.floor(Math.random() * 1000);
    const ts = new Date();
    sheet.appendRow([
      id, ts, payload.employee, payload.role || "employee", payload.platform,
      payload.poNumber, payload.invoiceNumber || "", payload.date, payload.city,
      JSON.stringify(payload.boxes || []), false, ""
    ]);
    return { success: true, id, ts: ts.toISOString() };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// Fetch all non-deleted shipments, optionally filtered to a single date
// (YYYY-MM-DD) or, when dateFilterEnd is also given, an inclusive date
// RANGE [dateFilter, dateFilterEnd] (e.g. the Dashboard's "Last 7 Days"
// widgets link through to Shipments with both bounds set). Visible to
// every logged-in employee (not restricted by who created it).
// opts (sent by the Shipments tab for "all dates"; without it the answer is the plain list, as before):
//   { limit, platform, city, po } = only the newest `limit` (0 = all) that match, as { list, total }. The boxes of
//   the others are never opened, so a long history doesn't slow this down.
function getShipments(dateFilter, dateFilterEnd, opts) {
  maint_();
  try {
    const sheet = ensureShipmentsSheet_();
    const data = sheet.getDataRange().getValues();
    const rows = data.slice(1);

    // PERFORMANCE: read RO_INVOICES ONCE into a Set of shipment IDs that
    // already have one, instead of checking each shipment individually
    // (which would mean re-reading the whole RO_INVOICES sheet once per
    // shipment — an ever-growing sheet, exactly the kind of repeated
    // full-sheet-scan pattern this project has deliberately avoided
    // elsewhere).
    const roSheet = ensureRoInvoicesSheet_();
    const roLastRow = roSheet.getLastRow();
    const roShipmentIds = new Set();
    if (roLastRow >= 2) {
      roSheet.getRange(2, RO_COLS.SHIPMENT_ID, roLastRow - 1, 1).getValues()
        .forEach(r => { if (r[0]) roShipmentIds.add(r[0]); });
    }

    const low = v => (v === null || v === undefined ? "" : String(v)).trim().toLowerCase();
    const wantPlatform = low(opts && opts.platform), wantCity = low(opts && opts.city), wantPo = low(opts && opts.po);
    let picked = [];
    for (const r of rows) {
      const deleted = r[SHIP_COLS.DELETED - 1];
      if (deleted === true || deleted === "TRUE") continue;
      const rowDate = formatDateForCompare_(r[SHIP_COLS.DATE - 1]);
      if (dateFilterEnd) {
        // Range mode — string comparison works since formatDateForCompare_
        // always returns YYYY-MM-DD, which sorts chronologically as text.
        if (dateFilter && rowDate < dateFilter) continue;
        if (rowDate > dateFilterEnd) continue;
      } else if (dateFilter && rowDate !== dateFilter) continue;
      if (wantPlatform && low(r[SHIP_COLS.PLATFORM - 1]) !== wantPlatform) continue;
      if (wantCity && low(r[SHIP_COLS.CITY - 1]).indexOf(wantCity) === -1) continue;
      if (wantPo && low(r[SHIP_COLS.PO_NUMBER - 1]).indexOf(wantPo) === -1) continue;
      picked.push({ r: r, rowDate: rowDate, at: +new Date(r[SHIP_COLS.TIMESTAMP - 1]) });
    }
    picked.sort((a, b) => b.at - a.at); // newest first
    const total = picked.length;
    if (opts && Number(opts.limit) > 0) picked = picked.slice(0, Number(opts.limit));

    const result = picked.map(p => {
      const r = p.r, rowDate = p.rowDate;
      let boxes = [];
      try { boxes = JSON.parse(r[SHIP_COLS.BOXES_JSON - 1] || "[]"); } catch (e) { boxes = []; }
      return {
        id:             r[SHIP_COLS.ID - 1],
        ts:             r[SHIP_COLS.TIMESTAMP - 1] instanceof Date ? r[SHIP_COLS.TIMESTAMP - 1].toISOString() : r[SHIP_COLS.TIMESTAMP - 1],
        employee:       r[SHIP_COLS.EMPLOYEE - 1],
        platform:       r[SHIP_COLS.PLATFORM - 1],
        poNumber:       r[SHIP_COLS.PO_NUMBER - 1],
        invoiceNumber:  r[SHIP_COLS.INVOICE_NUMBER - 1] || "",
        date:           rowDate,
        city:           r[SHIP_COLS.CITY - 1],
        boxes:          boxes,
        hasRoInvoice:   roShipmentIds.has(r[SHIP_COLS.ID - 1]),
        adjustments:    parseShipmentAdjustments_(r[SHIP_COLS.ADJUSTMENTS_JSON - 1]),
        dispatchDate:   r.length >= SHIP_COLS.DISPATCH_DATE ? formatDateForCompare_(r[SHIP_COLS.DISPATCH_DATE - 1]) : ""
      };
    });
    return opts ? { list: result, total: total } : result;
  } catch (err) {
    return opts ? { list: [], total: 0 } : [];
  }
}

function formatDateForCompare_(val) {
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = ("0" + (val.getMonth() + 1)).slice(-2);
    const d = ("0" + val.getDate()).slice(-2);
    return y + "-" + m + "-" + d;
  }
  return (val || "").toString().trim();
}

/** Powers the Dashboard tab. Single pass over the SHIPMENTS sheet:
 *   - yesterdayCount / todayCount: shipment counts for those exact dates
 *   - topSkus / topWarehouses: top 5 by total quantity shipped, and
 *   - platformTotals: every platform's total quantity shipped,
 *     all three over a rolling 7-day window (today + the 6 days before it).
 *  Quantity = sum of item.qty across every box on a shipment. Warehouse
 *  name is the shipment's CITY field (for Blinkit shipments this IS the
 *  warehouse name — see the "+ Add New Warehouse" flow). */
function getDashboardStats() {
  maint_();
  try {
    const sheet = ensureShipmentsSheet_();
    const data = sheet.getDataRange().getValues();
    const rows = data.slice(1);

    const today = new Date();
    const todayStr = formatDateForCompare_(today);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = formatDateForCompare_(yesterday);
    const weekStart = new Date(today);
    weekStart.setDate(weekStart.getDate() - 6); // rolling 7-day window incl. today
    const weekStartStr = formatDateForCompare_(weekStart);

    // Ordered day-strings for the rolling window, oldest first — doubles
    // as both the line charts' x-axis labels and the lookup keys into
    // the per-day accumulators below.
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      days.push(formatDateForCompare_(d));
    }

    let yesterdayCount = 0, todayCount = 0, last7DaysCount = 0;
    const skuQty = {}, whQty = {}, platQty = {};
    const skuByDay = {}, whByDay = {}; // day -> key -> qty, for the two line charts

    rows.forEach(r => {
      const deleted = r[SHIP_COLS.DELETED - 1];
      if (deleted === true || deleted === "TRUE") return;
      const rowDate = formatDateForCompare_(r[SHIP_COLS.DATE - 1]);
      if (rowDate === yesterdayStr) yesterdayCount++;
      if (rowDate === todayStr) todayCount++;
      if (rowDate < weekStartStr || rowDate > todayStr) return; // outside 7-day window
      last7DaysCount++;

      let boxes = [];
      try { boxes = JSON.parse(r[SHIP_COLS.BOXES_JSON - 1] || "[]"); } catch (e) { boxes = []; }
      const platform = (r[SHIP_COLS.PLATFORM - 1] || "").toString().trim();
      const city = (r[SHIP_COLS.CITY - 1] || "").toString().trim();
      let shipmentQty = 0;
      boxes.forEach(box => {
        (box.items || []).forEach(item => {
          const qty = parseInt(item.qty, 10) || 0;
          shipmentQty += qty;
          if (item.sku) {
            const skuKey = item.sku.toString().trim();
            skuQty[skuKey] = (skuQty[skuKey] || 0) + qty;
            if (!skuByDay[rowDate]) skuByDay[rowDate] = {};
            skuByDay[rowDate][skuKey] = (skuByDay[rowDate][skuKey] || 0) + qty;
          }
        });
      });
      if (city) {
        whQty[city] = (whQty[city] || 0) + shipmentQty;
        if (!whByDay[rowDate]) whByDay[rowDate] = {};
        whByDay[rowDate][city] = (whByDay[rowDate][city] || 0) + shipmentQty;
      }
      if (platform) platQty[platform] = (platQty[platform] || 0) + shipmentQty;
    });

    const topN = (map, n) => Object.keys(map)
      .map(k => ({ key: k, qty: map[k] }))
      .sort((a, b) => b.qty - a.qty)
      .slice(0, n);

    const topSkus = topN(skuQty, 5);
    const topWarehouses = topN(whQty, 5);

    // Day-by-day series for ONLY the top 5 keys (by 7-day total) — a
    // 7-point line per key, 0-filled for any day it didn't ship at all,
    // so both charts get equal-length arrays lined up against `days`.
    const buildChartSeries_ = (topList, byDay) => ({
      days: days,
      series: topList.map(t => ({
        name: t.key,
        data: days.map(d => (byDay[d] && byDay[d][t.key]) || 0)
      }))
    });

    return {
      yesterdayCount,
      yesterdayDate: yesterdayStr,
      todayCount,
      todayDate: todayStr,
      last7DaysCount,
      weekStartDate: weekStartStr,
      weekEndDate: todayStr,
      topSkus: topSkus.map(x => ({ sku: x.key, qty: x.qty })),
      topWarehouses: topWarehouses.map(x => ({ name: x.key, qty: x.qty })),
      topSkusChart: buildChartSeries_(topSkus, skuByDay),
      topWarehousesChart: buildChartSeries_(topWarehouses, whByDay),
      platformTotals: Object.keys(platQty)
        .map(k => ({ platform: k, qty: platQty[k] }))
        .sort((a, b) => b.qty - a.qty)
    };
  } catch (err) {
    return {
      yesterdayCount: 0, yesterdayDate: "", todayCount: 0, todayDate: "", last7DaysCount: 0,
      weekStartDate: "", weekEndDate: "",
      topSkus: [], topWarehouses: [],
      topSkusChart: { days: [], series: [] }, topWarehousesChart: { days: [], series: [] },
      platformTotals: [], error: err.message
    };
  }
}

function updateShipment(id, updates) {
  maint_();
  try {
    const sheet = ensureShipmentsSheet_();
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (data[i][SHIP_COLS.ID - 1] === id) {
        const row = i + 1;

        // Validate uniqueness BEFORE writing anything. Only check fields
        // that are actually being changed in this call — e.g. a qty-only
        // edit or setShipmentInvoiceNumber() shouldn't re-validate a PO
        // number that isn't part of this update.
        const checkPo  = updates.poNumber      !== undefined ? updates.poNumber      : null;
        const checkInv = updates.invoiceNumber !== undefined ? updates.invoiceNumber : null;
        if (checkPo || checkInv) {
          const dupCheck = findDuplicateShipmentField_(checkPo, checkInv, id);
          if (checkPo && dupCheck.poDuplicate) {
            return { success: false, message: "PO Number \"" + checkPo + "\" is already used by another shipment. Please use a unique PO Number." };
          }
          if (checkInv && dupCheck.invoiceDuplicate) {
            return { success: false, message: "Invoice Number \"" + checkInv + "\" is already used by another shipment. Please use a unique Invoice Number." };
          }
        }

        // If the invoice number is actually changing, permanently void
        // the old one first — this is the only invoice-number edit path
        // NOT already covered by updateRoInvoice_impl_ (the plain Edit
        // Shipment screen changes it directly, without going through
        // Edit RO), so it needs the same protection here.
        if (updates.invoiceNumber !== undefined) {
          const oldInv = (data[i][SHIP_COLS.INVOICE_NUMBER - 1] || "").toString().trim();
          if (oldInv && oldInv.toLowerCase() !== String(updates.invoiceNumber).trim().toLowerCase()) {
            recordCancelledInvoiceNumber_(oldInv, id, "SHIPMENT_EDITED", updates.changedBy);
          }
        }

        // PO-driven-platform sync (Blinkit, Zepto) — BEFORE writing
        // anything, so an edit that would push a PO over its remaining
        // balance is rejected outright. Handles all four cases: staying
        // on the same PO (simple delta), moving to a different PO, moving
        // off a PO-driven platform entirely (reverse the old PO's
        // deduction), or moving onto one from another platform (apply
        // fresh against the new PO).
        const oldPlatform = (data[i][SHIP_COLS.PLATFORM - 1] || "").toString().trim();
        const oldPoNumber = (data[i][SHIP_COLS.PO_NUMBER - 1] || "").toString().trim();
        let oldBoxesForPo = [];
        try { oldBoxesForPo = JSON.parse(data[i][SHIP_COLS.BOXES_JSON - 1] || "[]"); } catch (e) { oldBoxesForPo = []; }
        const newPlatform = updates.platform !== undefined ? updates.platform : oldPlatform;
        const newPoNumber = updates.poNumber !== undefined ? updates.poNumber : oldPoNumber;
        const newBoxesForPo = updates.boxes !== undefined ? updates.boxes : oldBoxesForPo;

        // ── Adjustment-vs-edit reconciliation ───────────────────
        // Guard against editing a shipment's boxes down below what's
        // already been recorded as "Short" against it via the
        // Adjustment Block (see adjustShipmentQuantities) — that
        // ledger assumes whatever was packed at adjustment time stays
        // packed. Without this check, an edit that later drops a
        // SKU's packed quantity below its already-adjusted amount
        // makes "Packed" (netPacked = originalPacked − short, see the
        // Balance popup) go negative — an impossible, confusing
        // number with no real meaning, and exactly what happens if
        // this is skipped. Checked before any PO-sync or sheet write
        // below, same validate-everything-first pattern as the rest
        // of this function.
        if (updates.boxes !== undefined) {
          const existingAdjustments = parseShipmentAdjustments_(data[i][SHIP_COLS.ADJUSTMENTS_JSON - 1]);
          const alreadyAdjustedBySku = sumAdjustmentsBySku_(existingAdjustments);
          const newPackedBySku = sumPackedBySkuFromBoxes_(updates.boxes);
          for (const skuKey in alreadyAdjustedBySku) {
            const adjusted = alreadyAdjustedBySku[skuKey];
            const nowPacked = newPackedBySku[skuKey] || 0;
            if (nowPacked < adjusted) {
              const displaySku = (existingAdjustments.find(a => String(a.sku || "").trim().toUpperCase() === skuKey) || {}).sku || skuKey;
              return {
                success: false,
                message: displaySku + " already has " + adjusted + " unit(s) recorded as short via the Adjustment Block, but this edit leaves only " +
                  nowPacked + " packed. Reduce or undo that adjustment first, or keep at least " + adjusted + " of this SKU packed."
              };
            }
          }
        }

        const oldPlatformLower = oldPlatform.toLowerCase();
        const newPlatformLower = (newPlatform || "").toString().trim().toLowerCase();
        const oldIsPoDriven = !!poPlatformConfig_(oldPlatformLower) && !!oldPoNumber;
        const newIsPoDriven = !!poPlatformConfig_(newPlatformLower) && !!newPoNumber;
        const boxesActuallyChanged = updates.boxes !== undefined || updates.platform !== undefined || updates.poNumber !== undefined;
        if (boxesActuallyChanged) {
          if (oldIsPoDriven && newIsPoDriven && oldPlatformLower === newPlatformLower && oldPoNumber === newPoNumber) {
            // Same platform, same PO — a single delta update covers it.
            const poUpdate = validateAndUpdatePoShipped_(newPlatformLower, newPoNumber, newBoxesForPo, oldBoxesForPo, true);
            if (!poUpdate.success) return { success: false, message: poUpdate.errors.join(" ") };
          } else {
            // PO number and/or platform changed — reverse the old PO's
            // deduction first (frees up that capacity), then apply fresh
            // against the new PO if it's still/now PO-driven. Validated
            // separately since they're two independent PO records.
            if (oldIsPoDriven) validateAndUpdatePoShipped_(oldPlatformLower, oldPoNumber, [], oldBoxesForPo, true);
            if (newIsPoDriven) {
              const poUpdate = validateAndUpdatePoShipped_(newPlatformLower, newPoNumber, newBoxesForPo, [], true);
              if (!poUpdate.success) return { success: false, message: poUpdate.errors.join(" ") };
            }
          }
        }

        if (updates.platform      !== undefined) sheet.getRange(row, SHIP_COLS.PLATFORM).setValue(updates.platform);
        if (updates.poNumber      !== undefined) sheet.getRange(row, SHIP_COLS.PO_NUMBER).setValue(updates.poNumber);
        if (updates.invoiceNumber !== undefined) sheet.getRange(row, SHIP_COLS.INVOICE_NUMBER).setValue(updates.invoiceNumber);
        if (updates.date          !== undefined) sheet.getRange(row, SHIP_COLS.DATE).setValue(updates.date);
        if (updates.city          !== undefined) sheet.getRange(row, SHIP_COLS.CITY).setValue(updates.city);
        if (updates.boxes         !== undefined) sheet.getRange(row, SHIP_COLS.BOXES_JSON).setValue(JSON.stringify(updates.boxes));
        sheet.getRange(row, SHIP_COLS.EDITED_TS).setValue(new Date());

        // Re-sync Inventory whenever anything that affects the deduction
        // OR the cell-note comment changes — box contents, date, platform,
        // city, or PO number. setShipmentInvoiceNumber() calls this with
        // none of these set, so it correctly skips a sync.
        let inventoryWarning = "";
        const touchesInventory = updates.boxes !== undefined || updates.date !== undefined ||
          updates.platform !== undefined || updates.city !== undefined || updates.poNumber !== undefined;
        if (touchesInventory) {
          const finalDate     = updates.date     !== undefined ? updates.date     : data[i][SHIP_COLS.DATE - 1];
          const finalBoxes    = updates.boxes    !== undefined ? updates.boxes    : JSON.parse(data[i][SHIP_COLS.BOXES_JSON - 1] || "[]");
          const finalPlatform = updates.platform !== undefined ? updates.platform : data[i][SHIP_COLS.PLATFORM - 1];
          const finalCity     = updates.city     !== undefined ? updates.city     : data[i][SHIP_COLS.CITY - 1];
          const finalPo       = updates.poNumber !== undefined ? updates.poNumber : data[i][SHIP_COLS.PO_NUMBER - 1];
          const employee      = data[i][SHIP_COLS.EMPLOYEE - 1];
          const invSync = syncShipmentInventory_(id, finalBoxes, finalDate, employee, finalPlatform, finalCity, finalPo);
          inventoryWarning = !invSync.success
            ? "Inventory sync failed: " + invSync.message
            : invSync.unmapped.length
              ? "Not deducted from Inventory (no SKU mapping): " + invSync.unmapped.join(", ")
              : "";
        }

        return { success: true, inventoryWarning };
      }
    }
    return { success: false, message: "Shipment not found: " + id };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// Set just the invoice number on an existing shipment (used by the Box Labels gate).
function setShipmentInvoiceNumber(id, invoiceNumber) {
  return updateShipment(id, { invoiceNumber: invoiceNumber });
}

// Soft-delete a shipment. Caller (client) must already enforce admin-only,
// but we double-check role here too as defense in depth.
/** Server-side re-check of module access, for actions (like deleting a
 *  shipment) where the client-side hasModule_() gate alone isn't enough
 *  — Apps Script has no persistent session, so anything destructive
 *  re-verifies against the EMPLOYEES sheet itself rather than trusting
 *  whatever role/module the client claims to have.
 *
 *  IMPORTANT: `role` is accepted for call-site compatibility but is
 *  NEVER trusted — it used to short-circuit to true for a claimed
 *  "admin" role without checking the sheet at all, which meant the
 *  admin bypass (the single highest-privilege case) was the one path
 *  this function DIDN'T actually verify. Every check now resolves the
 *  real row and its real ROLE/STATUS columns instead. */
function employeeHasModule_(name, role, moduleId) {
  const sheet = ensureEmployeesSheet_();
  const data = sheet.getDataRange().getValues();
  const nameLower = (name || "").trim().toLowerCase();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0].toString().trim().toLowerCase() === nameLower) {
      const status = (data[i][3] || "enabled").toString().trim().toLowerCase();
      if (status === "disabled") return false;
      const actualRole = (data[i][2] || "employee").toString().trim().toLowerCase();
      if (actualRole === "admin") return true;
      const modules = (data[i][4] || "").toString().trim();
      return modules.split(",").map(s => s.trim()).includes(moduleId);
    }
  }
  return false;
}

/**
 * For Portals (People → Permissions), asked inside Cloudflare only; never add it to PAGE_API_. What this login may do here:
 * { role, perms }, or null when it is gone. set = the new { role, perms }. What is finer than this is kept and checked by the front door
 * (cloud/shared/rights).
 */
function rightsNative_(id, set) {
  const sheet = ensureEmployeesSheet_(), data = sheet.getDataRange().getValues(), i = data.findIndex((r, n) => n > 0 && String(r[0]).trim() === id);
  if (i < 0) return null;
  if (set) { sheet.getRange(i + 1, 3).setValue(set.role); sheet.getRange(i + 1, 5).setValue(set.perms.join(",")); return set; }
  return { role: String(data[i][2] || "employee").trim().toLowerCase(), perms: String(data[i][4] || "").split(",").map(s => s.trim()).filter(Boolean) };
}

/** True only if `name` is an enabled admin in the EMPLOYEES sheet RIGHT
 *  NOW — resolved fresh from the sheet every call, never from a
 *  client-supplied role string. Use this to gate actions that must be
 *  admin-only (employee management, SKU Master, warehouses, RO
 *  settings), the same way employeeHasModule_ gates module-based ones. */
function isRequesterAdmin_(name) {
  const sheet = ensureEmployeesSheet_();
  const data = sheet.getDataRange().getValues();
  const nameLower = (name || "").trim().toLowerCase();
  for (let i = 1; i < data.length; i++) {
    if (data[i][0].toString().trim().toLowerCase() === nameLower) {
      const status = (data[i][3] || "enabled").toString().trim().toLowerCase();
      if (status === "disabled") return false;
      return (data[i][2] || "employee").toString().trim().toLowerCase() === "admin";
    }
  }
  return false;
}

function deleteShipmentRecord(id, requesterName, requesterRole) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_DELETE")) {
      return { success: false, message: "You do not have permission to delete shipments." };
    }
    const sheet = ensureShipmentsSheet_();
    const data = sheet.getDataRange().getValues();
    for (let i = 1; i < data.length; i++) {
      if (data[i][SHIP_COLS.ID - 1] === id) {
        const entryDate = formatDateForCompare_(data[i][SHIP_COLS.DATE - 1]);
        const employee  = data[i][SHIP_COLS.EMPLOYEE - 1];
        const platform  = data[i][SHIP_COLS.PLATFORM - 1];
        const city      = data[i][SHIP_COLS.CITY - 1];
        const poNumber  = (data[i][SHIP_COLS.PO_NUMBER - 1] || "").toString().trim(); // MUST be stringified: a purely-numeric PO Number (e.g. Blinkit's long digit-only POs) can be stored as an actual Number by Sheets, and fullyCancelPo_ below does a strict string comparison against the PO sheet — comparing a raw number to a string never matches, silently canceling nothing
        const invoiceNumber = data[i][SHIP_COLS.INVOICE_NUMBER - 1];
        sheet.getRange(i + 1, SHIP_COLS.DELETED).setValue(true);
        // Permanently void this shipment's invoice number so it can
        // never be reused — a shipment that had a full RO Invoice was
        // already protected (that row in RO_INVOICES is untouched by a
        // delete), but a shipment with just a plain invoice number and
        // no formal RO Invoice was not, until now.
        if (invoiceNumber) recordCancelledInvoiceNumber_(invoiceNumber, id, "SHIPMENT_DELETED", requesterName);

        // Void this shipment's PO entirely (marks every line CANCELLED)
        // so a deleted shipment leaves nothing selectable in the New
        // Shipment dropdown — it does NOT silently reopen the PO for
        // reuse. Uses fullyCancelPo_, NOT validateAndUpdatePoShipped_ —
        // that function's monotonic-status rule (deliberately, for the
        // EDIT case) never lets a line go back to OPEN once FULFILLED.
        // See fullyCancelPo_ for why voiding on a full delete is safe.
        // Applies to any PO-driven platform (Blinkit, Zepto, Swiggy).
        const deletePlatformLower = (platform || "").toString().trim().toLowerCase();
        if (poPlatformConfig_(deletePlatformLower) && poNumber) {
          fullyCancelPo_(deletePlatformLower, poNumber);
        }

        // Give back everything this shipment had deducted from Inventory.
        const invRes = reverseShipmentInventory_(id, entryDate, employee, platform, city, poNumber);

        // The reversal above gives back this shipment's ENTIRE
        // originally-ledgered packed quantity — but if it was already
        // adjusted (Adjustment Block — see adjustShipmentQuantities),
        // whatever was marked short was ALREADY given back once, via
        // the adjustment's own separate stock-IN
        // (pushAdjustmentToInventory_, deliberately off-ledger so a
        // later EDIT wouldn't re-deduct it). Without this, that
        // already-returned quantity gets credited to stock a SECOND
        // time here: once by the adjustment, once again by the full
        // reversal above that has no idea the adjustment ever
        // happened. Push a matching compensating Outward now to cancel
        // that double-credit — see reverseAdjustmentFromInventory_.
        const existingAdjustments = parseShipmentAdjustments_(data[i][SHIP_COLS.ADJUSTMENTS_JSON - 1]);
        const adjustedBySku = sumAdjustmentsBySku_(existingAdjustments);
        let adjRevRes = { success: true, message: "" };
        if (Object.keys(adjustedBySku).length) {
          const adjComment = buildShipmentComment_(platform, city, poNumber, "Shipment Deleted (Adjustment Reversed)");
          adjRevRes = reverseAdjustmentFromInventory_(id, adjustedBySku, requesterName, adjComment);
        }

        const warnings = [];
        if (invRes.success === false) warnings.push("Inventory reversal failed: " + invRes.error);
        if (adjRevRes.success === false) warnings.push("Adjustment reversal failed: " + adjRevRes.message);
        const inventoryWarning = warnings.length
          ? warnings.join(" ") + " (stock may not be fully restored — please retry or adjust manually)"
          : "";
        return { success: true, inventoryWarning };
      }
    }
    return { success: false, message: "Shipment not found: " + id };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// ════════════════════════════════════════════════════════════════
//  BLINKIT / ZEPTO PO MANAGEMENT
//  Sheets: BLINKIT_PO, ZEPTO_PO (same 14-column layout)
// ════════════════════════════════════════════════════════════════

const PO_COLS = {
  PO_NUMBER:1, WAREHOUSE:2, UPLOAD_DATE:3, EXPIRY_DATE:4,
  UPLOADED_BY:5, ITEM_CODE:6, UPC:7, DESCRIPTION:8,
  MRP:9, LANDING_RATE:10, GST_PCT:11, PO_QTY:12,
  SHIPPED_QTY:13, STATUS:14,
  SHORT_REASON:16, // Blinkit / Zepto / Swiggy: why a line was shipped short (asked on Box Details / JPG); the Blinkit Planner copies it into its month-tab cell note
  SHORT_REASON_QTY:17, // how many were short when that reason was given: a different shortfall (shipment edited) asks again
  IS_DUMMY:15 // Blinkit-only "Dummy Order" flag set at PO upload time — see uploadBlinkitPo. Always blank/false for Zepto/Swiggy.
};

/** Every "PO-driven" platform (one where a PO is uploaded first, and
 *  shipments are then built by picking SKUs FROM that PO) is registered
 *  here with its own PO sheet and its own SKU_MASTER item-id field.
 *  validateAndUpdatePoShipped_, getPoFulfillmentMap_impl_, and the
 *  unmapped-SKU helpers below are all written generically against this
 *  config instead of being duplicated per platform — adding a third
 *  PO-driven platform later means adding one entry here plus its own
 *  parser/upload/list functions, not touching the shared logic. */
const PO_PLATFORM_CONFIG = {
  blinkit: { sheetName: SHEET_BLINKIT_PO, itemIdField: 'blinkitItemId' },
  zepto:   { sheetName: SHEET_ZEPTO_PO,   itemIdField: 'zeptoItemId'  },
  swiggy:  { sheetName: SHEET_SWIGGY_PO,  itemIdField: 'swiggyItemId' }
};
function poPlatformConfig_(platform) {
  return PO_PLATFORM_CONFIG[(platform || '').toString().trim().toLowerCase()] || null;
}

/** platform defaults to 'blinkit' so every existing call site (written
 *  before Zepto PO support existed) keeps working unchanged. */
function ensurePoSheet_(platform) {
  const cfg = poPlatformConfig_(platform || 'blinkit') || PO_PLATFORM_CONFIG.blinkit;
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(cfg.sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(cfg.sheetName);
    sheet.appendRow([
      "PO_NUMBER","WAREHOUSE","UPLOAD_DATE","EXPIRY_DATE","UPLOADED_BY",
      "ITEM_CODE","UPC","DESCRIPTION","MRP","LANDING_RATE","GST_PCT",
      "PO_QTY","SHIPPED_QTY","STATUS","IS_DUMMY"
    ]);
  } else if (sheet.getLastColumn() < PO_COLS.IS_DUMMY) {
    // Self-heal: PO sheets created before the Dummy Order feature existed
    // are missing this column — add the header so new uploads have
    // somewhere to write it. Existing rows are simply blank (falsy) there.
    sheet.getRange(1, PO_COLS.IS_DUMMY).setValue("IS_DUMMY");
  }
  return sheet;
}

// ── SHORT-SHIPPED REASONS (Blinkit) ─────────────────────────────
// When a Blinkit shipment sends less than the PO quantity of a line, the
// Box Details / JPG buttons first ask why (popup in Index.html). The reason
// is kept on the PO line (BLINKIT_PO → SHORT_REASON). The Blinkit Planner
// reads it with its Shipment Manager sync and puts it in the red cell's note
// in its month tab. Once an edit ships the line in full, the reason is
// cleared here (applyPoShipment_) and the Planner removes its note.

/** Adds the SHORT_REASON / SHORT_REASON_QTY headings to BLINKIT_PO if they are not there yet. */
function ensureShortReasonCol_(sheet) {
  if (sheet.getMaxColumns() < PO_COLS.SHORT_REASON_QTY) sheet.insertColumnsAfter(sheet.getMaxColumns(), PO_COLS.SHORT_REASON_QTY - sheet.getMaxColumns());
  const h = sheet.getRange(1, PO_COLS.SHORT_REASON, 1, 2);
  const v = h.getValues()[0];
  if (String(v[0] || '').trim() !== 'SHORT_REASON' || String(v[1] || '').trim() !== 'SHORT_REASON_QTY') h.setValues([['SHORT_REASON', 'SHORT_REASON_QTY']]);
}

/** poNumbers → JSON { po: [{ itemCode, sku, description, poQty, shippedQty, short, reason, reasonShort }] } — only the lines
 *  shipped short (less than the PO quantity, not cancelled) of non-dummy Blinkit POs. Returned as a JSON string
 *  (see getPoLineItems: arrays of objects can arrive corrupted otherwise). */
function getBlinkitShortLines(poNumbers, platform) {
  maint_();
  return JSON.stringify(getBlinkitShortLines_(poNumbers, platform));
}
/** platform: 'blinkit' (default), 'zepto' or 'swiggy' — their PO sheets have the same columns. */
function getBlinkitShortLines_(poNumbers, platform) {
  const want = {};
  (poNumbers || []).forEach(p => { const k = String(p || '').trim(); if (k) want[k] = 1; });
  const out = {};
  if (!Object.keys(want).length) return out;
  const cfg = poPlatformConfig_(platform || 'blinkit') || PO_PLATFORM_CONFIG.blinkit;
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(cfg.sheetName);
  if (!sheet || sheet.getLastRow() < 2) return out;
  const width = Math.min(sheet.getLastColumn(), PO_COLS.SHORT_REASON_QTY); // no SHORT_REASON column yet = no reasons yet
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, width).getValues();
  const skuOf = {};
  try { getSkuData().forEach(s => { if (s.sku && s[cfg.itemIdField]) skuOf[s[cfg.itemIdField].toString().trim()] = s.sku; }); } catch (e) { /* names fall back to the PO description */ }
  data.forEach(r => {
    const po = String(r[PO_COLS.PO_NUMBER - 1] || '').trim();
    if (!want[po]) return;
    if (String(r[PO_COLS.STATUS - 1] || '').trim().toUpperCase() === 'CANCELLED') return;
    if (r[PO_COLS.IS_DUMMY - 1] === true || String(r[PO_COLS.IS_DUMMY - 1]).toUpperCase() === 'TRUE') return;
    const poQty = parseInt(r[PO_COLS.PO_QTY - 1], 10) || 0, shipped = parseInt(r[PO_COLS.SHIPPED_QTY - 1], 10) || 0;
    if (poQty <= 0 || shipped >= poQty) return;
    const itemCode = String(r[PO_COLS.UPC - 1] || r[PO_COLS.ITEM_CODE - 1] || '').trim(); // UPC column holds the Item Code (see uploadBlinkitPo)
    (out[po] = out[po] || []).push({
      itemCode: itemCode, sku: skuOf[itemCode] || '', description: String(r[PO_COLS.DESCRIPTION - 1] || '').trim(),
      poQty: poQty, shippedQty: shipped, short: poQty - shipped, reason: String(r[PO_COLS.SHORT_REASON - 1] == null ? '' : r[PO_COLS.SHORT_REASON - 1]).trim(),
      reasonShort: parseInt(r[PO_COLS.SHORT_REASON_QTY - 1], 10) || 0 // a reason counts only while the shortfall is the same
    });
  });
  return out;
}

/** Saves why lines were shipped short: reasons = [{ itemCode, reason }]. Only lines still short are written. */
function saveBlinkitShortReasons(poNumber, reasons, employee, platform) {
  maint_();
  const po = String(poNumber || '').trim();
  if (!po || !Array.isArray(reasons) || !reasons.length) return { success: false, message: 'Nothing to save.' };
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const cfg = poPlatformConfig_(platform || 'blinkit') || PO_PLATFORM_CONFIG.blinkit;
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(cfg.sheetName);
    if (!sheet) return { success: false, message: 'No ' + cfg.sheetName + ' sheet.' };
    ensureShortReasonCol_(sheet);
    const want = {};
    reasons.forEach(x => { const k = String(x && x.itemCode || '').trim(); if (k) want[k] = String(x.reason || '').trim().slice(0, 300); });
    const data = sheet.getRange(2, 1, Math.max(1, sheet.getLastRow() - 1), PO_COLS.SHORT_REASON_QTY).getValues();
    const cells = [];
    data.forEach((r, i) => {
      if (String(r[PO_COLS.PO_NUMBER - 1] || '').trim() !== po) return;
      if (String(r[PO_COLS.STATUS - 1] || '').trim().toUpperCase() === 'CANCELLED') return;
      const itemCode = String(r[PO_COLS.UPC - 1] || r[PO_COLS.ITEM_CODE - 1] || '').trim();
      if (!(itemCode in want)) return;
      const poQty = parseInt(r[PO_COLS.PO_QTY - 1], 10) || 0, shipped = parseInt(r[PO_COLS.SHIPPED_QTY - 1], 10) || 0;
      if (shipped >= poQty) return;
      if (!want[itemCode]) return; // a reason is required
      cells.push({ row: i + 2, v: [want[itemCode], poQty - shipped] });
    });
    cells.forEach(c => sheet.getRange(c.row, PO_COLS.SHORT_REASON, 1, 2).setValues([c.v]));
    return { success: true, saved: cells.length, by: String(employee || '') };
  } finally { lock.releaseLock(); }
}

function toDateString_(val) {
  if (!val) return "";
  if (val instanceof Date) {
    const y = val.getFullYear();
    const m = String(val.getMonth()+1).padStart(2,"0");
    const d = String(val.getDate()).padStart(2,"0");
    return y+"-"+m+"-"+d;
  }
  return String(val);
}

/** Parse plain text (extracted by PDF.js in the browser) from a Blinkit RO PDF.
 *
 *  We only need two things per item: the Item Code and the Qty — Item Code
 *  is exactly what SKU_MASTER's BLINKIT column stores, so it's what we
 *  match against later (not the barcode/UPC, which we no longer bother
 *  extracting at all).
 *
 *  The app's own extractPdfText_ (client-side) groups text items by
 *  y-coordinate into lines, then joins lines with spaces. That means the
 *  item's FIRST visual line — serial, Item Code, the first fragment of
 *  HSN/UPC, the start of the product description, AND its full numeric
 *  block (IGST%, CESS%, Tax Amt, Landing Rate, Qty, MRP, Total Amt) — all
 *  land on one text line, space-separated, while the wrapped remainder of
 *  the description (and the oddly per-character-per-line "ADDT.CESS"
 *  column) spill onto later lines we don't need to touch. So the primary
 *  strategy here is simply: find each such line, and read Qty as the 3rd
 *  number from the end of it (Landing Rate, Qty, MRP, Total Amt is always
 *  the trailing order).
 *
 *  PDF.js layout isn't perfectly consistent across every PDF/version
 *  though — some extractions collapse whitespace entirely instead of
 *  preserving lines (columns glued into one run of characters with no
 *  separators at all). For that case we fall back to a second strategy
 *  that recovers Qty from Total Amt = Landing Rate × Qty using the
 *  decimal points, which survive extraction more reliably than spaces.
 */

/** Attempts to auto-detect which saved warehouse a freshly-parsed PO
 *  belongs to, from facility-identifying text that's already present in
 *  every PO PDF — a Blinkit facility name line ("BCPL - Hyderabad H3
 *  Feeder warehouse"), a Zepto bracketed facility code ("(BLR135M)"),
 *  or a Swiggy "Pod Name" field ("Pod Name: MUM FC22"). GST No./GSTIN
 *  and pincode are pulled too, as a secondary cross-check.
 *
 *  Matches, in order of trust: (1) the facility text against a saved
 *  warehouse's CODE (exact, case-insensitive — this is what CODE is
 *  for), (2) the facility text against a warehouse's NAME as a loose
 *  substring match (needed for Blinkit, whose facility line is a full
 *  phrase rather than a short code; narrowed by GST No. if more than
 *  one NAME matches), (3) GST No. + pincode together, as a last resort
 *  when neither CODE nor NAME line up with anything saved.
 *
 *  Never guesses past one confident match — if a tier finds zero or
 *  more than one candidate it falls through to the next tier, and if
 *  all three tiers come up empty this returns matched:false (but still
 *  reports whatever facility text/GST/pincode WAS found, so the upload
 *  UI can show it as a hint even when it can't auto-select anything —
 *  that's also how an admin knows what to put in a warehouse's CODE
 *  field to make future uploads from that facility auto-detect). This
 *  only ever pre-fills the warehouse dropdown — it's never used to skip
 *  warehouse selection outright, so a wrong/no match just falls back to
 *  today's fully-manual picker. */
function matchWarehouseFromPoText_(platform, text) {
  const t = (text || "").toString();
  let facilityCode = "", gstin = "", pincode = "";

  if (platform === 'blinkit') {
    // The facility line sits right before "Blinkit SPOC Name" in every
    // sample seen so far — e.g. "BCPL - Hyderabad H3 Feeder warehouse"
    // or "BCPL - Faridabad Feeder". It does NOT reliably end in the
    // word "warehouse" (that Faridabad example doesn't), so anchor on
    // POSITION (the last non-blank header line before the SPOC marker)
    // rather than on specific trailing words, which silently found
    // nothing for any facility whose line happened not to say
    // "warehouse". Strips a leading "XXXX - " entity-code prefix (e.g.
    // "BCPL - ") when present, keeping just the facility part itself.
    const spocIdx = t.search(/Blinkit\s*SPOC\s*Name/i);
    const header = spocIdx > 0 ? t.slice(0, spocIdx) : t.slice(0, 400);
    const headerLines = header.split('\n').map(l => l.trim()).filter(Boolean);
    const facLine = headerLines.length ? headerLines[headerLines.length - 1] : '';
    const facMatch = facLine.match(/^[A-Za-z0-9.&]+\s*-\s*(.+)$/);
    facilityCode = facMatch ? facMatch[1].trim() : facLine;
    const deliveredIdx = t.search(/Delivered\s*To/i);
    const itemsIdx = t.search(/Item\s*\n?\s*Code\s*\n?\s*HSN/i);
    const seg = deliveredIdx >= 0 ? t.slice(deliveredIdx, itemsIdx > deliveredIdx ? itemsIdx : deliveredIdx + 600) : "";
    const gstMatch = seg.match(/GST\s*No\.?\s*:?\s*([0-9A-Z]{15})/i);
    if (gstMatch) gstin = gstMatch[1].trim().toUpperCase();
    const pinMatches = seg.match(/\b\d{6}\b/g);
    if (pinMatches && pinMatches.length) pincode = pinMatches[pinMatches.length - 1];
  } else if (platform === 'zepto') {
    const shipIdx = t.search(/Shipping\s*Address/i);
    const itemsIdx = t.search(/\bSr\.?\s*Material\s*Code/i);
    const seg = shipIdx >= 0 ? t.slice(shipIdx, itemsIdx > shipIdx ? itemsIdx : shipIdx + 500) : t.slice(0, 800);
    const codeMatch = seg.match(/\(([A-Z]{2,6}\d{1,4}[A-Z]?)\)/);
    if (codeMatch) facilityCode = codeMatch[1].trim().toUpperCase();
    const gstMatch = seg.match(/GSTIN\s*:?\s*([0-9A-Z]{15})/i);
    if (gstMatch) gstin = gstMatch[1].trim().toUpperCase();
    const pinMatches = seg.match(/\b\d{6}\b/g);
    if (pinMatches && pinMatches.length) pincode = pinMatches[pinMatches.length - 1];
  } else if (platform === 'swiggy') {
    const podMatch = t.match(/Pod\s*Name\s*:?\s*([A-Za-z0-9 \-]+?)(?=\s*GSTIN|\n|$)/i);
    if (podMatch) facilityCode = podMatch[1].trim();
    const podIdx = podMatch ? t.indexOf(podMatch[0]) : -1;
    const seg = podIdx >= 0 ? t.slice(Math.max(0, podIdx - 300), podIdx + 300) : t.slice(0, 800);
    const gstMatch = seg.match(/GSTIN\s*:?\s*([0-9A-Z]{15})/i);
    if (gstMatch) gstin = gstMatch[1].trim().toUpperCase();
    const pinMatches = seg.match(/\b\d{6}\b/g);
    if (pinMatches && pinMatches.length) pincode = pinMatches[pinMatches.length - 1];
  } else {
    return { matched: false };
  }

  const platUpper = platform.toUpperCase();
  const candidates = getBlinkitWarehouses().filter(w => !w.platforms.length || w.platforms.includes(platUpper));
  const pickUnique = list => list.length === 1 ? list[0] : null;

  let match = null;
  if (facilityCode) {
    match = pickUnique(candidates.filter(w => w.code && w.code.toLowerCase() === facilityCode.toLowerCase()));
  }
  if (!match && facilityCode) {
    const fcLower = facilityCode.toLowerCase();
    let nameMatches = candidates.filter(w => w.name && (fcLower.includes(w.name.toLowerCase()) || w.name.toLowerCase().includes(fcLower)));
    if (nameMatches.length > 1 && gstin) {
      const narrowed = nameMatches.filter(w => w.gst && w.gst.toUpperCase() === gstin);
      if (narrowed.length) nameMatches = narrowed;
    }
    match = pickUnique(nameMatches);
  }
  if (!match && gstin) {
    let gstMatches = candidates.filter(w => w.gst && w.gst.toUpperCase() === gstin);
    if (gstMatches.length > 1 && pincode) {
      const narrowed = gstMatches.filter(w => w.pincode === pincode);
      if (narrowed.length) gstMatches = narrowed;
    }
    match = pickUnique(gstMatches);
  }

  if (match) {
    return { matched: true, warehouseKey: warehouseDisplayKey_(match), name: match.name, code: match.code, facilityCode, gstin, pincode };
  }
  return { matched: false, facilityCode, gstin, pincode };
}

function parseBlinkitRoPdf_(rawText) {
  try {
    const text = rawText.replace(/\r\n/g,"\n").replace(/\r/g,"\n");
    const poMatch = text.match(/R\.O\.?\s*Number\s*[:\-]\s*(\d{10,16})/i);
    if (!poMatch) return { success:false, message:"Could not find the R.O. Number in the extracted text. Please check the file is the correct Blinkit PO PDF." };
    const poNumber = poMatch[1].trim();
    // "date" sometimes lands on a different line than "R.O. expiry" itself
    // (column-header word-wrap artifacts), so don't require them adjacent —
    // just look for the date value within a short window after "expiry".
    const expiryMatch = text.match(/R\.O\.?\s*expiry\b[\s\S]{0,20}?:\s*([A-Za-z]+\.?\s+\d{1,2},?\s*\d{4})/i);
    const expiryDate = expiryMatch ? expiryMatch[1].trim() : "";

    let rows = parseRoRowsByLine_(text);
    if (!rows.length) rows = parseRoRowsByGluedAnchor_(text);

    rows.sort((a,b)=>a.itemCode.localeCompare(b.itemCode));
    if (!rows.length) return {success:false,message:"PDF text extracted but no item rows could be parsed. Raw text shown below.",poNumber,expiryDate,rawText:text.slice(0,3000)};
    const detectedWarehouse = matchWarehouseFromPoText_('blinkit', text);
    const skippedItemCodes = findBlinkitCodesWithoutQty_(text, rows);
    return {success:true,poNumber,expiryDate,rows,skippedItemCodes,detectedWarehouse};
  } catch(err) {
    return {success:false,message:"Parse error: "+err.message};
  }
}

/** Item Codes that are on the R.O. but didn't make it into rows (their
 *  Qty couldn't be read), so the preview warns instead of dropping them
 *  silently — same idea as Swiggy's / Zepto's skippedItemCodes. An Item
 *  Code counts when it is followed by the HSN code and then the UPC
 *  (742177...), with or without spaces (both layouts the two row
 *  parsers below read). A 7-digit Item Code whose 8th digit wrapped
 *  onto the next line isn't caught here. */
function findBlinkitCodesWithoutQty_(text, rows) {
  const have = new Set(rows.map(r => r.itemCode));
  const out = [];
  const re = /(?<!\d)([1-9]\d{7})\s*\d{5}\s*(?:\d{3}\s*)?742177/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!have.has(m[1]) && out.indexOf(m[1]) === -1) out.push(m[1]);
  }
  return out;
}

/** Primary strategy: one line per item, e.g.
 *  " 1   10254670   42033 74217751 Travalate 2-  18.00 0.00 0. 39.66 260.00 100 1299.00 26000.00"
 *  Item Code is anchored directly (serial + Item Code + HSN-first-chunk +
 *  UPC-first-chunk), then Qty is read as the 3rd-from-last number on that
 *  same line — Landing Rate, Qty, MRP, Total Amt is always the trailing
 *  order, regardless of how much description text precedes the numbers. */
/** Some R.O. PDFs (observed on the Jaipur warehouse's layout) render the
 *  Item Code column one character narrower than usual, so its LAST digit
 *  wraps onto the row's continuation line instead of staying on the main
 *  line — landing right in front of that line's other wrapped fragments
 *  (HSN's last 3 digits, UPC's last 5 digits, description continuation).
 *  Item Codes are always 8 digits (10 + 6 more), so a 7-digit capture on
 *  the main line means this wrap happened; the continuation line's very
 *  first token (a lone digit followed by non-digit content) is that
 *  missing 8th digit. Every other field needed (Qty, Landing Rate, Total
 *  Amt) already lives complete on the main line regardless, so nothing
 *  else about the existing per-line strategy needs to change. */
function parseRoRowsByLine_(text) {
  const lines = text.split('\n');
  const lineRe = /^\s*\d{1,2}\s+([1-9]\d{6,7})\s+\d{5}\s+\d{7,8}\s+(.*)$/;
  const wrappedDigitRe = /^\s*(\d)(?=\D|$)/;
  const rows = [];
  lines.forEach((line, idx) => {
    const m = line.match(lineRe);
    if (!m) return;
    let itemCode = m[1];
    if (itemCode.length === 7) {
      const cm = (lines[idx + 1] || '').match(wrappedDigitRe);
      if (cm) itemCode += cm[1];
    }
    if (itemCode.length !== 8) return; // still incomplete — don't guess further
    const nums = (m[2].match(/\d+\.\d+|\d+/g) || []).map(Number);
    if (nums.length < 5) return;
    const landingRate = nums[nums.length - 4];
    const qty = Math.round(nums[nums.length - 3]);
    const totalAmt = nums[nums.length - 1];
    // Sanity-check against the invoice arithmetic (Total Amt = Landing
    // Rate × Qty) so a row with unexpected extra numbers earlier in the
    // description doesn't silently produce a wrong Qty.
    const expected = landingRate * qty;
    if (qty > 0 && landingRate > 0 && Math.abs(expected - totalAmt) < Math.max(1, totalAmt * 0.02)) {
      if (!rows.find(r => r.itemCode === itemCode)) rows.push({ itemCode, qty, landingRate });
    }
  });
  return rows;
}

/** Fallback strategy for when PDF.js collapses whitespace entirely instead
 *  of preserving line structure (columns glued into one run of characters
 *  with zero separators). Anchors on Item Code + HSN + UPC glued together
 *  with no leading serial number — deliberately NOT capturing the row's
 *  serial digit(s), since when a row runs straight into the next with no
 *  paragraph break, a leading serial capture can "steal" trailing digits
 *  off the PREVIOUS row's Total Amt. Then recovers Qty from
 *  Total Amt = Landing Rate × Qty using decimal points, which survive
 *  extraction more reliably than spaces do. */
function parseRoRowsByGluedAnchor_(text) {
  const startIdx = text.search(/#\s*Item\s*Code/i);
  const endIdx = text.search(/Total\s*Quantity\s*:/i);
  const tableText = (startIdx >= 0 ? text.slice(startIdx) : text)
    .slice(0, endIdx >= 0 ? (endIdx - (startIdx >= 0 ? startIdx : 0)) : undefined);

  const rowRe = /([1-9]\d{7})\s*(\d{5}\s*\d{3})\s*(742177\d{1,2}\s*\d{3,4})/g;
  const anchors = [];
  let m;
  while ((m = rowRe.exec(tableText)) !== null) {
    anchors.push({ matchStart: m.index, matchEnd: m.index + m[0].length, itemCode: m[1] });
  }

  const rows = [];
  for (let a = 0; a < anchors.length; a++) {
    const cur = anchors[a];
    const chunkEnd = a + 1 < anchors.length ? anchors[a+1].matchStart : tableText.length;
    let chunk = tableText.slice(cur.matchEnd, chunkEnd);

    // The NEXT row's serial number always leaks onto the tail of this
    // chunk (glued on with zero separator, or just separated by a
    // newline) since we stopped anchoring on it. We know its exact
    // expected value (row a+2, 1-indexed) so we can strip it precisely
    // instead of guessing.
    if (a + 1 < anchors.length) {
      const nextSerial = String(a + 2);
      chunk = chunk.replace(new RegExp('\\s*' + nextSerial.replace(/\d/g, '\\$&') + '\\s*$'), '');
    }

    const read = extractQtyFromRowChunk_(chunk, true);
    const qty = read.qty;
    if (cur.itemCode && qty > 0 && !rows.find(r => r.itemCode === cur.itemCode)) {
      rows.push({ itemCode: cur.itemCode, qty, landingRate: read.landingRate });
    }
  }
  return rows;
}

/** Recovers Qty from one row's trailing numeric block using
 *  Total Amt = Landing Rate × Qty, reading Landing Rate and Total Amt off
 *  their decimal points (the last 4 periods in the chunk: TaxAmt's,
 *  LandingRate's, MRP's, TotalAmt's — in that fixed column order) rather
 *  than trying to isolate Qty's digits directly, which is ambiguous when
 *  Qty is glued straight onto MRP with no separator.
 *  Tries both 1- and 2-decimal-digit interpretations at each boundary,
 *  because Blinkit occasionally prints a trailing-zero-free amount like
 *  "71.7" instead of "71.70", which would otherwise misalign every field
 *  after it. Returns 0 if no interpretation resolves to a clean qty. */
function extractQtyFromRowChunk_(chunk, withRate) {
  // withRate: return { qty, landingRate } instead of just the qty, so the
  // PO's own landing price can be saved with the line (Tally Excel).
  const done = (q, lr) => withRate ? { qty: q, landingRate: q ? lr : 0 } : q;
  const dots = [];
  for (let i = 0; i < chunk.length; i++) if (chunk[i] === '.') dots.push(i);
  if (dots.length < 4) return done(0, 0);
  const d = dots.slice(-4); // [TaxAmt, LandingRate, MRP, TotalAmt] dots, in order
  const segBeforeLanding = chunk.slice(d[0]+1, d[1]).replace(/\s+/g,''); // TaxAmt's decimals + LandingRate's integer part
  const segBeforeMrp     = chunk.slice(d[1]+1, d[2]).replace(/\s+/g,''); // LandingRate's decimals + (ambiguous Qty+MRP-integer, unused)
  const segBeforeTotal   = chunk.slice(d[2]+1, d[3]).replace(/\s+/g,''); // MRP's decimals + TotalAmt's integer part
  const afterTotal       = chunk.slice(d[3]+1).replace(/\s+/g,'');       // TotalAmt's decimals

  let best = 0, bestIsStandard = false, bestRate = 0;
  for (const skipTax of [2,1]) {
    if (segBeforeLanding.length <= skipTax) continue;
    const landingInt = segBeforeLanding.slice(skipTax);
    for (const skipLanding of [2,1]) {
      if (segBeforeMrp.length < skipLanding) continue;
      const landingRate = parseFloat(landingInt + '.' + segBeforeMrp.slice(0, skipLanding));
      if (!landingRate) continue;
      for (const skipMrp of [2,1]) {
        if (segBeforeTotal.length <= skipMrp) continue;
        const totalInt = segBeforeTotal.slice(skipMrp);
        for (const decLen of [2,1]) {
          if (afterTotal.length < decLen) continue;
          const totalAmt = parseFloat(totalInt + '.' + afterTotal.slice(0, decLen));
          if (!totalAmt) continue;
          const qtyRaw = totalAmt / landingRate;
          const qty = Math.round(qtyRaw);
          const isStandard = skipTax===2 && skipLanding===2 && skipMrp===2 && decLen===2;
          if (qty > 0 && qty < 100000 && Math.abs(qtyRaw - qty) < 0.03) {
            // Prefer the standard (both-decimals-are-2-digits) interpretation
            // when it's valid; otherwise take the first valid fallback found.
            if (isStandard) return done(qty, landingRate);
            if (!best) { best = qty; bestIsStandard = isStandard; bestRate = landingRate; }
          }
        }
      }
    }
  }
  return done(best, bestRate);
}

/** Set of every Item Code that currently has a SKU mapping for the given
 *  platform (SKU_MASTER's BLINKIT_ITEM_ID or ZEPTO_ITEM_ID column) — i.e.
 *  an employee packing a shipment would actually be able to select a SKU
 *  that resolves to this Item Code. Used to flag PO line items that have
 *  no corresponding SKU_MASTER row yet, so ops can add the mapping
 *  BEFORE employees start packing that PO (otherwise that line item is
 *  invisible to the SKU dropdown and can never be fulfilled through the
 *  normal box-building flow). platform defaults to 'blinkit'. */
function getKnownItemIdSet_(platform) {
  const cfg = poPlatformConfig_(platform || 'blinkit') || PO_PLATFORM_CONFIG.blinkit;
  const set = new Set();
  getSkuData().forEach(s => { if (s[cfg.itemIdField]) set.add(s[cfg.itemIdField].toString().trim()); });
  return set;
}

/** Cross-references parsed PO rows against SKU_MASTER and returns the
 *  subset with no item-id mapping at all for that platform, in
 *  {itemCode,qty} shape ready to hand back to the client for display. */
function findUnmappedPoItemCodes_(rows, platform) {
  const knownIds = getKnownItemIdSet_(platform);
  return (rows||[]).filter(r => !knownIds.has(r.itemCode)).map(r => ({itemCode:r.itemCode, qty:r.qty}));
}

/** PO-NUMBER-LEVEL duplicate guard. Replaces the old per-Item-Code
 *  dedupe (which silently added whatever "new" item codes it found and
 *  only blocked if literally every item code already existed — so a
 *  slightly-different re-export of the same PO could sneak in extra
 *  rows). A PO Number is either fresh or it isn't: if ANY row already
 *  exists for it, the upload is rejected outright, no partial add.
 *  Distinguishes "Already Fulfilled" (every line closed AND a POD is on
 *  file), "Already Packed" (every line closed but no POD yet), and
 *  "Already Uploaded" (still OPEN/PARTIAL) so the warning tells the
 *  employee what actually happened to it. */
function checkPoAlreadyUploaded_(sheet, poNumber, platform) {
  const data = sheet.getDataRange().getValues();
  let found = false, allFulfilled = true;
  for (let i=1;i<data.length;i++) {
    if ((data[i][PO_COLS.PO_NUMBER-1]||"").toString().trim()!==poNumber) continue;
    const rowStatus = (data[i][PO_COLS.STATUS-1]||"").toString().trim().toUpperCase();
    if (rowStatus==="CANCELLED") continue; // voided rows don't block a fresh re-upload
    found = true;
    if (rowStatus!=="FULFILLED") allFulfilled = false;
  }
  if (!found) return {duplicate:false};
  let label = 'Uploaded';
  if (allFulfilled) label = (platform && isPoPodUploaded_(platform, poNumber)) ? 'Fulfilled' : 'Packed';
  return {duplicate:true, label, message:'PO ' + poNumber + ' is Already ' + label + '.'};
}

/** Re-uploading a PO that is already uploaded but not fully packed adds
 *  only the line items it doesn't have yet — e.g. rows an older version
 *  of a parser dropped (Zepto PO P6205588 was first saved with 7 of its
 *  9 items). Lines already there are left exactly as they are. Returns
 *  the PO's current item codes and warehouse, or null when the re-upload
 *  must be refused (Already Packed / Fulfilled). */
function existingOpenPoLines_(sheet, poNumber, dupCheck) {
  if (!dupCheck.duplicate || dupCheck.label !== 'Uploaded') return null;
  const data = sheet.getDataRange().getValues();
  const codes = new Set();
  let warehouse = '';
  for (let i=1;i<data.length;i++) {
    if ((data[i][PO_COLS.PO_NUMBER-1]||"").toString().trim()!==poNumber) continue;
    if ((data[i][PO_COLS.STATUS-1]||"").toString().trim().toUpperCase()==="CANCELLED") continue;
    codes.add((data[i][PO_COLS.ITEM_CODE-1]||"").toString().trim());
    if (!warehouse) warehouse = (data[i][PO_COLS.WAREHOUSE-1]||"").toString().trim();
  }
  return {codes, warehouse};
}

/** Server receives the plain text already extracted by PDF.js in the browser.
 *  No DriveApp needed — avoids permission errors entirely. */
function parsePoPdfBytes(rawText) {
  maint_();
  try {
    const parsed = parseBlinkitRoPdf_(rawText||"");
    if (!parsed.success) { parsed.rawText=(rawText||"").slice(0,3000); return parsed; }
    parsed._rawText = rawText;
    // Flag any Item Code in this PO that isn't mapped in SKU_MASTER yet,
    // so the upload preview can warn before the PO is even saved.
    parsed.unmappedItemCodes = findUnmappedPoItemCodes_(parsed.rows, 'blinkit');
    return parsed;
  } catch(err) { return {success:false,message:"Parse error: "+err.message}; }
}

function uploadBlinkitPo(params) {
  maint_();
  try {
    const parsed = parseBlinkitRoPdf_(params.rawText||"");
    if (!parsed.success) return parsed;
    const {poNumber,expiryDate,rows} = parsed;
    const warehouse = getWarehouseByName_(params.warehouseName);
    if (!warehouse) return {success:false,message:'Warehouse "'+params.warehouseName+'" not found. Please add it first.'};
    const sheet = ensurePoSheet_('blinkit');
    const dupCheck = checkPoAlreadyUploaded_(sheet, poNumber, 'blinkit');
    const existing = dupCheck.duplicate ? existingOpenPoLines_(sheet, poNumber, dupCheck) : null;
    if (dupCheck.duplicate && !existing) return {success:false,message:dupCheck.message};
    const addRows = existing ? rows.filter(r => !existing.codes.has(r.itemCode)) : rows; // already uploaded: only the missing lines
    // Already uploaded and still open: also fill the landing price of lines
    // saved before the price was read from the PDF (LANDING_RATE 0).
    const pricesFilled = existing ? fillMissingPoLandingRates_(sheet, poNumber, rows) : 0;
    if (existing && !addRows.length) {
      if (pricesFilled) return {success:true,poNumber,rowsAdded:0,totalRows:rows.length,pricesFilled,unmappedItemCodes:findUnmappedPoItemCodes_(rows, 'blinkit'),skippedItemCodes:parsed.skippedItemCodes||[]};
      return {success:false,message:dupCheck.message+' All '+rows.length+' of its items are already there.'};
    }
    const whName = existing && existing.warehouse ? existing.warehouse : params.warehouseName;
    const uploadDate = toDateString_(new Date());
    const uploadedBy = (params.uploadedBy||"").trim();
    // The UPC column is kept for schema/backward-compat reasons but now
    // just holds the Item Code too — Item Code is what SKU_MASTER's
    // BLINKIT column actually stores, so it's the value everything
    // downstream (checkSkuInPo_, checkPoQtyAcrossBoxes_, shipped-qty
    // deduction) matches shipment items against.
    // Dummy Order: a PO uploaded purely to get an RO Invoice from, never
    // a real fulfillment — see uploadBlinkitPo's own IS_DUMMY column and
    // createDummyRoInvoice_impl_ for what changes downstream once a
    // shipment is built against it.
    const isDummy = !!params.isDummy;
    // LANDING_RATE = the PO's own landing price for the line (tax-inclusive,
    // as printed on the R.O.); the RO Invoice / Tally Excel use it ahead of
    // SKU_MASTER's BLINKIT_LANDING_PRICE (see poLandingRates_).
    const newRows = addRows.map(r => [poNumber,whName,uploadDate,expiryDate,uploadedBy,r.itemCode,r.itemCode,"",0,Number(r.landingRate)||0,0,r.qty,0,"OPEN",isDummy]);
    if (!newRows.length) return {success:false,message:'PO '+poNumber+' has no item rows to upload.'};
    sheet.getRange(sheet.getLastRow()+1,1,newRows.length,newRows[0].length).setValues(newRows);
    invalidateOpenPosCache_('blinkit');
    // Still saved even if some Item Codes aren't mapped yet — the PO's
    // quantities need to be on record regardless, but flag them so ops
    // can add the SKU_MASTER mapping (BLINKIT_ITEM_ID column) and those items
    // become packable without needing to re-upload the PO itself.
    const unmappedItemCodes = findUnmappedPoItemCodes_(rows, 'blinkit');
    const skippedItemCodes = parsed.skippedItemCodes || [];
    return {success:true,poNumber,rowsAdded:newRows.length,totalRows:rows.length,pricesFilled,unmappedItemCodes,skippedItemCodes};
  } catch(err) { return {success:false,message:err.message}; }
}

/** Re-upload of a still-open Blinkit PO: writes the PDF's landing price
 *  onto that PO's lines whose LANDING_RATE is still blank/0 (uploaded
 *  before prices were read). Never overwrites a price already there.
 *  Returns how many lines were filled. */
function fillMissingPoLandingRates_(sheet, poNumber, rows) {
  const rateOf = {};
  (rows || []).forEach(r => { if (Number(r.landingRate) > 0) rateOf[r.itemCode] = Number(r.landingRate); });
  if (!Object.keys(rateOf).length || sheet.getLastRow() < 2) return 0;
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, PO_COLS.STATUS).getValues();
  let filled = 0;
  data.forEach((r, i) => {
    if (String(r[PO_COLS.PO_NUMBER - 1] || '').trim() !== poNumber) return;
    if (String(r[PO_COLS.STATUS - 1] || '').trim().toUpperCase() === 'CANCELLED') return;
    if (Number(r[PO_COLS.LANDING_RATE - 1]) > 0) return;
    const rate = rateOf[String(r[PO_COLS.ITEM_CODE - 1] || '').trim()];
    if (!rate) return;
    sheet.getRange(i + 2, PO_COLS.LANDING_RATE).setValue(rate);
    filled++;
  });
  return filled;
}

/** Landing price per Item Code from a Blinkit PO's own lines (BLINKIT_PO →
 *  LANDING_RATE, read from the R.O. PDF at upload). Used by the RO Invoice
 *  and Tally Excel ahead of SKU_MASTER's BLINKIT_LANDING_PRICE, so each
 *  line is billed at the price on that PO. Blinkit only (Zepto/Swiggy
 *  lines don't store a price); lines with no price (uploaded before this
 *  existed) are left out, so those fall back to SKU_MASTER. */
function poLandingRates_(platform, poNumber) {
  const out = {};
  if ((platform || '').toString().trim().toLowerCase() !== 'blinkit') return out;
  const po = String(poNumber || '').trim();
  if (!po) return out;
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_BLINKIT_PO);
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, PO_COLS.STATUS).getValues().forEach(r => {
    if (String(r[PO_COLS.PO_NUMBER - 1] || '').trim() !== po) return;
    if (String(r[PO_COLS.STATUS - 1] || '').trim().toUpperCase() === 'CANCELLED') return;
    const rate = Number(r[PO_COLS.LANDING_RATE - 1]);
    if (rate > 0) out[String(r[PO_COLS.ITEM_CODE - 1] || '').trim()] = rate;
  });
  return out;
}

// ════════════════════════════════════════════════════════════════
//  ZEPTO PO PARSING
// ════════════════════════════════════════════════════════════════

/** Parse plain text (extracted by PDF.js in the browser) from a Zepto
 *  Purchase Order PDF.
 *
 *  Zepto's PO table columns (left to right) are: Sr | Material Code |
 *  Item Description | SKU Code (an internal UUID, not used here) | HSN
 *  Code | EAN No | Quantity | MRP/RSP | Unit Base Cost | Taxable Value |
 *  CGST/SGST/IGST/CESS rate+amount pairs | Total(INR).
 *
 *  Only Material Code and Quantity are pulled out — Material Code is
 *  what gets matched against SKU_MASTER's ZEPTO_ITEM_ID column later,
 *  mirroring how Blinkit's Item Code works for Blinkit POs.
 *
 *  NOTE: this is a FIRST-PASS parser built from a single sample PO, not
 *  refined against real-world PDF.js output the way the Blinkit parser
 *  above was (see its extensive quirk comments — that one only reached
 *  its current form after several rounds of fixes against actual
 *  extracted text). If a real upload fails to find rows, or finds the
 *  wrong ones, the raw extracted text is always returned for manual
 *  review (see parseZeptoPoPdfBytes) so nothing is silently lost — please
 *  test against a couple of real Zepto POs and report back anything
 *  that comes out wrong so the extraction can be tightened up the same
 *  way Blinkit's was. */
function parseZeptoPo_(rawText) {
  try {
    // The client sends Zepto PDFs as a JSON array of [text,x,y] (see
    // extractPdfItemsJson_ in the HTML), like Swiggy's — read by column
    // in parseZeptoRowsPositional_. A plain string, or headers not found,
    // falls back to the line-based parseZeptoRows_.
    const raw = (rawText||"").toString();
    let items = null;
    try {
      const j = JSON.parse(raw);
      if (Array.isArray(j) && j.length && Array.isArray(j[0])) items = j;
    } catch(e) { /* plain text */ }
    let text, posRows = null;
    if (items) {
      // Rebuild lines (top of page first, left to right) for the PO No. /
      // expiry / warehouse scans and the line-based fallback.
      const lineMap = {};
      items.forEach(it => { (lineMap[it[2]] = lineMap[it[2]] || []).push(it); });
      text = Object.keys(lineMap).map(Number).sort((a,b)=>b-a)
        .map(y => lineMap[y].sort((a,b)=>a[1]-b[1]).map(it=>it[0]).join(' ')).join('\n');
      posRows = parseZeptoRowsPositional_(items);
    } else {
      text = raw.replace(/\r\n/g,"\n").replace(/\r/g,"\n");
    }
    const poMatch = text.match(/PO\s*No\.?\s*:?\s*([A-Za-z0-9\-\/]+)/i);
    if (!poMatch) return { success:false, message:"Could not find the PO No. in the extracted text. Please check the file is the correct Zepto PO PDF." };
    const poNumber = poMatch[1].trim();
    const expiryMatch = text.match(/PO\s*Expiry\s*Date\s*:?\s*(\d{4}-\d{2}-\d{2})/i);
    const expiryDate = expiryMatch ? expiryMatch[1].trim() : "";

    const rows = posRows && posRows.rows.length ? posRows.rows : parseZeptoRows_(text);
    const skippedItemCodes = posRows && posRows.rows.length ? posRows.skipped : [];
    if (!rows.length) return {success:false,message:"PDF text extracted but no item rows could be parsed. Raw text shown below.",poNumber,expiryDate,rawText:text.slice(0,3000)};
    const detectedWarehouse = matchWarehouseFromPoText_('zepto', text);
    return {success:true,poNumber,expiryDate,rows,skippedItemCodes,detectedWarehouse};
  } catch(err) {
    return {success:false,message:"Parse error: "+err.message};
  }
}

/** PRIMARY Zepto row reader (same idea as parseSwiggyRowsPositional_).
 *  The line-based parser below kept dropping rows whose cells sit a
 *  point or two off each other's baseline (PO P6280387 row 6, PO
 *  P6205588 rows 7 and 8), each layout needing a new regex patch.
 *  This reads by column instead: every bare 4-10 digit number under the
 *  "Material Code" header (per page) is a row, and its Quantity is the
 *  bare integer under the "Quantity" header nearest to it in height.
 *  Returns null when the headers aren't found (caller falls back to the
 *  line-based parser); else {rows, skipped}, skipped = Material Codes
 *  whose Quantity couldn't be found, surfaced rather than dropped. */
function parseZeptoRowsPositional_(items) {
  const pts = items.map(it => ({t:String(it[0]).trim(), x:+it[1], y:+it[2]}));
  const codeHeads = pts.filter(p => /^Material\s*Code$/i.test(p.t));
  const qtyHeads = pts.filter(p => /^Quantity$/i.test(p.t));
  if (!codeHeads.length || !qtyHeads.length) return null;
  const COL_TOL = 20;   // pt from the header's x (real POs: codes 6-8pt, qty 7-9pt right of it)
  const ROW_TOL = 8;    // pt between a code and its qty (real POs: <=2pt; rows are ~19pt apart)
  const PAGE = 1000;    // the client offsets each page's y by 100000, so a header only covers its own page
  const rows = [], skipped = [], seen = new Set();
  codeHeads.forEach(ch => {
    const qh = qtyHeads.reduce((b, q) => Math.abs(q.y - ch.y) < Math.abs(b.y - ch.y) ? q : b);
    const onPage = p => p.y < ch.y && p.y > ch.y - PAGE;
    pts.filter(p => onPage(p) && /^\d{4,10}$/.test(p.t) && Math.abs(p.x - ch.x) <= COL_TOL)
      .sort((a,b) => b.y - a.y)
      .forEach(c => {
        if (seen.has(c.t)) return;
        let best = null;
        pts.forEach(p => {
          if (!onPage(p) || !/^\d{1,6}$/.test(p.t) || Math.abs(p.x - qh.x) > COL_TOL) return;
          const dy = Math.abs(p.y - c.y);
          if (dy <= ROW_TOL && (!best || dy < best.dy)) best = {p, dy};
        });
        const qty = best ? parseInt(best.p.t, 10) : 0;
        seen.add(c.t);
        if (qty > 0) rows.push({ itemCode: c.t, qty }); else skipped.push(c.t);
      });
  });
  rows.sort((a,b)=>a.itemCode.localeCompare(b.itemCode));
  return { rows, skipped };
}

/** LEGACY fallback (see parseZeptoRowsPositional_ above).
 *  Real extracted text from actual Zepto PO uploads shows PDF.js keeps
 *  Sr, Material Code, and the full amounts tail (Quantity, MRP, Unit
 *  Base Cost, Taxable Value, and every rate/amount/Total column)
 *  together on ONE single backbone line — the same behavior already
 *  confirmed for Swiggy's PDFs (see parseSwiggyRows_'s comment for the
 *  full story). Only the free-text Item Description, the SKU Code (an
 *  internal UUID, unused here), and sometimes even the EAN No drift
 *  onto separate line(s) around that backbone, in no fixed position —
 *  one real PO had EAN sitting on the SAME line right after Material
 *  Code, another had it on its OWN line entirely before the Sr/backbone
 *  line. Description text itself can also contain stray numbers (e.g.
 *  "...Up to 50 kg Capacity" right before the HSN Code), which rules
 *  out anchoring on "the next lone number after Material Code".
 *
 *  BUG HISTORY:
 *  v1 recovered Material Code and EAN/Quantity as two separate
 *  whole-text regex passes zipped by nearest-preceding-index, requiring
 *  Material Code to be immediately followed by a letter — broke when
 *  Description drifted away and HSN Code (digits) followed Material
 *  Code instead.
 *  v2 anchored on the EAN barcode ("742177...") immediately followed by
 *  Quantity on the same line — broke on PO layouts where EAN sits on
 *  its own separate line, nowhere near Quantity.
 *  v3 anchored on Quantity immediately followed by three
 *  decimal-formatted amounts (MRP, Unit Base Cost, Taxable Value) on
 *  the SAME line — broke on two further real layouts: (a) a lone Sr
 *  digit landing on its own line, split from Material Code by only ~2pt
 *  of vertical drift in the PDF (too small a gap for extractPdfText_'s
 *  Y-rounding to treat as the same line), leaving Material Code to
 *  start a line with no Sr before it; (b) a whole row split across TWO
 *  physically different lines — Material Code + Taxable Value ending up
 *  on the line ABOVE, Sr + EAN + Quantity + MRP + Unit Base Cost on the
 *  line the Sr number is actually on — the same root cause as (a), just
 *  a bigger chunk of the row affected.
 *
 *  FIX: preprocessZeptoRowLines_ first stitches these split lines back
 *  together (see its own comment), THEN the same Quantity-followed-by-
 *  three-decimals anchor from v3 runs against the repaired lines. Also
 *  hardened that anchor with a leading \b: without it, a lazy scan could
 *  match a tail FRAGMENT of a longer digit run (e.g. "021110", the last
 *  six digits of HSN Code "42021110") as if it were Quantity, whenever
 *  that fragment happened to be followed by three decimals of its own —
 *  which happened for real once rows started getting stitched back
 *  together and HSN Code ended up sitting directly before Taxable
 *  Value/IGST/Total with no genuine Quantity in between them yet. */
function preprocessZeptoRowLines_(lines) {
  const merged = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Case A: this line is NOTHING but a bare Sr number — its Material
    // Code landed on the NEXT line instead of alongside it. Only merge
    // when that next line actually starts with something Material-Code
    // shaped, so this can't misfire on, say, a numbered terms-and-
    // conditions clause ("7." followed by prose) elsewhere in the PDF.
    if (/^\s*\d{1,3}\s*$/.test(line) && i + 1 < lines.length && /^\s*\d{4,10}\b/.test(lines[i + 1])) {
      merged.push(line.trim() + ' ' + lines[i + 1]);
      i++; // consumed lines[i+1] too
      continue;
    }
    // Case B: this line starts with a Sr number immediately followed by
    // an EAN (always the "742177" prefix for Travalate's own barcodes)
    // rather than a Material Code — Material Code (and often Taxable
    // Value / other amount columns) leaked onto the PRECEDING line
    // instead. Pull that previous line down onto this one.
    if (/^\s*\d{1,3}\s+742177\d{6}\b/.test(line) && merged.length) {
      merged[merged.length - 1] += ' ' + line;
      continue;
    }
    merged.push(line);
  }
  return merged;
}
function parseZeptoRows_(text) {
  const lines = preprocessZeptoRowLines_(text.split('\n'));
  const lineRe = /^\s*(?:\d{1,3}\s+)?(\d{4,10})\b.*?\b(\d{1,6})\s+\d+\.\d{2}\s+\d+\.\d{2}\s+\d+\.\d{2}/;
  const rows = [];
  const seen = new Set();
  for (const line of lines) {
    const m = line.match(lineRe);
    if (!m) continue;
    const itemCode = m[1];
    const qty = parseInt(m[2], 10);
    if (!itemCode || qty <= 0) continue;
    if (seen.has(itemCode)) continue; // dedupe if the same item somehow matches twice
    seen.add(itemCode);
    rows.push({ itemCode, qty });
  }

  // BUG HISTORY (continued from preprocessZeptoRowLines_'s own history
  // above): a real Zepto PO had its LAST item row's MRP/Unit Base
  // Cost/IGST Rate/IGST Amount cells land on lines entirely BEFORE that
  // row's own Sr/Material Code line, leaving only Quantity + a single
  // Taxable Value decimal next to the EAN on the row's own line — too
  // few consecutive decimals for the strict \d+\.\d{2} x3 anchor above
  // to recognize, so that row was silently dropped even though every
  // OTHER row on the same PO parsed fine. Rather than chase every way
  // these cells can scatter, always ALSO run the looser EAN-
  // immediately-before-Quantity fallback below (it doesn't require any
  // decimals at all, just the barcode) and fold in anything it finds
  // that the strict pass missed — never replacing the strict pass's
  // own results, which stay authoritative wherever both agree an item
  // exists, just recovering whatever rows the strict pass alone drops.
  parseZeptoRowsCrossLine_(text).forEach(r => {
    if (seen.has(r.itemCode) || r.qty <= 0) return;
    seen.add(r.itemCode);
    rows.push(r);
  });

  rows.sort((a,b)=>a.itemCode.localeCompare(b.itemCode));
  return rows;
}


/** Looser cross-line strategy, run as a supplementary pass alongside
 *  the strict per-line one above (see parseZeptoRows_) rather than only
 *  as a last resort when that pass finds nothing at all. Anchors on the
 *  EAN barcode immediately followed by Quantity, then separately
 *  recovers Material Code as the first standalone 6-10 digit integer
 *  right after each row's Sr number and right before the free-text
 *  description begins, zipping the two together by nearest-preceding-
 *  index. */
function parseZeptoRowsCrossLine_(text) {
  const eanQtyRe = /742177\d{6}\s+(\d{1,6})(?=\s|$)/g;
  const qtyMatches = [];
  let m;
  while ((m = eanQtyRe.exec(text)) !== null) {
    qtyMatches.push({ qty: parseInt(m[1],10), index: m.index });
  }
  if (!qtyMatches.length) return [];

  const codeRe = /(?:^|\s)\d{1,3}\s+(\d{6,10})\s+(?=[A-Za-z])/g;
  const codeMatches = [];
  while ((m = codeRe.exec(text)) !== null) {
    codeMatches.push({ itemCode: m[1], index: m.index });
  }
  // A row's Material Code can also land on its OWN line above the row,
  // with no Sr before it, followed directly by amount cells (real PO
  // P6280387, Sr 6: "1030350   1699.00   9628.81 ..." then "6   Office,
  // College..." on a later line). Without this the row's EAN/Quantity
  // got zipped to the previous row's code and the row was dropped.
  const bareCodeRe = /^[ \t]*(\d{6,10})[ \t]+\d+\.\d{2}\b/gm;
  while ((m = bareCodeRe.exec(text)) !== null) {
    codeMatches.push({ itemCode: m[1], index: m.index });
  }
  codeMatches.sort((a,b)=>a.index-b.index);

  const rows = [];
  const seen = new Set();
  for (let i = 0; i < qtyMatches.length; i++) {
    // This row's Material Code is the LAST code-match occurring BEFORE
    // this EAN/Quantity match's position in the text.
    let itemCode = null;
    for (let j = codeMatches.length - 1; j >= 0; j--) {
      if (codeMatches[j].index < qtyMatches[i].index) { itemCode = codeMatches[j].itemCode; break; }
    }
    if (!itemCode || qtyMatches[i].qty <= 0) continue;
    if (seen.has(itemCode)) continue; // dedupe if the same item somehow matches twice
    seen.add(itemCode);
    rows.push({ itemCode, qty: qtyMatches[i].qty });
  }
  rows.sort((a,b)=>a.itemCode.localeCompare(b.itemCode));
  return rows;
}

/** Preview step — mirrors parsePoPdfBytes. Server receives the plain
 *  text already extracted by PDF.js in the browser. */
function parseZeptoPoPdfBytes(rawText) {
  maint_();
  try {
    const parsed = parseZeptoPo_(rawText||"");
    if (!parsed.success) { parsed.rawText=(rawText||"").slice(0,3000); return parsed; }
    parsed._rawText = rawText;
    parsed.unmappedItemCodes = findUnmappedPoItemCodes_(parsed.rows, 'zepto');
    return parsed;
  } catch(err) { return {success:false,message:"Parse error: "+err.message}; }
}

/** Mirrors uploadBlinkitPo — see its comments for the shared reasoning
 *  (UPC column doubling as Item Code, unmapped-item-code flagging,
 *  dedupe-by-existing-Item-Code logic). */
function uploadZeptoPo(params) {
  maint_();
  try {
    const parsed = parseZeptoPo_(params.rawText||"");
    if (!parsed.success) return parsed;
    const {poNumber,expiryDate,rows} = parsed;
    const warehouse = getWarehouseByName_(params.warehouseName);
    if (!warehouse) return {success:false,message:'Warehouse "'+params.warehouseName+'" not found. Please add it first.'};
    const sheet = ensurePoSheet_('zepto');
    const dupCheck = checkPoAlreadyUploaded_(sheet, poNumber, 'zepto');
    const existing = dupCheck.duplicate ? existingOpenPoLines_(sheet, poNumber, dupCheck) : null;
    if (dupCheck.duplicate && !existing) return {success:false,message:dupCheck.message};
    const addRows = existing ? rows.filter(r => !existing.codes.has(r.itemCode)) : rows; // already uploaded: only the missing lines
    if (existing && !addRows.length) return {success:false,message:dupCheck.message+' All '+rows.length+' of its items are already there.'};
    const whName = existing && existing.warehouse ? existing.warehouse : params.warehouseName;
    const uploadDate = toDateString_(new Date());
    const uploadedBy = (params.uploadedBy||"").trim();
    const newRows = addRows.map(r => [poNumber,whName,uploadDate,expiryDate,uploadedBy,r.itemCode,r.itemCode,"",0,0,0,r.qty,0,"OPEN",false]); // Dummy Order is Blinkit-only — always false here
    if (!newRows.length) return {success:false,message:'PO '+poNumber+' has no item rows to upload.'};
    sheet.getRange(sheet.getLastRow()+1,1,newRows.length,newRows[0].length).setValues(newRows);
    invalidateOpenPosCache_('zepto');
    const unmappedItemCodes = findUnmappedPoItemCodes_(rows, 'zepto');
    const skippedItemCodes = parsed.skippedItemCodes || [];
    return {success:true,poNumber,rowsAdded:newRows.length,totalRows:rows.length,unmappedItemCodes,skippedItemCodes};
  } catch(err) { return {success:false,message:err.message}; }
}

// ════════════════════════════════════════════════════════════════
//  SWIGGY PO PARSING
// ════════════════════════════════════════════════════════════════

/** Parse plain text (extracted by PDF.js in the browser) from a Swiggy
 *  Instamart Purchase Order PDF — issued by "Jupiter Kart Private
 *  Limited" (Swiggy Instamart's registered PO entity; the PDF itself
 *  never says "Swiggy").
 *
 *  Swiggy's PO table columns (left to right) are: # | Item Code |
 *  Description | HSNCode | Qty | MRP | Unit Base Cost | Taxable Value |
 *  CGST rate+amt | SGST/UGST rate+amt | IGST rate+amt | CESS rate+amt |
 *  Additional Cess | Total (INR).
 *
 *  Only Item Code and Qty are pulled out — same scope as the Zepto
 *  parser above, and for the same reason (Landing Rate is entered
 *  manually into SKU_MASTER's SWIGGY_LANDING_PRICE column, not read off
 *  the PO).
 *
 *  NOTE: this is a FIRST-PASS parser built from a single sample PO —
 *  see parseZeptoPo_'s comment above for why (only Blinkit's parser has
 *  been hardened against real-world PDF.js quirks so far). If a real
 *  upload fails to find rows, or finds the wrong ones, the raw
 *  extracted text is always returned for manual review (see
 *  parseSwiggyPoPdfBytes) so nothing is silently lost — please test
 *  against a couple of real Swiggy POs and report back anything that
 *  comes out wrong so the extraction can be tightened up. */
/** The client sends Swiggy PDFs as a JSON array of [text,x,y] triples
 *  now (see extractPdfItemsJson_ in the HTML) rather than pre-joined
 *  text lines — see parseSwiggyRowsPositional_ for the full rationale.
 *  This detects that format and routes to the positional parser;
 *  anything else (a plain string, or JSON parsing failing for any
 *  reason) falls back to the legacy line-based parseSwiggyRows_ below,
 *  so this never becomes a hard dependency on the client having sent
 *  the new format. */
function parseSwiggyPo_(rawText) {
  try {
    const raw = (rawText||"").toString();
    let items = null;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length && Array.isArray(parsed[0])) items = parsed;
    } catch(e) { /* not JSON — legacy plain-text path below */ }

    let flatText, parsedRows;
    if (items) {
      // Reading order for the simple PO No./Expiry Date regex scans
      // below: top of page first (descending native y — PDF.js y
      // increases upward), left to right within a tie.
      flatText = items.slice().sort((a,b)=>b[2]-a[2] || a[1]-b[1]).map(it=>it[0]).join(' ');
      parsedRows = parseSwiggyRowsPositional_(items);
      if (!parsedRows) parsedRows = parseSwiggyRows_(flatText); // couldn't even find the "Qty" column header (e.g. an unrecognized template) — fall back rather than fail outright
    } else {
      flatText = raw.replace(/\r\n/g,"\n").replace(/\r/g,"\n");
      parsedRows = parseSwiggyRows_(flatText);
    }
    const rows = parsedRows.rows;
    const skippedItemCodes = parsedRows.skipped || [];

    const poMatch = flatText.match(/PO\s*No\.?\s*:?\s*([A-Za-z0-9\-\/]+)/i);
    if (!poMatch) return { success:false, message:"Could not find the PO No. in the extracted text. Please check the file is the correct Swiggy PO PDF." };
    const poNumber = poMatch[1].trim();
    const expiryMatch = flatText.match(/PO\s*Expiry\s*Date\s*:?\s*(\d{4}-\d{2}-\d{2})/i);
    const expiryDate = expiryMatch ? expiryMatch[1].trim() : "";

    if (!rows.length) return {success:false,message:"PDF text extracted but no item rows could be parsed. Raw text shown below.",poNumber,expiryDate,rawText:flatText.slice(0,3000)};
    const detectedWarehouse = matchWarehouseFromPoText_('swiggy', flatText);
    return {success:true,poNumber,expiryDate,rows,skippedItemCodes,detectedWarehouse};
  } catch(err) {
    return {success:false,message:"Parse error: "+err.message};
  }
}

/** PERMANENT fix for the recurring "N-1 of N Swiggy PO items extracted"
 *  bug family. The flattened-text-plus-regex approach below
 *  (parseSwiggyRows_, still kept as a fallback and still used for
 *  Blinkit/Zepto) kept breaking on Swiggy PDFs because a single visual
 *  table row's Qty cell can land on a different exact baseline than the
 *  rest of the row, or a decimal value can get split across two
 *  separate text fragments — every such quirk needed its own regex
 *  patch (see the version history in parseSwiggyRows_'s comment), and
 *  each patch only fixed the one PDF it was written against.
 *
 *  This reads Qty directly from ITS OWN COLUMN instead: items is the
 *  raw [text,x,y] position of every piece of text PDF.js found on the
 *  page (native PDF coordinate space — y increases upward; the client
 *  pre-offsets each page's y so pages can never collide once flattened
 *  into one array). For each data row, Qty is simply whichever bare
 *  integer sits closest to the "Qty" header's X position — regardless
 *  of which line, baseline, or fragment it happened to land on. This is
 *  robust to every variant of the bug seen so far, and to variants that
 *  haven't shown up yet, because it was never depending on text
 *  layout/spacing in the first place.
 *
 *  Sr + Item Code detection is untouched from the original approach
 *  (leftmost Sr number immediately followed, left-to-right, by a 4-10
 *  digit code) — that part was never what broke; only Qty was.
 *
 *  Returns null (signaling the caller to fall back to parseSwiggyRows_)
 *  if the "Qty" header can't even be found — e.g. a template that
 *  doesn't say "Qty" at all — rather than guessing blindly. Otherwise
 *  returns {rows, skipped}: skipped lists any Item Code whose row was
 *  clearly identified (Sr + Item Code both found) but whose Qty
 *  couldn't be confidently located — so a row that's on the PO but
 *  didn't make it into the shipment is surfaced as a warning instead
 *  of silently vanishing, however rare that should now be. */
function parseSwiggyRowsPositional_(items) {
  const pts = items.map(it => ({t:String(it[0]), x:it[1], y:it[2]}));
  const qtyHeader = pts.find(p => p.t === 'Qty');
  if (!qtyHeader) return null;

  const sorted = pts.slice().sort((a,b) => b.y-a.y || a.x-b.x);

  // Cluster into visual rows with a Y-tolerance CHAIN: each item only
  // needs to be within STEP_TOL of the item immediately before it (not
  // the row's very first item), so a row's total baseline spread can
  // exceed STEP_TOL as long as it's made of small consecutive steps —
  // confirmed on PO GGNPO377787: ~2-5pt steps adding up to an ~8.6pt
  // total spread within one row, vs. a single ~19pt+ gap at every
  // genuine row boundary in the same PDF.
  const STEP_TOL = 6;
  const rows = [];
  let current = null;
  for (const p of sorted) {
    if (!current || (current.lastY - p.y) > STEP_TOL) {
      current = { items: [], lastY: p.y };
      rows.push(current);
    } else {
      current.lastY = p.y;
    }
    current.items.push(p);
  }

  const srRe = /^\d{1,3}$/;
  const itemCodeRe = /^\d{4,10}$/;
  const qtyRe = /^\d{1,4}$/;
  const MAX_QTY_COLUMN_DRIFT = 15; // pt — sanity cap only; every real Qty cell checked so far sits at 0pt drift from the header. Guards against ever silently grabbing an unrelated stray digit rather than genuinely locating Qty.

  const result = [];
  const skipped = [];
  const seen = new Set();
  for (const row of rows) {
    const rowSorted = row.items.slice().sort((a,b)=>a.x-b.x);
    const srIdx = rowSorted.findIndex(p => srRe.test(p.t));
    if (srIdx === -1) continue; // not a data row (header/totals/etc.)
    let itemCode = null;
    for (let k=srIdx+1; k<rowSorted.length; k++) {
      if (itemCodeRe.test(rowSorted[k].t)) { itemCode = rowSorted[k].t; break; }
      if (!/^\d/.test(rowSorted[k].t)) break; // hit non-numeric text before a code — this "row" isn't Sr+Item Code after all
    }
    if (!itemCode || seen.has(itemCode)) continue;

    let best=null, bestDist=Infinity;
    for (const p of row.items) {
      if (!qtyRe.test(p.t)) continue;
      const d = Math.abs(p.x - qtyHeader.x);
      if (d < bestDist) { bestDist = d; best = p; }
    }
    const qty = best && bestDist<=MAX_QTY_COLUMN_DRIFT ? parseInt(best.t,10) : null;
    if (!qty || qty <= 0) { skipped.push(itemCode); continue; } // Sr+Item Code found, but Qty couldn't be confidently located — surface this instead of silently dropping it
    seen.add(itemCode);
    result.push({ itemCode, qty });
  }
  result.sort((a,b)=>a.itemCode.localeCompare(b.itemCode));
  return {rows: result, skipped};
}

/** LEGACY fallback — only reached now if the client couldn't send
 *  positional data (see parseSwiggyRowsPositional_ above, which is the
 *  primary path and fixes the underlying problem this patches around).
 *  Real extracted text from this PDF template (confirmed against an
 *  actual upload) shows PDF.js keeps Sr, Item Code, HSN Code, Qty, and
 *  every rate/amount/Total column together on ONE single line — that's
 *  the row's stable "backbone". Only the free-text Description (which
 *  can run to 2-3 lines) and the odd decimal number that wraps mid-
 *  value (e.g. "13716.19" → "13716." then "19" on the next line) drift
 *  onto adjacent lines around that backbone.
 *
 *  Crucially, Description does NOT reliably appear on the backbone line
 *  itself — on one row it sat right after Item Code ("918913  Travel
 *  Toiletry Bag...") and the regex could anchor on "Item Code followed
 *  by a letter". On the very next row, Description was pushed onto the
 *  line ABOVE instead, so Item Code was followed immediately by the
 *  HSN Code (digits, not a letter) — silently breaking that anchor and
 *  dropping the row entirely. That's the actual cause of the 1-of-2
 *  items bug.
 *
 *  Fix: read each row straight off its backbone line, matching
 *  Sr + Item Code first, then locating Qty independently within the
 *  rest of that same line — never assuming what (if anything) sits
 *  between Item Code and HSN Code.
 *
 *  Qty itself is located by anchoring on "a short integer sitting
 *  immediately before a properly-formatted two-decimal number" (e.g.
 *  "50 850.00" — Qty directly followed by MRP), NOT by counting a
 *  fixed number of digits after the HSN code. The old HSN-then-Qty
 *  approach silently mis-parsed as MRP itself whenever HSN and Qty
 *  ended up tightly kerned enough for PDF.js to drop the space between
 *  them (e.g. item 918913 in PO MBJPO84034 read Qty as 850 — the MRP —
 *  instead of the real Qty of 50). Anchoring on the Qty→MRP decimal
 *  boundary instead is far more distinctive and isn't thrown off by
 *  that spacing quirk; the negative lookbehind additionally rejects a
 *  false match starting right after some OTHER number's own decimal
 *  point (e.g. mistaking the "00" tail of "850.00" for a second, bogus
 *  Qty immediately before "274.32").
 *
 *  ANOTHER real quirk (confirmed on PO GGNPO377787, item 796035): the
 *  Qty cell itself can be pushed onto its own isolated line, entirely
 *  separate from the backbone. This happens when a row's Description
 *  wraps to 2 lines and the PDF's row-height/vertical-centering pushes
 *  Qty's exact baseline a fraction of a point off from the rest of the
 *  row (e.g. Item Code at y=296.88 but Qty at y=294.58) — close enough
 *  to look identical on the page, but just far enough for PDF.js's
 *  strict per-y-coordinate line grouping to split it into its own line
 *  with nothing else on it. Other rows in the very same PDF are
 *  unaffected (their Qty sits properly on the backbone), so this can't
 *  be "fixed" by only ever looking at nearby lines — it has to fall
 *  back to it. When the backbone has no Qty next to a decimal, this
 *  looks within that row's own block (the lines between the previous
 *  and next row's backbone) for a line that is NOTHING but a bare 1-4
 *  digit number. That's a safe signal: every other column value always
 *  carries a decimal point or a '%', and Description text always
 *  carries letters, so a completely bare numeric line this close to
 *  the row can only be its stray Qty cell. */
function parseSwiggyRows_(text) {
  const lines = text.split('\n');
  const rowStartRe = /^\s*\d{1,3}\s+(\d{4,10})\b/;
  const qtyRe = /(?<!\.)\b(\d{1,6})\s+\d+\.\d{2}\b/;
  const bareIntRe = /^\d{1,4}$/;

  // First pass: locate every row's backbone line so each row's search
  // window can be scoped to "closest to this backbone, not the row
  // before or after it" — required for the isolated-Qty fallback below
  // to never accidentally borrow a stray number from a neighboring row.
  const starts = [];
  for (let i=0;i<lines.length;i++) {
    const m = lines[i].match(rowStartRe);
    if (m) starts.push({lineIdx:i, itemCode:m[1]});
  }

  const rows = [];
  const skipped = [];
  const seen = new Set();
  for (let s=0; s<starts.length; s++) {
    const {lineIdx, itemCode} = starts[s];
    if (!itemCode || seen.has(itemCode)) continue;

    // 1) Normal case: Qty sits on the same backbone line as Sr+Item Code.
    const backboneRest = lines[lineIdx].slice(lines[lineIdx].match(rowStartRe)[0].length);
    const qtyMatch = backboneRest.match(qtyRe);
    let qty = qtyMatch ? parseInt(qtyMatch[1], 10) : null;

    // 2) Fallback: Qty landed on its own isolated line somewhere in
    //    this row's block. The block spans from the midpoint between
    //    this row and the previous one, to the midpoint between this
    //    row and the next — so a stray bare-digit line always gets
    //    attributed to whichever row's backbone it's actually closest
    //    to, never one further away.
    if (!qty) {
      const blockStart = s===0 ? 0 : Math.floor((starts[s-1].lineIdx + lineIdx)/2)+1;
      const blockEnd = s===starts.length-1 ? lines.length : Math.floor((lineIdx + starts[s+1].lineIdx)/2)+1;
      for (let j=blockStart; j<blockEnd; j++) {
        const trimmed = lines[j].trim();
        if (bareIntRe.test(trimmed)) { qty = parseInt(trimmed,10); break; }
      }
    }

    if (!itemCode || !qty || qty <= 0) { skipped.push(itemCode); continue; } // Sr+Item Code found, but Qty couldn't be confidently located — surface this instead of silently dropping it
    seen.add(itemCode);
    rows.push({ itemCode, qty });
  }
  rows.sort((a,b)=>a.itemCode.localeCompare(b.itemCode));
  return {rows, skipped};
}

/** Preview step — mirrors parseZeptoPoPdfBytes. Server receives the
 *  plain text already extracted by PDF.js in the browser. */
function parseSwiggyPoPdfBytes(rawText) {
  maint_();
  try {
    const parsed = parseSwiggyPo_(rawText||"");
    if (!parsed.success) { parsed.rawText=(rawText||"").slice(0,3000); return parsed; }
    parsed._rawText = rawText;
    parsed.unmappedItemCodes = findUnmappedPoItemCodes_(parsed.rows, 'swiggy');
    return parsed;
  } catch(err) { return {success:false,message:"Parse error: "+err.message}; }
}

/** Mirrors uploadZeptoPo — see its comments (and uploadBlinkitPo's,
 *  which they in turn mirror) for the shared reasoning (UPC column
 *  doubling as Item Code, unmapped-item-code flagging, dedupe-by-
 *  existing-Item-Code logic). */
function uploadSwiggyPo(params) {
  maint_();
  try {
    const parsed = parseSwiggyPo_(params.rawText||"");
    if (!parsed.success) return parsed;
    const {poNumber,expiryDate,rows,skippedItemCodes} = parsed;
    const warehouse = getWarehouseByName_(params.warehouseName);
    if (!warehouse) return {success:false,message:'Warehouse "'+params.warehouseName+'" not found. Please add it first.'};
    const sheet = ensurePoSheet_('swiggy');
    const dupCheck = checkPoAlreadyUploaded_(sheet, poNumber, 'swiggy');
    const existing = dupCheck.duplicate ? existingOpenPoLines_(sheet, poNumber, dupCheck) : null;
    if (dupCheck.duplicate && !existing) return {success:false,message:dupCheck.message};
    const addRows = existing ? rows.filter(r => !existing.codes.has(r.itemCode)) : rows; // already uploaded: only the missing lines
    if (existing && !addRows.length) return {success:false,message:dupCheck.message+' All '+rows.length+' of its items are already there.'};
    const whName = existing && existing.warehouse ? existing.warehouse : params.warehouseName;
    const uploadDate = toDateString_(new Date());
    const uploadedBy = (params.uploadedBy||"").trim();
    const newRows = addRows.map(r => [poNumber,whName,uploadDate,expiryDate,uploadedBy,r.itemCode,r.itemCode,"",0,0,0,r.qty,0,"OPEN",false]); // Dummy Order is Blinkit-only — always false here
    if (!newRows.length) return {success:false,message:'PO '+poNumber+' has no item rows to upload.'};
    sheet.getRange(sheet.getLastRow()+1,1,newRows.length,newRows[0].length).setValues(newRows);
    invalidateOpenPosCache_('swiggy');
    const unmappedItemCodes = findUnmappedPoItemCodes_(rows, 'swiggy');
    return {success:true,poNumber,rowsAdded:newRows.length,totalRows:rows.length,unmappedItemCodes,skippedItemCodes};
  } catch(err) { return {success:false,message:err.message}; }
}

/** A PO now has three "still visible in the dropdown" phases instead of
 *  the old binary OPEN→(removed once FULFILLED):
 *    OPEN/PARTIAL → PACKED (Generate Output has closed every line to
 *    FULFILLED, but no POD photo has been uploaded yet) → removed
 *    entirely only once a POD exists for that PO. This mirrors
 *    isPoFullyFulfilled_/getPoFulfillmentMap_impl_'s "fulfilled" flag
 *    (all lines FULFILLED) but adds the POD check on top so a packed-
 *    but-undelivered PO stays visible for reference until POD is
 *    actually uploaded — see isPoPodUploaded_. */
/** A PO now has three "still visible in the dropdown" phases instead of
 *  the old binary OPEN→(removed once FULFILLED):
 *    OPEN/PARTIAL → PACKED (Generate Output has closed every line to
 *    FULFILLED, but no POD photo has been uploaded yet) → removed
 *    entirely only once a POD exists for that PO. This mirrors
 *    isPoFullyFulfilled_/getPoFulfillmentMap_impl_'s "fulfilled" flag
 *    (all lines FULFILLED) but adds the POD check on top so a packed-
 *    but-undelivered PO stays visible for reference until POD is
 *    actually uploaded — see isPoPodUploaded_.
 *
 *  PERFORMANCE: this used to do a full getDataRange().getValues() over
 *  the entire PO sheet (every OPEN/PACKED/FULFILLED/CANCELLED row ever
 *  uploaded, which only grows over time) PLUS a full PO_POD sheet scan,
 *  on every single platform switch or dropdown refresh — this is what
 *  was making the dropdown visibly slow to populate, especially right
 *  after the day's first login when nothing had warmed up yet. Results
 *  are now cached (see openPosCache_get_/openPosCache_put_) and served
 *  straight from cache on repeat calls; the actual sheet-scanning logic
 *  moved to getOpenPosForPlatform_uncached_ below, called only on a
 *  cache miss. The cache is explicitly invalidated (see
 *  invalidateOpenPosCache_) by every action that can change a PO's
 *  dropdown status: uploading a new PO, Generate Output closing one
 *  out, deleting a shipment (which voids its PO), and uploading a POD —
 *  so results stay correct in real time despite the cache. */
function getOpenPosForPlatform_(platform) {
  const cached = openPosCache_get_(platform);
  if (cached) return cached;
  const result = getOpenPosForPlatform_uncached_(platform);
  openPosCache_put_(platform, result);
  return result;
}

function getOpenPosForPlatform_uncached_(platform) {
  const sheet = ensurePoSheet_(platform);
  const data = sheet.getDataRange().getValues();
  const map = {};
  for (let i=1;i<data.length;i++) {
    const status=(data[i][PO_COLS.STATUS-1]||"").toString().trim().toUpperCase();
    if (status==="CANCELLED") continue; // voided by a shipment delete — never selectable again
    const poNum=(data[i][PO_COLS.PO_NUMBER-1]||"").toString().trim();
    if (!poNum) continue;
    if (!map[poNum]) map[poNum]={poNumber:poNum,warehouseName:(data[i][PO_COLS.WAREHOUSE-1]||"").toString().trim(),uploadDate:toDateString_(data[i][PO_COLS.UPLOAD_DATE-1]),expiryDate:(data[i][PO_COLS.EXPIRY_DATE-1]||"").toString().trim(),itemCount:0,totalQty:0,remainingQty:0,status:"OPEN",isDummy:(data[i][PO_COLS.IS_DUMMY-1]===true||data[i][PO_COLS.IS_DUMMY-1]==="TRUE"),_allFulfilled:true};
    const pq=parseInt(data[i][PO_COLS.PO_QTY-1],10)||0;
    const sq=parseInt(data[i][PO_COLS.SHIPPED_QTY-1],10)||0;
    map[poNum].itemCount++; map[poNum].totalQty+=pq; map[poNum].remainingQty+=(pq-sq);
    if (status==="PARTIAL") map[poNum].status="PARTIAL";
    if (status!=="FULFILLED") map[poNum]._allFulfilled=false;
  }
  const result=[];
  let podPoNumbers=null; // built lazily, and only ONCE per call no matter
                          // how many PACKED POs there are — see
                          // getPodPoNumberSet_ for why this replaced a
                          // per-PO isPoPodUploaded_ call here.
  for (const poNum of Object.keys(map)) {
    const entry = map[poNum];
    if (entry._allFulfilled) {
      // Generate Output has closed every line — drop it only once a POD
      // photo actually exists; otherwise keep it visible as PACKED.
      if (!podPoNumbers) podPoNumbers = getPodPoNumberSet_(platform);
      if (podPoNumbers.has(poNum)) continue;
      entry.status = "PACKED";
    }
    delete entry._allFulfilled;
    result.push(entry);
  }
  return result.sort((a,b)=>b.uploadDate.localeCompare(a.uploadDate));
}

/** Script-level cache (shared across every user, not per-session) for
 *  getOpenPosForPlatform_'s result — see that function's PERFORMANCE
 *  comment for why. TTL is a safety net, not the primary freshness
 *  mechanism: invalidateOpenPosCache_ is called explicitly by every
 *  write path that can change a PO's dropdown status, so in normal use
 *  the cache is cleared immediately when something actually changes,
 *  not after the TTL expires. The TTL just guards against any write
 *  path that isn't covered (e.g. a manual sheet edit) leaving stale
 *  data cached indefinitely. */
const OPEN_POS_CACHE_TTL_SECONDS = 600; // 10 minutes
function openPosCache_get_(platform) {
  try {
    const raw = CacheService.getScriptCache().get('openpos_'+platform);
    return raw ? JSON.parse(raw) : null;
  } catch(e) { return null; } // cache errors should never break the actual feature — just fall through to an uncached read
}
function openPosCache_put_(platform, result) {
  try {
    const json = JSON.stringify(result);
    if (json.length < 90000) CacheService.getScriptCache().put('openpos_'+platform, json, OPEN_POS_CACHE_TTL_SECONDS); // CacheService's 100KB/value limit — stay well under it; if it's ever exceeded, simply don't cache rather than error
  } catch(e) { /* caching is a pure optimization — never let it fail the actual request */ }
}
/** Called by every write path that can change what getOpenPosForPlatform_
 *  would return for this platform: a new PO upload, Generate Output
 *  closing a PO out, a shipment delete voiding a PO, or a POD upload. */
function invalidateOpenPosCache_(platform) {
  try { CacheService.getScriptCache().remove('openpos_'+platform); } catch(e) { /* non-fatal */ }
}
function getOpenBlinkitPos() { maint_(); return getOpenPosForPlatform_('blinkit'); }
function getOpenZeptoPos()   { maint_(); return getOpenPosForPlatform_('zepto'); }
function getOpenSwiggyPos()  { maint_(); return getOpenPosForPlatform_('swiggy'); }

function getPoLineItems_impl_(poNumber, platform) {
  const sheet = ensurePoSheet_(platform);
  const data = sheet.getDataRange().getValues();
  return data.slice(1).filter(r=>(r[PO_COLS.PO_NUMBER-1]||"").toString().trim()===poNumber && (r[PO_COLS.STATUS-1]||"").toString().trim().toUpperCase()!=="CANCELLED")
    .map(r=>({itemCode:(r[PO_COLS.ITEM_CODE-1]||"").toString().trim(),upc:(r[PO_COLS.UPC-1]||"").toString().trim(),description:(r[PO_COLS.DESCRIPTION-1]||"").toString().trim(),mrp:parseFloat(r[PO_COLS.MRP-1])||0,landingRate:parseFloat(r[PO_COLS.LANDING_RATE-1])||0,gstPct:parseFloat(r[PO_COLS.GST_PCT-1])||0,poQty:parseInt(r[PO_COLS.PO_QTY-1],10)||0,shippedQty:parseInt(r[PO_COLS.SHIPPED_QTY-1],10)||0,remaining:(parseInt(r[PO_COLS.PO_QTY-1],10)||0)-(parseInt(r[PO_COLS.SHIPPED_QTY-1],10)||0),status:(r[PO_COLS.STATUS-1]||"").toString().trim()}));
}

/** Public wrappers — Apps Script's automatic client-server serialization
 *  has been observed silently corrupting an ARRAY OF OBJECTS return
 *  value (exactly this shape) into unusable garbage, which the client
 *  then receives as a bare null (see redownloadRoInvoice's wrapper
 *  comment for the full story). Explicitly JSON.stringify-ing here and
 *  JSON.parse-ing on the client sidesteps that broken pathway. */
function getPoLineItems(poNumber) {
  maint_();
  return JSON.stringify(getPoLineItems_impl_(poNumber, 'blinkit'));
}
function getZeptoPoLineItems(poNumber) {
  maint_();
  return JSON.stringify(getPoLineItems_impl_(poNumber, 'zepto'));
}
function getSwiggyPoLineItems(poNumber) {
  maint_();
  return JSON.stringify(getPoLineItems_impl_(poNumber, 'swiggy'));
}

/** Fully VOIDS a PO — sets EVERY line item's STATUS to CANCELLED — used
 *  only when deleting the shipment that used it (see
 *  deleteShipmentRecord). Deliberately NOT used for shipment EDITS:
 *  validateAndUpdatePoShipped_'s "monotonic status" rule exists
 *  specifically so editing a shipment down (e.g. one line's quantity
 *  to 0) can never silently reopen a PO — a different shipment, or a
 *  different line of THIS shipment, might still genuinely depend on
 *  it staying closed.
 *
 *  This used to fully REOPEN the PO back to OPEN/qty-0, on the theory
 *  that a deleted shipment should free the PO up for reuse. In
 *  practice that meant a deleted shipment's PO silently reappeared in
 *  the New Shipment dropdown as if nothing had happened, which is
 *  confusing — a deleted shipment should leave no trace of itself
 *  selectable. So a delete now VOIDS the PO instead: CANCELLED lines
 *  are excluded everywhere (getOpenPosForPlatform_, the duplicate-PO
 *  guard, POD eligibility) and SHIPPED_QTY is left as-is for audit
 *  history. The PO Number only becomes usable again via a genuine
 *  fresh upload of that PO (checkPoAlreadyUploaded_ ignores CANCELLED
 *  rows, so re-uploading the same PO Number is allowed and adds a
 *  brand-new set of OPEN rows alongside the voided ones).
 *
 *  PO Numbers are enforced unique across active shipments
 *  (findDuplicateShipmentField_ rejects a second shipment against an
 *  already-used PO), and a PO closes in full — every line, not just
 *  the ones actually shipped — the moment ANY quantity is first
 *  shipped against it (the "closeRemaining" block below). Put
 *  together, at most ONE shipment can ever have used a given PO at a
 *  time. So deleting that one shipment can never leave some OTHER
 *  still-active shipment stranded with lines voided out from under
 *  it — there isn't one. */
function fullyCancelPo_(platform, poNumber) {
  if (!poNumber) return;
  const cfg = poPlatformConfig_(platform);
  if (!cfg) return;
  const sheet = ensurePoSheet_(platform);
  const data = sheet.getDataRange().getValues();
  const rowIdxs = [];
  for (let i = 1; i < data.length; i++) {
    if ((data[i][PO_COLS.PO_NUMBER - 1] || "").toString().trim() === poNumber) rowIdxs.push(i + 1);
  }
  if (!rowIdxs.length) return;
  // PO line items for one PO upload are appended together, so their
  // rows are normally contiguous — one setValues() call for that
  // common case, falling back to per-row writes only if they aren't
  // (defensive; avoids ever touching an unrelated row in between).
  const first = rowIdxs[0], last = rowIdxs[rowIdxs.length - 1];
  if (last - first + 1 === rowIdxs.length) {
    sheet.getRange(first, PO_COLS.STATUS, rowIdxs.length, 1).setValue("CANCELLED");
  } else {
    rowIdxs.forEach(r => sheet.getRange(r, PO_COLS.STATUS).setValue("CANCELLED"));
  }
  // Clear the shipped-quantity color-coding back to white too — mirrors
  // the green/yellow/red coloring validateAndUpdatePoShipped_ applies,
  // so a voided PO doesn't still visually look partially/fully shipped
  // on the rare occasion someone opens the raw sheet.
  const ranges = rowIdxs.map(r => sheet.getRange(r, PO_COLS.SHIPPED_QTY).getA1Notation());
  sheet.getRangeList(ranges).setBackground("#ffffff");
  invalidateOpenPosCache_(platform);
}

function validateAndUpdatePoShipped_(platform, poNumber, boxes, oldBoxes, isEdit, skuRowsOverride) {
  if (!poNumber) return {success:true,errors:[],warnings:[]};
  const cfg = poPlatformConfig_(platform);
  if (!cfg) return {success:true,errors:[],warnings:[]}; // not a PO-driven platform — nothing to validate
  const sheet=ensurePoSheet_(platform);
  const data=sheet.getDataRange().getValues();
  const poMap={};
  for (let i=1;i<data.length;i++) {
    if ((data[i][PO_COLS.PO_NUMBER-1]||"").toString().trim()!==poNumber) continue;
    if ((data[i][PO_COLS.STATUS-1]||"").toString().trim().toUpperCase()==="CANCELLED") continue; // voided rows are never shippable against
    const itemCode=(data[i][PO_COLS.UPC-1]||"").toString().trim(); // UPC column now holds Item Code — see uploadBlinkitPo/uploadZeptoPo
    if (!itemCode) continue;
    poMap[itemCode]={rowIdx:i+1,itemCode:(data[i][PO_COLS.ITEM_CODE-1]||"").toString().trim(),poQty:parseInt(data[i][PO_COLS.PO_QTY-1],10)||0,shippedQty:parseInt(data[i][PO_COLS.SHIPPED_QTY-1],10)||0};
  }
  // Box items carry the SKU name and the barcode (UPC) — neither is the
  // platform's own Item Code the PO is keyed by. Resolve SKU → Item Code
  // via SKU_MASTER's platform-specific item-id column (same field the
  // client matches against).
  // PERFORMANCE: accepts an already-read SKU_MASTER array via
  // skuRowsOverride (submitShipment reads it once and shares it with
  // syncShipmentInventory_ too) instead of re-reading the whole sheet.
  const skuToItemCode={};
  (skuRowsOverride || getSkuData()).forEach(s=>{ if (s.sku && s[cfg.itemIdField]) skuToItemCode[s.sku]=s[cfg.itemIdField].toString().trim(); });
  function sumBoxes_(bxs){const m={};(bxs||[]).forEach(box=>(box.items||[]).forEach(item=>{const ic=skuToItemCode[(item.sku||"").toString().trim()]||"";if(ic)m[ic]=(m[ic]||0)+(parseInt(item.qty,10)||0);}));return m;}
  const newQtyMap=sumBoxes_(boxes);
  const oldQtyMap=isEdit?sumBoxes_(oldBoxes):{};
  const errors=[],warnings=[];
  for (const itemCode of Object.keys(newQtyMap)) {
    const newQty=newQtyMap[itemCode]||0,oldQty=oldQtyMap[itemCode]||0,delta=newQty-oldQty;
    if (!poMap[itemCode]){warnings.push("Item "+itemCode+" is not in PO "+poNumber+" — shipping anyway.");continue;}
    if (poMap[itemCode].shippedQty+delta>poMap[itemCode].poQty)
      errors.push("Item "+itemCode+": trying to ship "+newQty+" but only "+(poMap[itemCode].poQty-poMap[itemCode].shippedQty)+" remain in PO "+poNumber+".");
  }
  if (errors.length) return {success:false,errors,warnings};
  const updates={};
  for (const itemCode of Object.keys(newQtyMap)){const d=(newQtyMap[itemCode]||0)-(oldQtyMap[itemCode]||0);if(!poMap[itemCode])continue;updates[poMap[itemCode].rowIdx]=(poMap[itemCode].shippedQty+d);}
  for (const itemCode of Object.keys(oldQtyMap)){if(newQtyMap[itemCode]!==undefined||!poMap[itemCode])continue;updates[poMap[itemCode].rowIdx]=Math.max(0,poMap[itemCode].shippedQty-(oldQtyMap[itemCode]||0));}

  // PERFORMANCE: the old version did up to 3 separate Sheets API calls
  // (SHIPPED_QTY setValue, setBackground, STATUS setValue) PER PO LINE
  // ITEM — a 10-item PO meant ~30 round-trips here alone, which is what
  // made "Generate Outputs" feel slow. Everything below is now collapsed
  // into ONE setValues() call for the SHIPPED_QTY+STATUS block, plus at
  // most 3 setBackground() calls total (one per distinct color used),
  // regardless of how many line items are touched.
  const updateRowIdxs = Object.keys(updates).map(s => parseInt(s, 10));
  const hasUpdates = updateRowIdxs.length > 0;
  // A fresh submission (isEdit=false) also force-closes every OTHER line
  // of this PO to FULFILLED (see comment further below) — fold that into
  // the same in-memory pass so it's part of the single write too.
  const closeRemaining = !isEdit && hasUpdates;

  if (hasUpdates || closeRemaining) {
    const numDataRows = data.length - 1; // excludes header
    // Start from the existing SHIPPED_QTY/STATUS values so untouched rows
    // are written back unchanged (setValues overwrites the whole block).
    const valuesBlock = data.slice(1).map(r => [r[PO_COLS.SHIPPED_QTY-1], r[PO_COLS.STATUS-1]]);
    const bgByColor = {}; // color -> array of A1 row ranges to paint

    for (const rowIdx of updateRowIdxs) {
      const newShipped = updates[rowIdx];
      valuesBlock[rowIdx-2][0] = newShipped;
      // STATUS IS MONOTONIC: once a line has been closed to FULFILLED
      // (by the original submission), later edits/deletes must NEVER
      // flip it back to OPEN — otherwise editing a shipment down to 0 on
      // one line (or deleting it) would silently reopen the whole PO in
      // the "New Shipment" dropdown, since getOpenPosForPlatform_ shows
      // a PO if ANY single line is OPEN. A PO should only ever become
      // selectable again via a brand-new PO upload, never by editing an
      // existing shipment against it.
      const alreadyFulfilled = (data[rowIdx-1][PO_COLS.STATUS-1]||"").toString().trim().toUpperCase() === "FULFILLED";
      valuesBlock[rowIdx-2][1] = (newShipped>0 || alreadyFulfilled) ? "FULFILLED" : "OPEN";
      const itemCodeForRow=(data[rowIdx-1][PO_COLS.UPC-1]||"").toString().trim();
      const entryForRow=poMap[itemCodeForRow];
      const poQty=entryForRow?entryForRow.poQty:0;
      let bg="#ffffff";
      if (poQty>0){if(newShipped===0)bg="#FFC7CE";else if(newShipped<poQty)bg="#FFEB9C";else bg="#C6EFCE";}
      (bgByColor[bg] = bgByColor[bg] || []).push(rowIdx);
    }

    // A fresh submission (isEdit=false) is a one-shot use of the PO: once
    // ANY quantity has been shipped against it, the WHOLE PO closes
    // immediately and drops out of the open-PO dropdown for everyone —
    // even if some line items still have unshipped balance. Any further
    // additions happen by editing that shipment from the Shipments tab,
    // not by re-selecting the PO fresh. This full-PO close only runs on
    // the original submission (isEdit=false) — but per the monotonic
    // rule above, editing or deleting the shipment afterward can never
    // undo it either, since a FULFILLED line is never written back to
    // OPEN. A PO stays closed forever once used; only a brand-new PO
    // upload creates fresh OPEN rows.
    if (closeRemaining) {
      for (let i=1;i<data.length;i++) {
        if ((data[i][PO_COLS.PO_NUMBER-1]||"").toString().trim()!==poNumber) continue;
        if ((data[i][PO_COLS.STATUS-1]||"").toString().trim().toUpperCase()==="CANCELLED") continue; // leave voided rows alone
        const rowIdx=i+1;
        if (updates[rowIdx]!==undefined) continue; // already set above
        valuesBlock[rowIdx-2][1] = "FULFILLED";
      }
    }

    sheet.getRange(2, PO_COLS.SHIPPED_QTY, numDataRows, 2).setValues(valuesBlock);
    // Short-shipped reasons (Blinkit): a line now shipped in full no longer needs one.
    if (sheet.getLastColumn() >= PO_COLS.SHORT_REASON) {
      const clear = updateRowIdxs.filter(rowIdx => {
        const poQty = parseInt(data[rowIdx-1][PO_COLS.PO_QTY-1], 10) || 0;
        return poQty > 0 && updates[rowIdx] >= poQty && String(data[rowIdx-1][PO_COLS.SHORT_REASON-1] || '').trim();
      });
      if (clear.length) sheet.getRangeList(clear.map(rowIdx => sheet.getRange(rowIdx, PO_COLS.SHORT_REASON, 1, Math.min(2, sheet.getLastColumn() - PO_COLS.SHORT_REASON + 1)).getA1Notation())).setValue('');
    }
    for (const color of Object.keys(bgByColor)) {
      const ranges = bgByColor[color].map(rowIdx => sheet.getRange(rowIdx, PO_COLS.SHIPPED_QTY).getA1Notation());
      sheet.getRangeList(ranges).setBackground(color);
    }
    invalidateOpenPosCache_(platform);
  }
  return {success:true,errors:[],warnings};
}

/** Reports, for every PO that's had at least one shipment against it,
 *  whether every one of its line items had its FULL ordered quantity
 *  matched (allMatched:true) or some items were left with unshipped
 *  balance when the PO was closed (allMatched:false). Purely a display
 *  concern now — see the "one-shot use" comment in
 *  validateAndUpdatePoShipped_ for why a PO can close without every
 *  item's quantity being fully matched. Used to color the Balance
 *  button in the Shipments tab (light green = fully matched, light red
 *  = left with unshipped balance) without needing a per-item status
 *  concept in the sheet itself. */
function getPoFulfillmentMap_impl_(platform) {
  const sheet=ensurePoSheet_(platform);
  const data=sheet.getDataRange().getValues();
  const map={};
  for (let i=1;i<data.length;i++) {
    const poNum=(data[i][PO_COLS.PO_NUMBER-1]||"").toString().trim();
    if (!poNum) continue;
    const status=(data[i][PO_COLS.STATUS-1]||"").toString().trim().toUpperCase();
    if (status==="CANCELLED") continue; // voided rows sit out of these stats entirely
    const pq=parseInt(data[i][PO_COLS.PO_QTY-1],10)||0;
    const sq=parseInt(data[i][PO_COLS.SHIPPED_QTY-1],10)||0;
    // "fulfilled" is stricter than allMatched: true only if EVERY line
    // of this PO has its STATUS column at FULFILLED (the monotonic,
    // never-reopens status set by validateAndUpdatePoShipped_) — used to
    // gate the Upload POD button, which should only appear once the PO
    // is truly closed out, not just "fully matched on quantity" (a PO
    // can be allMatched but still technically have an OPEN line if it
    // was never touched at all).
    if (!map[poNum]) map[poNum]={anyTouched:false,allMatched:true,fulfilled:true};
    if (sq>0) map[poNum].anyTouched=true;
    if (sq<pq) map[poNum].allMatched=false;
    if (status!=="FULFILLED") map[poNum].fulfilled=false;
  }
  return map;
}

/** Public wrappers — see redownloadRoInvoice's wrapper comment for why
 *  this explicitly JSON.stringify's instead of returning the object
 *  directly. */
function getPoFulfillmentMap() {
  maint_();
  return JSON.stringify(getPoFulfillmentMap_impl_('blinkit'));
}
function getZeptoPoFulfillmentMap() {
  maint_();
  return JSON.stringify(getPoFulfillmentMap_impl_('zepto'));
}
function getSwiggyPoFulfillmentMap() {
  maint_();
  return JSON.stringify(getPoFulfillmentMap_impl_('swiggy'));
}

// ════════════════════════════════════════════════════════════════
//  PO POD (PROOF OF DELIVERY)
//  Sheet: PO_POD — one row per platform+PO Number. The photo is stored
//  as a compressed base64 data-URL directly in the cell (client-side
//  canvas compression keeps it well under Sheets' ~50,000-char cell
//  limit) instead of via DriveApp — same "no DriveApp needed" approach
//  already used for PDF parsing above, avoids Drive sharing/permission
//  complexity entirely for a single small photo per PO.
// ════════════════════════════════════════════════════════════════
const SHEET_PO_POD = "PO_POD";
const POD_COLS = { PLATFORM:1, PO_NUMBER:2, IMAGE_DATA:3, MIME_TYPE:4, UPLOADED_BY:5, UPLOAD_DATE:6,
                   CHECK_NOTE:7, FILE_HASH:8, IMG_HASH:9 }; // 7-9: wrong-file checks (see POD CHECKS below); older rows leave them empty

function ensurePodSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_PO_POD);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_PO_POD);
    sheet.appendRow(["PLATFORM","PO_NUMBER","IMAGE_DATA","MIME_TYPE","UPLOADED_BY","UPLOAD_DATE"]);
  }
  return sheet;
}

/** PLATFORM and PO_NUMBER of every PO_POD row (header included), without the photo column. Each photo is up to
 *  45,000 characters, so reading the whole sheet moved megabytes for a lookup that needs two short columns. */
function podKeyRows_(sheet) {
  const last = sheet.getLastRow();
  return last < 1 ? [] : sheet.getRange(1, POD_COLS.PLATFORM, last, 2).getValues();
}

function findPodRow_(sheet, platform, poNumber) {
  const data = podKeyRows_(sheet);
  const plat = (platform||"").toString().toLowerCase().trim();
  for (let i=1;i<data.length;i++) {
    if ((data[i][POD_COLS.PLATFORM-1]||"").toString().toLowerCase().trim()===plat &&
        (data[i][POD_COLS.PO_NUMBER-1]||"").toString().trim()===poNumber) return i+1; // 1-based sheet row
  }
  return -1;
}

/** Same purpose as isPoPodUploaded_ but batched: reads the PO_POD sheet
 *  ONCE and returns every PO Number (for this platform) that has a POD
 *  on file, as a Set. getOpenPosForPlatform_ used to call
 *  isPoPodUploaded_ — a full PO_POD sheet scan — once per PACKED PO,
 *  which turned a dropdown load into N spreadsheet reads and was slow
 *  enough (with more than a handful of packed POs sitting around) to
 *  make the client's in-flight request outlive a newer one, so a
 *  slower/stale response could land after a faster one and flash the
 *  dropdown to the wrong (or empty) list. This does the same job in a
 *  single read regardless of how many POs need checking. */
function getPodPoNumberSet_(platform) {
  const podSheet = ensurePodSheet_();
  const data = podKeyRows_(podSheet);
  const plat = (platform||"").toString().toLowerCase().trim();
  const set = new Set();
  for (let i=1;i<data.length;i++) {
    if ((data[i][POD_COLS.PLATFORM-1]||"").toString().toLowerCase().trim()===plat) {
      set.add((data[i][POD_COLS.PO_NUMBER-1]||"").toString().trim());
    }
  }
  return set;
}

/** True if a POD photo has already been saved for this platform+PO —
 *  the final gate between PACKED (Generate Output done, still shown in
 *  the New Shipment dropdown) and truly FULFILLED (POD on file, removed
 *  from the dropdown). Used by checkPoAlreadyUploaded_ for a single
 *  PO lookup — getOpenPosForPlatform_ uses the batched
 *  getPodPoNumberSet_ instead since it needs to check many POs at once.
 *  Safe to call before the PO_POD sheet exists since ensurePodSheet_
 *  creates it on demand. */
function isPoPodUploaded_(platform, poNumber) {
  return findPodRow_(ensurePodSheet_(), platform, poNumber) > 0;
}

/** True only if every line of this PO (across the platform's PO sheet)
 *  is at STATUS=FULFILLED — mirrors the "fulfilled" flag computed in
 *  getPoFulfillmentMap_impl_, re-derived here (rather than trusting the
 *  client) so a stale page or a tampered request can't attach a POD to
 *  a PO that isn't actually closed yet. */
function isPoFullyFulfilled_(platform, poNumber) {
  const cfg = poPlatformConfig_(platform);
  if (!cfg) return false;
  const sheet = ensurePoSheet_(platform);
  const data = sheet.getDataRange().getValues();
  let found = false, allFulfilled = true;
  for (let i=1;i<data.length;i++) {
    if ((data[i][PO_COLS.PO_NUMBER-1]||"").toString().trim()!==poNumber) continue;
    const rowStatus = (data[i][PO_COLS.STATUS-1]||"").toString().trim().toUpperCase();
    if (rowStatus==="CANCELLED") continue; // voided rows don't count toward (or block) fulfillment
    found = true;
    if (rowStatus!=="FULFILLED") allFulfilled = false;
  }
  return found && allFulfilled;
}

/** Saves (or replaces, if one already exists) the POD photo for a PO.
 *  Only allowed once the PO is fully Fulfilled. imageDataUrl is the
 *  full "data:image/jpeg;base64,...." string produced client-side after
 *  canvas compression (see compressImageFile_ in the frontend). */
function uploadPod(params) {
  maint_();
  const started = Date.now();
  try {
    const platform = (params.platform||"").toString().toLowerCase().trim();
    const poNumber = (params.poNumber||"").toString().trim();
    if (!poNumber) return {success:false,message:"No PO Number given."};
    if (!poPlatformConfig_(platform)) return {success:false,message:"POD is only available for Blinkit/Zepto/Swiggy POs."};
    if (!isPoFullyFulfilled_(platform, poNumber)) return {success:false,message:"POD can only be uploaded once PO "+poNumber+" is fully Fulfilled."};
    const dispatchDate = (params.dispatchDate||"").toString().trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dispatchDate)) return {success:false,message:"Enter the Dispatch Date first."};
    const imageDataUrl = (params.imageDataUrl||"").toString();
    const mimeMatch = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,/);
    if (!mimeMatch) return {success:false,message:"No valid image received."};
    if (imageDataUrl.length > 48000) return {success:false,message:"Image too large even after compression — please retake with less detail."};
    const uploadedBy = (params.uploadedBy||"").toString().trim();
    // Wrong-file checks (see POD CHECKS below). A photo the check flagged can only be saved with the "I've looked at
    // it" tick (params.override). A photo that is already another PO's POD is only a warning; ticking "move it
    // here" (params.moveFrom) takes it off those POs, and only if it really is the same file.
    const checkLevel = (params.checkLevel||"").toString();
    if (checkLevel === "block" && params.override !== true) return {success:false,message:"This photo doesn't look like this PO's POD. Look at it, then tick the box to save it anyway."};
    const imgHash = podSha256_(imageDataUrl);
    const fileHash = /^[0-9a-f]{64}$/.test(String(params.fileHash||"")) ? String(params.fileHash) : "";
    const moveFrom = Array.isArray(params.moveFrom) ? params.moveFrom : [];
    if (moveFrom.length && !employeeHasModule_(uploadedBy, "", "SHIPMENT_POD")) return {success:false,message:"You do not have access to move a POD."};
    const now = new Date();
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    let replaced = null, moved = [], logRow = null;
    try {
      const podSheet = ensurePodSheet_();
      ensurePodExtraHeaders_(podSheet);
      if (moveFrom.length) {
        const rows = readPodRows_(podSheet);
        const want = {};
        moveFrom.forEach(m => { want[String(m.platform||"").toLowerCase().trim() + "::" + String(m.poNumber||"").trim()] = true; });
        const toDelete = rows.filter(r => want[r.platform + "::" + r.poNumber] && !(r.platform === platform && r.poNumber === poNumber) &&
          (r.imgHash === imgHash || (fileHash && r.fileHash === fileHash)));
        if (toDelete.length !== Object.keys(want).length) return {success:false,message:"That POD has changed since the check. Close this window and pick the photo again."};
        toDelete.sort((a, b) => b.row - a.row).forEach(r => {
          podSheet.deleteRow(r.row);
          moved.push(r);
          invalidateOpenPosCache_(r.platform);
          podLog_("MOVED_OUT", r.platform, r.poNumber, uploadedBy,
            "Moved to " + platform + " PO " + poNumber + ". It was uploaded by " + (r.uploadedBy || "?") + " on " + (r.uploadDate || "?") + ".");
        });
      }
      let note = String(params.checkNote || "").slice(0, 400);
      if (checkLevel === "block") note = "Saved after a warning by " + uploadedBy + ": " + note;
      // Two photos in a row the reader couldn't read: saved anyway, marked for someone to look at (Check PODs lists these).
      if (params.unclear === true) note = "Unclear, needs review. Uploaded by " + uploadedBy + " on " + toDateString_(now) + " after the photo couldn't be read twice." + (note ? " " + note : "");
      if (moved.length) note += (note ? " " : "") + "Moved from " + moved.map(r => r.platform + " PO " + r.poNumber + " (uploaded by " + (r.uploadedBy || "?") + " on " + (r.uploadDate || "?") + ")").join(", ") + " by " + uploadedBy + " on " + toDateString_(now) + ".";
      const rowValues = [platform, poNumber, imageDataUrl, mimeMatch[1], uploadedBy, toDateString_(now), note, fileHash, imgHash];
      const rowIdx = findPodRow_(podSheet, platform, poNumber);
      if (rowIdx > 0) {
        const old = podSheet.getRange(rowIdx, 1, 1, 6).getValues()[0];
        replaced = { uploadedBy: old[POD_COLS.UPLOADED_BY-1], uploadDate: toDateString_(old[POD_COLS.UPLOAD_DATE-1]) };
        podSheet.getRange(rowIdx,1,1,rowValues.length).setValues([rowValues]);
      }
      else podSheet.appendRow(rowValues);
      logRow = podLog_(replaced ? "REPLACED" : (moved.length ? "MOVED_IN" : "UPLOADED"), platform, poNumber, uploadedBy,
        (replaced ? "Replaced the POD uploaded by " + (replaced.uploadedBy || "?") + " on " + (replaced.uploadDate || "?") + ". " : "") + note);
    } finally { lock.releaseLock(); }
    invalidateOpenPosCache_(platform);
    const shipmentIds = setDispatchDateForPo_(platform, poNumber, dispatchDate);
    // How long the photo check (measured on the phone) and this save took, so slow uploads can be traced.
    if (logRow) {
      const checkMs = Number(params.checkMs) > 0 ? Number(params.checkMs) : 0;
      try { logRow.sheet.getRange(logRow.row, 7).setValue((checkMs ? "Check " + (checkMs / 1000).toFixed(1) + " s, " : "") + "save " + ((Date.now() - started) / 1000).toFixed(1) + " s"); } catch (e) {}
    }
    return {success:true, dispatchDate, shipmentIds, movedFrom: moved.map(r => ({platform: r.platform, poNumber: r.poNumber}))};
  } catch(err) { return {success:false,message:err.message}; }
}

/** Upload POD asks for the Dispatch Date: it is written to every (not deleted) shipment of that PO, the same
 *  column the 🚚 Dispatch Date button edits (setShipmentDispatchDate). Returns the shipment IDs it set. */
function setDispatchDateForPo_(platform, poNumber, ymd) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = ensureShipmentsSheet_();
    const n = sheet.getLastRow() - 1;
    if (n < 1) return [];
    const data = sheet.getRange(2, 1, n, SHIP_COLS.DISPATCH_DATE).getValues();
    const p = ymd.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
    const ids = [];
    data.forEach((r, i) => {
      if (r[SHIP_COLS.DELETED - 1] === true || r[SHIP_COLS.DELETED - 1] === "TRUE") return;
      if (String(r[SHIP_COLS.PLATFORM - 1] || '').toLowerCase().trim() !== platform) return;
      if (String(r[SHIP_COLS.PO_NUMBER - 1] || '').trim() !== poNumber) return;
      sheet.getRange(i + 2, SHIP_COLS.DISPATCH_DATE).setValue(d).setNumberFormat('yyyy-mm-dd');
      ids.push(r[SHIP_COLS.ID - 1]);
    });
    return ids;
  } finally { lock.releaseLock(); }
}

function getPod_impl_(platform, poNumber) {
  const podSheet = ensurePodSheet_();
  const rowIdx = findPodRow_(podSheet, platform, (poNumber||"").toString().trim());
  if (rowIdx<0) return {exists:false};
  const row = podSheet.getRange(rowIdx,1,1,POD_COLS.CHECK_NOTE).getValues()[0];
  return {
    exists:true,
    imageDataUrl: row[POD_COLS.IMAGE_DATA-1],
    mimeType: row[POD_COLS.MIME_TYPE-1],
    uploadedBy: row[POD_COLS.UPLOADED_BY-1],
    uploadDate: toDateString_(row[POD_COLS.UPLOAD_DATE-1]),
    checkNote: String(row[POD_COLS.CHECK_NOTE-1] || "")
  };
}
/** Public wrapper — JSON.stringify's for the same reason as
 *  getPoLineItems etc. (see that comment above). */
function getPod(platform, poNumber) {
  maint_();
  return JSON.stringify(getPod_impl_(platform, poNumber));
}

/** 🟢 WhatsApp share of a saved POD: the photo plus a ready message, e.g.
 *    Blinkit Rajpura
 *    43886010123760
 *    18 Boxes Done
 *  Warehouse and box count come from all of this PO's (not deleted) shipments. Read only. */
function getPodShare(platform, poNumber) {
  maint_();
  const plat = (platform || "").toString().toLowerCase().trim();
  const po = (poNumber || "").toString().trim();
  const pod = getPod_impl_(plat, po);
  if (!pod.exists) return JSON.stringify({ exists: false });
  const ctx = podShipmentContext_(plat, po);
  const platName = plat.charAt(0).toUpperCase() + plat.slice(1);
  const message = [
    (platName + " " + ctx.cities.join(", ")).trim(),
    po,
    ctx.boxes + (ctx.boxes === 1 ? " Box Done" : " Boxes Done")
  ].join("\n");
  return JSON.stringify({ exists: true, imageDataUrl: pod.imageDataUrl, mimeType: pod.mimeType, message: message });
}

/** Returns { poNumber: true, ... } for every PO on this platform that
 *  already has a POD uploaded — one round-trip lets the Shipments list
 *  render "View POD" vs "Upload POD" per row without a per-row RPC. */
function getPodStatusMap_impl_(platform) {
  const podSheet = ensurePodSheet_();
  const data = podKeyRows_(podSheet);
  const plat = (platform||"").toString().toLowerCase().trim();
  const map = {};
  for (let i=1;i<data.length;i++) {
    if ((data[i][POD_COLS.PLATFORM-1]||"").toString().toLowerCase().trim()!==plat) continue;
    const poNum = (data[i][POD_COLS.PO_NUMBER-1]||"").toString().trim();
    if (poNum) map[poNum]=true;
  }
  return map;
}
function getPodStatusMap(platform) {
  maint_();
  return JSON.stringify(getPodStatusMap_impl_(platform));
}

// ════════════════════════════════════════════════════════════════
//  POD CHECKS — catch a wrong photo before it is saved
//  1. Number check: Gemini reads the PO and invoice numbers printed on
//     the photo (our POD is the signed Tax Invoice, whose "Dispatch Doc
//     No." is the platform PO) and they are compared, exactly, with the
//     PO and the invoice numbers of that PO's shipments. An exact match
//     passes. The reader can misread a digit or two, so a close read is
//     scored against this PO and against every other PO's shipments
//     (podCloseness_): neighbouring POs and invoices differ by one digit
//     (…57334/…57335, SI/…/960 vs /980), so a close read only passes when
//     this PO is clearly the nearest, and only names another PO when that
//     one is clearly nearer. A saved POD that matched at upload (read on the
//     sharper copy) is not read again from the smaller saved copy.
//  2. Same-file check: SHA-256 of the stored image (and of the original
//     file, when the page can hash it) against every saved POD. Only a
//     warning, with an option to move the POD from the other PO.
//  3. Photo date: a photo dated before the PO was packed is flagged.
//  Nothing here writes, except uploadPod (above) when the user saves.
// ════════════════════════════════════════════════════════════════
const SHEET_POD_LOG = "POD_LOG";

function ensurePodExtraHeaders_(sheet) {
  if (String(sheet.getRange(1, POD_COLS.IMG_HASH).getValue() || "") === "IMG_HASH") return;
  sheet.getRange(1, POD_COLS.CHECK_NOTE, 1, 3).setValues([["CHECK_NOTE", "FILE_HASH", "IMG_HASH"]]);
}

function podLog_(action, platform, poNumber, by, detail) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_POD_LOG);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_POD_LOG);
    sheet.appendRow(["TIMESTAMP", "ACTION", "PLATFORM", "PO_NUMBER", "BY", "DETAIL"]);
  }
  const safe = v => { const t = String(v == null ? "" : v); return /^[=+\-@]/.test(t) ? "'" + t : t; };
  sheet.appendRow([new Date(), action, platform, poNumber, safe(by), safe(String(detail || "").slice(0, 1000))]);
  if (String(sheet.getRange(1, 7).getValue() || "") !== "TIME_TAKEN") sheet.getRange(1, 7).setValue("TIME_TAKEN");
  return { sheet: sheet, row: sheet.getLastRow() };
}

function podSha256_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text || ""), Utilities.Charset.UTF_8)
    .map(b => ((b + 256) % 256).toString(16).padStart(2, "0")).join("");
}

/** Every saved POD row, with its image hash. Reads every column except the photo. Rows saved before the checks
 *  existed have no IMG_HASH yet: their photos are read and hashed once, and with fillHashes the hashes are
 *  written to IMG_HASH (only into cells still empty, under the lock) so later reads skip the photos. */
function readPodRows_(podSheet, fillHashes) {
  const last = podSheet.getLastRow();
  if (last < 2) return [];
  const n = last - 1;
  const keys = podSheet.getRange(2, POD_COLS.PLATFORM, n, 2).getValues();
  const rest = podSheet.getRange(2, POD_COLS.MIME_TYPE, n, POD_COLS.IMG_HASH - POD_COLS.MIME_TYPE + 1).getValues();
  const col = c => c - POD_COLS.MIME_TYPE;
  const missing = [];
  rest.forEach((r, i) => { if (!String(r[col(POD_COLS.IMG_HASH)] || "")) missing.push(i); });
  const computed = {};
  if (missing.length) {
    const imgs = podSheet.getRange(2, POD_COLS.IMAGE_DATA, n, 1).getValues();
    missing.forEach(i => { const img = String(imgs[i][0] || ""); computed[i] = img ? podSha256_(img) : ""; });
    if (fillHashes) {
      const lock = LockService.getScriptLock();
      if (lock.tryLock(5000)) {
        try {
          const range = podSheet.getRange(2, POD_COLS.IMG_HASH, n, 1);
          const fresh = range.getValues();
          let changed = false;
          missing.forEach(i => { if (!String(fresh[i][0] || "") && computed[i]) { fresh[i][0] = computed[i]; changed = true; } });
          if (changed) range.setValues(fresh);
        } finally { lock.releaseLock(); }
      }
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = rest[i];
    const imgHash = String(r[col(POD_COLS.IMG_HASH)] || "") || computed[i] || "";
    if (!imgHash) continue; // no photo in this row
    out.push({
      row: i + 2,
      platform: String(keys[i][0] || "").toLowerCase().trim(),
      poNumber: String(keys[i][1] || "").trim(),
      uploadedBy: String(r[col(POD_COLS.UPLOADED_BY)] || ""),
      uploadDate: toDateString_(r[col(POD_COLS.UPLOAD_DATE)]),
      checkNote: String(r[col(POD_COLS.CHECK_NOTE)] || ""),
      fileHash: String(r[col(POD_COLS.FILE_HASH)] || ""),
      imgHash: imgHash
    });
  }
  return out;
}

function podNorm_(v) { return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }

/** This PO's shipments (invoice numbers, warehouse, boxes, first packed time) plus an index of every other
 *  shipment's PO and invoice number, so a photo of another PO's invoice can be named. */
function podShipmentContext_(platform, poNumber) {
  const sheet = ensureShipmentsSheet_();
  const n = sheet.getLastRow() - 1;
  const ctx = { invoices: [], cities: [], boxes: 0, shipments: 0, firstPackedMs: 0, firstPacked: "", others: {}, otherList: [] };
  const otherByPo = {};
  if (n < 1) return ctx;
  const data = sheet.getRange(2, 1, n, SHIP_COLS.DELETED).getValues();
  const seenInv = {}, seenCity = {};
  data.forEach(r => {
    if (r[SHIP_COLS.DELETED-1] === true || r[SHIP_COLS.DELETED-1] === "TRUE") return;
    const plat = String(r[SHIP_COLS.PLATFORM-1] || "").toLowerCase().trim();
    const po = String(r[SHIP_COLS.PO_NUMBER-1] || "").trim();
    const inv = String(r[SHIP_COLS.INVOICE_NUMBER-1] || "").trim();
    if (plat === platform && po === poNumber) {
      ctx.shipments++;
      if (inv && !seenInv[inv]) { seenInv[inv] = 1; ctx.invoices.push(inv); }
      const city = String(r[SHIP_COLS.CITY-1] || "").trim();
      if (city && !seenCity[city]) { seenCity[city] = 1; ctx.cities.push(city); }
      try { ctx.boxes += (JSON.parse(r[SHIP_COLS.BOXES_JSON-1] || "[]") || []).length; } catch (e) {}
      const ts = r[SHIP_COLS.TIMESTAMP-1] instanceof Date ? r[SHIP_COLS.TIMESTAMP-1].getTime() : new Date(r[SHIP_COLS.TIMESTAMP-1]).getTime();
      if (ts && !isNaN(ts) && (!ctx.firstPackedMs || ts < ctx.firstPackedMs)) ctx.firstPackedMs = ts;
      return;
    }
    if (!po) return;
    const who = { platform: plat, poNumber: po, invoice: inv };
    const key = plat + "::" + po;
    if (!otherByPo[key]) { otherByPo[key] = { platform: plat, poNumber: po, invoice: inv, invoices: [] }; ctx.otherList.push(otherByPo[key]); }
    if (inv && otherByPo[key].invoices.indexOf(inv) < 0) otherByPo[key].invoices.push(inv);
    if (podNorm_(po).length >= 6) ctx.others[podNorm_(po)] = who;
    if (podNorm_(inv).length >= 6) ctx.others[podNorm_(inv)] = who;
  });
  if (ctx.firstPackedMs) ctx.firstPacked = Utilities.formatDate(new Date(ctx.firstPackedMs), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm");
  return ctx;
}

/** Asks Gemini to copy out the numbers printed on a POD photo. Returns callGeminiStructured_'s {ok, data|reason}. */
function readPodImageWithGemini_(dataUrl) {
  const m = String(dataUrl || "").match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!m) return { ok: false, reason: "no_image" };
  const prompt = "You read photos that warehouse staff upload as proof of delivery (POD). The POD is normally a signed " +
    "copy of Sethi Industries' Tax Invoice to Blinkit, Zepto or Swiggy. Copy out, exactly as printed and character for " +
    "character, the Invoice No. (looks like SI/2026-27/123) and the platform purchase order number, which is printed as " +
    "'Dispatch Doc No.' or 'Buyer's Order No.' (Blinkit: 13 or 14 digits; Zepto: P and 7 digits; Swiggy: letters, PO, " +
    "digits, like MBLPO475408). Put any other order, PO or reference numbers you can read in otherNumbers. Never guess a " +
    "character you cannot read clearly: leave that number out. Ignore handwritten phone and vehicle numbers.";
  const schema = {
    type: "object",
    properties: {
      isDeliveryDocument: { type: "boolean", description: "true if this is an invoice, delivery challan, GRN or receiving slip" },
      legible: { type: "boolean" },
      poNumbers: { type: "array", items: { type: "string" } },
      invoiceNumbers: { type: "array", items: { type: "string" } },
      otherNumbers: { type: "array", items: { type: "string" } }
    },
    required: ["isDeliveryDocument", "legible", "poNumbers", "invoiceNumbers", "otherNumbers"]
  };
  // The free reader sometimes doesn't answer (busy, a dropped connection): try up to three times before giving up.
  let res;
  for (let i = 0; i < 3; i++) {
    res = callGeminiStructured_(prompt, { task: "Read this POD photo." }, schema, [{ inlineData: { mimeType: m[1], data: m[2] } }]);
    if (res.ok || res.reason === "not_configured") return res;
    if (i < 2) Utilities.sleep(i ? 6000 : 3000);
  }
  return res;
}

/** Number of single-character changes (insert, delete, swap one for another) between two strings. */
function podEditDist_(a, b) {
  a = String(a); b = String(b);
  let prev = [];
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** An invoice number split into its letters and its serial: SI/2026-27/988 -> {letters "SI", serial "988"}. The
 *  year part is left out, because the reader misreads it too and it is the same for every invoice of the year. */
function podInvoiceParts_(v) {
  const groups = String(v || "").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
  if (groups.length < 2 || !/^\d+$/.test(groups[groups.length - 1])) return null;
  return { letters: groups[0].replace(/[^A-Z]/g, ""), serial: groups[groups.length - 1] };
}

/** How close the numbers read off a photo come to one PO. PO number (most weight, it has the most digits):
 *  exact 4; for 12+ characters 1 change 3, 2 changes 2; for 8-11 characters 1 change 2. Invoice: exact 2;
 *  same letters and a serial of the same length with 1 digit changed 1. decisive: enough on its own to say it is
 *  this PO, if no other PO comes as close. */
function podCloseness_(found, poNumber, invoices) {
  const P = podNorm_(poNumber);
  let poPts = 0, invPts = 0;
  found.forEach(f => {
    const F = podNorm_(f);
    if (!F) return;
    if (P.length >= 6) {
      if (F === P || F.indexOf(P) >= 0) poPts = Math.max(poPts, 4);
      else if (P.length >= 8 && Math.abs(F.length - P.length) <= 2) {
        const d = podEditDist_(F, P);
        if (P.length >= 12) poPts = Math.max(poPts, d === 1 ? 3 : d === 2 ? 2 : 0);
        else if (d === 1) poPts = Math.max(poPts, 2);
      }
    }
    const fp = podInvoiceParts_(f);
    (invoices || []).forEach(inv => {
      const I = podNorm_(inv);
      if (I.length < 4) return;
      if (F === I) { invPts = Math.max(invPts, 2); return; }
      const ip = podInvoiceParts_(inv);
      if (fp && ip && fp.letters && fp.letters === ip.letters && ip.serial.length >= 3 &&
          fp.serial.length === ip.serial.length && podEditDist_(fp.serial, ip.serial) === 1) invPts = Math.max(invPts, 1);
    });
  });
  return { score: poPts + invPts, poPts: poPts, invPts: invPts, decisive: poPts >= 3 || (poPts >= 2 && invPts >= 1) };
}

/** Turns Gemini's read into one verdict: level ok / warn / block, with a sentence for the page. */
function evaluatePodRead_(read, ctx, platform, poNumber) {
  const ours = "PO " + poNumber + (ctx.invoices.length ? " / invoice " + ctx.invoices.join(", ") : "");
  if (!read || !read.ok) {
    const why = read && read.reason === "not_configured" ? "the automatic reader isn't set up" : "the automatic reader didn't answer";
    return { status: "unavailable", level: "warn", summary: "Couldn't check the numbers on the photo (" + why + "). Check it shows " + ours + ".", found: [] };
  }
  const d = read.data || {};
  const list = [].concat(d.poNumbers || [], d.invoiceNumbers || [], d.otherNumbers || []).map(v => String(v || "").trim()).filter(Boolean);
  const found = list.filter((v, i) => list.indexOf(v) === i).slice(0, 12);
  const want = [poNumber].concat(ctx.invoices).map(podNorm_).filter(v => v.length >= 4);
  const hits = found.filter(f => { const nf = podNorm_(f); return want.some(w => nf === w || (w.length >= 6 && nf.indexOf(w) >= 0)); });
  if (hits.length) return { status: "match", level: "ok", summary: "Photo shows " + hits.join(", ") + ", which matches this PO.", found: found };
  // No exact number. The reader can misread a digit or two (more so on the smaller saved copy), so score how close
  // the read comes to this PO and to every other PO's shipments, and go with this PO only when it is clearly nearest.
  const mine = podCloseness_(found, poNumber, ctx.invoices);
  let best = null;
  (ctx.otherList || []).forEach(o => {
    const c = podCloseness_(found, o.poNumber, o.invoices);
    if (c.score > 0 && (!best || c.score > best.c.score)) best = { o: o, c: c };
  });
  const bestScore = best ? best.c.score : 0;
  if (best && bestScore >= 2 && bestScore > mine.score) {
    const o = best.o;
    return { status: "other_po", level: "block", found: found, other: [o],
      summary: "This looks like the POD for " + o.platform.charAt(0).toUpperCase() + o.platform.slice(1) + " PO " + o.poNumber +
        (o.invoice ? " (invoice " + o.invoice + ")" : "") + ", not " + ours + ". The photo shows " + found.join(", ") + "." };
  }
  if (mine.decisive && mine.score > bestScore) return { status: "close_match", level: "ok", found: found,
    summary: "Photo shows " + found.join(", ") + ", which matches this PO (" + ours + ", a digit or two read unclearly)." };
  if (mine.score > 0) return { status: "close", level: "warn", found: found,
    summary: "The photo shows " + found.join(", ") + ": close to this PO's numbers but not a clear read. Check it shows " + ours + "." };
  if (found.length) return { status: "mismatch", level: "block", found: found,
    summary: "The photo shows " + found.join(", ") + ", not this PO's numbers (" + ours + ")." };
  // A blurry photo is not a wrong file: ask for a clearer one rather than calling it the wrong document.
  if (d.legible === false) return { status: "unreadable", level: "warn", found: found,
    summary: "Couldn't read this POD. Please retake a clearer photo with the PO or invoice number in view." };
  if (d.isDeliveryDocument === false) return { status: "not_document", level: "block", found: found,
    summary: "This doesn't look like an invoice or delivery document. Check the photo is the signed invoice for " + ours + "." };
  return { status: "unreadable", level: "warn", found: found,
    summary: "Couldn't read this POD. Please retake a clearer photo with the PO or invoice number in view." };
}

/** Upload POD calls this as soon as a photo is picked. Read only. params: {requesterName, platform, poNumber,
 *  imageDataUrl (the small copy that gets saved), checkImageDataUrl (a sharper copy just for reading),
 *  fileHash (SHA-256 of the original file, if the page could work it out), photoTakenMs (the file's date)}. */
function checkPod(params) {
  maint_();
  try {
    params = params || {};
    const platform = String(params.platform || "").toLowerCase().trim();
    const poNumber = String(params.poNumber || "").trim();
    if (!poPlatformConfig_(platform) || !poNumber) return { success: false, message: "Unknown PO." };
    if (!employeeHasModule_(params.requesterName, "", "SHIPMENT_POD")) return { success: false, message: "You do not have access to Upload POD." };
    const imageDataUrl = String(params.imageDataUrl || "");
    if (!/^data:image\//.test(imageDataUrl)) return { success: false, message: "No valid image received." };
    const ctx = podShipmentContext_(platform, poNumber);
    const imgHash = podSha256_(imageDataUrl);
    const fileHash = /^[0-9a-f]{64}$/.test(String(params.fileHash || "")) ? String(params.fileHash) : "";
    const duplicates = readPodRows_(ensurePodSheet_(), true)
      .filter(r => !(r.platform === platform && r.poNumber === poNumber) && (r.imgHash === imgHash || (fileHash && r.fileHash === fileHash)))
      .map(r => ({ platform: r.platform, poNumber: r.poNumber, uploadedBy: r.uploadedBy, uploadDate: r.uploadDate }));
    const checkImg = /^data:image\//.test(String(params.checkImageDataUrl || "")) && String(params.checkImageDataUrl).length < 4000000
      ? String(params.checkImageDataUrl) : imageDataUrl;
    const ai = evaluatePodRead_(readPodImageWithGemini_(checkImg), ctx, platform, poNumber);
    let photoDate = null;
    const taken = Number(params.photoTakenMs || 0);
    // 12 hours of slack for clock and time zone differences; a date before 2020 means the phone gave no real date.
    if (taken > Date.UTC(2020, 0, 1) && ctx.firstPackedMs && taken < ctx.firstPackedMs - 12 * 3600000) {
      const tz = Session.getScriptTimeZone();
      photoDate = { level: "block", summary: "The photo is dated " + Utilities.formatDate(new Date(taken), tz, "dd-MM-yyyy") +
        ", before this PO was packed on " + Utilities.formatDate(new Date(ctx.firstPackedMs), tz, "dd-MM-yyyy") + ". It may be an old photo." };
    }
    return {
      success: true,
      context: { invoices: ctx.invoices, cities: ctx.cities, boxes: ctx.boxes, shipments: ctx.shipments, firstPacked: ctx.firstPacked },
      ai: { status: ai.status, level: ai.level, summary: ai.summary, found: ai.found || [] },
      duplicates: duplicates,
      photoDate: photoDate
    };
  } catch (err) { return { success: false, message: err.message }; }
}

/** Runs the number check on a POD that is already saved (View POD, and the Check PODs list). Read only. */
function checkSavedPod(requesterName, platform, poNumber) {
  maint_();
  try {
    platform = String(platform || "").toLowerCase().trim();
    poNumber = String(poNumber || "").trim();
    if (!employeeHasModule_(requesterName, "", "SHIPMENT_POD")) return { success: false, message: "You do not have access to Upload POD." };
    const pod = getPod_impl_(platform, poNumber);
    if (!pod.exists) return { success: false, message: "No POD saved for this PO." };
    const ctx = podShipmentContext_(platform, poNumber);
    // Upload reads a sharper copy of the photo than the one that is saved. When that read matched this PO, trust it:
    // reading the small saved copy again misreads digits and would call a right POD wrong.
    const atUpload = /^Photo shows (.+), which matches this PO\b/.exec(String(pod.checkNote || ""));
    if (atUpload) return { success: true, ai: { status: "match_at_upload", level: "ok", found: [],
      summary: "Matched this PO when it was uploaded: the full-size photo showed " + atUpload[1] + "." },
      context: { invoices: ctx.invoices, cities: ctx.cities } };
    const ai = evaluatePodRead_(readPodImageWithGemini_(pod.imageDataUrl), ctx, platform, poNumber);
    return { success: true, ai: { status: ai.status, level: ai.level, summary: ai.summary, found: ai.found || [] },
      context: { invoices: ctx.invoices, cities: ctx.cities } };
  } catch (err) { return { success: false, message: err.message }; }
}

/** Check PODs list: the PODs saved in the last `days` days, and every group of POs that share the very same
 *  photo file (all dates, newest first). Read only: nothing is written or moved. */
function getPodCheckList(requesterName, days) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, "", "SHIPMENT_POD")) return { success: false, message: "You do not have access to Upload POD." };
    const d = Math.max(1, Math.min(31, Number(days) || 3));
    const cutoff = new Date(); cutoff.setHours(0, 0, 0, 0); cutoff.setDate(cutoff.getDate() - (d - 1));
    const since = toDateString_(cutoff);
    const rows = readPodRows_(ensurePodSheet_());
    const recent = rows.filter(r => r.uploadDate >= since).reverse()
      .map(r => ({ platform: r.platform, poNumber: r.poNumber, uploadedBy: r.uploadedBy, uploadDate: r.uploadDate, checkNote: r.checkNote }));
    const byHash = {};
    rows.forEach(r => { (byHash[r.imgHash] = byHash[r.imgHash] || []).push(r); });
    const sameFile = Object.keys(byHash).map(h => byHash[h]).filter(g => g.length > 1)
      .map(g => g.map(r => ({ platform: r.platform, poNumber: r.poNumber, uploadedBy: r.uploadedBy, uploadDate: r.uploadDate })));
    sameFile.sort((a, b) => String(b.map(r => r.uploadDate).sort().pop()).localeCompare(String(a.map(r => r.uploadDate).sort().pop())));
    const unclear = rows.filter(r => /^Unclear, needs review/.test(r.checkNote || "")).reverse()
      .map(r => ({ platform: r.platform, poNumber: r.poNumber, uploadedBy: r.uploadedBy, uploadDate: r.uploadDate, checkNote: r.checkNote }));
    return { success: true, since: since, recent: recent, sameFile: sameFile, unclear: unclear };
  } catch (err) { return { success: false, message: err.message }; }
}

// ── Median helper — more robust to one-off outlier box sizes than a
// plain average, while still reflecting the "typical" pack size. Shared
// by the statistical allocator and the AI-assisted one below.
function median_(arr){
  const s=arr.slice().sort((a,b)=>a-b);
  const mid=Math.floor(s.length/2);
  return s.length%2 ? s[mid] : Math.round((s[mid-1]+s[mid])/2);
}

/** Learns packing patterns for a PO from EVERY past shipment on the
 *  same PO-driven platform (blinkit/zepto/swiggy) — not just the
 *  single closest match. This IS the "memory" both suggestion modes
 *  below reason over: it's re-mined fresh from the real shipment log
 *  on every call rather than kept in some separate store, so it's
 *  always exactly as current as the log itself.
 *
 *  1. Every historical box is reduced to just the items that are also in
 *     the current PO (items not in the PO are dropped from that box —
 *     the box itself is kept if anything remains).
 *  2. Reduced boxes are grouped into "patterns" by which Item Codes they
 *     contain together, with a typical (median) quantity per item in
 *     that pattern learned across every time it occurred historically.
 */
// Warehouses whose past shipments must NOT be learned from — they pack
// to their own different box setup, so mixing their history into the
// pattern pool would teach the AI/statistical suggester box shapes that
// don't apply anywhere else and drag down suggestion quality generally.
// Matched case-insensitively, trimmed, against the shipment's CITY field
// (which is auto-filled from the PO's warehouse name — see onPoSelected_
// in ShipmentManagerIndex.html) — keep these strings in sync with
// whatever the warehouse name actually looks like there if it ever
// changes. Shipments TO these warehouses can still be created and can
// still ask for a suggestion — they just won't have much (or any)
// packing history to draw on, same as any other warehouse with no
// history yet.
// Every other warehouse uses the same standard box size. CITY is stored with
// the warehouse code appended (e.g. "Faridabad (5096)", "Kundli (2010)",
// "Jaipur J3 (3200)"), so match on a substring, not the exact name.
const BOX_SUGGESTION_EXCLUDED_WAREHOUSES_ = ['faridabad', 'kundli', 'jaipur'];
function isExcludedWarehouseForBoxLearning_(cityValue) {
  const c = (cityValue || '').toString().trim().toLowerCase();
  return BOX_SUGGESTION_EXCLUDED_WAREHOUSES_.some(w => c.indexOf(w) !== -1);
}

function mineBoxPatterns_(poNumber, platform) {
  platform = (platform || 'blinkit').toString().trim().toLowerCase();
  if (!poPlatformConfig_(platform)) return {success:false,reason:"error",message:"Unknown platform: "+platform};

  const poSheet=ensurePoSheet_(platform);
  const poData=poSheet.getDataRange().getValues();
  const poItems={};
  for (let i=1;i<poData.length;i++) {
    if ((poData[i][PO_COLS.PO_NUMBER-1]||"").toString().trim()!==poNumber) continue;
    const itemCode=(poData[i][PO_COLS.UPC-1]||"").toString().trim(); // UPC column holds Item Code — see uploadBlinkitPo
    if (!itemCode) continue;
    const pq=parseInt(poData[i][PO_COLS.PO_QTY-1],10)||0;
    const sq=parseInt(poData[i][PO_COLS.SHIPPED_QTY-1],10)||0;
    poItems[itemCode]={poQty:pq,shippedQty:sq,remaining:pq-sq};
  }
  if (!Object.keys(poItems).length) return {success:false,reason:"no_po_items",message:"No line items found for PO "+poNumber};

  // Historical shipment box items only carry SKU name + barcode (never
  // Item Code), so resolve Item Code via SKU_MASTER's per-platform
  // *_ITEM_ID column — the same lookup used for live PO matching
  // elsewhere (roFieldsForPlatform_). Also keep a reverse lookup for
  // rebuilding output items (sku name, barcode, weight).
  const roFields = roFieldsForPlatform_(platform);
  const skuRows = getSkuData();
  const skuToItemCode={}, itemCodeToSkuInfo={};
  skuRows.forEach(s=>{
    const ic=(s[roFields.itemIdField]||"").toString().trim();
    if (!s.sku || !ic) return;
    skuToItemCode[s.sku]=ic;
    if (!itemCodeToSkuInfo[ic]) itemCodeToSkuInfo[ic]={sku:s.sku,upc:(s[roFields.upcField]||"").toString().trim(),weight:s.weight||0};
  });

  // ── Step 1+2: scan every past shipment's boxes on this platform,
  // reduce each to PO-relevant items only, and tally patterns by which
  // Item Codes co-occur.
  const shSheet=ensureShipmentsSheet_();
  const shData=shSheet.getDataRange().getValues();
  const patternOccurrences={}; // key: sorted itemCodes joined by '|' → array of {itemCode: qty} maps
  const soloQtyByItem={};      // itemCode → array of quantities seen when it was the ONLY item in a box
  const anyQtyByItem={};       // itemCode → array of quantities seen in ANY box (fallback if never solo)
  let shipmentsScanned=0, mostRecentTs=0;
  for (let i=1;i<shData.length;i++) {
    const r=shData[i];
    if (r[SHIP_COLS.DELETED-1]===true||r[SHIP_COLS.DELETED-1]==="TRUE") continue;
    if ((r[SHIP_COLS.PLATFORM-1]||"").toString().trim().toLowerCase()!==platform) continue;
    if (isExcludedWarehouseForBoxLearning_(r[SHIP_COLS.CITY-1])) continue; // different box setup — don't pollute the learned patterns
    let boxes;try{boxes=JSON.parse(r[SHIP_COLS.BOXES_JSON-1]||"[]");}catch(e){continue;}
    if (!boxes.length) continue;
    let touchedThisShipment=false;
    boxes.forEach(box=>{
      const reduced={}; // itemCode → qty, PO-relevant items only
      (box.items||[]).forEach(item=>{
        const ic=skuToItemCode[(item.sku||"").toString().trim()];
        if (!ic || !poItems[ic]) return; // not in current PO — dropped, box itself is kept
        const q=parseInt(item.qty,10)||0;
        if (q>0) reduced[ic]=(reduced[ic]||0)+q;
      });
      const codes=Object.keys(reduced);
      if (!codes.length) return; // nothing in this box relevant to the current PO
      touchedThisShipment=true;
      // A box only counts as "solo" if it held ONE SKU in real life. After
      // dropping SKUs that aren't in this PO, a mixed box can also look
      // like a single-SKU box — its small piece of this SKU must not be
      // learned as that SKU's usual box size (e.g. TR-1415 came out as 50
      // instead of its real 100).
      const origSkuCount=new Set((box.items||[]).filter(it=>(parseInt(it.qty,10)||0)>0).map(it=>(it.sku||"").toString().trim())).size;
      codes.forEach(ic=>{
        (anyQtyByItem[ic]=anyQtyByItem[ic]||[]).push(reduced[ic]);
        if (codes.length===1 && origSkuCount===1) (soloQtyByItem[ic]=soloQtyByItem[ic]||[]).push(reduced[ic]);
      });
      const key=codes.slice().sort().join('|');
      (patternOccurrences[key]=patternOccurrences[key]||[]).push(reduced);
    });
    if (touchedThisShipment) {
      shipmentsScanned++;
      const ts=r[SHIP_COLS.TIMESTAMP-1] instanceof Date?r[SHIP_COLS.TIMESTAMP-1].getTime():new Date(r[SHIP_COLS.TIMESTAMP-1]||0).getTime();
      if (ts>mostRecentTs) mostRecentTs=ts;
    }
  }
  if (!shipmentsScanned) return {success:false,reason:"no_history",message:"No past "+platform+" shipments found with matching SKUs."};

  // ── Step 2 (cont.): collapse each pattern's occurrences into one
  // representative {itemCode: typicalQty} using the median per item,
  // and rank patterns by how often they occurred (most common first),
  // preferring richer multi-item patterns as a tiebreaker.
  const patterns=Object.keys(patternOccurrences).map(key=>{
    const occ=patternOccurrences[key];
    const itemCodes=key.split('|');
    const typical={};
    itemCodes.forEach(ic=>{ typical[ic]=median_(occ.map(o=>o[ic]||0).filter(q=>q>0)); });
    return { itemCodes, typical, frequency:occ.length };
  }).sort((a,b)=> b.frequency-a.frequency || b.itemCodes.length-a.itemCodes.length);

  return { success:true, platform, poItems, patterns, soloQtyByItem, anyQtyByItem, itemCodeToSkuInfo, shipmentsScanned, mostRecentTs };
}

/** Greedy statistical allocator — applies the most-common historical
 *  patterns first, repeatedly, until no pattern can be fully filled
 *  from the PO's remaining balance any more; leftover balance for an
 *  item with no more usable multi-item pattern falls back to that
 *  item's own typical solo box size; anything left with zero
 *  historical packing data anywhere goes into "unassigned" for manual
 *  entry. This is also the AI-assisted suggestion's fallback whenever
 *  Gemini isn't configured, errors, or returns something that doesn't
 *  reconcile with the PO balance. */
// Most common value in a list; ties go to the larger value. Used for each
// SKU's usual box size — the median was dragged down by small leftover boxes.
function modeQty_(arr){
  const c={}; let best=0, bestQ=0;
  arr.forEach(q=>{ c[q]=(c[q]||0)+1; });
  Object.keys(c).forEach(k=>{ const q=+k; if (c[k]>best || (c[k]===best && q>bestQ)) { best=c[k]; bestQ=q; } });
  return bestQ;
}
// Boxes are packed by quantity, not weight (weight is never checked when packing),
// so leftovers from different SKUs share a box up to this many units in total.
// 80 was the best fit on 388 past shipments (about 10.1 boxes suggested vs 9.9 packed).
const BOX_MIX_MAX_UNITS_ = 80;

function buildStatisticalBoxes_(mined) {
  const { poItems, soloQtyByItem, anyQtyByItem, itemCodeToSkuInfo } = mined;
  const remaining={}; Object.keys(poItems).forEach(ic=>remaining[ic]=Math.max(0,poItems[ic].remaining));
  const outputBoxes=[];
  const MAX_BOXES=2000; // safety cap against any pathological data
  const mkItem=(ic,qty)=>{
    const info=itemCodeToSkuInfo[ic]||{sku:ic,upc:'',weight:0};
    return { sku:info.sku, upc:info.upc, qty, weightPerUnit:info.weight, inPo:true };
  };
  // Step 1: full boxes at each SKU's usual box size (most common solo size,
  // or most common size in any box if never seen solo).
  const leftovers=[];
  for (const ic of Object.keys(remaining)) {
    const sizes = (soloQtyByItem[ic] && soloQtyByItem[ic].length) ? soloQtyByItem[ic] : anyQtyByItem[ic];
    if (!sizes || !sizes.length) continue; // no historical data at all — leave for "unassigned"
    const boxSize=Math.max(1, modeQty_(sizes));
    while (remaining[ic]>=boxSize && outputBoxes.length<MAX_BOXES) {
      outputBoxes.push({items:[mkItem(ic,boxSize)]});
      remaining[ic]-=boxSize;
    }
    if (remaining[ic]>0) leftovers.push(ic);
  }
  // Step 2: the partial leftovers (one per SKU) share mixed boxes, largest
  // first, up to BOX_MIX_MAX_UNITS_ units — instead of one small box per SKU.
  leftovers.sort((a,b)=>remaining[b]-remaining[a]);
  const mixed=[];
  leftovers.forEach(ic=>{
    const qty=remaining[ic];
    const host = mixed.find(m=>m.units+qty<=BOX_MIX_MAX_UNITS_);
    if (host) { host.items.push(mkItem(ic,qty)); host.units+=qty; }
    else mixed.push({ units:qty, items:[mkItem(ic,qty)] });
    remaining[ic]=0;
  });
  mixed.forEach(m=>outputBoxes.push({items:m.items}));

  outputBoxes.forEach((b,idx)=>{b.boxNumber=idx+1;});
  const unassigned=[];
  let itemsWithData=0;
  for (const ic of Object.keys(poItems)) {
    if (anyQtyByItem[ic] && anyQtyByItem[ic].length) itemsWithData++;
    if ((remaining[ic]||0)>0) unassigned.push({itemCode:ic, sku:(itemCodeToSkuInfo[ic]||{}).sku||ic, qty:remaining[ic]});
  }
  const overlapPct=Math.round((itemsWithData/Object.keys(poItems).length)*100);
  return { boxes:outputBoxes, unassigned, totalBoxes:outputBoxes.length, overlapPct };
}

/** Public: pure-statistical box suggestion, no AI involved. Kept as its
 *  own entry point for anything that wants the deterministic version
 *  specifically; the New Shipment form itself calls
 *  getAiSuggestedBoxLayout below, which uses this as its fallback.
 *  platform defaults to 'blinkit' for backward compatibility with any
 *  existing caller that only ever passed poNumber. */
function getSuggestedBoxLayout(poNumber, platform) {
  try {
    const mined = mineBoxPatterns_(poNumber, platform);
    if (!mined.success) return mined;
    const built = buildStatisticalBoxes_(mined);
    return {
      success:true,
      boxes:built.boxes,
      reference:{ platform:mined.platform, shipmentsUsed:mined.shipmentsScanned, mostRecentDate: mined.mostRecentTs?toDateString_(new Date(mined.mostRecentTs)):'', overlapPct:built.overlapPct },
      unassigned:built.unassigned,
      totalBoxes:built.totalBoxes,
      aiUsed:false
    };
  } catch(err) { return {success:false,reason:"error",message:err.message}; }
}

// ════════════════════════════════════════════════════════════════
//  AI-ASSISTED BOX SUGGESTION — reuses the Gemini setup below (same
//  GEMINI_API_KEY script property, same model/retry constants as the
//  Help chat's aiAssistantAsk). "Memory" here is deliberately NOT a
//  separate store: every call re-mines the real packing patterns
//  straight out of the shipment log via mineBoxPatterns_ above, so
//  suggestions are always as current as the log itself with nothing
//  extra to keep in sync. Gemini's job on top of that mined data is
//  judgment, not arithmetic: which historical patterns to combine and
//  how to size the leftovers. Every quantity it proposes is then
//  reconciled in code against the PO's real remaining balance (see
//  reconcileAiBoxes_), so a model mistake can only ever get silently
//  corrected — or the whole suggestion falls back to the plain
//  statistical version above — never shown as a wrong number.
// ════════════════════════════════════════════════════════════════

const BOX_SUGGESTION_MAX_PATTERNS_ = 60; // caps prompt size regardless of shipment history depth
const BOX_SUGGESTION_PATCH_FALLBACK_RATIO_ = 0.6; // if Gemini's numbers needed correcting on more than this fraction of items, its allocation wasn't trustworthy enough to present as "AI" — use the plain statistical version instead

// Gemini was inventing box layouts (e.g. mixed 34 + 20 boxes) that were never
// packed in the warehouse's history, because reconcileAiBoxes_ only checks SKU
// totals. Off by default: suggestions come from the statistical builder, which
// only uses box sizes the team has really packed. The Gemini code below stays
// intact — set this to true to bring it back.
const BOX_SUGGESTION_USE_GEMINI_ = false;

function boxSuggestionSchema_() {
  return {
    type: "OBJECT",
    properties: {
      note: { type: "STRING", description: "One short plain sentence explaining the packing logic used, for display to a warehouse employee. No markdown." },
      boxes: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties: {
            items: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  itemCode: { type: "STRING" },
                  qty: { type: "INTEGER" }
                },
                required: ["itemCode", "qty"]
              }
            }
          },
          required: ["items"]
        }
      }
    },
    required: ["boxes"]
  };
}

/** One-shot structured-JSON Gemini call — separate from aiAssistantAsk's
 *  conversational function-calling loop since this always wants exactly
 *  one JSON object back, no tool use, no multi-turn history. Same
 *  retry-once-on-429 behavior as aiAssistantAsk. */
function callGeminiStructured_(systemPrompt, userPayload, schema, extraParts) {
  const apiKey = geminiApiKey_();
  if (!apiKey) return { ok:false, reason:"not_configured" };
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + GEMINI_API_MODEL_ + ":generateContent";
  const body = {
    contents: [{ role:"user", parts:[{ text: JSON.stringify(userPayload) }].concat(extraParts || []) }], // extraParts: e.g. an inlineData image (POD check)
    systemInstruction: { parts:[{ text: systemPrompt }] },
    generationConfig: { responseMimeType: "application/json", responseSchema: schema }
  };
  const opts = { method:"post", contentType:"application/json", headers:{ "x-goog-api-key": apiKey }, muteHttpExceptions:true, payload: JSON.stringify(body) };
  let resp;
  try { resp = UrlFetchApp.fetch(url, opts); } catch (e) { return { ok:false, reason:"network_error", message:e.message }; }
  if (resp.getResponseCode() === 429) {
    Utilities.sleep(AI_ASSISTANT_RETRY_DELAY_MS_);
    try { resp = UrlFetchApp.fetch(url, opts); } catch (e) { return { ok:false, reason:"network_error", message:e.message }; }
  }
  if (resp.getResponseCode() !== 200) return { ok:false, reason:"api_error", message: resp.getContentText() };
  try {
    const parsedBody = JSON.parse(resp.getContentText());
    const part = parsedBody.candidates && parsedBody.candidates[0] && parsedBody.candidates[0].content && parsedBody.candidates[0].content.parts && parsedBody.candidates[0].content.parts[0];
    if (!part || typeof part.text !== "string") return { ok:false, reason:"empty_response" };
    return { ok:true, data: JSON.parse(part.text) };
  } catch (e) { return { ok:false, reason:"parse_error", message:e.message }; }
}

/** Reconciles Gemini's proposed box list against the REAL remaining PO
 *  balance per item, item by item:
 *   - unknown item codes / non-positive quantities are dropped
 *   - any item Gemini under-allocated gets the shortfall appended as
 *     its own trailing box
 *   - any item Gemini over-allocated gets trimmed off its last box
 *     (removing that item line, or the box itself, if it hits zero)
 *  This is what makes the AI suggestion safe to trust: whatever comes
 *  out always sums EXACTLY to the PO's remaining balance, no matter
 *  what Gemini actually returned. Returns null if the response needed
 *  correcting on too large a share of items to be worth presenting as
 *  an AI suggestion at all (BOX_SUGGESTION_PATCH_FALLBACK_RATIO_). */
function reconcileAiBoxes_(aiBoxes, allowedItemCodes, itemCodeToSkuInfo, poItems) {
  const allowed = {}; allowedItemCodes.forEach(ic=>allowed[ic]=true);
  // Gemini sometimes lists the same itemCode more than once within a
  // SINGLE box's items array (e.g. mashing two patterns together) —
  // merge those into one line by summing quantities BEFORE anything
  // else runs, so a box never shows the same SKU twice with a split or
  // duplicated quantity. Same itemCode appearing in DIFFERENT boxes is
  // left alone — splitting a SKU across multiple boxes is normal.
  let boxes = (aiBoxes||[]).map(b=>{
    const qtyByItem = {};
    (b.items||[]).forEach(it => {
      if (!it) return;
      const ic=(it.itemCode||"").toString().trim();
      if (!allowed[ic] || !Number.isFinite(it.qty) || Math.floor(it.qty)<=0) return;
      qtyByItem[ic]=(qtyByItem[ic]||0)+Math.floor(it.qty);
    });
    return {
      items: Object.keys(qtyByItem).map(ic => {
        const info=itemCodeToSkuInfo[ic]||{sku:ic,upc:'',weight:0};
        return { sku:info.sku, upc:info.upc, qty:qtyByItem[ic], weightPerUnit:info.weight, inPo:true, _ic:ic };
      })
    };
  }).filter(b=>b.items.length);

  const assigned={};
  boxes.forEach(b=>b.items.forEach(it=>{ assigned[it._ic]=(assigned[it._ic]||0)+it.qty; }));

  let patchedItems=0;
  allowedItemCodes.forEach(ic=>{
    const required=Math.max(0,poItems[ic].remaining);
    const have=assigned[ic]||0;
    const delta=required-have;
    if (delta===0) return;
    patchedItems++;
    if (delta>0) {
      const info=itemCodeToSkuInfo[ic]||{sku:ic,upc:'',weight:0};
      boxes.push({ items:[{ sku:info.sku, upc:info.upc, qty:delta, weightPerUnit:info.weight, inPo:true, _ic:ic }] });
    } else {
      let toRemove=-delta;
      for (let bi=boxes.length-1; bi>=0 && toRemove>0; bi--) {
        const b=boxes[bi];
        for (let ii=b.items.length-1; ii>=0 && toRemove>0; ii--) {
          if (b.items[ii]._ic!==ic) continue;
          const cut=Math.min(b.items[ii].qty, toRemove);
          b.items[ii].qty-=cut; toRemove-=cut;
          if (b.items[ii].qty<=0) b.items.splice(ii,1);
        }
      }
      boxes = boxes.filter(b=>b.items.length);
    }
  });

  if (allowedItemCodes.length && (patchedItems/allowedItemCodes.length) > BOX_SUGGESTION_PATCH_FALLBACK_RATIO_) return null;

  boxes.forEach(b=>b.items.forEach(it=>{ delete it._ic; }));
  boxes.forEach((b,idx)=>{ b.boxNumber=idx+1; });
  return { boxes, patchedItems };
}

/** Public: AI-assisted "Suggest Boxes from History", used by the New
 *  Shipment form for Blinkit/Zepto/Swiggy. Falls back to the plain
 *  statistical version (buildStatisticalBoxes_) whenever Gemini isn't
 *  configured, errors, or returns something that doesn't reconcile
 *  well against the real PO balance — so this always returns SOME
 *  usable suggestion as long as there's packing history to learn from,
 *  AI or not. See the section header above for how "memory" works
 *  here (re-mined live from the shipment log, not a separate store). */
function getAiSuggestedBoxLayout(poNumber, platform) {
  maint_();
  try {
    const mined = mineBoxPatterns_(poNumber, platform);
    if (!mined.success) return mined;

    const fallback = buildStatisticalBoxes_(mined);
    const fallbackResult = {
      success:true,
      boxes:fallback.boxes,
      reference:{ platform:mined.platform, shipmentsUsed:mined.shipmentsScanned, mostRecentDate: mined.mostRecentTs?toDateString_(new Date(mined.mostRecentTs)):'', overlapPct:fallback.overlapPct },
      unassigned:fallback.unassigned,
      totalBoxes:fallback.totalBoxes,
      aiUsed:false
    };

    if (!BOX_SUGGESTION_USE_GEMINI_ || !geminiApiKey_()) return fallbackResult;

    // Only items with SOME packing history are worth asking Gemini
    // about — items with zero history go straight to "unassigned",
    // same as the statistical version, since neither of us has a
    // pattern to learn from for those.
    const allowedItemCodes = Object.keys(mined.poItems).filter(ic => (mined.anyQtyByItem[ic]||[]).length>0);
    if (!allowedItemCodes.length) return fallbackResult;

    const itemsToAllocate = allowedItemCodes.map(ic => ({
      itemCode: ic,
      sku: (mined.itemCodeToSkuInfo[ic]||{}).sku || ic,
      qtyToAllocate: Math.max(0, mined.poItems[ic].remaining)
    })).filter(it => it.qtyToAllocate>0);
    if (!itemsToAllocate.length) return fallbackResult;

    const topPatterns = mined.patterns.slice(0, BOX_SUGGESTION_MAX_PATTERNS_).map(p => ({
      itemCodes: p.itemCodes,
      skus: p.itemCodes.map(ic => (mined.itemCodeToSkuInfo[ic]||{}).sku || ic),
      typicalQtyPerItem: p.typical,
      seenNTimes: p.frequency
    }));
    const soloQtyHint = {};
    allowedItemCodes.forEach(ic => {
      const sizes = (mined.soloQtyByItem[ic]&&mined.soloQtyByItem[ic].length) ? mined.soloQtyByItem[ic] : mined.anyQtyByItem[ic];
      if (sizes && sizes.length) soloQtyHint[ic] = median_(sizes);
    });

    const systemPrompt = "You are a warehouse packing assistant for Travalate's Shipment Manager. You are given itemsToAllocate (SKUs that must be packed for a purchase order, each with an exact quantity to pack) and historicalPatterns mined from this warehouse's own past shipments on the same platform — which SKUs were typically boxed together, how often (seenNTimes), and the typical quantity of each (typicalQtyPerItem) when that combination was used, plus soloQtyHint as a sensible box size when packing an item alone. Propose a box layout: decide which historical patterns to reuse (favor more frequently-seen patterns and combinations that use up quantities cleanly), and how to size leftovers no pattern fully covers. Every itemCode you use MUST come from itemsToAllocate — never invent one. Within a single box's items array, each itemCode must appear AT MOST ONCE — if an item needs more quantity than fits one line, put the rest in a separate box, never a second line for the same itemCode in the same box. You do not need to hit qtyToAllocate exactly; quantities are reconciled against the real remaining balance afterward — but get as close as you reasonably can using the given patterns. Avoid many boxes with just 1-2 units each unless the historical pattern genuinely only ever used small quantities. Keep note to one short plain sentence, no markdown.";

    const aiResp = callGeminiStructured_(systemPrompt, { itemsToAllocate, historicalPatterns: topPatterns, soloQtyHint }, boxSuggestionSchema_());
    if (!aiResp.ok) return fallbackResult;

    const reconciled = reconcileAiBoxes_(aiResp.data.boxes, allowedItemCodes, mined.itemCodeToSkuInfo, mined.poItems);
    if (!reconciled) return fallbackResult;

    return {
      success:true,
      boxes:reconciled.boxes,
      reference:{ platform:mined.platform, shipmentsUsed:mined.shipmentsScanned, mostRecentDate: mined.mostRecentTs?toDateString_(new Date(mined.mostRecentTs)):'', overlapPct:fallback.overlapPct },
      unassigned:fallback.unassigned,
      totalBoxes:reconciled.boxes.length,
      aiUsed:true,
      aiNote: (aiResp.data && aiResp.data.note) || '',
      aiPatchedItems: reconciled.patchedItems
    };
  } catch(err) { return {success:false,reason:"error",message:err.message}; }
}

// ════════════════════════════════════════════════════════════════
//  GEMINI API — shared key, model and retry for the AI calls below and above (the Help chat that first used it was removed Dec 2026)
// ════════════════════════════════════════════════════════════════
// Small internal Q&A/decision-support chat, grounded in this
// spreadsheet's own live data via Gemini's function calling — Gemini
// decides which lookup(s) a question needs, this file runs the REAL
// function against the sheet, and Gemini reasons over the actual
// result rather than guessing. Scope is deliberately narrow: Shipment/
// PO/Invoice status lookups — the data actually asked for, not a dump
// of the whole spreadsheet. Conversation history lives client-side only (round-
// tripped through aiAssistantAsk's `history` param) — nothing about
// these chats is written to any sheet.
//
// SETUP REQUIRED, one-time: create a free API key at aistudio.google.com
// (no credit card needed), then in this Apps Script project go to
// Project Settings > Script Properties and add GEMINI_API_KEY = <that
// key>. Nothing here works without it — aiAssistantAsk returns a clear
// setup message instead of a cryptic failure if it's missing. Uses
// gemini-3.5-flash-lite — deliberately the Lite tier, not the full
// Flash model: Google's own quota-exceeded error revealed the full
// gemini-3.5-flash model's free-tier limit is a mere 5 requests/minute
// (published third-party numbers were wrong), which one multi-round
// tool-use question can burn through by itself. Flash-Lite has
// historically gotten a noticeably higher free RPM than its Flash
// sibling every generation so far, at some cost to reasoning depth —
// fine for grounded lookups like this, where the tools do the real
// work and the model mostly just decides which to call and phrases
// the answer. aiAssistantAsk also retries once with a short backoff on
// a 429/quota error before giving up (see AI_ASSISTANT_RETRY_DELAY_MS_
// below). Free-tier requests may also be used by Google to improve
// their models unless billing is enabled on the project behind the
// key — worth knowing given this reads live stock/shipment data.
// Google retires Gemini model IDs on a rolling schedule (gemini-2.5-flash
// was cut off for new callers ahead of its own published shutdown
// date) — check aistudio.google.com/models or the Gemini API docs if
// GEMINI_API_MODEL_ below ever starts erroring with "no longer
// available", and swap in whatever the current stable Flash-Lite-tier
// free model is.
const GEMINI_API_MODEL_ = "gemini-3.5-flash-lite";
const AI_ASSISTANT_RETRY_DELAY_MS_ = 5000; // one retry after a brief pause on a 429/quota-exceeded response

function geminiApiKey_() {
  return PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
}

// ════════════════════════════════════════════════════════════════
//  PRODUCT LABEL PRINTING — TSC TSPL generator + QZ Tray, ported from
//  the standalone Travalate Label System into this project. Blinkit
//  only for now (see generateSkuLabelTspl_impl_'s platform check) —
//  the "🟢 All" / "🟡 Custom" print buttons live in the Balance popup
//  on a saved Blinkit shipment (renderPoBalancePopup_'s dummy-free,
//  non-live branch in ShipmentManagerIndex.html), printing that SKU's
//  own Packed quantity (or a manually-typed quantity) straight to a
//  QZ-Tray-connected label printer.
//
//  DATA SOURCE: unlike the standalone app's separate Products +
//  PlatformData sheets, label fields live directly on SKU_MASTER (see
//  migrateSkuMasterAddLabelColumns above) — one shared source of truth
//  with the rest of Shipment Manager instead of a second place to keep
//  a SKU's details in sync. Barcode and MRP reuse the SAME per-platform
//  columns everything else already reads (roFieldsForPlatform_);
//  MFG_DATE/PRODUCT_TYPE/COLOR/COUNTRY/PACK_QTY are the only genuinely
//  new columns, since those don't vary by platform.
//
//  QZ TRAY SIGNING SETUP (one-time): paste the private key into this
//  project's Script Properties as QZ_PRIVATE_KEY_2 (Project Settings).
//  Same key/cert pair as the standalone label app, but each Apps Script
//  project has its own properties store. Never commit the key here.
// ════════════════════════════════════════════════════════════════

const LABEL_CONFIG_ = {
  LABEL_WIDTH_MM: 60,
  LABEL_HEIGHT_MM: 40,
  GAP_MM: 3,
  DPI: 300,
  DENSITY: 8,
  SPEED: 4,

  BRAND: "Travalate",

  CUSTOMER_CARE: {
    contact: "6358606060",
    email: "support@travalate.com",
    website: "www.travalate.com",
  },

  MANUFACTURER: {
    name: "Sethi Industries",
    address: "H-1177, Sitapura Industrial Area, Jaipur-302022",
  },

  // Public half of the QZ Tray signing cert — safe to send to the
  // browser. Paired with the private key stored in Script Properties
  // as QZ_PRIVATE_KEY_2 (see qzPrivateKey_ below).
  QZ_CERTIFICATE: `-----BEGIN CERTIFICATE-----
MIIECzCCAvOgAwIBAgIGAaKxJyvMMA0GCSqGSIb3DQEBCwUAMIGiMQswCQYDVQQG
EwJVUzELMAkGA1UECAwCTlkxEjAQBgNVBAcMCUNhbmFzdG90YTEbMBkGA1UECgwS
UVogSW5kdXN0cmllcywgTExDMRswGQYDVQQLDBJRWiBJbmR1c3RyaWVzLCBMTEMx
HDAaBgkqhkiG9w0BCQEWDXN1cHBvcnRAcXouaW8xGjAYBgNVBAMMEVFaIFRyYXkg
RGVtbyBDZXJ0MB4XDTI2MTIyNTA3MDEwNFoXDTQ2MTIyNTA3MDEwNFowgaIxCzAJ
BgNVBAYTAlVTMQswCQYDVQQIDAJOWTESMBAGA1UEBwwJQ2FuYXN0b3RhMRswGQYD
VQQKDBJRWiBJbmR1c3RyaWVzLCBMTEMxGzAZBgNVBAsMElFaIEluZHVzdHJpZXMs
IExMQzEcMBoGCSqGSIb3DQEJARYNc3VwcG9ydEBxei5pbzEaMBgGA1UEAwwRUVog
VHJheSBEZW1vIENlcnQwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDm
JVtFMarKYEURaEcbZaHg4neWjCINu0g0/Nr8/FHmGLFoN37KT8Bv4pfGoa6P0gK6
bR1JXWA1Tnbt3NpRuEiHa3II5NGAouK47pSLc6eqyuFcDn/bJgpfpX7e4JqoUVxB
y/+VgUztser5iWogFBjiwv1xrr8L8e1x5O7HATJWpqUfwYIm2D4EU9UmCDc+RAfb
z74cOXX71u+L4NzmW63rnwFhvw1QWSguAFT+VsY79DnArtOe0eklz3hmAo3ODY2/
fleLXOQjzKaHXG01uoU+0+m2GE4Uy1bJcx0W4AcpBD9Xto2mLo9CUKIJBgugXCCx
6fh8VT1Epm/25Lz/XhXPAgMBAAGjRTBDMBIGA1UdEwEB/wQIMAYBAf8CAQEwDgYD
VR0PAQH/BAQDAgEGMB0GA1UdDgQWBBSVjdZfMa1hRyiR1MK+ifgLZPVhSjANBgkq
hkiG9w0BAQsFAAOCAQEAFi6Zykg5PWDBqpRXXPtn/DbOLPxWKAE1nGgKNG4DXhHs
jxGtAKeI4CzT6WrctOzxxdLQd6NqhmKo8/UeCJQ6ZhCAzT/WdYhCG4KNo8F48YlI
1KCIxI0NM93YcULOvWHe9CmMqfG5UKQuT/mc0W5voq7G/RgvjulzdtKfu0fZvuic
zo7l1qJDIyNno8sSTmNi0MagmBLR2/pwvAHC5Wz15DX8pRc8bkaJjZmSZiTUrPKQ
t4s+jIEU+bn9rnrj9+0uye+RWUfy6BkL4ZkJrKGHCiH/wbHeWJ3ezc2mZJ5mFzck
UB/sk9hvyxgAoVpDPsRLteqUgEO6W4CrhZCTCUGAmg==
-----END CERTIFICATE-----
`,
};

function labelDotsPerMm_() {
  return LABEL_CONFIG_.DPI / 25.4;
}
function labelMmToDots_(mm) {
  return Math.round(mm * labelDotsPerMm_());
}
function labelPlatformInitial_(platform) {
  return (platform || "?").charAt(0).toUpperCase();
}
function labelTsplEscape_(str) {
  return String(str == null ? "" : str).replace(/"/g, "'");
}

/** Explicit per-employee label initials — overrides for names where the
 *  obvious "first letter of each word" wouldn't read the way the
 *  business actually abbreviates that person (e.g. "Harshit" -> "HM",
 *  not just "H"). Keyed lowercase/trimmed for matching; anyone NOT
 *  listed here falls back to auto-generated initials instead (see
 *  labelEmployeeInitials_) rather than the label printing with a blank
 *  box. Update this map (and redeploy) whenever that mapping needs to
 *  change for someone, rather than relying on the auto-generated
 *  fallback to happen to match. */
const LABEL_EMPLOYEE_INITIALS_ = {
  "harshit": "HM",
  "gautam": "GM",
  "jitendra": "JB",
  "karamveer": "KM",
  "yogendra": "YS",
  "habib": "HB",
  "pramil donawat": "PJD"
};
/** Resolves the initials printed in the label's employee box for
 *  whoever is logged in when the print is sent. Checks the explicit
 *  mapping above first; anyone not listed gets auto-generated initials
 *  instead — the first letter of each word in their name, uppercased,
 *  capped at 3 letters — so a new employee always gets SOMETHING on
 *  the label rather than a blank box. */
function labelEmployeeInitials_(employeeName) {
  const name = (employeeName || "").toString().trim();
  if (!name) return "";
  const key = name.toLowerCase();
  if (LABEL_EMPLOYEE_INITIALS_[key] !== undefined) return LABEL_EMPLOYEE_INITIALS_[key];
  return name.split(/\s+/).map(w => w.charAt(0).toUpperCase()).join("").slice(0, 3);
}

/** Estimates the physical printed width (in mm) of a Code128 barcode.
 *  All-numeric values render as Code128 Subset C (2 digits per symbol);
 *  anything else (alphanumeric SKU/ASIN-style values) renders as
 *  Subset B (1 character per symbol). Official Code128 length formula:
 *  L = (11*C + 35) * X, where C is the symbol count and X is the
 *  narrow-bar dot width. */
function labelEstimateCode128Width_(value, narrowBarWidthDots) {
  const str = String(value || "");
  const isAllDigits = /^\d+$/.test(str);
  const symbols = isAllDigits ? Math.ceil(str.length / 2) : str.length;
  const totalUnits = 11 * symbols + 35;
  return (totalUnits * narrowBarWidthDots) / labelDotsPerMm_();
}

/** Wider narrow-bar for all-numeric UPC-style codes (Subset C's digit-
 *  pairing leaves plenty of spare room); narrower for alphanumeric
 *  codes (already close to the label's width limit). */
function labelPickNarrowBarWidth_(value) {
  const isAllDigits = /^\d+$/.test(String(value || ""));
  return isAllDigits ? 5 : 3;
}

function labelTruncate_(str, maxChars) {
  str = String(str || "");
  if (str.length <= maxChars) return str;
  return str.slice(0, maxChars - 3) + "...";
}

/** Wraps text to exactly 2 lines on word boundaries (never mid-word).
 *  If what's left after line 1 still doesn't fit line 2, it's
 *  truncated with "..." — only kicks in for genuinely long values. */
function labelWrapToTwoLines_(str, maxCharsPerLine) {
  str = String(str || "").trim();
  if (str.length <= maxCharsPerLine) return [str, ""];

  const words = str.split(/\s+/);
  let line1 = "";
  let i = 0;
  for (; i < words.length; i++) {
    const candidate = line1 ? line1 + " " + words[i] : words[i];
    if (candidate.length > maxCharsPerLine) break;
    line1 = candidate;
  }
  if (!line1) {
    line1 = words[0].slice(0, maxCharsPerLine);
    i = 1;
  }
  const line2Raw = words.slice(i).join(" ");
  const line2 = labelTruncate_(line2Raw, maxCharsPerLine);
  return [line1, line2];
}

function labelManufacturerLines_(country) {
  const isIndia = String(country || "India").toLowerCase().startsWith("ind");
  const header = isIndia ? "Manufactured & Packed By:" : "Packed By:";
  return [header, LABEL_CONFIG_.MANUFACTURER.name, LABEL_CONFIG_.MANUFACTURER.address];
}

/** Builds the raw TSPL command stream for one SKU's label, ported
 *  as-is from the standalone Travalate Label System (60mm x 40mm,
 *  platform-initial box + barcode + product name + two-column detail
 *  block). `data` is the labelData object built by
 *  generateSkuLabelTspl_impl_ below. */
function buildLabelTspl_(data, qty) {
  const widthMm = LABEL_CONFIG_.LABEL_WIDTH_MM;
  const heightMm = LABEL_CONFIG_.LABEL_HEIGHT_MM;
  const gapMm = LABEL_CONFIG_.GAP_MM;

  const lines = [];
  lines.push(`SIZE ${widthMm} mm,${heightMm} mm`);
  lines.push(`GAP ${gapMm} mm,0 mm`);
  lines.push(`DIRECTION 1`);
  lines.push(`DENSITY ${LABEL_CONFIG_.DENSITY}`);
  lines.push(`SPEED ${LABEL_CONFIG_.SPEED}`);
  lines.push(`CLS`);

  // ---- Platform initial box (top-left) ----
  const boxX = 1.5, boxY = 1.5, boxW = 9, boxH = 9;
  lines.push(
    `BOX ${labelMmToDots_(boxX)},${labelMmToDots_(boxY)},${labelMmToDots_(boxX + boxW)},${labelMmToDots_(boxY + boxH)},2`
  );
  lines.push(
    `TEXT ${labelMmToDots_(boxX + 3)},${labelMmToDots_(boxY + 2.4)},"5",0,1,1,"${labelPlatformInitial_(data.platform)}"`
  );

  // ---- Employee-initials box, directly below the platform box ----
  // Deliberately compact (roughly half the platform box's own width and
  // height) and placed with NO extra gap added anywhere else on the
  // label: the space between the bottom of the platform box and where
  // the product name line starts is only ~4.8mm to begin with, and
  // pushing that down to fit a bigger box here would tighten the
  // detail block's line spacing below, which was already tuned once
  // before to stop text overrunning the right column. data.empInitials
  // is resolved by labelEmployeeInitials_ below.
  const empBoxX = boxX, empBoxGap = 0.3, empBoxW = 4.5, empBoxH = 4;
  const empBoxY = boxY + boxH + empBoxGap;
  lines.push(
    `BOX ${labelMmToDots_(empBoxX)},${labelMmToDots_(empBoxY)},${labelMmToDots_(empBoxX + empBoxW)},${labelMmToDots_(empBoxY + empBoxH)},2`
  );
  lines.push(
    `TEXT ${labelMmToDots_(empBoxX + 0.6)},${labelMmToDots_(empBoxY + 0.9)},"2",0,1,1,"${labelTsplEscape_(data.empInitials)}"`
  );

  // ---- Barcode (Code128), to the right of the platform box ----
  const barcodeAreaX = boxX + boxW + 1;
  const barcodeAreaRightMargin = 1;
  const barcodeAreaWidth = widthMm - barcodeAreaX - barcodeAreaRightMargin;
  const barcodeHmm = 8;
  const narrowBar = labelPickNarrowBarWidth_(data.barcodeValue);
  const estimatedBarcodeWidthMm = labelEstimateCode128Width_(data.barcodeValue, narrowBar);
  const barcodeCenterOffset = Math.max(0, (barcodeAreaWidth - estimatedBarcodeWidthMm) / 2);
  const barcodeX = barcodeAreaX + barcodeCenterOffset;
  lines.push(
    `BARCODE ${labelMmToDots_(barcodeX)},${labelMmToDots_(boxY)},"128",${labelMmToDots_(barcodeHmm)},0,0,${narrowBar},${narrowBar},"${labelTsplEscape_(data.barcodeValue)}"`
  );

  // ---- Barcode value text, centered under the BARCODE ITSELF (not the
  // whole label — the barcode sits well right of the platform box, so
  // centering against the full label width would push the text off to
  // one side of the actual bars). Estimated the same way the barcode
  // bars' own width is estimated: Font "2" nominal 12-dot char cell.
  // Clamped so it can never start left of the barcode's own left edge,
  // in case a very short numeric value would otherwise center further
  // left than that.
  let y = Math.max(boxY + boxH, boxY + barcodeHmm) + 1.5;
  const textLeftMargin = 3;
  const barcodeTextWidthMm = String(data.barcodeValue || "").length * (12 / labelDotsPerMm_());
  const barcodeTextX = Math.max(barcodeAreaX, barcodeX + (estimatedBarcodeWidthMm - barcodeTextWidthMm) / 2);
  lines.push(`TEXT ${labelMmToDots_(barcodeTextX)},${labelMmToDots_(y)},"2",0,1,1,"${labelTsplEscape_(data.barcodeValue)}"`);
  y += 2.3;
  y += 1;

  // ---- Product name, left-aligned, max 2 lines with "..." fallback ----
  const nameLines = labelWrapToTwoLines_(data.productName, 53);
  lines.push(`TEXT ${labelMmToDots_(textLeftMargin)},${labelMmToDots_(y)},"2",0,1,1,"${labelTsplEscape_(nameLines[0])}"`);
  y += 2.3;
  if (nameLines[1]) {
    lines.push(`TEXT ${labelMmToDots_(textLeftMargin)},${labelMmToDots_(y)},"2",0,1,1,"${labelTsplEscape_(nameLines[1])}"`);
  }
  y += 2.3;
  y += 1;

  // ---- Two-column block: left = product/platform details, right =
  // manufacturer + customer care ----
  const leftX = 3;
  const rightX = widthMm / 2 + 1;
  let leftY = y;
  let rightY = y;
  const leftLineStep = (heightMm - y - 1.5) / 9;
  const rightLineStep = (heightMm - y - 1.5) / 8;
  // Font "2" (used here until now) measured wider in real prints than
  // its nominal 12-dot spec — at COL_MAX_CHARS=27 that was enough to run
  // a long SKU straight into the right column's text, and independently
  // run the wrapped manufacturer address past the label's own right
  // edge (both reported against a physical print). Font "1" is TSC's
  // next size down — already proven legible on this exact printer (the
  // "(Inclusive of Taxes)" sub-line below has used it all along) — and
  // buys enough real width back to fit every fixed string here (the
  // longest, "Manufactured & Packed By:", is 25 characters) with actual
  // margin to spare, rather than sitting right at the edge like before.
  const FONT = "1";
  const COL_MAX_CHARS = 34;

  const leftLines = [
    `SKU: ${labelTsplEscape_(data.sku)}`,
    `MRP: Rs. ${labelTsplEscape_(data.mrp)}.00`,
    `MFG Date: ${labelTsplEscape_(data.mfgDate)}`,
    `Qty: ${labelTsplEscape_(data.quantity)}`,
    `Brand: ${labelTsplEscape_(data.brand)}`,
    `Type: ${labelTsplEscape_(labelTruncate_(data.productType, 16))}`,
    `Color: ${labelTsplEscape_(data.color)}`,
    `Origin: ${labelTsplEscape_(data.country)}`,
  ];

  leftLines.forEach((txt, idx) => {
    lines.push(`TEXT ${labelMmToDots_(leftX)},${labelMmToDots_(leftY)},"${FONT}",0,1,1,"${labelTruncate_(txt, COL_MAX_CHARS)}"`);
    leftY += leftLineStep;
    if (idx === 1) {
      lines.push(`TEXT ${labelMmToDots_(leftX)},${labelMmToDots_(leftY)},"1",0,1,1,"(Inclusive of Taxes)"`);
      leftY += leftLineStep;
    }
  });

  const mfgHeaderAndName = labelManufacturerLines_(data.country).slice(0, 2);
  const addressLines = labelWrapToTwoLines_(LABEL_CONFIG_.MANUFACTURER.address, COL_MAX_CHARS);
  const rightLines = mfgHeaderAndName
    .concat(addressLines.filter((l) => l !== ""))
    .concat([
      "Customer Care:",
      `Ph: ${LABEL_CONFIG_.CUSTOMER_CARE.contact}`,
      LABEL_CONFIG_.CUSTOMER_CARE.email,
      LABEL_CONFIG_.CUSTOMER_CARE.website,
    ]);

  rightLines.forEach((txt) => {
    lines.push(`TEXT ${labelMmToDots_(rightX)},${labelMmToDots_(rightY)},"${FONT}",0,1,1,"${labelTruncate_(labelTsplEscape_(txt), COL_MAX_CHARS)}"`);
    rightY += rightLineStep;
  });

  lines.push(`PRINT ${qty},1`);

  return lines.join("\r\n") + "\r\n";
}

/** Generates the TSPL for one SKU's label, `qty` copies. Blinkit,
 *  Zepto, and Swiggy (any PO-driven platform — see poPlatformConfig_;
 *  Amazon isn't included here since it has no UPC column this reuses
 *  the same way). The SKU's barcode/UPC for THAT platform and MRP
 *  (from SKU_MASTER, same columns everything else uses) must both be
 *  present, or this returns a clear "map it first" error instead of
 *  printing a blank/wrong barcode. */
function generateSkuLabelTspl_impl_(sku, platform, qty, employeeName) {
  try {
    platform = (platform || "blinkit").toString().trim().toLowerCase();
    if (!poPlatformConfig_(platform)) {
      return { success: false, message: "Product Label printing is only available for Blinkit, Zepto, and Swiggy." };
    }
    sku = (sku || "").toString().trim();
    if (!sku) return { success: false, message: "No SKU given." };
    const qtyNum = Math.max(0, parseInt(qty, 10) || 0);
    if (!qtyNum) return { success: false, message: "Quantity must be at least 1." };

    const skuRows = getSkuData();
    const row = skuRows.find((r) => r.sku === sku);
    if (!row) return { success: false, message: 'SKU "' + sku + '" not found in SKU_MASTER.' };

    const roFields = roFieldsForPlatform_(platform);
    const barcodeValue = (row[roFields.upcField] || "").toString().trim();
    if (!barcodeValue) {
      return { success: false, message: 'SKU "' + sku + '" has no ' + (platform.charAt(0).toUpperCase() + platform.slice(1)) + ' barcode/UPC in SKU_MASTER — add one in the SKU Master tab before printing labels.' };
    }
    if (!row.mrp) {
      return { success: false, message: 'SKU "' + sku + '" has no MRP in SKU_MASTER — add one in the SKU Master tab before printing labels.' };
    }

    // MFG Date is no longer a per-SKU value maintained in SKU_MASTER —
    // it's always computed fresh at print time as "20 days before
    // today", same MMM-yy format getSkuData() used to read it in. E.g.
    // printed on Oct 20 -> Sep 30 -> "SEP-26"; printed on Oct 21 ->
    // Oct 1 -> "OCT-26". No SKU_MASTER lookup/validation needed for it
    // at all anymore.
    const mfgDateObj = new Date();
    mfgDateObj.setDate(mfgDateObj.getDate() - 20);
    const mfgDate = Utilities.formatDate(mfgDateObj, Session.getScriptTimeZone() || "Etc/UTC", "MMM-yy").toUpperCase();

    const labelData = {
      platform: platform.charAt(0).toUpperCase() + platform.slice(1),
      productName: row.description || sku,
      brand: LABEL_CONFIG_.BRAND,
      country: row.country || "India",
      barcodeValue: barcodeValue,
      sku: sku,
      mrp: row.mrp,
      mfgDate: mfgDate,
      quantity: row.packQty || "1",
      productType: row.productType,
      color: row.color,
      empInitials: labelEmployeeInitials_(employeeName),
    };

    const tspl = buildLabelTspl_(labelData, qtyNum);
    const safeSku = sku.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename =
      "label_" + labelData.platform + "_" + safeSku + "_" +
      Utilities.formatDate(new Date(), Session.getScriptTimeZone() || "Etc/UTC", "yyyyMMdd_HHmmss") + ".tspl";

    return { success: true, tspl: tspl, filename: filename };
  } catch (err) {
    return { success: false, message: err.message };
  }
}

/** Public wrapper called from the Balance popup's 🟢 All / 🟡 Custom
 *  buttons. */
function generateSkuLabelTspl(sku, platform, qty, employeeName) {
  maint_();
  return generateSkuLabelTspl_impl_(sku, platform, qty, employeeName);
}

// ---------------------------------------------------------------
// QZ TRAY SIGNING — stops the repeated "Allow" popups. Ported as-is
// from the standalone label app; see that project's SETUP_GUIDE.md for
// the one-time cert-generation walkthrough. The private key must NEVER
// be sent to or stored in the browser — it stays in Script Properties
// (server-side only) and is used to sign each request on demand via
// signQzRequest(), which the page calls instead of signing locally.
// ---------------------------------------------------------------

/** Reads the QZ private key from Script Properties. It is pasted by hand
 *  into Project Settings > Script Properties as QZ_PRIVATE_KEY_2 and must
 *  never be written in this file. Re-wraps the text, because the
 *  settings box can lose the line breaks. Returns "" if not set. */
function qzPrivateKey_() {
  const raw = PropertiesService.getScriptProperties().getProperty("QZ_PRIVATE_KEY_2") || "";
  const body = raw.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  if (!body) return "";
  return "-----BEGIN PRIVATE KEY-----\n" + body.match(/.{1,64}/g).join("\n") + "\n-----END PRIVATE KEY-----\n";
}

/** Returns the QZ Tray digital certificate text (the PUBLIC half) so
 *  the page can supply it via qz.security.setCertificatePromise(). */
function getQzCertificate() {
  maint_();
  return qzPrivateKey_() ? LABEL_CONFIG_.QZ_CERTIFICATE : ""; // no key yet = unsigned mode
}

/** Signs a value on the server using the private key stored in Script
 *  Properties, returning the base64 signature QZ Tray expects. The
 *  page calls this via google.script.run instead of signing locally,
 *  so the private key never leaves the server. */
function signQzRequest(valueToSign) {
  maint_();
  const privateKey = qzPrivateKey_();
  if (!privateKey) {
    throw new Error("QZ Tray private key not configured — add QZ_PRIVATE_KEY_2 in Project Settings > Script Properties.");
  }
  const signatureBytes = Utilities.computeRsaSha256Signature(valueToSign, privateKey);
  return Utilities.base64Encode(signatureBytes);
}

// NOTE: the last-used label printer is deliberately NOT remembered here
// via PropertiesService — this app is explicitly built to run on shared
// packing-station PCs (see the sessionStorage comment on SESSION_STORAGE_KEY_
// in ShipmentManagerIndex.html), and a label printer is physically wired
// to one PC, not to whichever employee happens to be logged in right now.
// Worse, this web app typically runs "Execute as: Me" so every visitor
// shares ONE effective script user — PropertiesService.getUserProperties()
// would be the SAME store for every packing station, not a separate one
// per PC, so different stations' printer choices would overwrite each
// other. The printer choice is saved client-side in localStorage instead
// (see initQzTrayForLabels_ in ShipmentManagerIndex.html) — genuinely
// per-browser/per-PC, and persists across logins on that same PC.

// ════════════════════════════════════════════════════════════════
//  GRN & DN CHECK  (module SHIPMENT_GRN_DN — admins, plus employees
//  who have it ticked)
//
//  The Shipments tab's "🔍 Check GRN & DN" button starts a check: every
//  Blinkit / Zepto / Swiggy shipment on screen gets a 📦 GRN chip and a
//  🧾 DN chip. The figures come from the QC Issues Tracker sheet, which
//  the daily portal scrape (a scheduled Claude run in Chrome) refreshes:
//    PORTAL_GRN        one row per GRN (every GRN of the last 60 days)
//    PORTAL_GRN_LINES  item lines, but only those where GRN < ordered:
//                      a line that is not listed was received in full
//    PORTAL_DN_LINES   lines of each debit / discrepancy note (Blinkit),
//                      column PdfUrl = the portal's PDF link
//    PORTAL_DN         debit notes (Zepto / Swiggy); counted against a
//                      PO only when RefPO is filled in
//  Nothing here writes to that sheet.
//
//  DN PDFs are copied into this sheet's DN_PDFS tab (base64 in 45,000-
//  character pieces, like PO_POD keeps its photos in cells) so they
//  can still be downloaded after the portal link stops working. The copy
//  runs: when the scrape opens ?archiveDnPdfs=1, every hour from a
//  trigger that the first check installs, and on a download if the PDF
//  is not copied yet.
// ════════════════════════════════════════════════════════════════
const QC_TRACKER_SS_ID = "1l-4a9P8SPDyaididSso_u6Jvey6KCeiqFMp2oF68oig";
const SHEET_DN_PDFS = "DN_PDFS"; // PLATFORM | REF_NO | DN_NO | SAVED_AT | SOURCE | BYTES | CHUNKS | DATA_1 …
const DN_PDF_DATA_COL_ = 8;
const DN_PDF_CHUNK_ = 45000;
const DN_PDF_MAX_BYTES_ = 1500000;

function qcKey_(platform, ref) {
  return String(platform || "").trim().toLowerCase() + "|" + String(ref || "").trim();
}

/** A QC tab as objects keyed by its header row ([] if the tab is missing). */
// ── Cached copy of the QC Issues Tracker's portal tabs ──
// Opening that spreadsheet and reading its four portal tabs was most of
// the time the GRN & DN check took. The tabs are kept here in the script
// cache (as JSON, in 90 KB pieces) for QC_PORTAL_CACHE_SECS_, and rebuilt
// at once when the scrape opens ?archiveDnPdfs=1 after writing them, or
// when someone clicks ↻ Refresh. In the copy, dates are already text
// ("yyyy-MM-dd", or "yyyy-MM-dd HH:mm" for a column ending in "At") and
// a PdfUrl is only a marker ("https://cached") saying a link exists: the
// PDF copier (qcDnPdfSources_) still reads the real links from the sheet.
const QC_PORTAL_CACHE_KEY_ = "QC_PORTAL_V1";
const QC_PORTAL_CACHE_SECS_ = 900;
const QC_PORTAL_TABS_ = ["PORTAL_GRN", "PORTAL_GRN_LINES", "PORTAL_DN_LINES", "PORTAL_DN"];
const QC_PORTAL_PIECE_ = 90000;

function qcPortalTabs_(rebuild) {
  const cache = CacheService.getScriptCache();
  if (!rebuild) {
    try {
      const n = parseInt(cache.get(QC_PORTAL_CACHE_KEY_ + "_N"), 10);
      if (n > 0) {
        const keys = [];
        for (let i = 0; i < n; i++) keys.push(QC_PORTAL_CACHE_KEY_ + "_" + i);
        const got = cache.getAll(keys);
        if (keys.every(k => typeof got[k] === "string")) return JSON.parse(keys.map(k => got[k]).join(""));
      }
    } catch (e) { /* read the sheet instead */ }
  }
  const qc = SpreadsheetApp.openById(QC_TRACKER_SS_ID);
  const out = {};
  QC_PORTAL_TABS_.forEach(t => {
    out[t] = qcReadTab_(qc, t).map(o => {
      const r = {};
      Object.keys(o).forEach(h => {
        let v = o[h];
        if (h === "PdfUrl") v = qcPdfUrl_(v) ? "https://cached" : "";
        else if (v instanceof Date) v = qcDateText_(v, /At$/.test(h));
        if (v !== "" && v !== null && v !== undefined) r[h] = v;
      });
      return r;
    });
  });
  try {
    const json = JSON.stringify(out);
    if (json.length < 8000000) {
      const pieces = {};
      let n = 0;
      for (let i = 0; i < json.length; i += QC_PORTAL_PIECE_) pieces[QC_PORTAL_CACHE_KEY_ + "_" + (n++)] = json.slice(i, i + QC_PORTAL_PIECE_);
      cache.putAll(pieces, QC_PORTAL_CACHE_SECS_);
      cache.put(QC_PORTAL_CACHE_KEY_ + "_N", String(n), QC_PORTAL_CACHE_SECS_);
    }
  } catch (e) { /* too big for the cache: it is simply read from the sheet next time too */ }
  return out;
}

function qcReadTab_(ss, name) {
  const sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  const vals = sh.getDataRange().getValues();
  const hdr = vals[0].map(h => String(h || "").trim());
  const out = [];
  for (let i = 1; i < vals.length; i++) {
    if (vals[i].join("") === "") continue;
    const o = {};
    hdr.forEach((h, j) => { if (h) o[h] = vals[i][j]; });
    out.push(o);
  }
  return out;
}

/** Dates in the QC sheet come as Date cells, sheet serial numbers or text. */
function qcDateText_(v, withTime) {
  if (v === "" || v === null || v === undefined) return "";
  const fmt = withTime ? "yyyy-MM-dd HH:mm" : "yyyy-MM-dd";
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), fmt);
  if (typeof v === "number" && v > 30000 && v < 80000) {
    // A serial number is the sheet's own wall-clock time: read it back as UTC.
    return Utilities.formatDate(new Date(Math.round((v - 25569) * 86400000)), "UTC", fmt);
  }
  return String(v).trim();
}

function qcNum_(v) {
  if (typeof v === "number") return v;
  const n = parseFloat(String(v || "").replace(/[₹,\s]/g, ""));
  return isNaN(n) ? 0 : n;
}

/** The scrape writes the PDF link URL-encoded (its page script cannot return ? & =). */
function qcPdfUrl_(v) {
  let s = String(v || "").trim();
  if (/^https?%3A/i.test(s)) { try { s = decodeURIComponent(s); } catch (e) { return ""; } }
  return /^https:\/\//i.test(s) ? s : "";
}

/** The scraper's PdfLink column in PORTAL_DN: a link to open the PDF (a Drive file for Zepto,
 *  the Swiggy vendor portal for Swiggy). It is only shown as a link, never downloaded here.
 *  Only a plain https link is kept. */
function qcPdfLink_(v) {
  const s = String(v || "").trim();
  return /^https:\/\/[^\s"'<>`]+$/i.test(s) ? s : "";
}

function ensureDnPdfSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_DN_PDFS);
  if (!sh) {
    sh = ss.insertSheet(SHEET_DN_PDFS);
    sh.appendRow(["PLATFORM", "REF_NO", "DN_NO", "SAVED_AT", "SOURCE", "BYTES", "CHUNKS", "DATA"]);
    sh.setFrozenRows(1);
  }
  return sh;
}

/** "platform|DN_NO" → sheet row number, for every DN PDF already copied. */
function dnPdfIndex_() {
  const sh = ensureDnPdfSheet_();
  const n = sh.getLastRow() - 1;
  const map = {};
  if (n < 1) return map;
  sh.getRange(2, 1, n, 3).getValues().forEach((r, i) => {
    if (r[2]) map[qcKey_(r[0], r[2])] = i + 2;
  });
  return map;
}

/** Downloads one DN PDF and keeps it in DN_PDFS. Returns {success, message}. */
function saveDnPdfFromUrl_(platform, refNo, dnNo, url) {
  let resp;
  try { resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true }); }
  catch (e) { return { success: false, message: "Could not reach the portal's PDF link: " + e.message }; }
  if (resp.getResponseCode() !== 200) {
    return { success: false, message: "The portal's PDF link answered " + resp.getResponseCode() + " (it has probably expired; the next scrape brings a fresh one)." };
  }
  const bytes = resp.getBlob().getBytes();
  if (bytes.length < 5 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== "%PDF") {
    return { success: false, message: "The portal's link did not return a PDF." };
  }
  return storeDnPdfBytes_(platform, refNo, dnNo, bytes, url.split("?")[0]);
}

/** Keeps one DN PDF's bytes in DN_PDFS (replacing an earlier copy). source = where it came from. */
function storeDnPdfBytes_(platform, refNo, dnNo, bytes, source) {
  if (bytes.length > DN_PDF_MAX_BYTES_) return { success: false, message: "The DN PDF is too large to keep (" + bytes.length + " bytes)." };
  const b64 = Utilities.base64Encode(bytes);
  const chunks = [];
  for (let i = 0; i < b64.length; i += DN_PDF_CHUNK_) chunks.push(b64.slice(i, i + DN_PDF_CHUNK_));
  const sh = ensureDnPdfSheet_();
  const row = [String(platform).toLowerCase(), String(refNo || ""), String(dnNo), new Date(),
    String(source || ""), bytes.length, chunks.length].concat(chunks);
  const existing = dnPdfIndex_()[qcKey_(platform, dnNo)];
  const rowNo = existing || sh.getLastRow() + 1;
  if (existing) sh.getRange(existing, 1, 1, Math.max(sh.getLastColumn(), row.length)).clearContent();
  sh.getRange(rowNo, 1, 1, row.length).setValues([row]);
  return { success: true };
}

/** Copies every DN PDF the QC sheet links to that is not in DN_PDFS yet.
 *  Run by the hourly trigger, by ?archiveDnPdfs=1 and by the check itself.
 *  Only links from the QC sheet are ever fetched. */
function archiveQcDnPdfs() {
  MAINT_PASS_ = true; // an automatic job: goes on during Maintenance Mode
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { success: true, saved: 0, failed: 0, message: "Another copy is already running." };
  const started = Date.now();
  let saved = 0, failed = 0;
  const errors = [];
  try {
    const have = dnPdfIndex_();
    const todo = {};
    qcDnPdfSources_(SpreadsheetApp.openById(QC_TRACKER_SS_ID)).forEach(l => {
      const k = qcKey_(l.platform, l.dnNo);
      if (!have[k] && !todo[k]) todo[k] = l;
    });
    for (const k of Object.keys(todo)) {
      if (Date.now() - started > 240000) break; // stay well inside the 6-minute limit
      const t = todo[k];
      const r = saveDnPdfFromUrl_(t.platform, t.refNo, t.dnNo, t.url);
      if (r.success) saved++; else { failed++; errors.push(t.dnNo + ": " + r.message); }
    }
    return { success: true, saved, failed, errors: errors.slice(0, 10) };
  } catch (e) {
    return { success: false, saved, failed, message: e.message };
  } finally { lock.releaseLock(); }
}

/** Every DN in the QC sheet that has a PDF link: [{platform, refNo, dnNo, url}].
 *  Blinkit: PORTAL_DN_LINES → PdfUrl. Zepto / Swiggy: PORTAL_DN → PdfUrl, once the
 *  portal scrape writes that column (until then their PDFs come only from 📤 Upload). */
function qcDnPdfSources_(qc) {
  const out = [];
  qcReadTab_(qc, "PORTAL_DN_LINES").forEach(l => {
    const url = qcPdfUrl_(l.PdfUrl), dn = String(l.DNNo || "").trim();
    if (url && dn) out.push({ platform: l.Platform, refNo: l.RefNo, dnNo: dn, url: url });
  });
  qcReadTab_(qc, "PORTAL_DN").forEach(d => {
    const url = qcPdfUrl_(d.PdfUrl), dn = String(d.DNNo || "").trim();
    if (url && dn) out.push({ platform: d.Platform, refNo: d.RefPO, dnNo: dn, url: url });
  });
  return out;
}

/** Installs the hourly archiveQcDnPdfs trigger once (runs as the web app's owner). */
function ensureDnPdfArchiveTrigger_() {
  try {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty("DN_PDF_TRIGGER") === "1") return;
    const has = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === "archiveQcDnPdfs");
    if (!has) ScriptApp.newTrigger("archiveQcDnPdfs").timeBased().everyHours(1).create();
    props.setProperty("DN_PDF_TRIGGER", "1");
  } catch (e) { /* the check still works; PDFs are then copied on download */ }
}

// ── Update from the portals (module PORTAL_UPDATE) ──
// The page's "Update from portals" button lets the Chrome extension (portal-extension/) read the three
// portals and hands the rows to savePortalData. They are written into the QC Issues Tracker by the script
// in the Shipment Manager's Sheet (cloud/google-follow/PortalSave.gs), as the daily scrape did.
function portalNo_(name, role) {
  return employeeHasModule_(name, role, "PORTAL_UPDATE") ? null
    : JSON.stringify({ success: false, message: "You do not have access to Update from Portals. An admin can tick it under Settings, People." });
}

/** What the tracker already has: the extension marks new and changed rows with it and reads only new DN PDFs. */
function getPortalKnown(requesterName, requesterRole) {
  maint_();
  const no = portalNo_(requesterName, requesterRole);
  if (no) return no;
  const t = qcPortalTabs_(true);
  const some = (rows, cols) => rows.map(r => { const o = {}; cols.forEach(c => { o[c] = r[c] === undefined ? "" : String(r[c]).trim(); }); return o; });
  // Zepto's GRNs leave out items that never came: what each PO ordered, by barcode, from this app's own PO sheet.
  const ean = {}, zeptoPo = {};
  skuRowsList_().forEach(s => { if (s.zeptoItemId && s.zepto) ean[String(s.zeptoItemId).trim()] = String(s.zepto).trim(); });
  ensurePoSheet_("zepto").getDataRange().getValues().slice(1).forEach(r => {
    if (String(r[PO_COLS.STATUS - 1] || "").trim().toUpperCase() === "CANCELLED") return;
    const po = String(r[PO_COLS.PO_NUMBER - 1] || "").trim(), code = String(r[PO_COLS.ITEM_CODE - 1] || "").trim(), k = ean[code] || code;
    if (!po || !k) return;
    const o = zeptoPo[po] || (zeptoPo[po] = {});
    o[k] = (o[k] || 0) + (parseInt(r[PO_COLS.PO_QTY - 1], 10) || 0);
  });
  return JSON.stringify({ success: true, tracker: {
    zeptoPo: zeptoPo,
    grn: some(t.PORTAL_GRN, ["Platform", "RefNo", "OrderedQty", "ReceivedQty", "GRNDate"]),
    dn: some(t.PORTAL_DN, ["Platform", "DNNo", "Classification", "Amount", "DNDate"]),
    dnl: some(t.PORTAL_DN_LINES, ["Platform", "DNNo", "DNDate", "DNTotal"])
  } });
}

/** Only says whether this person may save. The server (cloud/shared/gas/app.js, follow.portal) then has the rows
 *  checked (write = false: only counted) or written in the Sheet's script. */
function savePortalData(requesterName, requesterRole, data, write) {
  maint_();
  const no = portalNo_(requesterName, requesterRole);
  if (no) return no;
  if (!data || !Array.isArray(data.grn)) return JSON.stringify({ success: false, message: "Nothing to save." });
  return JSON.stringify({ success: true, go: true });
}

/** getSkuData() as an array (it returns an object when SKU_MASTER is missing). */
/**
 * SKU name and GST % for a platform's Item Code or barcode, from SKU_MASTER: {skuFor(p, code), taxFor(p, code)}.
 * The platform's own codes come first: one product's barcode on one platform can be another product's on
 * another (Blinkit's 742177523127 is TR-1323, while TR-2750 uses it on Swiggy), so one mixed map gave the
 * wrong SKU. taxFor is null when unknown.
 */
function qcSkuLookup_() {
  const any = {}, anyTax = {}, own = {}, ownTax = {};
  skuRowsList_().forEach(s => {
    if (!s.sku) return;
    ["blinkitItemId", "zeptoItemId", "swiggyItemId", "blinkit", "zepto", "swiggy"].forEach(f => {
      if (!s[f]) return;
      const code = String(s[f]).trim(), pf = f.replace("ItemId", ""), tax = Number(s.tax);
      if (!(code in any)) { any[code] = s.sku; if (tax > 0) anyTax[code] = tax; }
      (own[pf] || (own[pf] = {}))[code] = s.sku;
      if (tax > 0) (ownTax[pf] || (ownTax[pf] = {}))[code] = tax;
    });
  });
  const pk = p => String(p || "").trim().toLowerCase();
  return {
    skuFor: (p, code) => { code = String(code || "").trim(); return code ? ((own[pk(p)] || {})[code] || any[code] || "") : ""; },
    taxFor: (p, code) => { code = String(code || "").trim(); if (!code) return null;
      const t = code in (own[pk(p)] || {}) ? (ownTax[pk(p)] || {})[code] : anyTax[code];
      return t > 0 ? t : null; }
  };
}

function skuRowsList_() {
  const s = getSkuData();
  return Array.isArray(s) ? s : [];
}

/** Shipped per platform Item Code for each wanted PO, over every (not deleted)
 *  shipment of that PO: packed in its boxes minus its Adjustments. */
function shippedByPoItem_(want) {
  const sh = ensureShipmentsSheet_();
  const n = sh.getLastRow() - 1;
  const out = {};
  if (n < 1) return out;
  const skuRows = skuRowsList_();
  const itemOf = {};
  Object.keys(PO_PLATFORM_CONFIG).forEach(p => {
    const f = PO_PLATFORM_CONFIG[p].itemIdField, m = itemOf[p] = {};
    skuRows.forEach(s => { if (s.sku && s[f]) m[String(s.sku).trim().toUpperCase()] = String(s[f]).trim(); });
  });
  sh.getRange(2, 1, n, SHIP_COLS.ADJUSTMENTS_JSON).getValues().forEach(r => {
    if (r[SHIP_COLS.DELETED - 1] === true || r[SHIP_COLS.DELETED - 1] === "TRUE") return;
    const p = String(r[SHIP_COLS.PLATFORM - 1] || "").trim().toLowerCase();
    const k = qcKey_(p, r[SHIP_COLS.PO_NUMBER - 1]);
    if (!want[k]) return;
    const o = out[k] || (out[k] = { byItem: {}, shipments: 0 });
    o.shipments++;
    const map = itemOf[p] || {};
    let boxes = [];
    try { boxes = JSON.parse(r[SHIP_COLS.BOXES_JSON - 1] || "[]"); } catch (e) { boxes = []; }
    const packed = sumPackedBySkuFromBoxes_(boxes);
    Object.keys(packed).forEach(sku => {
      const ic = map[String(sku).trim().toUpperCase()];
      if (ic) o.byItem[ic] = (o.byItem[ic] || 0) + packed[sku];
    });
    parseShipmentAdjustments_(r[SHIP_COLS.ADJUSTMENTS_JSON - 1]).forEach(a => {
      const ic = String(a.itemCode || "").trim() || map[String(a.sku || "").trim().toUpperCase()];
      if (ic) o.byItem[ic] = (o.byItem[ic] || 0) - (parseInt(a.qty, 10) || 0);
    });
  });
  return out;
}

/** The check: GRN and DN details for a list of POs.
 *  poKeys: [{platform, poNumber}]. Returns a JSON string (see getPoLineItems
 *  for why): {success, pos: {"platform|PO": {...}}, scrapedAt: {platform: "yyyy-MM-dd HH:mm"}}. */
function getGrnDnForShipments(requesterName, requesterRole, poKeys, fresh) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_GRN_DN")) {
      return JSON.stringify({ success: false, message: "You do not have access to the GRN & DN check." });
    }
    return grnDnForPos_(poKeys, fresh);
  } catch (e) {
    return JSON.stringify({ success: false, message: e.message });
  }
}

/** The work of getGrnDnForShipments, without the check who asks. Never add it to PAGE_API_. */
function grnDnForPos_(poKeys, fresh) {
  try {
    const want = {};
    (poKeys || []).slice(0, 500).forEach(k => {
      const p = String((k && k.platform) || "").trim().toLowerCase();
      const po = String((k && k.poNumber) || "").trim();
      if (po && poPlatformConfig_(p)) want[qcKey_(p, po)] = { platform: p, poNumber: po };
    });
    const keys = Object.keys(want);
    if (!keys.length) return JSON.stringify({ success: true, pos: {}, scrapedAt: {} });
    ensureDnPdfArchiveTrigger_();

    const qcp = qcPortalTabs_(!!fresh);
    const scrapedAt = {};
    const grnHdr = {}, grnLines = {}, dnLines = {}, dnHeads = {};
    qcp.PORTAL_GRN.forEach(g => {
      const p = String(g.Platform || "").trim().toLowerCase();
      const at = qcDateText_(g.ScrapedAt, true);
      if (at > (scrapedAt[p] || "")) scrapedAt[p] = at;
      const k = qcKey_(p, g.RefNo);
      if (!want[k]) return;
      const prev = grnHdr[k];
      const row = {
        orderedQty: qcNum_(g.OrderedQty), receivedQty: qcNum_(g.ReceivedQty),
        grnDate: qcDateText_(g.GRNDate), status: String(g.PortalStatus || ""),
        invoice: String(g.Invoice || ""), location: String(g.Location || "")
      };
      // A PO with more than one GRN: add them up, keep the latest date.
      grnHdr[k] = prev ? Object.assign(prev, {
        orderedQty: Math.max(prev.orderedQty, row.orderedQty), receivedQty: prev.receivedQty + row.receivedQty,
        grnDate: row.grnDate > prev.grnDate ? row.grnDate : prev.grnDate
      }) : row;
    });
    qcp.PORTAL_GRN_LINES.forEach(l => {
      const k = qcKey_(l.Platform, l.RefNo);
      if (want[k]) (grnLines[k] = grnLines[k] || []).push(l);
    });
    qcp.PORTAL_DN_LINES.forEach(l => {
      const k = qcKey_(l.Platform, l.RefNo);
      if (want[k]) (dnLines[k] = dnLines[k] || []).push(l);
    });
    qcp.PORTAL_DN.forEach(d => {
      const k = qcKey_(d.Platform, d.RefPO);
      if (String(d.RefPO || "").trim() && want[k]) (dnHeads[k] = dnHeads[k] || []).push(d);
    });

    // PO lines (PO Qty) from this app's own PO sheets, one read per platform.
    const poLines = {};
    const orderDate = {};
    const platforms = {};
    keys.forEach(k => { platforms[want[k].platform] = true; });
    Object.keys(platforms).forEach(p => {
      const data = ensurePoSheet_(p).getDataRange().getValues();
      for (let i = 1; i < data.length; i++) {
        const r = data[i];
        if (String(r[PO_COLS.STATUS - 1] || "").trim().toUpperCase() === "CANCELLED") continue;
        const k = qcKey_(p, r[PO_COLS.PO_NUMBER - 1]);
        if (!want[k]) continue;
        const up = formatDateForCompare_(r[PO_COLS.UPLOAD_DATE - 1]);
        if (up && (!orderDate[k] || up < orderDate[k])) orderDate[k] = up;
        (poLines[k] = poLines[k] || []).push({
          itemCode: String(r[PO_COLS.ITEM_CODE - 1] || "").trim(),
          upc: String(r[PO_COLS.UPC - 1] || "").trim(),
          description: String(r[PO_COLS.DESCRIPTION - 1] || "").trim(),
          poQty: parseInt(r[PO_COLS.PO_QTY - 1], 10) || 0,
          gst: parseFloat(r[PO_COLS.GST_PCT - 1])
        });
      }
    });
    const shipped = shippedByPoItem_(want);

    const look = qcSkuLookup_(), skuFor = look.skuFor;
    // Zepto's GRN names an item by its barcode only, but its PO lines carry only Zepto's Item Code: SKU_MASTER
    // links the two. {platform: {barcode: Item Code}}, from rows that have both.
    const itemByBarcode = {};
    skuRowsList_().forEach(s => Object.keys(PO_PLATFORM_CONFIG).forEach(p => {
      const code = String(s[p] || "").trim(), item = String(s[PO_PLATFORM_CONFIG[p].itemIdField] || "").trim();
      if (code && item) (itemByBarcode[p] || (itemByBarcode[p] = {}))[code] = item;
    }));
    const pdfs = dnPdfIndex_();
    const dnNotes = dnNotesIndex_();
    const dnReturns = dnReturnsIndex_();
    const poNotes = poNotesIndex_();

    const pos = {};
    keys.forEach(k => {
      const w = want[k], hdr = grnHdr[k] || null;
      const sh = shipped[k] || { byItem: {}, shipments: 0 };
      const lines = (poLines[k] || []).map(pl => ({
        itemCode: pl.itemCode, upc: pl.upc, poQty: pl.poQty,
        sku: skuFor(w.platform, pl.itemCode) || skuFor(w.platform, pl.upc) || pl.description || "",
        gst: pl.gst >= 0 ? pl.gst : null,
        shipped: Math.max(0, sh.byItem[pl.itemCode] || 0),
        grn: hdr ? pl.poQty : null, listed: false
      }));
      const byItem = {}, byUpc = {};
      lines.forEach(l => { if (l.itemCode) byItem[l.itemCode] = l; if (l.upc) byUpc[l.upc] = l; });
      const extra = [];
      (grnLines[k] || []).forEach(g => {
        const ic = String(g.ItemCode || "").trim(), upc = String(g.UPC || "").trim();
        const line = (ic && byItem[ic]) || (upc && byUpc[upc]) || (upc && byItem[upc])
          || (upc && byItem[(itemByBarcode[w.platform] || {})[upc]]);
        if (line) {
          line.grn = (line.listed ? line.grn : 0) + qcNum_(g.GRNQty);
          line.listed = true;
        } else {
          extra.push({ itemCode: ic || upc, upc: upc, sku: skuFor(w.platform, ic) || skuFor(w.platform, upc) || "",
            poQty: qcNum_(g.OrderedQty), shipped: 0, grn: qcNum_(g.GRNQty), listed: true });
        }
      });
      const allLines = lines.concat(extra);
      const totals = { poQty: 0, shipped: 0, grn: 0 };
      allLines.forEach(l => { totals.poQty += l.poQty; totals.shipped += l.shipped; totals.grn += (l.grn || 0); });
      if (hdr && !(grnLines[k] || []).length && hdr.receivedQty < hdr.orderedQty) {
        // Short on the portal but the scrape has no item lines for it yet: use the portal total.
        totals.grn = hdr.receivedQty;
        totals.linesMissing = true;
      }

      const dnMap = {};
      (dnLines[k] || []).forEach(l => {
        const no = String(l.DNNo || "").trim();
        if (!no) return;
        const d = dnMap[no] || (dnMap[no] = {
          dnNo: no, date: qcDateText_(l.DNDate), total: qcNum_(l.DNTotal), lines: [],
          pdf: pdfs[qcKey_(w.platform, no)] ? "saved" : "none",
          notes: dnNotes[qcKey_(w.platform, no)] || [],
          returns: dnReturns[qcKey_(w.platform, no)] || []
        });
        if (d.pdf === "none" && qcPdfUrl_(l.PdfUrl)) d.pdf = "link";
        const upc = String(l.UPC || "").trim();
        const po = byUpc[upc] || byItem[upc] || null;
        // The portal's Amount is before GST; the DN total includes it. Each line's GST % comes from its PO
        // line (else SKU_MASTER TAX), so a line is valued at its own rate (5% and 18% items on one DN).
        const gst = po && po.gst != null ? po.gst : look.taxFor(w.platform, upc);
        const amount = qcNum_(l.Amount);
        d.lines.push({ upc: upc, sku: (po && po.sku) || skuFor(w.platform, upc) || "",
          qty: qcNum_(l.Qty), amount: amount, gst: gst,
          gross: gst != null ? Math.round(amount * (100 + gst)) / 100 : null,
          reason: String(l.Reason || ""), remark: String(l.Remark || "") });
      });
      (dnHeads[k] || []).forEach(d => {
        const no = String(d.DNNo || "").trim();
        if (!no) return;
        const have = dnMap[no];
        if (have) {
          // Item lines already made this DN: add what only the PORTAL_DN row has.
          if (!have.classification) have.classification = String(d.Classification || "");
          if (!have.note) have.note = String(d.Note || "");
          if (!have.pdfLink) have.pdfLink = qcPdfLink_(d.PdfLink);
          if (have.pdf === "none" && qcPdfUrl_(d.PdfUrl)) have.pdf = "link";
          return;
        }
        dnMap[no] = { dnNo: no, date: qcDateText_(d.DNDate), total: qcNum_(d.Amount), lines: [],
          classification: String(d.Classification || ""), note: String(d.Note || ""),
          pdf: pdfs[qcKey_(w.platform, no)] ? "saved" : qcPdfUrl_(d.PdfUrl) ? "link" : "none",
          pdfLink: qcPdfLink_(d.PdfLink),
          notes: dnNotes[qcKey_(w.platform, no)] || [],
          returns: dnReturns[qcKey_(w.platform, no)] || [] };
      });
      const dns = Object.keys(dnMap).map(n => dnMap[n]).sort((a, b) => String(b.date).localeCompare(String(a.date)));

      pos[k] = { platform: w.platform, poNumber: w.poNumber, grn: hdr, lines: allLines, totals: totals,
        shipments: sh.shipments, dns: dns, dnTotal: dns.reduce((s, d) => s + d.total, 0),
        orderDate: orderDate[k] || "", poNote: poNotes[k] || null };
    });
    return JSON.stringify({ success: true, pos: pos, scrapedAt: scrapedAt });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.message });
  }
}

// ── DN follow-up: acknowledgements, notes and return tracking ──
// Kept in this sheet's DN_NOTES tab, one row per entry, never edited or
// deleted from the app: PLATFORM | DN_NO | PO_NUMBER | TYPE | TEXT | BY | AT.
// TYPE is ACK (the person has seen the DN), NOTE, TRACKING (material
// coming back to us: courier, tracking number, dispatch details) or TALLY
// (the debit note number it was entered under in Tally; the latest one
// counts, so a wrong number is fixed by entering it again). Only people
// with the DN_TALLY_ENTRY module (the finance person) can add TALLY.
// ACCEPT / UNACCEPT (admins only). An ACCEPT's TEXT is JSON {item: qty}: the
// quantity of each DN item (its UPC, or SKU without a UPC) we agree with; only
// those units come off the open DN amount. An empty TEXT (older entries, or a
// DN with no item lines) means the whole DN.
// The latest of ACCEPT / UNACCEPT counts, so UNACCEPT takes an acceptance back.
// FINANCE (same people as TALLY): the finance note, JSON {invoice, details}:
// the invoice number the DN was registered against, and any details. The
// latest one counts.
const SHEET_DN_NOTES = "DN_NOTES";
const DN_NOTE_TYPES_ = ["ACK", "NOTE", "TRACKING", "TALLY", "ACCEPT", "UNACCEPT", "FINANCE"];
const DN_FIN_INVOICE_MAX_LEN_ = 60, DN_FIN_DETAILS_MAX_LEN_ = 300;
const DN_TALLY_MAX_LEN_ = 60;
const DN_NOTE_MAX_LEN_ = 500;

function ensureDnNotesSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_DN_NOTES);
  if (!sh) {
    sh = ss.insertSheet(SHEET_DN_NOTES);
    sh.appendRow(["PLATFORM", "DN_NO", "PO_NUMBER", "TYPE", "TEXT", "BY", "AT"]);
    sh.setFrozenRows(1);
  }
  return sh;
}

/** "platform|DN_NO" → [{type, text, by, at}] oldest first, for every DN that has entries. */
function dnNotesIndex_() {
  const sh = ensureDnNotesSheet_();
  const n = sh.getLastRow() - 1;
  const map = {};
  if (n < 1) return map;
  sh.getRange(2, 1, n, 7).getValues().forEach(r => {
    if (!r[1]) return;
    const k = qcKey_(r[0], r[1]);
    (map[k] = map[k] || []).push({ type: String(r[3] || "").trim().toUpperCase(), text: String(r[4] || ""),
      by: String(r[5] || ""), at: qcDateText_(r[6], true) });
  });
  return map;
}

/** Adds an acknowledgement, a note or a return tracking entry to one DN.
 *  Returns a JSON string: {success, notes: [...this DN's entries]} or {success:false, message}. */
function addDnNote(requesterName, requesterRole, platform, poNumber, dnNo, type, text) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_GRN_DN")) {
      return JSON.stringify({ success: false, message: "You do not have access to the GRN & DN check." });
    }
    const p = String(platform || "").trim().toLowerCase();
    const no = String(dnNo || "").trim();
    const t = String(type || "").trim().toUpperCase();
    const by = String(requesterName || "").trim();
    let txt = String(text || "").trim().slice(0, DN_NOTE_MAX_LEN_);
    if (!poPlatformConfig_(p) || !no) return JSON.stringify({ success: false, message: "Unknown debit note." });
    if (DN_NOTE_TYPES_.indexOf(t) < 0) return JSON.stringify({ success: false, message: "Unknown entry type." });
    if ((t === "TALLY" || t === "FINANCE") && !employeeHasModule_(requesterName, requesterRole, "DN_TALLY_ENTRY")) {
      return JSON.stringify({ success: false, message: t === "TALLY" ? "Only the finance team can enter the Tally number." : "Only the finance team can write the finance note." });
    }
    if (t === "FINANCE") {
      let o;
      try { o = JSON.parse(String(text || "")); } catch (e) { o = null; }
      const inv = o && typeof o === "object" ? String(o.invoice || "").trim().slice(0, DN_FIN_INVOICE_MAX_LEN_) : "";
      const det = o && typeof o === "object" ? String(o.details || "").trim().slice(0, DN_FIN_DETAILS_MAX_LEN_) : "";
      if (!inv) return JSON.stringify({ success: false, message: "Type the invoice number the DN was registered against." });
      txt = JSON.stringify({ invoice: inv, details: det });
    }
    if ((t === "ACCEPT" || t === "UNACCEPT") && !isRequesterAdmin_(requesterName)) {
      return JSON.stringify({ success: false, message: "Only admins can accept a debit note." });
    }
    if (t === "TALLY") txt = txt.slice(0, DN_TALLY_MAX_LEN_);
    if (t === "ACCEPT") {
      // Accepted quantity per DN item (UPC, or SKU without a UPC), as JSON; empty = the whole DN.
      const raw = String(text || "").trim();
      txt = "";
      if (raw) {
        let o;
        try { o = JSON.parse(raw); } catch (e) { o = null; }
        if (!o || typeof o !== "object" || Array.isArray(o)) return JSON.stringify({ success: false, message: "Accepted quantities could not be read." });
        const clean = {};
        Object.keys(o).slice(0, 300).forEach(k => {
          const key = String(k).trim().toUpperCase().slice(0, 60), q = Number(o[k]);
          if (key && Number.isInteger(q) && q > 0 && q <= 1000000) clean[key] = q;
        });
        if (!Object.keys(clean).length) return JSON.stringify({ success: false, message: "Accept at least one unit, or use Undo accept." });
        txt = JSON.stringify(clean);
      }
    }
    const noText = t === "ACK" || t === "ACCEPT" || t === "UNACCEPT";
    if (!noText && !txt) return JSON.stringify({ success: false, message: "Type something first." });
    if (noText && t !== "ACCEPT") txt = "";
    if (/^[=+\-@]/.test(txt)) txt = "'" + txt; // keep the sheet from reading it as a formula

    const key = qcKey_(p, no);
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      const already = (dnNotesIndex_()[key] || [])
        .some(e => e.type === "ACK" && e.by.toLowerCase() === by.toLowerCase());
      if (!(t === "ACK" && already)) {
        ensureDnNotesSheet_().appendRow([p, no, String(poNumber || "").trim(), t, txt, by, new Date()]);
      }
    } finally {
      lock.releaseLock();
    }
    return JSON.stringify({ success: true, notes: dnNotesIndex_()[key] || [] });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.message });
  }
}

// ── DN returns: items that come back to us against a debit note ──
// When material on a DN is sent back (often in parts, over several days),
// staff record each receipt here: which SKUs and how many came back. Each
// receipt is added to Travalate Inventory at once as an Inward entry (the
// same "adjustmentIn" action the Adjustment Block uses), with the note
// "Returned via debit note DN … · PO …". Kept in this sheet's DN_RETURNS
// tab, one row per SKU line:
// PLATFORM | DN_NO | PO_NUMBER | RECEIPT_ID | SKU | INVENTORY_SKU | QTY | BY | AT | STATUS
// BY is the logged-in employee and AT the time of saving; staff type only the SKUs and quantities.
// STATUS is SENDING while Inventory is being called, then IN INVENTORY, or
// FAILED: <reason> (that line can be sent again with Retry). A receipt is
// never edited or deleted from the app; fix a mistake in the sheet and in
// Travalate Inventory itself.
const SHEET_DN_RETURNS = "DN_RETURNS";
const DN_RETURN_MAX_QTY_ = 100000;

function ensureDnReturnsSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_DN_RETURNS);
  if (!sh) {
    sh = ss.insertSheet(SHEET_DN_RETURNS);
    sh.appendRow(["PLATFORM", "DN_NO", "PO_NUMBER", "RECEIPT_ID", "SKU", "INVENTORY_SKU", "QTY", "BY", "AT", "STATUS"]);
    sh.setFrozenRows(1);
  }
  return sh;
}

/** "platform|DN_NO" → [{receiptId, by, at, lines: [{sku, qty, status}]}] oldest first. */
function dnReturnsIndex_() {
  const sh = ensureDnReturnsSheet_();
  const n = sh.getLastRow() - 1;
  const map = {};
  if (n < 1) return map;
  const byReceipt = {};
  sh.getRange(2, 1, n, 10).getValues().forEach(r => {
    if (!r[1] || !r[3]) return;
    const k = qcKey_(r[0], r[1]);
    const id = String(r[3]);
    let rc = byReceipt[k + "|" + id];
    if (!rc) {
      rc = byReceipt[k + "|" + id] = { receiptId: id, by: String(r[7] || ""), at: qcDateText_(r[8], true), lines: [] };
      (map[k] = map[k] || []).push(rc);
    }
    rc.lines.push({ sku: String(r[4] || ""), qty: Number(r[6]) || 0, status: String(r[9] || "") });
  });
  return map;
}

/** Sends some DN_RETURNS rows of one receipt to Travalate Inventory and writes each row's STATUS.
 *  rows = [{row, sku, invSku, qty}] (row = sheet row number). Returns {ok, message}. */
function sendDnReturnRows_(platform, dnNo, poNumber, receiptId, rows, employee) {
  const sh = ensureDnReturnsSheet_();
  const qtyMap = {};
  rows.forEach(x => { const k = x.invSku.toUpperCase(); qtyMap[k] = (qtyMap[k] || 0) + x.qty; });
  const comment = "Returned via debit note DN " + dnNo + (poNumber ? " · PO " + poNumber : "") +
    " · " + String(platform).toUpperCase();
  const res = callInventoryWebApp_({
    action: "adjustmentIn",
    shipmentId: receiptId,
    items: qtyMap,
    date: Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd"),
    employee: employee || "",
    comment: comment
  });
  const skipped = {};
  (res.skipped || []).forEach(s => { skipped[String(s).trim().toUpperCase()] = true; });
  const failMsg = res.success === false ? "FAILED: " + String(res.error || "Inventory did not answer.").slice(0, 200) : "";
  rows.forEach(x => {
    const st = failMsg || (skipped[x.invSku.toUpperCase()] ? "FAILED: " + x.invSku + " is not in Travalate Inventory's SKU list" : "IN INVENTORY");
    sh.getRange(x.row, 10).setValue(st);
  });
  const bad = rows.filter(x => failMsg || skipped[x.invSku.toUpperCase()]).map(x => x.sku);
  return { ok: !bad.length, message: failMsg ? failMsg.replace(/^FAILED: /, "")
    : bad.length ? "Not added to Travalate Inventory (not in its SKU list): " + bad.join(", ") : "" };
}

/** Records one receipt of items returned against a DN and adds them to Travalate Inventory.
 *  lines = [{sku, qty}] (Shipment Manager SKUs). Returns a JSON string:
 *  {success, returns: [...this DN's receipts], warning} or {success:false, message}. */
function recordDnReturn(requesterName, requesterRole, platform, poNumber, dnNo, lines) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_GRN_DN")) {
      return JSON.stringify({ success: false, message: "You do not have access to the GRN & DN check." });
    }
    const p = String(platform || "").trim().toLowerCase();
    const no = String(dnNo || "").trim();
    const po = String(poNumber || "").trim();
    const by = String(requesterName || "").trim();
    if (!poPlatformConfig_(p) || !no) return JSON.stringify({ success: false, message: "Unknown debit note." });

    // Shipment Manager SKU → its row (for the canonical name and INVENTORY_SKU).
    const bySku = {};
    getSkuData().forEach(r => {
      if (r.sku) bySku[String(r.sku).trim().toUpperCase()] = { sku: String(r.sku).trim(), inv: String(r.inventorySku || "").trim() };
      if (r.amazonSku && !bySku[String(r.amazonSku).trim().toUpperCase()]) {
        bySku[String(r.amazonSku).trim().toUpperCase()] = { sku: String(r.amazonSku).trim(), inv: String(r.inventorySku || "").trim() };
      }
    });
    const merged = {};
    const unknown = [], unmapped = [];
    (Array.isArray(lines) ? lines : []).forEach(l => {
      const raw = String((l && l.sku) || "").trim();
      const qty = Number(l && l.qty);
      if (!raw && !qty) return;
      if (!raw) throw new Error("A line has a quantity but no SKU.");
      if (!(qty > 0) || Math.floor(qty) !== qty || qty > DN_RETURN_MAX_QTY_) throw new Error("Quantity for " + raw + " must be a whole number above 0.");
      const m = bySku[raw.toUpperCase()];
      if (!m) { unknown.push(raw); return; }
      if (!m.inv) { unmapped.push(m.sku); return; }
      const k = m.sku.toUpperCase();
      merged[k] = merged[k] || { sku: m.sku, invSku: m.inv, qty: 0 };
      merged[k].qty += qty;
    });
    if (unknown.length) return JSON.stringify({ success: false, message: "Not in the SKU master: " + unknown.join(", ") });
    if (unmapped.length) return JSON.stringify({ success: false, message: "These SKUs have no Travalate Inventory mapping yet, so nothing was saved: " + unmapped.join(", ") + ". Map them first, then record the receipt." });
    const items = Object.keys(merged).map(k => merged[k]);
    if (!items.length) return JSON.stringify({ success: false, message: "Enter how many of at least one SKU came back." });

    const receiptId = "DNR-" + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyyMMdd-HHmmss") + "-" + Math.floor(Math.random() * 900 + 100);

    // Save first (status SENDING), so a receipt is never lost even if Inventory times out.
    const sh = ensureDnReturnsSheet_();
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    let firstRow;
    try {
      firstRow = sh.getLastRow() + 1;
      const now = new Date();
      sh.getRange(firstRow, 1, items.length, 10).setValues(items.map(x =>
        [p, no, po, receiptId, x.sku, x.invSku, x.qty, by, now, "SENDING"]));
    } finally {
      lock.releaseLock();
    }
    const sent = sendDnReturnRows_(p, no, po, receiptId,
      items.map((x, j) => ({ row: firstRow + j, sku: x.sku, invSku: x.invSku, qty: x.qty })), by);
    return JSON.stringify({ success: true, returns: dnReturnsIndex_()[qcKey_(p, no)] || [],
      warning: sent.ok ? "" : "The receipt is saved, but it was not added to Travalate Inventory. " + sent.message + ". Use Retry on it." });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.message });
  }
}

/** Sends a receipt's FAILED lines to Travalate Inventory again. Returns the same JSON as recordDnReturn. */
function retryDnReturn(requesterName, requesterRole, platform, dnNo, receiptId) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_GRN_DN")) {
      return JSON.stringify({ success: false, message: "You do not have access to the GRN & DN check." });
    }
    const p = String(platform || "").trim().toLowerCase();
    const no = String(dnNo || "").trim();
    const id = String(receiptId || "").trim();
    const sh = ensureDnReturnsSheet_();
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    let rows = [], po = "";
    try {
      const n = sh.getLastRow() - 1;
      if (n > 0) sh.getRange(2, 1, n, 10).getValues().forEach((r, j) => {
        if (String(r[0]).trim().toLowerCase() !== p || String(r[1]).trim() !== no || String(r[3]) !== id) return;
        po = String(r[2] || "");
        if (!/^FAILED/i.test(String(r[9] || ""))) return;
        rows.push({ row: j + 2, sku: String(r[4]), invSku: String(r[5]), qty: Number(r[6]) || 0 });
      });
      // Mark them SENDING before letting go of the lock, so a second Retry cannot send them twice.
      rows.forEach(x => sh.getRange(x.row, 10).setValue("SENDING"));
    } finally {
      lock.releaseLock();
    }
    if (!rows.length) return JSON.stringify({ success: false, message: "Nothing on this receipt is waiting to be sent again." });
    const sent = sendDnReturnRows_(p, no, po, id + "-retry", rows, String(requesterName || "").trim());
    return JSON.stringify({ success: true, returns: dnReturnsIndex_()[qcKey_(p, no)] || [],
      warning: sent.ok ? "" : "Still not added to Travalate Inventory. " + sent.message });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.message });
  }
}

/** One DN's PDF as base64 (JSON string): {success, fileName, base64} or {success:false, message}. */
function getDnPdf(requesterName, requesterRole, platform, dnNo) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_GRN_DN")) {
      return JSON.stringify({ success: false, message: "You do not have access to the GRN & DN check." });
    }
    const p = String(platform || "").trim().toLowerCase();
    const no = String(dnNo || "").trim();
    if (!no) return JSON.stringify({ success: false, message: "No DN number given." });
    let rowNo = dnPdfIndex_()[qcKey_(p, no)];
    if (!rowNo) {
      const line = qcDnPdfSources_(SpreadsheetApp.openById(QC_TRACKER_SS_ID))
        .find(l => String(l.platform || "").trim().toLowerCase() === p && l.dnNo === no);
      if (!line) return JSON.stringify({ success: false, message: "No PDF has been captured for DN " + no + " yet." });
      const r = saveDnPdfFromUrl_(p, line.refNo, no, line.url);
      if (!r.success) return JSON.stringify(r);
      rowNo = dnPdfIndex_()[qcKey_(p, no)];
    }
    const sh = ensureDnPdfSheet_();
    const chunks = parseInt(sh.getRange(rowNo, 7).getValue(), 10) || 0;
    if (!chunks) return JSON.stringify({ success: false, message: "The saved PDF for DN " + no + " is empty." });
    const base64 = sh.getRange(rowNo, DN_PDF_DATA_COL_, 1, chunks).getValues()[0].join("");
    return JSON.stringify({ success: true, fileName: "DN " + no.replace(/[\\/:*?"<>|]/g, "-") + ".pdf", base64: base64 });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.message });
  }
}

/** Debit notes the portal gives with no PO (every Swiggy DN today, since Swiggy's portal has
 *  no PO on them), so they cannot sit on a shipment. Ledger adjustments are left out: they
 *  are payment entries, not debit notes. Returns a JSON string:
 *  {success, dns: [{platform, dnNo, date, total, balance, classification, note, pdf, notes}]}. */
function getUnlinkedDns(requesterName, requesterRole) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_GRN_DN")) {
      return JSON.stringify({ success: false, message: "You do not have access to the GRN & DN check." });
    }
    const pdfs = dnPdfIndex_();
    const dnNotes = dnNotesIndex_();
    const dnReturns = dnReturnsIndex_();
    const qcp = qcPortalTabs_(false);
    // Item lines, by platform and DN number (Swiggy's use the DN number as their reference).
    const look = qcSkuLookup_();
    const linesByDn = {};
    qcp.PORTAL_DN_LINES.forEach(l => {
      const no = String(l.DNNo || "").trim();
      if (!no) return;
      const upc = String(l.UPC || "").trim();
      (linesByDn[qcKey_(l.Platform, no)] = linesByDn[qcKey_(l.Platform, no)] || []).push({
        upc: upc, sku: look.skuFor(l.Platform, upc), qty: qcNum_(l.Qty), amount: qcNum_(l.Amount),
        gst: look.taxFor(l.Platform, upc), reason: String(l.Reason || ""), remark: String(l.Remark || ""), pdfUrl: qcPdfUrl_(l.PdfUrl) });
    });
    const seen = {};
    const dns = [];
    qcp.PORTAL_DN.forEach(d => {
      const p = String(d.Platform || "").trim().toLowerCase();
      const no = String(d.DNNo || "").trim();
      if (!no || !poPlatformConfig_(p) || String(d.RefPO || "").trim()) return;
      if (/ledger adjustment/i.test(String(d.Classification || ""))) return;
      const k = qcKey_(p, no);
      if (seen[k]) return;
      seen[k] = true;
      const lines = linesByDn[k] || [];
      dns.push({ platform: p, poNumber: "", dnNo: no, date: qcDateText_(d.DNDate), total: qcNum_(d.Amount),
        balance: qcNum_(d.Balance),
        lines: lines.map(l => ({ upc: l.upc, sku: l.sku, qty: l.qty, amount: l.amount, gst: l.gst,
          gross: l.gst != null ? Math.round(l.amount * (100 + l.gst)) / 100 : null, reason: l.reason, remark: l.remark })),
        classification: String(d.Classification || ""), note: String(d.Note || ""),
        pdf: pdfs[k] ? "saved" : (qcPdfUrl_(d.PdfUrl) || lines.some(l => l.pdfUrl)) ? "link" : "none",
        pdfLink: qcPdfLink_(d.PdfLink),
        notes: dnNotes[k] || [], returns: dnReturns[k] || [] });
    });
    dns.sort((a, b) => a.platform.localeCompare(b.platform) || String(b.date).localeCompare(String(a.date)));
    return JSON.stringify({ success: true, dns: dns });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.message });
  }
}

// ════════════════════════════════════════════════════════════════
//  PICKLIST — General / Accessories
//  The 📋 Picklist button on each shipment downloads a JPG of what to
//  pick, split in two: Accessories (the SKUs listed here) and General
//  (everything else). The list is kept in Script Property
//  PICKLIST_ACCESSORIES (a JSON array of SKU names). Until an admin
//  saves it the first time, PICKLIST_ACCESSORIES_DEFAULT_ is used.
//  A shipment line counts as Accessories when its SKU, or the
//  INVENTORY_SKU it maps to in SKU_MASTER, is on the list (any case).
// ════════════════════════════════════════════════════════════════
const PICKLIST_ACCESSORIES_PROP_ = "PICKLIST_ACCESSORIES";
const PICKLIST_ACCESSORIES_DEFAULT_ = [
  "TR-Belt", "TR-Belt-1(Push)", "TR-Belt-2(Double-D)", "TR-Belt-2", "TR-Belt-Wallet-Combo",
  "TR-Stretch-Belt-Black", "TR-Belt-3", "TR-Wallet-Black", "TR-Wallet-Brown", "TR-PP-Wallet", "TR-Wallet-3"
];

/** The Accessories SKU list, for the Picklist. Anyone logged in may read it. */
function getPicklistAccessories() {
  maint_();
  const raw = PropertiesService.getScriptProperties().getProperty(PICKLIST_ACCESSORIES_PROP_);
  if (raw) {
    try {
      const list = JSON.parse(raw);
      if (Array.isArray(list)) return { success: true, skus: list };
    } catch (e) { /* fall back to the default */ }
  }
  return { success: true, skus: PICKLIST_ACCESSORIES_DEFAULT_.slice() };
}

/** Saves the Accessories SKU list. Admins only (checked in EMPLOYEES). */
function savePicklistAccessories(requesterName, requesterRole, skus) {
  maint_();
  try {
    if (!isRequesterAdmin_(requesterName)) {
      return { success: false, message: "Only admins can change the Accessories list." };
    }
    if (!Array.isArray(skus)) return { success: false, message: "No list was sent." };
    const seen = {};
    const clean = [];
    skus.forEach(v => {
      const t = String(v || "").trim();
      const k = t.toUpperCase();
      if (t && !seen[k]) { seen[k] = true; clean.push(t); }
    });
    clean.sort((a, b) => a.localeCompare(b));
    PropertiesService.getScriptProperties().setProperty(PICKLIST_ACCESSORIES_PROP_, JSON.stringify(clean));
    return { success: true, skus: clean };
  } catch (e) {
    return { success: false, message: e.message };
  }
}

// ════════════════════════════════════════════════════════════════
//  GRN & DN DASHBOARD
//  The "GRN & DN" menu tab: one row per Blinkit / Zepto / Swiggy PO that
//  has a shipment in the last GRN_DN_DASH_DAYS_ days (the portal scrape
//  keeps about 60 days), with the same GRN / DN data the Shipments tab
//  chips use (getGrnDnForShipments) plus the PO's invoice numbers,
//  dispatch dates and its note.
//  PO notes live in this sheet's PO_NOTES tab, one row per save, never
//  edited from the app: PLATFORM | PO_NUMBER | TEXT | BY | AT. The latest
//  row for a PO is its note (an empty TEXT clears it). The same note shows
//  on the Shipments tab and on the dashboard; either can change it.
// ════════════════════════════════════════════════════════════════
const SHEET_PO_NOTES = "PO_NOTES";
const PO_NOTE_MAX_LEN_ = 1000;
const GRN_DN_DASH_DAYS_ = 120;

// Only saving a note creates the tab. Loads run side by side (the login
// prefetch and the Shipments tab's GRN load), and two of them creating it at
// once failed with "A sheet with the name PO_NOTES already exists".
function ensurePoNotesSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_PO_NOTES);
  if (sh) return sh;
  try {
    sh = ss.insertSheet(SHEET_PO_NOTES);
  } catch (e) {
    sh = ss.getSheetByName(SHEET_PO_NOTES); // made by another request a moment ago
    if (!sh) throw e;
    return sh;
  }
  sh.appendRow(["PLATFORM", "PO_NUMBER", "TEXT", "BY", "AT"]);
  sh.setFrozenRows(1);
  return sh;
}

/** "platform|PO" → {text, by, at}: the latest note of each PO that has one (cleared notes left out). */
function poNotesIndex_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_PO_NOTES);
  const map = {};
  if (!sh) return map; // no note saved yet
  const n = sh.getLastRow() - 1;
  if (n < 1) return map;
  sh.getRange(2, 1, n, 5).getValues().forEach(r => {
    if (!r[1]) return;
    map[qcKey_(r[0], r[1])] = { text: String(r[2] || ""), by: String(r[3] || ""), at: qcDateText_(r[4], true) };
  });
  Object.keys(map).forEach(k => { if (!map[k].text) delete map[k]; });
  return map;
}

/** Saves a PO's note (an empty text clears it). Returns a JSON string {success, note} or {success:false, message}. */
/**
 * Every PO note and every DN follow-up entry (acknowledgements, notes, Accept, Tally, finance note), for
 * the page to pick up what other people wrote without reloading the portal data. The page asks every
 * 20 seconds while the Shipments or GRN & DN tab is on screen. JSON {success, poNotes, dnNotes}.
 */
function getGrnDnNotes(requesterName, requesterRole) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_GRN_DN")) {
      return JSON.stringify({ success: false, message: "You do not have access to the GRN & DN check." });
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    return JSON.stringify({ success: true, poNotes: poNotesIndex_(),
      dnNotes: ss.getSheetByName(SHEET_DN_NOTES) ? dnNotesIndex_() : {} });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.message });
  }
}

function setPoNote(requesterName, requesterRole, platform, poNumber, text) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_GRN_DN")) {
      return JSON.stringify({ success: false, message: "You do not have access to the GRN & DN check." });
    }
    const p = String(platform || "").trim().toLowerCase();
    const po = String(poNumber || "").trim();
    if (!poPlatformConfig_(p) || !po) return JSON.stringify({ success: false, message: "Unknown PO." });
    let txt = String(text || "").trim().slice(0, PO_NOTE_MAX_LEN_);
    if (/^[=+\-@]/.test(txt)) txt = "'" + txt; // keep the sheet from reading it as a formula
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      ensurePoNotesSheet_().appendRow([p, po, txt, String(requesterName || "").trim(), new Date()]);
    } finally {
      lock.releaseLock();
    }
    return JSON.stringify({ success: true, note: poNotesIndex_()[qcKey_(p, po)] || null });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.message });
  }
}

/**
 * For the Control Room (cloud/apps/control), asked inside Cloudflare only; never add it to PAGE_API_. Every debit note
 * of the QC Issues Tracker, with what we shipped, the GRN, what came back, and what the team wrote:
 * {readAt, list: [{platform, dnNo, date, total, po, kind, lines: [{sku, upc, qty, amount, gross, shipped, grn}], notes, returns, poNote}]}.
 * shipped / grn are null when not known. Notes without a PO (Swiggy's returns to us) have no lines to compare.
 */
function controlNotes_() {
  const tabs = qcPortalTabs_(false), keys = {}, list = [], readAt = {}, seen = {};
  const add = (p, po) => { p = String(p || "").trim().toLowerCase(); po = String(po || "").trim(); if (po && poPlatformConfig_(p)) keys[qcKey_(p, po)] = { platform: p, poNumber: po }; };
  tabs.PORTAL_DN_LINES.forEach(l => add(l.Platform, l.RefNo));
  tabs.PORTAL_DN.forEach(d => add(d.Platform, d.RefPO));
  const all = Object.keys(keys).map(k => keys[k]), pos = {};
  for (let i = 0; i < all.length; i += 500) {
    const r = JSON.parse(grnDnForPos_(all.slice(i, i + 500), false));
    if (!r.success) throw new Error(r.message);
    Object.assign(pos, r.pos);
    Object.assign(readAt, r.scrapedAt);
  }
  const heads = {}; // Swiggy's return notes are in PORTAL_DN without a PO; in the lines their own number stands for it
  tabs.PORTAL_DN.forEach(d => { heads[qcKey_(d.Platform, d.DNNo)] = d; });
  Object.keys(pos).forEach(k => {
    const p = pos[k];
    p.dns.forEach(d => {
      const id = qcKey_(p.platform, d.dnNo), h = heads[id] || {};
      if (seen[id]) return;
      seen[id] = true;
      list.push({ platform: p.platform, dnNo: d.dnNo, date: d.date, total: d.total, po: p.poNumber === d.dnNo ? "" : p.poNumber,
        kind: d.classification || String(h.Classification || ""), notes: d.notes, returns: d.returns, poNote: p.poNote,
        lines: d.lines.map(l => {
          const x = p.lines.filter(y => (l.upc && (y.upc === l.upc || y.itemCode === l.upc)) || (l.sku && y.sku === l.sku))[0] || null;
          return { sku: l.sku || l.upc, upc: l.upc, qty: l.qty, amount: l.amount, gross: l.gross,
            shipped: x && p.shipments ? x.shipped : null, grn: x && x.listed ? x.grn : null };
        }) });
    });
  });
  const notes = dnNotesIndex_(), returns = dnReturnsIndex_();
  tabs.PORTAL_DN.forEach(d => {
    const id = qcKey_(d.Platform, d.DNNo);
    if (!String(d.DNNo || "").trim() || seen[id]) return;
    seen[id] = true;
    list.push({ platform: String(d.Platform || "").trim().toLowerCase(), dnNo: String(d.DNNo).trim(), date: qcDateText_(d.DNDate), total: qcNum_(d.Amount),
      po: String(d.RefPO || "").trim(), kind: String(d.Classification || ""), lines: [], notes: notes[id] || [], returns: returns[id] || [], poNote: null });
  });
  return { readAt: readAt, list: list };
}

/** The dashboard: every PO-driven PO shipped in the last GRN_DN_DASH_DAYS_ days. Returns a JSON string:
 *  {success, rows: [{key, platform, poNumber, cities, invoices, shipDates, dispatchDates, shipments}],
 *   pos: {key: (as getGrnDnForShipments)}, scrapedAt, days}. */
function getGrnDnDashboard(requesterName, requesterRole, fresh) {
  maint_();
  try {
    if (!employeeHasModule_(requesterName, requesterRole, "SHIPMENT_GRN_DN")) {
      return JSON.stringify({ success: false, message: "You do not have access to the GRN & DN check." });
    }
    const from = new Date();
    from.setDate(from.getDate() - GRN_DN_DASH_DAYS_);
    const fromText = formatDateForCompare_(from);
    const sh = ensureShipmentsSheet_();
    const n = sh.getLastRow() - 1;
    const byKey = {};
    const keyOfShipment = {};
    const add = (list, v) => { v = String(v || "").trim(); if (v && list.indexOf(v) < 0) list.push(v); };
    if (n > 0) {
      const width = Math.min(sh.getLastColumn(), SHIP_COLS.DISPATCH_DATE);
      sh.getRange(2, 1, n, width).getValues().forEach(r => {
        if (r[SHIP_COLS.DELETED - 1] === true || r[SHIP_COLS.DELETED - 1] === "TRUE") return;
        const p = String(r[SHIP_COLS.PLATFORM - 1] || "").trim().toLowerCase();
        const po = String(r[SHIP_COLS.PO_NUMBER - 1] || "").trim();
        if (!po || !poPlatformConfig_(p)) return;
        const date = formatDateForCompare_(r[SHIP_COLS.DATE - 1]);
        if (!date || date < fromText) return;
        const k = qcKey_(p, po);
        const row = byKey[k] || (byKey[k] = { key: k, platform: p, poNumber: po, cities: [], invoices: [],
          shipDates: [], dispatchDates: [], shipments: 0 });
        row.shipments++;
        keyOfShipment[String(r[SHIP_COLS.ID - 1])] = k;
        add(row.cities, r[SHIP_COLS.CITY - 1]);
        add(row.invoices, r[SHIP_COLS.INVOICE_NUMBER - 1]);
        add(row.shipDates, date);
        if (width >= SHIP_COLS.DISPATCH_DATE) add(row.dispatchDates, formatDateForCompare_(r[SHIP_COLS.DISPATCH_DATE - 1]));
      });
    }
    // RO invoice numbers (Blinkit) count as the PO's invoice too.
    const ro = ensureRoInvoicesSheet_();
    if (ro.getLastRow() >= 2) {
      ro.getRange(2, 1, ro.getLastRow() - 1, 2).getValues().forEach(r => {
        const k = keyOfShipment[String(r[0])];
        if (k) add(byKey[k].invoices, r[1]);
      });
    }
    const rows = Object.keys(byKey).map(k => byKey[k])
      .sort((a, b) => String(b.shipDates.slice().sort().pop()).localeCompare(String(a.shipDates.slice().sort().pop())))
      .slice(0, 500);
    const data = JSON.parse(getGrnDnForShipments(requesterName, requesterRole,
      rows.map(r => ({ platform: r.platform, poNumber: r.poNumber })), fresh));
    if (!data.success) return JSON.stringify(data);
    rows.forEach(r => { r.shipDates.sort(); r.dispatchDates.sort(); });
    return JSON.stringify({ success: true, rows: rows, pos: data.pos, scrapedAt: data.scrapedAt, days: GRN_DN_DASH_DAYS_ });
  } catch (e) {
    return JSON.stringify({ success: false, message: e.message });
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
function MAINT_FNS_() { return PAGE_API_; }
function maintPinOk_(pin) {
  return ensureEmployeesSheet_().getDataRange().getValues().slice(1).some(r => /^pramil\b/i.test(String(r[0]).trim()) &&
    String(r[2]).trim().toLowerCase() === 'admin' && String(r[3] || 'enabled').trim().toLowerCase() !== 'disabled' && String(r[1]).trim() === pin);
}
