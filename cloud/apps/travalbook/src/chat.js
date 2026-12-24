// Whiteboard and chats.
import { change, kvGet, kvPut, metas, nextSeq, nowIso, parseJson, parseArray, row, rows, unseal, uuid, write } from '../../../shared/lib.js';
import { callApp } from '../../../shared/connect.js';
import { checkSession, directory, publicEmployee, requireAdmin, requireSession, sessionSql } from './people.js';
import { firstName, assignees, queueTaskPush } from './push.js';
import { flushPush } from '../../../shared/firebase.js';
import { dropFiles, keepFiles, takeFiles } from '../../../shared/files.js';
import { addTasks, assertDepartment, brief, canSee, cleanMentions, logLine, postTargets, recentOpen, saveTaskRow, tasksByIds } from './tasks.js';

const FEED = 'feed';
const FIRST_LOAD = 60;
const REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '✅'];

/* ── Conversations ── */
async function loadConvs(cx) {
  if (cx.memo.convs) return cx.memo.convs;
  const { people, depts } = await directory(cx);
  const list = (await rows(cx, 'SELECT * FROM conversations ORDER BY n')).map(r => ({ id: r.id, type: r.type, name: r.name, members: parseArray(r.members).map(String), createdBy: r.created_by }));
  // One automatic channel per department: whoever is in the department is in it.
  depts.forEach(d => list.push({ id: 'dept_' + d.id, type: 'dept', name: d.name, members: people.filter(p => p.departments.includes(d.id)).map(p => p.id), createdBy: '' }));
  return (cx.memo.convs = list);
}
async function convFor(cx, emp, id) {
  id = String(id || '');
  if (id === FEED) return { id: FEED, type: 'feed', name: 'Whiteboard', members: null };
  let c = (await loadConvs(cx)).find(x => x.id === id);
  if (!c && id.startsWith('dm_')) {
    const ids = id.slice(3).split('_');
    if (ids.length === 2 && ids[0] !== ids[1] && (await directory(cx)).people.filter(p => ids.includes(p.id)).length === 2) c = { id, type: 'direct', name: '', members: ids, isNew: true };
  }
  if (!c || !c.members.includes(emp.id)) throw new Error('You are not in this chat.');
  return c;
}
const publicConv = c => ({ id: c.id, type: c.type, name: c.name, members: c.members, createdBy: c.createdBy || '' });

/* ── Messages ── */
const toMsg = r => ({
  id: r.id, conv: r.conv, seq: r.seq, cseq: r.cseq, from: r.from_id, kind: r.kind, text: r.deleted ? '' : r.text, replyTo: r.reply_to,
  mentions: parseJson(r.mentions, { people: [], depts: [] }), att: r.deleted ? [] : parseJson(r.att, []), taskIds: parseJson(r.task_ids, []), similar: parseJson(r.similar, []),
  cuttings: parseJson(r.cuttings, []), poll: r.deleted ? null : parseJson(r.poll, null), reactions: parseJson(r.reactions, {}), pinned: !!r.pinned, deleted: !!r.deleted, at: r.created_at, editedAt: r.edited_at,
});
const outMsg = m => ({ ...m, att: (m.att || []).map(a => ({ kind: a.kind, name: a.name, mime: a.mime, size: a.size, thumb: a.thumb || '', dur: a.dur || 0 })) });
const attNames = m => (m.att || []).map(a => String(a.name).toLowerCase()).join('\n');
const msgById = async (cx, id) => { const r = await row(cx, 'SELECT * FROM messages WHERE id = ?', String(id)); return r && toMsg(r); };
const saveMsg = (cx, m) => change(cx, `UPDATE messages SET seq = ?, text = ?, mentions = ?, att = ?, att_names = ?, task_ids = ?, cuttings = ?, poll = ?, reactions = ?, pinned = ?, deleted = ?, edited_at = ? WHERE id = ?`,
  m.seq, m.text, JSON.stringify(m.mentions), JSON.stringify(m.att), attNames(m), JSON.stringify(m.taskIds), JSON.stringify(m.cuttings), m.poll ? JSON.stringify(m.poll) : '', JSON.stringify(m.reactions), m.pinned ? 1 : 0, m.deleted ? 1 : 0, m.editedAt || '', m.id);
