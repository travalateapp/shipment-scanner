// Every function that a page can call is in the list of its app (shared/rights), so nothing is open by mistake, and nobody loses anything
// when their permissions are saved for the first time as they were.   node shared/rights/rights.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import APPS from './apps.js';
import { ADMIN, clean, hidden, may, refuse, show } from './engine.js';
const file = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8'), words = s => s.replace(/\/\*[\s\S]*?\*\//g, '').match(/[A-Za-z]\w*/g);
const table = (p, name) => words(new RegExp('^const ' + name + ' = \\{([\\s\\S]*?)^\\};', 'm').exec(file(p))[1].replace(/\/\/.*$/gm, ''));
const picked = p => { const s = file(p), all = [...s.matchAll(/pick\(\w+, '([^']+)'\)/g)].flatMap(m => words(m[1])); return all.concat([...s.matchAll(/(\w+): base64File/g)].map(m => m[1])); };
const control = () => { const s = file('apps/control/src/index.js'), b = /^const api = \{([\s\S]*?)^\};/m.exec(s)[1]; return words(b.split('\n')[1]).concat([...b.matchAll(/^  (?:async )?(\w+)(?:\(cx|: (?:async )?\(cx)/gm)].map(m => m[1])); };
const CALLS = { attendance: table('../attendance-app/Code.gs', 'API_FUNCTIONS'), production: table('../production-app/Code.gs', 'API_FUNCTIONS'), planner: table('../blinkit-planner-app/Planner.gs', 'API_FUNCTIONS'), shipment: table('../shipment-app/Code.gs', 'PAGE_API_'), inventory: table('../inventory-app/Code.gs', 'PAGE_API_'),
  cashbook: picked('apps/cashbook/src/index.js'), travalbook: picked('apps/travalbook/src/index.js'), control: control() };
for (const [id, app] of Object.entries(APPS)) {
  const calls = CALLS[id].filter(f => f !== 'maintCall'), ids = new Map(app.parts.map(p => [p.id, p])); assert.ok(calls.length > 15, id);
  assert.deepEqual(calls.filter(f => !Object.hasOwn(app.need, f)), [], id + ': not in cloud/shared/rights/' + id + '.js'); assert.deepEqual(Object.keys(app.need).filter(f => !f.startsWith('/') && !calls.includes(f)), [], id + ': in the list, but no longer in the app');
  for (const [f, n] of Object.entries(app.need)) for (const need of typeof n === 'function' ? [n([]), n(['t', { id: 1, machine: 1, type: 'TALLY', adminCode: 1 }]), n([{ adminCode: 1, type: 'TALLY' }])] : [n]) if (need && need !== ADMIN) for (const k of need.split('|')) {
    const [p, a] = k.split('.'), part = ids.get(p); assert.ok(part, `${id} ${f}: ${k}`); assert.ok(a === 'v' ? part.lv.includes('v') : a === 'e' ? part.lv.includes('e') : (part.acts || []).some(x => x[0] === a), `${id} ${f}: ${k}`); }
  // Everything that can be given opens something
  for (const p of app.parts) { const all = { [p.id]: 2, ...Object.fromEntries((p.acts || []).map(a => [p.id + '.' + a[0], 1])) }, r = clean(app, all); assert.equal(r[p.id], p.lv.includes('e') ? 2 : 1); if (!/^(stay|own|men|women)$/.test(p.id)) assert.ok(calls.some(f => app.need[f] !== '' && !refuse(app, r, f, [])), id + ' ' + p.id); hidden(app, r).forEach(s => assert.ok(!/[{}<,]/.test(s), s)); }
  assert.ok(refuse(app, {}, 'somethingNew', [])); assert.equal(may({}, ''), true); console.log('ok  ' + id + ': ' + calls.length + ' functions, ' + app.parts.length + ' parts');
}
// What somebody has today → what is shown in Portals → what the app then keeps: the same again
const again = (id, n) => { const r = clean(APPS[id], APPS[id].from(n)); return { r, n: APPS[id].to(r, n) }; }, sorted = a => [...a].sort();
const SM = 'SHIPMENT_CREATION SKU_MASTER SKU_MASTER_DELETE SHIPMENTS_VIEW SHIPMENT_BOX_DETAILS SHIPMENT_LABELS SHIPMENT_EDIT SHIPMENT_BALANCE SHIPMENT_POD SHIPMENT_ADJUST RO_INVOICE TALLY_EXCEL RO_EWAYBILL RO_EDIT SHIPMENT_DELETE SHIPMENT_GRN_DN PORTAL_UPDATE DN_TALLY_ENTRY WAREHOUSES INVENTORY_LIVE_SNAPSHOT EXTENDED_SESSION_TIMEOUT SKU_LABEL_PRINT'.split(' ');
for (const perms of [SM, ['SHIPMENTS_VIEW', 'SHIPMENT_POD'], ['SHIPMENT_CREATION']]) assert.deepEqual(sorted(again('shipment', { role: 'employee', perms }).n.perms), sorted(perms));
assert.equal(again('shipment', { role: 'employee', perms: [] }).n.role, 'viewer');
const AT = table('../attendance-app/Code.gs', 'API_FUNCTIONS') && [...file('../attendance-app/Code.gs').matchAll(/^  \{ key: '(\w+)', label/gm)].map(m => m[1]); assert.ok(AT.length >= 16); assert.deepEqual(sorted(again('attendance', { role: 'ADMIN', perms: AT }).n.perms), sorted(AT));
const PR = [...new RegExp('^const PERMS = \\{([\\s\\S]*?)^\\};', 'm').exec(file('../production-app/Code.gs'))[1].matchAll(/^  (\w+):/gm)].map(m => m[1]); assert.deepEqual(sorted(again('production', { role: 'ADMIN', perms: PR }).n.perms), sorted(PR));
for (const p of PR) { const got = again('production', { role: 'ADMIN', perms: [p] }).n.perms; if (!['profit', 'oldentry', 'machinesetup'].includes(p)) assert.ok(got.includes(p), p + ' → ' + got); }
for (const [id, role] of [['planner', 'Planner'], ['planner', 'Viewer'], ['inventory', 'employee'], ['cashbook', 'STAFF'], ['travalbook', 'employee']]) assert.equal(again(id, { role, perms: [] }).n.role, role);
for (const [id, role] of [['planner', 'Admin'], ['inventory', 'admin'], ['cashbook', 'OWNER'], ['travalbook', 'admin'], ['shipment', 'admin'], ['production', 'SUPER'], ['attendance', 'SUPER_ADMIN']]) assert.equal(show(APPS[id], null, { role, perms: [] }).full, true);
console.log('ok  what people have today stays the same when it is saved here');
