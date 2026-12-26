// Tasks: who sees them, who works them, their steps and history.
import { change, daysAgo, nextSeq, nowIso, parseArray, row, rows, taskChanged, today, uuid, write } from '../../../shared/lib.js';
import { directory, requireSession } from './people.js';
import { assignees, queueTaskPush } from './push.js';
import { flushPush } from '../../../shared/firebase.js';
import { keepFiles, takeFiles } from '../../../shared/files.js';
import { copyPlaces, placeNew } from './lists.js';

const STATUSES = ['todo', 'scheduled', 'progress', 'complete'];
const LOG_MAX = 500; // newest history lines kept per task (the Sheet kept 150)

export const toTask = r => ({
  id: r.id, departmentId: r.department_id, date: r.date, status: r.status || 'todo', sortOrder: r.sort_order, name: r.name,
  priority: r.priority || null, subtasks: parseArray(r.subtasks), assignedTo: r.assigned_to || null, createdBy: r.created_by || null,
  createdAt: String(r.created_at).slice(0, 10), deadline: r.due_date || null, scheduledFor: r.scheduled_for, log: parseArray(r.log),
  // Only there when set. acked: acknowledged but not started; repeat: 'week' or 'month-DD'.
  ...(r.acked ? { acked: 1 } : {}), ...(r.due_time ? { dueTime: r.due_time } : {}), ...(r.amount ? { amount: r.amount, money: r.money || 'pay' } : {}),
  ...(r.repeat ? { repeat: r.repeat } : {}), ...(r.private ? { private: 1 } : {}),
});
export const loadTasks = async (cx, where, ...args) => (await rows(cx, 'SELECT * FROM tasks WHERE ' + where + ' ORDER BY n', ...args)).map(toTask);
export const tasksByIds = (cx, ids) => (ids.length ? loadTasks(cx, 'id IN (SELECT value FROM json_each(?))', JSON.stringify(ids)) : Promise.resolve([]));
const taskById = async (cx, id) => (await tasksByIds(cx, [String(id)]))[0] || null;

export function saveTaskRow(cx, t) {
  const log = (t.log || []).slice(-LOG_MAX);
  change(cx, `UPDATE tasks SET department_id = ?, date = ?, status = ?, sort_order = ?, name = ?, priority = ?, subtasks = ?, assigned_to = ?,
    due_date = ?, updated_at = ?, scheduled_for = ?, log = ?, last_log_at = ?, acked = ?, due_time = ?, amount = ?, money = ?, repeat = ?, private = ? WHERE id = ?`,
  t.departmentId, String(t.date), STATUSES.includes(t.status) ? t.status : 'todo', Number(t.sortOrder) || 0, String(t.name || '').slice(0, 500), String(t.priority || ''),
  JSON.stringify((t.subtasks || []).slice(0, 100)), t.assignedTo || '', String(t.deadline || ''), nowIso(), t.scheduledFor || '', JSON.stringify(log), (log.slice(-1)[0] || {}).at || '', ...extraCols(t), t.id);
  taskChanged(cx);
}

const extraCols = t => [t.acked ? 1 : 0, t.dueTime || '', t.amount || 0, t.amount ? t.money || 'pay' : '', t.repeat || '', t.private && onlyOwn(t) ? 1 : 0];
/** A task somebody made for themselves alone. */
export const onlyOwn = t => { const a = assignees(t); return a.length === 1 && a[0] === String(t.createdBy); };
/** Somebody else's task that this person has not answered yet. */
export const mustAck = (emp, t) => t.status === 'todo' && !t.acked && String(t.createdBy) !== emp.id && canAck(emp, t);