/** Changes one message and gives it the next number, so every phone gets the new version. */
async function updateMsg(cx, token, msgId, fn) {
  const out = await write(cx, async () => {
    const emp = await requireSession(cx, token), m = await msgById(cx, msgId);
    if (!m) throw new Error('That message was not found.');
    const conv = await convFor(cx, emp, m.conv);
    if (m.deleted) throw new Error('That message was deleted.');
    await fn(m, conv, emp);
    m.seq = nextSeq(cx);
    saveMsg(cx, m);
    return outMsg(m);
  });
  flushPush(cx);
  return out;
}

/* ── Sync: phones ask every few seconds; "nothing new" costs three rows ── */
export async function chatSync(cx, token, since) {
  if (!token) throw new Error('Not logged in. Please sign in again.');
  since = Number(since) || 0;
  const [s, mt] = await cx.db.batch([cx.db.prepare(sessionSql).bind(String(token)), cx.db.prepare("SELECT key, value FROM meta WHERE key IN ('chat_seq', 'task_ver', 'meet_link')")]);
  const emp = checkSession(cx, String(token), s.results[0]), m = {};
  cx.memo.sess = { token: String(token), emp };
  mt.results.forEach(r => { m[r.key] = r.value; });
  const seq = Number(m.chat_seq) || 0, tv = m.task_ver || '0', meet = m.meet_link || '';
  if (since && since >= seq) return { seq, same: true, tv, meet };
  const { people, depts } = await directory(cx), convs = (await loadConvs(cx)).filter(c => c.members.includes(emp.id));
  const ids = JSON.stringify([FEED].concat(convs.map(c => c.id)));
  const [ms, rs] = await cx.db.batch([
    since ? cx.db.prepare('SELECT * FROM messages WHERE seq > ?1 AND conv IN (SELECT value FROM json_each(?2)) ORDER BY n').bind(since, ids)
      : cx.db.prepare(`SELECT m.* FROM messages m WHERE m.n IN (
          SELECT x.n FROM json_each(?1) c JOIN messages x ON x.n IN (SELECT y.n FROM messages y WHERE y.conv = c.value ORDER BY y.cseq DESC LIMIT ${FIRST_LOAD})
          UNION SELECT p.n FROM messages p WHERE p.pinned = 1 AND p.conv IN (SELECT value FROM json_each(?1))) ORDER BY m.n`).bind(ids),
    cx.db.prepare('SELECT * FROM chat_reads WHERE conv IN (SELECT value FROM json_each(?))').bind(ids),
  ]);
  const reads = {}, delivered = {};
  rs.results.forEach(r => {
    (reads[r.conv] = reads[r.conv] || {})[r.employee_id] = r.last_seq;
    (delivered[r.conv] = delivered[r.conv] || {})[r.employee_id] = Math.max(r.last_seq, r.delivered_seq);
  });
  return { seq, tv, msgs: (await feedFor(cx, emp, ms.results.map(toMsg))).map(outMsg), convs: convs.map(publicConv), reads, delivered, people, depts, full: !since, meet };
}
/** Whiteboard posts that made tasks (and their replies) only show to the people who can see one of those tasks. */
async function feedFor(cx, emp, msgs) {
  if (emp.role === 'admin' || !msgs.some(m => m.conv === FEED && (m.taskIds.length || m.replyTo))) return msgs;
  const known = {};
  msgs.forEach(m => { if (m.conv === FEED) known[m.id] = { replyTo: m.replyTo, taskIds: m.taskIds, from: m.from }; });
  for (let i = 0; i < 20; i++) { // the posts these replies belong to
    const missing = Object.values(known).map(k => k.replyTo).filter((id, j, a) => id && !(id in known) && a.indexOf(id) === j);
    if (!missing.length) break;
    missing.forEach(id => { known[id] = null; });
    (await rows(cx, "SELECT id, reply_to, task_ids, from_id FROM messages WHERE conv = 'feed' AND id IN (SELECT value FROM json_each(?))", JSON.stringify(missing)))
      .forEach(r => { known[r.id] = { replyTo: r.reply_to, taskIds: parseJson(r.task_ids, []), from: r.from_id }; });
    Object.keys(known).forEach(id => { if (!known[id]) known[id] = { missing: true, replyTo: '', taskIds: [], from: '' }; });
  }
  const rootOf = id => { let r = known[id], n = 0; while (r && r.replyTo && known[r.replyTo] && !known[r.replyTo].missing && n++ < 20) r = known[r.replyTo]; return r; };
  const feed = msgs.filter(m => m.conv === FEED), tasks = {};
  (await tasksByIds(cx, feed.flatMap(m => rootOf(m.id).taskIds).filter((x, i, a) => a.indexOf(x) === i))).forEach(t => { tasks[t.id] = t; });
  return msgs.filter(m => {
    if (m.conv !== FEED) return true;
    const r = rootOf(m.id), linked = r.from === emp.id ? [] : r.taskIds.map(x => tasks[x]).filter(Boolean);
    return !linked.length || linked.some(t => canSee(emp, t));
  });
}
export async function chatOlder(cx, token, convId, before) {
  const emp = await requireSession(cx, token);
  await convFor(cx, emp, convId);
  const list = (await rows(cx, 'SELECT * FROM messages WHERE conv = ? AND cseq < ? ORDER BY cseq DESC LIMIT 50', String(convId), Number(before) || 0)).reverse();
  return (await feedFor(cx, emp, list.map(toMsg))).map(outMsg);
}
export async function chatSearch(cx, token, q) {
  const emp = await requireSession(cx, token);
  q = String(q || '').trim().toLowerCase();
  if (q.length < 2) return [];
  const ids = [FEED].concat((await loadConvs(cx)).filter(c => c.members.includes(emp.id)).map(c => c.id));
  const list = await rows(cx, 'SELECT * FROM messages WHERE deleted = 0 AND conv IN (SELECT value FROM json_each(?1)) AND (instr(lower(text), ?2) OR instr(att_names, ?2)) ORDER BY n DESC LIMIT 150', JSON.stringify(ids), q);
  return (await feedFor(cx, emp, list.map(toMsg))).slice(0, 50).map(outMsg);
}
export const chatRead = (cx, token, convId, seq) => write(cx, async () => {
  const emp = await requireSession(cx, token);
  await convFor(cx, emp, convId);
  seq = Number(seq) || 0;
  const r = await row(cx, 'SELECT last_seq FROM chat_reads WHERE conv = ? AND employee_id = ?', String(convId), emp.id);
  if (r && r.last_seq >= seq) return { ok: true };
  change(cx, 'INSERT INTO chat_reads (conv, employee_id, last_seq, delivered_seq) VALUES (?1, ?2, ?3, ?3) ON CONFLICT (conv, employee_id) DO UPDATE SET last_seq = ?3', String(convId), emp.id, seq);
  nextSeq(cx);
  return { ok: true };
});
export const chatDelivered = (cx, token, upto) => write(cx, async () => {
  const emp = await requireSession(cx, token), mine = (await loadConvs(cx)).filter(c => c.members.includes(emp.id)).map(c => c.id), want = {};
  Object.keys(upto || {}).slice(0, 200).forEach(id => { const n = Number(upto[id]) || 0; if (mine.includes(id) && n > 0) want[id] = n; });
  if (!Object.keys(want).length) return { ok: true };
  (await rows(cx, 'SELECT * FROM chat_reads WHERE employee_id = ? AND conv IN (SELECT key FROM json_each(?))', emp.id, JSON.stringify(want))).forEach(r => { if (Math.max(r.last_seq, r.delivered_seq) >= want[r.conv]) delete want[r.conv]; });
  if (!Object.keys(want).length) return { ok: true };
  change(cx, 'INSERT INTO chat_reads (conv, employee_id, delivered_seq) SELECT key, ?1, value FROM json_each(?2) WHERE true ON CONFLICT (conv, employee_id) DO UPDATE SET delivered_seq = excluded.delivered_seq', emp.id, JSON.stringify(want));
  nextSeq(cx);
  return { ok: true };
});

