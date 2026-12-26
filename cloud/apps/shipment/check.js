/* Not part of the app: the same questions are asked to the old and the new server while copying, and the answers compared.
   Only fingerprints of the answers leave the server, never the answers. Nothing is changed. */
function check_(loose) { // loose: after the app has worked, the Sheet holds dates and numbers where the app holds the text
  if (loose) return Object.assign({ tabs: String(Object.keys(check2_()).length) }, check2_());
  const out = {}, note = (name, x) => { const text = JSON.stringify(x) || ''; out[name] = text.length + ':' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)).slice(0, 16); };
  const ask = (name, f) => { let x; try { x = f(); } catch (e) { x = 'ERROR ' + e.message; } note(name, x); };
  const ss = SpreadsheetApp.getActiveSpreadsheet(), insert = ss.insertSheet; ss.insertSheet = () => { throw new Error('read only'); }; MAINT_PASS_ = true;
  try {
    const P = ['blinkit', 'zepto', 'swiggy'], day = n => { const d = new Date(); d.setDate(d.getDate() - n); return Utilities.formatDate(d, 'Asia/Kolkata', 'yyyy-MM-dd'); };
    ask('Dashboard', () => getDashboardStats()); ask('Employees', () => getEmployees()); ask('SKUs', () => getSkuData()); ask('SKU Master', () => getSkuMasterFull()); ask('Warehouses', () => getBlinkitWarehouses()); ask('RO settings', () => getRoSettings()); ask('Cancelled numbers', () => getCancelledInvoiceNumbers());
    ask('Shipments, all', () => getShipments()); for (let w = 0; w < 8; w++) ask('Shipments ' + w + ' weeks back', () => getShipments(day(w * 7 + 6), day(w * 7))); ask('Shipments, newest', () => getShipments('', '', { limit: 30, platform: 'blinkit' }));
    ask('Open POs', () => P.map(p => getOpenPosForPlatform_(p))); ask('Fulfilment', () => [getPoFulfillmentMap(), getZeptoPoFulfillmentMap(), getSwiggyPoFulfillmentMap()]);
    const list = getShipments('', '', { limit: 60 }).list || [], pos = list.map(s => String(s.poNumber || '')).filter(String);
    ask('Lines of POs', () => pos.slice(0, 30).map(n => [getPoLineItems(n), getZeptoPoLineItems(n), getSwiggyPoLineItems(n)])); ask('Shipped short', () => P.map(p => getBlinkitShortLines_(pos, p))); ask('RO invoices', () => list.slice(0, 40).map(s => [getRoInvoiceDetails(s.id), redownloadRoInvoice(s.id)]));
    ask('PODs', () => P.map(p => getPodStatusMap(p, pos))); ask('DN notes', () => dnNotesIndex_());
    // Every tab: each cell and each note
    let found = 0;
    ss.getSheets().map(s => s.getName()).sort().forEach(n => { const sh = ss.getSheetByName(n); if (!sh || !sh.getLastRow()) return; found++; const cells = [], r = sh.getDataRange(), nn = r.getNotes();
      r.getValues().forEach((row, i) => row.forEach((v, j) => { if (v !== '') cells.push(i + ' ' + j + ' ' + (v instanceof Date ? 'D' + v.getTime() : typeof v + v)); if (nn[i][j]) cells.push(i + ' ' + j + ' n ' + nn[i][j]); })); note('Tab ' + n, cells.join('\n')); });
    out.tabs = String(found);
  } finally { ss.insertSheet = insert; MAINT_PASS_ = false; }
  return out;
}
/* The app keeps every tab itself; nothing moves in the Sheet. */
function who_() { throw new Error('not used'); }
function runAs_() { throw new Error('not used'); }
function roState_() { return null; } function repair_() { return 0; }
/*CHECK2*/
/** After changes: every cell of the app's own tabs, as text that is the same whether the Sheet made a date or a number of it or not. */
function check2_(only) { // only: one tab, cell by cell (positions, kinds and short fingerprints; never the contents)
  const two = n => ('0' + n).slice(-2), MON = 'janfebmaraprmayjunjulaugsepoctnovdec', day = (y, m, d) => y + '-' + [two(m), two(d)].sort().join('-') /* 27-12 or 12-27: the same day */, print = t => Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8));
  const text = v => {
    if (v instanceof Date) { const t = Utilities.formatDate(v, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm').split(' '), p = t[0].split('-'); return day(p[0], p[1], p[2]) + (t[1] === '00:00' ? '' : ' ' + t[1]); }
    if (typeof v === 'boolean') return String(v); if (typeof v === 'number') return String(Number(v.toPrecision(12)));
    const s = String(v).replace(/^'/, '').trim(); let m;
    if (/^(true|false)$/i.test(s)) return s.toLowerCase(); if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(s)) return String(Number(Number(s).toPrecision(12)));
    if ((m = /^(\d{4})[-\/](\d\d?)[-\/](\d\d?)(?:[ T](\d\d?):(\d\d)(?::\d\d)?)?$/.exec(s))) return day(m[1], m[2], m[3]) + (m[4] && two(m[4]) + m[5] !== '0000' ? ' ' + two(m[4]) + ':' + m[5] : '');
    if ((m = /^(\d\d?)[-\/](\d\d?)[-\/](\d{4})$/.exec(s))) return day(m[3], m[2], m[1]);
    if ((m = /^([A-Za-z]{3})[a-z]*\.? (\d\d?),? (\d{4})$/.exec(s)) && MON.indexOf(m[1].toLowerCase()) % 3 === 0) return day(m[3], MON.indexOf(m[1].toLowerCase()) / 3 + 1, m[2]);
    if ((m = /^(\d\d?)[- ]([A-Za-z]{3})[a-z]*[- ,]+(\d{4})$/.exec(s)) && MON.indexOf(m[2].toLowerCase()) % 3 === 0) return day(m[3], MON.indexOf(m[2].toLowerCase()) / 3 + 1, m[1]);
    return String(v).replace(/^'/, '');
  };
  const OWN = /^(SKU_MASTER|EMPLOYEES|SHIPMENT_LOG|SHIPMENTS|BLINKIT_WAREHOUSES|RO_SETTINGS|RO_INVOICES|CANCELLED_INVOICE_NUMBERS|BLINKIT_PO|ZEPTO_PO|SWIGGY_PO|PO_POD|POD_LOG|DN_PDFS|DN_NOTES|DN_RETURNS|PO_NOTES)$/, out = {};
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(sh => {
    const n = sh.getName(); if (!OWN.test(n) || (only && n !== only) || !sh.getLastRow()) return; const v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), cells = [];
    v.forEach((row, i) => row.forEach((x, j) => { if (x === '') return; const t = text(x); if (only) out[(i + 1) + ' ' + (j + 1)] = [x instanceof Date ? 'date' : typeof x, t.length, print(t).slice(0, 6)].join(' '); else cells.push(i + ' ' + j + ' ' + t); }));
    if (!only) out[n] = cells.length + ':' + print(cells.join('\n')).slice(0, 16);
  });
  return out;
}
/*END*/
