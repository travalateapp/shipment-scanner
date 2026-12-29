// Runs the real Code.gs in Node with stand-ins for Google's services (in memory).
import vm from 'node:vm';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
export function oldBackend(codePath, drive = '') {
  const sheets = {}, props = {}, cache = new Map(), files = new Map(), fetches = [];
  const cell = v => (typeof v === 'string' && v[0] === "'" ? v.slice(1) : v === undefined || v === null ? '' : v);
  class Sheet {
    constructor() { this.d = []; }
    appendRow(r) { this.d.push(r.map(cell)); } setFrozenRows() {} getMaxRows() { return 1000; }
    getLastRow() { return this.d.length; } getLastColumn() { return Math.max(0, ...this.d.map(r => r.length)); } deleteRow(n) { this.d.splice(n - 1, 1); }
    getDataRange() { return this.getRange(1, 1, this.d.length, this.getLastColumn()); }
    getRange(r, c, h = 1, w = 1) {
      const s = this;
      return { getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (s.d[r - 1 + i] || [])[c - 1 + j] ?? '')), getValue() { return this.getValues()[0][0]; },
        setValues: v => v.forEach((x, i) => x.forEach((y, j) => { const row = s.d[r - 1 + i]; while (row.length < c + j) row.push(''); row[c - 1 + j] = cell(y); })), setValue(v) { this.setValues([[v]]); }, setNumberFormat() {}, setFontWeight() {}, getRow: () => r,
        createTextFinder: t => ({ matchEntireCell: () => ({ findNext: () => { const i = s.d.findIndex(x => String(x[c - 1]) === t); return i < 0 ? null : { getRow: () => i + 1 }; } }) }) };
    }
  }
  const maint = new Sheet(); maint.d = [['Maintenance mode', 'OFF', '', ''], ['Changed', '', '', ''], ['Picture', '', '', '']];
  const signed = b => Array.from(b, x => (x > 127 ? x - 256 : x)), P = { getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; }, setProperties: o => Object.assign(props, o) };
  const C = { get: k => (cache.has(k) ? cache.get(k) : null), put: (k, v) => cache.set(k, String(v)), remove: k => cache.delete(k), removeAll: a => a.forEach(k => cache.delete(k)) };
  const file = (id, b) => ({ getId: () => id, getName: () => b.name || 'file', setDescription() {}, getParents: () => { let n = 1; return { hasNext: () => n-- > 0, next: () => ({ getId: () => 'folder' }) }; }, getBlob: () => ({ getBytes: () => b.bytes || b, getContentType: () => b.mime || '' }), setTrashed: () => files.delete(id) });
  props.chat_folder = "folder";
  const g = {
    console, Date, SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = new Sheet()) }), openById: () => ({ getSheets: () => [maint] }), flush() {} },
    PropertiesService: { getScriptProperties: () => P }, CacheService: { getScriptCache: () => C }, LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' }, MailApp: { sendEmail: m => fetches.push({ mail: m }) }, ScriptApp: { getService: () => ({ getUrl: () => '' }) },
    DriveApp: { createFolder: () => g.DriveApp.getFolderById(), getRootFolder: () => ({ createFolder: () => ({ getId: () => 'folder' }) }), getFolderById: () => ({ getId: () => 'folder', createFile: b => { const id = drive + randomUUID(); files.set(id, b); return file(id, b); } }), getFileById: id => { if (!files.has(id)) throw new Error('gone'); return file(id, files.get(id)); } },
    UrlFetchApp: { fetch: (url, o) => { const body = JSON.parse(o.payload); fetches.push({ url, body }); return { getContentText: () => JSON.stringify(production(body)), getResponseCode: () => 200 }; } },
    ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => t }) },
    Utilities: { DigestAlgorithm: {}, getUuid: () => randomUUID(), computeDigest: (_, s) => signed(createHash('sha256').update(s).digest()), base64Decode: s => signed(Buffer.from(s, 'base64')), base64Encode: b => Buffer.from(b.map(x => x & 255)).toString('base64'), newBlob: (b, mime, name) => (mime ? { bytes: b, mime, name } : b),
      formatDate: (d, tz, f) => { const p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(d).forEach(x => { p[x.type] = x.value; }); if (f === 'HH:mm') return new Date(d.getTime() + 198e5).toISOString().slice(11, 16); return f === 'H' ? String(Number(p.hour)) : `${p.year}-${p.month}-${p.day}`; } },
  };
  vm.createContext(g);
  vm.runInContext(readFileSync(codePath, 'utf8').replace('function flushPush_() {', 'function flushPush_() { __push(PUSH_QUEUE_);'), g);
  const pushes = []; g.__push = q => pushes.push(...JSON.parse(JSON.stringify(q)));
  return { call: req => JSON.parse(vm.runInContext('doPost', g)({ postData: { contents: JSON.stringify(req) } })), pushes, maint, sheets, props, cache, fetches, run: s => vm.runInContext(s, g) };
}
const ORDERS = [{ id: 'FO-2', sku: 'BELT-01', qty: 300, date: '2026-12-20', poNo: '103', status: 'OPEN', vendor: 'Sharma Bags', due: '2026-12-27', received: 120, note: 'Black zip' }, { id: 'FO-1', sku: 'BELT-01', qty: 100, date: '2026-11-02', poNo: '', status: 'RECEIVED' }];
export function production(b) {
  if (b.action === 'inventorySkus') return { ok: true, result: { skus: ['BELT-01', 'KIT-02', 'TRAVEL BAG 3'] } };
  if (b.action === 'vendorOrders') return { ok: true, result: { orders: ORDERS.filter(o => o.sku === String(b.sku).toUpperCase()) } };
  return b.action === 'skus' ? { ok: true, result: { skus: ['BELT-01', 'KIT-02'] } } : { ok: true, result: { added: b.lines.map((l, i) => ({ item: l.sku, qty: l.qty, id: 'C' + i })) } };
}
