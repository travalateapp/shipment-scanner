// What the old app did not have: the copy from the Sheet, simultaneous saves, retries, plain file uploads, timed jobs.
import assert from 'node:assert/strict';
import { oldBackend } from '../../../test/apps-script.mjs';
import { worker } from '../../../test/worker.mjs';
import { runScript } from '../../../test/run-script.mjs';
const old = oldBackend(process.argv[2] || '../daily-task-app/Code.gs'), O = (fn, ...args) => { const r = old.call({ fn, args }); if (!r.ok) throw new Error(fn + ': ' + r.error); return r.result; };
const neu = await worker('travalbook'), N = async (fn, ...args) => { const r = await neu.call({ fn, args }); if (!r.ok) throw new Error(r.error); return r.result; };
const done = m => console.log('ok  ' + m), one = async (sql, ...a) => neu.db.prepare(sql).bind(...a).first();
// ── Before the copy nobody can make themselves admin
assert.deepEqual(await N('appStart', ''), {}); await assert.rejects(N('bootstrapFirstAdmin', 'X', 'x@x.x', '123456'), /already/); done('an empty server cannot be taken over by a stranger');
// ── Copy: the real copy script, reading the old app's sheets
const boss = O('bootstrapFirstAdmin', 'Boss', 'boss@test.in', 'pässwörd1'), dept = O('createDepartment', boss.token, 'Packing').id, asha = O('addEmployee', boss.token, { name: 'Asha', email: 'asha@test.in', password: 'pass123', departments: [dept] });
const ashaTok = O('login', 'asha@test.in', 'pass123').token, pic = O('chatSend', boss.token, 'feed', { text: '=SUM(1) @Asha pack', mentions: { people: [asha.id] }, att: [{ kind: 'image', name: 'Belt.PNG', mime: 'image/png', data: Buffer.from('picture').toString('base64') }] });
O('taskAction', ashaTok, pic.taskIds[0], 'ack', { next: 'scheduled', when: '2027-01-05T10:30' }); O('registerDevice', ashaTok, 'phone-asha'); O('remindMe', ashaTok, new Date(Date.now() + 1500).toISOString(), 'call', 'feed'); O('chatSend', ashaTok, 'dm_' + [asha.id, boss.employee.id].sort().join('_'), { text: 'hi' });
const log = [], from = new URL('../../../tools/copy-from-sheet.gs', import.meta.url), MEET = 'https://meet.google.com/x';
const runCopy = (fn, secret = 'i'.repeat(32)) => runScript(from, fn, { props: { SHEET_ID: 'x', WORKER_URL: 'http://t', IMPORT_SECRET: secret, MEET_LINK: MEET }, books: { x: old.sheets }, http: neu.http, log, driveFile: id => old.run(`DriveApp.getFileById(${JSON.stringify(id)})`) });
await assert.rejects(runCopy('copyAll', 'wrong'), /Not allowed/); done('the copy needs the secret');
await runCopy('copyAll'); await runCopy('copyAll'); assert.match(log.join(), /All rows match.*files: 1/); assert.equal(log.length, 1); done('copied twice, every row count matches: ' + log[0].slice(17, 90) + '…');
assert.equal((await N('login', 'boss@test.in', 'pässwörd1')).employee.name, 'Boss'); done('old passwords work');
const a = await N('chatSync', ashaTok, 0), b = O('chatSync', ashaTok, 0);
const strip = r => JSON.stringify(r.msgs.map(m => Object.entries(m).sort())); assert.equal(strip(a), strip(b)); assert.ok(a.seq > 1000000); assert.equal(a.meet, MEET); done('phones stay logged in and see the same messages');
const sortKeys = o => Object.fromEntries(Object.entries(o).sort()); assert.deepEqual((await N('taskBoard', ashaTok)).map(sortKeys), JSON.parse(JSON.stringify(O('taskBoard', ashaTok))).map(sortKeys)); done('tasks and their history are the same');
assert.equal(Buffer.from((await N('chatFile', ashaTok, pic.id, 0)).data, 'base64').toString(), 'picture'); done('copied photos open');
// ── Simultaneous saves
const T = pic.taskIds[0]; await N('taskAction', ashaTok, T, 'start', {});
const res = await Promise.all(Array.from({ length: 6 }, (_, i) => neu.call({ fn: 'taskAction', args: [i % 2 ? ashaTok : boss.token, T, 'comment', { text: 'comment ' + i }] })));
const kept = (await N('taskBoard', ashaTok)).find(t => t.id === T).log.filter(e => e.type === 'comment').length;
assert.ok(res.every(r => r.ok), JSON.stringify(res.filter(r => !r.ok))); assert.equal(kept, 6); done('6 people saving at the same moment: all 6 kept');
const seqs = (await Promise.all(Array.from({ length: 5 }, (_, i) => N('chatSend', ashaTok, 'feed', { text: 'm' + i })))).map(m => m.seq); assert.equal(new Set(seqs).size, 5); done('5 messages at once: each has its own number');
// ── The same tap sent again
const rid = 'same-tap-0001', twice = await Promise.all([1, 2, 3].map(() => neu.call({ fn: 'chatSend', args: [ashaTok, 'feed', { text: 'only once' }], rid })));
assert.equal((await one("SELECT COUNT(*) c FROM messages WHERE text = 'only once'")).c, 1); assert.ok(twice.every(r => r.ok && r.result.id === twice[0].result.id)); done('a retried message is saved once');
// ── Plain file upload and download
const auth = { Authorization: 'Bearer ' + ashaTok }, big = Buffer.alloc(7 * 1024 * 1024, 7);
const up = await (await neu.http('/upload?name=big.pdf&mime=application/pdf', { method: 'POST', headers: auth, body: big })).json(); assert.ok(up.ok, up.error);
await assert.rejects(N('chatSend', boss.token, 'feed', { att: [{ kind: 'file', name: 'big.pdf', upload: up.result.id }] }), /lost/); done('someone else’s upload cannot be used');
const fm = await N('chatSend', ashaTok, 'feed', { att: [{ kind: 'file', name: 'big.pdf', mime: 'application/pdf', upload: up.result.id }] });
const dl = await neu.http('/file?msg=' + fm.id + '&i=0', { headers: auth }); assert.equal((await dl.arrayBuffer()).byteLength, big.length); assert.equal(dl.headers.get('X-File-Name'), 'big.pdf'); done('a 7 MB file goes up and down');
assert.equal((await (await neu.http('/upload?name=x', { method: 'POST', headers: auth, body: Buffer.alloc(9 * 1024 * 1024) })).json()).ok, false); assert.equal((await (await neu.http('/upload?name=x', { method: 'POST', body: 'x' })).json()).ok, false); assert.equal((await (await neu.http('/file?msg=' + fm.id)).json()).ok, false); done('over 8 MB or not logged in: refused');
// ── Hidden posts
await N('addEmployee', boss.token, { name: 'Ravi', email: 'ravi@test.in', password: 'pass123' }); const ravi = (await N('login', 'ravi@test.in', 'pass123')).token;
assert.equal((await N('chatSearch', ravi, 'pack')).length, 0); await assert.rejects(N('chatFile', ravi, pic.id, 0)); done('posts hidden from someone are hidden in search and files too');
// ── Wrong passwords
for (let i = 0; i < 10; i++) await assert.rejects(N('login', 'ravi@test.in', 'x'), /Incorrect/); await assert.rejects(N('login', 'ravi@test.in', 'pass123'), /Too many/); done('10 wrong passwords lock the login for 15 minutes');
// ── Forgot password
await N('requestPasswordReset', 'ravi@test.in'); const code = /is: (\d{6})/.exec(neu.bridge.mails.at(-1).body)[1], no = code === '000000' ? '111111' : '000000';
await assert.rejects(N('resetPasswordWithCode', 'ravi@test.in', no, 'newpass1'), /wrong/); const back = await N('resetPasswordWithCode', 'ravi@test.in', code, 'newpass1'); assert.equal(await N('validateSession', ravi), null); assert.ok(await N('validateSession', back.token)); await N('login', 'ravi@test.in', 'newpass1'); done('reset code by email works and logs out the other phones');
// ── Timed jobs
await new Promise(r => setTimeout(r, 1200)); const w = await neu.mf.getWorker(); await w.scheduled({ cron: '* * * * *' }); await w.scheduled({ cron: '* * * * *' });
assert.equal((await one('SELECT done FROM reminders')).done, 1); done('reminders go out by themselves, once');
// ── Maintenance switch: the Google Sheet the other apps read
const PR = 'd569f082-a92e-4032-88a9-388802fdafb7', G = neu.bridge, PIC = 'data:image/png;base64,' + 'Ab+/'.repeat(23000);
await neu.db.batch(['UPDATE employees SET id = ? WHERE id = ?', 'UPDATE sessions SET employee_id = ? WHERE employee_id = ?'].map(q => neu.db.prepare(q).bind(PR, boss.employee.id)));
await assert.rejects(N('setMaintenance', boss.token, true), /test copy/); assert.equal(G.d[0][1], 'OFF'); done('the test copy cannot close the real apps');
const sentBefore = neu.out.filter(o => o.text.includes('addCuttings')).length; await assert.rejects(N('chatSend', boss.token, 'feed', { cuttings: [{ sku: 'BELT-01', qty: 5 }] }), /test copy/); assert.equal(neu.out.filter(o => o.text.includes('addCuttings')).length, sentBefore); done('the test copy sends no cuttings to the real Production app');
await neu.db.prepare("INSERT INTO meta (key, value) VALUES ('live', '1')").run();
assert.equal(await N('setMaintenance', boss.token, true), true); assert.equal(G.d[0][1], 'ON'); await assert.rejects(N('taskBoard', ashaTok), /Maintenance Mode On/); assert.equal((await (await neu.http('/upload?name=x', { method: 'POST', headers: auth, body: 'x' })).json()).ok, false); assert.match((await (await neu.http('/file?msg=' + fm.id + '&i=0', { headers: auth })).json()).error, /Maintenance/); done('the switch reaches the Sheet of the other apps; files are closed too');
await N('setMaintenanceImage', boss.token, PIC); assert.equal(G.d[2].slice(1).map(x => x.replace(/^~/, '')).join(''), PIC); assert.equal(await N('maintImage'), PIC); done('the picture is in the Sheet, exactly the same');
G.down = true; await assert.rejects(N('setMaintenance', boss.token, false), /could not be reached/); assert.equal(await N('maintStatus'), true); assert.equal(G.d[0][1], 'ON'); G.down = false; done('Google not reachable: nothing changes and it says so');
const real = G.answer; let lost = 1; G.answer = t => { const a = real(t); return lost-- > 0 ? '' : a; }; assert.equal(await N('setMaintenance', boss.token, false), false); G.answer = real; assert.equal(G.d[0][1], 'OFF'); assert.equal(await N('maintStatus'), false); done('an answer lost on the way is checked, not guessed');
assert.equal(real(JSON.stringify({ secret: 'x'.repeat(32), do: 'setMaintenance', on: true })), '{"ok":false}'); assert.equal(G.d[0][1], 'OFF'); done('the bridge refuses a wrong secret');
await neu.db.prepare("DELETE FROM meta WHERE key = 'live'").run();
// ── Other websites
assert.equal((await neu.http('/api', { method: 'POST', body: '{}', headers: { Origin: 'https://evil.example' } })).headers.get('Access-Control-Allow-Origin'), null); assert.equal((await neu.http('/api', { method: 'OPTIONS', headers: { Origin: 'https://travalateapp.github.io' } })).headers.get('Access-Control-Allow-Origin'), 'https://travalateapp.github.io'); done('only your own pages may use the server');
// ── Live switch
await runCopy('copyAllAndGoLive'); await assert.rejects(runCopy('copyAll'), /live/); done('after going live a copy can no longer overwrite anything');
// ── Nightly copy to a Sheet
const to = new URL('../../../google/Backup.gs', import.meta.url), backup = {}, P = { WORKER_URL: 'http://t', BACKUP_SECRET: 'b'.repeat(32), BACKUP_ID: 'bk' };
await N('chatSend', ashaTok, 'feed', { text: '=2+2 is text' }); for (let i = 0; i < 310; i++) await neu.db.prepare("INSERT INTO reminders (id, employee_id, at, text, created_at, done) VALUES (?, 'x', '2026-01-01', '0012', '2026-01-01', 1)").bind('r' + i).run();
const night = (secret = P.BACKUP_SECRET) => runScript(to, 'nightlyCopy', { props: { ...P, BACKUP_SECRET: secret }, books: { bk: backup }, http: neu.http, log });
await assert.rejects(night('wrong'), /Not allowed/); await night(); await night();
assert.equal(backup.Reminders.d.length, 312); assert.ok(!backup.Sessions && !backup.Devices && !backup.Employees.d[0].includes('PasswordHash') && !backup.Employees.d[0].includes('Salt')); assert.ok(backup.ChatMessages.d.some(r => r.includes('=2+2 is text'))); done('nightly copy: every row, over several pages, without passwords, logins or phone keys');
await neu.db.prepare("DELETE FROM reminders WHERE id LIKE 'r%' AND length(id) < 5").run(); await night(); assert.equal(backup.Reminders.d.filter(r => r[0] !== '').length, 2); done('rows deleted in the app also leave the copy');
// ── Going back to the old app
const back2 = (more, books = { orig: old.sheets }) => runScript(to, 'copyBackToOldApp', { props: { ...P, SHEET_ID: 'orig', ...more }, books, http: neu.http, log, newFile: b => old.run('DriveApp').getFolderById('x').createFile(b).getId() });
await assert.rejects(back2({}), /COPY_BACK/); done('going back needs a clear yes');
const before = old.sheets.Tasks.d.length; await N('addEmployee', boss.token, { name: 'Kiran', email: 'kiran@test.in', password: 'kiran99' }); await N('createTask', ashaTok, { name: 'made on Cloudflare', people: [asha.id] }); log.length = 0; const info = await back2({ COPY_BACK: 'YES' });
assert.equal(old.sheets.Tasks.d.length, before + 1); assert.equal(info.copies, 1);
const seqLine = log.find(l => l.includes('chat_seq')); old.props.chat_seq = seqLine.split('= ')[1]; old.cache.clear();
const pdf = await N('chatSend', ashaTok, 'feed', { att: [{ kind: 'file', name: 'n.pdf', data: Buffer.from('new file').toString('base64') }] }); await back2({ COPY_BACK: 'YES' });
const na = await N('chatSync', ashaTok, 0), nb = O('chatSync', ashaTok, 0); assert.equal(na.msgs.length, nb.msgs.length); assert.equal(strip(na), strip(nb)); assert.ok(nb.seq > na.seq);
assert.deepEqual((await N('taskBoard', ashaTok)).map(sortKeys), JSON.parse(JSON.stringify(O('taskBoard', ashaTok))).map(sortKeys)); assert.equal(O('login', 'kiran@test.in', 'kiran99').employee.name, 'Kiran'); O('chatSend', ashaTok, 'feed', { text: 'old app works again' }); done('back on the old app: same messages, tasks, history and passwords, and it can be used');
assert.equal(Buffer.from(O('chatFile', ashaTok, pdf.id, 0).data, 'base64').toString(), 'new file'); done('files added on Cloudflare open in the old app');
// ── Cost and speed of the check phones make all day
const s = await N('chatSync', ashaTok, 0); const t0 = performance.now(); for (let i = 0; i < 200; i++) await N('chatSync', ashaTok, s.seq); console.log('\n"Anything new?" check: ' + ((performance.now() - t0) / 200).toFixed(1) + ' ms each on this machine (network time not included)');
const m = await neu.db.batch([neu.db.prepare('SELECT s.expires_at, e.* FROM sessions s LEFT JOIN employees e ON e.id = s.employee_id WHERE s.token = ?').bind(ashaTok), neu.db.prepare("SELECT key, value FROM meta WHERE key IN ('chat_seq', 'task_ver', 'meet_link')")]);
console.log('Rows read per check: ' + m.reduce((n, r) => n + r.meta.rows_read, 0));
await neu.mf.dispose();
