/* Not part of the app: the same questions are asked to the old and the new server while moving, and the answers compared.
   Only fingerprints of the answers leave the server, never the answers. Nothing is changed. */
function check_() {
  const out = {}, note = (name, x) => {
    const text = JSON.stringify(x, (k, v) => (k === 'updatedAt' ? undefined : v)) || '';
    out[name] = text.length + ':' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)).slice(0, 16);
  };
  const ask = (name, f) => { let x; try { x = f(); } catch (e) { x = 'ERROR ' + e.message; } note(name, x); };
  const real = verifyAdminCode; verifyAdminCode = () => ({ valid: true, name: 'check' }); MAINT_PASS_ = true;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet(), day = n => { const d = new Date(); d.setDate(d.getDate() - n); return Utilities.formatDate(d, 'Asia/Kolkata', 'yyyy-MM-dd'); };
    ask('Start of the app', () => getFormInitData()); ask('Dashboard', () => getDashboardData()); ask('Stock of today', () => getCurrentStockSnapshot()); ask('Inventory Snapshot with notes', () => getInventorySnapshot());
    ask('Favorites', () => getFavorites()); ask('Packaging', () => packagingLinkList_()); ask('Combos', () => loadCombos()); ask('SKU list', () => getInventorySkuListForMapping());
    ask('Stock of every SKU', () => getSKUs().slice(0, 40).map(s => getCurrentStock(s)));
    for (let m = 0; m < 6; m++) ['in', 'out'].forEach(t => ask('Report ' + t + ' ' + m + ' months back', () => [getCustomRangeReport(day(m * 30 + 29), day(m * 30), t, 'all').rows, getCustomRangeReport(day(m * 30 + 29), day(m * 30), t, 'favorites').rows]));
    for (let w = 0; w < 4; w++) ask('All entries ' + w + ' weeks back', () => getAllEntriesForAdmin('x', day(w * 7 + 6), day(w * 7)));
    ask('My entries, everybody', () => getEmployees().map(n => getMyTodayEntries(n)));
    // Every tab: each cell and each note
    const tabs = ['Master_SKU', 'Packaging_Shipments', 'Packaging', 'Production_Sync_Log', 'Production_Repairs', 'In_Production', 'Stock_In_Log', 'Shipment_Sync_Log', 'Favorites', 'Combos', 'Transactions', 'Stock_Snapshot_Log', 'Opening_Stock'];
    for (let i = 0; i < 7; i++) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); tabs.push(MONTHS_LONG[d.getMonth()] + '-' + String(d.getFullYear()).slice(-2)); }
    let found = 0;
    tabs.forEach(n => { const sh = ss.getSheetByName(n); if (!sh || !sh.getLastRow()) return; found++; const cells = [], notes = [], r = sh.getDataRange(), nn = r.getNotes();
      r.getValues().forEach((row, i) => row.forEach((v, j) => { if (v !== '') cells.push(i + ' ' + j + ' ' + (v instanceof Date ? 'D' + v.getTime() : typeof v + v)); if (nn[i][j]) notes.push(i + ' ' + j + ' ' + nn[i][j]); }));
      note('Tab ' + n, cells.join('\n')); note('Notes ' + n, notes.join('\n')); });
    out.tabs = String(found);
  } finally { verifyAdminCode = real; MAINT_PASS_ = false; }
  return out;
}