/** The time, money, repeat and private parts of a task as the page sent them, checked. `old`: the task before the change. */
function extras(cx, sent, t, old = {}) {
  const has = k => sent[k] !== undefined, out = {};
  const time = has('dueTime') ? String(sent.dueTime || '') : old.dueTime || '';
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('Pick a valid time.');
  const amount = Math.round((has('amount') ? Number(sent.amount) || 0 : old.amount || 0) * 100) / 100;
  if (amount < 0 || amount > 1e10) throw new Error('Write a valid amount.');
  const repeat = has('repeat') ? String(sent.repeat || '') : old.repeat || '';
  if (repeat && !/^(week|month(-\d\d)?)$/.test(repeat)) throw new Error('Choose every week or every month.');
  if ((time || repeat) && !t.deadline) { if (repeat) out.deadline = today(cx); }
  const due = out.deadline || t.deadline;
  if (time && due) out.dueTime = time;
  if (amount) { out.amount = amount; out.money = (has('money') ? sent.money : old.money) === 'get' ? 'get' : 'pay'; }
  // "Every month" remembers its day, so the 31st comes back after a short month.
  if (repeat) out.repeat = repeat === 'week' ? 'week' : /^month-/.test(old.repeat || '') && old.deadline === due ? old.repeat : 'month-' + due.slice(8);
  if ((has('private') ? sent.private : old.private) && onlyOwn(t)) out.private = 1;
  return out;
}
const EXTRAS = ['dueTime', 'amount', 'money', 'repeat', 'private'];
/** The next date of a repeating task: always after today. */
export function nextDue(due, repeat, day) {
  const [y, m, d] = due.split('-').map(Number), iso = x => x.toISOString().slice(0, 10);
  for (let i = 1; ; i++) {
    let x;
    if (repeat === 'week') x = new Date(Date.UTC(y, m - 1, d + 7 * i));
    else { const last = new Date(Date.UTC(y, m + i, 0)).getUTCDate(); x = new Date(Date.UTC(y, m - 1 + i, Math.min(Number(repeat.slice(6)), last))); }
    if (iso(x) > day) return iso(x);
  }
}

/* ── Who may do what (the same rules as before; a private task is only its maker's) ── */
export function canSee(emp, t) {
  if (t.private) return String(t.createdBy) === emp.id;
  if (emp.role === 'admin' || String(t.createdBy) === emp.id || assignees(t).includes(emp.id)) return true;
  if ((t.log || []).some(e => e.type === 'comment' && ((e.tags || []).includes(emp.id) || (e.tagDepts || []).some(d => emp.departments.includes(String(d)))))) return true;
  if (assignees(t).length) return false;
  return emp.departments.includes(String(t.departmentId));
}
function canAct(emp, t) {
  if (emp.role === 'admin') return true;
  const a = assignees(t);
  return a.length ? a.includes(emp.id) : emp.departments.includes(String(t.departmentId));
}
export function canAck(emp, t) {
  const a = assignees(t);
  return a.length ? a.includes(emp.id) : emp.role !== 'admin' && emp.departments.includes(String(t.departmentId));
}
export function assertDepartment(emp, id) {
  if (emp.role !== 'admin' && !emp.departments.includes(id)) throw new Error('You do not have access to that department.');
}
export const logLine = (emp, type, text, extra) => ({ at: nowIso(), by: emp.id, type, text: String(text || '').slice(0, 1000), ...(extra || {}) });
const cleanWhen = when => {
  const w = String(when || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(w)) throw new Error('Pick the date and time.');
  return w;
};
export async function cleanMentions(cx, m) {
  m = m || {};
  const { people, deptIds } = await directory(cx), ids = people.map(p => p.id);
  const pick = (list, ok, max) => (Array.isArray(list) ? list : []).map(String).filter((x, i, a) => ok.includes(x) && a.indexOf(x) === i).slice(0, max);
  return { people: pick(m.people, ids, 30), depts: pick(m.depts, deptIds, 20) };
}
export const brief = t => ({ id: t.id, name: t.name, status: t.status, assignedTo: t.assignedTo, departmentId: t.departmentId, date: t.date, deadline: t.deadline, createdBy: t.createdBy, scheduledFor: t.scheduledFor });

