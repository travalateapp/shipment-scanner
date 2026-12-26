/* The Google side of an app whose Sheet follows it (cloud/shared/gas/follow.js): makes the app's changes in the Sheet in the same order,
   gives back tabs that changed here, and runs the few functions that need the Sheet itself with the app's own old code.
   real: true in the app's own Sheet (not a rehearsal): settings may be written; check2: the questions of check.js.
   follow_(p, S): S = { book, second (another Spreadsheet or null), secondOnly: /tabs/, key: 'a name for the notes', app: function (services) → the app's code } */
var RANGE_OPS_ = ['setValues', 'setValue', 'clearContent', 'setNotes', 'setNote', 'clearNote', 'clearFormat', 'copyTo', 'setFontColor', 'setFontWeight', 'setBackground', 'setHorizontalAlignment', 'setVerticalAlignment', 'setNumberFormat', 'setRichTextValue', 'setFontSize'];
var TAB_OPS_ = ['appendRow', 'deleteRow', 'deleteRows', 'insertColumnBefore', 'insertColumnAfter', 'insertColumnsAfter', 'deleteColumn', 'insertRowsAfter', 'insertRowAfter', 'insertRowBefore', 'moveRows', 'clear', 'setColumnWidth', 'setFrozenRows', 'hideSheet'];
function hash_(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + '.' + s.length; }
function layout_(sh) {
  var n = sh.getLastRow(), a = n ? sh.getRange(1, 1, n, 1).getValues().map(function (r) { return String(r[0]); }) : [], w = Math.max(1, sh.getLastColumn()), marks = sh.getRange(1, 1, 1, w).getNotes()[0];
  while (a.length && a[a.length - 1] === '') a.pop();
  return hash_(a.join('\n') + '|' + marks.filter(function (x) { return String(x).indexOf('Blinkit Planner: RO column added') === 0; }).length);
}
function toDate_(t) { return new Date(new Date(t.slice(0, 19) + 'Z').getTime() - 19800000 + Number((t.split('.')[1] || '0'))); }
function follow_(p, S) {
  var P = PropertiesService.getScriptProperties(), LAST = 'FOLLOW_LAST_' + S.key, BUSY = 'FOLLOW_BUSY_' + S.key, book = S.book;
  if (S.real && p.settings) for (var s0 in p.settings) { if (/^FOLLOW_/.test(s0)) continue; if (p.settings[s0] === null) P.deleteProperty(s0); else if (P.getProperty(s0) !== p.settings[s0]) P.setProperty(s0, p.settings[s0]); }
  if (p.step === 'settings') { if (S.real && p.all) for (var s1 in P.getProperties()) if (/^tok_/.test(s1) && !(s1 in p.settings)) P.deleteProperty(s1); return { ok: true }; } // logged out meanwhile
  if (p.step === 'check2') return { ok: true, check: S.check2(p.only) };
  if (p.step === 'begin') { P.setProperty(LAST, '0'); P.deleteProperty(BUSY); return { ok: true }; }
  if (p.step === 'apply') {
    var last = Number(P.getProperty(LAST) || 0);
    if (P.getProperty(BUSY)) { P.setProperty(LAST, String(Math.max(last, Number(P.getProperty(BUSY))))); P.deleteProperty(BUSY); return { ok: false, again: true, error: 'the last change stopped half-way' }; }
    for (var i = 0; i < p.batches.length; i++) {
      var b = p.batches[i]; if (b.id <= last) continue; // came twice
      for (var t in b.expect) { var sh = book.getSheetByName(t); if (!sh || layout_(sh) !== b.expect[t]) return { ok: false, again: true, last: last, error: 'rows or columns of "' + t + '" were moved' }; }
      P.setProperty(BUSY, String(b.id));
      try { b.ops.forEach(function (op) { op_(book, op); }); } catch (e) { SpreadsheetApp.flush(); P.setProperty(LAST, String(b.id)); P.deleteProperty(BUSY); return { ok: false, again: true, last: b.id, error: String(e.message || e).slice(0, 200) }; }
      SpreadsheetApp.flush(); last = b.id; P.setProperty(LAST, String(last)); P.deleteProperty(BUSY);
    }
    return { ok: true, last: last };
  }
  if (p.step === 'pull') return { ok: true, tabs: tabs_(p.second ? S.second : book, p.second ? S.secondOnly : new RegExp(p.from), p.have || {}), order: p.second ? null : book.getSheets().map(function (s) { return s.getName(); }) };
  if (p.step === 'put') { // one of the app's own tabs, written again as a whole
    var s2 = book.getSheetByName(p.tab) || book.insertSheet(p.tab); if (!p.at && s2.getLastRow()) s2.getDataRange().clearContent();
    var rows = p.rows.map(function (r) { return (Array.isArray(r) ? r : r.r).map(val_); }), w = rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
    if (rows.length && w) { room_(s2, p.at + rows.length, w); s2.getRange(p.at + 1, 1, rows.length, w).setValues(rows.map(function (r) { while (r.length < w) r.push(''); return r; })); } return { ok: true };
  }
  if (p.step === 'run') {
    var props = {}, old = {}; for (var k in p.props) props[k] = old[k] = p.props[k];
    var PR = { getProperty: function (k) { return k in props ? props[k] : null; }, getProperties: function () { return JSON.parse(JSON.stringify(props)); }, setProperty: function (k, v) { props[k] = String(v); return PR; }, deleteProperty: function (k) { delete props[k]; return PR; } };
    var box = {}, C = { get: function (k) { return k in box ? box[k] : null; }, put: function (k, v) { box[k] = String(v); }, remove: function (k) { delete box[k]; }, getAll: function () { return {}; }, putAll: function () {} };
    var doc = PropertiesService.getDocumentProperties() || PR;
    try {
      var result = S.app({ SpreadsheetApp: { getActive: function () { return book; }, getActiveSpreadsheet: function () { return book; }, openById: function () { return S.second; }, flush: function () { SpreadsheetApp.flush(); }, CopyPasteType: SpreadsheetApp.CopyPasteType, newRichTextValue: function () { return SpreadsheetApp.newRichTextValue(); }, newTextStyle: function () { return SpreadsheetApp.newTextStyle(); } },
        CacheService: { getScriptCache: function () { return C; } }, PropertiesService: { getScriptProperties: function () { return PR; }, getDocumentProperties: function () { return doc; } }, LockService: { getScriptLock: function () { return { waitLock: function () {}, tryLock: function () { return true; }, releaseLock: function () {} }; } },
        Session: Session, Logger: Logger, ContentService: ContentService, DriveApp: {}, Utilities: Utilities, Date: Date, ScriptApp: {}, MailApp: {}, UrlFetchApp: {}, SHARED_SECRET: '' }).runAs(p.user, p.fn, p.args);
      SpreadsheetApp.flush(); var ch = {}; for (k in props) if (props[k] !== old[k]) ch[k] = props[k]; for (k in old) if (!(k in props)) ch[k] = null;
      return { ok: true, result: result === undefined ? null : result, props: ch };
    } catch (e2) { SpreadsheetApp.flush(); return { ok: false, error: String(e2.message || e2) }; }
  }
  return { ok: false, error: 'Unknown step.' };
}
function room_(sh, rows, cols) { if (sh.getMaxRows() < rows) sh.insertRowsAfter(sh.getMaxRows(), rows - sh.getMaxRows()); if (sh.getMaxColumns() < cols) sh.insertColumnsAfter(sh.getMaxColumns(), cols - sh.getMaxColumns()); }
function val_(v) {
  if (v && typeof v === 'object') {
    if (v.$d) return toDate_(v.$d);
    if (v.rt) { var b = SpreadsheetApp.newRichTextValue().setText(v.rt.text); (v.rt.styles || []).forEach(function (s) { b.setTextStyle(s.from, s.to, SpreadsheetApp.newTextStyle().setFontSize(s.size).build()); }); return b.build(); }
    if (Array.isArray(v)) return v.map(val_);
  }
  return v;
}
function op_(book, op) {
  var sh = book.getSheetByName(op[0]), name = op[1], g = op[2], args = op[3];
  if (name === 'setRow') { if (!sh) throw new Error('The tab "' + op[0] + '" is missing.'); var row = args[1], cells = (Array.isArray(row) ? row : row.r).map(val_); room_(sh, args[0], Math.max(1, cells.length)); sh.getRange(args[0], 1, 1, Math.max(1, sh.getLastColumn(), cells.length)).clearContent(); if (cells.length) sh.getRange(args[0], 1, 1, cells.length).setValues([cells]); return; }
  if (name === 'insertSheet') { if (!sh) book.insertSheet(op[0], book.getSheets().length); return; }
  if (!sh) throw new Error('The tab "' + op[0] + '" is missing.');
  if (g) {
    if (RANGE_OPS_.indexOf(name) < 0) throw new Error('Not allowed: ' + name);
    var writes = name === 'setValues' || name === 'setValue'; if (writes) room_(sh, g[0] + g[2] - 1, g[1] + g[3] - 1);
    var rg = area_(sh, g); if (!rg) return;
    if (name === 'copyTo') { var to = area_(book.getSheetByName(args[0].g[0]), args[0].g.slice(1)); if (args[1] === 'FORMAT') rg.copyTo(to, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false); else rg.copyTo(to); return; }
    if (name === 'setValues') { var keep = null; args = [args[0].map(function (r, i) { return r.map(function (y, j) { if (y && y.k) { keep = keep || rg.getFormulas(); return keep[i][j]; } return val_(y); }); })]; } else args = args.map(val_);
    rg[name].apply(rg, args); return;
  }
  if (TAB_OPS_.indexOf(name) < 0) throw new Error('Not allowed: ' + name);
  if (name === 'moveRows') { sh.moveRows(area_(sh, args[0].g.slice(1)), args[1]); noUndo_(op[0]); return; }
  if (/^insertRow/.test(name)) args[0] = Math.min(args[0], sh.getMaxRows()); if (/^insertColumn/.test(name)) args[0] = Math.min(args[0], sh.getMaxColumns());
  if (/^delete/.test(name) && args[0] > (name === 'deleteColumn' ? sh.getMaxColumns() : sh.getMaxRows())) return;
  sh[name].apply(sh, args.map(val_)); if (name === 'insertColumnBefore' || name === 'deleteColumn') undo_(op[0], args[0], name === 'deleteColumn' ? -1 : 1);
}
/** The range, cut to the size that the tab really has. */
function area_(sh, g) { var h = Math.min(g[2], sh.getMaxRows() - g[0] + 1), w = Math.min(g[3], sh.getMaxColumns() - g[1] + 1); return h < 1 || w < 1 ? null : sh.getRange(g[0], g[1], h, w); }
/** Whole rows moved: "Undo Last Upload" would put formulas into another warehouse's rows, so it is off until the next upload (as orderWarehouseBlocks does). */
function noUndo_(tab) { try { var dp = PropertiesService.getDocumentProperties(), um = JSON.parse(dp.getProperty('BLINKIT_UNDO_META') || 'null'); if (um && um.mainSheetName === tab) dp.deleteProperty('BLINKIT_UNDO_META'); } catch (e) { /* the order is saved either way */ } }
/** The daily upload remembers its columns by letter for "Undo Last Upload": they move along (as addRoColumn_ and shiftUndoMeta_ do). */
function undo_(tab, col, by) {
  try {
    var dp = PropertiesService.getDocumentProperties(), raw = dp && dp.getProperty('BLINKIT_UNDO_META'); if (!raw) return; var um = JSON.parse(raw); if (!um || um.mainSheetName !== tab) return;
    var num = function (l) { return String(l).toUpperCase().split('').reduce(function (n, ch) { return n * 26 + ch.charCodeAt(0) - 64; }, 0); }, let_ = function (n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
    ['sourceCol', 'targetCol'].forEach(function (k) { if (um[k] && (by > 0 ? num(um[k]) >= col : num(um[k]) > col)) um[k] = let_(num(um[k]) + by); }); dp.setProperty('BLINKIT_UNDO_META', JSON.stringify(um));
  } catch (e) { /* the column is there either way */ }
}
function tabs_(ss, only, have) {
  var out = [];
  ss.getSheets().forEach(function (sh) {
    var n = sh.getName(); if (!only.test(n) || !sh.getLastRow()) return;
    var rg = sh.getDataRange(), v = rg.getValues(), notes = rg.getNotes(), f = rg.getFormulas(); while (v.length && v[v.length - 1].every(function (x) { return x === ''; })) v.pop();
    var rows = v.map(function (r, i) {
      r = r.map(function (x) { return x instanceof Date ? { $d: Utilities.formatDate(x, 'Asia/Kolkata', "yyyy-MM-dd'T'HH:mm:ss.SSS").replace('.000', '') } : x; });
      var a = {}, b = {}, hn = false, hf = false; notes[i].forEach(function (t, c) { if (t) { a[c] = t; hn = true; } }); f[i].forEach(function (t, c) { if (t) { b[c] = t; hf = true; } });
      if (!hn && !hf) return r; var o = { r: r }; if (hn) o.n = a; if (hf) o.f = b; return o;
    }), h = hash_(JSON.stringify(rows));
    if (have[n] !== h) out.push({ name: n, hash: h, rows: rows });
  });
  return out;
}
