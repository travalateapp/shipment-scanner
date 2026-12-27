// Runs an app's own Code.gs on Cloudflare, unchanged. This file is the stand-in for the Google services it uses: tabs, script
// properties, script cache, Drive files, dates. It lives inside a Durable Object: one place with its own database, where requests
// are handled one after the other, so two people can never overwrite each other (what LockService did on Google).
// Tabs are kept in the database in pieces of 50 rows and in memory while the app is in use. After every request all changes
// are saved together, or not at all.
import { createHash, createHmac, createSign } from 'node:crypto';
import { IstDate } from './ist-date.js';

const PART = 600000 /* a value in the database may not be longer than 2 MB */, TZ = 330 * 60000, p2 = n => String(n).padStart(2, '0');
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Utilities.formatDate, India time. */
export function formatDate(d, tz, f) {
  if (!(d instanceof Date) || isNaN(d)) throw new Error('formatDate: not a date');
  const x = new Date(d.getTime() + TZ), Y = x.getUTCFullYear(), M = x.getUTCMonth(), D = x.getUTCDate(), h = x.getUTCHours(), m = x.getUTCMinutes(), s = x.getUTCSeconds(), w = x.getUTCDay();
  return f.replace(/'([^']*)'|yyyy|yy|MMMM|MMM|MM|M|dd|d|HH|H|hh|h|mm|ss|a|EEEE|EEE|E|[A-Za-z]/g, (t, q) => {
    if (q !== undefined) return q || "'";
    switch (t) {
      case 'yyyy': return String(Y).padStart(4, '0'); case 'yy': return p2(Y % 100); case 'MMMM': return MON[M]; case 'MMM': return MON[M].slice(0, 3); case 'MM': return p2(M + 1); case 'M': return String(M + 1);
      case 'dd': return p2(D); case 'd': return String(D); case 'HH': return p2(h); case 'H': return String(h); case 'hh': return p2(h % 12 || 12); case 'h': return String(h % 12 || 12); case 'mm': return p2(m); case 'ss': return p2(s);
      case 'a': return h < 12 ? 'AM' : 'PM'; case 'EEEE': return DAY[w]; case 'EEE': case 'E': return DAY[w].slice(0, 3);
    }
    throw new Error('formatDate: ' + t + ' is not known here');
  });
}
/* Cells that Google keeps as a date or a time are saved as {"$d": "2026-12-24T09:30:00"} (India time) and given back as a Date. */
const fromIst = t => new Date(Date.parse(t + 'Z') - TZ), toIst = d => new Date(d.getTime() + TZ).toISOString().slice(0, 23).replace('.000', '');
export const pack = v => (v instanceof Date ? { $d: toIst(v) } : v), unpack = v => (v && typeof v === 'object' && v.$d ? fromIst(v.$d) : v);
/* A row is a list of cells; cell notes hang on it as row.notes = { column: text }, formulas as row.forms = { column: '=…' } (the cell itself holds
   the result; formulas are only kept and copied, never worked out here). In the database such a row is { r: cells, n: notes, f: formulas }. */
export const packRow = r => (r.notes || r.forms ? { r: Array.from(r, pack), ...(r.notes ? { n: r.notes } : {}), ...(r.forms ? { f: r.forms } : {}) } : r.map(pack));
export const unpackRow = x => { if (Array.isArray(x)) return x.map(unpack); const r = x.r.map(unpack); if (x.n) r.notes = x.n; if (x.f) r.forms = x.f; return r; };
const slide = (o, from, by) => { if (!o) return o; const out = {}; for (const [k, v] of Object.entries(o)) { const c = Number(k); if (by < 0 && c >= from && c < from - by) continue; out[c >= from ? c + by : c] = v; } return Object.keys(out).length ? out : undefined; };
const slideRow = (r, from, by) => { for (const k of ['notes', 'forms']) if (r[k]) { const o = slide(r[k], from, by); if (o) r[k] = o; else delete r[k]; } };
const copyRow = r => { const n = r.slice(); if (r.notes) n.notes = { ...r.notes }; if (r.forms) n.forms = { ...r.forms }; return n; };
const same = (a, b) => a === b || (a instanceof Date && b instanceof Date && a.getTime() === b.getTime());
const clean = v => (v === null || v === undefined ? '' : typeof v === 'string' ? (v[0] === "'" ? v.slice(1) : v) : typeof v === 'number' || typeof v === 'boolean' || v instanceof Date ? v : String(v));
const blank = r => !r || r.every(x => x === '' || x === undefined);
export function shown(v) { // the text a cell shows
  if (!(v instanceof Date)) return typeof v === 'boolean' ? String(v).toUpperCase() : String(v ?? '');
  const t = toIst(v).slice(0, 19); return v.getUTCFullYear() < 1900 ? t.slice(11, 16) : t.slice(11) === '00:00:00' ? t.slice(0, 10) : t.replace('T', ' ');
}
const col = s => [...s].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);

