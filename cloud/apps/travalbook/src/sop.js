// SOP: work that only admins set, for fixed days and times. The chosen employees do it together: one of them starts it,
// everybody's notes carry their name and the server's time. Not started before the end time = missed, for good.
import { change, nowIso, parseArray, row, rows, uniq, uuid, write } from '../../../shared/lib.js';
import { directory, requireAdmin, requireSession } from './people.js';
import { granted } from '../../../shared/rights/table.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
let fmt = null;
/** India time now, as yyyy-MM-ddTHH:mm. */
function clock(cx) {
  fmt = fmt || new Intl.DateTimeFormat('en-CA', { timeZone: cx.env.TIMEZONE || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = {}; fmt.formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
const ampm = t => { const [h, m] = t.split(':').map(Number); return (h % 12 || 12) + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? ' am' : ' pm'); };
const back = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
const toSop = r => ({ id: r.id, name: r.name, people: parseArray(r.people), days: r.days, dates: parseArray(r.dates), from: r.from_time, to: r.to_time, since: r.since, told: r.told });
const toRun = r => ({ id: r.sop_id, day: r.day, name: r.name, people: parseArray(r.people), from: r.from_time, to: r.to_time, state: r.state, log: parseArray(r.log) });
/** Weekdays, or dates of the month when there are any (LAST = the last day; a month without a 31st has no 31st). */
const LAST = 32, falls = (s, day) => (s.dates.length ? s.dates.includes(Number(day.slice(8))) || (s.dates.includes(LAST) && back(day, -1).slice(8) === '01') : s.days.includes(String(new Date(day + 'T00:00:00Z').getUTCDay())));
/** Is this one to be done on that day? Not when its end time had passed before it was made or changed. */
const isOn = (s, day) => falls(s, day) && day + 'T' + s.to > s.since;
const active = async cx => (await rows(cx, 'SELECT * FROM sops WHERE active = 1 ORDER BY from_time, n')).map(toSop);
const addRun = (cx, s, day, state, log) => change(cx, 'INSERT INTO sop_runs (id, sop_id, day, name, people, from_time, to_time, state, log) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING',
  s.id + '_' + day, s.id, day, s.name, JSON.stringify(s.people), s.from, s.to, state, JSON.stringify(log));

/** What has to be written down now: days that were missed, and notifications for what can be started. */
async function due(cx, daysBack) {
  const sops = await active(cx), out = { missed: [], tell: [] };
  if (!sops.length) return out;
  const now = clock(cx), today = now.slice(0, 10), live = new Set((await directory(cx)).people.map(p => p.id));
  const has = new Set((await rows(cx, 'SELECT id FROM sop_runs WHERE day >= ?', back(today, daysBack))).map(r => r.id));
  sops.filter(s => s.people.some(p => live.has(p))).forEach(s => {
    for (let n = daysBack; n >= 0; n--) { const d = back(today, n); if (isOn(s, d) && d + 'T' + s.to <= now && !has.has(s.id + '_' + d)) out.missed.push([s, d]); }
    if (s.told !== today && isOn(s, today) && today + 'T' + s.from <= now && today + 'T' + s.to > now && !has.has(s.id + '_' + today)) out.tell.push([s, today]);
  });
  return out;
}
const settle = async (cx, daysBack) => { const d = await due(cx, daysBack); d.missed.forEach(([s, day]) => addRun(cx, s, day, 'missed', [])); return d; };
/** Every minute. Nothing is written when nothing is due. */
export async function sopTick(cx) {
  const daysBack = new Date().getUTCMinutes() === 23 ? 14 : 1, d = await due(cx, daysBack);
  if (!d.missed.length && !d.tell.length) return;
  await write(cx, async () => {
    (await settle(cx, daysBack)).tell.forEach(([s, day]) => {
      change(cx, 'UPDATE sops SET told = ? WHERE id = ?', day, s.id);
      cx.push.push({ to: s.people, title: 'SOP: time to start', body: `${s.name} (start before ${ampm(s.to)})`.slice(0, 300), data: { kind: 'sop', taskId: '', conv: 'sop' } });
    });
  });
}

const AHEAD = Array.from({ length: 62 }, (_, i) => i + 1); // from one 31st to the next can be two months
/** One day. Admins see everything, employees only their own. next: what is set, but not for today, with its next day. */
export async function sopDay(cx, token, day) {
  const emp = await requireSession(cx, token), now = clock(cx), today = now.slice(0, 10);
  day = DAY.test(String(day || '')) && day < today ? String(day) : today;
  const runs = (await rows(cx, 'SELECT * FROM sop_runs WHERE day = ? ORDER BY n', day)).map(toRun), have = new Set(runs.map(r => r.id));
  const live = new Set((await directory(cx)).people.map(p => p.id)), sops = await active(cx), boss = emp.role === 'admin' || await granted(cx, 'sop.e'), sees = r => boss || r.people.includes(emp.id);
  const rest = sops.filter(s => !have.has(s.id) && isOn(s, day) && s.people.some(p => live.has(p)))
    .map(s => ({ id: s.id, day, name: s.name, people: s.people, from: s.from, to: s.to, state: day + 'T' + s.to <= now ? 'missed' : 'todo', log: [] }));
  const next = day !== today ? [] : sops.filter(s => sees(s) && !have.has(s.id) && !isOn(s, today))
    .map(s => ({ id: s.id, name: s.name, people: s.people, days: s.days, dates: s.dates, from: s.from, to: s.to, on: AHEAD.map(n => back(today, -n)).find(d => isOn(s, d)) || '' })).sort((a, b) => (a.on + a.from).localeCompare(b.on + b.from));
  return { day, today, next, list: runs.concat(rest).filter(sees).sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.name.localeCompare(b.name)) };
}
/** act: start | note | done. Only the chosen people, only today. */
export const sopStep = (cx, token, id, act, text) => write(cx, async () => {
  const emp = await requireSession(cx, token), now = clock(cx), today = now.slice(0, 10); id = String(id);
  text = String(text || '').trim().slice(0, 500);
  const r = await row(cx, 'SELECT * FROM sop_runs WHERE id = ?', id + '_' + today), line = (type, t) => ({ at: nowIso(), by: emp.id, type, text: t });
  if (act === 'start') {
    if (r && r.state === 'missed') throw new Error('The time for this is over. It is marked as missed.');
    if (r) return mine(emp, toRun(r)); // somebody of the group was a moment earlier
    const s = (await active(cx)).find(x => x.id === id);
    if (!s || !isOn(s, today)) throw new Error('This is no longer on the list for today.');
    mine(emp, s);
    if (today + 'T' + s.from > now) throw new Error('This starts at ' + ampm(s.from) + '.');
    if (today + 'T' + s.to <= now) throw new Error('The time for this is over. It is marked as missed.');
    const log = [line('start', '')]; addRun(cx, s, today, 'doing', log);
    return { id, day: today, name: s.name, people: s.people, from: s.from, to: s.to, state: 'doing', log };
  }
  if (act !== 'note' && act !== 'done') throw new Error('Unknown step.');
  if (!r) throw new Error('Start it first.');
  const run = mine(emp, toRun(r));
  if (run.state !== 'doing') throw new Error(run.state === 'done' ? 'This is already finished.' : 'The time for this is over. It is marked as missed.');
  if (act === 'note' && !text) throw new Error('Write what was done.');
  if (act === 'done' && !text && !run.log.some(e => e.type === 'note')) throw new Error('Write what was done first.');
  if (run.log.length >= 100) throw new Error('This has 100 notes already.');
  if (text) run.log.push(line('note', text));
  if (act === 'done') { run.log.push(line('done', '')); run.state = 'done'; }
  change(cx, 'UPDATE sop_runs SET state = ?, log = ? WHERE id = ?', run.state, JSON.stringify(run.log), r.id);
  return run;
});
function mine(emp, x) { if (!x.people.includes(emp.id)) throw new Error('This is for other people.'); return x; }

/* ── Only admins ── */
export async function sopList(cx, token) { await requireAdmin(cx, token, 'sop.e'); return (await active(cx)).map(({ since, told, ...s }) => s); }
export const saveSop = (cx, token, x) => write(cx, async () => {
  const emp = await requireAdmin(cx, token, 'sop.e'), now = clock(cx), { people: all } = await directory(cx); x = x || {};
  const name = String(x.name || '').replace(/\s+/g, ' ').trim().slice(0, 200), from = String(x.from || ''), to = String(x.to || '');
  const dates = uniq((Array.isArray(x.dates) ? x.dates : []).map(Number).filter(d => Number.isInteger(d) && d >= 1 && d <= LAST)).sort((p, q) => p - q);
  const days = dates.length ? '' : uniq(String(x.days || '').split('').filter(d => /[0-6]/.test(d))).sort().join('');
  const people = uniq((Array.isArray(x.people) ? x.people : []).map(String)).filter(id => all.some(p => p.id === id && p.role !== 'admin'));
  if (!name) throw new Error('Write what has to be done.');
  if (!people.length) throw new Error('Choose at least one employee.');
  if (!days && !dates.length) throw new Error('Choose at least one day.');
  if (!TIME.test(from) || !TIME.test(to)) throw new Error('Choose the start and end time.');
  if (to <= from) throw new Error('The end time must be after the start time.');
  await settle(cx, 14); // what was missed until now stays missed under the old rule
  if (x.id) {
    const was = await row(cx, 'SELECT * FROM sops WHERE id = ? AND active = 1', String(x.id));
    if (!was) throw new Error('This SOP was deleted.');
    const same = was.days === days && was.dates === JSON.stringify(dates) && was.from_time === from && was.to_time === to;
    change(cx, 'UPDATE sops SET name = ?, people = ?, days = ?, dates = ?, from_time = ?, to_time = ?, since = ?, told = ?, updated_at = ? WHERE id = ?', name, JSON.stringify(people), days, JSON.stringify(dates), from, to, same ? was.since : now, same ? was.told : '', nowIso(), was.id);
    return { id: was.id, name, people, days, dates, from, to };
  }
  const id = uuid();
  change(cx, 'INSERT INTO sops (id, name, people, days, dates, from_time, to_time, since, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, name, JSON.stringify(people), days, JSON.stringify(dates), from, to, now, emp.id, nowIso(), nowIso());
  return { id, name, people, days, dates, from, to };
});
/** The days that were done or missed stay visible. */
export const deleteSop = (cx, token, id) => write(cx, async () => {
  await requireAdmin(cx, token, 'sop.e'); await settle(cx, 14);
  change(cx, 'UPDATE sops SET active = 0, updated_at = ? WHERE id = ?', nowIso(), String(id));
  return true;
});
