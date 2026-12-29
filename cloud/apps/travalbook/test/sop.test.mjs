// SOP: only admins set it, the chosen employees do it together, notes get the server's time, not started = missed.
import assert from 'node:assert/strict';
import { worker } from '../../../test/worker.mjs';
const ok = s => console.log('ok  ' + s), w = await worker('travalbook', { ALLOW_BOOTSTRAP: '1' });
const N = async (fn, ...args) => { const r = await w.call({ fn, args }); if (!r.ok) throw new Error(r.error); return r.result; };
const no = (re, fn, ...args) => assert.rejects(N(fn, ...args), re, fn), sql = (q, ...a) => w.db.prepare(q).bind(...a).all().then(r => r.results);
const boss = await N('bootstrapFirstAdmin', 'Boss', 'b@t.in', 'pass123'), B = boss.token;
for (const n of ['asha', 'ravi', 'kiran']) await N('addEmployee', B, { name: n, email: n + '@t.in', password: 'pass123' });
const [asha, ravi, kiran] = await Promise.all(['asha', 'ravi', 'kiran'].map(n => N('login', n + '@t.in', 'pass123'))), A = asha.token, R = ravi.token, K = kiran.token, a = asha.employee.id, r = ravi.employee.id;
const ist = (min = 0) => new Date(Date.now() + 330 * 60000 + min * 60000).toISOString(), today = () => ist().slice(0, 10), ago = n => ist(-1440 * n).slice(0, 10);
const all = '0123456', base = { name: 'Clean the floor', people: [a, r], days: all, from: '00:00', to: '23:59' };
const tick = async () => (await w.mf.getWorker()).scheduled({ cron: '* * * * *' }), pushes = () => w.out.filter(o => o.url.includes('fcm.'));
await no(/admin/, 'saveSop', A, base); await no(/admin/, 'sopList', A); await no(/admin/, 'deleteSop', A, 'x'); ok('only admins set an SOP');
for (const [x, re] of [[{ name: ' ' }, /what has/], [{ people: [] }, /employee/], [{ people: [boss.employee.id] }, /employee/], [{ days: '' }, /day/], [{ from: '9' }, /time/], [{ from: '10:00', to: '10:00' }, /after/]]) await no(re, 'saveSop', B, { ...base, ...x });
const s = await N('saveSop', B, base); assert.equal((await N('sopList', B)).length, 1); ok('wrong entries are refused, admins cannot be chosen');
assert.equal((await N('sopDay', A)).list[0].state, 'todo'); assert.equal((await N('sopDay', K)).list.length, 0); assert.equal((await N('sopDay', B)).list.length, 1); ok('the chosen people and admins see it, others do not');
await no(/Start it first/, 'sopStep', A, s.id, 'note', 'x'); await no(/other people/, 'sopStep', K, s.id, 'start'); await no(/other people/, 'sopStep', B, s.id, 'start');
const both = await Promise.all([N('sopStep', A, s.id, 'start'), N('sopStep', R, s.id, 'start')]); assert.equal((await sql('SELECT * FROM sop_runs')).length, 1); assert.ok(both.every(x => x.state === 'doing')); ok('two people start at the same moment: started once');
await no(/Write what was done/, 'sopStep', A, s.id, 'done', ' '); await no(/other people/, 'sopStep', K, s.id, 'note', 'x');
await N('sopStep', A, s.id, 'note', 'first floor'); const fin = await N('sopStep', R, s.id, 'done', 'second floor');
assert.deepEqual(fin.log.map(e => [e.type, e.text]), [['start', ''], ['note', 'first floor'], ['note', 'second floor'], ['done', '']]); assert.deepEqual(fin.log.slice(1).map(e => e.by), [a, r, r]); assert.ok(fin.log.every(e => Math.abs(Date.now() - Date.parse(e.at)) < 60000));
await no(/already finished/, 'sopStep', A, s.id, 'note', 'more'); ok('notes with name and time; finishing needs a note');
// Missed: an SOP that is some days old
const old = await N('saveSop', B, { ...base, name: 'Old one', people: [a] }); await sql("UPDATE sops SET since = ? WHERE id = ?", ago(3) + 'T12:00', old.id);
assert.equal((await N('sopDay', B, ago(1))).list[0].state, 'missed'); await no(/longer/, 'sopStep', A, 'nothing', 'start');
await N('saveSop', B, { ...old, name: 'New name', days: String((new Date(today() + 'T00:00:00Z').getUTCDay() + 1) % 7) }); // changing it writes down what was missed before
assert.deepEqual((await sql('SELECT day, name, state FROM sop_runs WHERE sop_id = ? ORDER BY day', old.id)).map(x => [x.day, x.name, x.state]), [3, 2, 1].map(n => [ago(n), 'Old one', 'missed'])); assert.equal((await N('sopDay', A)).list.length, 1); ok('days nobody started stay missed, also after the SOP changes');
const t2 = await N('saveSop', B, { ...base, name: 'Timer', people: [a] }); await sql('UPDATE sops SET since = ? WHERE id = ?', ago(1) + 'T00:00', t2.id); await tick(); await tick();
assert.deepEqual((await sql('SELECT day, state FROM sop_runs WHERE sop_id = ?', t2.id)), [{ day: ago(1), state: 'missed' }]); assert.equal((await sql('SELECT told FROM sops WHERE id = ?', t2.id))[0].told, today()); ok('the timer marks missed days, once');
if (ist().slice(11, 16) > '00:01') {
  const gone = await N('saveSop', B, { ...base, name: 'Gone', people: [a], to: ist(-1).slice(11, 16) }); assert.ok(!(await N('sopDay', B)).list.some(x => x.id === gone.id)); await no(/longer/, 'sopStep', A, gone.id, 'start');
  await sql('UPDATE sops SET since = ? WHERE id = ?', today() + 'T00:00', gone.id); assert.equal((await N('sopDay', B)).list.find(x => x.id === gone.id).state, 'missed'); await no(/missed/, 'sopStep', A, gone.id, 'start'); await tick(); await no(/missed/, 'sopStep', A, gone.id, 'start'); ok('after the end time it cannot be started; one made after its time begins tomorrow');
}
if (ist().slice(11, 16) < '23:57') { const later = await N('saveSop', B, { ...base, name: 'Later', people: [a], from: '23:58' }); await no(/starts at 11:58 pm/, 'sopStep', A, later.id, 'start'); ok('not before its time'); }
const up = (await N('sopDay', A)).next.find(x => x.id === old.id); assert.equal(up.on, ago(-1)); assert.equal((await N('sopDay', K)).next.length, 0); assert.equal((await N('sopDay', A, ago(1))).next.length, 0); ok('what is not for today is still shown, with its next day');
// Dates of the month
const dom = d => Number(d.slice(8)), nextDay = f => { for (let n = 1; n < 63; n++) if (f(ago(-n), ago(-n - 1))) return ago(-n); }, coming = async id => (await N('sopDay', B)).next.find(x => x.id === id);
const mon = await N('saveSop', B, { ...base, name: 'Monthly', people: [a], days: '', dates: [dom(today())] }); assert.deepEqual([mon.days, mon.dates], ['', [dom(today())]]); assert.ok((await N('sopDay', A)).list.some(x => x.id === mon.id && x.state === 'todo'));
const other = dom(today()) === 5 ? 6 : 5; await N('saveSop', B, { ...mon, dates: [other, other, 0, 33, 'x'] }); assert.ok(!(await N('sopDay', A)).list.some(x => x.id === mon.id)); await no(/longer/, 'sopStep', A, mon.id, 'start');
let c = await coming(mon.id); assert.deepEqual(c.dates, [other]); assert.equal(c.on, nextDay(d => dom(d) === other));
await N('saveSop', B, { ...mon, dates: [31] }); c = await coming(mon.id); if (dom(today()) !== 31) assert.equal(c.on, nextDay(d => dom(d) === 31));
await N('saveSop', B, { ...mon, dates: [32] }); c = await coming(mon.id); if (dom(ago(-1)) !== 1) assert.equal(c.on, nextDay((d, after) => dom(after) === 1));
await no(/at least one day/, 'saveSop', B, { ...mon, dates: [] });
await N('saveSop', B, { ...mon, dates: [dom(ago(1))] }); await sql('UPDATE sops SET since = ? WHERE id = ?', ago(3) + 'T00:00', mon.id); await tick();
assert.deepEqual((await sql('SELECT day, state FROM sop_runs WHERE sop_id = ?', mon.id)), [{ day: ago(1), state: 'missed' }]);
await N('saveSop', B, { ...mon, days: all, dates: [] }); assert.ok((await N('sopDay', A)).list.some(x => x.id === mon.id)); ok('dates of the month: only on those dates, 31st and last day, missed, and back to weekdays');
await N('deleteSop', B, s.id); assert.ok(!(await N('sopList', B)).some(x => x.id === s.id)); assert.equal((await N('sopDay', B)).list.find(x => x.id === s.id).state, 'done'); ok('a deleted SOP keeps its history');
await w.mf.dispose();
