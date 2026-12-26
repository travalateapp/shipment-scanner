// Everyone's own lists on the Tasks board. They change nothing for anybody else: a task keeps its step and its people,
// only this person sees it in that list. One row per person: { lists: [{id, name}], names: {todo, doing}, places: {taskId: listId} }.
import { change, parseJson, row, rows, uuid, write } from '../../../shared/lib.js';
import { requireSession } from './people.js';

const MAX = 12;
const read = r => { const d = parseJson(r && r.data, {}); return { lists: d.lists || [], names: d.names || {}, places: d.places || {} }; };
const load = async (cx, id) => read(await row(cx, 'SELECT data FROM board_lists WHERE employee_id = ?', id));
const save = (cx, id, d) => change(cx, 'INSERT INTO board_lists (employee_id, data) VALUES (?1, ?2) ON CONFLICT (employee_id) DO UPDATE SET data = ?2', id, JSON.stringify(d));
const cleanName = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 40);

export async function myLists(cx, token) { return load(cx, (await requireSession(cx, token)).id); }

/** op: {add: name} · {rename: id, name} (also "todo" and "doing") · {remove: id} · {place: taskId, list: id or ''} */
export const saveMyLists = (cx, token, op) => write(cx, async () => {
  const emp = await requireSession(cx, token), d = await load(cx, emp.id);
  op = op || {};
  if (op.add !== undefined) {
    const name = cleanName(op.add);
    if (!name) throw new Error('Give the list a name.');
    if (d.lists.length >= MAX) throw new Error('You can have up to ' + MAX + ' lists of your own.');
    d.lists.push({ id: 'l_' + uuid(), name });
  } else if (op.rename !== undefined) {
    const id = String(op.rename), name = cleanName(op.name), l = d.lists.find(x => x.id === id);
    if (!name) throw new Error('Give the list a name.');
    if (l) l.name = name; else if (id === 'todo' || id === 'doing') d.names[id] = name; else throw new Error('That list is no longer there.');
  } else if (op.remove !== undefined) {
    d.lists = d.lists.filter(x => x.id !== String(op.remove));
  } else if (op.place !== undefined) {
    const id = String(op.place).slice(0, 80), list = String(op.list || '');
    if (list && !d.lists.some(x => x.id === list)) throw new Error('That list is no longer there.');
    if (list) d.places[id] = list; else delete d.places[id];
  } else throw new Error('Unknown change.');
  // Places of removed lists and of deleted or long finished tasks are dropped.
  const open = new Set((await rows(cx, "SELECT id FROM tasks WHERE status <> 'complete' OR last_log_at >= ?", new Date(Date.now() - 45 * 864e5).toISOString())).map(r => r.id));
  Object.keys(d.places).forEach(t => { if (!open.has(t) || !d.lists.some(x => x.id === d.places[t])) delete d.places[t]; });
  save(cx, emp.id, d);
  return d;
});
/** Inside a write(): a new task straight into one of this person's lists. */
export async function placeNew(cx, emp, taskIds, list) {
  const d = await load(cx, emp.id);
  if (!d.lists.some(x => x.id === String(list))) return;
  taskIds.forEach(id => { d.places[id] = String(list); });
  save(cx, emp.id, d);
}
/** Inside a write(): the next one of a repeating task stays in the same lists. */
export async function copyPlaces(cx, from, to) {
  for (const r of await rows(cx, 'SELECT employee_id, data FROM board_lists WHERE instr(data, ?) > 0', from)) {
    const d = read(r);
    if (d.places[from]) { d.places[to] = d.places[from]; save(cx, r.employee_id, d); }
  }
}
