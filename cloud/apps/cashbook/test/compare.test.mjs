// The same actions on the old Code.gs and on the new Worker, in random order: every answer must be the same, to the paise.
import assert from 'node:assert/strict';
import { oldBackend } from '../../../test/apps-script.mjs';
import { worker } from '../../../test/worker.mjs';
import { runScript } from '../../../test/run-script.mjs';
const SRC = process.argv[2] || '../cashbook-app/Code.gs', done = m => console.log('ok  ' + m), MSG = 'Maintenance Mode On – Mark 8 in Production';
let x = 11; const R = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648), I = n => Math.floor(R() * n), pick = a => a[I(a.length)];
const old = oldBackend(SRC), neu = await worker('cashbook', { ALLOW_BOOTSTRAP: '1' }), so = {}, sn = {}; let ok = 0, bad = 0, fine = 0;
/* IDs and times are made up separately on each side: each is replaced by a number in the order it first appears. */
const norm = () => { const m = new Map(), f = s => { if (!m.has(s)) m.set(s, 'id' + m.size); return m.get(s); }; return v => JSON.stringify(v, (k, y) => (y && typeof y === 'object' && !Array.isArray(y) ? Object.fromEntries(Object.entries(y).sort()) : /^(createdAt|updatedAt|reviewedAt)$/.test(k) && y ? 'TIME' : typeof y === 'string' ? y.replace(/[0-9a-f]{8}-[0-9a-f-]{27}([0-9a-f]{8}-[0-9a-f-]{27})?|\b[0-9a-f]{12}\b/g, f) : y)); };
const no = norm(), nn = norm(); let n = 0;
async function step(fn, args, keep) {
  n++; const a = typeof args === 'function' ? args : () => args, ro = old.call({ fn, args: JSON.parse(JSON.stringify(a(so))) }), rn = await neu.call({ fn, args: a(sn), rid: 'rid-' + String(n).padStart(8, '0') });
  if (keep && ro.ok && rn.ok) { keep(so, ro.result); keep(sn, rn.result); }
  const p = no(ro), q = nn(rn); if (p === q) { ok++; if (ro.ok) fine++; } else if (bad++ < 5) { let i = 0; while (p[i] === q[i]) i++; console.log('DIFFERENT ' + fn + ' ' + JSON.stringify(a(so)).slice(0, 200) + '\n  old ' + p.slice(Math.max(0, i - 80), i + 200) + '\n  new ' + q.slice(Math.max(0, i - 80), i + 200)); }
}
await step('getBootstrap', []); await step('setupOwner', ['', '', '1234']); await step('setupOwner', ['Travalate', 'Owner One', '12']); await step('setupOwner', ['Travalate', 'Owner One', '1234'], (s, r) => { s.o = r.users[0].id; }); await step('setupOwner', ['X', 'Thief', '1234']); await step('getBootstrap', []);
await step('login', s => [s.o, '9999']); await step('login', s => [s.o, '1234', '2026-12-01', '2026-12-31'], (s, r) => { s.O = r.token; }); await step('login', ['nobody', '1234']);
for (const [k, name, role] of [['s', 'Asha', 'STAFF'], ['t', 'Ravi', 'STAFF'], ['p', 'Pramil D', 'OWNER']]) { await step('saveUser', s => [s.O, { name, role, pin: '4321' }], (s, r) => { s[k] = r.at(-1).id; }); await step('login', s => [s[k], '4321'], (s, r) => { s[k.toUpperCase()] = r.token; }); }
for (const a of [[{ name: '' }], [{ name: 'Z', pin: '1' }], [{ id: 'zz', name: 'Z' }]]) await step('saveUser', s => [s.O, ...a]); await step('saveUser', s => [s.O, { id: s.o, name: 'Owner One', role: 'STAFF' }]); await step('saveUser', s => [s.S, { name: 'Q', pin: '1234' }]);
// Files: the old app takes the file inside the request, the new one takes it first and then gets its number.
const file = Buffer.from('%PDF bill'), up = async (who, mime, name) => { const r = await (await neu.http('/upload?name=' + name + '&mime=' + encodeURIComponent(mime), { method: 'POST', headers: { Authorization: 'Bearer ' + sn[who] }, body: file })).json(); return r.result.id; };
for (const [w, mime, name] of [['S', 'image/jpeg', 'bill.jpg'], ['O', 'application/pdf', 'inv.pdf']]) { const id = await up(w, mime, name); await step('uploadAttachment', s => [s[w], s === so ? { name, mimeType: mime, data: file.toString('base64') } : { name, mimeType: mime, upload: id }], (s, r) => { s['f' + w] = r; }); }
{ const id = await up('S', 'text/html', 'x.html'); await step('uploadAttachment', s => [s.S, s === so ? { name: 'x', mimeType: 'text/html', data: 'AAAA' } : { name: 'x', upload: id }]); }
const back = await neu.http('/file?id=' + sn.fO.id, { headers: { Authorization: 'Bearer ' + sn.S } }); assert.equal(Buffer.from(await back.arrayBuffer()).toString(), '%PDF bill'); assert.equal(back.headers.get('Content-Type'), 'application/pdf'); assert.equal((await (await neu.http('/file?id=' + sn.fO.id)).json()).error, 'SESSION_EXPIRED'); done('a bill photo goes up and comes back, only for people logged in');
so.e = []; sn.e = []; so.r = []; sn.r = [];
const day = () => '2026-' + pick(['09', '10', '11', '12', '12']) + '-' + String(1 + I(28)).padStart(2, '0'), money = () => pick([I(90000) + 1, (I(9000000) + 1) / 100, 0.1, 0.2, 1000000.05, 33.335]);
const entry = s => { const mode = pick(['Bank', 'Cash', 'Bank + Cash', 'UPI']); return { type: pick(['IN', 'OUT', 'OUT']), amount: money(), date: day(), time: pick(['', '09:15', '18:40', 'x']), partyName: pick(['', 'Ram Traders', 'ram traders ', 'Sharma & Co', 'Meena', 'Zed']), partyPhone: pick(['', '98290 12345', '+91-141-222', 'abc 77']), mode, ...(mode === 'Bank + Cash' ? { cashPart: money(), bankPart: money() } : {}), category: pick(['', 'Freight', 'Salary']), notes: pick(['', 'line\ntwo', '=5+5', "it's"]) }; };
const W = ['O', 'S', 'T', 'P'], book = w => { const m = pick(['09', '10', '11', '12']); return step('getBook', s => {  return [s[w], '2026-' + m + '-01', '2026-' + m + '-31']; }); };
for (let i = 0; i < 900; i++) {
  const w = pick(W), k = I(100), at = I(1000), seed = x, same = f => s => { x = seed; const v = f(s); return v; }, E = s => s.e[at % Math.max(1, s.e.length)] || 'zz', Q = s => s.r[at % Math.max(1, s.r.length)] || 'zz';
  if (k < 40) await step('saveEntry', same(s => [s[w], { ...entry(s), ...(at % 3 ? { clientId: 'cabc-' + i + 'xxxxxxx' } : {}), ...(at % 7 === 0 ? { attachments: [s.fS, s.fO] } : {}) }]), (s, r) => s.e.push(r.id));
  else if (k < 44) await step('saveEntry', same(s => [s[w], pick([{ type: 'IN', amount: 0 }, { type: 'UP', amount: 5 }, { type: 'IN', amount: 5, date: '5/1/26' }, { type: 'IN', mode: 'Bank + Cash', cashPart: 5 }, { type: 'IN', amount: 5 }, {}])]));
  else if (k < 54) await step('saveEntry', same(s => [s[w], { ...entry(s), id: E(s) }]));
  else if (k < 58) await step('deleteEntry', s => [s[w], E(s)]);
  else if (k < 70) await step('createEditRequest', same(s => [s[w], E(s), pick(['EDIT', 'EDIT', 'DELETE']), entry(s), pick(['wrong amount', 'twice', ''])]));
  else if (k < 76) { await step('listEditRequests', s => [s[w]], (s, r) => { s.r = r.map(q => q.id); }); }
  else if (k < 84) await step('reviewEditRequest', s => [s[w], Q(s), at % 2 === 0, 'ok']);
  else if (k < 86) await step('listUsers', s => [s[w]]); else if (k < 87) await step('resume', s => [s[w]]); else if (k < 88) await step('saveBusinessName', same(s => [s[w], pick(['', 'Travalate 2', 'Travalate'])]));
  else await book(w);
}
for (const w of W) for (const m of ['09', '10', '11', '12']) await step('getBook', s => [s[w], `2026-${m}-01`, `2026-${m}-31`]); await step('getBook', s => [s.O, '2026-01-01', '2027-12-31']);
await step('saveEntry', s => [s.S, { type: 'IN', amount: 5, clientId: 'csame-tap-1234' }]); await step('saveEntry', s => [s.S, { type: 'IN', amount: 5, clientId: 'csame-tap-1234' }]);
await step('changeMyPin', s => [s.S, '0000', '1111']); await step('changeMyPin', s => [s.S, '4321', '11']); await step('changeMyPin', s => [s.S, '4321', '1111']); await step('login', s => [s.s, '4321']); await step('login', s => [s.s, '1111']);
for (let i = 0; i < 7; i++) await step('login', s => [s.t, '0000']); await step('login', s => [s.t, '4321']); await step('saveUser', s => [s.O, { id: s.t, name: 'Ravi', role: 'STAFF', pin: '5555' }]); await step('login', s => [s.t, '5555']);
await step('saveUser', s => [s.O, { id: s.t, name: 'Ravi', role: 'STAFF', active: false }]); await step('getBook', s => [s.T, '2026-12-01', '2026-12-31']); await step('login', s => [s.t, '5555']); await step('getBootstrap', []);
await step('logout', s => [s.S]); await step('resume', s => [s.S]); await step('login', s => [s.s, '1111'], (s, r) => { s.S = r.token; }); await step('nope', []); await step('constructor', []);
console.log(`Answers compared: ${ok + bad}. Same: ${ok} (${fine} successful, the others the same refusals). Different: ${bad}.`);
// Maintenance Mode, read from TravalBook's database
const names = [...old.run('Object.keys(API_FUNCTIONS)')].filter(f => !/^(maint|getBootstrap|logout|login|setupOwner|getAttachment)/.test(f)); old.maint.d[0][1] = 'ON'; old.cache.delete('maint_on'); await neu.maintDb.prepare("INSERT INTO meta VALUES ('maint_on', '1'), ('maint_pic', 'data:image/png;base64,AAAA')").run();
for (const fn of names) for (const w of ['O', 'S']) { const r = await neu.call({ fn, args: [sn[w], {}, {}] }), o = old.call({ fn, args: [so[w], {}, {}] }); assert.equal(r.error, MSG, fn); assert.equal(o.error, MSG, fn); } assert.equal((await neu.call({ fn: 'maintImage', args: [] })).result, 'data:image/png;base64,AAAA');
await step('login', s => [s.o, '1234']); await step('login', s => [s.p, '4321']); await step('getBook', s => [s.P, '2026-12-01', '2026-12-31']); old.maint.d[0][1] = 'OFF'; old.cache.delete('maint_on'); await neu.maintDb.prepare("UPDATE meta SET value = '0' WHERE key = 'maint_on'").run(); await step('getBook', s => [s.S, '2026-12-01', '2026-12-31']); done('Maintenance Mode closes it for everyone but Pramil');
// The copy: the old Sheet into a new, empty server
const two = await worker('cashbook'), log = []; assert.equal((await two.call({ fn: 'setupOwner', args: ['X', 'Thief', '1234'] })).ok, false); done('an empty server cannot be taken over by a stranger');
old.sheets.Entries.d[3][2] = new Date('2026-12-05T12:35:00Z'); old.sheets.Entries.d[4][1] = new Date('2026-10-04T18:30:00Z'); old.cache.clear(); old.run('Object.keys(MEMO_).forEach(k => delete MEMO_[k])'); // cells Google turned into a time or a date
const copy = () => runScript(new URL('../../../tools/copy-from-sheet.gs', import.meta.url), 'copyAll', { props: { SHEET_ID: 'x', WORKER_URL: 'http://t', IMPORT_SECRET: 'i'.repeat(32) }, books: { x: old.sheets }, http: two.http, log, driveFile: id => old.run(`DriveApp.getFileById(${JSON.stringify(id)})`) });
await copy(); await copy(); assert.match(log.join(), /All rows match.*files: 2/); assert.equal(log.length, 1);
const flat = (v, p = '', o = {}) => { v && typeof v === 'object' ? Object.entries(v).forEach(([k, y]) => flat(y, p + '.' + k, o)) : (o[p] = v); return o; };
for (const w of W.filter(w => w !== 'T')) for (const [f, t] of [['2026-09-01', '2026-09-30'], ['2026-10-01', '2026-10-31'], ['2026-11-01', '2026-11-30'], ['2026-12-01', '2026-12-31'], ['2026-01-01', '2027-12-31']]) { const a = old.call({ fn: 'getBook', args: [so[w], f, t] }), b = await two.call({ fn: 'getBook', args: [so[w], f, t] }); assert.ok(a.ok); const fa = flat(a), fb = flat(b), d = Object.keys({ ...fa, ...fb }).filter(k => fa[k] !== fb[k]); if (d.length) console.log(w, f, t, d.length, d.slice(0, 6).map(k => k + ': ' + fa[k] + ' | ' + fb[k])); assert.equal(d.length, 0); }
for (const w of ['O', 'S']) assert.deepEqual(await two.call({ fn: 'listEditRequests', args: [so[w]] }), old.call({ fn: 'listEditRequests', args: [so[w]] })); assert.deepEqual(await two.call({ fn: 'listUsers', args: [so.O] }), old.call({ fn: 'listUsers', args: [so.O] }));
assert.ok((await two.call({ fn: 'login', args: [so.s, '1111'] })).ok); assert.equal(await (await two.http('/file?id=' + so.fO.id, { headers: { Authorization: 'Bearer ' + so.O } })).text(), '%PDF bill'); done('after the copy: every month, balance, request, user, PIN, login and file is exactly the same');
const many = await Promise.all(Array.from({ length: 8 }, (_, i) => two.call({ fn: 'saveEntry', args: [so.O, { type: 'IN', amount: 10.1, date: '2027-01-0' + (i % 9 + 1) }] }))); assert.ok(many.every(r => r.ok)); done('8 entries at the same moment: all saved');
assert.equal((await two.http('/backup/rows?tab=Sessions', { headers: { 'X-Secret': 'b'.repeat(32) } }).then(r => r.json())).ok, false); assert.ok(!(await two.http('/backup/tabs', { headers: { 'X-Secret': 'b'.repeat(32) } }).then(r => r.json())).result.tabs.find(t => t.name === 'Users').headers.includes('PinHash')); done('the nightly copy never holds PINs or logins');
await neu.mf.dispose(); await two.mf.dispose(); process.exit(bad ? 1 : 0);
