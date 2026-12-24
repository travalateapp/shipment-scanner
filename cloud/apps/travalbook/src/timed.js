// Reminders, the 9:00 digest and "waiting for your acknowledgement" pushes. Cloudflare runs this every minute,
// whether or not anyone has the app open.
import { change, localTime, metas, nowIso, parseJson, row, rows, setMeta, today, uuid, write } from '../../../shared/lib.js';
import { directory, requireSession } from './people.js';
import { assignees } from './push.js';
import { flushPush } from '../../../shared/firebase.js';
import { canAck, loadTasks } from './tasks.js';
import { syncMaintenance } from '../../../shared/maintenance.js';
import { cleanFiles } from '../../../shared/files.js';

export const remindMe = (cx, token, at, text, ref) => write(cx, async () => {
  const emp = await requireSession(cx, token), when = new Date(at);
  if (isNaN(when)) throw new Error('Choose when.');
  if (when.getTime() < Date.now() - 60000) throw new Error('That time has passed.');
  if (when.getTime() > Date.now() + 366 * 864e5) throw new Error('Choose a time within a year.');
  const r = { id: uuid(), at: when.toISOString(), text: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Reminder',
    ref: /^(task:[\w-]{1,80}|feed|[gd]m?_[\w-]{1,120}|dept_[\w-]{1,80})$/.test(String(ref || '')) ? String(ref) : '' };
  change(cx, 'INSERT INTO reminders (id, employee_id, at, text, ref, created_at) VALUES (?, ?, ?, ?, ?, ?)', r.id, emp.id, r.at, r.text, r.ref, nowIso());
  return r;
});
export async function myReminders(cx, token) {
  const emp = await requireSession(cx, token);
  return rows(cx, 'SELECT id, at, text, ref FROM reminders WHERE done = 0 AND employee_id = ? ORDER BY at, n', emp.id);
}
export async function cancelReminder(cx, token, id) {
  const emp = await requireSession(cx, token);
  await cx.db.prepare('UPDATE reminders SET done = 1 WHERE id = ? AND employee_id = ?').bind(String(id), emp.id).run();
  return myReminders(cx, token);
}

export async function tick(cx) {
  const steps = [syncMaintenance, dueReminders, digest, ackNags];
  if (new Date().getUTCMinutes() === 17) steps.push(cleanUp);
  for (const f of steps) { try { await f(cx); flushPush(cx); } catch (e) { cx.push.length = 0; console.error(f.name + ': ' + e.message); } }
}
async function dueReminders(cx) {
  if (!(await row(cx, 'SELECT 1 AS x FROM reminders WHERE done = 0 AND at <= ? LIMIT 1', nowIso()))) return;
  await write(cx, async () => {
    const now = nowIso();
    (await rows(cx, 'SELECT * FROM reminders WHERE done = 0 AND at <= ? ORDER BY n', now)).forEach(r => {
      const task = r.ref.startsWith('task:') ? r.ref.slice(5) : '';
      cx.push.push({ to: [r.employee_id], title: '⏰ Reminder', body: r.text.slice(0, 300), data: { kind: 'reminder', taskId: task, conv: task ? '' : r.ref } });
    });
    change(cx, 'UPDATE reminders SET done = 1 WHERE done = 0 AND at <= ?', now);
  });
}
const peopleWithPhones = async cx => {
  const has = (await rows(cx, 'SELECT DISTINCT employee_id FROM devices')).map(r => r.employee_id);
  return (await directory(cx)).people.filter(p => has.includes(p.id));
};
async function digest(cx) {
  if (localTime(cx).hour < 9 || (await metas(cx, 'digest_day')).digest_day === today(cx)) return;
  await write(cx, async () => {
    const day = today(cx);
    if ((await metas(cx, 'digest_day')).digest_day === day) return;
    setMeta(cx, 'digest_day', day);
    const people = await peopleWithPhones(cx), open = people.length ? await loadTasks(cx, "status <> 'complete'") : [];
    people.forEach(p => {
      const mine = open.filter(t => { const a = assignees(t); return a.length ? a.includes(p.id) : p.departments.includes(t.departmentId); });
      if (!mine.length) return;
      const n = f => mine.filter(f).length, parts = [mine.length + ' open'];
      const ack = n(t => t.status === 'todo' && (assignees(t).includes(p.id) || p.role !== 'admin')), sched = n(t => t.status === 'scheduled' && t.scheduledFor.slice(0, 10) === day), late = n(t => t.deadline && t.deadline < day);
      if (ack) parts.push(ack + ' to acknowledge');
      if (sched) parts.push(sched + ' scheduled today');
      if (late) parts.push(late + ' overdue');
      cx.push.push({ to: [p.id], title: '☀ Good morning, ' + p.name.split(' ')[0], body: 'Your tasks: ' + parts.join(' · '), data: { kind: 'digest', taskId: '' } });
    });
  });
}
const NAG_MS = 3 * 3600e3;
async function ackNags(cx) {
  const h = localTime(cx).hour;
  if (h < 8 || h >= 21 || Date.now() - Number((await metas(cx, 'acknag_check')).acknag_check || 0) < 10 * 60e3) return;
  await write(cx, async () => {
    const now = Date.now(), sent = parseJson((await metas(cx, 'acknag_sent')).acknag_sent, {}), keep = {};
    setMeta(cx, 'acknag_check', now);
    const due = (await loadTasks(cx, "status = 'todo'")).filter(t => { keep[t.id] = sent[t.id] || now; return now - keep[t.id] >= NAG_MS; });
    due.forEach(t => { keep[t.id] = now; });
    setMeta(cx, 'acknag_sent', JSON.stringify(keep));
    if (!due.length) return;
    (await peopleWithPhones(cx)).forEach(p => {
      const list = due.filter(t => canAck(p, t));
      if (list.length) cx.push.push({ to: [p.id], title: '⏳ ' + (list.length === 1 ? 'A task is' : list.length + ' tasks are') + ' waiting for your acknowledgement',
        body: list.slice(0, 5).map(t => '• ' + t.name).join('\n').slice(0, 300), data: { kind: 'acknag', taskId: list.length === 1 ? list[0].id : '' } });
    });
  });
}
async function cleanUp(cx) {
  await cx.db.batch([
    cx.db.prepare('DELETE FROM kv WHERE exp < ?').bind(Date.now()),
    cx.db.prepare('DELETE FROM rids WHERE at < ?').bind(Date.now() - 864e5),
    cx.db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(nowIso()),
  ]);
  await cleanFiles(cx);
}
