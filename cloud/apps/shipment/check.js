/* Not part of the app: the same questions are asked to the old and the new server while copying, and the answers compared.
   Only fingerprints of the answers leave the server, never the answers. Nothing is changed. */
function check_() {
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
