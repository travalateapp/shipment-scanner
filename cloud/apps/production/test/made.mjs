// A made-up factory that has been working for a while on the old server: its tabs and settings.
process.env.TZ = 'Asia/Kolkata'; process.env.CACHE = 'all'; globalThis.__maintSheet ||= { getSheets: () => [{ getRange: () => ({ getValue: () => 'OFF', getValues: () => [['', '', '']] }) }] };
import { others, SRC } from './worker.mjs'; import { world, NOLOGIN } from './world.mjs';
export async function made(seed = 3, steps = 60) {
  const { app, sheets } = await import('../../../test/old-app.mjs'); sheets.on = true; const f0 = globalThis.__fetch; globalThis.__fetch = (u, o = {}) => { const t = JSON.stringify(o.payload ? others(JSON.parse(o.payload)) : { ok: true, app: 'Inventory', live: true }); return { getResponseCode: () => 200, getContentText: () => t }; };
  const old = app(SRC, {}); old.props.INV_MOVED = '1'; let id = 0; { const D = old.eval('DriveApp'); D.createFolder = () => ({ getId: () => 'F' }); D.getFolderById = D.getRootFolder = () => ({ createFile: () => ({ getId: () => 'drivephoto' + String(++id).padStart(20, '0') }) }); D.getFileById = () => { throw new Error('gone'); }; old.eval('Utilities').newBlob = b => b; }
  const go = src => { const f = old.build(src); f.reset(); return f.go(); }; go('setup()'); const put = (k, v) => { old.sheets.Settings.d.find(y => y[0] === k)[1] = v; }; put('Inventory App URL', 'https://script.google.com/macros/s/inv/exec'); put('Inventory Secret', 's'.repeat(32)); put('Daily Task Secret', 'dtdtdtdtdt');
  const T = {}, call = async (fn, args, extra) => { const j = JSON.parse(go('doPost({ postData: { contents: ' + JSON.stringify(JSON.stringify(extra || { fn, args })) + ' } }).getContent()')); return j.ok ? j.result : null; };
  const act = async (who, fn, ...a) => (who === 'job' ? go('syncInventory()') : who === 'dt' ? call('', [], { dt: 1, secret: 'dtdtdtdtdt', action: fn, lines: a[0] }) : call(fn, NOLOGIN.includes(fn) ? a : [T[who], ...a]));
  const sign = async () => { for (const [id, pin] of [['S001', '1234'], ['S002', '2222'], ['S003', '3333'], ['S004', '4444'], ['K001', '5001'], ['K002', '5002']]) { const r = await call('login', [id, pin]); if (r) T[id] = r.token; } };
  const w = world({ seed, today: () => new Date(Date.now() + 198e5).toISOString().slice(0, 10), act }); await sign(); await w.build(); await sign(); await w.look(); for (let i = 0; i < steps; i++) { await w.step(); if (i % 5 === 4) await w.peek(); } await w.look();
  globalThis.__fetch = f0; return { tabs: Object.fromEntries(Object.entries(old.sheets).map(([k, v]) => [k, v.d])), props: old.props, T };
}
