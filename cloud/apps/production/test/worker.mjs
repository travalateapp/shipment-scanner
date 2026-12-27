// The Karigar app in Cloudflare's own local runtime, with a clock that the tests control.
import { Miniflare, Response as MfResponse } from 'miniflare';
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wrap } from '../../../tools/build-gas.mjs';
// The code as it is, only with counted cache versions: how often a copy is renewed is allowed to differ, the ids of the work are not.
const plain = join(mkdtempSync(join(tmpdir(), 'prd-')), 'Code.gs');
writeFileSync(plain, readFileSync(new URL('../../../../production-app/Code.gs', import.meta.url), 'utf8').replaceAll('Utilities.getUuid().slice(0, 8)', "('v' + (globalThis.__ver = (globalThis.__ver || 0) + 1))"));
export const SRC = [plain], SHARED = 's'.repeat(32);
const here = new URL('../src/index.js', import.meta.url).pathname, isDate = v => Object.prototype.toString.call(v) === '[object Date]';
const pack = v => (isDate(v) ? { $d: new Date(v.getTime() + 198e5).toISOString().slice(0, 23).replace('.000', '') } : v);
export async function production(bindings = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'prd-')), code = join(dir, 'code.js'), entry = join(dir, 'entry.js');
  writeFileSync(code, wrap('production', SRC.join(','), 'export default function'));
  writeFileSync(entry, `import worker, { Book as B } from ${JSON.stringify(here)};
    Math.random = () => 0.5; const real = Date.now; let NOW = 0, U = 0, HOLD = false; Date.now = () => NOW || real();
    Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: () => (n => (n * 40503 % 65536).toString(16).padStart(4, '0') + String(n).padStart(4, '0') + '-0000-0000-0000-000000000000')(++U) });
    export class Book extends B { async alarm() { if (!HOLD) return super.alarm(); } async fetch(q) { const p = new URL(q.url).pathname; if (!p.startsWith('/test/')) return super.fetch(q); const b = await q.json(); if ('now' in b) NOW = b.now; if ('u' in b) U = b.u; if ('hold' in b) HOLD = b.hold;
      if (p === '/test/live') { this.eng.meta.set('live', b.on ? '1' : '0'); return new Response('ok'); }
      if (p === '/test/post') return new Response(await this.run(c => c.doPost({ postData: { contents: b.body } })).then(x => x.text));
      if (p === '/test/step') { const was = this.live; this.eng.meta.set('live', '0'); try { return Response.json({ ok: true, result: await this.import(b.step, { json: async () => b.body || {} }, () => '') }); } catch (e) { return Response.json({ ok: false, error: e.message }); } finally { this.eng.meta.set('live', was ? '1' : '0'); } } // also while the app is live
      if (p === '/test/job') { let o = 'ok'; try { await this.run(c => c[b.fn]()); } catch (e) { o = 'ERR ' + e.message; } return new Response(o); }
      if (p === '/test/alarm') { await this.alarm(); return new Response(String(await this.ctx.storage.getAlarm())); } if (p === '/test/sql') return Response.json([...this.eng.sql.exec(b.sql)]);
      if (p === '/test/tabs') { if (b.reload) this.eng.load(); return Response.json(Object.fromEntries([...this.eng.tabs.values()].map(t => [t.name, t.rows.map(r => ({ r: r.map(v => (v instanceof Date ? { $d: new Date(v.getTime() + 198e5).toISOString().slice(0, 19) } : v)), n: r.notes || {}, f: r.forms || {} }))]))); } } }
    export default { fetch: (q, env, c) => (new URL(q.url).pathname.startsWith('/test/') ? env.BOOK.get(env.BOOK.idFromName('production')).fetch(q) : worker.fetch(q, env, c)) };`);
  const js = (await build({ entryPoints: [entry], bundle: true, format: 'esm', write: false, external: ['node:*'], plugins: [{ name: 'code', setup: b => b.onResolve({ filter: /^\.\/code\.js$/ }, () => ({ path: code })) }] })).outputFiles[0].text;
  const mails = [], asked = [], box = { ok: true }, mf = new Miniflare({ modules: true, script: js, compatibilityDate: '2025-09-01', compatibilityFlags: ['nodejs_compat'], durableObjects: { BOOK: { className: 'Book', useSQLite: true } }, d1Databases: ['MAINT_DB'], r2Buckets: ['FILES'],
    bindings: { ALLOWED_ORIGINS: 'https://appassets.androidplatform.net', IMPORT_SECRET: 'i'.repeat(32), BACKUP_SECRET: 'b'.repeat(32), BRIDGE_URL: 'https://bridge.test/exec', BRIDGE_SECRET: 'm'.repeat(32), SHARED_SECRET: SHARED, FOLLOW_URL: 'https://follow.test/exec', FOLLOW_SECRET: 'f'.repeat(32), ...bindings },
    serviceBindings: { INVENTORY: async q => { const t = await q.text(), b = t ? JSON.parse(t) : null; asked.push([new URL(q.url).pathname, b]); if (box.wait) await box.wait; return new MfResponse(b ? JSON.stringify(b.secret === SHARED ? others(b) : { success: false, error: 'Unauthorized.' }) : JSON.stringify({ ok: true, app: 'Inventory', live: true })); } },
    outboundService: async q => { if (box.outside) { const x = await box.outside(q); if (x) return new MfResponse(x); } const b = JSON.parse(await q.text()); if (b.action) { asked.push([new URL(q.url).pathname, b]); if (box.slow) await box.slow; return new MfResponse(JSON.stringify(others(b))); } if (q.url.startsWith('https://follow.test')) { try { return new MfResponse(JSON.stringify(box.follower(b))); } catch (e) { return new MfResponse('oops ' + e.message, { status: 500 }); } } if (box.ok) mails.push(b); return new MfResponse(JSON.stringify({ ok: box.ok })); } });
  const maint = await mf.getD1Database('MAINT_DB'); await maint.prepare('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)').run();
  const http = (path, o) => mf.dispatchFetch('http://inv.test' + path, o), post = (path, b, h) => http(path, { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b), headers: { 'X-Secret': 'i'.repeat(32), ...h } }), ok = async r => { const j = await r.json(); if (!j.ok) throw new Error(j.error); return j.result; };
  return { mf, maint, http, post, mails, asked, box, ok, stop: () => mf.dispose(),
    async start(tabs, notes = {}, forms = {}) { await ok(await post('/import/start', '{}')); for (const [sheet, d] of Object.entries(tabs)) for (let i = 0; i === 0 || i < d.length; i += 700) await ok(await post('/import/rows', { sheet, from: i, rows: d.slice(i, i + 700).map((r, k) => { const g = z => { const o = {}; ((z[sheet] || [])[i + k] || []).forEach((x, c) => { if (x) o[c] = x; }); return Object.keys(o).length ? o : undefined; }, n = g(notes), f = g(forms); r = r.map(pack); return n || f ? { r, n, f } : r; }) })); },
    t: async (what, b) => (await post('/test/' + what, b)).text(), tabs: async reload => (await post('/test/tabs', { reload })).json(),
    api: async (pass, fn, ...args) => (await post('/exec', { fn, args, pass }, { 'CF-Connecting-IP': '1.2.3.4' })).json() };
}

