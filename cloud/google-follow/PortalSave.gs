/* The Shipment Manager's button "Update from portals": puts what the Chrome extension (portal-extension/) read into the QC Issues Tracker.
   Writes only PORTAL_GRN, PORTAL_GRN_LINES, PORTAL_DN and PORTAL_DN_LINES.
   - A PO or debit note that is not there yet is added. None is ever deleted.
   - A PO that is there gets its ordered and received quantity and its status; its GRN date, invoice and location stay.
   - The short items of a PO are replaced only when all its items were read (d.full), and never by a list that does not add up to
     the PO's shortage while the one that is there does.
   - A debit note that is there keeps its amounts; only an empty PO or invoice is filled in. */
const PLATFORMS = ['Blinkit', 'Zepto', 'Swiggy'];
/** With write = false nothing is written: it only counts what would change. */
function portalSave_(d, write, ss) {
  if (!d || typeof d !== 'object') throw new Error('Nothing to save.');
  ['grn', 'grnLines', 'dn', 'dnLines'].forEach(k => {
    if (!Array.isArray(d[k])) throw new Error('Missing: ' + k);
    if (d[k].length > 5000) throw new Error('Too many rows: ' + k);
    d[k].forEach(r => { if (PLATFORMS.indexOf(r.Platform) < 0) throw new Error('Unknown portal in ' + k); });
  });
  const sum = {}, jobs = [];
  const id = (r, f) => r.Platform + '|' + String(r[f] == null ? '' : r[f]).trim();
  const empty = v => v === '' || v === null || v === undefined;

  // 1. GRNs
  let t = tab_(ss, 'PORTAL_GRN', ['Platform', 'RefNo', 'Invoice', 'Location', 'OrderedQty', 'ReceivedQty', 'GRNDate', 'PortalStatus', 'ScrapedAt']);
  const at = {}; t.rows.forEach((r, i) => { const k = t.get(r, 'Platform') + '|' + String(t.get(r, 'RefNo')).trim(); (at[k] = at[k] || []).push(i); });
  sum.grnNew = 0; sum.grnChanged = []; sum.grnSame = 0; sum.skipped = [];
  uniq_(d.grn, r => id(r, 'RefNo')).forEach(r => {
    if (empty(r.RefNo) || typeof r.ReceivedQty !== 'number') return;
    const k = id(r, 'RefNo'), have = at[k];
    if (!have) { t.rows.push(t.row(r)); sum.grnNew++; return; }
    if (have.length > 1) { sum.skipped.push(r.RefNo); return; }        // two rows for one PO: somebody split it, leave it alone
    const row = t.rows[have[0]], was = Number(t.get(row, 'ReceivedQty')) || 0;
    if (was !== r.ReceivedQty) sum.grnChanged.push(r.RefNo + ': ' + was + ' → ' + r.ReceivedQty); else sum.grnSame++;
    t.set(row, 'ReceivedQty', r.ReceivedQty); t.set(row, 'PortalStatus', r.PortalStatus); t.set(row, 'ScrapedAt', r.ScrapedAt);
    if (typeof r.OrderedQty === 'number') t.set(row, 'OrderedQty', r.OrderedQty);
    ['Invoice', 'Location', 'GRNDate'].forEach(f => { if (empty(t.get(row, f)) && !empty(r[f])) t.set(row, f, r[f]); });
  });
  jobs.push(t);

  // 2. Short items: the whole list of a PO is replaced, but only for POs whose items were all read
  t = tab_(ss, 'PORTAL_GRN_LINES', ['Platform', 'RefNo', 'UPC', 'ItemCode', 'OrderedQty', 'GRNQty', 'ScrapedAt', 'ShippedQty']);
  const full = {}; (d.full || []).forEach(k => { full[k] = true; });
  const po = {}, short = {}, num_ = x => Number(x) || 0; sum.kept = [];
  const head = jobs[0]; head.rows.forEach(r => { const k = head.get(r, 'Platform') + '|' + String(head.get(r, 'RefNo')).trim(), o = po[k] || (po[k] = { a: 0, b: 0 }); o.a = Math.max(o.a, num_(head.get(r, 'OrderedQty'))); o.b += num_(head.get(r, 'ReceivedQty')); });
  const add_ = (k, w, o, g) => { const s = short[k] || (short[k] = { was: 0, now: 0, n: 0 }); s[w] += num_(o) - num_(g); if (w === 'was') s.n++; };
  t.rows.forEach(r => add_(t.get(r, 'Platform') + '|' + String(t.get(r, 'RefNo')).trim(), 'was', t.get(r, 'OrderedQty'), t.get(r, 'GRNQty')));
  d.grnLines.forEach(r => add_(id(r, 'RefNo'), 'now', r.OrderedQty, r.GRNQty));
  Object.keys(full).forEach(k => { const s = short[k], p = po[k]; if (s && p && s.n && s.now !== p.a - p.b && s.was === p.a - p.b) { delete full[k]; sum.kept.push(k.split('|')[1]); } });
  const before = t.rows.length; t.rows = t.rows.filter(r => !full[t.get(r, 'Platform') + '|' + String(t.get(r, 'RefNo')).trim()]);
  sum.linesReplaced = before - t.rows.length;
  const nl = d.grnLines.filter(r => full[id(r, 'RefNo')]); nl.forEach(r => t.rows.push(t.row(r))); sum.linesNow = nl.length;
  jobs.push(t);

  // 3. Debit notes of Zepto and Swiggy
  const inDn = {}; let h = tab_(ss, 'PORTAL_DN', ['Platform', 'DNNo', 'Classification', 'RefPO', 'Invoice', 'Amount', 'DNDate', 'ScrapedAt']);
  h.rows.forEach(r => { inDn[h.get(r, 'Platform') + '|' + String(h.get(r, 'DNNo')).trim()] = r; });
  t = tab_(ss, 'PORTAL_DN_LINES', ['Platform', 'RefNo', 'DNNo', 'DNDate', 'DNTotal', 'UPC', 'Qty', 'Amount', 'Reason', 'Remark', 'ScrapedAt', 'PdfUrl']);
  const inLines = {}; t.rows.forEach(r => { inLines[t.get(r, 'Platform') + '|' + String(t.get(r, 'DNNo')).trim()] = true; });
  const fresh = {};
  uniq_(d.dn, r => id(r, 'DNNo')).forEach(r => {
    if (empty(r.DNNo)) return;
    const k = id(r, 'DNNo'), row = inDn[k];
    if (!row) { h.rows.push(h.row(r)); fresh[k] = true; return; }
    ['RefPO', 'Invoice'].forEach(f => { if (empty(h.get(row, f)) && !empty(r[f])) h.set(row, f, r[f]); });
    h.set(row, 'ScrapedAt', r.ScrapedAt);
  });
  jobs.push(h);

  // 4. Items of debit notes: only for notes that have none yet
  sum.dnLinesNew = 0;
  d.dnLines.forEach(r => { const k = id(r, 'DNNo'); if (empty(r.DNNo) || inLines[k]) return; if (!inDn[k]) fresh[k] = true; t.rows.push(t.row(r)); sum.dnLinesNew++; });
  jobs.push(t);
  sum.dnNew = Object.keys(fresh).map(k => k.replace('|', ' '));

  if (write) {
    jobs.forEach(j => j.write()); SpreadsheetApp.flush();
  }
  return { ok: true, saved: write, sum: sum };
}

