// The same actions on the old Code.gs and on the new Worker: every answer and every notification must be the same.
import { oldBackend } from '../../../test/apps-script.mjs';
import { worker } from '../../../test/worker.mjs';
import { generateKeyPairSync } from 'node:crypto';
process.env.TZ = 'Asia/Kolkata'; // GitHub's computers work in UTC: between midnight and 5:30 the old code would think it is yesterday
const old = oldBackend(process.argv[2] || '../daily-task-app/Code.gs'), neu = await worker('travalbook', { ALLOW_BOOTSTRAP: '1' });
// Phones for everyone, so the new side really sends notifications we can compare with the old side's queue.
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;
function normalizer() {
  const ids = new Map(), id = s => s.replace(UUID, u => { if (!ids.has(u)) ids.set(u, 'id' + ids.size); return ids.get(u); });
  const dm = s => s.replace(/dm_(id\d+)_(id\d+)/g, (_, a, b) => 'dm_' + [a, b].sort().join('_'));
  const walk = (v, k) => {
    if (typeof v === 'string') { const s = dm(id(v)).replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+Z/g, 'TIME'); return k === 'tv' ? 'TV' : s; }
    if (Array.isArray(v)) return k === 'members' ? v.map(x => walk(x)).sort() : v.map(x => walk(x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([a, b]) => [a, b]).sort((x, y) => (dm(id(x[0])) < dm(id(y[0])) ? -1 : 1)).map(([a, b]) => [dm(id(a)), walk(b, a)]));
    return v;
  };
  return v => JSON.stringify(walk(v));
}
const nOld = normalizer(), nNew = normalizer(), so = {}, sn = {};
let ok = 0, bad = 0;
async function step(name, fn, args, keep) {
  [...old.cache.keys()].filter(k => k.startsWith('sess_')).forEach(k => old.cache.delete(k)); // the old side remembered a login for 90 s
  const a = typeof args === 'function' ? args : () => args;
  const ro = old.call({ fn, args: a(so) }), rn = await neu.call({ fn, args: a(sn), rid: 'rid-' + String(ok + bad).padStart(8, '0') });
  if (keep) { keep(so, ro.result); keep(sn, rn.result); }
  // Changed on purpose: an admin may not delete somebody else's task any more, so the refusal says so.
  if (fn === 'deleteTask' && ro.error) ro.error = ro.error.replace('created this task or an admin can', 'created this task can');
  const x = nOld(ro), y = nNew(rn);
  if (x === y) ok++; else { bad++; console.log('DIFFERENT: ' + name + ' (' + fn + ')\n  old ' + x.slice(0, 1500) + '\n  new ' + y.slice(0, 1500)); }
}
const sync = name => ['admin', 'asha', 'ravi', 'mina'].reduce((p, w) => p.then(() => step(name + ' as ' + w, 'chatSync', s => [s[w], 0])), Promise.resolve());
await step('first run', 'appStart', ['']);
await step('bad admin', 'bootstrapFirstAdmin', ['A', 'a@b.c', '123']);
await step('admin', 'bootstrapFirstAdmin', ['Boss One', 'boss@test.in', 'secret1'], (s, r) => { s.admin = r.token; s.adminId = r.employee.id; });
// The first admin is Pramil on both sides (the only one with the maintenance switch).
const PRAMIL = 'd569f082-a92e-4032-88a9-388802fdafb7'; for (const t of ['Employees', 'Sessions']) old.sheets[t].d.forEach(r => r.forEach((x, i) => { if (x === so.adminId) r[i] = PRAMIL; })); so.adminId = PRAMIL; old.cache.clear();
await neu.db.batch(['UPDATE employees SET id = ? WHERE id = ?', 'UPDATE sessions SET employee_id = ? WHERE employee_id = ?'].map(q => neu.db.prepare(q).bind(PRAMIL, sn.adminId))); sn.adminId = PRAMIL;
await neu.db.prepare("INSERT INTO meta (key, value) VALUES ('live', '1')").run();
await step('again', 'bootstrapFirstAdmin', ['B', 'b@b.c', '123456']);
// Firebase on the new side only (a made-up key; Google is a stand-in here), so its real notifications can be compared.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const direct = async (fn, ...a) => { const r = await neu.call({ fn, args: [sn.admin, ...a] }); if (!r.ok) throw new Error(fn + ': ' + r.error); };
await direct('setSettingsPin', '', '9999');
await direct('savePushSettings', '', JSON.stringify({ type: 'service_account', project_id: 'p', client_email: 'x@y', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) }));
await neu.db.batch([neu.db.prepare("DELETE FROM meta WHERE key = 'SETTINGS_PIN'"), neu.db.prepare("DELETE FROM kv WHERE key LIKE 'pin%'")]);
for (const d of ['Packing', 'Dispatch', 'Accounts']) await step('dept ' + d, 'createDepartment', s => [s.admin, d], (s, r) => { s[d] = r.id; });
await step('dup dept', 'createDepartment', s => [s.admin, ' packing ']); await step('no dept', 'renameDepartment', s => [s.admin, 'x', 'Y']);
await step('rename', 'renameDepartment', s => [s.admin, s.Accounts, 'Finance']);
for (const [k, n, d] of [['asha', 'Asha Verma', ['Packing']], ['ravi', 'Ravi Kumar', ['Dispatch']], ['mina', 'Mina', ['Packing', 'Dispatch']]]) {
  await step('add ' + k, 'addEmployee', s => [s.admin, { name: n, email: k + '@test.in', password: 'pass123', departments: d.map(x => s[x]) }], (s, r) => { s[k + 'Id'] = r.id; });
  await step('login ' + k, 'login', [k.toUpperCase() + '@test.in ', 'pass123'], (s, r) => { s[k] = r.token; });
  await step('phone ' + k, 'registerDevice', s => [s[k], 'phone-' + k]);
}
await step('phone boss', 'registerDevice', s => [s.admin, 'phone-boss']);
await step('dup email', 'addEmployee', s => [s.admin, { name: 'X', email: 'Asha@test.in', password: 'pass123' }]);
await step('wrong pw', 'login', ['asha@test.in', 'nope']); await step('no user', 'login', ['zz@test.in', 'nope']);
await step('not admin', 'listEmployees', s => [s.asha]); await step('employees', 'listEmployees', s => [s.admin]);
await step('start', 'appStart', s => [s.mina]); await step('bad token', 'appStart', ['nope']); await step('no token', 'chatSync', ['', 0]); await step('old token', 'chatSync', ['nope', 0]);
await step('taggable', 'listTaggableEmployees', s => [s.asha]); await step('depts', 'listDepartments', s => [s.ravi]);
await step('demote last', 'updateEmployee', s => [s.admin, s.adminId, { role: 'employee' }]);
await step('can cut', 'updateEmployee', s => [s.admin, s.minaId, { canCut: true, name: 'Mina Shah' }]);
await sync('empty');
// Whiteboard
const P = (s, text, people = [], depts = [], x = {}) => ({ text, mentions: { people: people.map(p => s[p + 'Id']), depts: depts.map(d => s[d]) }, ...x });
await step('post', 'chatSend', s => [s.asha, 'feed', P(s, 'Good morning all')], (s, r) => { s.m1 = r.id; });
await step('post task', 'chatSend', s => [s.asha, 'feed', P(s, '@Ravi Kumar pack 50 duffle bags today', ['ravi'])], (s, r) => { s.m2 = r.id; s.t1 = r.taskIds[0]; });
await step('post dept', 'chatSend', s => [s.admin, 'feed', P(s, '@Packing check belts @Dispatch', [], ['Packing', 'Dispatch'])], (s, r) => { s.m3 = r.id; s.t2 = r.taskIds[0]; s.t3 = r.taskIds[1]; });
await step('two people', 'chatSend', s => [s.mina, 'feed', P(s, 'count neck pillows @Asha Verma @Ravi Kumar', ['asha', 'ravi', 'asha'])], (s, r) => { s.m4 = r.id; s.t4 = r.taskIds[0]; });
await step('similar', 'chatSimilar', s => [s.admin, 'pack duffle bags', { people: [s.raviId], depts: [] }]);
await step('similar post', 'chatSend', s => [s.admin, 'feed', P(s, '@Ravi Kumar pack duffle bags', ['ravi'])], (s, r) => { s.m5 = r.id; });
await step('announce no', 'chatSend', s => [s.asha, 'feed', { text: 'x', kind: 'announcement' }]);
await step('announce', 'chatSend', s => [s.admin, 'feed', P(s, 'Holiday on Friday', [], [], { kind: 'announcement' })], (s, r) => { s.m6 = r.id; });
await step('poll bad', 'chatSend', s => [s.asha, 'feed', { text: 'Lunch?', poll: { options: ['A'] } }]);
await step('poll', 'chatSend', s => [s.asha, 'feed', { text: 'Lunch?', poll: { options: ['Pizza', 'Thali', ''] } }], (s, r) => { s.poll = r.id; });
for (const [w, o] of [['ravi', 1], ['mina', 0], ['ravi', 1], ['ravi', 0], ['ravi', 9]]) await step('vote', 'chatVote', s => [s[w], s.poll, o]);
await step('vote no poll', 'chatVote', s => [s.ravi, s.m1, 0]);
await step('empty', 'chatSend', s => [s.asha, 'feed', { text: '  ' }]);
await step('reply', 'chatSend', s => [s.ravi, 'feed', P(s, 'done soon', [], [], { replyTo: s.m2 })], (s, r) => { s.r1 = r.id; });
await step('reply 2', 'chatSend', s => [s.mina, 'feed', P(s, 'thanks @Asha Verma', ['asha'], [], { replyTo: s.r1 })], (s, r) => { s.r2 = r.id; });
await step('reply 3', 'chatSend', s => [s.admin, 'feed', P(s, 'ok', [], [], { replyTo: s.m2 })]);
await step('reply gone', 'chatSend', s => [s.admin, 'feed', P(s, 'ok', [], [], { replyTo: 'missing-post' })]);
await sync('feed');
await step('react', 'chatReact', s => [s.ravi, s.m1, '👍']); await step('react 2', 'chatReact', s => [s.mina, s.m1, '👍']); await step('react swap', 'chatReact', s => [s.ravi, s.m1, '✅']); await step('unreact', 'chatReact', s => [s.mina, s.m1, '👍']); await step('bad react', 'chatReact', s => [s.mina, s.m1, 'x']);
await step('pin no', 'chatPin', s => [s.asha, s.m1, true]); await step('pin', 'chatPin', s => [s.admin, s.m1, true]);
await step('edit no', 'chatEdit', s => [s.ravi, s.m1, 'x']); await step('edit', 'chatEdit', s => [s.asha, s.m1, 'Good morning everyone']);
await step('edit task post', 'chatEdit', s => [s.asha, s.m2, '@Ravi Kumar @Mina Shah pack 60 duffle bags', { people: [s.raviId, s.minaId], depts: [] }]);
await step('edit add dept', 'chatEdit', s => [s.admin, s.m3, 'check belts now', { people: [], depts: [s.Packing, s.Accounts] }]);
await step('make task', 'chatMakeTask', s => [s.asha, s.m1, s.Packing, s.minaId]); await step('make task no', 'chatMakeTask', s => [s.asha, s.m1, s.Dispatch, '']);
await step('cuttings off', 'chatSend', s => [s.mina, 'feed', { text: 'cut', cuttings: [{ sku: 'BELT-01', qty: 5 }] }]);
// Files, chats, groups
const png = Buffer.from('hello file').toString('base64');
await step('photo', 'chatSend', s => [s.asha, 'feed', { text: '', att: [{ kind: 'image', name: 'a/b.png', mime: 'image/png', data: 'data:image/png;base64,' + png, thumb: 'data:image/png;base64,AAAA' }] }], (s, r) => { s.pic = r.id; });
await step('open photo', 'chatFile', s => [s.ravi, s.pic, 0]); await step('open none', 'chatFile', s => [s.ravi, s.m1, 0]);
const dm = (s, a, b) => 'dm_' + [s[a + 'Id'], s[b + 'Id']].sort().join('_');
await step('dm', 'chatSend', s => [s.asha, dm(s, 'asha', 'ravi'), { text: 'Hi Ravi' }], (s, r) => { s.d1 = r.id; s.d1seq = r.cseq; });
await step('dm voice', 'chatSend', s => [s.ravi, dm(s, 'asha', 'ravi'), { att: [{ kind: 'voice', data: png, dur: 4 }] }]);
await step('dm other', 'chatSend', s => [s.mina, dm(s, 'asha', 'ravi'), { text: 'x' }]); await step('dm file no', 'chatFile', s => [s.mina, s.d1, 0]); await step('dm self', 'chatSend', s => [s.mina, 'dm_' + s.minaId + '_' + s.minaId, { text: 'x' }]);
await step('dept chat', 'chatSend', s => [s.mina, 'dept_' + s.Packing, { text: 'packing team' }]); await step('dept no', 'chatSend', s => [s.ravi, 'dept_' + s.Packing, { text: 'x' }]);
await step('group no', 'chatSaveGroup', s => [s.asha, '', 'G', [s.raviId]]); await step('group', 'chatSaveGroup', s => [s.admin, '', 'Launch', [s.raviId, s.minaId]], (s, r) => { s.g = r.id; });
await step('group msg', 'chatSend', s => [s.ravi, s.g, { text: 'group hi', poll: { options: ['1', '2'] } }]); await step('group edit', 'chatSaveGroup', s => [s.admin, s.g, 'Launch 2', [s.raviId]]); await step('group gone', 'chatSaveGroup', s => [s.admin, 'g_x', 'L', [s.raviId]]);
await step('delivered', 'chatDelivered', s => [s.ravi, { [dm(s, 'asha', 'ravi')]: s.d1seq, feed: 3, nope: 4 }]); await sync('after dm');
await step('read', 'chatRead', s => [s.ravi, dm(s, 'asha', 'ravi'), s.d1seq]); await step('read old', 'chatRead', s => [s.ravi, dm(s, 'asha', 'ravi'), 1]); await step('read feed', 'chatRead', s => [s.ravi, 'feed', 5]);
await step('delete no', 'chatDelete', s => [s.ravi, s.m1]); await step('delete', 'chatDelete', s => [s.asha, s.pic]); await step('delete twice', 'chatDelete', s => [s.asha, s.pic]); await step('gone file', 'chatFile', s => [s.asha, s.pic, 0]);
await step('older', 'chatOlder', s => [s.asha, 'feed', 40]); await step('older ravi', 'chatOlder', s => [s.ravi, 'feed', 40]);
await step('search', 'chatSearch', s => [s.admin, 'DUFFLE']); await step('search short', 'chatSearch', s => [s.admin, 'd']); await step('search dm', 'chatSearch', s => [s.asha, 'hi ravi']); await step('search file', 'chatSearch', s => [s.asha, 'voice-']);
// Tasks
const T = (n, w, id, act, data) => step(n, 'taskAction', s => [s[w], s[id], act, typeof data === 'function' ? data(s) : data]);
await T('ack no', 'asha', 't1', 'ack', {}); await T('ack admin', 'admin', 't2', 'ack', {}); await T('start early', 'ravi', 't1', 'start', {}); await T('ack', 'ravi', 't1', 'ack', { next: 'progress' }); await T('ack twice', 'mina', 't1', 'ack', {});
await T('ack plan bad', 'asha', 't2', 'ack', { next: 'scheduled', when: 'x' }); await T('ack plan', 'asha', 't2', 'ack', { next: 'scheduled', when: '2027-01-05T10:30' }); await T('replan', 'mina', 't2', 'schedule', { when: '2027-01-06' }); await T('start', 'asha', 't2', 'start', {});
await T('note', 'ravi', 't1', 'note', { text: '20 packed' }); await T('note empty', 'ravi', 't1', 'note', {}); await T('comment', 'asha', 't1', 'comment', s => ({ text: 'nice @Mina', mentions: { people: [s.minaId], depts: [] } })); await T('comment twice', 'asha', 't1', 'comment', { text: 'nice @Mina' });
await T('comment dept', 'mina', 't4', 'comment', s => ({ text: 'see', mentions: { people: [], depts: [s.Packing] } })); await T('bad step', 'ravi', 't1', 'fly', {});
await step('note time', 'taskBoard', s => [s.ravi], (s, r) => { s.at = r.find(t => t.id === s.t1).log.find(e => e.type === 'note').at; });
await T('edit step', 'ravi', 't1', 'editnote', s => ({ at: s.at, text: '25 packed' })); await T('edit not mine', 'mina', 't1', 'editnote', s => ({ at: s.at, text: 'x' }));
await T('complete empty', 'ravi', 't1', 'complete', {}); await T('complete', 'ravi', 't1', 'complete', { text: 'All packed', photos: [{ name: 'p.jpg', mime: 'image/jpeg', data: png }] });
await step('photo time', 'taskBoard', s => [s.ravi], (s, r) => { s.pat = r.find(t => t.id === s.t1).log.find(e => e.photos).at; });
for (const w of ['asha', 'ravi']) await step('task photo', 'taskPhoto', s => [s[w], s.t1, s.pat, 0]);
await T('reopen', 'asha', 't1', 'reopen', { text: 'missing 5' }); await T('delete step', 'ravi', 't1', 'delnote', s => ({ at: s.at }));
await step('create', 'createTask', s => [s.asha, { name: ' Send  invoice ', people: [s.raviId, s.adminId], deadline: '2026-01-01', priority: 'high' }], (s, r) => { s.t5 = r[0]; });
await step('create none', 'createTask', s => [s.asha, { name: 'x', people: [] }]); await step('create date', 'createTask', s => [s.asha, { name: 'x', deadline: 'x' }]);
const now = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
await step('save', 'saveTask', s => [s.asha, { id: s.t5, name: 'Send invoice 12', assignedTo: s.minaId, deadline: '2027-02-01', priority: 'low', subtasks: [{ id: 'a', text: 'Print', done: false }, { id: 'b', text: 'Mail', done: false }], date: now, sortOrder: 7, tags: [] }]);
await step('save worker', 'saveTask', s => [s.mina, { id: s.t5, name: 'Hack', subtasks: [{ id: 'a', text: 'Print', done: true }], deadline: null }]); await step('save hidden', 'saveTask', s => [s.ravi, { id: s.t5, name: 'Hack' }]); await step('save bad person', 'saveTask', s => [s.asha, { id: s.t5, assignedTo: 'zz', subtasks: [], deadline: '2027-02-01', priority: 'low' }]); await step('save gone', 'saveTask', s => [s.asha, { id: 'zz' }]);
await step('reorder', 'reorderTasks', s => [s.admin, [s.t4, s.t1, s.t5, s.t2]]); await step('reorder part', 'reorderTasks', s => [s.ravi, [s.t2, s.t1]]);
await step('delete task no', 'deleteTask', s => [s.ravi, s.t4]); await step('delete task', 'deleteTask', s => [s.admin, s.t3]); await step('delete again', 'deleteTask', s => [s.admin, s.t3]);
for (const w of ['admin', 'asha', 'ravi', 'mina']) {
  await step('day ' + w, 'getTasksForDate', s => [s[w], now, null]); await step('day own ' + w, 'getTasksForDate', s => [s[w], now, null, true]); await step('day dept ' + w, 'getTasksForDate', s => [s[w], now, s.Packing]); await step('board ' + w, 'taskBoard', s => [s[w]]);
  await step('month ' + w, 'getTaskCountsForMonth', s => [s[w], now.slice(0, 7), null]); await step('sum ' + w, 'dailySummary', s => [s[w]]); await step('search ' + w, 'searchTasks', s => [s[w], 'pack DUFFLE']); await step('search log ' + w, 'searchTasks', s => [s[w], 'invoice print']); await step('briefs ' + w, 'chatTaskBriefs', s => [s[w], [s.t1, s.t2, s.t4, s.t5, 'zz']]);
}
// Settings, status, reminders
await step('pin none', 'settingsPinStatus', s => [s.admin]); await step('no pin', 'getPushSettings', s => [s.admin]); await step('pin bad', 'setSettingsPin', s => [s.admin, '', '12']); await step('pin', 'setSettingsPin', s => [s.admin, '', '4321']); await step('lock', 'lockSettings', s => [s.admin]); await step('pin wrong', 'unlockSettings', s => [s.admin, '1111']); await step('pin right', 'unlockSettings', s => [s.admin, '4321']);
await step('link bad', 'setProductionLink', s => [s.admin, 'http://x', 'y']); await step('link', 'setProductionLink', s => [s.admin, 'https://script.google.com/macros/s/AK/exec', 'secret-secret-1']); await step('skus', 'chatSkus', s => [s.mina]); await step('skus no', 'chatSkus', s => [s.asha]);
await step('cut no', 'chatSend', s => [s.asha, 'feed', { cuttings: [{ sku: 'BELT-01', qty: 5 }] }]); await step('cut bad', 'chatSend', s => [s.mina, 'feed', { cuttings: [{ sku: 'BELT-01', qty: 1.5 }] }]); await step('cut', 'chatSend', s => [s.mina, 'feed', { cuttings: [{ sku: 'BELT-01', qty: 5 }] }], (s, r) => { s.cut = r.id; }); await step('cut more', 'chatEdit', s => [s.mina, s.cut, 'more', null, [{ sku: 'KIT-02', qty: 2 }]]);
await step('status', 'setMyStatus', s => [s.asha, 'leave', '', '']); await step('status own', 'setMyStatus', s => [s.ravi, 'custom', 'Bank', '2099-01-01T00:00:00Z']); await step('status bad', 'setMyStatus', s => [s.ravi, 'zz']); await step('meet', 'setMeetLink', s => [s.ravi, 'https://meet.google.com/abc']); await step('meet bad', 'setMeetLink', s => [s.ravi, 'ftp://x']);
await step('remind', 'remindMe', s => [s.asha, '2027-03-01T10:00:00Z', ' call  vendor ', 'task:' + s.t1], (s, r) => { s.rem = r.id; }); await step('remind past', 'remindMe', s => [s.asha, '2020-03-01T10:00:00Z', 'x', '']); await step('reminders', 'myReminders', s => [s.asha]); await step('cancel', 'cancelReminder', s => [s.asha, s.rem]);
await sync('end');
// Maintenance Mode: every one of the 68 calls, by an employee, another admin, a stranger and Pramil
const PIC = 'data:image/jpeg;base64,' + 'Ab+/'.repeat(23000), names = [...old.run('Object.keys(API_FUNCTIONS)')];
await step('add admin', 'addEmployee', s => [s.admin, { name: 'Second Admin', email: 'two@test.in', password: 'pass123', role: 'admin' }]); await step('login admin', 'login', ['two@test.in', 'pass123'], (s, r) => { s.two = r.token; });
await step('maint off', 'maintStatus', []); await step('no picture', 'maintImage', []);
for (const w of ['asha', 'two']) { await step('switch by ' + w, 'setMaintenance', s => [s[w], true]); await step('picture by ' + w, 'setMaintenanceImage', s => [s[w], PIC]); } await step('switch no login', 'setMaintenance', ['', true]);
await step('picture bad', 'setMaintenanceImage', s => [s.admin, 'https://x.y/z.png']); await step('picture svg', 'setMaintenanceImage', s => [s.admin, 'data:image/svg+xml;base64,AAAA']); await step('picture big', 'setMaintenanceImage', s => [s.admin, 'data:image/png;base64,' + 'A'.repeat(96000)]);
await step('picture', 'setMaintenanceImage', s => [s.admin, PIC]); await step('picture shown', 'maintImage', []);
await step('maint ON', 'setMaintenance', s => [s.admin, true]); await step('is on', 'maintStatus', []);
const snap = async () => [JSON.stringify(Object.entries(old.sheets).filter(([n]) => n !== 'Sessions').map(([n, s]) => [n, s.d])), JSON.stringify(await Promise.all(['tasks', 'messages', 'employees', 'departments', 'sessions', 'chat_reads', 'reminders', 'conversations', 'devices', 'files'].map(t => neu.db.prepare('SELECT * FROM ' + t).all().then(r => r.results))))];
const was = await snap(); let closed = 0;
for (const w of ['asha', 'two', 'nobody']) for (const fn of names) {
  if (/^(logout|unregisterDevice|login)$/.test(fn)) continue;
  const r = (await neu.call({ fn, args: [sn[w] || '', {}, {}] })), o = old.call({ fn, args: [so[w] || '', {}, {}] }), shut = x => !x.ok && x.error === 'Maintenance Mode On – Mark 8 in Production';
  if (shut(o) !== shut(r)) { bad++; console.log('DIFFERENT lock: ' + fn + ' by ' + w, o.error, '|', r.error); } else ok++; if (shut(r)) closed++;
}
console.log('Maintenance Mode ON: ' + closed + ' calls by others refused.');
const now2 = await snap(); if (now2[0] !== was[0] || now2[1] !== was[1]) { bad++; console.log('SOMETHING CHANGED DURING MAINTENANCE') }
await step('login shut', 'login', ['ravi@test.in', 'pass123']); await step('start shut', 'appStart', s => [s.asha]); await step('check shut', 'validateSession', s => [s.asha]); await step('forgot shut', 'requestPasswordReset', ['asha@test.in']); await step('code shut', 'resetPasswordWithCode', ['asha@test.in', '123456', 'newpass1']);
await step('Pramil logs in', 'login', ['boss@test.in', 'secret1'], (s, r) => { s.admin2 = r.token; }); await step('Pramil starts', 'appStart', s => [s.admin2]); await step('Pramil board', 'taskBoard', s => [s.admin]); await step('Pramil task', 'createTask', s => [s.admin, { name: 'during maintenance', people: [s.ashaId] }]);
await step('picture removed', 'setMaintenanceImage', s => [s.admin, '']); await step('maint OFF', 'setMaintenance', s => [s.admin, false]); await step('open again', 'taskBoard', s => [s.asha]); await sync('after maintenance');
await step('own pw bad', 'changeOwnPassword', s => [s.asha, 'zz', 'newpass1']); await step('own pw', 'changeOwnPassword', s => [s.asha, 'pass123', 'newpass1']); await step('new login', 'login', ['asha@test.in', 'newpass1']); await step('admin pw', 'setEmployeePassword', s => [s.admin, s.raviId, 'other12']);
await step('logout', 'logout', s => [s.mina]); await step('after logout', 'validateSession', s => [s.mina]); await step('unknown', 'dropTables', []); await step('hidden fn', 'constructor', []);
await step('off', 'updateEmployee', s => [s.admin, s.raviId, { active: false }]); await step('off call', 'taskBoard', s => [s.ravi]); await step('off login', 'login', ['ravi@test.in', 'other12']);
await new Promise(r => setTimeout(r, 500));
const phones = { [so.adminId]: 'phone-boss', [so.ashaId]: 'phone-asha', [so.raviId]: 'phone-ravi', [so.minaId]: 'phone-mina' };
const line = (n, phone, d) => phone + ' | ' + d.title + ' | ' + d.body + ' | ' + n(d.conv || d.taskId || '');
const po = old.pushes.flatMap(q => q.to.map(id => line(nOld, phones[id], { ...q.data, title: q.title, body: q.body }))).sort();
const pn = neu.out.filter(o => o.url.includes('fcm.')).map(o => JSON.parse(o.text).message).map(m => line(nNew, m.token, m.data)).sort();
const same = po.length === pn.length && po.every((x, i) => x === pn[i]);
if (!same) { bad++; console.log('NOTIFICATIONS DIFFER\n only old: ' + po.filter(x => !pn.includes(x)).join('\n   ') + '\n only new: ' + pn.filter(x => !po.includes(x)).join('\n   ')); }
console.log(`\nNotifications compared: ${po.length} old, ${pn.length} new, ${same ? 'all the same' : 'DIFFERENT'}.`);
console.log(`Answers compared: ${ok + bad}. Same: ${ok}. Different: ${bad}.`);
await neu.mf.dispose();
process.exit(bad ? 1 : 0);
