// The Attendance app in Cloudflare's own local runtime, with a clock and a login that the tests control.
import { Miniflare, Response as MfResponse } from 'miniflare';
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wrap } from '../../../tools/build-gas.mjs';
const here = new URL('../src/index.js', import.meta.url).pathname;
const pack = v => (v instanceof Date || Object.prototype.toString.call(v) === '[object Date]' ? { $d: new Date(v.getTime() + 198e5).toISOString().slice(0, 19) } : v);
export async function attendance(src, bindings = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'att-')), code = join(dir, 'code.js'), entry = join(dir, 'entry.js');
  writeFileSync(code, wrap('attendance', src, 'export default function', `function test_(fn, args) { sessionEmpId_ = t => t; saveSelfie_ = (d, n) => 'https://drive.google.com/file/d/' + n; return API_FUNCTIONS[fn].apply(null, args); }`));
  writeFileSync(entry, `import worker, { Book as B } from ${JSON.stringify(here)};
    const RD = Date; let NOW = 0; globalThis.Date = class extends RD { constructor(...a) { if (a.length) super(...a); else super(Date.now()); } static now() { return NOW || RD.now(); } };
    let U = 0; Object.defineProperty(globalThis.crypto, 'randomUUID', { configurable: true, value: () => 'a' + String(++U).padStart(7, '0') + '-0000-0000-0000-000000000000' });
    export class Book extends B { async fetch(q) { const p = new URL(q.url).pathname; if (!p.startsWith('/test/')) return super.fetch(q); const b = await q.json(); if ('now' in b) NOW = b.now;
      if (p === '/test/call') { let o; try { o = JSON.stringify(await this.run(c => c.test(b.fn, b.args))) ?? 'null'; } catch (e) { o = 'ERR ' + (e && e.message); } return new Response(o); }
      if (p === '/test/tabs') { if (b.reload) this.eng.load(); return Response.json({ tabs: Object.fromEntries([...this.eng.tabs.values()].map(t => [t.name, t.rows.map(r => r.map(v => (v instanceof RD ? { $d: new RD(v.getTime() + 198e5).toISOString().slice(0, 19) } : v)))])), props: Object.fromEntries(this.eng.props) }); }
      if (p === '/test/alarm') { await this.alarm(); return new Response('ok'); } if (p === '/test/sql') return Response.json([...this.eng.sql.exec(b.sql)].map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof ArrayBuffer ? v.byteLength : v])))); } }
    export default { fetch: (q, env, c) => (new URL(q.url).pathname.startsWith('/test/') ? env.BOOK.get(env.BOOK.idFromName('attendance')).fetch(q) : worker.fetch(q, env, c)) };`);
  const js = (await build({ entryPoints: [entry], bundle: true, format: 'esm', write: false, external: ['node:*'], plugins: [{ name: 'code', setup: b => b.onResolve({ filter: /^\.\/code\.js$/ }, () => ({ path: code })) }] })).outputFiles[0].text;
  return start(js, bindings);
}
async function start(js, bindings) {
  const asked = [], maps = { km: 0, calls: [] }, mf = new Miniflare({ modules: true, script: js, compatibilityDate: '2025-09-01', compatibilityFlags: ['nodejs_compat'], durableObjects: { BOOK: { className: 'Book', useSQLite: true } }, d1Databases: ['MAINT_DB'], r2Buckets: ['FILES'],
    bindings: { ALLOWED_ORIGINS: 'https://travalateapp.github.io', IMPORT_SECRET: 'i'.repeat(32), BACKUP_SECRET: 'b'.repeat(32), BRIDGE_URL: 'https://bridge.test/exec', BRIDGE_SECRET: 'm'.repeat(32), ...bindings },
    outboundService: async q => { const b = JSON.parse(await q.text()); if (new URL(q.url).host === 'routes.googleapis.com') { maps.calls.push({ key: q.headers.get('X-Goog-Api-Key'), b }); return new MfResponse(maps.km ? JSON.stringify({ routes: [{ distanceMeters: maps.km * 1000 }] }) : '{"error":{"message":"API key not valid."}}', { status: maps.km ? 200 : 400 }); } asked.push(b); return new MfResponse(JSON.stringify({ ok: true, pdf: Buffer.from('%PDF ' + b.html.length).toString('base64') })); } });
  const maint = await mf.getD1Database('MAINT_DB'); await maint.prepare('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)').run();
  const http = (path, o) => mf.dispatchFetch('http://att.test' + path, o), post = async (path, b) => (await http(path, { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b), headers: { 'X-Secret': 'i'.repeat(32) } })), ok = async r => { const j = await r.json(); if (!j.ok) throw new Error(j.error); return j.result; };
  return { mf, maint, http, asked, maps, post, stop: () => mf.dispose(),
    async start(tabs) { await ok(await post('/import/start', '{}')); for (const [sheet, d] of Object.entries(tabs)) for (let i = 0; i === 0 || i < d.length; i += 700) await ok(await post('/import/rows', { sheet, from: i, rows: d.slice(i, i + 700).map(r => r.map(pack)) })); },
    call: async (now, fn, args) => (await post('/test/call', { now, fn, args })).text(), tabs: async reload => (await post('/test/tabs', { reload })).json(),
    api: async (fn, ...args) => (await post('/exec', { fn, args, pv: 99999999 })).json() };
}
