// ============================================================
//  PRODUCTION APP LINK
//
//  The Karigar Production App calls doPost (same SHARED_SECRET as the
//  Shipment Manager) with these actions:
//
//   { action: "productionIn", v: 2, batchId: "P-0012", date: "2026-12-14",
//     employee: "Harshit", note: "{n} pieces received from Ehsan",
//     items: { "TR-2040-Black": 118 } }
//       → adds a final count's good pieces (In). The cell note reads
//         14-Dec 13:05 | Harshit | +118 (In) | 118 pieces received from Ehsan
//
//   { action: "productionMove", v: 2, ref: "R-0007/OUT", dir: "Out", date, employee,
//     note: "{n} pieces to karigar repair (Ehsan)", items: { SKU: qty } }
//       → any other stock move from the Production App: a repair or rejection taken out of stock,
//         repaired pieces put back, finished half made pieces.
//
//   Both keep a ledger per ref (Production_Sync_Log), so sending the same ref again only applies the
//   DIFFERENCE: a retry never moves stock twice, and a corrected count (118 → 120) moves just 2.
//   Requests without v: 2 come from an older Production App, which sent batches that were already
//   entered here by hand: they are refused so nothing is added twice.
//
//   { action: "setInProduction", items: { SKU: qty }, parts: { SKU: [{ who, qty, due, late }] },
//     repairs: { SKU: { qty, parts: [{ who, qty, due, late }] } } }
//       → what karigars are still making (small grey number, bottom left of the latest cell) and the
//         open repairs (small green number, bottom right). Hovers show names only.
// ============================================================

const PRODUCTION_LINK = {
  LEDGER: "Production_Sync_Log",
  IN_PRODUCTION: "In_Production",
  REPAIRS: "Production_Repairs",
  MIN_VERSION: 2,
};

function getOrCreateProductionSheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.getRange(1, 1, 1, headers.length).setFontWeight("bold").setBackground("#1a73e8").setFontColor("#FFFFFF");
    sh.setFrozenRows(1);
    sh.hideSheet();
  } else if (sh.getLastColumn() < headers.length) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sh;
}

function productionNote_(template, qty) {
  const t = String(template || "{n} pieces from production").slice(0, 200);
  return t.indexOf("{n}") >= 0 ? t.split("{n}").join(String(qty)) : qty + " | " + t;
}

/**
 * Moves stock for one Production App ref so that, in total, it has moved exactly itemsQtyMap
 * (in the direction dir: "In" or "Out"). Only the difference from what the ref moved before is applied.
 * No LockService here on purpose: processInventoryEntry() takes and releases the script lock itself.
 */
