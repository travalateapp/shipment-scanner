/* THE MOVER: copies an app's Google Sheet and bill photos to Cloudflare when the "Move an app" workflow on GitHub asks for it.
   It only READS Google: it never changes or deletes a Sheet or a Drive file. It answers only a caller that knows this run's
   secret (Config.gs, new with every run), and only sends to travalate.workers.dev. The copying itself: Copy.gs (made from tools/copy-from-sheet.gs).
   RUN "allow" ONCE and allow the permissions. After that everything is done from GitHub, for every app. */
function allow() { ready_(); Logger.log('ALL DONE. You can close this page.'); }
function ready_() {
  DriveApp.getRootFolder().getName();
  SpreadsheetApp.openById(MOVER.CHECK_SHEET).getName();
  UrlFetchApp.fetch('https://travalbook.travalate.workers.dev/health', { muteHttpExceptions: true });
}
/** The old app's own code (App.gs) answers the questions of check_(), reading the Sheet through a window that cannot change anything. */
function sandbox_(live, fresh) {
  var P = PropertiesService.getScriptProperties(), id = P.getProperty('SANDBOX_ID'); if (id && !fresh && P.getProperty('SANDBOX_OF') === live) return false;
  P.setProperty('SANDBOX_ID', SpreadsheetApp.openById(live).copy('TEST COPY of the ' + (MOVER.NAME || 'Blinkit Sheet (Planner move)') + ' — can be deleted').getId()); P.setProperty('SANDBOX_OF', live); return true;
}
function sandboxBook_() {
  var P = PropertiesService.getScriptProperties(), id = P.getProperty('SANDBOX_ID'); if (!id || id === P.getProperty('SANDBOX_OF') || id === MOVER.CHECK_SHEET || id === MOVER.SECOND) throw new Error('No test copy of the Sheet.');
  var ss = SpreadsheetApp.openById(id); if (ss.getName().indexOf('TEST COPY') !== 0) throw new Error('Not a test copy.'); return ss;
}
function check_only_(id, loose) { return app_(only_read_(SpreadsheetApp.openById(id))).check(loose); }
function only_read_(ss) {
  // Nothing can change here, so every range is read from the Sheet only once: the questions ask for the same tabs again and again, and Google stops a script after 6 minutes.
  var seen = {}, same = function (x) { return Array.isArray(x) ? x.map(function (r) { return Array.isArray(r) ? r.slice() : r; }) : x; };
  var view = function (o, id) { return new Proxy(o, { get: function (t, k) { if (typeof k !== 'string' || !/^(get|is)[A-Z]/.test(k)) return function () { return view(o, id); }; return function () { var a = Array.prototype.slice.call(arguments), key = id + '|' + k + JSON.stringify(a); if (k === 'getRange' || k === 'getDataRange') return seen[key] || (seen[key] = view(t[k].apply(t, a), key)); if (!(key in seen)) seen[key] = t[k].apply(t, a); return same(seen[key]); }; } }); };
  var tabs = {}, box = {}, nothing = { get: function (k) { return k in box ? box[k] : null; }, put: function (k, v) { box[k] = String(v); }, remove: function (k) { delete box[k]; }, getAll: function (a) { var o = {}; a.forEach(function (k) { if (k in box) o[k] = box[k]; }); return o; }, putAll: function (o) { for (var k in o) box[k] = o[k]; } };
  var props = { getProperty: function () { return null; }, getProperties: function () { return {}; }, setProperty: function () {}, deleteProperty: function () {} };
  var book = { getSheets: function () { return ss.getSheets().map(function (s) { var n = s.getName(); return tabs[n] || (tabs[n] = view(s, n)); }); }, getSheetByName: function (n) { if (!(n in tabs)) { var s = ss.getSheetByName(n); tabs[n] = s && view(s, n); } return tabs[n]; }, getSpreadsheetTimeZone: function () { return ss.getSpreadsheetTimeZone(); }, insertSheet: function () { throw new Error('read only'); } };
  return { SpreadsheetApp: { getActive: function () { return book; }, getActiveSpreadsheet: function () { return book; }, openById: function () { throw new Error('read only'); }, flush: function () {} }, CacheService: { getScriptCache: function () { return nothing; } }, PropertiesService: { getScriptProperties: function () { return props; } },
    LockService: { getScriptLock: function () { return { waitLock: function () {}, tryLock: function () { return true; }, releaseLock: function () {} }; } }, Session: Session, Logger: Logger, ContentService: ContentService, DriveApp: {}, Utilities: Utilities, Date: Date, ScriptApp: {}, MailApp: {}, SHARED_SECRET: '' };
}
function doPost(e) {
  var out = { ok: false }, lock = LockService.getScriptLock(), mine = false;
  try {
    var p = JSON.parse(e.postData.contents);
    if (!(MOVER.SECRET.length >= 20 && p.secret === MOVER.SECRET)) throw new Error('Not allowed.');
    if (p.do === 'files') { JOB = p; out = { ok: true, files: rawFiles_(p.ids) }; }
    else if (!(mine = lock.tryLock(1000))) throw new Error('BUSY');
    if (p.do === 'ready') { ready_(); out = { ok: true }; }
    // The rehearsal of an app whose Sheet follows it: only ever in a COPY of the Sheet, made here once.
    if (p.do === 'sandbox') { out = { ok: true, made: sandbox_(p.SHEET_ID, p.fresh === true) }; }
    if (p.do === 'check2') out = { ok: true, check: app_(only_read_(sandboxBook_())).check2(p.only) };
    if (p.do === 'follow') out = follow_(p, { book: sandboxBook_(), second: p.SECOND_ID || MOVER.SECOND ? SpreadsheetApp.openById(MOVER.SECOND) : null, secondOnly: new RegExp(MOVER.SECOND_ONLY || '^$'), key: 'sandbox', app: function (g) { return app_(g); }, check2: function (only) { return app_(only_read_(sandboxBook_())).check2(only); } });
    if (p.sandbox) p.SHEET_ID = sandboxBook_().getId();
    if (p.do === 'check') out = { ok: true, check: check_only_(p.SHEET_ID, p.loose === true) };
    if (p.do === 'copy') {
      if (!/^https:\/\/[a-z-]+\.travalate\.workers\.dev$/.test(p.WORKER_URL)) throw new Error('Unknown server.');
      JOB = p; copy_(p.live === true);
      out = { ok: true, notes: NOTES };
    }
  } catch (err) { out = { ok: false, error: String((err && err.message) || err), notes: NOTES }; }
  if (mine) lock.releaseLock();
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
