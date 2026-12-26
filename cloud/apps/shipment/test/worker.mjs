// The Shipment Manager in Cloudflare's own local runtime, with a clock that the tests control.
import { Miniflare, Response as MfResponse } from 'miniflare';
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wrap } from '../../../tools/build-gas.mjs';
export const SRC = ['../shipment-app/Code.gs'], SHARED = 's'.repeat(32);
const here = new URL('../src/index.js', import.meta.url).pathname, isDate = v => Object.prototype.toString.call(v) === '[object Date]';
const pack = v => (isDate(v) ? { $d: new Date(v.getTime() + 198e5).toISOString().slice(0, 23).replace('.000', '') } : v);
export async function shipment(bindings = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'shp-')), code = join(dir, 'code.js'), entry = join(dir, 'entry.js');
  writeFileSync(code, wrap('shipment', SRC.join(','), 'export default function'));
  writeFileSync(entry, `import worker, { Book as B } from ${JSON.stringify(here)};
    Math.random = () => 0.5; const real = Date.now; let NOW = 0, U = 0; Date.now = () => NOW || real();
    Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: () => (n => (n * 40503 % 65536).toString(16).padStart(4, '0') + String(n).padStart(4, '0') + '-0000-0000-0000-000000000000')(++U) });
    export class Book extends B { async fetch(q) { const p = new URL(q.url).pathname; if (!p.startsWith('/test/')) return super.fetch(q); const b = await q.json(); if ('now' in b) NOW = b.now; if ('u' in b) U = b.u;
      if (p === '/test/live') { this.eng.meta.set('live', b.on ? '1' : '0'); return new Response('ok'); }
      if (p === '/test/post') return new Response(await this.run(c => c.doPost({ postData: { contents: b.body } })).then(x => x.text));
      if (p === '/test/step') { const was = this.live; this.eng.meta.set('live', '0'); try { return Response.json({ ok: true, result: await this.import(b.step, { json: async () => b.body || {} }, () => '') }); } catch (e) { return Response.json({ ok: false, error: e.message }); } finally { this.eng.meta.set('live', was ? '1' : '0'); } } // also while the app is live
      if (p === '/test/job') { let o = 'ok'; try { await this.run(c => c[b.fn]()); } catch (e) { o = 'ERR ' + e.message; } return new Response(o); }
      if (p === '/test/alarm') { await this.alarm(); return new Response(String(await this.ctx.storage.getAlarm())); } if (p === '/test/sql') return Response.json([...this.eng.sql.exec(b.sql)]);
      if (p === '/test/tabs') { if (b.reload) this.eng.load(); return Response.json(Object.fromEntries([...this.eng.tabs.values()].map(t => [t.name, t.rows.map(r => ({ r: r.map(v => (v instanceof Date ? { $d: new Date(v.getTime() + 198e5).toISOString().slice(0, 19) } : v)), n: r.notes || {}, f: r.forms || {} }))]))); } } }
    export default { fetch: (q, env, c) => (new URL(q.url).pathname.startsWith('/test/') ? env.BOOK.get(env.BOOK.idFromName('shipment')).fetch(q) : worker.fetch(q, env, c)) };`);
  const js = (await build({ entryPoints: [entry], bundle: true, format: 'esm', write: false, external: ['node:*'], plugins: [{ name: 'code', setup: b => b.onResolve({ filter: /^\.\/code\.js$/ }, () => ({ path: code })) }] })).outputFiles[0].text;
  const mails = [], asked = [], box = { ok: true }, mf = new Miniflare({ modules: true, script: js, compatibilityDate: '2025-09-01', compatibilityFlags: ['nodejs_compat'], durableObjects: { BOOK: { className: 'Book', useSQLite: true } }, d1Databases: ['MAINT_DB'], r2Buckets: ['FILES'],
    bindings: { ALLOWED_ORIGINS: 'https://appassets.androidplatform.net', IMPORT_SECRET: 'i'.repeat(32), BACKUP_SECRET: 'b'.repeat(32), BRIDGE_URL: 'https://bridge.test/exec', BRIDGE_SECRET: 'm'.repeat(32), SHARED_SECRET: SHARED, FOLLOW_URL: 'https://follow.test/exec', FOLLOW_SECRET: 'f'.repeat(32), ...bindings },
    serviceBindings: { INVENTORY: async q => { const t = await q.text(), b = t ? JSON.parse(t) : null; asked.push([new URL(q.url).pathname, b]); if (box.wait) await box.wait; return new MfResponse(b ? JSON.stringify(b.secret === SHARED ? inventory(b) : { success: false, error: 'Unauthorized.' }) : JSON.stringify({ ok: true, app: 'Inventory', live: true })); } },
    outboundService: async q => { if (q.url.startsWith('https://pdf.test')) return new MfResponse(pdfOf(q.url), { headers: { 'Content-Type': 'application/pdf' } }); if (box.outside) { const x = await box.outside(q); if (x) return new MfResponse(x); } const b = JSON.parse(await q.text()); if (q.url.startsWith('https://follow.test')) { try { return new MfResponse(JSON.stringify(box.follower(b))); } catch (e) { return new MfResponse('oops ' + e.message, { status: 500 }); } } if (box.ok) mails.push(b); return new MfResponse(JSON.stringify({ ok: box.ok })); } });
  const maint = await mf.getD1Database('MAINT_DB'); await maint.prepare('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)').run();
  const http = (path, o) => mf.dispatchFetch('http://inv.test' + path, o), post = (path, b, h) => http(path, { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b), headers: { 'X-Secret': 'i'.repeat(32), ...h } }), ok = async r => { const j = await r.json(); if (!j.ok) throw new Error(j.error); return j.result; };
  return { mf, maint, http, post, mails, asked, box, ok, stop: () => mf.dispose(),
    async start(tabs, notes = {}, forms = {}) { await ok(await post('/import/start', '{}')); for (const [sheet, d] of Object.entries(tabs)) for (let i = 0; i === 0 || i < d.length; i += 700) await ok(await post('/import/rows', { sheet, from: i, rows: d.slice(i, i + 700).map((r, k) => { const g = z => { const o = {}; ((z[sheet] || [])[i + k] || []).forEach((x, c) => { if (x) o[c] = x; }); return Object.keys(o).length ? o : undefined; }, n = g(notes), f = g(forms); r = r.map(pack); return n || f ? { r, n, f } : r; }) })); },
    t: async (what, b) => (await post('/test/' + what, b)).text(), tabs: async reload => (await post('/test/tabs', { reload })).json(),
    api: async (pass, fn, ...args) => (await post('/exec', { fn, args, pass }, { 'CF-Connecting-IP': '1.2.3.4' })).json() };
}

/** The Inventory, made up: always the same answer to the same question. */
export const inventory = b => (b.action === 'getStockSnapshot' ? { success: true, updatedAt: '2026-12-25T00:00:00.000Z', monthLabel: 'December - 2026', stocks: [{ sku: 'INV-1', qty: 40, asOf: '25-Dec' }] } : b.action === 'getSkuList' ? { success: true, skus: ['INV-1', 'INV-2'] } : b.action === 'getStock' ? { success: true, stock: 7 } : { success: true, applied: Object.keys(b.items || {}).map(sku => ({ sku, qty: b.items[sku] })), skipped: [] });
export const pdfOf = url => Buffer.from('%PDF-1.4 ' + url.repeat(url.includes('big') ? 30000 : 20) + '\u0000\u00ff', 'latin1');