export class Tab {
  constructor(eng, name, pos) { this.eng = eng; this.name = name; this.pos = pos; this.size = eng.opts.wide && eng.opts.wide.test(name) ? 10 : 50; this.list = null; this.dirty = new Set(); this.pieces = 0; this.end = null; }
  get rows() {
    if (!this.list) {
      this.list = []; this.pieces = 0;
      for (const r of this.eng.sql.exec('SELECT v FROM pieces WHERE tab = ? ORDER BY i', this.name)) { const v = r.v[0] === '~' ? [...this.eng.sql.exec('SELECT v FROM parts WHERE tab = ? AND i = ? ORDER BY n', this.name, this.pieces)].map(p => p.v).join('') : r.v; this.pieces++; for (const x of JSON.parse(v)) this.list.push(unpackRow(x)); }
    }
    return this.list;
  }
  touch(i, on) { this.end = null; const a = Math.floor(i / this.size); if (on) for (let k = a; k <= Math.floor(this.rows.length / this.size); k++) this.dirty.add(k); else this.dirty.add(a); this.eng.changed.add(this); }
  row(i) { const l = this.rows; while (l.length <= i) { this.touch(l.length); l.push([]); } return l[i]; }
  save() {
    const l = this.rows, n = Math.ceil(l.length / this.size), z = this.size, sql = this.eng.sql;
    for (const k of this.dirty) if (k < n) {
      const v = JSON.stringify(l.slice(k * z, (k + 1) * z).map(packRow)), long = v.length > PART; if (this.eng.opts.wide) sql.exec('DELETE FROM parts WHERE tab = ? AND i = ?', this.name, k);
      if (long && !this.eng.opts.wide) throw new Error('Too much in one place of ' + this.name); if (long) for (let i = 0; i * PART < v.length; i++) sql.exec('INSERT INTO parts (tab, i, n, v) VALUES (?, ?, ?, ?)', this.name, k, i, v.slice(i * PART, (i + 1) * PART));
      sql.exec('INSERT OR REPLACE INTO pieces (tab, i, v) VALUES (?, ?, ?)', this.name, k, long ? '~' : v);
    }
    if (this.pieces > n) { sql.exec('DELETE FROM pieces WHERE tab = ? AND i >= ?', this.name, n); if (this.eng.opts.wide) sql.exec('DELETE FROM parts WHERE tab = ? AND i >= ?', this.name, n); }
    this.pieces = n; this.dirty.clear();
  }
  // ---- what Code.gs sees
  getName() { return this.name; } getSheetName() { return this.name; } getParent() { return this.eng.book; }
  getLastRow() { if (this.end === null) { let n = this.rows.length; while (n && blank(this.rows[n - 1])) n--; this.end = n; } return this.end; }
  getLastColumn() { let w = 0; for (const r of this.rows) for (let i = r.length; i > w; i--) if (r[i - 1] !== '' && r[i - 1] !== undefined) { w = i; break; } return w; }
  getMaxRows() { return this.rows.length + 1000; } getMaxColumns() { return Math.max(26, this.getLastColumn()); }
  getDataRange() { return this.getRange(1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  appendRow(r) { const i = this.getLastRow(); this.row(i); this.rows[i] = r.map(clean); this.touch(i); return this; }
  deleteRow(n) { if (n < 1 || n > this.getMaxRows()) throw new Error('Those rows are out of bounds.'); if (n <= this.rows.length) { this.touch(n - 1, true); this.rows.splice(n - 1, 1); } return this; }
  deleteRows(n, k) { for (let i = 0; i < k; i++) this.deleteRow(n); return this; }
  insertColumnAfter(c) { this.rows.forEach(r => { if (r.length > c) r.splice(c, 0, ''); slideRow(r, c, 1); }); this.touch(0, true); return this; }
  insertColumnBefore(c) { return this.insertColumnAfter(c - 1); } insertColumnsAfter(c, k) { for (let i = 0; i < k; i++) this.insertColumnAfter(c); return this; }
  deleteColumn(c) { this.rows.forEach(r => { if (r.length >= c) r.splice(c - 1, 1); slideRow(r, c - 1, -1); }); this.touch(0, true); return this; }
  insertRowsAfter(n, k) { if (n < this.rows.length) { this.touch(n, true); this.rows.splice(n, 0, ...Array.from({ length: k }, () => [])); this.touch(n, true); } return this; }
  insertRowAfter(n) { return this.insertRowsAfter(n, 1); } insertRowBefore(n) { return this.insertRowsAfter(n - 1, 1); }
  moveRows(range, to) { const from = range.r, k = range.h; this.row(from + k - 1); const cut = this.rows.splice(from, k); let at = to - 1; if (at > from) at -= k; while (this.rows.length < at) this.rows.push([]); this.rows.splice(at, 0, ...cut); this.touch(0, true); }
  clear() { return this.clearContents(); } getColumnWidth() { return 100; } getIndex() { return this.eng.book.getSheets().indexOf(this) + 1; }
  copyTo() { let n = 'Copy of ' + this.name; while (this.eng.tabs.has(n)) n += ' '; const t = this.eng.addTab(n); t.list = this.rows.map(copyRow); t.touch(0, true); return t; }
  setName(n) { if (this.eng.tabs.has(n)) throw new Error('A sheet with that name already exists.'); this.eng.rename(this, n); return this; }
  clearContents() { return this.getDataRange().clearContent() && this; } clearFormats() { return this; } setFrozenColumns() { return this; }
  protect() { const p = { getEditors: () => [] }; for (const k of ['setDescription', 'removeEditors', 'addEditor', 'setWarningOnly', 'remove']) p[k] = () => p; return p; } getProtections() { return []; }
  getRangeList(list) { const all = list.map(a => this.getRange(a)), o = {}; for (const k of ['setBackground', 'clearContent', 'setValue']) o[k] = (...a) => { all.forEach(r => r[k](...a)); return o; }; return o; }
  setFrozenRows() { return this; } setColumnWidth() { return this; } hideSheet() { return this; } isSheetHidden() { return false; }
  getRange(r, c, h = 1, w = 1) {
    if (typeof r === 'string') {
      const m = /^([A-Z]+)(\d*)(?::([A-Z]+)(\d*))?$/.exec(r); if (!m) throw new Error('Range not found: ' + r);
      c = col(m[1]); r = Number(m[2]) || 1; w = m[3] ? col(m[3]) - c + 1 : 1; h = !m[3] ? 1 : m[4] ? Number(m[4]) - r + 1 : this.getMaxRows() - r + 1; if (h < 1) { r += h - 1; h = 2 - h; } // "A2:A1" is A1:A2
    }
    if (!(r >= 1 && c >= 1)) throw new Error('The starting row of the range is too small.');
    if (!(h >= 1 && w >= 1)) throw new Error('The number of rows in the range must be at least 1.');
    return new Range(this, r - 1, c - 1, h, w);
  }
}
export class Range {
  constructor(t, r, c, h, w) { this.t = t; this.r = r; this.c = c; this.h = h; this.w = w; }
  getSheet() { return this.t; } getRow() { return this.r + 1; } getColumn() { return this.c + 1; }
  getValues() {
    const l = this.t.rows, out = new Array(this.h);
    for (let i = 0; i < this.h; i++) { const src = l[this.r + i], o = out[i] = new Array(this.w); for (let j = 0; j < this.w; j++) { const v = src ? src[this.c + j] : ''; o[j] = v === undefined ? '' : v instanceof Date ? new this.t.eng.Date(v.getTime()) : v; } }
    return out;
  }
  getA1Notation() { const L = n => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; }, a = L(this.c + 1) + (this.r + 1), b = L(this.c + this.w) + (this.r + this.h); return a === b ? a : a + ':' + b; }
  getNumRows() { return this.h; } getNumColumns() { return this.w; } getLastRow() { return this.r + this.h; } getLastColumn() { return this.c + this.w; }
  grid(f) { return Array.from({ length: this.h }, (_, i) => Array.from({ length: this.w }, (_, j) => f(this.t.rows[this.r + i], this.c + j))); }
  getFormulas() { return this.grid((r, c) => (r && r.forms && r.forms[c]) || ''); } getFormula() { return this.getFormulas()[0][0]; }
  getFontColors() { return this.grid(() => '#000000'); } getBackgrounds() { return this.grid(() => '#ffffff'); } getFontWeights() { return this.grid(() => 'normal'); } getNumberFormats() { return this.grid(() => 'General'); }
  /** Values, notes and formulas; looks are not kept here. */
  copyTo(to, how) {
    if (how === 'FORMAT') return;
    const src = Array.from({ length: this.h }, (_, i) => copyRow(this.t.rows[this.r + i] || []));
    src.forEach((s, i) => { const row = to.t.row(to.r + i); while (row.length < to.c + this.w) row.push(''); for (let j = 0; j < this.w; j++) { const a = this.c + j, b = to.c + j; row[b] = s[a] ?? ''; for (const k of ['notes', 'forms']) { const v = s[k] && s[k][a]; if (v) row[k] = { ...row[k], [b]: v }; else if (row[k] && row[k][b]) { const o = { ...row[k] }; delete o[b]; if (Object.keys(o).length) row[k] = o; else delete row[k]; } } } to.t.touch(to.r + i); });
  }
  clearNote() { return this.setNote(''); }
  getValue() { return this.getValues()[0][0]; } getDisplayValues() { return this.getValues().map(r => r.map(shown)); } getDisplayValue() { return this.getDisplayValues()[0][0]; }
  setValues(v) {
    if (v.length !== this.h || v.some(x => x.length !== this.w)) throw new Error('The number of rows or columns in the data does not match the range.');
    v.forEach((x, i) => { const row = this.t.row(this.r + i); let on = false; while (row.length < this.c) { row.push(''); on = true; } x.forEach((y, j) => { const k = this.c + j; if (row.forms || (typeof y === 'string' && y[0] === '=' && this.t.eng.opts.formulas)) { const was = row.forms && row.forms[k]; if (typeof y === 'string' && y[0] === '=') { if (was !== y) { row.forms = { ...row.forms, [k]: y }; on = true; } return; } if (was) { const o = { ...row.forms }; delete o[k]; if (Object.keys(o).length) row.forms = o; else delete row.forms; on = true; } } y = clean(y); if (!same(row[k], y)) { row[k] = y; on = true; } }); if (on) this.t.touch(this.r + i); }); // only what really changed is saved
    return this;
  }
  setValue(v) { return this.setValues(Array.from({ length: this.h }, () => Array(this.w).fill(v))); } clearContent() { const n = this.t.rows.length - this.r; return n < this.h ? (n > 0 ? new Range(this.t, this.r, this.c, n, this.w).clearContent() : 0, this) : this.setValue(''); }
  getNotes() { const l = this.t.rows; return Array.from({ length: this.h }, (_, i) => { const n = (l[this.r + i] || {}).notes || {}; return Array.from({ length: this.w }, (_, j) => n[this.c + j] || ''); }); } getNote() { return this.getNotes()[0][0]; }
  setNotes(v) {
    if (v.length !== this.h || v.some(x => x.length !== this.w)) throw new Error('The number of rows or columns in the data does not match the range.');
    v.forEach((x, i) => { if (!this.t.rows[this.r + i] && x.every(y => !y)) return; const row = this.t.row(this.r + i), n = { ...row.notes }; let on = false; x.forEach((y, j) => { const k = this.c + j; y = y ? String(y) : ''; if ((n[k] || '') !== y) { on = true; if (y) n[k] = y; else delete n[k]; } }); if (on) { if (Object.keys(n).length) row.notes = n; else delete row.notes; this.t.touch(this.r + i); } });
    return this;
  }
  setNote(y) { return this.setNotes(Array.from({ length: this.h }, () => Array(this.w).fill(y))); }
}
for (const n of ['setNumberFormat', 'setDataValidation', 'setFontWeight', 'setBackground', 'setFontColor', 'setWrap', 'setHorizontalAlignment', 'setBackgrounds', 'setFontColors', 'setFontWeights', 'setFontSize', 'setVerticalAlignment', 'setNumberFormats', 'setRichTextValue', 'clearFormat']) Range.prototype[n] = function () { return this; };

const signed = b => Array.from(b, x => (x > 127 ? x - 256 : x)), buf = x => (typeof x === 'string' ? Buffer.from(x, 'utf8') : Buffer.from(x.map ? Array.from(x, y => y & 255) : x));
class Blob_ { constructor(b, mime, name) { this.b = b; this.mime = mime; this.name = name; } getBytes() { return typeof this.b === 'string' ? Buffer.from(this.b, 'utf8') : this.b; } getContentType() { return this.mime; } getName() { return this.name; } }

/** Something only the outside can give (a file, a PDF): the request stops here, it is fetched, and the request runs again. */
class Need extends Error {}

export class Engine {
  constructor(sql, env, opts) {
    this.sql = sql; this.env = env; this.opts = opts; this.tabs = new Map(); this.changed = new Set(); this.got = new Map(); this.need = null; this.Date = opts.india ? IstDate : Date; this.mails = []; this.ops = []; this.expect = {}; this.seq = 0; this.recording = false; this.deep = false; this.maint = { on: false, pic: '' };
    sql.exec(`CREATE TABLE IF NOT EXISTS tabs (name TEXT PRIMARY KEY, pos INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS pieces (tab TEXT NOT NULL, i INTEGER NOT NULL, v TEXT NOT NULL, PRIMARY KEY (tab, i)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS parts (tab TEXT NOT NULL, i INTEGER NOT NULL, n INTEGER NOT NULL, v TEXT NOT NULL, PRIMARY KEY (tab, i, n)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS props (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS cache (k TEXT PRIMARY KEY, v TEXT NOT NULL, until INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS waiting (id TEXT PRIMARY KEY, body BLOB) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY, mail TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID;`);
    this.load();
  }
  load() {
    this.tabs.clear(); this.changed.clear(); for (const r of this.sql.exec('SELECT name, pos FROM tabs ORDER BY pos')) this.tabs.set(r.name, new Tab(this, r.name, r.pos));
    this.props = new Map([...this.sql.exec('SELECT k, v FROM props')].map(r => [r.k, r.v])); this.cache = new Map([...this.sql.exec('SELECT k, v, until FROM cache WHERE until > ?', Date.now())].map(r => [r.k, r])); this.newProps = new Set(); this.newCache = new Set(); this.puts = []; this.drops = []; this.mails = []; this.ops = []; this.expect = {};
  }
  get meta() { const s = this.sql; return { get: k => [...s.exec('SELECT v FROM meta WHERE k = ?', k)].map(r => r.v)[0], set: (k, v) => s.exec('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', k, String(v)) }; }
  addTab(name) { const t = new Tab(this, name, this.tabs.size); this.tabs.set(name, t); this.sql.exec('INSERT OR REPLACE INTO tabs (name, pos) VALUES (?, ?)', name, t.pos); return t; }
  rename(t, n) { t.rows; this.sql.exec('DELETE FROM pieces WHERE tab = ?', t.name); this.sql.exec('DELETE FROM parts WHERE tab = ?', t.name); this.sql.exec('DELETE FROM tabs WHERE name = ?', t.name); this.sql.exec('INSERT OR REPLACE INTO tabs (name, pos) VALUES (?, ?)', n, t.pos); t.rows; this.tabs = new Map([...this.tabs].map(([k, v]) => (v === t ? [n, t] : [k, v]))); t.name = n; t.touch(0, true); }
  place(t, at) { const l = [...this.tabs.values()].filter(x => x !== t); l.splice(at - 1, 0, t); this.tabs = new Map(l.map((x, i) => { if (x.pos !== i) { x.pos = i; this.sql.exec('UPDATE tabs SET pos = ? WHERE name = ?', i, x.name); } return [x.name, x]; })); }
  dirty() { return this.changed.size + this.newProps.size + this.puts.length + this.drops.length + this.mails.length + this.ops.length > 0; }
  /** Saves everything the last request changed. Called inside one transaction. */
  save() {
    if (this.ops.length) { // for the Sheet that follows (follow.js); a very big change in several parts
      this.seq++; let part = [], size = 0, expect = this.expect; const put = () => { if (part.length) this.sql.exec('INSERT INTO journal (at, v) VALUES (?, ?)', Date.now(), JSON.stringify({ expect, ops: part })); part = []; size = 0; expect = {}; };
      for (const o of this.ops) { const n = JSON.stringify(o).length; if (size + n > 800000) put(); part.push(o); size += n; } put(); this.ops = [];
    } this.expect = {};
    for (const t of this.changed) t.save(); this.changed.clear();
    for (const k of this.newProps) { if (this.props.has(k)) this.sql.exec('INSERT OR REPLACE INTO props (k, v) VALUES (?, ?)', k, this.props.get(k)); else this.sql.exec('DELETE FROM props WHERE k = ?', k); } this.newProps.clear();
    for (const k of this.newCache) { const c = this.cache.get(k); if (c) this.sql.exec('INSERT OR REPLACE INTO cache (k, v, until) VALUES (?, ?, ?)', k, c.v, c.until); else this.sql.exec('DELETE FROM cache WHERE k = ?', k); } this.newCache.clear();
    for (const f of this.puts) { this.sql.exec('INSERT INTO files (id, name, mime, at) VALUES (?, ?, ?, ?)', f.id, f.name, f.mime, f.at); this.sql.exec('INSERT INTO waiting (id, body) VALUES (?, ?)', f.id, f.body); } this.puts = [];
    for (const m of this.mails) this.sql.exec('INSERT INTO outbox (mail) VALUES (?)', JSON.stringify(m)); this.mails = [];
    for (const id of this.drops) { this.sql.exec('DELETE FROM files WHERE id = ?', id); this.sql.exec('INSERT OR REPLACE INTO waiting (id, body) VALUES (?, NULL)', id); } this.drops = [];
  }
  /** A file's row: also one that was made a moment ago in this same request. */
  file(id) { const f = this.puts.find(x => x.id === id) || (this.drops.includes(id) ? null : [...this.sql.exec('SELECT id, name, mime, at FROM files WHERE id = ?', id)][0]); return f || null; }
  want(key, what) { if (this.got.has(key)) return this.got.get(key); if (!this.need || !this.opts.replay) this.need = { key, ...what }; throw new Need('WAIT'); }
  /** replay: true. A request that waits for the outside is undone completely and starts again with the same clock, ids and chances, so that nothing is saved or sent twice. */
  begin(tape) { this.tape = tape; this.cached = new Map(); this.at = { u: 0, r: 0, f: 0 }; }
  chance(k, make) { const t = this.tape; if (!t) return make(); const i = this.at[k]++; if (t[k].length <= i) t[k].push(make()); return t[k][i]; }
  undo() { // the database itself was put back by the transaction around it
    for (const t of this.changed) { t.list = null; t.end = null; t.dirty.clear(); } this.changed.clear();
    const names = new Set([...this.sql.exec('SELECT name FROM tabs')].map(r => r.name)); if (names.size !== this.tabs.size || [...this.tabs.keys()].some(n => !names.has(n))) { const old = this.tabs; this.tabs = new Map([...this.sql.exec('SELECT name, pos FROM tabs ORDER BY pos')].map(r => [r.name, old.get(r.name) || new Tab(this, r.name, r.pos)])); }
    if (this.newProps.size) { this.props = new Map([...this.sql.exec('SELECT k, v FROM props')].map(r => [r.k, r.v])); this.newProps.clear(); }
    for (const [k, was] of this.cached) if (was) this.cache.set(k, was); else this.cache.delete(k); this.cached.clear(); this.newCache.clear(); // also what is only kept in memory: "wait" must never become an answer
    this.puts = []; this.drops = []; this.mails = []; this.ops = []; this.expect = {};
  }

