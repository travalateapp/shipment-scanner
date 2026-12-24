// What is new on Cloudflare: the sign-in lock, the night jobs, the emails, the secret of the other apps, the nightly copy.
import assert from 'node:assert/strict';
import { inventory, made, SHARED } from './worker.mjs';
const done = m => console.log('ok  ' + m), at = s => Date.parse(s + '+05:30'), today = '2026-12-31', app = await inventory(), m = made(today, 3), clock = now => app.t('tabs', { now });
await assert.rejects(async () => app.ok(await app.post('/import/start', '{}', { 'X-Secret': 'x'.repeat(32) })), /Not allowed/);
await clock(at('2026-12-31T10:00:00')); await app.start(m.tabs, m.notes); const raw = async (b, ip = '9.9.9.9') => (await app.post('/exec', b, { 'CF-Connecting-IP': ip })).json(), J = JSON.stringify;

// ---- the lock
for (const fn of ['getInventorySnapshot', 'getDashboardData', 'getCurrentStock', 'getFavorites', 'processInventoryEntry', 'addNewSKU', 'getAllEntriesForAdmin', 'verifyAdminCode', 'editTransactionGroup', 'resetEmployeePin']) for (const pass of [undefined, '', 'x', 'a'.repeat(64), { a: 1 }]) assert.match((await app.api(pass, fn, 'x')).error, /sign in/, fn);
assert.match((await app.api(undefined, 'maintCall', 'p', 'getInventorySnapshot', [])).error, /sign in/); assert.match((await app.api(undefined, 'constructor')).error, /sign in/);
let r = await app.api(undefined, 'getFormInitData'); assert.equal(r.result.skus.length, m.all.length); assert.ok(!J(r).includes('1111')); assert.equal((await app.api(undefined, 'maintStatus')).result, false);
r = await app.api(undefined, 'loginEmployeeSession', 'Asha', '9999'); assert.equal(r.result.success, false); assert.equal(r.pass, undefined); r = await app.api(undefined, 'loginEmployeeSession', 'Old', '4444'); assert.equal(r.result.success, false); assert.equal(r.pass, undefined);
r = await app.api(undefined, 'loginEmployeeSession', 'Asha', '2222'); assert.equal(r.result.success, true); const asha = r.pass; assert.match(asha, /^[0-9a-f]{64}$/); r = await app.api(undefined, 'loginEmployeeSession', 'Pramil', '1111'); const boss = r.pass; assert.equal(r.result.isAdmin, true);
assert.equal((await app.api(asha, 'getInventorySnapshot')).result.success, true); assert.equal((await app.api(asha, 'getInventorySnapshot')).result.inProduction !== undefined, true); assert.ok(!(await app.t('sql', { sql: 'SELECT * FROM passes' })).includes(asha));
assert.equal((await app.api(asha, 'processInventoryEntry', { date: today, type: 'In', employee: 'Asha', items: [{ sku: m.skus[0], qty: 5, comment: 'x' }] })).result.success, true);
await app.api(boss, 'setEmployeeStatus', '1111', 'Asha', false); assert.match((await app.api(asha, 'getDashboardData')).error, /sign in/); await app.api(boss, 'setEmployeeStatus', '1111', 'Asha', true); assert.equal((await app.api(asha, 'getDashboardData')).result.success, true);
done('without a PIN nobody sees stock or saves anything; a disabled employee is out at once');
for (let i = 0; i < 10; i++) assert.equal((await raw({ fn: 'loginEmployeeSession', args: ['Pramil', '000' + i] }, '7.7.7.7')).result.success, false);
assert.match((await raw({ fn: 'loginEmployeeSession', args: ['Pramil', '1111'] }, '7.7.7.7')).error, /Too many/); assert.equal((await raw({ fn: 'loginEmployeeSession', args: ['Pramil', '1111'] }, '7.7.7.8')).result.success, true);
for (let k = 0; k < 6; k++) for (let i = 0; i < 9; i++) await raw({ fn: 'loginEmployeeSession', args: ['Pramil', '0000'] }, `6.6.${k}.1`);
assert.match((await raw({ fn: 'loginEmployeeSession', args: ['Asha', '2222'] }, '5.5.5.5')).error, /Too many/); assert.equal((await app.api(asha, 'loginEmployeeSession', 'Asha', '2222')).result.success, true);
await clock(at('2026-12-31T10:16:00')); assert.equal((await raw({ fn: 'loginEmployeeSession', args: ['Asha', '2222'] }, '5.5.5.5')).result.success, true); done('guessing PINs: stopped after 10; phones that signed in before are not affected');
{ const b = { fn: 'processInventoryEntry', rid: 'same-tap-1234', pass: asha, args: [{ date: today, type: 'In', employee: 'Asha', items: [{ sku: m.skus[1], qty: 1 }] }] }, n = async () => (await clock(at('2026-12-31T10:17:00')), (await app.tabs()).Transactions.length), a = await n(); await raw(b); await raw(b); assert.equal(await n(), a + 1); done('tapped twice: saved once'); }

