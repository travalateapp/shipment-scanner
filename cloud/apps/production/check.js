/* Not part of the app: the same questions are asked to the old and the new server while moving, and the answers compared.
   Only fingerprints of the answers leave the server, never the answers. Nothing is changed, and no other app is asked. */
function check_() {
  const out = {}, note = (name, x) => { const text = JSON.stringify(x) || ''; out[name] = text.length + ':' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8)).slice(0, 16); };
  const ask = (name, f) => { let x; try { x = f(); } catch (e) { x = 'ERROR ' + e.message; } note(name, x); };
  const real = [auth_, pGet_, sc_, cGet_, ensureMachines_, inventoryCall_, poApp_, plannerProjection_], boss = { kind: 'S', id: 'S001', name: 'check', role: 'SUPER', permissions: '', active: true }; let me = boss;
  auth_ = () => me; pGet_ = k => (k === 'mig_count2' ? '1' : null); sc_ = () => null; cGet_ = () => null; ensureMachines_ = () => {}; inventoryCall_ = poApp_ = () => { throw new Error('not asked'); }; plannerProjection_ = () => ({ rows: [], error: '' });
  try {
    Object.keys(MEMO).forEach(k => { delete MEMO[k]; });
    const people = readKarigars_(), periods = [periodOf_(todayStr_())]; while (periods.length < 8) periods.push(prevYm_(periods[periods.length - 1]));
    ask('Dashboard', () => adminDashboard('')); ask('Machines', () => machineView('')); ask('Work orders', () => orderList('', 'ALL')); ask('Count screen', () => countQueue('')); ask('Counts', () => batchList('', '', '')); ask('Cutting Room', () => cuttingView(''));
    ask('Material Room', () => materialRoom('')); ask('Store and bills', () => storeView('')); ask('Material with karigars', () => materialBalance('')); ask('Material given', () => moveList('')); ask('Repairs', () => repairView('')); ask('Projections', () => projectionView(''));
    ask('Vendors', () => vendorReport('')); ask('Order suggestions', () => materialSuggest('')); ask('Items and rates', () => itemList('')); ask('Materials', () => materialList('')); ask('Karigars', () => karigarList('')); ask('Staff', () => staffList('')); ask('Advances', () => advances('')); ask('Alerts', () => alertList('')); ask('Change log', () => changeLog('', ''));
    periods.forEach((p, i) => ask('Payroll ' + i + ' periods back', () => payroll('', p)));
    ask('Payslips, everybody', () => people.map(k => periods.slice(0, 3).map(p => payslip('', p, k.id)))); ask('Ledger, everybody', () => people.map(k => karigarLedger('', k.id))); ask('Rates, everybody', () => people.map(k => rateList('', k.id)));
    ask('Own screens, everybody', () => people.map(k => { me = k; const x = [getHome(''), myWork('', periods[0]), myPayslip('', periods[1]), myAdvances('')]; me = boss; return x; })); me = boss;
    ask('Pieces per day', () => { const days = [...new Set(readBatches_().map(b => b.finalDate).filter(String))].sort().slice(-14); return days.map(d => [countedJobs('', d), fgBillsOn('', d)]); });
    let found = 0; // every tab, cell by cell
    Object.keys(SHEET).forEach(k => { const sh = SpreadsheetApp.getActive().getSheetByName(SHEET[k]); if (!sh || !sh.getLastRow()) return; found++; const cells = [];
      sh.getDataRange().getValues().forEach((row, i) => row.forEach((v, j) => { if (v !== '') cells.push(i + ' ' + j + ' ' + (v instanceof Date ? 'D' + (v.getTime() < -2524608000000 ? Utilities.formatDate(v, 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss') /* a bill number like 1/1403 that Google took for a date: as the app shows it */ : v.getTime()) : typeof v + v)); })); note('Tab ' + SHEET[k], cells.join('\n')); });
    out.tabs = String(found);
  } finally { [auth_, pGet_, sc_, cGet_, ensureMachines_, inventoryCall_, poApp_, plannerProjection_] = real; Object.keys(MEMO).forEach(k => { delete MEMO[k]; }); }
  return out;
}
