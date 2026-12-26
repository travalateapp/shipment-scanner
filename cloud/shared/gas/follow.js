/* A Google Sheet that follows the app: every change that Code.gs makes to a tab here is written down in the same moment (journal) and then
   made in the Sheet too, one after the other, by google-follow/Follow.gs. Colours, bold and copied looks go along, although they are not kept here.
   What people or other scripts change in the Sheet (tabs of `from`) is fetched back when it is different.
     follow: { from: /tabs that also change in the Sheet/, own: /tabs that belong to the app/, layout: /tabs with rows and columns that move/ (left out: none),
               rows: /tabs with very long rows (PDFs)/: only "this row" is written down, and what it holds is taken when it is sent,
               google: [functions that run in the Sheet itself, because they need its looks or formulas], every: minutes (when nobody uses the app: an hour),
               fresh: { fn: 'function that must have the newest', tab: /tab of the Sheet/ }, settings: [settings that the Sheet's own part needs too] } */
import { Tab, Range, packRow, unpackRow, pack } from './engine.js';
const RANGE = ['setValues', 'setValue', 'clearContent', 'setNotes', 'setNote', 'clearNote', 'clearFormat', 'copyTo', 'setFontColor', 'setFontWeight', 'setBackground', 'setHorizontalAlignment', 'setVerticalAlignment', 'setNumberFormat', 'setRichTextValue', 'setFontSize'];
const TAB = ['appendRow', 'deleteRow', 'deleteRows', 'insertColumnBefore', 'insertColumnAfter', 'insertColumnsAfter', 'deleteColumn', 'insertRowsAfter', 'insertRowAfter', 'insertRowBefore', 'moveRows', 'clear', 'setColumnWidth', 'setFrozenRows', 'hideSheet'];
const NOT_HERE = [['setBackgrounds', Range], ['setFontColors', Range], ['setFontWeights', Range], ['setNumberFormats', Range], ['copyTo', Tab], ['setName', Tab]];
export const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + '.' + s.length; };
/** Rows and added columns of a month tab: the Sheet must look the same before a change is made there. The same text as layout_ in Follow.gs. */
export function layout(t) {
  const n = t.getLastRow(), a = []; for (let i = 0; i < n; i++) a.push(String(t.rows[i][0] ?? '')); while (a.length && a[a.length - 1] === '') a.pop();
  return hash(a.join('\n') + '|' + Object.values((t.rows[0] || {}).notes || {}).filter(x => String(x).startsWith('Blinkit Planner: RO column added')).length);
}
const enc = v => (v === undefined ? '' : v instanceof Date ? pack(v) : v instanceof Range ? { g: [v.t.name, v.r + 1, v.c + 1, v.h, v.w] } : Array.isArray(v) ? v.map(enc) : v && v.rich ? { rt: v.rich } : v);
const on = t => (t.eng.recording && !t.name.startsWith(t.eng.opts.other || '\u0000') ? t.eng : null);
function wrap(C, name, tabOf, rangeOf) {
  const orig = C.prototype[name]; if (!orig) throw new Error('Unknown here: ' + name);
  C.prototype[name] = function (...a) {
    const t = tabOf(this), E = on(t); if (!E || E.deep) return orig.apply(this, a);
    if (E.opts.follow.rows && E.opts.follow.rows.test(t.name)) {
      const g = rangeOf(this), at = name === 'appendRow' ? [t.getLastRow() + 1] : g && /^(set|clear)(Value|Values|Content)$/.test(name) ? Array.from({ length: Math.min(g[2], 500) }, (_, i) => g[0] + i) : g || /^set/.test(name) ? [] : null; if (!at) throw new Error('This has to run in the Sheet: ' + name);
      at.forEach(i => { if (!E.ops.some(o => o[0] === t.name && o[1] === 'setRow' && o[3][0] === i)) E.ops.push([t.name, 'setRow', null, [i]]); }); E.deep = true; try { return orig.apply(this, a); } finally { E.deep = false; }
    }
    if (E.opts.follow.layout && E.opts.follow.layout.test(t.name) && !(t.name in E.expect)) E.expect[t.name] = layout(t);
    // A formula that is written back unchanged stays the one in the Sheet: there it has followed the rows that moved.
    const args = name === 'setValues' ? [a[0].map((row, i) => row.map((y, j) => { const r = t.rows[this.r + i]; return typeof y === 'string' && y[0] === '=' && r && r.forms && r.forms[this.c + j] === y ? { k: 1 } : enc(y); }))] : a.map(enc);
    E.ops.push([t.name, name, rangeOf(this), args]); E.deep = true; try { return orig.apply(this, a); } finally { E.deep = false; }
  };
}
RANGE.forEach(n => wrap(Range, n, r => r.t, r => [r.r + 1, r.c + 1, r.h, r.w])); TAB.forEach(n => wrap(Tab, n, t => t, () => null));
NOT_HERE.forEach(([n, C]) => { const orig = C.prototype[n]; C.prototype[n] = function (...a) { if (on(C === Range ? this.t : this)) throw new Error('This has to run in the Sheet: ' + n); return orig.apply(this, a); }; });

