// The Inventory in Cloudflare's own local runtime, with a clock that the tests control.
import { Miniflare, Response as MfResponse } from 'miniflare';
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wrap } from '../../../tools/build-gas.mjs';
export const SRC = ['../inventory-app/Code.gs', '../inventory-app/StockSnapshot.gs'], SHARED = 's'.repeat(32);
const here = new URL('../src/index.js', import.meta.url).pathname, isDate = v => Object.prototype.toString.call(v) === '[object Date]';
const pack = v => (isDate(v) ? { $d: new Date(v.getTime() + 198e5).toISOString().slice(0, 23).replace('.000', '') } : v);
export async function inventory(bindings = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'inv-')), code = join(dir, 'code.js'), entry = join(dir, 'entry.js');
  writeFileSync(code, wrap('inventory', SRC.join(','), 'export default function'));
  writeFileSync(entry, `import worker, { Book as B } from ${JSON.stringify(here)};
    const real = Date.now; let NOW = 0, U = 0; Date.now = () => NOW || real();
    Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: () => 'a' + String(++U).padStart(7, '0') + '-0000-0000-0000-000000000000' });
    export class Book extends B { async fetch(q) { const p = new URL(q.url).pathname; if (!p.startsWith('/test/')) return super.fetch(q); const b = await q.json(); if ('now' in b) NOW = b.now;
      if (p === '/test/post') return new Response(await this.run(c => c.doPost({ postData: { contents: b.body } })).then(x => x.text));
      if (p === '/test/job') { let o = 'ok'; try { await this.run(c => c[b.fn]()); } catch (e) { o = 'ERR ' + e.message; } return new Response(o); }
      if (p === '/test/alarm') { await this.alarm(); return new Response(String(await this.ctx.storage.getAlarm())); } if (p === '/test/sql') return Response.json([...this.eng.sql.exec(b.sql)]);
      if (p === '/test/tabs') { if (b.reload) this.eng.load(); return Response.json(Object.fromEntries([...this.eng.tabs.values()].map(t => [t.name, t.rows.map(r => ({ r: r.map(v => (v instanceof Date ? { $d: new Date(v.getTime() + 198e5).toISOString().slice(0, 19) } : v)), n: r.notes || {} }))]))); } } }
    export default { fetch: (q, env, c) => (new URL(q.url).pathname.startsWith('/test/') ? env.BOOK.get(env.BOOK.idFromName('inventory')).fetch(q) : worker.fetch(q, env, c)) };`);
  const js = (await build({ entryPoints: [entry], bundle: true, format: 'esm', write: false, external: ['node:*'], plugins: [{ name: 'code', setup: b => b.onResolve({ filter: /^\.\/code\.js$/ }, () => ({ path: code })) }] })).outputFiles[0].text;
  const mails = [], box = { ok: true }, mf = new Miniflare({ modules: true, script: js, compatibilityDate: '2025-09-01', compatibilityFlags: ['nodejs_compat'], durableObjects: { BOOK: { className: 'Book', useSQLite: true } }, d1Databases: ['MAINT_DB'], r2Buckets: ['FILES'],
    bindings: { ALLOWED_ORIGINS: 'https://appassets.androidplatform.net', IMPORT_SECRET: 'i'.repeat(32), BACKUP_SECRET: 'b'.repeat(32), BRIDGE_URL: 'https://bridge.test/exec', BRIDGE_SECRET: 'm'.repeat(32), SHARED_SECRET: SHARED, ...bindings },
    outboundService: async q => { const b = JSON.parse(await q.text()); if (box.ok) mails.push(b); return new MfResponse(JSON.stringify({ ok: box.ok })); } });
  const maint = await mf.getD1Database('MAINT_DB'); await maint.prepare('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)').run();
  const http = (path, o) => mf.dispatchFetch('http://inv.test' + path, o), post = (path, b, h) => http(path, { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b), headers: { 'X-Secret': 'i'.repeat(32), ...h } }), ok = async r => { const j = await r.json(); if (!j.ok) throw new Error(j.error); return j.result; };
  return { mf, maint, http, post, mails, box, ok, stop: () => mf.dispose(),
    async start(tabs, notes = {}) { await ok(await post('/import/start', '{}')); for (const [sheet, d] of Object.entries(tabs)) for (let i = 0; i === 0 || i < d.length; i += 700) await ok(await post('/import/rows', { sheet, from: i, rows: d.slice(i, i + 700).map((r, k) => { const n = (notes[sheet] || [])[i + k], o = {}; (n || []).forEach((x, c) => { if (x) o[c] = x; }); r = r.map(pack); return Object.keys(o).length ? { r, n: o } : r; }) })); },
    t: async (what, b) => (await post('/test/' + what, b)).text(), tabs: async reload => (await post('/test/tabs', { reload })).json(),
    api: async (pass, fn, ...args) => (await post('/exec', { fn, args, pass }, { 'CF-Connecting-IP': '1.2.3.4' })).json() };
}
/** Made-up stock, made-up people. */
export function made(today, seed) {
  let x = seed * 7919; const R = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648), I = n => Math.floor(R() * n), pick = a => a[I(a.length)], maybe = p => R() < p;
  const D = (n, h = 0, m = 0) => new Date(Date.parse(today + 'T00:00:00+05:30') - n * 864e5 + h * 36e5 + m * 6e4), ist = d => new Date(d.getTime() + 198e5), MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const skus = Array.from({ length: 24 }, (_, i) => pick(['TR-Belt', 'TR-Bag', 'Kit']) + '-' + i), combo = 'TR-Combo', set = 'TR-Belt-(Set of 2)', box = 'Box-1', all = [...skus, box, combo, set], people = ['Pramil', 'Asha', 'Ravi', 'Old'];
  const kinds = { 0: 1 }, tabs = {}, notes = {}, tx = [['Timestamp', 'Date', 'Employee', 'Type', 'SKU', 'Qty', 'Comment', 'EditID', 'Edited', 'GroupID']];
  for (let n = 45, g = 0; n >= 0; n--) for (let k = I(4); k >= 0; k--) { g++; const who = pick(people), type = maybe(.5) ? 'In' : 'Out', at = D(n, 9 + I(9), I(60)); for (let j = I(3); j >= 0; j--) tx.push([at, D(maybe(.1) ? n + 1 : n), who, type, pick(skus), 1 + I(40), pick(['', 'Blinkit', 'repair']), 'e' + tx.length, maybe(.1), maybe(.05) ? '' : g]); }
  const day = +today.slice(8), first = [day - 1, day + ist(D(day)).getUTCDate() - 1]; // the 1st of this month and of the month before, in days ago
  [first[1], first[0]].forEach((from, k) => {
    const to = k ? 0 : first[0] + 1, start = k ? from + 5 : from, head = ['SKU'], d = ist(D(from)), name = MON[d.getUTCMonth()] + '-' + String(d.getUTCFullYear()).slice(2), rows = all.map(s => [s]), nt = [[]];
    for (let n = start; n >= to; n--) { head.push(D(n)); rows.forEach((r, i) => { r.push(i > 24 ? I(9) : maybe(.02) && n === 0 ? '' : I(180) - 4); const y = nt[i + 1] || (nt[i + 1] = []); if (maybe(.2)) y[r.length - 1] = '12-Dec 10:0' + I(9) + ' | Asha | +5 (In) | ' + pick(['é', 'repair']) + '\nsecond line'; }); }
    tabs[name] = [head, ...rows]; notes[name] = nt;
  });
  Object.assign(tabs, { Master_SKU: [['SKU'], ...all.map(s => [s])], Transactions: tx, Combos: [['Combo SKU', 'Component 1', 'Component 2'], [combo, skus[0], skus[1] + ' x2'], [set, skus[2] + ' x2', '']], Packaging: [['Product SKU', 'Packaging 1', 'Packaging 2', 'Packaging 3', 'Packaging 4'], [skus[3], box, '', '', ''], [combo, box + ' x2', '', '', '']], Packaging_Shipments: [['SHIPMENT_ID', 'TS']],
    Favorites: [['SKU'], ...skus.slice(0, 9).map(s => [s])], Employees: [['Employee Name', 'PIN', 'Admin', 'Status'], ['Pramil', 1111, true, ''], ['Asha', 2222, false, ''], ['Ravi', 3333, false, ''], ['Old', 4444, false, 'Disabled']],
    Stock_Snapshot_Log: [['Date', 'SKU', 'ClosingQty', 'MonthSheet'], ...skus.map(s => [D(1), s, I(90), 'x'])], Shipment_Sync_Log: [['SHIPMENT_ID', 'SKU', 'QTY', 'UPDATED_TS', 'SOURCE']] });
  return { tabs, notes, skus, combo, set, box, all, people, I, pick, maybe, D, ds: n => ist(D(n)).toISOString().slice(0, 10) };
}
