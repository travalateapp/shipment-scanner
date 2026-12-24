/* Google bridge: a NEW, separate Apps Script project (not the TravalBook one). It does the two things a Cloudflare
   Worker cannot do itself: send the password-reset emails, and read and change the "Travalate Maintenance" Sheet that
   the apps still on Google follow. It can do nothing else.
   1. script.google.com (signed in as pramiltravalate@gmail.com) → New project → paste this.
   2. Project settings → Script properties → add
        BRIDGE_SECRET   a long random text
        MAINT_SHEET_ID  the ID of the "Travalate Maintenance" Sheet (the long part of its link)
   3. Run testBridge once and allow the permissions. The log must show the switch as it is now.
   4. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone. Copy the /exec link.
   5. GitHub secrets: TRAVALBOOK_BRIDGE_URL (the link) and TRAVALBOOK_BRIDGE_SECRET (the same text), then run the install again. */
function doPost(e) {
  var out = { ok: false };
  try {
    var p = JSON.parse(e.postData.contents), secret = PropertiesService.getScriptProperties().getProperty('BRIDGE_SECRET');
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
  var sh = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('MAINT_SHEET_ID')).getSheets()[0];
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
function testBridge() { MailApp.getRemainingDailyQuota(); Logger.log(JSON.stringify(bridge_({ do: 'maintenance' }))); }