/* ── Task name and similar tasks of a post ── */
function simWords(s) {
  const stop = ['the', 'and', 'for', 'with', 'from', 'this', 'that', 'are', 'has', 'have', 'please', 'plz', 'pls'];
  return String(s || '').toLowerCase().split(/[^a-z0-9\u0900-\u097f]+/).filter((w, i, a) => w.length >= 3 && !stop.includes(w) && a.indexOf(w) === i);
}
function similarity(a, b) {
  const A = simWords(a), B = simWords(b);
  if (!A.length || !B.length) return 0;
  const both = A.filter(w => B.includes(w)).length;
  return Math.max(both / (A.length + B.length - both), 0.85 * both / Math.min(A.length, B.length));
}
const similarTasks = (open, name, targets) => open.filter(t => targets.some(g => g.dept === t.departmentId)).map(t => ({ t, s: similarity(t.name, name) }))
  .filter(x => x.s >= 0.5).sort((a, b) => b.s - a.s).slice(0, 3).map(x => x.t);
async function postTaskName(cx, text, mentions) {
  const { people, depts } = await directory(cx);
  let name = String(text || '');
  mentions.people.forEach(id => { const p = people.find(x => x.id === id); if (p) name = name.split('@' + p.name).join(' '); });
  mentions.depts.forEach(id => { const d = depts.find(x => x.id === id); if (d) name = name.split('@' + d.name).join(' '); });
  name = name.replace(/\s+/g, ' ').replace(/^[\s,:;-]+|[\s,:;-]+$/g, '').trim();
  return (name || String(text || '').trim() || 'Task from the whiteboard').slice(0, 500);
}
export async function chatSimilar(cx, token, text, mentions) {
  const emp = await requireSession(cx, token);
  mentions = await cleanMentions(cx, mentions);
  const targets = await postTargets(cx, emp, mentions);
  if (!targets.length) return [];
  return similarTasks((await recentOpen(cx)).filter(t => canSee(emp, t)), await postTaskName(cx, text, mentions), targets).map(brief);
}

