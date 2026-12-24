// Runs the real tools/google-bridge.gs with a stand-in maintenance Sheet and mailbox.
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
export function googleBridge(secret) {
  const d = [['Maintenance mode', 'OFF', '', ''], ['Changed', '', '', ''], ['Picture', '', '', '']], mails = [];
  const range = (r, c, h = 1, w = 1) => ({ getValue: () => d[r - 1][c - 1], getValues: () => Array.from({ length: h }, (_, i) => d[r - 1 + i].slice(c - 1, c - 1 + w)),
    setValues: v => { if (v.length !== h || v.some(x => x.length !== w || x.some(y => String(y).length > 50000))) throw new Error('size'); v.forEach((x, i) => x.forEach((y, j) => { d[r - 1 + i][c - 1 + j] = y; })); } });
  const g = { SpreadsheetApp: { openById: id => { if (id !== 'SHEET') throw new Error('no'); return { getSheets: () => [{ getRange: range }] }; }, flush() {} }, MailApp: { sendEmail: m => mails.push(m), getRemainingDailyQuota: () => 100 }, Logger: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => ({ BRIDGE_SECRET: secret, MAINT_SHEET_ID: 'SHEET' })[k] ?? null }) }, Utilities: { formatDate: () => '2026-12-24 10:00' },
    ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => t }) } };
  vm.createContext(g); vm.runInContext(readFileSync(new URL('../tools/google-bridge.gs', import.meta.url), 'utf8'), g);
  return { d, mails, down: false, answer: text => g.doPost({ postData: { contents: text } }) };
}
