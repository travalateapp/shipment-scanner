// The Tasks board: quick-add text, own tasks, "start later", moving back, repeating and private tasks, money, everyone's own lists.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { worker } from '../../../test/worker.mjs';
const ok = s => console.log('ok  ' + s);

// ── Quick add: the function exactly as it is in the page ──
const page = readFileSync(new URL('../../../../daily-task-app/Index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const from = page.indexOf('function parseQuick('), src = page.slice(from, page.indexOf('\n}\n', from) + 2);
const iso = page.match(/^function isoLocal\(.*$/m)[0], parse = new Function(iso + '\n' + src + '\nreturn parseQuick;')();
const people = [{ id: 'me', name: 'Boss' }, { id: 'r', name: 'Rahul Shah' }, { id: 'a1', name: 'Asha Patel' }, { id: 'a2', name: 'Asha Rao' }, { id: 'n', name: 'Nita' }];
const q = (s, day = '2026-12-26') => { const t = parse(s, people, 'me', day); return [t.name, t.people.join(), t.deadline, t.dueTime, t.amount, t.amount ? t.money : '', t.repeat, t.unknown.join()]; }; // a Saturday
for (const [text, want] of [
  ['@Rahul send invoice Friday 3pm', ['Send invoice', 'r', '2027-01-01', '15:00', 0, '', '', '']],
  ['Pay EPF ₹2,700 15th every month', ['Pay EPF', 'me', '2027-01-15', '', 2700, 'pay', 'month', '']],
  ['collect Rs. 1500.50 from Mehta tomorrow', ['Collect from Mehta', 'me', '2026-12-27', '', 1500.5, 'get', '', '']],
  ['@asha patel, @Nita count stock today', ['Count stock', 'a1,n', '2026-12-26', '', 0, '', '', '']],
  ['@Asha count stock', ['@Asha count stock', 'me', '', '', 0, '', '', 'Asha']], // two people: asked, never guessed
  ['weekly report 9.30 am', ['Report', 'me', '2026-12-26', '09:30', 0, '', 'week', '']],
  ['pack 50 bags by 31 dec', ['Pack 50 bags', 'me', '2026-12-31', '', 0, '', '', '']],
  ['call 12 am', ['Call', 'me', '2026-12-26', '00:00', 0, '', '', '']],
  ['saturday stock check', ['Stock check', 'me', '2027-01-02', '', 0, '', '', '']],
  ['order 25 zips for BELT-01', ['Order 25 zips for BELT-01', 'me', '', '', 0, '', '', '']],
  ['mail a@b.in', ['Mail a@b.in', 'me', '', '', 0, '', '', '']],
]) assert.deepEqual(q(text), want, text);
assert.equal(q('rent 31st', '2027-02-10')[2], '2027-03-31');
ok('quick add: people, days, times, amounts and repeats');

const ini = new Function(page.slice(page.indexOf('function initials('), page.indexOf('function shiftDate(')) + 'return initials;')();
assert.deepEqual(['Romi', ' Romi ', 'Nirav Prajapati', 'a b c', '', ' '].map(ini), ['R', 'R', 'NP', 'AB', '?', '?']); ok('initials: one-word names too');

// ── The server ──
const w = await worker('travalbook', { ALLOW_BOOTSTRAP: '1' });
const N = async (fn, ...args) => { const r = await w.call({ fn, args }); if (!r.ok) throw new Error(r.error); return r.result; };
const no = (re, fn, ...args) => assert.rejects(N(fn, ...args), re, fn);
const boss = await N('bootstrapFirstAdmin', 'Boss', 'b@t.in', 'pass123'), dep = (await N('createDepartment', boss.token, 'Packing')).id;
for (const n of ['asha', 'ravi']) await N('addEmployee', boss.token, { name: n, email: n + '@t.in', password: 'pass123', departments: [dep] });
const asha = await N('login', 'asha@t.in', 'pass123'), ravi = await N('login', 'ravi@t.in', 'pass123');
const A = asha.token, R = ravi.token, B = boss.token, aId = asha.employee.id, rId = ravi.employee.id;
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + n * 864e5));
const get = async (tok, id) => (await N('taskBoard', tok)).find(t => t.id === id), act = (tok, id, a, d) => N('taskAction', tok, id, a, d || {});
const make = async (tok, p) => (await N('createTask', tok, p))[0];

let id = await make(A, { name: 'Mine', people: [aId] });
assert.equal((await act(A, id, 'complete')).status, 'complete'); assert.equal((await act(A, id, 'reopen')).status, 'progress');
assert.deepEqual([(await act(A, id, 'todo')).status, (await get(A, id)).acked], ['todo', 1]); assert.equal((await act(A, id, 'start')).status, 'progress');
ok('own task: done without a note, back to To do, started again');

id = await make(A, { name: 'For Ravi', people: [rId] });
await no(/Write what was done/, 'taskAction', R, id, 'complete', {}); await no(/./, 'taskAction', A, id, 'complete', { text: 'x' }); await no(/./, 'taskAction', A, id, 'todo', {});
let t = await act(R, id, 'ack', { next: 'later' }); assert.deepEqual([t.status, t.acked, t.log.at(-1).type], ['todo', 1, 'ack']);
await no(/./, 'taskAction', R, id, 'ack', { next: 'later' });
const n = t.log.length; t = await act(R, id, 'ack', { next: 'progress' }); assert.equal(t.log.slice(n).some(e => e.type === 'ack'), false);
id = await make(A, { name: 'Straight', people: [rId] }); t = await act(R, id, 'complete', { text: 'sent' }); assert.deepEqual(t.log.slice(-2).map(e => e.type), ['ack', 'complete']);
ok('given task: a note is always needed, "start later" is an answer and is asked only once');

await make(A, { name: 'Nag', people: [rId] }); const later = await make(A, { name: 'Seen', people: [rId] }); await act(R, later, 'ack', { next: 'later' });
assert.deepEqual((await N('dailySummary', R)).toAck?.map?.(x => x.name) ?? null, ['Nag']);
ok('an acknowledged task is not asked for again');

id = await make(A, { name: 'EPF', people: [aId], deadline: '2027-01-31', amount: 2700, money: 'pay', repeat: 'month', dueTime: '15:00' });
t = await get(A, id); assert.deepEqual([t.amount, t.money, t.repeat, t.dueTime], [2700, 'pay', 'month-31', '15:00']);
await act(A, id, 'complete'); let nx = (await N('taskBoard', A)).find(x => x.name === 'EPF' && x.status === 'todo');
assert.deepEqual([nx.deadline, nx.repeat, nx.amount, nx.dueTime, nx.acked], ['2027-02-28', 'month-31', 2700, '15:00', 1]); assert.equal((await get(A, id)).repeat, undefined);
t = await act(A, id, 'reopen'); assert.equal(t.repeat, 'month-31'); assert.equal(await get(A, nx.id), undefined);
await act(A, id, 'complete'); nx = (await N('taskBoard', A)).find(x => x.name === 'EPF' && x.status === 'todo'); await act(A, nx.id, 'complete');
nx = (await N('taskBoard', A)).find(x => x.name === 'EPF' && x.status === 'todo'); assert.equal(nx.deadline, '2027-03-31');
id = await make(A, { name: 'Old weekly', people: [aId], deadline: day(-20), repeat: 'week' }); await act(A, id, 'complete');
nx = (await N('taskBoard', A)).find(x => x.name === 'Old weekly' && x.status === 'todo'); assert.equal(nx.deadline, day(1));
await act(A, nx.id, 'start'); assert.equal((await act(A, id, 'reopen')).repeat, undefined); assert.ok(await get(A, nx.id));
ok('repeating: the next one after today, 31st kept after February, one step back takes it back unless it was started');

id = await make(A, { name: 'Secret salary', people: [aId], private: 1 });
assert.equal((await get(A, id)).private, 1);
for (const x of [B, R]) { assert.equal(await get(x, id), undefined); assert.equal((await N('searchTasks', x, 'secret')).length, 0); assert.ok(!JSON.stringify(await N('getTasksForDate', x, day(0), null)).includes('Secret')); await no(/./, 'taskAction', x, id, 'comment', { text: 'hi' });
  assert.ok(!JSON.stringify(await N('getTaskCountsForMonth', x, day(0).slice(0, 7), null)).includes('Secret')); assert.ok(!JSON.stringify(await N('chatTaskBriefs', x, [id])).includes('Secret')); assert.ok(!JSON.stringify(await N('dailySummary', x)).includes('Secret')); await no(/./, 'deleteTask', x, id); await no(/./, 'saveTask', x, { id, name: 'Seen' }); }
w.out.length = 0; t = await act(A, id, 'comment', { text: 'note', mentions: { people: [rId], depts: [dep] } }); assert.ok(!(t.log.at(-1).tags || []).length);
assert.equal((await get(A, await make(A, { name: 'Shared', people: [aId, rId], private: 1 }))).private, undefined);
t = await get(A, id); await N('saveTask', A, { ...t, assignedTo: aId + ',' + rId }); assert.equal((await get(R, id)).private, undefined);
ok('private: not for admins either, in no list, search, calendar or summary; gone when somebody is added');

id = await make(A, { name: 'Bill', people: [aId], deadline: '2027-01-05', dueTime: '10:00', amount: 500, money: 'get' }); t = await get(A, id);
await N('saveTask', A, { ...t, amount: 0, dueTime: '', deadline: null }); t = await get(A, id); assert.deepEqual([t.amount, t.dueTime, t.deadline || ''], [undefined, undefined, '']);
for (const bad of [{ dueTime: '25:00' }, { amount: -1 }, { repeat: 'day' }]) await no(/./, 'createTask', A, { name: 'x', people: [aId], ...bad });
const sh = await make(A, { name: 'Pay Ravi', people: [rId], amount: 900 }); t = await get(R, sh); await N('saveTask', R, { ...t, amount: 1, acked: 1 }); t = await get(R, sh); assert.deepEqual([t.amount, t.acked], [900, undefined]);
ok('money, time and repeat: cleared, checked, and only changed by the giver');

let d = await N('saveMyLists', A, { add: ' Payments ' }); const l = d.lists[0].id; assert.equal(d.lists[0].name, 'Payments');
d = await N('saveMyLists', A, { rename: 'doing', name: 'Working' }); assert.equal(d.names.doing, 'Working');
id = await make(A, { name: 'Weekly list', people: [aId], deadline: day(0), repeat: 'week', list: l }); assert.equal((await N('myLists', A)).places[id], l);
await act(A, id, 'complete'); nx = (await N('taskBoard', A)).find(x => x.name === 'Weekly list' && x.status === 'todo'); assert.equal((await N('myLists', A)).places[nx.id], l);
assert.deepEqual(await N('myLists', R), { lists: [], names: {}, places: {} }); await no(/no longer/, 'saveMyLists', R, { place: nx.id, list: l }); await no(/name/, 'saveMyLists', A, { add: '  ' });
await N('deleteTask', A, nx.id); d = await N('saveMyLists', A, { rename: l, name: 'Bills' }); assert.equal(d.places[nx.id], undefined);
d = await N('saveMyLists', A, { remove: l }); assert.deepEqual([d.lists, d.places], [[], {}]);
ok('own lists: only for this person, kept by repeating tasks, cleaned up');
id = await make(A, { name: 'Delete me', people: [rId] });
await no(/Only the person who created/, 'deleteTask', B, id); await no(/Only the person who created/, 'deleteTask', R, id); assert.ok(await get(A, id)); await N('deleteTask', A, id); assert.equal(await get(A, id), undefined);
ok('delete: only by the person who made the task, not by admins or the people on it');
await w.mf.dispose();