/* ── Cuttings: the Production app, as before ── */
export async function productionCall(cx, body, conn) {
  if (!conn && !cx.env.PRODUCTION) { const m = await metas(cx, 'PROD_URL', 'PROD_SECRET'); conn = { url: m.PROD_URL, secret: m.PROD_SECRET && await unseal(cx, m.PROD_SECRET) }; }
  return callApp(cx, { app: 'Production', binding: 'PRODUCTION', ...conn, body: { dt: 1, ...body }, missing: 'The Production app is not connected yet (Admin → Production app).' });
}
export async function chatSkus(cx, token) {
  if (!publicEmployee(await requireSession(cx, token), []).canCut) return [];
  const hit = await kvGet(cx, 'prod_skus');
  if (hit) return JSON.parse(hit);
  const skus = ((await productionCall(cx, { action: 'skus' })).skus || []).map(String);
  await kvPut(cx, 'prod_skus', JSON.stringify(skus), 600);
  return skus;
}
const cutLines = list => (Array.isArray(list) ? list : []).map(l => ({ sku: String(l.sku || '').trim(), qty: Number(l.qty) })).filter(l => l.sku || l.qty).slice(0, 30);
async function sendCuttings(cx, emp, lines, text) {
  if (!lines.length) return [];
  // The test copy may be connected to the real Production app, but must never put cuttings in its Cutting Room.
  if ((await metas(cx, 'live')).live !== '1') throw new Error('This is the test copy: cuttings are not sent to the real Production app.');
  const r = await productionCall(cx, { action: 'addCuttings', lines, by: emp.name, note: text.slice(0, 150) });
  return (r.added || []).map(a => ({ sku: a.item, qty: a.qty, id: a.id }));
}
function checkCuttings(emp, lines) {
  if (!lines.length) return;
  if (!publicEmployee(emp, []).canCut) throw new Error('You may not send cuttings. An admin can allow it (Admin → Employees).');
  lines.forEach(l => { if (!l.sku) throw new Error('Choose the SKU.'); if (!(l.qty > 0) || l.qty % 1) throw new Error('Enter the pieces for ' + l.sku + '.'); });
}

