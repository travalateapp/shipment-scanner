// One sign-in for all apps: every app is really opened from Portals, as the right person, and closed again.
import assert from 'node:assert/strict';
import { HOST, PO, world } from './world.mjs';
const w = await world(), done = m => console.log('ok  ' + m), P = w.visitor(), A = w.visitor(), no = async (p, re) => { await assert.rejects(async () => { const r = await p; if (r && r.ok === false) throw new Error(r.error); }, re); };

assert.deepEqual(await P.ok('home'), { signedIn: false, setup: true });
await no(P.call('owner', 'meena@x.test', 'book-pass', 'meena', 'secret-1'), /Only Pramil/); await no(P.call('owner', 'pramil@x.test', 'wrong', 'pramil', 'secret-1'), /Incorrect password/); await no(P.call('owner', 'pramil@x.test', 'book-pass', 'pramil', '123'), /at least 6/);
let me = await P.ok('owner', 'pramil@x.test', 'book-pass', 'Pramil', 'secret-1'); assert.equal(me.admin, true); assert.equal(me.apps.length, 9); assert.match(P.raw, /^__Host-portals=[0-9a-f]{64}; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/);
assert.equal((await w.tb.prepare('SELECT COUNT(*) AS n FROM sessions').first()).n, 0); done('the first login: only Pramil, with his TravalBook password; he gets all his apps at once');

const L = await P.ok('logins'); assert.deepEqual(L.away, []); const asha = L.suggestions.find(s => s.name === 'Asha Verma'); assert.deepEqual(Object.keys(asha.logins).sort(), ['attendance', 'cashbook', 'inventory', 'planner', 'production', 'shipment', 'travalbook']); assert.ok(!L.suggestions.some(s => /Pramil|Gone|Old/.test(s.name))); assert.ok(L.suggestions.some(s => s.name === 'Imran'));
assert.ok(!/9999|4012|7788|hash|salt/i.test(JSON.stringify(L))); done('suggested people: found by name in all apps, nobody switched off, and no PIN ever leaves an app');
const access = Object.fromEntries(Object.entries(asha.logins).map(([a, l]) => [a, l[0].id])); delete access.cashbook;
await no(P.call('savePerson', { name: 'Asha', user: 'pramil', password: 'asha-pass', access }), /already taken/); await no(P.call('savePerson', { name: 'Asha', user: 'asha', password: 'x', access }), /at least 6/);
let people = (await P.ok('savePerson', { name: 'Asha Verma', user: 'asha', password: 'asha-pass', access })).people, a = people.find(p => p.user === 'asha'); assert.ok(!/hash|salt/.test(JSON.stringify(people)));
await no(A.call('login', 'asha', 'nope'), /Wrong User ID or password/); await no(A.call('login', 'nobody', 'nope'), /Wrong User ID or password/);
me = await A.ok('login', ' ASHA ', 'asha-pass'); assert.deepEqual(me.apps.map(x => x.id), ['travalbook', 'inventory', 'shipment', 'planner', 'production', 'attendance']); done('Asha signs in and sees only her apps');
for (const x of [['people'], ['logins'], ['savePerson', { ...a, admin: true }], ['removePerson', a.id], ['saveLink', { name: 'x', url: 'https://x.test' }], ['removeLink', 'x']]) await no(A.call(...x), /Only an admin/); await no(w.visitor().call('people'), /sign in again/); await no(A.open('cashbook'), /do not have access/); await no(A.open('po'), /do not have access/); done('she cannot change people or open other apps');
await A.ok('saveBlocks', ['production', 'inventory']); assert.deepEqual((await A.ok('home')).apps.map(x => x.id), ['production', 'inventory', 'travalbook', 'shipment', 'planner', 'attendance']); assert.equal((await P.ok('home')).apps[0].id, 'travalbook'); done('the order of the blocks is kept for each person');

