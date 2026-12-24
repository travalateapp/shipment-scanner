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
function doPost(e) {
  var out = { ok: false }, lock = LockService.getScriptLock(), mine = false;
  try {
    var p = JSON.parse(e.postData.contents);
    if (!(MOVER.SECRET.length >= 20 && p.secret === MOVER.SECRET)) throw new Error('Not allowed.');
    if (!(mine = lock.tryLock(1000))) throw new Error('BUSY');
    if (p.do === 'ready') { ready_(); out = { ok: true }; }
    if (p.do === 'copy') {
      if (!/^https:\/\/[a-z-]+\.travalate\.workers\.dev$/.test(p.WORKER_URL)) throw new Error('Unknown server.');
      JOB = p; copy_(p.live === true);
      out = { ok: true, notes: NOTES };
    }
  } catch (err) { out = { ok: false, error: String((err && err.message) || err), notes: NOTES }; }
  if (mine) lock.releaseLock();
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