/* ── Sending ── */
export async function chatSend(cx, token, convId, p) {
  const emp = await requireSession(cx, token);
  p = p || {};
  const conv0 = await convFor(cx, emp, convId);
  const text = String(p.text || '').replace(/\r/g, '').trim().slice(0, 4000);
  let kind = p.kind === 'announcement' ? 'announcement' : 'msg', poll = null;
  if (kind === 'announcement' && (emp.role !== 'admin' || conv0.type !== 'feed')) throw new Error('Only admins can post announcements, on the whiteboard.');
  if (p.poll) {
    const options = (Array.isArray(p.poll.options) ? p.poll.options : []).map(o => String(o || '').trim().slice(0, 100)).filter(String).slice(0, 10);
    if (options.length < 2) throw new Error('A poll needs at least 2 options.');
    if (!text) throw new Error('Type the poll question.');
    poll = { options, votes: {} }; kind = 'poll';
  }
  const lines = cutLines(p.cuttings);
  checkCuttings(emp, lines);
  if (!text && !(p.att || []).length && !lines.length) throw new Error('Type a message.');
  if (p.replyTo && !/^[\w-]{1,80}$/.test(String(p.replyTo))) throw new Error('Bad reply.');
  // Before saving (slow, and a failure keeps the message unsent): files, then the Cutting Room.
  const att = await takeFiles(cx, emp, p.att), cuttings = await sendCuttings(cx, emp, lines, text);

  const sent = await write(cx, async () => {
    const conv = await convFor(cx, emp, convId), mentions = await cleanMentions(cx, p.mentions);
    let taskIds = [], similar = [];
    if (conv.type === 'feed' && kind !== 'poll' && !p.replyTo && (mentions.people.length || mentions.depts.length)) {
      const targets = await postTargets(cx, emp, mentions);
      if (targets.length) {
        const open = await recentOpen(cx), name = await postTaskName(cx, text || 'Task from the whiteboard', mentions);
        similar = similarTasks(open, name, targets).map(t => t.id);
        taskIds = await addTasks(cx, emp, open, name, targets);
      }
    }
    if (conv.isNew) change(cx, "INSERT INTO conversations (id, type, members, created_by, created_at) VALUES (?, 'direct', ?, ?, ?)", conv.id, JSON.stringify(conv.members), emp.id, nowIso());
    const seq = nextSeq(cx);
    const m = { id: uuid(), conv: conv.id, seq, cseq: seq, from: emp.id, kind, text, replyTo: String(p.replyTo || ''), mentions, att, taskIds, similar, cuttings, poll, reactions: {}, pinned: kind === 'announcement', deleted: false, at: nowIso() };
    change(cx, `INSERT INTO messages (id, conv, seq, cseq, from_id, kind, text, reply_to, mentions, att, att_names, task_ids, similar, cuttings, poll, pinned, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      m.id, m.conv, seq, seq, m.from, kind, text, m.replyTo, JSON.stringify(mentions), JSON.stringify(att), attNames(m), JSON.stringify(taskIds), JSON.stringify(similar), JSON.stringify(cuttings), poll ? JSON.stringify(poll) : '', m.pinned ? 1 : 0, m.at);
    keepFiles(cx, att);
    await queueMsgPush(cx, emp, conv, m);
    return outMsg(m);
  });
  flushPush(cx);
  return sent;
}
async function queueMsgPush(cx, emp, conv, m) {
  const first = firstName(emp), notMe = id => id && id !== emp.id, already = cx.push.flatMap(q => q.to);
  if (conv.type === 'feed' && m.replyTo) {
    // A reply reaches the post's author, the others in the thread and anyone tagged in it.
    let root = await msgById(cx, m.replyTo), n = 0;
    while (root && root.replyTo && n++ < 20) { const up = await msgById(cx, root.replyTo); if (!up) break; root = up; }
    const rootId = root ? root.id : m.replyTo, data = { kind: 'post', taskId: '', conv: 'post:' + rootId + ':r' }, body = (m.text || '📎 Attachment').slice(0, 300);
    const thread = await rows(cx, `WITH RECURSIVE t (id, depth) AS (SELECT ?1, 0 UNION SELECT x.id, depth + 1 FROM messages x JOIN t ON x.reply_to = t.id AND x.reply_to <> '' WHERE depth < 20)
      SELECT from_id FROM messages WHERE id IN (SELECT id FROM t WHERE depth > 0) ORDER BY n`, rootId);
    const tagged = m.mentions.people.filter(notMe);
    if (tagged.length) cx.push.push({ to: tagged, title: '@ ' + first + ' mentioned you on the Whiteboard', body, data });
    const to = [root ? root.from : ''].concat(thread.map(r => r.from_id)).filter((id, i, a) => notMe(id) && a.indexOf(id) === i && !tagged.includes(id));
    if (to.length) cx.push.push({ to, title: '↩ ' + first + ' replied on the Whiteboard', body, data });
    return;
  }
  const a0 = m.att[0], poll = m.kind === 'poll' ? '📊 Poll: ' : '';
  if (conv.type === 'feed') {
    const ann = m.kind === 'announcement';
    const to = m.taskIds.length ? [] : (await directory(cx)).people.map(x => x.id).filter(id => notMe(id) && (ann || !already.includes(id)));
    const body = poll + (m.text || (a0 ? '📎 ' + (a0.name || 'Attachment') : m.cuttings.length ? '✂ Cuttings sent' : ''));
    if (to.length) cx.push.push({ to, title: ann ? '📢 Announcement from ' + first : '📝 ' + first + ' posted on the Whiteboard', body: body.slice(0, 300), data: { kind: ann ? 'announcement' : 'post', taskId: '', conv: 'post:' + m.id } });
    return;
  }
  const to = (conv.members || []).filter(notMe);
  const body = poll + (m.text || (a0 ? (a0.kind === 'voice' ? '🎤 Voice note' : a0.kind === 'image' ? '📷 Photo' : '📎 ' + (a0.name || 'File')) : ''));
  if (to.length) cx.push.push({ to, title: conv.type === 'group' ? '💬 ' + (conv.name || 'Group') + ': ' + first : conv.type === 'dept' ? '💬 #' + conv.name + ': ' + first : '💬 ' + first, body: body.slice(0, 300), data: { kind: 'chat', taskId: '', conv: conv.id } });
}

/* ── Changing a message ── */
export const chatReact = async (cx, token, msgId, emoji) => {
  if (!REACTIONS.includes(emoji)) throw new Error('Unknown reaction.');
  return updateMsg(cx, token, msgId, (m, conv, emp) => {
    const had = (m.reactions[emoji] || []).includes(emp.id);
    Object.keys(m.reactions).forEach(e => { m.reactions[e] = (m.reactions[e] || []).filter(id => id !== emp.id); });
    if (!had) m.reactions[emoji] = (m.reactions[emoji] || []).concat([emp.id]);
    Object.keys(m.reactions).forEach(e => { if (!m.reactions[e].length) delete m.reactions[e]; });
  });
};
export const chatVote = (cx, token, msgId, option) => updateMsg(cx, token, msgId, (m, conv, emp) => {
  if (!m.poll) throw new Error('That is not a poll.');
  const o = Number(option);
  if (m.poll.votes[emp.id] === o) delete m.poll.votes[emp.id];
  else if (o >= 0 && o < m.poll.options.length) m.poll.votes[emp.id] = o;
});
export const chatPin = (cx, token, msgId, pinned) => updateMsg(cx, token, msgId, (m, conv, emp) => {
  if (emp.role !== 'admin' && conv.type !== 'direct') throw new Error('Only admins can pin here.');
  m.pinned = !!pinned;
});
export async function chatEdit(cx, token, msgId, text, mentionsIn, cutsIn) {
  text = String(text || '').replace(/\r/g, '').trim().slice(0, 4000);
  const lines = cutLines(cutsIn);
  let cuttings = [];
  if (lines.length) {
    const emp = await requireSession(cx, token), m = await msgById(cx, msgId);
    if (!m || m.from !== emp.id || m.conv !== FEED) throw new Error('SKUs can only be added to your own Whiteboard posts.');
    checkCuttings(emp, lines);
    cuttings = await sendCuttings(cx, emp, lines, text);
  }
  return updateMsg(cx, token, msgId, async (m, conv, emp) => {
    if (m.from !== emp.id) throw new Error('You can only edit your own messages.');
    if (!text && !m.att.length && !cuttings.length && !m.cuttings.length) throw new Error('Type the message.');
    m.text = text; m.editedAt = nowIso(); m.cuttings = m.cuttings.concat(cuttings);
    if (mentionsIn === undefined || mentionsIn === null) return;
    m.mentions = await cleanMentions(cx, mentionsIn);
    if (conv.type === 'feed' && m.kind !== 'poll') m.taskIds = await syncPostTasks(cx, emp, m);
  });
}
/** After a post is edited its tasks follow: name, tagged people, and a new task for a newly tagged department. */
async function syncPostTasks(cx, emp, m) {
  const targets = await postTargets(cx, emp, m.mentions);
  if (!targets.length) return m.taskIds;
  const { nameOf } = await directory(cx), name = await postTaskName(cx, m.text || 'Task from the whiteboard', m.mentions);
  const found = await tasksByIds(cx, m.taskIds), linked = m.taskIds.map(id => found.find(t => t.id === id)).filter(Boolean), used = [], fresh = [];
  for (const g of targets) {
    const t = linked.find(x => !used.includes(x.id) && (g.assignee ? !!x.assignedTo : !x.assignedTo && x.departmentId === g.dept));
    if (!t) { fresh.push(g); continue; }
    used.push(t.id);
    const before = assignees(t);
    if (t.name !== name) { t.name = name; t.log.push(logLine(emp, 'edit', 'Renamed to “' + name + '” (post edited)')); }
    if (g.assignee) t.departmentId = g.dept;
    if (g.assignee && before.join(',') !== g.assignee) {
      t.assignedTo = g.assignee;
      t.log.push(logLine(emp, 'assign', 'Assigned to ' + assignees(t).map(nameOf).join(', ')));
      const added = assignees(t).filter(id => !before.includes(id));
      if (added.length) await queueTaskPush(cx, emp, { ...t, assignedTo: added.join(',') }, 'new');
    }
    saveTaskRow(cx, t);
  }
  return fresh.length ? m.taskIds.concat(await addTasks(cx, emp, await recentOpen(cx), name, fresh)) : m.taskIds;
}
export const chatDelete = (cx, token, msgId) => updateMsg(cx, token, msgId, (m, conv, emp) => {
  if (emp.role !== 'admin' && m.from !== emp.id) throw new Error('You can only delete your own messages.');
  dropFiles(cx, m.att);
  m.deleted = true; m.text = ''; m.poll = null; m.pinned = false; m.att = [];
});
export const chatMakeTask = (cx, token, msgId, deptId, assigneeId) => updateMsg(cx, token, msgId, async (m, conv, emp) => {
  const { people, deptIds } = await directory(cx), dept = String(deptId), who = assigneeId ? String(assigneeId) : null;
  assertDepartment(emp, dept);
  if (!deptIds.includes(dept)) throw new Error('Choose the department.');
  if (who && !people.some(x => x.id === who)) throw new Error('Unknown person.');
  const name = await postTaskName(cx, m.text || (m.att[0] && m.att[0].name) || 'Task from chat', await cleanMentions(cx, m.mentions));
  m.taskIds = m.taskIds.concat(await addTasks(cx, emp, await recentOpen(cx), name, [{ dept, assignee: who }]));
});
/** The stored file of a message, for members of that chat. */
export async function findChatFile(cx, token, msgId, index) {
  const emp = await requireSession(cx, token), m = await msgById(cx, msgId);
  if (!m) throw new Error('That message was not found.');
  await convFor(cx, emp, m.conv);
  if (m.conv === FEED && !(await feedFor(cx, emp, [m])).length) throw new Error('That file is no longer there.');
  const a = m.att[Number(index) || 0];
  if (!a) throw new Error('That file is no longer there.');
  return a;
}
export const chatSaveGroup = (cx, token, groupId, name, members) => write(cx, async () => {
  const emp = await requireAdmin(cx, token), { people } = await directory(cx);
  name = String(name || '').trim().slice(0, 60);
  if (!name) throw new Error('Give the group a name.');
  let ids = (Array.isArray(members) ? members : []).map(String).filter((id, i, a) => people.some(p => p.id === id) && a.indexOf(id) === i);
  if (!ids.includes(emp.id)) ids = [emp.id].concat(ids);
  if (ids.length < 2) throw new Error('Add at least one other person.');
  let conv;
  if (groupId) {
    conv = (await loadConvs(cx)).find(c => c.id === String(groupId) && c.type === 'group');
    if (!conv) throw new Error('That group was not found.');
    conv = { ...conv, name, members: ids };
    change(cx, 'UPDATE conversations SET name = ?, members = ? WHERE id = ?', name, JSON.stringify(ids), conv.id);
  } else {
    conv = { id: 'g_' + uuid(), type: 'group', name, members: ids, createdBy: emp.id };
    change(cx, "INSERT INTO conversations (id, type, name, members, created_by, created_at) VALUES (?, 'group', ?, ?, ?, ?)", conv.id, name, JSON.stringify(ids), emp.id, nowIso());
  }
  nextSeq(cx);
  return publicConv(conv);
});