// Every app, really signed in
const test = {
  travalbook: async k => { const r = await w.app('travalbook', 'validateSession', [k.local.dtt_session_token]); return r.result && r.result.employee.name; },
  cashbook: async k => { const r = await w.app('cashbook', 'resume', [k.local.cashbook_token]); return r.ok && r.result.user.name; },
  attendance: async k => { const r = await w.app('attendance', 'myRequests', [k.local.att_token]); return r.ok ? k.local.att_emp : assert.match(r.error, /SESSION_EXPIRED/); },
  production: async k => { const r = await w.app('production', 'getHome', [k.local.prod_token]); return r.ok ? r.result.profile.name : assert.match(r.error, /SESSION_EXPIRED/); },
  planner: async k => { const r = await w.app('planner', 'listUsers', [k.local.bp_token]); return r.ok ? 'admin' : /permission/.test(r.error) ? 'viewer' : assert.match(r.error, /SESSION_EXPIRED/); },
  inventory: async k => { const r = await w.app('inventory', 'getSkuCategories_', [], { pass: k.local.ti_pass }); return /sign in with your PIN/.test(r.error) ? '' : JSON.parse(k.tab.ti_portal).name; },
  shipment: async k => { const n = JSON.parse(k.tab.tsm_session_v1).name, r = await w.app('shipment', 'getEmployeeSession', [n], { pass: k.local.sm_pass }); return r.ok && r.result.success ? n + ' ' + r.result.modules.length : assert.match(r.error, /sign in with your PIN/); },
};
const expect = { travalbook: 'Asha Verma', attendance: 'E010', production: 'Asha Verma', planner: 'viewer', inventory: 'Asha', shipment: 'Asha 1' }, kept = {};
for (const app of Object.keys(expect)) { const k = kept[app] = await A.open(app); assert.equal(new URL(k.to).origin, HOST(app)); assert.equal(await test[app](k), expect[app], app); assert.match(await (await w.http(k.to)).text(), /already used/); assert.ok(!/9999|7788/.test(JSON.stringify(k))); }
done('all her apps open signed in as herself, with her own rights; a link works only once');
const boss = {}; for (const app of ['travalbook', 'cashbook', 'attendance', 'production', 'planner', 'inventory', 'shipment']) { boss[app] = await P.open(app); assert.ok(await test[app](boss[app]), app); }
assert.equal(await test.planner(boss.planner), 'admin'); assert.equal(boss.cashbook.local.cb_last, null); assert.equal(JSON.parse(boss.inventory.tab.ti_portal).isAdmin, true); done('Pramil too, also the Cash Book');

// The Control Room: Pramil has it, and only he gives it to others
const ctl = k => w.app('control', 'home', [k.local.control_token]), room = await P.open('control'); assert.equal((await ctl(room)).ok, true); await no(A.open('control'), /do not have access/);
{ const db = await w.mf.getD1Database('DB', 'portals'), set = (x, admin) => db.prepare('UPDATE people SET access = ?, admin = ? WHERE id = ?').bind(JSON.stringify(x), admin, a.id).run(), plain = a.access, M = w.visitor(), of = (r, u) => r.people.find(p => p.user === u);
  await set({ ...plain, control: 'owner' }, 1); await no(A.open('control'), /do not have access/); await set(plain, 1); // asha is an admin now
  assert.ok(!(await A.ok('people')).apps.some(x => x.id === 'control')); assert.ok((await P.ok('people')).apps.some(x => x.id === 'control' && x.owner && !x.login)); assert.equal((await P.ok('logins')).logins.control, undefined);
  let m = of(await A.ok('savePerson', { name: 'Mona', user: 'mona', password: 'secret-m', access: { control: '1' } }), 'mona'); assert.equal(m.access.control, undefined); await M.ok('login', 'mona', 'secret-m'); await no(M.open('control'), /do not have access/);
  assert.equal(of(await A.ok('savePerson', { ...a, admin: true, access: { ...plain, control: '1' } }), 'asha').access.control, undefined); await no(A.open('control'), /do not have access/); done('another admin can give the Control Room to nobody, not even to themselves');
  m = of(await P.ok('savePerson', { ...m, access: { control: '1' } }), 'mona'); assert.equal(m.access.control, 'staff'); assert.ok((await M.ok('home')).apps.some(x => x.id === 'control')); const hers = await M.open('control'); assert.equal((await ctl(hers)).ok, true); done('Pramil gives it, and it opens');
  m = of(await A.ok('savePerson', { ...m, name: 'Mona S', access: {} }), 'mona'); assert.equal(m.access.control, 'staff'); await no(A.call('savePerson', { ...m, password: 'taken-over' }), /Only Pramil can set a new password/); assert.equal((await ctl(hers)).ok, true); done('another admin cannot take it away, nor sign in as somebody who has it');
  m = of(await P.ok('savePerson', { ...m, access: {} }), 'mona'); assert.equal(m.access.control, undefined); await no(ctl(hers), /from Portals again/); await no(M.open('control'), /do not have access/); assert.equal((await ctl(room)).ok, true); done('Pramil takes it away: the open tab ends at once, his own stays');
  const own = of(await P.ok('people'), 'pramil'); assert.equal(own.access.control, 'owner'); await P.ok('savePerson', own); assert.equal((await ctl(room)).ok, true); await P.ok('removePerson', m.id); await set(plain, 0); }

// The Inventory asks for a PIN with admin work: the word stands for the PIN of the person who is signed in
const W = '@portal-pin', admin = (pass, ...x) => w.app('inventory', 'verifyAdminCode', x.length ? x : [W], { pass });
assert.equal((await admin(boss.inventory.local.ti_pass)).result.valid, true); assert.equal((await admin(kept.inventory.local.ti_pass)).result.valid, false); assert.match((await admin('f'.repeat(64))).error, /sign in/);
const typed = await w.app('inventory', 'loginEmployeeSession', ['Pramil', '4012']); assert.ok(typed.pass); assert.equal((await admin(typed.pass)).result.valid, false); done('Inventory admin work needs no PIN again for Pramil; the word does nothing for others or for a login made with a PIN');