  /** The Google names that Code.gs uses. Anything else is unknown there and fails at once in the tests. */
  google() {
    const E = this, tab = n => E.tabs.get(n) || null, now = () => Date.now();
    const other = E.opts.other, second = other && { getSheetByName: n => tab(other + n), getSheets: () => [...E.tabs.values()].filter(t => t.name.startsWith(other)) }, MAINT = '1aL2hPLcdkyyVrNqZQy6SLeavQXAhzdj4GUJJT9JUHA4';
    const maint = { getSheets: () => [{ getRange: (r, c, h, w) => ({ getValue: () => (r === 1 && c === 2 ? (E.maint.on ? 'ON' : 'OFF') : ''), getValues: () => [r === 3 ? [E.maint.pic, '', ''] : Array(w || 1).fill('')] }) }] };
    this.book = { getSheetByName: tab, getSheets: () => [...E.tabs.values()].filter(t => !other || !t.name.startsWith(other)), setActiveSheet: t => { E.active = t; return t; }, moveActiveSheet: n => { if (E.active) E.place(E.active, n); }, toast() {}, insertSheet: n => { if (tab(n)) throw new Error('A sheet with that name already exists.'); if (E.recording) E.ops.push([n, 'insertSheet', null, []]); return E.addTab(n); }, getSpreadsheetTimeZone: () => 'Asia/Kolkata' };
    const rule = () => { const o = {}; for (const k of ['requireValueInList', 'setAllowInvalid', 'setHelpText']) o[k] = () => o; o.build = () => null; return o; };
    // Kept only in memory (they can always be made again): copies of tabs, rankings, speed notes, sessions (also in the properties).
    const memoryOnly = k => E.opts.memoryOnly.test(k) || (k.startsWith('rid_') && !E.dirty() && !E.newCache.size);
    const note = k => { if (E.tape && !E.cached.has(k)) E.cached.set(k, E.cache.get(k) || null); };
    const C = {
      get: k => { const c = E.cache.get(k); return c && c.until > now() ? c.v : null; },
      put: (k, v, sec = 600) => { note(k); E.cache.set(k, { v: String(v), until: now() + sec * 1000 }); if (!memoryOnly(k)) E.newCache.add(k); },
      remove: k => { note(k); if (E.cache.delete(k) && !E.opts.memoryOnly.test(k)) E.newCache.add(k); }, removeAll: a => a.forEach(C.remove),
      getAll: a => Object.fromEntries(a.map(k => [k, C.get(k)]).filter(x => x[1] !== null)), putAll: (o, s) => Object.entries(o).forEach(([k, v]) => C.put(k, v, s)),
    };
    const P = {
      getProperty: k => E.props.get(k) ?? null, getProperties: () => Object.fromEntries(E.props),
      setProperty: (k, v) => { v = String(v); if (E.props.get(k) !== v) { E.props.set(k, v); E.newProps.add(k); } return P; }, deleteProperty: k => { if (E.props.delete(k)) E.newProps.add(k); return P; },
    };
    const link = id => ({ getId: () => id, getUrl: () => `${E.opts.address}/photo/d/${id}/view`, isTrashed: () => !E.file(id), setTrashed: () => { if (E.file(id)) E.drops.push(id); }, getName: () => E.file(id).name,
      getDateCreated: () => new Date(E.file(id).at), getBlob: () => { const f = E.file(id), w = E.puts.find(x => x.id === id) || [...E.sql.exec('SELECT body FROM waiting WHERE id = ? AND body IS NOT NULL', id)][0]; return new Blob_(w ? Buffer.from(w.body) : E.want('file ' + id, { file: id }), f.mime, f.name); } });
    const folder = id => ({ getId: () => id, createFile: b => { const f = { id: crypto.randomUUID().replace(/-/g, ''), name: b.getName() || 'file', mime: b.getContentType() || 'application/octet-stream', at: now(), body: new Uint8Array(b.getBytes()) }; E.puts.push(f); return link(f.id); },
      getFiles: () => { const l = [...E.sql.exec('SELECT id, at FROM files ORDER BY at')], k = l.values(); let n = k.next(); return { hasNext: () => !n.done, next: () => { const f = n.value; n = k.next(); return { ...link(f.id), getDateCreated: () => new Date(f.at) }; } }; } });
    const chain = o => new Proxy(o, { get: (t, k) => (k in t ? t[k] : () => chain(t)) });
    return {
      Date: this.Date, Math: Object.assign(Object.create(Math), { random: () => E.chance('r', () => Math.random()) }), SHARED_SECRET: String(E.env.SHARED_SECRET || '') || crypto.randomUUID(), // not set: nobody knows it
      ScriptApp: { WeekDay: {}, getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => chain({ create() {} }) }, // the timers are app.js jobs
      MailApp: { sendEmail: m => { E.mails.push({ to: String(m.to), subject: String(m.subject), html: String(m.htmlBody || ''), body: String(m.body || '') }); } },
      SpreadsheetApp: { ProtectionType: { SHEET: 'SHEET' }, getUi() { throw new Error('No Sheet window here.'); }, getActive: () => E.book, getActiveSpreadsheet: () => E.book, openById: id => { if (!second || id === MAINT) return maint; if (!second.getSheets().length) throw new Error('That Sheet is not copied yet.'); return second; }, flush() {}, newDataValidation: rule,
        CopyPasteType: { PASTE_FORMAT: 'FORMAT', PASTE_NORMAL: 'NORMAL' }, newRichTextValue: () => { const v = { text: '', styles: [] }, b = { setText: t => { v.text = String(t); return b; }, setTextStyle: (from, to, s) => { v.styles.push({ from, to, size: s.size }); return b; }, build: () => ({ rich: v }) }; return b; }, newTextStyle: () => { const s = {}, b = { setFontSize: n => { s.size = n; return b; }, build: () => s }; return b; } },
      UrlFetchApp: { fetch: (url, o = {}) => { const a = E.want('fetch ' + (E.opts.replay && E.at ? E.at.f++ + ' ' : '') + createHash('sha256').update(url + '\n' + String(o.payload || '')).digest('hex'), { fetch: { url, o } }); if (a.error) throw new Error(a.error); return { getContentText: () => a.text, getResponseCode: () => a.status, getBlob: () => new Blob_(a.bytes || Buffer.from(a.text, 'utf8'), a.mime || '', 'file') }; } },
      CacheService: { getScriptCache: () => C }, PropertiesService: { getScriptProperties: () => P, getUserProperties: () => P, getDocumentProperties: () => ({ getProperty: k => P.getProperty('doc ' + k), setProperty: (k, v) => P.setProperty('doc ' + k, v), deleteProperty: k => P.deleteProperty('doc ' + k) }) }, LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {}, hasLock: () => true }) },
      Session: { getScriptTimeZone: () => 'Asia/Kolkata' }, Logger: { log: x => console.log(String(x)) },
      ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
      DriveApp: { getFolderById: folder, createFolder: () => folder('cloudflare'), getRootFolder: () => folder('cloudflare'), getFileById: id => { if (!E.file(id)) throw new Error('No item with the given ID could be found.'); return link(id); } },
      Utilities: {
        DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' }, Charset: { UTF_8: 'utf8' }, formatDate, getUuid: () => E.chance('u', () => crypto.randomUUID()), sleep() {},
        computeRsaSha256Signature: (v, key) => signed(createSign('RSA-SHA256').update(buf(v)).sign(key)),
        computeDigest: (a, s) => signed(createHash(a).update(buf(s)).digest()), computeHmacSha256Signature: (v, k) => signed(createHmac('sha256', buf(k)).update(buf(v)).digest()),
        base64Encode: x => buf(x).toString('base64'), base64EncodeWebSafe: x => buf(x).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'), base64Decode: s => Buffer.from(s, 'base64'),
        newBlob: (b, mime, name) => { const o = new Blob_(b, mime, name); o.getAs = t => { if (t !== 'application/pdf') throw new Error('Not known here: ' + t); return new Blob_(E.want('pdf ' + createHash('sha256').update(String(b)).digest('hex'), { pdf: String(b) }), t, name); }; return o; },
      },
    };
  }
}