// ---- the other apps
for (const secret of [undefined, '', 'XXXX', 'x'.repeat(32)]) assert.equal((await raw({ secret, action: 'getSkuList' })).error, 'Unauthorized.'); assert.equal((await raw({ secret: SHARED, action: 'getSkuList' })).skus.length, m.all.length);
{ const none = await inventory({ SHARED_SECRET: '' }); await none.start(m.tabs); for (const secret of [undefined, '', null, 'XXXX']) assert.equal((await (await none.post('/exec', { secret, action: 'getSkuList' })).json()).error, 'Unauthorized.'); await none.stop(); } done('Shipment Manager, Karigar and Planner: only with the shared secret');

// ---- Maintenance Mode
await app.maint.prepare("INSERT INTO meta VALUES ('maint_on', '1')").run(); await clock(at('2026-12-31T11:00:00')); assert.match((await app.api(asha, 'getDashboardData')).error, /Maintenance Mode On/); assert.equal((await raw({ secret: SHARED, action: 'getStockSnapshot' })).success, true);
{ const pass = (await app.api(asha, 'maintUnlock', '1111')).result; assert.equal((await app.api(asha, 'maintCall', pass, 'getDashboardData', [])).result.success, true); assert.match((await app.api(asha, 'maintCall', 'no', 'getDashboardData', [])).error, /Maintenance/); }
await app.maint.prepare("UPDATE meta SET value = '0'").run(); await clock(at('2026-12-31T11:01:00')); assert.equal((await app.api(asha, 'getDashboardData')).result.success, true); done('Maintenance Mode closes it for everyone but Pramil; the other apps go on');