let r = await P.go('po'); assert.equal(r.headers.get('Location'), PO + '?portal=P' + 'a'.repeat(64)); assert.equal(w.po.asked.at(-1).action, 'portalPass'); w.po.old = true; assert.equal((await P.go('po')).headers.get('Location'), PO); done('the PO App opens with a pass; an older PO App opens as it is');
await no(P.call('saveLink', { name: 'QC', url: 'javascript:alert(1)' }), /https/); const [link] = await P.ok('saveLink', { name: 'QC Issues Tracker', url: 'https://script.google.com/qc' }); people = (await P.ok('people')).people;
const pr = people.find(p => p.owner); await P.ok('savePerson', { ...pr, access: { ...pr.access, ['link:' + link.id]: '1' } }); assert.equal((await P.go('link:' + link.id)).headers.get('Location'), 'https://script.google.com/qc'); assert.equal((await P.ok('home')).apps.at(-1).name, 'QC Issues Tracker'); await no(A.open('link:' + link.id), /do not have access/); done('other links get a block');

// Not reachable from outside
for (const app of ['travalbook', 'inventory', 'attendance']) for (const path of ['/list', '/open', '/portal/ask', '/portal/use?code=x', '/portal/open']) { const x = await w.http(HOST(app) + path, { method: 'POST', body: '{"step":"list","b":{}}' }); assert.equal(x.status, 404, app + path); }
assert.match(await (await w.http(HOST('inventory') + '/portal?code=' + '0'.repeat(64))).text(), /already used/); assert.equal((await w.http(HOST('portals') + '/api', { method: 'POST', headers: { Origin: 'https://evil.test', Cookie: P.cookie }, body: '{"fn":"home"}' })).status, 403); done('nobody can ask the apps for a login from the internet');

// Taking access away, signing out
delete access.production; a = (await P.ok('savePerson', { ...a, access })).people.find(p => p.user === 'asha'); assert.ok(!(await test.production(kept.production))); assert.ok(await test.planner(kept.planner)); assert.ok(await test.production(boss.production)); await no(A.open('production'), /do not have access/); done('an app taken away is closed at once in the open tab, only that one and only for her');
const A2 = w.visitor(); await A2.ok('login', 'asha', 'asha-pass'); const second = { planner: await A2.open('planner'), travalbook: await A2.open('travalbook'), inventory: await A2.open('inventory') };
await A.ok('logout'); await new Promise(x => setTimeout(x, 700)); for (const app of ['travalbook', 'attendance', 'planner', 'inventory', 'shipment']) assert.ok(!(await test[app](kept[app])), app); for (const app of Object.keys(second)) assert.ok(await test[app](second[app]), app); assert.equal((await A.ok('home')).signedIn, false); done('signing out closes the apps opened from this computer, not those of another one');
await P.ok('savePerson', { ...a, active: false }); for (const app of Object.keys(second)) assert.ok(!(await test[app](second[app])), app); await no(A2.call('saveBlocks', []), /sign in again/); await no(A.call('login', 'asha', 'asha-pass'), /switched off/); done('a login that is switched off ends everywhere');
await P.ok('savePerson', { ...a, active: true, password: 'asha-new' }); await no(A.call('login', 'asha', 'asha-pass'), /Wrong/); await A.ok('login', 'asha', 'asha-new'); await no(A.call('changePassword', 'x', 'asha-3rd'), /current password is wrong/); await A.ok('changePassword', 'asha-new', 'asha-3rd'); await A2.ok('login', 'asha', 'asha-3rd');
await w.tb.prepare("UPDATE employees SET active = 0 WHERE id = 'emp-asha'").run(); await no(A.open('travalbook'), /no longer active in TravalBook/); done('passwords; a login switched off inside an app does not open');
await no(P.call('savePerson', { ...pr, admin: false }), /your own admin/); await no(P.call('removePerson', pr.id), /cannot be removed/); await P.ok('savePerson', { ...a, admin: true }); await no(A.call('savePerson', { ...pr, password: 'hacked-1' }), /Only Pramil/); await no(A.call('removePerson', pr.id), /cannot be removed/); await P.ok('removePerson', a.id); assert.equal((await A.ok('home')).signedIn, false); done('Pramil can never be locked out by another admin');
const X = w.visitor(); for (let i = 0; i < 8; i++) await no(X.call('login', 'pramil', 'guess' + i), /Wrong/); await no(X.call('login', 'pramil', 'secret-1'), /Too many/); await X.ok('owner', 'pramil@x.test', 'book-pass', 'pramil', 'secret-2'); assert.equal((await P.ok('home')).signedIn, false); assert.equal((await X.ok('home')).apps.length, 10); done('wrong passwords are stopped after 8; Pramil sets a new one with his TravalBook login');
await w.stop();
