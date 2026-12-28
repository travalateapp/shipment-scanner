/* FROM CLOUDFLARE BACK TO GOOGLE SHEETS. The same script for every app.
   A) Nightly copy, to look at and as a backup. Installed with Bridge.gs by .github/workflows/set-up-travalbook-helper.yml and
      turned on by setUpHelper: every night around 2 am all tabs are refreshed. Passwords, logins and phone keys are left
      out. Changing this copy changes nothing in the app.
   B) Going back to the old app: put this file in a NEW Apps Script project of its own (the helper may not touch Drive) with
      the script properties WORKER_URL, BACKUP_SECRET (from the helper's Config.gs), SHEET_ID (the app's ORIGINAL
      spreadsheet) and COPY_BACK = YES. Run copyBackToOldApp. It first saves a full copy of the original spreadsheet. */
function turnOnNightlyCopy() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'nightlyCopy') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('nightlyCopy').timeBased().atHour(2).everyDays(1).create();
  nightlyCopy();
}
/** TravalBook first, then every app in HELPER.APPS, each into its own Sheet. One app that fails does not stop the others. */
function nightlyCopy() {
  var bad = [], apps = (typeof HELPER !== 'undefined' && HELPER.APPS) || {};
  [''].concat(Object.keys(apps)).forEach(function (app) { try { copyOne_(app); } catch (e) { bad.push((app || 'travalbook') + ': ' + e.message); } });
  PropertiesService.getScriptProperties().deleteProperty('MIRROR_inventory'); // once a night Mirror.gs writes everything again, also over what was typed by hand
  if (bad.length) throw new Error(bad.join(' | '));
}
var APP_ = null; // the app being copied; empty = TravalBook
function copyOne_(app) {
  var props = PropertiesService.getScriptProperties(), key = 'BACKUP_ID' + (app ? '_' + app : '');
  APP_ = app ? HELPER.APPS[app] : null;
  if (app && !props.getProperty(key)) props.setProperty(key, SpreadsheetApp.create(APP_.NAME + ' nightly copy (from Cloudflare)').getId());
  var id = props.getProperty(key);
  if (!id || id === props.getProperty('SHEET_ID')) throw new Error('BACKUP_ID must be a separate, new spreadsheet.');
  var ss = SpreadsheetApp.openById(id), log = [];
  get_('tabs').tabs.forEach(function (tab) {
    var rows = all_(tab, false), sh = ss.getSheetByName(tab.name) || ss.insertSheet(tab.name);
    write_(sh, tab, tab.headers, rows);
    log.push(tab.name + ' ' + rows.length);
  });
  APP_ = null;
  Logger.log('Nightly copy done' + (app ? ' (' + app + ')' : '') + ': ' + log.join(', '));
}
function copyBackToOldApp() {
  var props = PropertiesService.getScriptProperties(), id = props.getProperty('SHEET_ID');
  if (props.getProperty('COPY_BACK') !== 'YES') throw new Error('Add the script property COPY_BACK = YES first. This replaces the rows of the original spreadsheet.');
  if (!id || id === props.getProperty('BACKUP_ID')) throw new Error('SHEET_ID must be the original spreadsheet of the app.');
  var info = get_('tabs?full=1'), ss = SpreadsheetApp.openById(id), data = {}, log = [];
  // Everything is fetched before anything is changed.
  info.tabs.forEach(function (tab) { if (ss.getSheetByName(tab.name)) data[tab.name] = all_(tab, true); });
  ['Employees', 'Users'].forEach(function (t) { if (data[t] && !data[t].length) throw new Error('Cloudflare returned no ' + t.toLowerCase() + '. Nothing was changed.'); });
  var missing = bringFiles_(info.tabs, data, props);
  DriveApp.getFileById(id).makeCopy('Before going back — ' + new Date().toISOString().slice(0, 16));
  info.tabs.forEach(function (tab) {
    if (!data[tab.name]) return;
    var sh = ss.getSheetByName(tab.name), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    write_(sh, tab, head, data[tab.name].map(function (r) { return head.map(function (h) { var i = tab.headers.indexOf(h); return i < 0 ? '' : r[i]; }); }));
    log.push(tab.name + ' ' + data[tab.name].length);
  });
  props.deleteProperty('COPY_BACK');
  Logger.log('Copied back: ' + log.join(', '));
  if (missing.length) Logger.log('Files that could not be copied: ' + missing.join(' | '));
  Object.keys(info.info).forEach(function (k) { Logger.log('Now set this script property in the OLD app: ' + k + ' = ' + info.info[k]); });
}
/** Files added on Cloudflare go into a new Drive folder, and the rows then point to the Drive file. */
function bringFiles_(tabs, data, props) {
  var folder = null, missing = [];
  tabs.forEach(function (tab) {
    (tab.files || []).forEach(function (h) {
      var i = tab.headers.indexOf(h);
      (data[tab.name] || []).forEach(function (r) {
        var x = parse_(r[i]), changed = false;
        x = each_(x, function (a, k) {
          var fid = a[k], mime = a.mime || a.mimeType;
          if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/.test(fid)) return; // was in Drive already
          var known = props.getProperty('file_' + fid);
          if (!known) {
            var res = UrlFetchApp.fetch(setting_('WORKER_URL') + '/backup/file?id=' + fid, { headers: { 'X-Secret': setting_('BACKUP_SECRET') }, muteHttpExceptions: true });
            if (/^application\/json/.test(res.getHeaders()['Content-Type'] || '') && mime !== 'application/json') { missing.push(a.name || fid); return; }
            folder = folder || DriveApp.createFolder('App files from Cloudflare');
            known = folder.createFile(Utilities.newBlob(res.getContent(), mime || 'application/octet-stream', a.name || 'file')).getId();
            props.setProperty('file_' + fid, known); // a second run does not make it again
          }
          a[k] = known; changed = true;
        });
        if (changed) r[i] = JSON.stringify(x);
      });
    });
  });
  return missing;
}
/** Every file mentioned in x, also inside a list written as text (Cash Book edit requests). Gives x back. */
function each_(x, fn) {
  if (typeof x === 'string' && /^\[\{/.test(x)) { var inner = parse_(x); return inner ? JSON.stringify(each_(inner, fn)) : x; }
  if (!x || typeof x !== 'object') return x;
  if (x.fileId) fn(x, 'fileId'); else if (x.mimeType && x.id) fn(x, 'id');
  Object.keys(x).forEach(function (k) { x[k] = each_(x[k], fn); });
  return x;
}
function all_(tab, full) {
  var rows = [], after = 0;
  while (after !== null) { var p = get_('rows?tab=' + tab.name + '&after=' + after + (full ? '&full=1' : '')); rows = rows.concat(p.rows); after = p.next; }
  return rows;
}
/** Text columns stay text: a message like "=5+5" or "0012" is never turned into a formula or a number. */
function write_(sh, tab, head, rows) {
  var need = rows.length + 1;
  if (sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
  if (sh.getMaxColumns() < head.length) sh.insertColumnsAfter(sh.getMaxColumns(), head.length - sh.getMaxColumns());
  head.forEach(function (h, i) { if (tab.numbers.indexOf(h) < 0 && tab.flags.indexOf(h) < 0) sh.getRange(2, i + 1, Math.max(1, sh.getMaxRows() - 1), 1).setNumberFormat('@'); });
  var safe = rows.map(function (r) { return r.map(function (x) { return typeof x === 'string' && /^[=+\-@']/.test(x) ? "'" + x : x; }); });
  sh.getRange(1, 1, 1, head.length).setValues([head]);
  if (safe.length) sh.getRange(2, 1, safe.length, head.length).setValues(safe);
  var left = sh.getLastRow() - need; // rows of the previous copy
  if (left > 0) sh.getRange(need + 1, 1, left, sh.getLastColumn()).clearContent();
}
function parse_(s) { try { return JSON.parse(s || 'null'); } catch (e) { return null; } }
function get_(path) {
  var props = PropertiesService.getScriptProperties();
  var r = UrlFetchApp.fetch(setting_('WORKER_URL') + '/backup/' + path, { headers: { 'X-Secret': setting_('BACKUP_SECRET') }, muteHttpExceptions: true });
  var out = parse_(r.getContentText());
  if (!out || !out.ok) throw new Error(path.split('?')[0] + ': ' + (out ? out.error : 'the server did not answer (' + r.getResponseCode() + ')'));
  return out.result;
}
function setting_(k) { return (typeof APP_ !== 'undefined' && APP_ && APP_[k]) || (typeof HELPER !== 'undefined' && HELPER[k]) || PropertiesService.getScriptProperties().getProperty(k); }
