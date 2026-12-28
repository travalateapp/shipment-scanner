/* Google bridge: the two things a Cloudflare Worker cannot do itself: send the password-reset emails, and read and change
   the "Travalate Maintenance" Sheet that the apps still on Google follow. It can do nothing else, and only for a caller
   that knows BRIDGE_SECRET. Installed by .github/workflows/set-up-travalbook-helper.yml together with Backup.gs. */
function doPost(e) {
  var out = { ok: false };
  try {
    var p = JSON.parse(e.postData.contents), secret = setting_('BRIDGE_SECRET');
    if (secret && secret.length >= 20 && p.secret === secret) out = bridge_(p);
  } catch (err) { /* answers ok: false */ }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function bridge_(p) {
  if (p.do === 'mail') {
    if (!/^TravalBook — password reset code \d{6}$/.test(p.subject)) return { ok: false };
    MailApp.sendEmail({ to: String(p.to), subject: p.subject, body: String(p.body).slice(0, 2000), name: 'TravalBook' });
    return { ok: true };
  }
  if (p.do === 'pdf') { // payslips of the Attendance app: Google turns the page into a PDF, nothing is kept
    if (typeof p.html !== 'string' || p.html.length > 500000) return { ok: false };
    return { ok: true, pdf: Utilities.base64Encode(Utilities.newBlob(p.html, 'text/html', 'payslip.html').getAs('application/pdf').getBytes()) };
  }
  if (p.do === 'report') { // the Inventory's weekly report, to the two people it has always gone to
    if (!/^Weekly (Sales|Received) Report \([^\r\n]{5,40}\)/.test(p.subject) || !/^(pramiltravalate|venu\.sethi)@gmail\.com(,(pramiltravalate|venu\.sethi)@gmail\.com)?$/.test(p.to)) return { ok: false };
    MailApp.sendEmail({ to: p.to, subject: p.subject, htmlBody: String(p.html).slice(0, 200000), name: 'Travalate Inventory' });
    return { ok: true };
  }
  if (p.do === 'copyNow') { if (!HELPER.APPS || !HELPER.APPS[p.app]) return { ok: false }; copyOne_(p.app); return { ok: true }; }
  if (p.do === 'mirrorOn') { if (!HELPER.APPS || !HELPER.APPS.inventory || !HELPER.APPS.inventory.SHEET) return { ok: false }; return { ok: true, done: mirrorOn_() }; } // Mirror.gs
  var sh = SpreadsheetApp.openById(setting_('MAINT_SHEET_ID')).getSheets()[0];
  if (p.do === 'setMaintenance') {
    sh.getRange(1, 1, 2, 2).setValues([['Maintenance mode', p.on === true ? 'ON' : 'OFF'], ['Changed', Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm')]]);
    SpreadsheetApp.flush();
  } else if (p.do === 'setPicture') {
    // A cell holds 50,000 characters: up to 3 cells, each starting with ~ so the Sheet never reads it as a formula.
    var v = String(p.picture || '');
    if (v && (v.length > 95000 || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(v))) return { ok: false };
    sh.getRange(3, 1, 1, 4).setValues([['Picture'].concat([0, 1, 2].map(function (i) { var x = v.slice(i * 40000, (i + 1) * 40000); return x ? '~' + x : ''; }))]);
    SpreadsheetApp.flush();
    return { ok: true };
  } else if (p.do !== 'maintenance') return { ok: false };
  var out = { ok: true, on: /^(on|yes|true|1)$/i.test(String(sh.getRange(1, 2).getValue()).trim()) };
  if (p.picture === true) out.picture = sh.getRange(3, 2, 1, 3).getValues()[0].map(function (x) { return String(x).replace(/^~/, ''); }).join('');
  return out;
}
/** Set by the workflow (Config.gs), or by hand as a script property. */
function setting_(k) { return (typeof APP_ !== 'undefined' && APP_ && APP_[k]) || (typeof HELPER !== 'undefined' && HELPER[k]) || PropertiesService.getScriptProperties().getProperty(k); }