/** The other apps, made up: always the same answer to the same question. Now and then one is "not reachable". */
const num = t => { let h = 7; for (const c of t) h = (h * 31 + c.charCodeAt(0)) % 99991; return h; };
export function others(b) {
  const n = num(JSON.stringify({ ...b, secret: '' })), a = b.action, ok = x => ({ success: true, ...x });
  if (a === 'getSkuList') return ok({ skus: Array.from({ length: 14 }, (_, i) => 'TR-' + i) }); if (a === 'getStockSnapshot') return ok({ updatedAt: '2026-12-25T00:00:00.000Z', monthLabel: 'December - 2026', stocks: Array.from({ length: 14 }, (_, i) => ({ sku: 'TR-' + i, qty: 40 + i, asOf: '25-Dec' })) });
  if (/^production(In|Move)$/.test(a)) return n % 7 === 0 ? { success: false, error: 'The Inventory is away' } : ok({ applied: [], skipped: n % 11 === 0 ? ['TR-1'] : [] }); if (a === 'addSku') return ok({ sku: b.sku, existed: n % 2 === 0 });
  if (a === 'productionProjection') return ok({ savedAt: 1766600000000, savedBy: 'Asha', invAt: '2026-12-25', rows: Array.from({ length: 8 }, (_, i) => ({ sku: i === 7 ? 'SW-9' : 'TR-' + i, linked: i !== 7, code: 'c' + i, name: 'Bag ' + i, blinkit: 5 * i, swiggy: i, zepto: 2, toShip: 9 * i, planned: 3, rate: 1.25 * i })) });
  const items = [...Array.from({ length: 8 }, (_, i) => ({ item: '4202' + i, description: 'TR-' + i, qty: 30 + i, price: 100 + i, ref: '' })), { item: '5903', description: 'Fabric black', qty: 120, price: 88.5, ref: '' }];
  if (a === 'vendorInfo') return ok({ nextPoNumber: '250', company: 'Made Up Ltd', vendor: b.vendor ? { name: b.vendor, whatsapp: '98765 43210', products: items.map(x => ({ item: x.item, description: x.description, rate: x.price })) } : null });
  if (a === 'createPO') return n % 6 === 0 ? { success: false, error: 'busy' } : ok({ poNumber: String(300 + num(b.po.ref) % 600), fileName: 'PO.pdf', pdfBase64: 'UERG', company: 'Made Up Ltd', whatsapp: '' });
  if (a === 'poStatus') return ok({ pos: b.poNumbers.map(no => ({ poNumber: no, vendor: 'Vendor A', status: 'Open', missing: Number(no) % 13 === 0, items: items.map(x => ({ ...x, qty: x.qty + Number(no) % 5 })) })) });
  if (a === 'poForm') return ok({ vendors: [{ name: 'Vendor A' }], nextPoNumber: '250', taxPct: 18, comments: '', contacts: [], shipTo: {}, company: { name: 'Made Up Ltd' } }); if (a === 'vendorPOs') return ok({ vendor: b.vendor, pos: [{ poNumber: '77', status: 'Open', items }, { poNumber: '78', status: 'Closed', items }] });
  if (a === 'getPdf') return ok({ fileName: 'PO.pdf', pdfBase64: 'UERG' }); if (a === 'previewPO') return ok({ html: '<b>PO</b>' }); return ok({ missing: [] });
}
