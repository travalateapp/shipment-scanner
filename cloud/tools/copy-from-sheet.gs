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
  var props = PropertiesService.getScriptProperties(), ss = SpreadsheetApp.openById(props.getProperty('SHEET_ID')), tz = ss.getSpreadsheetTimeZone();
  var counts = {}, files = {}, done = {}, missing = [], bad = [], start = send_('start', '{}');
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
        if (x instanceof Date) x = tab.dates.indexOf(h) >= 0 ? Utilities.formatDate(x, tz, 'yyyy-MM-dd') : tab.times.indexOf(h) >= 0 ? Utilities.formatDate(x, tz, "yyyy-MM-dd'T'HH:mm") : x.toISOString();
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
  Object.keys(files).forEach(function (id) {
    if (done[id]) return;
    try {
      var a = files[id], blob = DriveApp.getFileById(id).getBlob();
      send_('file?id=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(a.name || 'file') + '&mime=' + encodeURIComponent(a.mime || blob.getContentType()), blob.getBytes());
    } catch (e) { missing.push(id + ': ' + e.message); }
  });
  var extra = { meet: props.getProperty('MEET_LINK') || '' }, res = send_('finish', JSON.stringify(extra));
  start.tabs.forEach(function (t) { if (res.counts[t.name] !== counts[t.name]) bad.push(t.name + ': Sheet ' + counts[t.name] + ', Cloudflare ' + res.counts[t.name]); });
  Logger.log(bad.length ? 'NOT EQUAL — ' + bad.join(' | ') : 'All rows match: ' + JSON.stringify(res.counts) + ', files: ' + res.files);
  if (missing.length) Logger.log('Files not copied: ' + missing.join(' | '));
  if (!live) return;
  if (bad.length || missing.length) throw new Error('Not live: fix the differences in the log first.');
  extra.live = true;
  send_('finish', JSON.stringify(extra));
  Logger.log('Cloudflare is LIVE. Copying is now switched off.');
}
function findFiles_(x, out) {
  if (!x || typeof x !== 'object') return;
  if (x.fileId) out[x.fileId] = x;
  Object.keys(x).forEach(function (k) { findFiles_(x[k], out); });
}
function parse_(s) { try { return JSON.parse(s || 'null'); } catch (e) { return null; } }
function send_(step, payload) {
  var props = PropertiesService.getScriptProperties();
  var r = UrlFetchApp.fetch(props.getProperty('WORKER_URL') + '/import/' + step, { method: 'post', contentType: 'application/octet-stream', payload: payload, headers: { 'X-Secret': props.getProperty('IMPORT_SECRET') }, muteHttpExceptions: true });
  var out = parse_(r.getContentText());
  if (!out || !out.ok) throw new Error(step.split('?')[0] + ': ' + (out ? out.error : 'the server did not answer (' + r.getResponseCode() + ')'));
  return out.result;
}
