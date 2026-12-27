/* STEP 1 OF MOVING ANY APP: copies its Google Sheet into Cloudflare. The same script for every app.
   Make a NEW, separate Apps Script project for it. It only READS your Sheet and Drive files and never changes them.
   Run it as often as you like until the app is live.
   1. script.google.com → New project → paste this. Project settings → Script properties → add:
        SHEET_ID       the id of the app's spreadsheet
        WORKER_URL     https://travalbook.YOUR-ACCOUNT.workers.dev
        IMPORT_SECRET  the same text as the GitHub secret TRAVALBOOK_IMPORT_SECRET
        MEET_LINK      (TravalBook only, optional) your current Join Meet link
   2. Run copyAll (a test copy). On the switch night, stop the old app first, then run copyAllAndGoLive. */
function copyAll() { copy_(false); }
function copyAllAndGoLive() { copy_(true); }

function copy_(live) {
  var ss = SpreadsheetApp.openById(conf_('SHEET_ID')), tz = ss.getSpreadsheetTimeZone();
  var began = Date.now(), counts = {}, files = {}, done = {}, missing = [], bad = [], start = JOB && JOB.add ? { raw: true } : send_('start', '{}'); // add: the tabs of a second Sheet, next to what is there
  if (start.raw) { rawCopy_(ss, tz); if (live) throw new Error('raw'); return; }
  start.files.forEach(function (id) { done[id] = 1; });
  start.tabs.forEach(function (tab) {
    var sh = ss.getSheetByName(tab.name), seen = {};
    counts[tab.name] = 0;
    if (!sh || sh.getLastRow() < 2) return;
    var v = sh.getDataRange().getValues(), head = v.shift(), part = [], size = 0;
    var flush = function () { if (part.length) send_('rows', JSON.stringify({ sheet: tab.name, rows: part })); part = []; size = 0; };
    v.forEach(function (r) {
      var o = {};
      head.forEach(function (h, i) {
        if (tab.headers.indexOf(h) < 0) return; // columns the new app does not use
        var x = r[i];
        if (x instanceof Date) x = tab.dates.indexOf(h) >= 0 ? Utilities.formatDate(x, tz, 'yyyy-MM-dd') : tab.times.indexOf(h) >= 0 ? Utilities.formatDate(x, tz, "yyyy-MM-dd'T'HH:mm") : (tab.clocks || []).indexOf(h) >= 0 ? Utilities.formatDate(x, tz, 'HH:mm') : x.toISOString();
        o[h] = x;
      });
      if (!o[tab.key]) return;
      var n = JSON.stringify(o).length; // parts of at most 300 rows or about 500 KB
      if (part.length >= 300 || size + n > 500000) flush();
      part.push(o); size += n; counts[tab.name]++;
      tab.files.forEach(function (h) { findFiles_(parse_(o[h]), files); });
    });
    flush();
  });
  var late = false; // Google stops a script after 6 minutes: the mover then asks again, and copied files are skipped
  Object.keys(files).forEach(function (id) {
    if (done[id] || late) return;
    if (JOB && Date.now() - began > 210000) { late = true; return; }
    try {
      var a = files[id], blob = DriveApp.getFileById(id).getBlob();
      send_('file?id=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(a.name || 'file') + '&mime=' + encodeURIComponent(a.mime || a.mimeType || blob.getContentType()), blob.getBytes());
    } catch (e) { missing.push(id + ': ' + e.message); }
  });
  if (late) { note_('MORE'); return; }
  var extra = { meet: conf_('MEET_LINK') || '' }, res = send_('finish', JSON.stringify(extra));
  start.tabs.forEach(function (t) { if (res.counts[t.name] !== counts[t.name]) bad.push(t.name + ': Sheet ' + counts[t.name] + ', Cloudflare ' + res.counts[t.name]); });
  note_(bad.length ? 'NOT EQUAL — ' + bad.join(' | ') : 'All rows match: ' + JSON.stringify(res.counts) + ', files: ' + res.files);
  if (missing.length) note_('Files not copied: ' + missing.join(' | '));
  if (!live) return;
  if (bad.length || missing.length) throw new Error('Not live: fix the differences in the log first.');
  extra.live = true;
  send_('finish', JSON.stringify(extra));
  note_('Cloudflare is LIVE. Copying is now switched off.');
}
/** Apps that run their own Code.gs on Cloudflare: every tab as it is. Dates and times are sent as { $d: 'India time' }. */
function rawCopy_(ss, tz) {
  var counts = {}, bad = [];
  ss.getSheets().forEach(function (sh) {
    if (JOB && JOB.only && !new RegExp(JOB.only).test(sh.getName())) return;
    if (!sh.getLastRow() || !sh.getLastColumn()) return;
    var name = ((JOB && JOB.prefix) || '') + sh.getName(), range = sh.getDataRange(), v = range.getValues(), notes = range.getNotes(), forms = JOB && JOB.formulas ? range.getFormulas() : null, part = [], size = 0, from = 0;
    while (v.length && v[v.length - 1].every(function (x) { return x === ''; })) v.pop();
    var flush = function () { if (part.length) send_('rows', JSON.stringify({ sheet: name, from: from, rows: part })); from += part.length; part = []; size = 0; };
    v.forEach(function (r, i) {
      r = r.map(function (x) { // A bill number such as 1/1403, which Google took for a date: India's clock was different then, so the exact moment goes along.
        if (x instanceof Date && x.getTime() < -2524608000000) return { $d: new Date(x.getTime() + 19800000).toISOString().slice(0, 23).replace('.000', '') };
        return x instanceof Date ? { $d: Utilities.formatDate(x, tz, "yyyy-MM-dd'T'HH:mm:ss.SSS").replace('.000', '') } : x; });
      var n1 = {}, has = false; notes[i].forEach(function (t, c) { if (t) { n1[c] = t; has = true; } });
      var f1 = {}, hasF = false; if (forms) forms[i].forEach(function (t, c) { if (t) { f1[c] = t; hasF = true; } });
      if (has || hasF) { r = { r: r }; if (has) r.n = n1; if (hasF) r.f = f1; } // cell notes and formulas go along
      var n = JSON.stringify(r).length; if (part.length >= 1000 || size + n > 2000000) flush();
      part.push(r); size += n;
    });
    flush(); if (v.length) counts[name] = v.length;
  });
  var res = send_('finish', '{}');
  Object.keys(counts).forEach(function (n) { if (res.counts[n] !== counts[n]) bad.push(n + ': Sheet ' + counts[n] + ', Cloudflare ' + res.counts[n]); });
  note_(bad.length ? 'NOT EQUAL — ' + bad.join(' | ') : 'All rows match: ' + JSON.stringify(res.counts));
}
/** Photos by id, several calls at the same time. Deleted ones are only counted. */
function rawFiles_(ids) {
  var out = { sent: 0, gone: 0, failed: 0 };
  ids.forEach(function (id) {
    var f = null;
    try { f = DriveApp.getFileById(id); if (f.isTrashed()) f = null; } catch (e) { if (!/No item with the given ID|not found/i.test(e.message)) { out.failed++; return; } }
    if (!f) { out.gone++; return; }
    try { var b = f.getBlob(); send_('file?id=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(f.getName()) + '&mime=' + encodeURIComponent(b.getContentType()) + '&at=' + f.getDateCreated().getTime(), b.getBytes()); out.sent++; } catch (e) { out.failed++; }
  });
  return out;
}
function findFiles_(x, out) {
  if (typeof x === 'string' && /^\[\{/.test(x)) x = parse_(x); // a list inside a list (Cash Book edit requests)
  if (!x || typeof x !== 'object') return;
  if (x.fileId) out[x.fileId] = x; else if (x.mimeType && x.id) out[x.id] = x;
  Object.keys(x).forEach(function (k) { findFiles_(x[k], out); });
}
function parse_(s) { try { return JSON.parse(s || 'null'); } catch (e) { return null; } }
function send_(step, payload) {
  var r = UrlFetchApp.fetch(conf_('WORKER_URL') + '/import/' + step, { method: 'post', contentType: 'application/octet-stream', payload: payload, headers: { 'X-Secret': conf_('IMPORT_SECRET') }, muteHttpExceptions: true });
  var out = parse_(r.getContentText());
  if (!out || !out.ok) throw new Error(step.split('?')[0] + ': ' + (out ? out.error : 'the server did not answer (' + r.getResponseCode() + ')'));
  return out.result;
}
/** Settings: script properties, or what the mover (google-mover/Mover.gs) was asked to do. */
var JOB = null, NOTES = [];
function conf_(k) { return JOB ? JOB[k] : PropertiesService.getScriptProperties().getProperty(k); }
function note_(x) { NOTES.push(x); Logger.log(x); }
