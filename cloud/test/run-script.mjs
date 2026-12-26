// Runs one of tools/*.gs against stand-in spreadsheets and a real local Worker. Apps Script waits for each web request;
// Node cannot, so the script is run again from the start with the answers so far until it needs no new one.
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { formatDate as fmt } from '../shared/gas/engine.js';
const bytes = p => (typeof p === 'string' ? p : Buffer.from(Array.from(p, x => x & 255)));
class Sheet {
  constructor(d, name) { this.d = d; this.name = name; } getName() { return this.name; }
  getLastRow() { return this.d.length; } getLastColumn() { return Math.max(0, ...this.d.map(r => r.length)); } getMaxRows() { return 1000; } getMaxColumns() { return 26; } insertRowsAfter() {} insertColumnsAfter() {}
  getDataRange() { return this.getRange(1, 1, this.d.length, this.getLastColumn()); }
  getRange(r, c, h = 1, w = 1) {
    if (typeof r === 'string') { const m = /^([A-Z])(\d+):([A-Z])(\d+)$/.exec(r), k = x => x.charCodeAt(0) - 64; r = +m[2]; c = k(m[1]); h = +m[4] - r + 1; w = k(m[3]) - c + 1; }
    const s = this, each = f => { for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) f(i, j); };
    return { setNumberFormat() {}, getValue: () => (s.d[r - 1] || [])[c - 1] ?? '', getFormulas: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => ((s.forms || {})[r - 1 + i] || {})[c - 1 + j] || '')), getNotes: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => ((s.notes || {})[r - 1 + i] || {})[c - 1 + j] || '')), getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => (s.d[r - 1 + i] || [])[c - 1 + j] ?? '')),
      setValues(v) { if (v.length !== h || v.some(x => x.length !== w)) throw new Error('size'); each((i, j) => { while (s.d.length < r + i) s.d.push([]); const x = v[i][j]; s.d[r - 1 + i][c - 1 + j] = typeof x === 'string' && x[0] === "'" ? x.slice(1) : typeof x === 'string' && x[0] === '=' ? '#FORMULA' : x; }); },
      clearContent() { each((i, j) => { if (s.d[r - 1 + i]) s.d[r - 1 + i][c - 1 + j] = ''; }); while (s.d.length && s.d.at(-1).every(x => x === '' || x === undefined)) s.d.pop(); } };
  }
}
export async function runScript(file, fn, { props, books, http, log = [], driveFile, newFile, extra = {} }) {
  const answers = [], code = readFileSync(file, 'utf8'), made = [];
  for (;;) {
    let i = 0, want = null, copies = 0; log.length = 0; made.length = 0;
    const P = { ...props }, work = {}; // sheet changes are only kept from the last, complete run
    for (const [b, tabs] of Object.entries(books)) work[b] = Object.fromEntries(Object.entries(tabs).map(([n, s]) => [n, Object.assign(new Sheet(s.d.map(r => r.slice()), n), { notes: s.notes, forms: s.forms })]));
    const book = id => ({ getName: () => (/^SANDBOX/.test(id) ? 'TEST COPY' : 'x'), getId: () => id, getSpreadsheetTimeZone: () => 'Asia/Kolkata', getSheets: () => Object.values(work[id]), getSheetByName: n => work[id][n] || null, insertSheet: n => (work[id][n] = new Sheet([])) });
    const g = { Date,
      PropertiesService: { getScriptProperties: () => ({ getProperty: k => P[k] ?? null, setProperty: (k, v) => { P[k] = v; }, deleteProperty: k => { delete P[k]; } }) }, Logger: { log: x => log.push(x) },
      Utilities: { formatDate: (d, tz, f) => { const s = new Date(d.getTime() + 198e5).toISOString(); return f === 'HH:mm' ? s.slice(11, 16) : f === 'yyyy-MM-dd' ? s.slice(0, 10) : f === "yyyy-MM-dd'T'HH:mm:ss.SSS" ? s.slice(0, 23) : /^yyyy-MM-dd.*mm$/.test(f) ? s.slice(0, 16).replace('T', /T/.test(f) ? 'T' : ' ') : fmt(d, tz, f); }, computeDigest: (_, x) => Array.from(createHash('sha256').update(String(x)).digest(), y => (y > 127 ? y - 256 : y)), base64Encode: b => Buffer.from(b.map(y => y & 255)).toString('base64'), DigestAlgorithm: {}, Charset: {}, newBlob: b => b }, SpreadsheetApp: { openById: book, create: n => { const id = 'new ' + n; work[id] = {}; return book(id); } },
      DriveApp: { getFileById: id => (books[id] ? { makeCopy: () => { copies++; } } : driveFile(id)), createFolder: () => ({ createFile: b => ({ getId: () => { made.push(b); return 'NEWFILE' + (made.length - 1); } }) }) },
      UrlFetchApp: { fetch: (url, o) => { if (i < answers.length) { const a = answers[i++]; return { getContentText: () => a.text(), getContent: () => a.body, getHeaders: () => ({ 'Content-Type': a.type }), getResponseCode: () => 200 }; } want = want || { url, o }; throw new Error('WAIT'); } },
    };
    Object.assign(g, extra); vm.createContext(g); vm.runInContext(code, g);
    try { vm.runInContext(fn + '()', g); } catch (e) { if (!want) throw e; }
    if (want) {
      const r = await http(want.url.replace(/^https?:\/\/[\w.-]+/, ''), { method: want.o.method || 'GET', headers: want.o.headers, ...(want.o.payload !== undefined ? { body: bytes(want.o.payload) } : {}) }), body = Buffer.from(await r.arrayBuffer());
      answers.push({ body, text: () => body.toString(), type: r.headers.get('Content-Type') || '' });
      continue;
    }
    const ids = made.map(b => newFile(b)); // now the files are really made, and the rows point to them
    for (const [b, tabs] of Object.entries(work)) for (const [n, s] of Object.entries(tabs)) {
      const d = s.d.map(r => r.map(x => (typeof x === 'string' ? x.replace(/NEWFILE(\d+)/g, (_, k) => ids[k]) : x)));
      if (!books[b]) books[b] = {};
      if (books[b][n]) books[b][n].d = d; else books[b][n] = new Sheet(d);
    }
    Object.assign(props, P); // script properties stay
    return { copies };
  }
}
