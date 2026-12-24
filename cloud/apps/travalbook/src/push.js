// Who gets which notification. Sending itself is in shared/firebase.js.
import { metas, parseJson } from '../../../shared/lib.js';
import { dropDevice, saveDevice } from '../../../shared/firebase.js';
import { directory, requireSession } from './people.js';

export const assignees = t => String((t && t.assignedTo) || '').split(',').map(x => x.trim()).filter(String);
export const firstName = emp => String(emp.name || 'Someone').split(' ')[0];

export async function queueTaskPush(cx, emp, t, action, text) {
  const { people } = await directory(cx), who = firstName(emp), me = emp.id;
  const name = String(t.name || 'Task').slice(0, 120);
  const workers = () => (t.assignedTo ? assignees(t) : people.filter(p => p.departments.includes(String(t.departmentId))).map(p => p.id));
  let to = [], title = '', body = name;
  if (action === 'new') { to = workers(); title = '📋 New task from ' + who; }
  else if (action === 'comment') {
    const comments = (t.log || []).filter(e => e.type === 'comment'), last = comments.slice(-1)[0] || {};
    const tagged = (last.tags || []).map(String).concat(people.filter(p => (last.tagDepts || []).some(d => p.departments.includes(String(d)))).map(p => p.id));
    const tg = tagged.filter((id, i) => id !== me && tagged.indexOf(id) === i);
    if (tg.length) cx.push.push({ to: tg, title: '💬 ' + who + ' mentioned you in a comment', body: (name + ': ' + text).slice(0, 300), data: { kind: 'comment', taskId: String(t.id) } });
    to = [String(t.createdBy)].concat(workers(), comments.map(e => String(e.by))).filter(id => !tg.includes(String(id)));
    title = '💬 ' + who + ' commented'; body = name + ': ' + text;
  } else {
    title = { ack: '✓ ' + who + ' acknowledged', schedule: '🕒 ' + who + ' scheduled', start: '▶ ' + who + ' started',
      note: '📝 ' + who + ' added progress', complete: '✔ ' + who + ' completed', reopen: '↺ ' + who + ' reopened' }[action];
    if (!title) return;
    to = [String(t.createdBy)].concat(assignees(t));
    if (action === 'note' && text) body = name + ': ' + text;
    if (action === 'schedule' && t.scheduledFor) body = name + ' — ' + String(t.scheduledFor).replace('T', ' ');
  }
  to = to.filter((id, i) => id && id !== me && to.indexOf(id) === i);
  if (to.length) cx.push.push({ to, title, body: body.slice(0, 300), data: { kind: action, taskId: String(t.id) } });
}
export const pushConfig = async (cx, token) => { await requireSession(cx, token); return parseJson((await metas(cx, 'PUSH_CLIENT')).PUSH_CLIENT, null); };
export const webPushConfig = async (cx, token) => { await requireSession(cx, token); return parseJson((await metas(cx, 'PUSH_WEB')).PUSH_WEB, null); };
export const registerDevice = async (cx, token, phone) => saveDevice(cx, (await requireSession(cx, token)).id, phone);
export const unregisterDevice = (cx, token, phone) => dropDevice(cx, phone);
