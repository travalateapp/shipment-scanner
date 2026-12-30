// Portals and all eight apps together in Cloudflare's own local runtime, bound to each other as in wrangler.toml. Made-up people.
import { Miniflare, Response as MfResponse } from 'miniflare';
import { build } from 'esbuild';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wrap } from '../../../tools/build-gas.mjs';
import { hashPassword } from '../../../shared/lib.js';
import { made } from '../../inventory/test/worker.mjs';
import { hashPin } from '../../cashbook/src/index.js';
const at = p => new URL('../../../' + p, import.meta.url).pathname, SRC = { inventory: '../inventory-app/Code.gs,../inventory-app/StockSnapshot.gs', shipment: '../shipment-app/Code.gs', planner: '../blinkit-planner-app/Planner.gs', production: '../production-app/Code.gs', attendance: '../attendance-app/Code.gs' };
export const HOST = a => `https://${a}.travalate.workers.dev`, PO = 'https://script.google.com/macros/s/PO-APP/exec', PRAMIL = 'd569f082-a92e-4032-88a9-388802fdafb7';
export async function world() {
  const dir = mkdtempSync(join(tmpdir(), 'prt-')), po = { asked: [], old: false }, opts = { modules: true, compatibilityDate: '2025-09-01' };
  const js = async (app, plugins = []) => (await build({ entryPoints: [at(`apps/${app}/src/index.js`)], bundle: true, format: 'esm', write: false, external: ['node:*'], plugins })).outputFiles[0].text;
  const outboundService = async q => { const b = JSON.parse(await q.text()); po.asked.push({ url: q.url, ...b }); return new MfResponse(JSON.stringify(po.old || b.secret !== 'po-secret' ? { success: false, error: 'Unknown action.' } : { success: true, pass: 'P' + 'a'.repeat(64) })); };
  const gas = async app => {
    const code = join(dir, app + '.js'); writeFileSync(code, wrap(app, SRC[app], 'export default function'));
    return { ...opts, name: app, routes: [HOST(app).slice(8) + '/*'], script: await js(app, [{ name: 'code', setup: b => b.onResolve({ filter: /^\.\/code\.js$/ }, () => ({ path: code })) }]), compatibilityFlags: ['nodejs_compat'], durableObjects: { BOOK: { className: 'Book', useSQLite: true } }, d1Databases: { MAINT_DB: 'travalbook' }, r2Buckets: { FILES: app },
      bindings: { ALLOWED_ORIGINS: '', IMPORT_SECRET: 'i'.repeat(32), SHARED_SECRET: 's'.repeat(32) }, outboundService, ...(app === 'inventory' || app === 'attendance' ? {} : { serviceBindings: { INVENTORY: 'inventory', ...(app === 'planner' ? { SHIPMENT: 'shipment' } : {}) } }) };
  };
  const table = async (app, more = {}) => ({ ...opts, name: app, routes: [HOST(app).slice(8) + '/*'], script: await js(app), d1Databases: { DB: app, ...(app === 'cashbook' ? { MAINT_DB: 'travalbook' } : {}) }, r2Buckets: { FILES: app }, bindings: { TIMEZONE: 'Asia/Kolkata', ALLOWED_ORIGINS: '', SETTINGS_KEY: 'k'.repeat(32), MAINT_USER: PRAMIL }, ...(app === 'cashbook' ? { compatibilityFlags: ['nodejs_compat'] } : {}), ...more });
  const toml = readFileSync(at('apps/portals/wrangler.toml'), 'utf8'), bound = Object.fromEntries([...toml.matchAll(/binding = "(\w+)"\nservice = "(\w+)"\nentrypoint = "(\w+)"/g)].map(m => [m[1], { name: m[2], entrypoint: m[3] }]));
  const mf = new Miniflare({ workers: await Promise.all([table('portals', { serviceBindings: bound }), table('travalbook'), table('cashbook'), table('control', { serviceBindings: { PRODUCTION: { name: 'production', entrypoint: 'PortalLink' }, SHIPMENT: { name: 'shipment', entrypoint: 'PortalLink' }, PLANNER: { name: 'planner', entrypoint: 'PortalLink' } } }), ...Object.keys(SRC).map(gas)]) });
  for (const app of ['portals', 'travalbook', 'cashbook', 'control']) { const db = await mf.getD1Database('DB', app), from = at(`apps/${app}/migrations/`), sql = readdirSync(from).sort().map(f => readFileSync(from + f, 'utf8')).join('\n').replace(/--.*$/gm, ''); await db.batch(sql.split(';').map(s => s.trim()).filter(Boolean).map(s => db.prepare(s))); }
  const http = (url, o = {}) => mf.dispatchFetch(url, { redirect: 'manual', ...o });
  // The people of each app
  const tb = await mf.getD1Database('DB', 'travalbook'), cb = await mf.getD1Database('DB', 'cashbook'), emp = async (id, name, email, role) => tb.prepare('INSERT INTO employees (id, name, email, password_hash, salt, role, departments, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, name, email, await hashPassword('book-pass', 'salt'), 'salt', role, '[]', '2026-01-01').run();
  await emp(PRAMIL, 'Pramil D', 'pramil@x.test', 'admin'); await emp('emp-asha', 'Asha Verma', 'asha@x.test', 'employee'); await emp('emp-boss', 'Meena Rao', 'meena@x.test', 'admin');
  for (const [id, name, role] of [['cbpramil', 'Pramil', 'OWNER'], ['cbasha', 'Asha', 'STAFF']]) await cb.prepare('INSERT INTO users (id, name, role, pin_hash, salt, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)').bind(id, name, role, hashPin('4321', 's'), 's', '2026-01-01').run();
  const E = ['Employee ID', 'Name', 'PIN', 'Monthly Salary', 'Role', 'Active', 'Join Date', 'Phone'], S = ['ID', 'Name', 'Phone', 'PIN', 'Role', 'Permissions', 'Active'];
  const tabs = {
    attendance: { Employees: [E, ['E002', 'Pramil D', '9999', 1000, 'SUPER_ADMIN', 'Yes', '', ''], ['E010', 'Asha Verma', '9999', 1000, 'EMPLOYEE', 'Yes', '', ''], ['E011', 'Raju', '9999', 1000, 'EMPLOYEE', 'Yes', '', ''], ['E012', 'Gone', '9999', 1000, 'EMPLOYEE', 'No', '', '']], Settings: [['Setting', 'Value', ''], ['Company Name', 'Made Up', '']] },
    production: { Staff: [S, ['S002', 'Pramil D', '', '9999', 'SUPER', '', true], ['S004', 'Asha Verma', '', '9999', 'ADMIN', 'store', '']], Karigars: [['ID', 'Name', 'Phone', 'PIN', 'Active', 'Joined', 'Note', 'Away', 'Team', 'Label', 'Machines'], ['K001', 'Imran', '', '9999', true, '', '', '', '', '', '']], Settings: [['Setting', 'Value', ''], ['PO App URL', PO, ''], ['PO App Secret', 'po-secret', '']] },
    planner: { 'Planner Users': [['User ID', 'Name', 'PIN', 'Role', 'Active'], ['pramil', 'Pramil', '9999', 'Super Admin', 'Yes'], ['asha', 'Asha', '9999', 'Viewer', 'Yes']] },
    inventory: { ...made(new Date(Date.now() + 198e5).toISOString().slice(0, 10), 3).tabs, Employees: [['Employee Name', 'PIN', 'Admin', 'Status'], ['Pramil', '4012', true, ''], ['Asha', '7788', false, ''], ['Old', '1111', false, 'DISABLED']] },
    shipment: { EMPLOYEES: [['NAME', 'PIN', 'ROLE', 'STATUS', 'MODULES'], ['Pramil', '4012', 'admin', 'enabled', ''], ['Asha', '7788', 'employee', 'enabled', 'SHIPMENTS_VIEW']], SKU_MASTER: [['INVENTORY_SKU', 'SKU', 'AMAZON_SKU', 'AMAZON', 'BLINKIT', 'SWIGGY', 'ZEPTO', 'WEIGHT_PER_UNIT', 'BLINKIT_ITEM_ID', 'SWIGGY_ITEM_ID', 'ZEPTO_ITEM_ID', 'TAX'], ['TR-1', 'TR1', '', '', 890, '', 742, 1, 77, 'S1', 924, 18], ['TR-200', 'TR200', '', '', '8902', '', '', 1, '78', 'S200', '', '']], ...Object.fromEntries([['PORTAL_DN', ['Platform', 'DNNo', 'Classification', 'RefPO', 'Amount', 'DNDate', 'ScrapedAt']], ['PORTAL_DN_LINES', ['Platform', 'RefNo', 'DNNo', 'DNDate', 'DNTotal', 'UPC', 'Qty', 'Amount', 'Reason', 'Remark']], ['PORTAL_GRN', ['Platform', 'RefNo', 'OrderedQty', 'ReceivedQty', 'GRNDate', 'ScrapedAt']], ['PORTAL_GRN_LINES', ['Platform', 'RefNo', 'UPC', 'ItemCode', 'OrderedQty', 'GRNQty']], ['PORTAL_PAYMENTS', ['Platform']]].map(([t, h]) => ['QC/' + t, t === 'PORTAL_DN' ? [h, ['Swiggy', 'FC1', 'Purchase Return', '', 118, '2026-12-01', '2026-12-29 18:58']] : t === 'PORTAL_DN_LINES' ? [h, ['Blinkit', '5550001', 'D1', '2026-12-02', 1180, '890', 10, 1000, 'Short Quantity', 'SHORT']] : t === 'PORTAL_GRN' ? [h, ['Blinkit', '5550001', 50, 40, '2026-12-02', '2026-12-29 18:58']] : [h]])) },
  };
  for (const [app, t] of Object.entries(tabs)) for (const [step, b] of [['start', {}], ...Object.entries(t).map(([sheet, rows]) => ['rows', { sheet, from: 0, rows }]), ...(app === 'production' ? [['finish', { live: true }]] : [])]) { const j = await (await http(HOST(app) + '/import/' + step, { method: 'POST', headers: { 'X-Secret': 'i'.repeat(32) }, body: JSON.stringify(b) })).json(); if (!j.ok) throw new Error(app + ': ' + j.error); }
  /** A browser at Portals, with its cookie. */
  const visitor = () => { let cookie = ''; const p = {
    async call(fn, ...args) { const r = await http(HOST('portals') + '/api', { method: 'POST', headers: { Origin: HOST('portals'), Cookie: cookie, 'CF-Connecting-IP': '1.2.3.4' }, body: JSON.stringify({ fn, args }) }), c = r.headers.get('Set-Cookie'); if (c) { p.raw = c; cookie = c.split(';')[0]; } return r.json(); },
    async ok(...a) { const j = await p.call(...a); if (!j.ok) throw new Error(j.error); return j.result; },
    go: app => http(HOST('portals') + '/go/' + encodeURIComponent(app), { headers: { Cookie: cookie } }), use: c => { cookie = c; }, get cookie() { return cookie; },
    /** Presses a block; gives what the app then keeps in the browser. */
    async open(app) { const r = await p.go(app); if (r.status !== 302) throw new Error(/<p>(.*?)<\/p>/.exec(await r.text())[1]); const to = r.headers.get('Location'), t = await (await http(to)).text(), m = /\}\)\((\{.*\})\);/.exec(t); if (!m) throw new Error(t); return { to, ...JSON.parse(m[1]) }; } }; return p; };
  const app = async (name, fn, args, more = {}) => (await http(HOST(name) + (/travalbook|cashbook|control/.test(name) ? '/api' : '/exec'), { method: 'POST', body: JSON.stringify({ fn, args, pv: '9', ...more }) })).json();
  return { mf, http, visitor, app, po, tb, stop: () => mf.dispose() };
}