function productionLedgerApply_(ref, itemsQtyMap, dir, entryDate, employeeName, template) {
  try {
    ref = String(ref || "").trim();
    if (!ref) return { success: false, error: "Missing ref." };
    const isIn = dir === "In";
    const date = entryDate || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd");
    const sh = getOrCreateProductionSheet_(PRODUCTION_LINK.LEDGER, ["BATCH_ID", "SKU", "QTY", "UPDATED_TS"]);
    const canonicalCase = getSkuCanonicalCaseMap_();
    const combos = loadCombos();

    const have = {};
    const lastRow = sh.getLastRow();
    const data = lastRow >= 2 ? sh.getRange(2, 1, lastRow - 1, 3).getValues() : [];
    data.forEach(r => {
      if (String(r[0]) === ref) {
        const k = String(r[1]).trim().toUpperCase();
        have[k] = (have[k] || 0) + (Number(r[2]) || 0);
      }
    });
    const first = !Object.keys(have).length;

    const want = {};
    const skipped = [];
    Object.keys(itemsQtyMap || {}).forEach(sku => {
      const k = String(sku).trim().toUpperCase();
      const qty = Math.max(0, Math.round(Number(itemsQtyMap[sku]) || 0));
      if (!canonicalCase[k] || isComboSKU(canonicalCase[k], combos)) { if (qty) skipped.push(sku); return; }
      want[k] = (want[k] || 0) + qty;
    });

    const forward = [], back = [], applied = [];
    new Set([...Object.keys(want), ...Object.keys(have)]).forEach(k => {
      if (!canonicalCase[k]) return;
      const delta = (want[k] || 0) - (have[k] || 0);
      if (!delta) return;
      const comment = first ? productionNote_(template, Math.abs(delta)) : "Correction to " + productionNote_(template, want[k] || 0);
      const item = { sku: canonicalCase[k], qty: Math.abs(delta), comment: comment };
      (delta > 0 ? forward : back).push(item);
      applied.push({ sku: item.sku, qty: item.qty, direction: (delta > 0) === isIn ? "in" : "out" });
    });

    const emp = employeeName || "Production";
    if (forward.length) {
      const res = processInventoryEntry({ date: date, type: isIn ? "In" : "Out", employee: emp, items: forward });
      if (!res.success) return { success: false, error: (isIn ? "In" : "Out") + " failed: " + res.error };
    }
    if (back.length) {
      const res = processInventoryEntry({ date: date, type: isIn ? "Out" : "In", employee: emp, items: back });
      if (!res.success) return { success: false, error: "Correction failed: " + res.error };
    }

    // The ledger now holds exactly what this ref has moved.
    for (let i = data.length - 1; i >= 0; i--) {
      if (String(data[i][0]) === ref) sh.deleteRow(i + 2);
    }
    const ts = new Date();
    const rows = Object.keys(want).filter(k => want[k]).map(k => [ref, canonicalCase[k], want[k], ts]);
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, 4).setValues(rows);

    return { success: true, applied: applied, skipped: skipped };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

function productionVersionOk_(body) {
  return Number(body && body.v) >= PRODUCTION_LINK.MIN_VERSION;
}

/** doPost: { action: "productionIn", v: 2, batchId, date, employee, note, items }. */
function productionInFromPost_(body) {
  if (!productionVersionOk_(body)) {
    return { success: false, old: true, error: "Old Production App request ignored: this batch was entered by hand." };
  }
  return productionLedgerApply_(body.batchId, body.items || {}, "In", body.date, body.employee, body.note);
}

/** doPost: { action: "productionMove", v: 2, ref, dir: "In" | "Out", date, employee, note, items }. */
function productionMoveFromPost_(body) {
  if (!productionVersionOk_(body)) return { success: false, old: true, error: "Old Production App request ignored." };
  if (body.dir !== "In" && body.dir !== "Out") return { success: false, error: "dir must be In or Out." };
  return productionLedgerApply_(body.ref, body.items || {}, body.dir, body.date, body.employee, body.note);
}

function cleanParts_(list) {
  return (Array.isArray(list) ? list : []).slice(0, 30).map(p => ({
    who: String((p && p.who) || "").slice(0, 60), qty: Number(p && p.qty) || 0,
    due: String((p && p.due) || "").slice(0, 10), late: !!(p && p.late),
  })).filter(p => p.qty > 0);
}

function replaceProductionRows_(name, headers, rows) {
  const sh = getOrCreateProductionSheet_(name, headers);
  const last = sh.getLastRow();
  if (last >= 2) sh.getRange(2, 1, last - 1, headers.length).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, headers.length).setValues(rows);
}

/**
 * doPost: { action: "setInProduction", items: { SKU: qty }, parts?: { SKU: [...] }, repairs?: { SKU: { qty, parts } } }.
 * repairs is only replaced when it is sent (an older Production App sends items only).
 */
function setInProduction(itemsQtyMap, partsMap, repairsMap) {
  const ts = new Date();
  const headers = ["SKU", "IN_PRODUCTION", "UPDATED_TS", "DETAILS"];
  const rows = Object.keys(itemsQtyMap || {}).filter(k => Number(itemsQtyMap[k]) > 0)
    .map(k => [k, Number(itemsQtyMap[k]), ts, JSON.stringify(cleanParts_((partsMap || {})[k]))]);
  replaceProductionRows_(PRODUCTION_LINK.IN_PRODUCTION, headers, rows);
  let repairs = 0;
  if (repairsMap && typeof repairsMap === "object") {
    const rh = ["SKU", "OPEN_REPAIRS", "UPDATED_TS", "DETAILS"];
    const rr = Object.keys(repairsMap).filter(k => Number((repairsMap[k] || {}).qty) > 0)
      .map(k => [k, Number(repairsMap[k].qty), ts, JSON.stringify(cleanParts_(repairsMap[k].parts))]);
    replaceProductionRows_(PRODUCTION_LINK.REPAIRS, rh, rr);
    repairs = rr.length;
  }
  return { success: true, count: rows.length, repairs: repairs };
}

function readProductionMap_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  const qty = {}, parts = {};
  if (!sh || sh.getLastRow() < 2) return { qty: qty, parts: parts };
  sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues().forEach(r => {
    const k = String(r[0] || "").trim().toUpperCase();
    const q = Number(r[1]) || 0;
    if (!k || q <= 0) return;
    qty[k] = q;
    try { parts[k] = cleanParts_(JSON.parse(String(r[3] || "[]"))); } catch (e) { parts[k] = []; }
  });
  return { qty: qty, parts: parts };
}

/** For the snapshot: { inProduction, inProductionParts, repairs, repairParts } (UPPERCASE SKU keys). */
function getProductionSnapshotExtras_() {
  try {
    const p = readProductionMap_(PRODUCTION_LINK.IN_PRODUCTION);
    const r = readProductionMap_(PRODUCTION_LINK.REPAIRS);
    return { inProduction: p.qty, inProductionParts: p.parts, repairs: r.qty, repairParts: r.parts };
  } catch (err) {
    return { inProduction: {}, inProductionParts: {}, repairs: {}, repairParts: {} };
  }
}