function uniq_(l, f) { const s = {}; return l.filter(r => { const k = f(r); return s[k] ? false : (s[k] = true); }); }
/** A text that starts like a formula is kept as text. */
function safe_(v) { return v === null || v === undefined ? '' : typeof v === 'number' ? v : /^[=+@-]/.test(String(v)) ? "'" + v : String(v).slice(0, 2000); }
/** One tab by its column names. Columns that this script does not know are kept as they are. */
function tab_(ss, name, need) {
  const sh = ss.getSheetByName(name); if (!sh) throw new Error('The tab ' + name + ' is missing.');
  const v = sh.getDataRange().getValues(), head = v[0].map(x => String(x).trim()), n = v.length, w = head.length;
  need.forEach(c => { if (head.indexOf(c) < 0) throw new Error('The column ' + c + ' is missing in ' + name + '.'); });
  const orig = v.slice(1).map(r => JSON.stringify(r)), t = {
    rows: v.slice(1),
    get: (r, c) => r[head.indexOf(c)],
    set: (r, c, x) => { r[head.indexOf(c)] = safe_(x); },
    row: o => head.map(c => c in o ? safe_(o[c]) : ''),
    write: () => {
      const first = t.rows.findIndex((r, i) => JSON.stringify(r) !== orig[i]);
      const from = first < 0 ? t.rows.length : first, rows = t.rows.slice(from);
      if (from + 1 + rows.length > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), from + 1 + rows.length - sh.getMaxRows());
      if (rows.length) sh.getRange(from + 2, 1, rows.length, w).setValues(rows.map(r => r.map(x => typeof x === 'string' && x[0] === '=' ? "'" + x : x))); // read as text, so written as text again
      const left = n - 1 - t.rows.length; if (left > 0) sh.getRange(t.rows.length + 2, 1, left, w).clearContent();
    }
  };
  return t;
}