// ---- the night: 31 December to 1 January
const alarm = async s => { await clock(at(s)); return new Date(Number(await app.t('alarm', {})) + 198e5).toISOString().slice(0, 16); }, T = async () => app.tabs(), log = async d => (await T()).Stock_Snapshot_Log.filter(x => String((x.r[0] || {}).$d || '').startsWith(d)).length;
await alarm('2026-12-31T23:45:01'); assert.equal(await log(today), 0); done('a test copy does no night jobs');
await clock(at('2026-12-31T12:00:00')); assert.equal((await app.ok(await app.post('/import/finish', { live: true }))).live, true); await assert.rejects(async () => app.ok(await app.post('/import/start', '{}')), /live/);
assert.equal(await alarm('2026-12-31T23:00:10'), '2026-12-31T23:45'); assert.equal(await log(today), 0); assert.equal(await alarm('2026-12-31T23:45:02'), '2027-01-01T00:01'); assert.ok(await log(today) > 20); const n1 = await log(today); await alarm('2026-12-31T23:50:00'); assert.equal(await log(today), n1);
assert.equal(await alarm('2027-01-01T00:01:01'), '2027-01-01T00:02'); let t = await T(); assert.ok(t['January-27']); assert.equal(t['January-27'][0].r.length, 7); assert.equal(await alarm('2027-01-01T00:02:01'), '2027-01-01T01:02');
r = (await app.api(asha, 'getInventorySnapshot')).result; assert.equal(r.monthLabel, 'January - 2027'); assert.deepEqual(r.dates.slice(-2), ['31-Dec', '01-Jan']); assert.equal((await app.api(asha, 'processInventoryEntry', { date: '2027-01-01', type: 'In', employee: 'Asha', items: [{ sku: m.skus[0], qty: 3 }] })).result.success, true);
await alarm('2027-01-02T00:02:09'); r = (await app.api(asha, 'getInventorySnapshot')).result; assert.equal(r.dates.at(-1), '02-Jan'); assert.ok(r.rows.every(x => x.values.at(-1) !== '')); done('the night jobs run at their minute, once; the new month is there at 00:01');
app.mails.length = 0; app.box.ok = false; await alarm('2027-01-02T07:00:01'); await alarm('2027-01-02T08:00:00'); assert.equal(app.mails.length, 0); app.box.ok = true; await alarm('2027-01-02T09:00:00'); await alarm('2027-01-02T10:00:00'); await new Promise(x => setTimeout(x, 200)); assert.equal(app.mails.length, 2); assert.match(app.mails[0].subject, /^Weekly Sales Report \(26-Dec to 01-Jan-2027\) — /); assert.equal(app.mails[0].to, 'pramiltravalate@gmail.com,venu.sethi@gmail.com'); done('Saturday report: sent once, also when Google did not answer at first');
await alarm('2027-01-05T03:00:00'); r = (await app.api(asha, 'getInventorySnapshot')).result; done('days without the server: it goes on without an error');

{ // the switch at 00:30, when Google has not done its midnight job yet
  const y = made('2026-12-24', 3), a2 = await inventory(); await a2.t('tabs', { now: at('2026-12-25T00:30:00') }); await a2.start(y.tabs, y.notes); await a2.ok(await a2.post('/import/finish', { live: true })); const t1 = (await a2.tabs())['December-26']; assert.equal(t1[0].r.at(-1), '25-DEC'); assert.ok(t1.slice(1).every(x => x.r.at(-1) !== '')); assert.equal((await a2.tabs()).Stock_Snapshot_Log.length, y.tabs.Stock_Snapshot_Log.length);
  const z = made('2026-12-25', 3), a3 = await inventory(); await a3.t('tabs', { now: at('2026-12-25T00:50:00') }); await a3.start(z.tabs, z.notes); const was = (await a3.tabs())['December-26']; await a3.ok(await a3.post('/import/finish', { live: true })); const is = (await a3.tabs())['December-26']; assert.equal(is[0].r.length, was[0].r.length); was.forEach((x, i) => x.r.forEach((v, j) => { if (v !== '') assert.deepEqual(is[i].r[j], v); })); await a2.stop(); await a3.stop(); done('the switch after midnight: the new day is there, whether Google made it already or not');
}
// ---- a restart, the nightly copy
const b4 = J(await app.tabs()); assert.equal(J(await app.tabs(true)), b4); done('after a restart: every cell and note is still there');
const back = async p => (await app.http('/backup/' + p, { headers: { 'X-Secret': 'b'.repeat(32) } })).json(), info = (await back('tabs')).result; assert.ok(!info.tabs.find(x => x.name === 'Employees').headers.includes('PIN')); assert.doesNotMatch(J((await back('rows?tab=Employees')).result), /1111|2222/);
const logTab = info.tabs.find(x => x.name === 'Stock_Snapshot_Log'); assert.deepEqual(logTab.headers, ['Date', 'SKU', 'ClosingQty', 'MonthSheet']); assert.match((await back('rows?tab=Stock_Snapshot_Log')).result.rows[0][0], /^\d{4}-\d\d-\d\d$/); assert.equal((await (await app.http('/backup/tabs')).json()).error, 'Not allowed.'); done('nightly copy: no PINs, the same columns for reports');
r = await app.http('/exec', { method: 'POST', body: '{"fn":"maintStatus"}', headers: { Origin: 'https://evil.test' } }); assert.equal(r.headers.get('Access-Control-Allow-Origin'), null); done('only your own pages may use the server');
await app.stop(); process.exit(0);
