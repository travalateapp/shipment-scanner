/** The signed-in user; a function for that user without a login (it was checked before); every open RO put right in the month tabs. */
function who_(token) { const u = auth_(token); return { id: u.id, name: u.name, role: u.role }; }
function runAs_(u, fn, args) {
  const real = auth_; auth_ = (t, min) => { if (min && ROLES.indexOf(u.role) > ROLES.indexOf(min)) throw new Error('You do not have permission for this. Ask an admin.'); return u; };
  try { return (API_FUNCTIONS[fn] || (() => { throw new Error('Unknown action.'); }))(...args); } finally { auth_ = real; }
}
function roState_() {
  const out = {};
  monthTabs_().filter(t => !isFrozen_(t.name)).slice(0, 3).forEach(t => {
    const sh = t.sheet, n = roColCount_(sh), v = readBlockValues_(sh), nn = sh.getRange(1, 1, v.length, FIRST_RO_COL - 1 + n).getNotes(), at = FIRST_RO_COL - 1, st = out[t.name] = { n: n, marks: nn[0].slice(at), blocks: [] };
    v.forEach((row, i) => { const m = String(row[0]).trim().match(BLOCK_RE), b = m && findBlock_(v, m[1].trim(), m[2]); if (!b || b.start !== i) return;
      st.blocks.push({ wh: m[1].trim(), group: m[2], head: { v: v[b.headRow].slice(at), n: nn[b.headRow].slice(at) }, items: Object.keys(b.items).map(it => ({ item: Number(it), sku: v[b.items[it]][1], v: v[b.items[it]].slice(at), n: nn[b.items[it]].slice(at) })) }); });
  });
  return out;
}
/** The month tabs were fetched from the Sheet again: their RO columns get what the app had (st = roState_ before that), cell by cell, wherever the rows are now. */
function repair_(st) {
  const base = FIRST_RO_COL - 1; let fixed = 0;
  Object.keys(st).forEach(name => {
    const sh = SpreadsheetApp.getActive().getSheetByName(name), S = st[name]; if (!sh) throw new Error('The tab "' + name + '" is gone.');
    let n = roColCount_(sh); const fresh = () => { delete TABV_[name]; delete RO_N_[name]; };
    for (; n < S.n; n++) sh.insertColumnBefore(FIRST_RO_COL + n - 1); for (; n > S.n; n--) sh.deleteColumn(FIRST_RO_COL + n - 1);
    sh.getRange(1, FIRST_RO_COL, 1, S.n).setNotes([S.marks]); fresh();
    S.blocks.forEach(B => {
      let b = findBlock_(tabValues_(sh), B.wh, B.group); if (!b) throw new Error('The block "' + B.wh + '-' + B.group + '" is gone from ' + name + '.');
      B.items.forEach(it => { if (b.items[it.item] === undefined) { insertItemRow_(sh, b, it.item, it.sku); fresh(); b = findBlock_(tabValues_(sh), B.wh, B.group); } });
      const v = tabValues_(sh), put = (i, w) => { const nn = sh.getRange(i + 1, FIRST_RO_COL, 1, S.n).getNotes()[0]; w.v.forEach((x, k) => { const cell = () => sh.getRange(i + 1, FIRST_RO_COL + k); if (String(v[i][base + k]) !== String(x)) { fixed++; if (x === '') cell().clearContent(); else cell().setValue(x); } if (nn[k] !== w.n[k]) cell().setNote(w.n[k]); }); };
      put(b.headRow, B.head); B.items.forEach(it => put(b.items[it.item], it));
    });
    fresh();
  });
  return fixed;
}
/** After changes: what both sides must have the same, cell by cell: the app's own tabs, and names, RO columns and notes of the month tabs. */
function check2_(only) { // only: one tab, cell by cell (positions, kinds and short fingerprints; never the contents)
  const out = {}, text = v => (v instanceof Date ? Utilities.formatDate(v, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss') /* before 1907 India was not +5:30 for Google */ : typeof v === 'number' ? String(Number.isInteger(v) ? v : Math.round(v * 1e6) / 1e6) /* a 14-digit RO number gets decimals from the rounding */ : String(v).replace(/^'/, '').replace(/^0+(?=\d)/, ''));
  SpreadsheetApp.getActive().getSheets().forEach(sh => {
    const n = sh.getName(), month = /^[A-Z][a-z]+ 20\d\d$/.test(n), qc = /^(swiggy planning|zepto)\s*$/i.test(n); if (!sh.getLastRow() || !(month || qc || /^(Planner .+|RO Log)$/.test(n))) return;
    const w = month ? FIRST_RO_COL - 1 + roColCount_(sh) : sh.getLastColumn(), r = sh.getRange(1, 1, sh.getLastRow(), w), v = r.getValues(), nn = r.getNotes(), f = r.getFormulas(), cells = [];
    v.forEach((row, i) => row.forEach((x, j) => { if (x !== '' && !f[i][j]) cells.push(i + ' ' + j + ' ' + text(x)); if (nn[i][j]) cells.push(i + ' ' + j + ' n ' + nn[i][j]); }));
    if (only) { if (n === only) v.forEach((row, i) => row.forEach((x, j) => { const k = f[i][j] ? 'formula' : x instanceof Date ? 'date' : typeof x, t = f[i][j] ? '' : text(x); if (x !== '' || nn[i][j] || f[i][j]) out[i + 1 + ' ' + (j + 1)] = [k, t.length, nn[i][j].length, Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t + '|' + nn[i][j], Utilities.Charset.UTF_8)).slice(0, 6)].join(' '); })); return; }
    out[n] = cells.length + ':' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, cells.join('\n'), Utilities.Charset.UTF_8)).slice(0, 16);
  });
  return out;
}
/* Not part of the app: the same questions are asked to the old and the new server while copying, and the answers compared.
   Only fingerprints of the answers leave the server, never the answers. Nothing is changed. */
function check_(loose) { // loose: after the app has worked, a Sheet may hold 900001 as a number where the app holds the text
  const out = {}, note = (name, x) => {
    const text = JSON.stringify(x, (k, v) => (k === 'meta' ? undefined : v)) || ''; // meta: settings that are not in the Sheet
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
    const tabs = Object.keys(TAB).map(k => TAB[k]).concat([FORMULA_SHEET, TAB_STOCK_HIST, TAB_MANUAL, QC_SNAP, QC_SALES, QC_SKUS, TAB_PROD_PROJ, QC_TABS.swiggy, QC_TABS.zepto].map(n => (qcTab_(n) ? qcTab_(n).getName() : n)), monthTabs_().map(t => t.name));
    tabs.forEach(n => { const sh = ss.getSheetByName(n); if (!sh || !sh.getLastRow()) return; found++; const cells = [], more = [], r = sh.getDataRange(), nn = r.getNotes(), ff = r.getFormulas();
      r.getValues().forEach((row, i) => row.forEach((v, j) => { if (v !== '') cells.push(i + ' ' + j + ' ' + (v instanceof Date ? 'D' + Utilities.formatDate(v, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss') : loose ? String(v).replace(/^0+(?=\d)/, '') : typeof v + v)); if (nn[i][j]) more.push(i + ' ' + j + ' n ' + nn[i][j]); if (ff[i][j]) more.push(i + ' ' + j + ' f ' + ff[i][j]); }));
      note('Tab ' + n, cells.join('\n')); note('Notes and formulas ' + n, more.join('\n')); });
    out.tabs = String(found);
  } finally { [auth_, maintenance_, snapshotMeta_, ensureLog_, frozenTabs_] = real; }
  return out;
}
