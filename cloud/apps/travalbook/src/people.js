// Log-in, sessions, employees, departments, status.
import { bridge, isPramil, MAINT_MSG, maintSql, maintStop } from '../../../shared/maintenance.js';
import { granted } from '../../../shared/rights/table.js';
import { change, countTry, hashPassword, kvDel, kvGet, kvPut, later, metas, nextSeq, nowIso, parseArray, parseJson, row, rows, setMeta, tooMany, uuid, write } from '../../../shared/lib.js';

const SESSION_MS = 30 * 24 * 60 * 60 * 1000; // 30 days without opening the app

const toEmp = r => ({
  id: r.id, name: r.name, email: r.email, role: r.role, departments: parseArray(r.departments).map(String),
  active: !!r.active, canCut: !!r.can_cut, status: r.status, hash: r.password_hash, salt: r.salt,
});
export function liveStatus(cell) {
  const st = parseJson(cell, null);
  if (!st || !st.label) return null;
  if (st.until && new Date(st.until).getTime() < Date.now()) return null;
  return { kind: String(st.kind || ''), label: String(st.label), until: String(st.until || '') };
}
/** Everyone and every department, read once per request. people = active only, admins are in every department. */
export async function directory(cx) {
  if (cx.memo.dir) return cx.memo.dir;
  const [e, d] = await cx.db.batch([cx.db.prepare('SELECT * FROM employees ORDER BY n'), cx.db.prepare('SELECT id, name FROM departments ORDER BY n')]);
  const emps = e.results.map(toEmp), depts = d.results.map(x => ({ id: x.id, name: x.name })), deptIds = depts.map(x => x.id);
  const people = emps.filter(p => p.active).map(p => ({ id: p.id, name: p.name, role: p.role, departments: p.role === 'admin' ? deptIds : p.departments, status: liveStatus(p.status) }));
  return (cx.memo.dir = { emps, depts, deptIds, people, nameOf: id => { const p = emps.find(x => x.id === String(id)); return p ? p.name : '(removed employee)'; } });
}
export const publicEmployee = (e, deptIds) => ({
  id: e.id, name: e.name, email: e.email, role: e.role, departments: e.role === 'admin' ? deptIds : e.departments,
  active: e.active, canCut: e.role === 'admin' || !!e.canCut,
});

/* ── Sessions ── */
export const sessionSql = 'SELECT s.expires_at AS s_exp, ' + maintSql + ', e.* FROM sessions s LEFT JOIN employees e ON e.id = s.employee_id WHERE s.token = ?';
export function checkSession(cx, token, r) {
  const drop = () => later(cx, cx.db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run());
  if (!r) throw new Error('Your session has expired. Please sign in again.');
  const left = new Date(r.s_exp).getTime() - Date.now();
  if (!(left > 0)) { drop(); throw new Error('Your session has expired. Please sign in again.'); }
  if (!r.id || !r.active) { drop(); throw new Error('This account is no longer active.'); }
  if (r.s_maint === '1' && !isPramil(cx, r.id)) throw new Error(MAINT_MSG);
  // Any use keeps the login alive for another 30 days (saved at most once a day).
  if (left < SESSION_MS - 864e5) later(cx, cx.db.prepare('UPDATE sessions SET expires_at = ? WHERE token = ?').bind(new Date(Date.now() + SESSION_MS).toISOString(), token).run());
  return toEmp(r);
}
export async function requireSession(cx, token) {
  if (!token) throw new Error('Not logged in. Please sign in again.');
  token = String(token);
  if (cx.memo.sess && cx.memo.sess.token === token) return cx.memo.sess.emp;
  const emp = checkSession(cx, token, await row(cx, sessionSql, token));
  cx.memo.sess = { token, emp };
  return emp;
}
/** need: also for somebody who has this from Portals (shared/rights/travalbook.js). */
export async function requireAdmin(cx, token, need) {
  const emp = await requireSession(cx, token);
  if (emp.role !== 'admin' && !(await granted(cx, need))) throw new Error('This action requires an admin account.');
  return emp;
}
const newSession = () => {
  const now = Date.now();
  return { token: uuid() + uuid(), created: new Date(now).toISOString(), expires: new Date(now + SESSION_MS).toISOString() };
};
const SESSION_INSERT = 'INSERT INTO sessions (token, employee_id, created_at, expires_at) VALUES (?, ?, ?, ?)';
const byEmail = (cx, email) => row(cx, 'SELECT * FROM employees WHERE lower(trim(email)) = ?', String(email || '').trim().toLowerCase()).then(r => r && toEmp(r));

