/* RUN THIS ONCE: choose setUpHelper at the top, press Run and allow the permissions. Running it again does no harm. */
function setUpHelper() {
  var props = PropertiesService.getScriptProperties();
  Logger.log('Maintenance Mode is ' + (bridge_({ do: 'maintenance' }).on ? 'ON' : 'OFF') + ' (only read, not changed).');
  Logger.log('Emails that can still be sent today: ' + MailApp.getRemainingDailyQuota());
  if (!props.getProperty('BACKUP_ID')) props.setProperty('BACKUP_ID', SpreadsheetApp.create('TravalBook nightly copy (from Cloudflare)').getId());
  turnOnNightlyCopy();
  Logger.log('ALL DONE. The copy is here: https://docs.google.com/spreadsheets/d/' + props.getProperty('BACKUP_ID'));
}