/* ── Lists ── */
export async function getTasksForDate(cx, token, date, departmentId, ownDayOnly) {
  const emp = await requireSession(cx, token);
  date = String(date);
  if (departmentId) assertDepartment(emp, String(departmentId));
  const list = date === today(cx) && !ownDayOnly ? await loadTasks(cx, "(date = ?1 OR (date < ?1 AND status <> 'complete'))", date) : await loadTasks(cx, 'date = ?', date);
  return list.filter(t => (!departmentId || t.departmentId === String(departmentId)) && canSee(emp, t)).sort((a, b) => a.sortOrder - b.sortOrder);
}
export async function taskBoard(cx, token) {
  const emp = await requireSession(cx, token), from = daysAgo(cx, 45);
  return (await loadTasks(cx, "(status <> 'complete' OR date >= ?1 OR last_log_at >= ?1)", from)).filter(t => canSee(emp, t));
}
export async function searchTasks(cx, token, query) {
  const emp = await requireSession(cx, token);
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length || words.join('').length < 2) return [];
  // The database narrows it down first, then the exact rule decides.
  const easy = words.filter(w => /^[\x20-\x7e]+$/.test(w) && !/["\\]/.test(w));
  const list = await loadTasks(cx, "NOT EXISTS (SELECT 1 FROM json_each(?) w WHERE instr(lower(name || ' ' || subtasks || ' ' || log), w.value) = 0)", JSON.stringify(easy));
  return list.filter(t => {
    const hay = [t.name].concat(t.subtasks.map(x => x.text), t.log.filter(e => !e.deleted).map(e => e.text)).join(' ').toLowerCase();
    return words.every(w => hay.includes(w)) && canSee(emp, t);
  }).sort((a, b) => b.date.localeCompare(a.date) || a.sortOrder - b.sortOrder).slice(0, 150);
}
export async function getTaskCountsForMonth(cx, token, yearMonth, departmentId) {
  const emp = await requireSession(cx, token);
  if (departmentId) assertDepartment(emp, String(departmentId));
  const { deptIds } = await directory(cx);
  const allowed = departmentId ? [String(departmentId)] : emp.role === 'admin' ? deptIds : emp.departments;
  const counts = {};
  (await rows(cx, 'SELECT date, department_id, created_by, assigned_to, status, name, sort_order, private FROM tasks WHERE date >= ?1 AND date < ?1 || \'~\' ORDER BY n', String(yearMonth))).forEach(r => {
    if (!allowed.includes(r.department_id) || !canSee(emp, { createdBy: r.created_by, assignedTo: r.assigned_to, departmentId: r.department_id, private: r.private })) return;
    const c = counts[r.date] = counts[r.date] || { todo: 0, scheduled: 0, progress: 0, complete: 0, tasks: [] };
    const st = STATUSES.includes(r.status) ? r.status : 'todo';
    c[st]++;
    c.tasks.push({ name: r.name, status: st, sortOrder: r.sort_order });
  });
  Object.values(counts).forEach(c => c.tasks.sort((a, b) => a.sortOrder - b.sortOrder));
  return counts;
}
export async function dailySummary(cx, token) {
  const emp = await requireSession(cx, token), me = emp.id, day = today(cx);
  const all = await loadTasks(cx, "(date = ? OR status <> 'complete')", day);
  const mine = all.filter(t => assignees(t).includes(me)), count = st => mine.filter(t => t.date === day && t.status === st).length;
  return {
    date: day, todo: count('todo'), scheduled: count('scheduled'), progress: count('progress'), complete: count('complete'),
    toAck: all.filter(t => mustAck(emp, t) && canSee(emp, t)).slice(0, 20).map(brief),
    overdue: mine.filter(t => t.status !== 'complete' && t.deadline && t.deadline < day).slice(0, 20).map(brief),
    givenOpen: all.filter(t => String(t.createdBy) === me && t.date === day && t.status !== 'complete' && t.assignedTo && !assignees(t).includes(me)).length,
  };
}
export async function chatTaskBriefs(cx, token, ids) {
  const emp = await requireSession(cx, token);
  return (await tasksByIds(cx, (Array.isArray(ids) ? ids : []).slice(0, 300).map(String))).map(t => (canSee(emp, t) ? brief(t) : { id: t.id, private: true }));
}

/* ── Making tasks ── */
/** One task for all tagged people, or one per tagged department. */
export async function postTargets(cx, emp, mentions) {
  const { people, deptIds } = await directory(cx);
  if (!mentions.people.length) return mentions.depts.map(d => ({ dept: d, assignee: null }));
  const tagged = mentions.people.map(id => people.find(p => p.id === id)).filter(Boolean);
  if (!tagged.length) return [];
  const p = tagged[0], dept = mentions.depts.find(d => p.departments.includes(d)) || mentions.depts[0] || p.departments[0] || emp.departments[0] || deptIds[0];
  return dept ? [{ dept, assignee: tagged.map(x => x.id).join(',') }] : [];
}
/** Open tasks that the "similar task" check and the sort number look at. */
export const recentOpen = cx => loadTasks(cx, "status <> 'complete' AND private = 0 AND date >= ?", daysAgo(cx, 30));
function insertTask(cx, t, now) {
  change(cx, `INSERT INTO tasks (id, department_id, date, status, sort_order, name, priority, subtasks, assigned_to, created_by, due_date, created_at, updated_at, log, last_log_at, acked, due_time, amount, money, repeat, private)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, t.id, t.departmentId, t.date, t.status, t.sortOrder, t.name.slice(0, 500), t.priority || '', JSON.stringify(t.subtasks), t.assignedTo || '', t.createdBy,
  t.deadline || '', now, now, JSON.stringify(t.log), t.log[t.log.length - 1].at, ...extraCols(t));
}
/** Inside a write(): the next one of a repeating task that was just completed. The repeating moves on to it. */
async function addNext(cx, emp, t) {
  const day = today(cx), now = nowIso(), id = uuid(), due = nextDue(t.deadline || day, t.repeat, day);
  insertTask(cx, { ...t, id, date: day, status: 'todo', acked: 1, scheduledFor: '', deadline: due, subtasks: t.subtasks.map(s => ({ ...s, done: false })),
    log: [logLine(emp, 'created', 'Repeats every ' + (t.repeat === 'week' ? 'week' : 'month') + ' — due ' + due)] }, now);
  await copyPlaces(cx, t.id, id);
  return id;
}
export async function addTasks(cx, emp, all, name, targets, opts = {}) {
  const day = today(cx), ids = [];
  for (const tg of targets) {
    const now = nowIso();
    const t = {
      id: uuid(), departmentId: tg.dept, date: day, status: 'todo', name, priority: opts.priority || null, subtasks: [], assignedTo: tg.assignee || null,
      sortOrder: all.filter(x => x.date === day && x.departmentId === tg.dept && x.status === 'todo').reduce((mx, x) => Math.max(mx, x.sortOrder), 0) + 1,
      createdBy: emp.id, createdAt: now.slice(0, 10), deadline: opts.deadline || null, scheduledFor: '', log: [logLine(emp, 'created', opts.logText || 'Created from the Whiteboard / chat')],
    };
    if (opts.extra) Object.assign(t, extras(cx, opts.extra, t));
    if (opts.start && onlyOwn(t)) { t.status = 'progress'; t.log.push(logLine(emp, 'start', 'Started — in progress')); }
    insertTask(cx, t, now);
    all.push(t); ids.push(t.id);
    await queueTaskPush(cx, emp, t, 'new');
  }
  if (ids.length) taskChanged(cx);
  return ids;
}
export async function createTask(cx, token, p) {
  p = p || {};
  const ids = await write(cx, async () => {
    const emp = await requireSession(cx, token);
    const name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (!name) throw new Error('Write what the task is.');
    const deadline = String(p.deadline || '').trim();
    if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw new Error('Pick a valid deadline date.');
    const priority = ['urgent', 'high', 'normal', 'low'].includes(p.priority) ? p.priority : null;
    const active = (await directory(cx)).people.map(x => x.id);
    const people = (p.people || []).map(String).filter(id => active.includes(id)).slice(0, 20);
    const targets = people.length ? await postTargets(cx, emp, { people, depts: [] }) : [];
    if (!targets.length) throw new Error('Assign the task to at least one person.');
    const made = await addTasks(cx, emp, await recentOpen(cx), name, targets, { deadline, priority, logText: 'Created on the Tasks screen', extra: p, start: !!p.start });
    if (p.list) await placeNew(cx, emp, made, p.list);
    return made;
  });
  flushPush(cx);
  return ids;
}

/* ── Changing tasks ── */
export async function saveTask(cx, token, task) {
  if (!task || !task.id) throw new Error('Task id is required.');
  const sent = task;
  const out = await write(cx, async () => {
    let task = sent;
    const emp = await requireSession(cx, token), old = await taskById(cx, task.id);
    if (!old) throw new Error('Task not found — it may have been deleted elsewhere.');
    if (!canSee(emp, old)) throw new Error('You do not have access to that task.');
    const owner = emp.role === 'admin' || String(old.createdBy) === emp.id;
    if (!owner) {
      task = {
        sortOrder: Number(task.sortOrder) || old.sortOrder,
        subtasks: canAct(emp, old) && Array.isArray(task.subtasks)
          ? task.subtasks.filter(x => x && x.id).slice(0, 100).map(x => ({ id: String(x.id).slice(0, 64), text: String(x.text || '').slice(0, 300), done: !!x.done })) : old.subtasks,
      };
    }
    const newName = typeof task.name === 'string' ? task.name.trim().slice(0, 500) : '';
    const t = { ...old, ...task, id: old.id, departmentId: old.departmentId, createdBy: old.createdBy, createdAt: old.createdAt, name: owner && newName ? newName : old.name,
      deadline: owner ? (task.deadline || null) : old.deadline, status: old.status, scheduledFor: old.scheduledFor, log: old.log.slice() };
    const { people, nameOf } = await directory(cx);
    if (t.assignedTo) t.assignedTo = assignees(t).some(id => !people.some(p => p.id === id)) ? old.assignedTo : assignees(t).join(',');
    if (String(t.assignedTo || '') !== String(old.assignedTo || '')) delete t.acked; else if (old.acked) t.acked = 1; else delete t.acked;
    EXTRAS.forEach(k => delete t[k]);
    Object.assign(t, extras(cx, owner ? task : {}, t, old));
    const L = (type, text) => t.log.push(logLine(emp, type, text)), was = {};
    if (t.name !== old.name) L('edit', 'Renamed to “' + t.name + '”');
    if (String(t.assignedTo || '') !== String(old.assignedTo || '')) L('assign', t.assignedTo ? 'Assigned to ' + assignees(t).map(nameOf).join(', ') : 'Removed the assignee');
    if (String(t.deadline || '') !== String(old.deadline || '')) L('deadline', t.deadline ? 'Deadline set to ' + t.deadline : 'Deadline removed');
    if (String(t.priority || '') !== String(old.priority || '')) L('priority', t.priority ? 'Priority: ' + t.priority : 'Priority removed');
    if (t.deadline && (t.dueTime || '') !== (old.dueTime || '')) L('deadline', t.dueTime ? 'Time set to ' + t.dueTime : 'Time removed');
    if ((t.amount || 0) !== (old.amount || 0) || (t.money || '') !== (old.money || '')) L('edit', t.amount ? (t.money === 'get' ? 'To collect: ₹' : 'To pay: ₹') + t.amount.toLocaleString('en-IN') : 'Amount removed');
    if ((t.repeat || '').slice(0, 5) !== (old.repeat || '').slice(0, 5)) L('edit', t.repeat ? 'Repeats every ' + (t.repeat === 'week' ? 'week' : 'month') : 'Repeats no more');
    if (!!t.private !== !!old.private) L('edit', t.private ? 'Made private' : 'No longer private');
    old.subtasks.forEach(s => { was[s.id] = s; });
    (t.subtasks || []).forEach(s => {
      const b = was[s.id];
      if (!b) L('subtask', 'Added step “' + s.text + '”');
      else if (!!b.done !== !!s.done) L('subtask', (s.done ? 'Ticked ' : 'Unticked ') + '“' + s.text + '”');
    });
    old.subtasks.forEach(s => { if (!(t.subtasks || []).some(x => x.id === s.id)) L('subtask', 'Removed step “' + s.text + '”'); });
    delete t.tags; delete t.labels; delete t.startDate;
    saveTaskRow(cx, t);
    if (t.assignedTo ? String(t.assignedTo) !== String(old.assignedTo || '') : old.name === 'New task' && t.name !== 'New task') await queueTaskPush(cx, emp, t, 'new');
    return t;
  });
  flushPush(cx);
  return out;
}
export const reorderTasks = (cx, token, ids) => write(cx, async () => {
  if (!Array.isArray(ids) || !ids.length) return { success: true };
  const emp = await requireSession(cx, token), list = ids.slice(0, 500).map(String), moved = {};
  (await tasksByIds(cx, list)).forEach(t => { const i = list.lastIndexOf(t.id) + 1; if (t.sortOrder !== i && canSee(emp, t)) moved[t.id] = i; });
  // One statement, however many tasks moved.
  if (Object.keys(moved).length) {
    change(cx, 'UPDATE tasks SET sort_order = (SELECT m.value FROM json_each(?1) m WHERE m.key = tasks.id) WHERE id IN (SELECT key FROM json_each(?1))', JSON.stringify(moved));
    taskChanged(cx);
  }
  return { success: true };
});
export async function taskAction(cx, token, id, action, data) {
  data = data || {};
  const gone = 'Task not found — it may have been deleted elsewhere.';
  let photos = [];
  if (action === 'complete' && Array.isArray(data.photos) && data.photos.length) {
    const emp = await requireSession(cx, token), t = await taskById(cx, id);
    if (!t) throw new Error(gone);
    if (!canAct(emp, t)) throw new Error('Only the people working this task can complete it.');
    photos = (await takeFiles(cx, emp, data.photos.slice(0, 3).map(p => ({ kind: 'image', name: p.name || 'photo.jpg', mime: p.mime || 'image/jpeg', data: p.data, upload: p.upload }))))
      .map(a => ({ name: a.name, mime: a.mime, size: a.size, fileId: a.fileId }));
  }
  const out = await write(cx, async () => {
    const emp = await requireSession(cx, token), t = await taskById(cx, id);
    if (!t) throw new Error(gone);
    if (!canSee(emp, t)) throw new Error('You do not have access to that task.');
    const actor = canAct(emp, t), owner = emp.role === 'admin' || String(t.createdBy) === emp.id;
    const onlyWho = 'Only ' + (t.assignedTo ? 'the people it is tagged to (or an admin)' : 'the people in its department (or an admin)') + ' can do this.';
    const need = (ok, from) => {
      if (!ok) throw new Error(onlyWho);
      if (!from.includes(t.status)) throw new Error('This task has moved on already — refresh to see where it is.');
    };
    const L = (type, text, extra) => t.log.push(logLine(emp, type, text, extra));
    const text = String(data.text || '').trim().slice(0, 1000);
    if (action === 'ack') {
      if (!canAck(emp, t)) throw new Error('Only the people tagged in this task can acknowledge it.');
      need(true, data.next === 'later' && t.acked ? [] : ['todo']);
      if (String(t.createdBy) !== emp.id && !t.acked) L('ack', 'Acknowledged');
      if (data.next === 'later') t.acked = 1; // seen, but not started yet: it stays under To do
      else if (data.next === 'scheduled') { t.scheduledFor = cleanWhen(data.when); t.status = 'scheduled'; L('schedule', 'Scheduled for ' + t.scheduledFor.replace('T', ' ')); }
      else { t.status = 'progress'; L('start', 'Started — in progress'); }
    } else if (action === 'schedule') {
      need(actor, ['scheduled']); t.scheduledFor = cleanWhen(data.when); L('schedule', 'Rescheduled for ' + t.scheduledFor.replace('T', ' '));
    } else if (action === 'start') {
      need(actor, t.acked ? ['scheduled', 'todo'] : ['scheduled']); t.status = 'progress'; L('start', 'Started — in progress');
    } else if (action === 'todo') {
      need(actor, ['scheduled', 'progress']); t.status = 'todo'; t.acked = 1; t.scheduledFor = ''; L('back', 'Moved back to To do');
    } else if (action === 'note') {
      need(actor, ['progress', 'complete']);
      if (!text) throw new Error('Write the progress first.');
      L('note', text);
    } else if (action === 'editnote' || action === 'delnote') {
      const e = t.log.find(x => x.type === 'note' && x.at === String(data.at || '') && String(x.by) === emp.id);
      if (!e || e.deleted) throw new Error('You can only change your own steps.');
      if (!actor) throw new Error(onlyWho);
      if (action === 'editnote') { if (!text) throw new Error('Write the step first.'); e.text = text; e.editedAt = nowIso(); }
      else { e.deleted = true; e.deletedAt = nowIso(); e.text = ''; }
    } else if (action === 'comment') {
      if (!text) throw new Error('Write the comment first.');
      const prev = t.log.filter(e => e.type === 'comment' && String(e.by) === emp.id).slice(-1)[0];
      if (prev && prev.text === text.slice(0, 500) && Date.now() - new Date(prev.at).getTime() < 30000) return t; // a double send
      const mk = await cleanMentions(cx, t.private ? null : data.mentions); // nobody else can open a private task
      L('comment', text.slice(0, 500), mk.people.length || mk.depts.length ? { tags: mk.people, tagDepts: mk.depts } : null);
    } else if (action === 'complete') {
      // Straight from To do too, by the people who may acknowledge it. Your own task needs no note.
      const own = onlyOwn(t) && String(t.createdBy) === emp.id;
      need(actor, t.acked || canAck(emp, t) ? ['todo', 'scheduled', 'progress'] : ['scheduled', 'progress']);
      if (!text && !own) throw new Error('Write what was done before completing the task.');
      if (mustAck(emp, t)) L('ack', 'Acknowledged');
      const next = t.repeat ? await addNext(cx, emp, t) : '';
      t.status = 'complete'; L('complete', text ? 'Completed — ' + text : 'Completed', { ...(photos.length ? { photos } : {}), ...(next ? { next } : {}) });
      delete t.repeat;
      keepFiles(cx, photos);
    } else if (action === 'reopen') {
      need(actor || owner, ['complete']);
      // A repeating task: its next one goes again if nobody touched it, and this one repeats as before.
      const e = t.log.filter(x => x.type === 'complete').slice(-1)[0], nx = e && e.next ? await taskById(cx, e.next) : null;
      if (nx && nx.status === 'todo' && nx.log.length === 1) { change(cx, 'DELETE FROM tasks WHERE id = ?', nx.id); t.repeat = nx.repeat; }
      t.status = 'progress'; L('reopen', text ? 'Reopened — ' + text : 'Reopened');
    } else throw new Error('Unknown step.');
    saveTaskRow(cx, t);
    if (action !== 'editnote' && action !== 'delnote') await queueTaskPush(cx, emp, t, action, text);
    return t;
  });
  flushPush(cx);
  return out;
}
export const deleteTask = (cx, token, id) => write(cx, async () => {
  const emp = await requireSession(cx, token), t = await taskById(cx, id);
  if (!t) return { success: true };
  if (!canSee(emp, t)) throw new Error('You do not have access to that task.');
  if (String(t.createdBy) !== emp.id && emp.role !== 'admin') throw new Error('Only the person who created this task or an admin can delete it.');
  change(cx, 'DELETE FROM tasks WHERE id = ?', t.id);
  taskChanged(cx);
  return { success: true };
});
/** The stored photo of a history line, for someone who may see the task. */
export async function findTaskPhoto(cx, token, taskId, at, index) {
  const emp = await requireSession(cx, token), t = await taskById(cx, taskId);
  if (!t) throw new Error('Task not found.');
  if (!canSee(emp, t)) throw new Error('You do not have access to that task.');
  const e = t.log.find(x => String(x.at) === String(at) && Array.isArray(x.photos)), a = e && e.photos[Number(index) || 0];
  if (!a) throw new Error('That photo is no longer there.');
  return a;
}