/** The first-admin screen only works when ALLOW_BOOTSTRAP is "1" (your data is copied over instead). */
export async function needsBootstrap(cx) {
  return cx.env.ALLOW_BOOTSTRAP === '1' && !(await row(cx, 'SELECT 1 AS x FROM employees LIMIT 1'));
}
export const bootstrapFirstAdmin = (cx, name, email, password) => write(cx, async () => {
  await maintStop(cx);
  if (!(await needsBootstrap(cx))) throw new Error('Setup has already been completed — please log in instead.');
  if (!name || !name.trim()) throw new Error('Name is required.');
  if (!email || !email.trim()) throw new Error('Email is required.');
  if (!password || password.length < 6) throw new Error('Password must be at least 6 characters.');
  const e = { id: uuid(), name: name.trim(), email: email.trim(), role: 'admin', departments: [], active: true };
  await insertEmployee(cx, e, password);
  const s = newSession();
  change(cx, SESSION_INSERT, s.token, e.id, s.created, s.expires);
  return { token: s.token, employee: publicEmployee(e, (await directory(cx)).deptIds) };
});
async function insertEmployee(cx, e, password) {
  const salt = uuid();
  change(cx, 'INSERT INTO employees (id, name, email, password_hash, salt, role, departments, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    e.id, e.name, e.email, await hashPassword(password, salt), salt, e.role, JSON.stringify(e.departments), nowIso());
}

export async function login(cx, email, password) {
  const failKey = 'loginfail_' + String(email || '').trim().toLowerCase().slice(0, 200);
  if (await tooMany(cx, failKey, 10)) throw new Error('Too many wrong passwords. Try again in 15 minutes, or use “Forgot password?”.');
  const emp = await byEmail(cx, email);
  if (!emp) throw new Error('No account found for that email.');
  if (!emp.active) throw new Error('This account has been deactivated. Contact your admin.');
  if ((await hashPassword(password, emp.salt)) !== emp.hash) { await countTry(cx, failKey, 900); throw new Error('Incorrect password.'); }
  await maintStop(cx, emp.id);
  const s = newSession();
  await cx.db.batch([cx.db.prepare(SESSION_INSERT).bind(s.token, emp.id, s.created, s.expires), cx.db.prepare('DELETE FROM kv WHERE key = ?').bind(failKey)]);
  return { token: s.token, employee: publicEmployee(emp, (await directory(cx)).deptIds) };
}
/** Signing in from portals.travalate.workers.dev (shared/portal.js). */
/** What someone may do, set in Portals: People → Permissions. */
export const rights = {
  id: 's.employee_id', get: async (cx, id) => { const e = await row(cx, 'SELECT role, can_cut FROM employees WHERE id = ?', id); return e && { role: e.role, perms: e.can_cut ? ['cut'] : [] }; },
  set(cx, id, n) { change(cx, 'UPDATE employees SET role = ?, can_cut = ? WHERE id = ?', n.role, n.role === 'admin' || n.perms.includes('cut') ? 1 : 0, id); nextSeq(cx); },
};
export const portal = {
  list: async cx => (await rows(cx, 'SELECT id, name, role FROM employees WHERE active = 1 ORDER BY n')).map(r => ({ id: r.id, name: r.name, role: r.role === 'admin' ? 'Admin' : 'Employee' })),
  async login(cx, id, token) {
    const s = newSession(); await cx.db.prepare(SESSION_INSERT).bind(token, id, s.created, s.expires).run();
    return { local: { dtt_session_token: token } };
  },
  /** Is this Pramil's email and password? Portals has no logins of its own until he has signed in there once this way. */
  async check(cx, { email, password }) {
    const r = await login(cx, email, password); await logout(cx, r.token);
    return isPramil(cx, r.employee.id) ? { id: r.employee.id, name: r.employee.name } : null;
  },
};
export async function logout(cx, token) {
  await cx.db.prepare('DELETE FROM sessions WHERE token = ?').bind(String(token || '')).run();
  return { success: true };
}
export async function validateSession(cx, token) {
  try { const emp = await requireSession(cx, token); return { employee: publicEmployee(emp, (await directory(cx)).deptIds) }; } catch (e) {
    if (e.message === MAINT_MSG) throw e; // still logged in: the page shows the maintenance screen
    return null;
  }
}
export async function appStart(cx, token) {
  if (await needsBootstrap(cx)) return { needsBootstrap: true };
  if (!token) return {};
  let emp;
  try { emp = await requireSession(cx, token); } catch (e) { if (e.message === MAINT_MSG) throw e; return {}; }
  const dir = await directory(cx);
  return { employee: publicEmployee(emp, dir.deptIds), departments: await listDepartments(cx, token), taggable: await listTaggableEmployees(cx, token), meet: (await metas(cx, 'meet_link')).meet_link || '' };
}

/* ── Departments ── */
export async function listDepartments(cx, token) {
  const emp = await requireSession(cx, token), { depts } = await directory(cx);
  return emp.role === 'admin' ? depts : depts.filter(d => emp.departments.includes(d.id));
}
export async function listAllDepartmentsForAdmin(cx, token) { await requireAdmin(cx, token); return (await directory(cx)).depts; }
const saveDepartment = (cx, token, id, name) => write(cx, async () => {
  await requireAdmin(cx, token);
  const trimmed = (name || '').trim();
  if (!trimmed) throw new Error('Department name is required.');
  const { depts } = await directory(cx);
  if (id && !depts.some(d => d.id === String(id))) throw new Error('Department not found.');
  if (depts.some(d => d.id !== String(id) && d.name.trim().toLowerCase() === trimmed.toLowerCase())) throw new Error('A department with that name already exists.');
  if (id) change(cx, 'UPDATE departments SET name = ? WHERE id = ?', trimmed, String(id));
  else change(cx, 'INSERT INTO departments (id, name, created_at) VALUES (?, ?, ?)', id = uuid(), trimmed, nowIso());
  nextSeq(cx); // every phone's next check brings the new list
  return { id, name: trimmed };
});
export const createDepartment = (cx, token, name) => saveDepartment(cx, token, null, name);
export const renameDepartment = (cx, token, id, name) => saveDepartment(cx, token, String(id || '-'), name);

/* ── Employees ── */
export async function listEmployees(cx, token) {
  await requireAdmin(cx, token);
  const { emps, deptIds } = await directory(cx);
  return emps.map(e => publicEmployee(e, deptIds));
}
export async function listTaggableEmployees(cx, token) {
  const me = await requireSession(cx, token), { emps, deptIds } = await directory(cx);
  return emps.filter(e => e.active && (me.role === 'admin' || e.role === 'admin' || e.departments.some(d => me.departments.includes(d)))).map(e => publicEmployee(e, deptIds));
}
export const addEmployee = (cx, token, input) => write(cx, async () => {
  await requireAdmin(cx, token);
  input = input || {};
  const e = { id: uuid(), name: (input.name || '').trim(), email: (input.email || '').trim(), role: input.role === 'admin' ? 'admin' : 'employee', departments: Array.isArray(input.departments) ? input.departments.map(String) : [], active: true };
  const password = input.password || '';
  if (!e.name) throw new Error('Name is required.');
  if (!e.email) throw new Error('Email is required.');
  if (password.length < 6) throw new Error('Password must be at least 6 characters.');
  if (await byEmail(cx, e.email)) throw new Error('An account with that email already exists.');
  await insertEmployee(cx, e, password);
  nextSeq(cx);
  return publicEmployee(e, (await directory(cx)).deptIds);
});
export const updateEmployee = (cx, token, employeeId, patch) => write(cx, async () => {
  await requireAdmin(cx, token);
  patch = patch || {};
  const { emps, deptIds } = await directory(cx);
  const old = emps.find(e => e.id === String(employeeId));
  if (!old) throw new Error('Employee not found.');
  const e = { ...old };
  if (patch.role === 'admin' || patch.role === 'employee') e.role = patch.role;
  if (typeof patch.active === 'boolean') e.active = patch.active;
  if (old.role === 'admin' && !(e.role === 'admin' && e.active) && !emps.some(x => x.id !== e.id && x.role === 'admin' && x.active)) throw new Error('Cannot remove the last active admin account.');
  if (typeof patch.name === 'string' && patch.name.trim()) e.name = patch.name.trim();
  if (Array.isArray(patch.departments)) e.departments = patch.departments.map(String);
  if (typeof patch.canCut === 'boolean') e.canCut = patch.canCut;
  change(cx, 'UPDATE employees SET name = ?, role = ?, departments = ?, active = ?, can_cut = ? WHERE id = ?', e.name, e.role, JSON.stringify(e.departments), e.active ? 1 : 0, e.canCut ? 1 : 0, e.id);
  nextSeq(cx);
  return publicEmployee(e, deptIds);
});

/* ── Passwords ── */
async function setPassword(cx, id, password) {
  const salt = uuid();
  change(cx, 'UPDATE employees SET salt = ?, password_hash = ? WHERE id = ?', salt, await hashPassword(password, salt), id);
}
export const setEmployeePassword = (cx, token, employeeId, password) => write(cx, async () => {
  await requireAdmin(cx, token);
  if (!password || password.length < 6) throw new Error('Password must be at least 6 characters.');
  if (!(await directory(cx)).emps.some(e => e.id === String(employeeId))) throw new Error('Employee not found.');
  await setPassword(cx, String(employeeId), password);
  return { success: true };
});
export const changeOwnPassword = (cx, token, oldPassword, newPassword) => write(cx, async () => {
  const emp = await requireSession(cx, token);
  if ((await hashPassword(oldPassword, emp.salt)) !== emp.hash) throw new Error('Current password is incorrect.');
  if (!newPassword || newPassword.length < 6) throw new Error('New password must be at least 6 characters.');
  await setPassword(cx, emp.id, newPassword);
  return { success: true };
});

const RESET_S = 600;
const resetKey = email => 'pwreset_' + String(email || '').trim().toLowerCase().slice(0, 200);
/** Emails a 6-digit code. Answers the same way for every email, so it never tells who has an account. */
export async function requestPasswordReset(cx, email) {
  await maintStop(cx);
  email = String(email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email.');
  const key = resetKey(email), old = parseJson(await kvGet(cx, key), null);
  if (old && Date.now() - old.at < 60000) return { sent: true }; // at most one email a minute
  const emp = await byEmail(cx, email);
  if (!emp || !emp.active) return { sent: true };
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0'), salt = uuid();
  await kvPut(cx, key, JSON.stringify({ hash: await hashPassword(code, salt), salt, tries: 0, at: Date.now() }), RESET_S);
  await sendMail(cx, emp.email, 'TravalBook — password reset code ' + code, 'Hi ' + emp.name + ',\n\nYour code to reset your TravalBook password is: ' + code +
    '\n\nIt works for 10 minutes. If you did not ask for this, ignore this email — your password stays the same.\n\nTravalate');
  return { sent: true };
}
/** Email goes through a very small Apps Script (google/Bridge.gs), because Workers cannot send Gmail. */
async function sendMail(cx, to, subject, body) {
  if (!cx.env.BRIDGE_URL || !cx.env.BRIDGE_SECRET) throw new Error('Reset emails are not set up yet. Ask an admin to set a new password for you.');
  try { await bridge(cx, { do: 'mail', to, subject, body }); } catch { throw new Error('The email could not be sent. Try again in a few minutes.'); }
}
export async function resetPasswordWithCode(cx, email, code, newPassword) {
  await maintStop(cx);
  if (!newPassword || String(newPassword).length < 6) throw new Error('The new password needs at least 6 characters.');
  const key = resetKey(email), wrong = 'That code is wrong or has expired. Ask for a new one.';
  // Counted in one step, so many guesses at the same moment cannot get past the limit of 5.
  const rec = parseJson(((await cx.db.prepare("UPDATE kv SET value = json_set(value, '$.tries', json_extract(value, '$.tries') + 1) WHERE key = ? AND exp > ? RETURNING value").bind(key, Date.now()).all()).results[0] || {}).value, null);
  if (!rec) throw new Error(wrong);
  if (rec.tries > 5) { await kvDel(cx, key); throw new Error('Too many wrong codes. Ask for a new one.'); }
  if ((await hashPassword(String(code || '').trim(), rec.salt)) !== rec.hash) throw new Error(wrong);
  return write(cx, async () => {
    const emp = await byEmail(cx, email);
    if (!emp || !emp.active) throw new Error(wrong);
    await setPassword(cx, emp.id, String(newPassword));
    change(cx, 'DELETE FROM kv WHERE key IN (?, ?)', key, 'loginfail_' + String(email).trim().toLowerCase().slice(0, 200));
    change(cx, 'DELETE FROM sessions WHERE employee_id = ?', emp.id); // logs out every other phone and computer
    const s = newSession();
    change(cx, SESSION_INSERT, s.token, emp.id, s.created, s.expires);
    return { token: s.token, employee: publicEmployee(emp, (await directory(cx)).deptIds) };
  });
}

/* ── Status and the Meet link ── */
const STATUS_KINDS = { leave: '🌴 On leave', meeting: '📅 In meeting', warehouse: '🏭 At warehouse', field: '🚚 Out on field',
  lunch: '🍽 At lunch', busy: '⛔ Busy', wfh: '🏠 Working from home', sick: '🤒 Off sick' };
export const setMyStatus = (cx, token, kind, text, until) => write(cx, async () => {
  const emp = await requireSession(cx, token);
  kind = String(kind || '');
  let label = '';
  if (kind === 'custom') label = '💬 ' + String(text || '').trim().slice(0, 40);
  else if (STATUS_KINDS[kind]) label = STATUS_KINDS[kind];
  else if (kind) throw new Error('Unknown status.');
  if (kind === 'custom' && label.length < 4) throw new Error('Type your status.');
  const end = until && !isNaN(new Date(until)) ? new Date(until).toISOString() : '';
  const st = label ? JSON.stringify({ kind, label, until: end, at: nowIso() }) : '';
  change(cx, 'UPDATE employees SET status = ? WHERE id = ?', st, emp.id);
  nextSeq(cx);
  return liveStatus(st);
});
export const setMeetLink = (cx, token, url) => write(cx, async () => {
  await requireSession(cx, token);
  url = String(url || '').trim();
  if (url && !/^https:\/\/[^\s<>"']{4,500}$/.test(url)) throw new Error('Paste a full link that starts with https:// (e.g. https://meet.google.com/abc-defg-hij).');
  setMeta(cx, 'meet_link', url);
  return url;
});
