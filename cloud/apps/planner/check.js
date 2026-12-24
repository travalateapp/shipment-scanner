/* Not part of the app: the same questions are asked to the old and the new server while copying, and the answers compared.
   Only fingerprints of the answers leave the server, never the answers. Nothing is changed. */
function check_() {
  const out = {}, note = (name, x) => {
    const text = JSON.stringify(x) || '';
    out[name] = text.length + ':' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)).slice(0, 16);
  };
  const ask = (name, f) => { let x; try { x = f(); } catch (e) { x = 'ERROR ' + e.message; } note(name, x); };
  // Signed in as an admin; "maintenance" keeps the clean-ups from running; no settings from outside the Sheet.
  const real = [auth_, maintenance_, snapshotMeta_, ensureLog_, frozenTabs_]; auth_ = () => ({ id: 'check', name: 'check', role: 'Super Admin' }); maintenance_ = () => ({ on: true }); snapshotMeta_ = () => null; ensureLog_ = () => sheet_(TAB.LOG); frozenTabs_ = () => [];
  try {
    const ss = SpreadsheetApp.getActive();
    ask('Start of the app', () => { const b = getBoot('t'); delete b.shipLinked; return b; }); ask('Dashboard', () => { const d = getDashboard('t'); return d; });
    ask('RO Log', () => listROs('t', {})); ask('Inventory of the day', () => getSheetInventory('t')); ask('Stock per warehouse', () => invNow_()); ask('Stock history', () => stockHistory_());
    ['swiggy', 'zepto'].forEach(p => ask('Sales ' + p, () => getQcSales('t', p)));
    ask('Swiggy and Zepto', () => getQc('t')); ask('Groups from the month tab', () => groupsFromMonthTab('t', false)); ask('Settings', () => getSettings_()); ask('SKUs', () => getSkus_());
    monthTabs_().slice(0, 4).forEach(t => { ask('RO cells of ' + t.name, () => expectedRoCells_(t.sheet)); ask('Blocks of ' + t.name, () => { const v = readBlockValues_(t.sheet); return blockWarehouses_(t.sheet).map(w => GROUPS.map(g => findBlock_(v, w, g))); }); });
    ask('Moving an SKU', () => previewGroupMove('t', getSkus_().slice(0, 6).map(s => ({ item: s.item, sku: s.sku, group: s.group === 'TBI' ? 'TBO' : 'TBI' }))));
    let found = 0;
    const tabs = Object.keys(TAB).map(k => TAB[k]).concat([FORMULA_SHEET, TAB_STOCK_HIST, TAB_MANUAL, QC_SNAP, QC_SALES, QC_SKUS, TAB_PROD_PROJ, QC_TABS.swiggy, QC_TABS.zepto], monthTabs_().map(t => t.name));
    tabs.forEach(n => { const sh = ss.getSheetByName(n); if (!sh || !sh.getLastRow()) return; found++; const cells = [], more = [], r = sh.getDataRange(), nn = r.getNotes(), ff = r.getFormulas();
      r.getValues().forEach((row, i) => row.forEach((v, j) => { if (v !== '') cells.push(i + ' ' + j + ' ' + (v instanceof Date ? 'D' + v.getTime() : typeof v + v)); if (nn[i][j]) more.push(i + ' ' + j + ' n ' + nn[i][j]); if (ff[i][j]) more.push(i + ' ' + j + ' f ' + ff[i][j]); }));
      note('Tab ' + n, cells.join('\n')); note('Notes and formulas ' + n, more.join('\n')); });
    out.tabs = String(found);
  } finally { [auth_, maintenance_, snapshotMeta_, ensureLog_, frozenTabs_] = real; }
  return out;
}