const MIN = 60000;
export class Follow {
  constructor(book, opts) { this.b = book; this.o = opts; this.eng = book.eng; this.eng.sql.exec('CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, v TEXT NOT NULL)'); this.eng.recording = this.on; this.busy = null; this.usedAt = 0; this.freshAt = 0; }
  settings() { return Object.fromEntries((this.o.settings || []).map(k => [k, this.eng.props.get(k) ?? null])); }
  get on() { return this.eng.meta.get('follow') === '1'; }
  turn(on) { this.eng.sql.exec('DELETE FROM journal'); this.eng.sql.exec("DELETE FROM meta WHERE k LIKE 'h %' OR k = 'follow_err'"); this.eng.meta.set('follow', on ? 1 : 0); this.eng.recording = on; }
  waiting() { const r = [...this.eng.sql.exec('SELECT COUNT(*) AS n, MIN(at) AS at FROM journal')][0]; return { on: this.on, n: r.n, since: r.at || 0, error: this.eng.meta.get('follow_err') || '', differs: this.eng.meta.get('differs') || '' }; }
  async ask(what) {
    const env = this.b.env; if (!env.FOLLOW_URL || !env.FOLLOW_SECRET) throw new Error('The Sheet is not connected.');
    for (let i = 0; ; i++) {
    const r = await fetch(env.FOLLOW_URL, { method: 'POST', body: JSON.stringify({ secret: env.FOLLOW_SECRET, do: 'follow', ...what }), signal: AbortSignal.timeout(340000) }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { throw new Error('The Sheet gave no answer (' + r.status + ').'); }
    if (j.error !== 'BUSY' || i >= 40) return j; await new Promise(x => setTimeout(x, 4000)); // the Sheet is still at work for somebody else
    }
  }
  /** Everything that waits goes to the Sheet. Only one at a time; true = nothing waits any more. */
  drain() {
    if (this.busy) { this.more = true; return this.busy; } // what came in at the very end of a round starts the next one
    return (this.busy = this.drain_().catch(e => { this.eng.meta.set('follow_err', e.message); console.error('follow: ' + e.message); return false; }).then(ok => { this.busy = null; const more = this.more; this.more = false; return ok && more && this.waiting().n ? this.drain() : ok; }));
  }
  async drain_() {
    if (!this.on) return true; const sql = this.eng.sql;
    for (let turn = 0; ; turn++) {
      const list = []; let size = 0; for (const r of sql.exec('SELECT id, v FROM journal ORDER BY id LIMIT 60')) { if (list.length && size + r.v.length > 900000) break; const b = JSON.parse(r.v); b.ops = b.ops.map(o => (o[1] === 'setRow' ? [o[0], 'setRow', null, [o[3][0], packRow(this.eng.tabs.get(o[0]).rows[o[3][0] - 1] || [])]] : o)); size += r.v.length + b.ops.reduce((n, o) => n + (o[1] === 'setRow' ? JSON.stringify(o[3][1]).length : 0), 0); list.push({ id: r.id, ...b }); if (size > 6000000) break; }
      if (!list.length) { this.eng.meta.set('follow_err', ''); return true; }
      const a = await this.ask({ step: 'apply', batches: list });
      if (a.last) sql.exec('DELETE FROM journal WHERE id <= ?', a.last);
      if (a.ok) continue;
      if (!a.again || turn > 200) throw new Error(a.error || 'The Sheet refused a change.');
      await this.recover(a.error);
    }
  }
  /** The Sheet was changed by hand in a way that does not fit (rows moved …), or stopped half-way: fetch its month tabs, write the app's own tabs again, put the RO columns right. */
  async recover(why) {
    console.log('follow: starting again from the Sheet: ' + why); const n = Number(this.eng.meta.get('follow_again') || 0) + 1; if (n > 3) throw new Error('The Sheet does not fit: ' + why); this.eng.meta.set('follow_again', n);
    if (!this.o.layout) { this.eng.sql.exec('DELETE FROM journal'); for (const t of [...this.eng.tabs.values()]) if (this.o.own.test(t.name)) await this.put(t); this.eng.meta.set('follow_again', 0); return; } // every tab is the app's own
    const state = await this.b.run(c => c.roState()), a = await this.ask({ step: 'pull', from: this.o.from.source, have: {} }); if (!a.ok) throw new Error(a.error);
    this.eng.sql.exec('DELETE FROM journal'); this.take(a, '');
    for (const t of [...this.eng.tabs.values()]) if (this.o.own.test(t.name)) await this.put(t);
    await this.b.run(c => c.repair(state)); this.eng.meta.set('follow_again', 0);
  }
  /** Tabs that are different in the Sheet now. Nothing is taken while changes of our own still wait. */
  async pull(all) {
    if (!this.on || !(await this.drain())) return false;
    const names = all ? `(?:${this.o.from.source})|(?:${this.o.own.source})` : this.o.from.source, seq = this.eng.seq, have = p => Object.fromEntries([...this.eng.sql.exec("SELECT k, v FROM meta WHERE k LIKE 'h %'")].map(r => [r.k.slice(2), r.v]).filter(([k]) => k.startsWith(this.eng.opts.other) === p).map(([k, v]) => [p ? k.slice(this.eng.opts.other.length) : k, v]));
    const a = await this.ask({ step: 'pull', from: names, have: all ? {} : have(false), settings: this.settings() }); if (!a.ok) throw new Error(a.error); if (this.eng.seq !== seq) return false; this.take(a, '');
    if (this.eng.opts.other && !all) { const s = await this.ask({ step: 'pull', second: true, have: have(true) }); if (!s.ok) throw new Error(s.error); this.take(s, this.eng.opts.other); }
    return true;
  }
  take(a, prefix) {
    const E = this.eng, was = E.recording; E.recording = false;
    try { this.b.ctx.storage.transactionSync(() => {
      for (const x of a.tabs) { const t = E.tabs.get(prefix + x.name) || E.addTab(prefix + x.name); t.rows.splice(0, t.rows.length, ...x.rows.map(unpackRow)); t.touch(0, true); E.meta.set('h ' + prefix + x.name, x.hash); }
      if (!prefix && a.order) { const known = a.order.filter(n => E.tabs.has(n)); known.forEach((n, i) => E.place(E.tabs.get(n), i + 1)); }
      E.save();
    }); } finally { E.recording = was; }
    if (a.tabs.length) for (const k of [...E.cache.keys()]) if (!/^(tok_|rid_|bp_fail_|usr_)/.test(k)) { E.cache.delete(k); E.sql.exec('DELETE FROM cache WHERE k = ?', k); } // lists made from the old tabs
  }
  /** Functions that need the Sheet itself: the old code runs there, then everything is fetched. */
  async google(b, rid) {
    const user = await this.b.run(c => c.who(b.args[0])); if (!(await this.drain())) throw new Error('The Blinkit Sheet is still catching up. Please try again in a minute.');
    const E = this.eng, a = await this.ask({ step: 'run', fn: b.fn, args: b.args, user, props: Object.fromEntries([...E.props].filter(([k]) => !/^tok_|SECRET/.test(k))) });
    if (!a.ok) { await this.pull(true).catch(() => {}); throw new Error(a.error); }
    for (const [k, v] of Object.entries(a.props || {})) { if (v === null) E.props.delete(k); else E.props.set(k, v); E.newProps.add(k); }
    if (!(await this.pull(true))) throw new Error('Done in the Blinkit Sheet, but it could not be read back yet. Please open the app again in a minute.');
    return a.result;
  }
  async tick() { if (!this.on) return; await this.drain(); const last = Number(this.eng.meta.get('pulled') || 0); if (Date.now() - last < (Date.now() - this.usedAt < 30 * MIN ? this.o.every || 10 : 60) * MIN - 5000 || this.pulling) return; this.pulling = true; try { if (await this.pull()) this.eng.meta.set('pulled', Date.now()); } catch (e) { this.eng.meta.set('follow_err', e.message); } finally { this.pulling = false; } }
  /** Before the app answers `fresh.fn`: was that tab filled again in the Sheet (the daily upload)? Asked at most once a minute; Google away: what is here. */
  async newest() {
    if (Date.now() - this.freshAt < MIN) return; const f = this.o.fresh, E = this.eng, was = this.freshAt; this.freshAt = Date.now();
    try {
      const a = await this.ask({ step: 'pull', from: f.tab.source, have: Object.fromEntries([...E.sql.exec("SELECT k, v FROM meta WHERE k LIKE 'h %'")].map(r => [r.k.slice(2), r.v]).filter(([k]) => f.tab.test(k))) }); if (!a.ok) throw new Error(a.error);
      if (a.tabs.length && !(await this.pull())) this.freshAt = was; else if (a.tabs.length) E.meta.set('pulled', Date.now());
    } catch (e) { console.error('follow, newest: ' + e.message); }
  }
  /** Once a night: is every cell in the Sheet as it is here? The app's own tabs are written again where they differ. */
  async night() {
    const day = new Date(Date.now() + 19800000).toISOString(), E = this.eng; if (!this.on || Number(day.slice(11, 13)) < 4 || E.meta.get('night') === day.slice(0, 10)) return; if (!(await this.pull())) return;
    try { const bad = await this.differs(true); if (bad === null) return; E.meta.set('night', day.slice(0, 10)); E.meta.set('differs', bad.join(', ')); console.log('night: ' + (bad.length ? 'differs in ' + bad.join(', ') : 'the Sheet is the same')); } catch (e) { console.error('night: ' + e.message); }
  }
  /** Names of the tabs that are not the same; null = somebody worked meanwhile. */
  async differs(repair) {
    const E = this.eng, seq = E.seq, ask = async () => { const a = await this.ask({ step: 'check2' }), b = this.b.code.check2(); this.b.code.reset(); if (!a.ok) throw new Error(a.error); return E.seq !== seq ? null : [...new Set([...Object.keys(a.check), ...Object.keys(b)])].filter(n => a.check[n] !== b[n]); };
    let bad = await ask(); if (!repair || !bad || !bad.length) return bad;
    for (const n of bad.filter(n => this.o.own.test(n) && E.tabs.has(n))) await this.put(E.tabs.get(n)); return ask();
  }
  async put(t) {
    for (let i = 0; i === 0 || i < t.getLastRow();) { const rows = []; let size = 0; while (rows.length < 2000 && i + rows.length < t.getLastRow() && size < 4000000) { const r = packRow(t.rows[i + rows.length]); size += JSON.stringify(r).length; rows.push(r); } const x = await this.ask({ step: 'put', tab: t.name, at: i, rows }); if (!x.ok) throw new Error(x.error); if (!rows.length) break; i += rows.length; }
  }
}
