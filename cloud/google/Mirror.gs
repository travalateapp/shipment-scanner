/* THE INVENTORY'S OWN SHEET STAYS UP TO DATE. People look at "New Inventory Sheet", so every 10 minutes it is made the same as the
   app on Cloudflare: stock with colours and comments, entries, SKUs and the other tabs. Only pieces that changed are written. It goes one
   way: what somebody types in the Sheet never reaches the app and is replaced. The Employees tab (PINs) is neither sent nor touched.
   The Sheet's ID is found by tools/google-helper.mjs and is only in Config.gs, never in this repository. Turned on by Bridge.gs (mirrorOn). */
var MIRROR_MONTH_ = /^(January|February|March|April|May|June|July|August|September|October|November|December)-(\d\d)$/;
function mirrorOn_() {
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'mirrorInventory'; })) ScriptApp.newTrigger('mirrorInventory').timeBased().everyMinutes(10).create();
  return mirrorInventory();
}
/** true = everything is the same now; false = time was up or somebody else is at it, the next run goes on. */
function mirrorInventory() {
  var A = (HELPER.APPS || {}).inventory; if (!A || !A.SHEET) throw new Error('The Inventory Sheet is not known.');
  var lock = LockService.getScriptLock(); if (!lock.tryLock(1000)) return false;
  try { APP_ = A; return mirror_(SpreadsheetApp.openById(A.SHEET), Date.now() + 200000); } finally { APP_ = null; lock.releaseLock(); }
}
function mirror_(ss, until) {
  var props = PropertiesService.getScriptProperties(), KEY = 'MIRROR_inventory', had = parse_(props.getProperty(KEY)) || {}, now = {}, done = true, info = get_('parts');
  var months = info.tabs.map(function (t) { return t.name; }).filter(function (n) { return MIRROR_MONTH_.test(n); }).sort(function (a, b) { return monthNo_(b) - monthNo_(a); }), rank = function (t) { var i = months.indexOf(t.name); return i < 0 ? 0.5 : i; };
  info.tabs.sort(function (a, b) { return rank(a) - rank(b); }).forEach(function (t) { // this month's stock first
    var sh = ss.getSheetByName(t.name), old = sh ? had[t.name] || [] : [], mine = now[t.name] = [], month = MIRROR_MONTH_.test(t.name);
    t.parts.forEach(function (h, i) {
      if (old[i] === h) { mine.push(h); return; }
      if (Date.now() > until) { done = false; mine.push(''); return; }
      if (!sh) { sh = month ? ss.insertSheet(t.name, monthPlace_(ss, t.name)) : ss.insertSheet(t.name, ss.getSheets().length); if (month) lookOfMonth_(sh); else sh.hideSheet(); }
      var p = get_('cells?tab=' + encodeURIComponent(t.name) + '&part=' + i); writePart_(sh, i * info.size, p.rows, month); mine.push(p.hash);
    });
    if (sh && mine.indexOf('') < 0) { // rows that are gone in the app
      var left = sh.getLastRow() - t.rows; if (left > 0) sh.getRange(t.rows + 1, 1, left, Math.max(1, sh.getLastColumn())).clearContent().clearNote();
    }
    props.setProperty(KEY, JSON.stringify(merge_(had, now)));
  });
  props.setProperty(KEY, JSON.stringify(now)); SpreadsheetApp.flush();
  var top = months.length && ss.getSheetByName(months[0]);
  if (top && done) top.getRange(1, 1).setNote('From the Inventory app. Last checked: ' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'd MMM, h:mm a') + '\nUpdated every 10 minutes. Please make changes in the app: what is typed here is replaced.');
  return done;
}
function merge_(a, b) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; return o; }
function monthNo_(n) { var m = MIRROR_MONTH_.exec(n); return Number(m[2]) * 12 + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(m[1]); }
/** In order of time between the month tabs that are there. */
function monthPlace_(ss, name) { var all = ss.getSheets().map(function (s) { return s.getName(); }), at = -1, first = -1; all.forEach(function (n, i) { if (!MIRROR_MONTH_.test(n)) return; if (first < 0) first = i; if (monthNo_(n) < monthNo_(name)) at = i + 1; }); return at >= 0 ? at : first >= 0 ? first : all.length; }
function lookOfMonth_(sh) { // as monthlyRollover does it
  sh.setFrozenRows(1); sh.setFrozenColumns(1); sh.setColumnWidth(1, 230);
  var p = sh.protect().setDescription(sh.getName() + ' – read-only'); p.removeEditors(p.getEditors()); p.setWarningOnly(false);
}
function writePart_(sh, at, rows, month) {
  var h = rows.length, w = Math.max(1, sh.getLastColumn()), name = sh.getName(); if (!h) return;
  rows = rows.map(function (r) { var x = Array.isArray(r) ? { r: r } : r; w = Math.max(w, x.r.length); return x; });
  if (sh.getMaxRows() < at + h) sh.insertRowsAfter(sh.getMaxRows(), at + h - sh.getMaxRows()); if (sh.getMaxColumns() < w) sh.insertColumnsAfter(sh.getMaxColumns(), w - sh.getMaxColumns());
  var v = [], notes = [], bg = [], fg = [], anyNote = month;
  rows.forEach(function (x, i) {
    var a = [], n = [], b = [], f = [], head = month && at + i === 0;
    for (var c = 0; c < w; c++) {
      var y = mirrorCell_(x.r[c]), t = (x.n && x.n[c]) || ''; if (head && typeof y === 'string') y = dayOf_(name, y); a.push(y); n.push(t); if (t) anyNote = true;
      var red = !head && c > 0 && typeof y === 'number' && y < 50, blue = head && y !== ''; b.push(blue ? '#1a73e8' : red ? '#FF0000' : '#FFFFFF'); f.push(blue || red ? '#FFFFFF' : '#000000'); // 50: LOW_STOCK_THRESHOLD in inventory-app/Code.gs
    }
    v.push(a); notes.push(n); bg.push(b); fg.push(f);
  });
  var rg = sh.getRange(at + 1, 1, h, w); rg.setValues(v); if (anyNote) rg.setNotes(notes);
  if (month) { rg.setBackgrounds(bg); rg.setFontColors(fg); if (!at) { sh.getRange(1, 1, 1, w).setFontWeight('bold'); if (w > 1) sh.getRange(1, 2, 1, w - 1).setNumberFormat('dd-mmm').setHorizontalAlignment('right'); } }
}
/** Dates come as { $d: India time }. Text stays text: never a formula, and long numbers and leading zeros are kept. */
function mirrorCell_(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return v.$d ? new Date(new Date(v.$d.slice(0, 19) + 'Z').getTime() - 19800000) : '';
  return typeof v === 'string' && (/^[=+\-@']/.test(v) || /^(0\d+|\d{15,})$/.test(v)) ? "'" + v : v;
}
/** "28-DEC" on the tab January-27 is a day of 2026: Google alone would take this year. */
function dayOf_(tab, s) {
  var m = /^(\d\d?)-([A-Za-z]{3})$/.exec(s), t = MIRROR_MONTH_.exec(tab); if (!m) return s;
  var L = 'JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC', k = L.indexOf(m[2].toUpperCase()) / 3, own = L.indexOf(t[1].slice(0, 3).toUpperCase()) / 3; if (k < 0 || k % 1) return s;
  return new Date(Date.UTC(2000 + Number(t[2]) - (k > own ? 1 : 0), k, Number(m[1])) - 19800000);
}
