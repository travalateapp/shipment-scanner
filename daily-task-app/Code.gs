/* ══════════════════════════════════════════════
   TRAVALBOOK — backend (single file)
   ------------------------------------------------------------
   Everything Code.gs/Auth.gs/Directory.gs/Tasks.gs used to be, combined into one script file for
   easier copy-pasting into the Apps Script editor. Sectioned
   with banner comments below in the same order they used to
   be split — nothing else changed.
══════════════════════════════════════════════ */


/* ────────────────────────────────────────────
   Code.gs
──────────────────────────────────────────── */
/* ══════════════════════════════════════════════
   TRAVALBOOK — shared backend plumbing
   ------------------------------------------------------------
   Split across several .gs files that share one global scope:
     Code.gs        — this file: doGet, sheet schemas, generic helpers
     Auth.gs         — login / sessions / password hashing
     Directory.gs    — Employees + Departments (admin management)
     Tasks.gs        — task CRUD, department-scoped, RBAC-checked
   Every privileged function takes a `token` (the session token the
   client got back from login) and re-derives the caller's identity
   /role/departments from the Sessions+Employees sheets server-side —
   the client's own claims about who it is are never trusted.
══════════════════════════════════════════════ */

const SCHEMAS = {
  // DesktopOnly appended at the END on purpose — migrateSheetHeaders_() back-fills
  // it onto the already-live sheet without touching/reordering any existing column, so
  // every row already written stays exactly aligned. DesktopOnly is no longer used (column kept for alignment);
  // Messages is the old Inbox, kept only so its sheet stays as a record.
  Employees:   ['ID', 'Name', 'Email', 'PasswordHash', 'Salt', 'Role', 'Departments', 'Active', 'CreatedAt', 'DesktopOnly', 'CanCut', 'Status'],
  Departments: ['ID', 'Name', 'CreatedAt'],
  Tasks:       ['ID', 'DepartmentId', 'Date', 'Status', 'SortOrder', 'Name', 'Priority', 'Tags', 'Labels', 'Subtasks', 'AssignedTo', 'CreatedBy', 'StartDate', 'DueDate', 'CreatedAt', 'UpdatedAt', 'ScheduledFor', 'Log'],
  Sessions:    ['Token', 'EmployeeId', 'CreatedAt', 'ExpiresAt'],
  Messages:    ['ID', 'FromEmployeeId', 'ToEmployeeId', 'TaskId', 'Text', 'CreatedAt', 'Read'],
  // Feed + chats (see Chat.gs section). Conversation 'feed' (the whiteboard everyone sees) has no row here.
  Conversations: ['ID', 'Type', 'Name', 'Members', 'CreatedBy', 'CreatedAt'],
  ChatMessages:  ['ID', 'ConvId', 'Seq', 'CSeq', 'FromId', 'Kind', 'Text', 'ReplyTo', 'Mentions', 'Attachments',
                  'TaskIds', 'Similar', 'Cuttings', 'Poll', 'Reactions', 'Pinned', 'Deleted', 'CreatedAt', 'EditedAt'],
  ChatReads:     ['ConvId', 'EmployeeId', 'LastSeq', 'DeliveredSeq'],
  // Phones that get push notifications (Firebase): one row per phone, the newest login on it.
  Devices:       ['EmployeeId', 'Token', 'UpdatedAt'],
  // "Remind me" on a message or task: a push to that person at the time (sent by cronTick).
  Reminders:     ['ID', 'EmployeeId', 'At', 'Text', 'Ref', 'CreatedAt', 'Done'],
};
// Columns that MUST stay plain "YYYY-MM-DD" text — Sheets' auto-detection (especially on
// non-US locales) otherwise silently converts a freshly-appended "2026-08-25" string into a
// real Date-typed cell, which breaks every exact-string date comparison below and makes
// same-day tasks vanish from view even though the row is still sitting right there.
const TEXT_DATE_COLUMNS = { Tasks: ['Date', 'StartDate', 'DueDate', 'CreatedAt'] };
const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000; // 30 days of inactivity before a session expires

function doGet(e) {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('TravalBook')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1.0')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Speed: a sheet is looked up once per request, and its header check runs at most every 6 hours
// (it used to read the header row again on every single access).
const SHEET_MEMO_ = {};
function getSheet_(name) {
  if (SHEET_MEMO_[name]) return SHEET_MEMO_[name];
  const headers = SCHEMAS[name];
  if (!headers) throw new Error('Unknown sheet: ' + name);
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.appendRow(headers);
    sh.setFrozenRows(1);
    (TEXT_DATE_COLUMNS[name] || []).forEach(col => {
      const c = headers.indexOf(col) + 1;
      if (c > 0) sh.getRange(1, c, sh.getMaxRows(), 1).setNumberFormat('@');
    });
  } else {
    const cache = CacheService.getScriptCache(), key = 'hdr_' + name + '_' + headers.length;
    if (!cache.get(key)) { migrateSheetHeaders_(sh, headers); cache.put(key, '1', 21600); }
  }
  SHEET_MEMO_[name] = sh;
  return sh;
}

/** Appends any SCHEMAS column missing from an already-live sheet's header row, at the END —
 *  never reorders or removes a column, so every row already written stays perfectly aligned.
 *  A newly-added column just reads back blank/undefined on old rows until something writes it.
 *  This is what lets us add fields like Employees.DesktopOnly without a manual
 *  migration step or risking the existing production sheet's data. */
function migrateSheetHeaders_(sh, headers) {
  const lastCol = Math.max(sh.getLastColumn(), 1);
  const existing = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String);
  const missing = headers.filter(h => existing.indexOf(h) === -1);
  if (!missing.length) return;
  sh.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
}

/** Sheets sometimes hands back a real JS Date object for a cell instead of the plain
 *  "YYYY-MM-DD" string we wrote (see TEXT_DATE_COLUMNS above) — normalize back to that string
 *  using the script's own calendar date so exact-string date filters keep working regardless
 *  of whether a given cell got auto-converted. Safe to call on an already-plain string too. */
function normalizeDateStr_(val) {
  if (val instanceof Date) {
    return Utilities.formatDate(val, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  // Slicing to 10 chars also turns a full timestamp string (e.g. CreatedAt's
  // "2026-08-25T10:07:34.994Z") into just its calendar date — harmless no-op on an
  // already-plain "yyyy-MM-dd" string.
  return val ? String(val).slice(0, 10) : '';
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  // Writes take turns. Wait up to 25 s (busy moments: many phones syncing) before giving up with a plain message.
  if (!lock.tryLock(25000)) throw new Error('The app is busy right now — please try again in a few seconds.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/** Reads every data row (header excluded) of a sheet as an array of plain objects keyed by header name. */
function readAllObjects_(name) {
  const sh = getSheet_(name);
  const values = sh.getDataRange().getValues();
  const headers = values[0];
  const rows = values.slice(1).map((row, i) => {
    const obj = { __row: i + 2 }; // 1-indexed sheet row, header row is row 1
    headers.forEach((h, c) => { obj[h] = row[c]; });
    return obj;
  });
  return { sh, headers, rows };
}

function findById_(name, id) {
  const { rows } = readAllObjects_(name);
  return rows.find(r => String(r.ID) === String(id)) || null;
}

function newId_() {
  return Utilities.getUuid();
}

function nowIso_() {
  return new Date().toISOString();
}

function safeParseArray_(json) {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function todayStr_() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/* ────────────────────────────────────────────
   Auth.gs
──────────────────────────────────────────── */
/* ══════════════════════════════════════════════
   AUTH — login, sessions, password hashing
   ------------------------------------------------------------
   Passwords are stored as SHA-256(password + per-user salt), never
   in plain text. This is a reasonable minimum for a small internal
   tool, but it is NOT bcrypt/scrypt-grade — don't reuse these
   passwords anywhere sensitive, and treat the sheet itself as
   something only trusted admins can open.

   "Stay logged in until I log out" is implemented as a long-lived
   session token: the client stores it in localStorage and sends it
   with every call; validateSession() extends its expiry on every
   use, so it only goes stale after 30 days of the browser NOT
   opening the app — logout is what actually kills it early.
══════════════════════════════════════════════ */

function hashPassword_(password, salt) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(password) + String(salt));
  return digest.map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
}

function boolCell_(val) {
  return val === true || val === 'TRUE';
}

function publicEmployee_(emp) {
  return {
    id: emp.ID,
    name: emp.Name,
    email: emp.Email,
    role: emp.Role,
    departments: emp.Role === 'admin' ? allDeptIds_() : safeParseArray_(emp.Departments), // admins are in every department
    active: emp.Active !== false && emp.Active !== 'FALSE',
    // May send SKU quantities from the whiteboard ("/") to the Production app's Cutting Room. Admins always may.
    canCut: emp.Role === 'admin' || boolCell_(emp.CanCut),
  };
}

function findEmployeeByEmail_(email) {
  const { rows } = readAllObjects_('Employees');
  const norm = String(email).trim().toLowerCase();
  return rows.find(r => String(r.Email).trim().toLowerCase() === norm) || null;
}

/** True when no employees exist yet — the client uses this to show a one-time "create the first admin" screen instead of the login form. */
function needsBootstrap() {
  return getSheet_('Employees').getLastRow() < 2; // speed: no need to read every employee row
}

function createSession_(employeeId) {
  const sh = getSheet_('Sessions');
  const token = newId_() + newId_();
  const now = Date.now();
  sh.appendRow([token, employeeId, new Date(now).toISOString(), new Date(now + SESSION_LIFETIME_MS).toISOString()]);
  return token;
}

function bootstrapFirstAdmin(name, email, password) {
  maintStop_(false);
  return withLock_(() => {
    if (!needsBootstrap()) throw new Error('Setup has already been completed — please log in instead.');
    if (!name || !name.trim()) throw new Error('Name is required.');
    if (!email || !email.trim()) throw new Error('Email is required.');
    if (!password || password.length < 6) throw new Error('Password must be at least 6 characters.');
    const sh = getSheet_('Employees');
    const salt = newId_();
    const id = newId_();
    sh.appendRow([id, name.trim(), email.trim(), hashPassword_(password, salt), salt, 'admin', '[]', true, nowIso_()]);
    const token = createSession_(id);
    return { token, employee: publicEmployee_({ ID: id, Name: name.trim(), Email: email.trim(), Role: 'admin', Departments: '[]', Active: true }) };
  });
}

function login(email, password) {
  return withLock_(() => {
    const emp = findEmployeeByEmail_(email);
    if (!emp) throw new Error('No account found for that email.');
    if (emp.Active === false || emp.Active === 'FALSE') throw new Error('This account has been deactivated. Contact your admin.');
    if (hashPassword_(password, emp.Salt) !== emp.PasswordHash) throw new Error('Incorrect password.');
    maintStop_(emp.ID === MAINT_USER);
    const token = createSession_(emp.ID);
    return { token, employee: publicEmployee_(emp) };
  });
}

function logout(token) {
  return withLock_(() => {
    const { sh, headers, rows } = readAllObjects_('Sessions');
    const tokenCol = headers.indexOf('Token');
    const match = rows.find(r => r.Token === token);
    if (match) sh.deleteRow(match.__row);
    CacheService.getScriptCache().remove('sess_' + String(token).slice(0, 200));
    return { success: true };
  });
}

/** Validates a session token and returns the caller's employee record, sliding the expiry forward. Throws if missing/invalid/expired — every privileged endpoint calls this first and trusts nothing else about "who is calling" from the client. */
function requireSession_(token, fresh) {
  const emp = sessionEmployee_(token, fresh);
  maintStop_(emp.ID === MAINT_USER);
  return emp;
}
function sessionEmployee_(token, fresh) {
  if (!token) throw new Error('Not logged in. Please sign in again.');
  // Speed: a checked login is remembered for 90 seconds, so most calls skip reading the Sessions and Employees
  // sheets (a deactivated account is refused at most 90 s later). fresh = always read the sheets.
  const cache = CacheService.getScriptCache(), key = 'sess_' + String(token).slice(0, 200);
  if (!fresh) { const hit = cache.get(key); if (hit) return JSON.parse(hit); }
  const { sh, rows } = readAllObjects_('Sessions');
  const session = rows.find(r => r.Token === token);
  if (!session) throw new Error('Your session has expired. Please sign in again.');
  if (new Date(session.ExpiresAt).getTime() < Date.now()) {
    sh.deleteRow(session.__row);
    throw new Error('Your session has expired. Please sign in again.');
  }
  const emp = findById_('Employees', session.EmployeeId);
  if (!emp || emp.Active === false || emp.Active === 'FALSE') {
    sh.deleteRow(session.__row);
    throw new Error('This account is no longer active.');
  }
  // Sliding expiry — any activity keeps the session alive for another 30 days.
  sh.getRange(session.__row, 4).setValue(new Date(Date.now() + SESSION_LIFETIME_MS).toISOString());
  try { cache.put(key, JSON.stringify(emp), 90); } catch (e) { /* too big for the cache: read again next time */ }
  return emp;
}

function requireAdmin_(token) {
  const emp = requireSession_(token);
  if (emp.Role !== 'admin') throw new Error('This action requires an admin account.');
  return emp;
}

/** Client calls this on load with a token pulled from localStorage, to silently resume a session instead of showing the login form. Returns null (not a throw) on any invalid/expired token so the caller can fall back to the login screen. */
function validateSession(token) {
  try {
    const emp = requireSession_(token);
    return { employee: publicEmployee_(emp) };
  } catch (e) {
    if (e.message === MAINT_MSG) throw e; // still logged in: the page shows the maintenance screen
    return null;
  }
}

/* ────────────────────────────────────────────
   Directory.gs
──────────────────────────────────────────── */
/* ══════════════════════════════════════════════
   DIRECTORY — employees & departments (mostly admin-only)
══════════════════════════════════════════════ */

/* ── Departments ── */

function listDepartments(token) {
  const emp = requireSession_(token);
  const { rows } = readAllObjects_('Departments');
  const all = rows.map(r => ({ id: r.ID, name: r.Name }));
  if (emp.Role === 'admin') return all;
  const mine = new Set(safeParseArray_(emp.Departments));
  return all.filter(d => mine.has(d.id));
}

/** Admin-only: every department that exists, regardless of whether the admin is personally tagged into it — needed for the department-management screen. */
function listAllDepartmentsForAdmin(token) {
  requireAdmin_(token);
  const { rows } = readAllObjects_('Departments');
  return rows.map(r => ({ id: r.ID, name: r.Name }));
}

function createDepartment(token, name) {
  return withLock_(() => {
    requireAdmin_(token);
    const trimmed = (name || '').trim();
    if (!trimmed) throw new Error('Department name is required.');
    const { sh, rows } = readAllObjects_('Departments');
    if (rows.some(r => String(r.Name).trim().toLowerCase() === trimmed.toLowerCase())) {
      throw new Error('A department with that name already exists.');
    }
    const id = newId_();
    sh.appendRow([id, trimmed, nowIso_()]);
    directoryChanged_();
    return { id, name: trimmed };
  });
}

function renameDepartment(token, id, newName) {
  return withLock_(() => {
    requireAdmin_(token);
    const trimmed = (newName || '').trim();
    if (!trimmed) throw new Error('Department name is required.');
    const { sh, headers, rows } = readAllObjects_('Departments');
    const dept = rows.find(r => String(r.ID) === String(id));
    if (!dept) throw new Error('Department not found.');
    if (rows.some(r => r.ID !== dept.ID && String(r.Name).trim().toLowerCase() === trimmed.toLowerCase())) {
      throw new Error('A department with that name already exists.');
    }
    sh.getRange(dept.__row, headers.indexOf('Name') + 1).setValue(trimmed);
    directoryChanged_();
    return { id, name: trimmed };
  });
}

/* ── Employees ── */

function listEmployees(token) {
  requireAdmin_(token);
  const { rows } = readAllObjects_('Employees');
  return rows.map(publicEmployee_);
}

function addEmployee(token, input) {
  return withLock_(() => {
    requireAdmin_(token);
    const name = (input.name || '').trim();
    const email = (input.email || '').trim();
    const password = input.password || '';
    const role = input.role === 'admin' ? 'admin' : 'employee';
    const departments = Array.isArray(input.departments) ? input.departments : [];
    if (!name) throw new Error('Name is required.');
    if (!email) throw new Error('Email is required.');
    if (password.length < 6) throw new Error('Password must be at least 6 characters.');
    if (findEmployeeByEmail_(email)) throw new Error('An account with that email already exists.');

    const sh = getSheet_('Employees');
    const salt = newId_();
    const id = newId_();
    sh.appendRow([id, name, email, hashPassword_(password, salt), salt, role, JSON.stringify(departments), true, nowIso_()]);
    directoryChanged_();
    return publicEmployee_({ ID: id, Name: name, Email: email, Role: role, Departments: JSON.stringify(departments), Active: true });
  });
}

/** Ensures at least one other active admin exists before letting this edit demote/deactivate `emp` — prevents an admin from locking everyone (including themselves) out. */
function assertNotLastAdmin_(rows, emp, willStillBeAdmin) {
  if (emp.Role !== 'admin' || willStillBeAdmin) return;
  const otherActiveAdmins = rows.some(r => r.ID !== emp.ID && r.Role === 'admin' && r.Active !== false && r.Active !== 'FALSE');
  if (!otherActiveAdmins) throw new Error('Cannot remove the last active admin account.');
}

/** Admin edits an employee's name / role / departments / active flag (not password — see setEmployeePassword). */
function updateEmployee(token, employeeId, patch) {
  return withLock_(() => {
    requireAdmin_(token);
    const { sh, headers, rows } = readAllObjects_('Employees');
    const emp = rows.find(r => String(r.ID) === String(employeeId));
    if (!emp) throw new Error('Employee not found.');

    const nextRole = patch.role === 'admin' || patch.role === 'employee' ? patch.role : emp.Role;
    const nextActive = typeof patch.active === 'boolean' ? patch.active : (emp.Active !== false && emp.Active !== 'FALSE');
    assertNotLastAdmin_(rows, emp, nextRole === 'admin' && nextActive);

    if (typeof patch.name === 'string' && patch.name.trim()) {
      sh.getRange(emp.__row, headers.indexOf('Name') + 1).setValue(patch.name.trim());
    }
    if (Array.isArray(patch.departments)) {
      sh.getRange(emp.__row, headers.indexOf('Departments') + 1).setValue(JSON.stringify(patch.departments));
    }
    sh.getRange(emp.__row, headers.indexOf('Role') + 1).setValue(nextRole);
    sh.getRange(emp.__row, headers.indexOf('Active') + 1).setValue(nextActive);
    if (typeof patch.canCut === 'boolean') {
      sh.getRange(emp.__row, headers.indexOf('CanCut') + 1).setValue(patch.canCut);
    }

    if (!nextActive) {
      const keys = readAllObjects_('Sessions').rows.filter(r => String(r.EmployeeId) === String(emp.ID)).map(r => 'sess_' + String(r.Token).slice(0, 200));
      if (keys.length) CacheService.getScriptCache().removeAll(keys);
    }
    directoryChanged_();
    const updated = findById_('Employees', employeeId);
    return publicEmployee_(updated);
  });
}

function setEmployeePassword(token, employeeId, newPassword) {
  return withLock_(() => {
    requireAdmin_(token);
    if (!newPassword || newPassword.length < 6) throw new Error('Password must be at least 6 characters.');
    const { sh, headers, rows } = readAllObjects_('Employees');
    const emp = rows.find(r => String(r.ID) === String(employeeId));
    if (!emp) throw new Error('Employee not found.');
    const salt = newId_();
    sh.getRange(emp.__row, headers.indexOf('Salt') + 1).setValue(salt);
    sh.getRange(emp.__row, headers.indexOf('PasswordHash') + 1).setValue(hashPassword_(newPassword, salt));
    return { success: true };
  });
}

/* ── Forgot password: a 6-digit code emailed to the account, valid 10 minutes, 5 tries ── */
const RESET_TTL_S = 600;
function resetKey_(email) { return 'pwreset_' + String(email || '').trim().toLowerCase().slice(0, 200); }
function codeHash_(code, salt) { return hashPassword_(String(code), salt); }

/** Emails a reset code. Always answers the same way, so it never tells whether an email has an account. */
function requestPasswordReset(email) {
  maintStop_(false);
  email = String(email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email.');
  const cache = CacheService.getScriptCache(), key = resetKey_(email);
  const old = cache.get(key);
  if (old && Date.now() - JSON.parse(old).at < 60 * 1000) return { sent: true }; // at most one email a minute
  const emp = findEmployeeByEmail_(email);
  if (!emp || emp.Active === false || emp.Active === 'FALSE') return { sent: true };
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  const n = ((bytes[0] & 0xff) << 24 | (bytes[1] & 0xff) << 16 | (bytes[2] & 0xff) << 8 | (bytes[3] & 0xff)) >>> 0;
  const code = String(n % 1000000).padStart(6, '0');
  const salt = newId_();
  cache.put(key, JSON.stringify({ hash: codeHash_(code, salt), salt: salt, tries: 0, at: Date.now() }), RESET_TTL_S);
  MailApp.sendEmail({
    to: String(emp.Email),
    subject: 'TravalBook — password reset code ' + code,
    body: 'Hi ' + emp.Name + ',\n\nYour code to reset your TravalBook password is: ' + code +
      '\n\nIt works for 10 minutes. If you did not ask for this, ignore this email — your password stays the same.\n\nTravalate',
    name: 'TravalBook',
  });
  return { sent: true };
}

/** Checks the emailed code, sets the new password, logs out every other device and logs this one in. */
function resetPasswordWithCode(email, code, newPassword) {
  maintStop_(false);
  if (!newPassword || String(newPassword).length < 6) throw new Error('The new password needs at least 6 characters.');
  return withLock_(() => {
    const cache = CacheService.getScriptCache(), key = resetKey_(email);
    const hit = cache.get(key);
    const wrong = 'That code is wrong or has expired. Ask for a new one.';
    if (!hit) throw new Error(wrong);
    const rec = JSON.parse(hit);
    if (rec.tries >= 5) { cache.remove(key); throw new Error('Too many wrong codes. Ask for a new one.'); }
    if (codeHash_(String(code || '').trim(), rec.salt) !== rec.hash) {
      rec.tries++;
      cache.put(key, JSON.stringify(rec), Math.max(1, RESET_TTL_S - Math.floor((Date.now() - rec.at) / 1000)));
      throw new Error(wrong);
    }
    cache.remove(key);
    const emp = findEmployeeByEmail_(email);
    if (!emp || emp.Active === false || emp.Active === 'FALSE') throw new Error(wrong);
    const { sh, headers } = readAllObjects_('Employees');
    const salt = newId_();
    sh.getRange(emp.__row, headers.indexOf('Salt') + 1).setValue(salt);
    sh.getRange(emp.__row, headers.indexOf('PasswordHash') + 1).setValue(hashPassword_(newPassword, salt));
    // Log out every device that was logged in with the old password.
    const sess = readAllObjects_('Sessions');
    sess.rows.filter(r => String(r.EmployeeId) === String(emp.ID)).map(r => r.__row).sort((a, b) => b - a)
      .forEach(row => { cache.remove('sess_' + String(sess.rows.find(r => r.__row === row).Token).slice(0, 200)); sess.sh.deleteRow(row); });
    const token = createSession_(emp.ID);
    return { token: token, employee: publicEmployee_(emp) };
  });
}

function changeOwnPassword(token, oldPassword, newPassword) {
  return withLock_(() => {
    const emp = requireSession_(token, true);
    if (hashPassword_(oldPassword, emp.Salt) !== emp.PasswordHash) throw new Error('Current password is incorrect.');
    if (!newPassword || newPassword.length < 6) throw new Error('New password must be at least 6 characters.');
    const { sh, headers } = readAllObjects_('Employees');
    const salt = newId_();
    sh.getRange(emp.__row, headers.indexOf('Salt') + 1).setValue(salt);
    sh.getRange(emp.__row, headers.indexOf('PasswordHash') + 1).setValue(hashPassword_(newPassword, salt));
    return { success: true };
  });
}

/** Employees selectable in an assignee/@-tag picker: admins see everyone active; regular employees see active co-workers who share at least one department with them, plus every admin (so anyone can reach an admin). */
function listTaggableEmployees(token) {
  const me = requireSession_(token);
  const { rows } = readAllObjects_('Employees');
  const active = rows.filter(r => r.Active !== false && r.Active !== 'FALSE');
  if (me.Role === 'admin') return active.map(publicEmployee_);
  const myDepts = new Set(safeParseArray_(me.Departments));
  return active
    .filter(r => r.Role === 'admin' || safeParseArray_(r.Departments).some(d => myDepts.has(d)))
    .map(publicEmployee_);
}

/* ────────────────────────────────────────────
   Tasks.gs
──────────────────────────────────────────── */
/* ══════════════════════════════════════════════
   TASKS — department-scoped CRUD, RBAC-checked server-side
══════════════════════════════════════════════ */

// todo = given, waiting to be acknowledged → scheduled (for a date/time) or progress → complete.
const STATUSES = ['todo', 'scheduled', 'progress', 'complete'];
const TASK_LOG_MAX = 150; // newest entries kept in a task's Log cell

/** IDs of every admin (active or not), cached for a minute: tasks an admin gives to one person are private. */
function adminIds_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('admin_ids');
  if (hit) return JSON.parse(hit);
  const ids = readAllObjects_('Employees').rows.filter(r => r.Role === 'admin').map(r => String(r.ID));
  cache.put('admin_ids', JSON.stringify(ids), 60);
  return ids;
}

/** Who sees a task: admins see everything; a task an admin gave to one person is seen only by that person
 *  (and admins); a task an admin gave to a department is seen by that department; other tasks by their
 *  department as before. The creator and the assignee always see it. */
/** The people a task is tagged to: AssignedTo holds one id, or several ids joined by commas. */
function assigneesOf_(t) {
  return String((t && t.assignedTo) || '').split(',').map(x => x.trim()).filter(String);
}
function canSeeTask_(emp, t, admins) {
  const me = String(emp.ID);
  if (emp.Role === 'admin' || String(t.createdBy) === me || assigneesOf_(t).indexOf(me) !== -1) return true;
  const myDepts = safeParseArray_(emp.Departments).map(String);
  // Someone @tagged in one of its comments (or their department) may see it, to read and answer.
  if ((t.log || []).some(e => e.type === 'comment' && ((e.tags || []).indexOf(me) !== -1 || (e.tagDepts || []).some(d => myDepts.indexOf(String(d)) !== -1)))) return true;
  // Tagged to people: only those people (plus its giver and admins) see it, not the rest of the department.
  if (assigneesOf_(t).length) return false;
  return myDepts.indexOf(String(t.departmentId)) !== -1;
}

/** The people who must acknowledge and work a task: its assignee, or (no assignee) its department. */
/** Who works a task: admins always; tagged to people → those people; tagged to a department → anyone in it. */
function canActOnTask_(emp, t) {
  if (emp.Role === 'admin') return true;
  const a = assigneesOf_(t);
  if (a.length) return a.indexOf(String(emp.ID)) !== -1;
  return safeParseArray_(emp.Departments).indexOf(String(t.departmentId)) !== -1;
}

/** Who may acknowledge a task: only the people tagged in it; tagged to a department → that department's people
 *  (not admins, who are in every department). Admins can still work it after that (canActOnTask_). */
function canAckTask_(emp, t) {
  const a = assigneesOf_(t);
  if (a.length) return a.indexOf(String(emp.ID)) !== -1;
  return emp.Role !== 'admin' && safeParseArray_(emp.Departments).indexOf(String(t.departmentId)) !== -1;
}

function logEntry_(emp, type, text, extra) {
  return Object.assign({ at: nowIso_(), by: String(emp.ID), type: type, text: String(text || '').slice(0, 1000) }, extra || {});
}

/** "2026-12-19T10:30" from the page's date-time box; anything else is refused. */
function cleanWhen_(when) {
  const w = String(when || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(w)) throw new Error('Pick the date and time.');
  return w;
}

function assertDepartmentAccess_(emp, departmentId) {
  if (emp.Role === 'admin') return;
  const mine = safeParseArray_(emp.Departments);
  if (mine.indexOf(departmentId) === -1) {
    throw new Error('You do not have access to that department.');
  }
}

function accessibleDepartmentIds_(emp) {
  if (emp.Role === 'admin') {
    const { rows } = readAllObjects_('Departments');
    return rows.map(r => r.ID);
  }
  return safeParseArray_(emp.Departments);
}

function rowToTask_(headers, row) {
  const c = name => row[headers.indexOf(name)];
  return {
    id: String(c('ID')),
    departmentId: String(c('DepartmentId')),
    date: normalizeDateStr_(c('Date')),
    status: c('Status') || 'todo',
    sortOrder: Number(c('SortOrder')) || 0,
    name: c('Name') || '',
    priority: c('Priority') || null,
    subtasks: safeParseArray_(c('Subtasks')),
    assignedTo: c('AssignedTo') || null,
    createdBy: c('CreatedBy') || null,
    createdAt: normalizeDateStr_(c('CreatedAt')),
    deadline: c('DueDate') ? normalizeDateStr_(c('DueDate')) : null,
    scheduledFor: String(c('ScheduledFor') || ''),
    log: safeParseArray_(c('Log')),
  };
}

function taskToRow_(headers, task, createdAt) {
  return headers.map(h => {
    switch (h) {
      case 'ID': return task.id;
      case 'DepartmentId': return task.departmentId;
      case 'Date': return task.date;
      case 'Status': return STATUSES.indexOf(task.status) >= 0 ? task.status : 'todo';
      case 'SortOrder': return Number(task.sortOrder) || 0;
      case 'Name': return String(task.name || '').slice(0, 500);
      case 'Priority': return task.priority || '';
      case 'Tags': return '[]';   // feature removed — column kept only so existing sheet rows stay column-aligned
      case 'Labels': return '[]'; // feature removed — column kept only so existing sheet rows stay column-aligned
      case 'Subtasks': return JSON.stringify((task.subtasks || []).slice(0, 100));
      case 'AssignedTo': return task.assignedTo || '';
      case 'CreatedBy': return task.createdBy || '';
      case 'StartDate': return ''; // feature removed (was the timeline's start date) — column kept for alignment
      case 'DueDate': return task.deadline || '';
      case 'CreatedAt': return createdAt;
      case 'UpdatedAt': return nowIso_();
      case 'ScheduledFor': return task.scheduledFor ? "'" + task.scheduledFor : ''; // ' keeps Sheets from turning it into a date
      case 'Log': {
        // Newest entries only, and well under a cell's 50,000-character limit.
        let log = (task.log || []).slice(-TASK_LOG_MAX), json = JSON.stringify(log);
        while (json.length > 45000 && log.length > 1) { log = log.slice(Math.ceil(log.length / 10)); json = JSON.stringify(log); }
        return json;
      }
      default: return '';
    }
  });
}

/** departmentId === null means "everything I can see" (all departments for an admin, all of my tagged departments for an employee) — that's what powers the "All Departments" switcher option. */
function getTasksForDate(token, dateStr, departmentId, ownDayOnly) {
  const emp = requireSession_(token);
  let deptFilter;
  if (departmentId) {
    assertDepartmentAccess_(emp, departmentId);
    deptFilter = new Set([departmentId]);
  } else {
    deptFilter = new Set(accessibleDepartmentIds_(emp));
  }
  const { headers, rows } = readAllObjects_('Tasks');
  const dateCol = headers.indexOf('Date');
  const deptCol = headers.indexOf('DepartmentId');
  const statusCol = headers.indexOf('Status');
  const includeEarlier = dateStr === todayStr_() && !ownDayOnly;
  const admins = adminIds_();
  const raw = rows
    .map(r => headers.map(h => r[h]))
    .filter(row => departmentId ? deptFilter.has(String(row[deptCol])) : true) // "everything I can see": canSeeTask_ decides
    .filter(row => {
      const d = normalizeDateStr_(row[dateCol]);
      // Today also shows every unfinished task from earlier days (this replaced "carry over").
      return d === dateStr || (includeEarlier && d < dateStr && row[statusCol] !== 'complete');
    });
  return raw.map(row => rowToTask_(headers, row)).filter(t => canSeeTask_(emp, t, admins)).sort((a, b) => a.sortOrder - b.sortOrder);
}

/** Search box: tasks from every date (not just the day on screen) whose name, subtasks, comments or updates
 *  contain the words, among the tasks this person can see. Newest first, at most 150. */
function searchTasks(token, query) {
  const emp = requireSession_(token);
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length || words.join('').length < 2) return [];
  const admins = adminIds_();
  return allTasks_().filter(t => {
    const hay = [t.name].concat((t.subtasks || []).map(x => x.text), (t.log || []).filter(e => !e.deleted).map(e => e.text)).join(' ').toLowerCase();
    return words.every(w => hay.indexOf(w) !== -1) && canSeeTask_(emp, t, admins);
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.sortOrder - b.sortOrder).slice(0, 150);
}

function findTaskRow_(id) {
  const { sh, headers, rows } = readAllObjects_('Tasks');
  const row = rows.find(r => String(r.ID) === String(id));
  return row ? { sh, headers, row } : null;
}

/** Upserts a task. Everyone with department access can edit most fields collaboratively, but
 *  the name and deadline can only be changed by the task's original creator or an admin —
 *  silently reverted to the stored value otherwise, so the rest of the save still succeeds. */
function saveTask(token, task) {
  if (!task || !task.id) throw new Error('Task id is required.');
  const out = withLock_(() => {
    const emp = requireSession_(token);
    const found = findTaskRow_(task.id);
    if (!found) throw new Error('Task not found — it may have been deleted elsewhere.');
    const existing = rowToTask_(found.headers, found.headers.map(h => found.row[h]));
    if (!canSeeTask_(emp, existing)) throw new Error('You do not have access to that task.');

    // Only the task's creator and admins may change a task. Anyone else who can see it may only move it in the
    // list and tick its subtasks done / not done. The status only moves through taskAction (acknowledge, …).
    const canEditCreatorOnly = emp.Role === 'admin' || String(existing.createdBy) === String(emp.ID);
    // The people working it (canActOnTask_) may also add, edit, tick and remove its details (subtasks), but not
    // rename it or change its deadline or people. Everyone else may only move it in their list.
    if (!canEditCreatorOnly) {
      const worker = canActOnTask_(emp, existing);
      task = {
        sortOrder: Number(task.sortOrder) || existing.sortOrder,
        subtasks: worker && Array.isArray(task.subtasks)
          ? task.subtasks.filter(x => x && x.id).slice(0, 100).map(x => ({ id: String(x.id).slice(0, 64), text: String(x.text || '').slice(0, 300), done: !!x.done }))
          : existing.subtasks,
      };
    }
    const newName = typeof task.name === 'string' ? task.name.trim().slice(0, 500) : '';
    const merged = Object.assign({}, existing, task, {
      id: existing.id,
      departmentId: existing.departmentId, // department is fixed at creation — moving departments isn't supported
      createdBy: existing.createdBy,
      createdAt: existing.createdAt, // system-set, never client-editable
      name: canEditCreatorOnly && newName ? newName : existing.name,
      deadline: canEditCreatorOnly ? (task.deadline || null) : existing.deadline,
      status: existing.status,
      scheduledFor: existing.scheduledFor,
      log: existing.log.slice(),
    });
    if (merged.assignedTo) {
      const ids = chatPeople_().map(p => p.id);
      if (assigneesOf_(merged).some(id => ids.indexOf(id) === -1)) merged.assignedTo = existing.assignedTo;
      else merged.assignedTo = assigneesOf_(merged).join(',');
    }
    // Every change gets a timestamped line in the task's history.
    const L = (type, text) => merged.log.push(logEntry_(emp, type, text));
    if (merged.name !== existing.name) L('edit', 'Renamed to “' + merged.name + '”');
    if (String(merged.assignedTo || '') !== String(existing.assignedTo || '')) L('assign', merged.assignedTo ? 'Assigned to ' + assigneesOf_(merged).map(resolveEmployeeName_).join(', ') : 'Removed the assignee');
    if (String(merged.deadline || '') !== String(existing.deadline || '')) L('deadline', merged.deadline ? 'Deadline set to ' + merged.deadline : 'Deadline removed');
    if (String(merged.priority || '') !== String(existing.priority || '')) L('priority', merged.priority ? 'Priority: ' + merged.priority : 'Priority removed');
    const before = {};
    existing.subtasks.forEach(s => { before[s.id] = s; });
    (merged.subtasks || []).forEach(s => {
      const b = before[s.id];
      if (!b) L('subtask', 'Added step “' + s.text + '”');
      else if (!!b.done !== !!s.done) L('subtask', (s.done ? 'Ticked ' : 'Unticked ') + '“' + s.text + '”');
    });
    existing.subtasks.forEach(s => { if (!(merged.subtasks || []).some(x => x.id === s.id)) L('subtask', 'Removed step “' + s.text + '”'); });
    // A stray tags/labels/startDate from an out-of-date client build would otherwise ride
    // along in the *response* object (never persisted — taskToRow_ ignores unknown keys —
    // but still worth keeping the returned shape clean and consistent with a fresh fetch).
    delete merged.tags; delete merged.labels; delete merged.startDate;

    const createdAt = found.row.CreatedAt;
    found.sh.getRange(found.row.__row, 1, 1, found.headers.length).setValues([taskToRow_(found.headers, merged, createdAt)]);
    // A new person on the task, or a department task that just got its name (made from the Tasks screen).
    if (merged.assignedTo && String(merged.assignedTo) !== String(existing.assignedTo || '')) queueTaskPush_(emp, merged, 'new');
    else if (!merged.assignedTo && existing.name === 'New task' && merged.name !== 'New task') queueTaskPush_(emp, merged, 'new');
    return merged;
  });
  taskChanged_();
  flushPush_();
  return out;
}

/** Saves a new order (drag ⠿): ids[0] gets SortOrder 1, and so on. Only tasks the caller can see. */
function reorderTasks(token, ids) {
  if (!Array.isArray(ids) || !ids.length) return { success: true };
  return withLock_(() => {
    const emp = requireSession_(token);
    const { sh, headers, rows } = readAllObjects_('Tasks');
    const col = headers.indexOf('SortOrder') + 1, admins = adminIds_();
    const byId = {};
    rows.forEach(r => { byId[String(r.ID)] = r; });
    ids.slice(0, 500).forEach((id, i) => {
      const r = byId[String(id)];
      if (!r || Number(r.SortOrder) === i + 1) return;
      const t = rowToTask_(headers, headers.map(h => r[h]));
      if (canSeeTask_(emp, t, admins)) sh.getRange(r.__row, col).setValue(i + 1);
    });
    taskChanged_();
    return { success: true };
  });
}

/** Moves a task through its steps, each one stamped with who and when in the task's history:
 *    todo      → 'ack' with next 'progress' (start now) or 'scheduled' (data.when = "YYYY-MM-DDTHH:mm")
 *    scheduled → 'start' (now in progress) or 'schedule' (a new date/time)
 *    progress  → 'note' (a progress pointer, data.text) or 'complete' (data.text required: what was done)
 *    complete  → 'reopen' (back to in progress; the people on it, the creator or an admin)
 *  Only the assignee (or, with no assignee, the department's people) may do the steps. */
function taskAction(token, id, action, data) {
  data = data || {};
  // Optional photos when completing (up to 3): saved to Drive first, outside the lock, only for someone who may complete it.
  let photos = [];
  if (action === 'complete' && Array.isArray(data.photos) && data.photos.length) {
    const emp0 = requireSession_(token), f0 = findTaskRow_(id);
    if (!f0) throw new Error('Task not found — it may have been deleted elsewhere.');
    if (!canActOnTask_(emp0, rowToTask_(f0.headers, f0.headers.map(h => f0.row[h])))) throw new Error('Only the people working this task can complete it.');
    photos = saveChatFiles_(data.photos.slice(0, 3).map(p => ({ kind: 'image', name: p.name || 'photo.jpg', mime: p.mime || 'image/jpeg', data: p.data })))
      .map(a => ({ name: a.name, mime: a.mime, size: a.size, fileId: a.fileId }));
  }
  const out = withLock_(() => {
    const emp = requireSession_(token);
    const found = findTaskRow_(id);
    if (!found) throw new Error('Task not found — it may have been deleted elsewhere.');
    const t = rowToTask_(found.headers, found.headers.map(h => found.row[h]));
    if (!canSeeTask_(emp, t)) throw new Error('You do not have access to that task.');
    const actor = canActOnTask_(emp, t);
    const owner = emp.Role === 'admin' || String(t.createdBy) === String(emp.ID);
    const who = t.assignedTo ? 'the people it is tagged to (or an admin)' : 'the people in its department (or an admin)';
    const need = (ok, from) => {
      if (!ok) throw new Error('Only ' + who + ' can do this.');
      if (from.indexOf(t.status) === -1) throw new Error('This task has moved on already — refresh to see where it is.');
    };
    const L = (type, text, extra) => t.log.push(logEntry_(emp, type, text, extra));
    const text = String(data.text || '').trim().slice(0, 1000);
    if (action === 'ack') {
      if (!canAckTask_(emp, t)) throw new Error('Only the people tagged in this task can acknowledge it.');
      need(true, ['todo']);
      if (String(t.createdBy) !== String(emp.ID)) L('ack', 'Acknowledged');
      if (data.next === 'scheduled') {
        t.scheduledFor = cleanWhen_(data.when); t.status = 'scheduled';
        L('schedule', 'Scheduled for ' + t.scheduledFor.replace('T', ' '));
      } else {
        t.status = 'progress'; L('start', 'Started — in progress');
      }
    } else if (action === 'schedule') {
      need(actor, ['scheduled']);
      t.scheduledFor = cleanWhen_(data.when);
      L('schedule', 'Rescheduled for ' + t.scheduledFor.replace('T', ' '));
    } else if (action === 'start') {
      need(actor, ['scheduled']);
      t.status = 'progress'; L('start', 'Started — in progress');
    } else if (action === 'note') {
      need(actor, ['progress', 'complete']);
      if (!text) throw new Error('Write the progress first.');
      L('note', text);
    } else if (action === 'editnote' || action === 'delnote') {
      // Only your own step, only while you still work the task. The change keeps its own time.
      const e = t.log.find(x => x.type === 'note' && x.at === String(data.at || '') && String(x.by) === String(emp.ID));
      if (!e || e.deleted) throw new Error('You can only change your own steps.');
      if (!actor) throw new Error('Only ' + who + ' can do this.');
      if (action === 'editnote') { if (!text) throw new Error('Write the step first.'); e.text = text; e.editedAt = nowIso_(); }
      else { e.deleted = true; e.deletedAt = nowIso_(); e.text = ''; }
    } else if (action === 'comment') {
      // Anyone who can see the task may comment on it, at any step.
      if (!text) throw new Error('Write the comment first.');
      // The same comment from the same person within 30 s is a double send: keep one.
      const prev = t.log.filter(e => e.type === 'comment' && String(e.by) === String(emp.ID)).slice(-1)[0];
      if (prev && prev.text === text.slice(0, 500) && Date.now() - new Date(prev.at).getTime() < 30000) return t;
      const mk = cleanMentions_(data.mentions);
      L('comment', text.slice(0, 500), (mk.people.length || mk.depts.length) ? { tags: mk.people, tagDepts: mk.depts } : null);
    } else if (action === 'complete') {
      need(actor, ['progress']);
      if (!text) throw new Error('Write what was done before completing the task.');
      t.status = 'complete'; L('complete', text ? 'Completed — ' + text : 'Completed', photos.length ? { photos: photos } : null);
    } else if (action === 'reopen') {
      need(actor || owner, ['complete']);
      t.status = 'progress'; L('reopen', text ? 'Reopened — ' + text : 'Reopened');
    } else {
      throw new Error('Unknown step.');
    }
    found.sh.getRange(found.row.__row, 1, 1, found.headers.length).setValues([taskToRow_(found.headers, t, found.row.CreatedAt)]);
    if (action !== 'editnote' && action !== 'delnote') queueTaskPush_(emp, t, action, text);
    return t;
  });
  taskChanged_();
  flushPush_();
  return out;
}

/** Who may delete a task depends on who created it:
 *    - admin-created task  → only that SAME admin can delete it (not other admins).
 *    - employee-created task → that employee OR any admin can delete it.
 *  If the creator's account can't be resolved (e.g. deleted), only an admin can delete it. */
function deleteTask(token, id) {
  return withLock_(() => {
    const emp = requireSession_(token);
    const found = findTaskRow_(id);
    if (!found) return { success: true }; // already gone
    const existing = rowToTask_(found.headers, found.headers.map(h => found.row[h]));
    if (!canSeeTask_(emp, existing)) throw new Error('You do not have access to that task.');

    const isCreator = String(existing.createdBy) === String(emp.ID);
    if (!isCreator && emp.Role !== 'admin') throw new Error('Only the person who created this task or an admin can delete it.');
    found.sh.deleteRow(found.row.__row);
    taskChanged_();
    return { success: true };
  });
}

/** Per-day status counts AND a lightweight task list (name + status) for a whole month
 *  (yearMonth like "2026-08"), for the Calendar view's day cells and its hover tooltip. */
function getTaskCountsForMonth(token, yearMonth, departmentId) {
  const emp = requireSession_(token);
  let deptFilter;
  if (departmentId) {
    assertDepartmentAccess_(emp, departmentId);
    deptFilter = new Set([departmentId]);
  } else {
    deptFilter = new Set(accessibleDepartmentIds_(emp));
  }
  const { rows } = readAllObjects_('Tasks');
  const counts = {};
  const admins = adminIds_();
  rows.forEach(r => {
    const date = normalizeDateStr_(r.Date);
    if (date.indexOf(yearMonth) !== 0) return;
    if (!deptFilter.has(String(r.DepartmentId))) return;
    if (!canSeeTask_(emp, { createdBy: r.CreatedBy, assignedTo: r.AssignedTo, departmentId: r.DepartmentId }, admins)) return;
    counts[date] = counts[date] || { todo: 0, scheduled: 0, progress: 0, complete: 0, tasks: [] };
    const st = STATUSES.indexOf(r.Status) !== -1 ? r.Status : 'todo';
    counts[date][st]++;
    counts[date].tasks.push({ name: r.Name || '', status: st, sortOrder: Number(r.SortOrder) || 0 });
  });
  Object.keys(counts).forEach(date => counts[date].tasks.sort((a, b) => a.sortOrder - b.sortOrder));
  return counts;
}

/* Names for a task's history. (The old Inbox was removed: Chats replaced it. Its Messages sheet is kept.) */
function resolveEmployeeName_(id) {
  if (!id) return null;
  const emp = findById_('Employees', id);
  return emp ? emp.Name : '(removed employee)';
}

/* ────────────────────────────────────────────
   Chat.gs
──────────────────────────────────────────── */
/* ══════════════════════════════════════════════
   WHITEBOARD (feed) + CHATS
   ------------------------------------------------------------
   One message model for everything: the whiteboard is the
   conversation 'feed' (everyone, no row in Conversations), direct
   chats are 'dm_<id>_<id>' (row made on the first message) and
   groups are rows made by an admin.
   - Speed: every change gets the next number of a global sequence
     (Script Properties 'chat_seq', mirrored in the script cache).
     chatSync(since) answers "nothing new" from the cache alone, so
     the app can ask every few seconds; with news it reads only the
     Seq column and the rows after the first changed one.
   - A message is never removed from the sheet: delete = Deleted
     TRUE (text and files hidden). Reactions, votes, pins, tasks made
     from it bump its Seq, so every phone gets the new version.
   - Whiteboard posts that @tag people or departments always make
     tasks (one per person, or one per department when only
     departments are tagged); open tasks with a similar name in
     those departments are shown on the post too.
   - "/" lines (SKU × pieces) go to the Production app's Cutting
     Room (Script Properties PROD_URL + PROD_SECRET; Admin →
     Production app). Only admins and employees with CanCut.
   - Files (photos, voice notes, documents) are kept in a private
     Drive folder and only sent to members of the chat.
══════════════════════════════════════════════ */

const FEED_ID = 'feed';
const CHAT_COLS = SCHEMAS.ChatMessages;
const CHAT_FIRST_LOAD = 60;          // messages per chat sent on a phone's first load (older: chatOlder)
const CHAT_MAX_FILE = 8 * 1024 * 1024;
const CHAT_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '✅'];

function chatSeq_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('chat_seq');
  if (hit !== null) return Number(hit) || 0;
  const v = Number(PropertiesService.getScriptProperties().getProperty('chat_seq')) || 0;
  cache.put('chat_seq', String(v), 21600);
  return v;
}
/** Tasks changed (made, edited, moved, deleted): phones see a new task version in their next chat sync and
 *  reload their task lists. A time stamp, so no lock is needed. */
function taskChanged_() {
  const v = String(Date.now());
  PropertiesService.getScriptProperties().setProperty('task_ver', v);
  CacheService.getScriptCache().put('task_ver', v, 21600);
}
function taskVer_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('task_ver');
  if (hit !== null) return hit;
  const v = PropertiesService.getScriptProperties().getProperty('task_ver') || '0';
  cache.put('task_ver', v, 21600);
  return v;
}
/** The next sequence number. Call inside withLock_. */
function nextSeq_() {
  const props = PropertiesService.getScriptProperties();
  const v = (Number(props.getProperty('chat_seq')) || 0) + 1;
  props.setProperty('chat_seq', String(v));
  CacheService.getScriptCache().put('chat_seq', String(v), 21600);
  return v;
}

function parseJson_(s, fallback) {
  if (s === '' || s === null || s === undefined) return fallback;
  try { const v = JSON.parse(s); return v === null ? fallback : v; } catch (e) { return fallback; }
}

/** Departments or people changed: drop the cached lists and bump the chat number so every phone's next sync
 *  (a few seconds) brings the new @ list, department channels and people. Call inside withLock_. */
function directoryChanged_() {
  CacheService.getScriptCache().removeAll(['admin_ids', 'chat_people', 'chat_depts']);
  nextSeq_();
}
/** Every active employee (chats reach everyone, unlike task assignment), cached 60 s. */
function chatPeople_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('chat_people');
  if (hit) return JSON.parse(hit);
  const { rows } = readAllObjects_('Employees');
  const out = rows.filter(r => r.Active !== false && r.Active !== 'FALSE' && r.ID)
    .map(r => ({ id: String(r.ID), name: String(r.Name || ''), role: String(r.Role || ''), departments: r.Role === 'admin' ? allDeptIds_() : safeParseArray_(r.Departments).map(String), status: liveStatus_(r.Status) }));
  try { cache.put('chat_people', JSON.stringify(out), 60); } catch (e) { /* too big: read again */ }
  return out;
}
/** Every department id (admins automatically belong to all of them). */
function allDeptIds_() { return chatDepts_().map(d => d.id); }
function chatDepts_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('chat_depts');
  if (hit) return JSON.parse(hit);
  const { rows } = readAllObjects_('Departments');
  const out = rows.filter(r => r.ID).map(r => ({ id: String(r.ID), name: String(r.Name || '') }));
  cache.put('chat_depts', JSON.stringify(out), 60);
  return out;
}

function readConvs_() {
  const { rows } = readAllObjects_('Conversations');
  return rows.filter(r => r.ID).map(r => ({
    id: String(r.ID), type: String(r.Type || 'group'), name: String(r.Name || ''),
    members: safeParseArray_(r.Members).map(String), createdBy: String(r.CreatedBy || ''), createdAt: String(r.CreatedAt || ''), __row: r.__row,
  })).concat(deptConvs_());
}
/** One automatic channel per department (id dept_<departmentId>): its members are the people in that department,
 *  so they change by themselves when an admin changes someone's departments. No sheet row. */
function deptConvs_() {
  const people = chatPeople_();
  return chatDepts_().map(d => ({ id: 'dept_' + d.id, type: 'dept', name: d.name, members: people.filter(p => p.departments.indexOf(d.id) !== -1).map(p => p.id), createdBy: '', createdAt: '' }));
}
function dmId_(a, b) { return 'dm_' + [String(a), String(b)].sort().join('_'); }
/** The conversation, if the employee is in it (the whiteboard: everyone). A direct chat may not have a row yet. */
function convFor_(emp, convId, convs) {
  convId = String(convId || '');
  if (convId === FEED_ID) return { id: FEED_ID, type: 'feed', name: 'Whiteboard', members: null };
  let c = (convs || readConvs_()).find(x => x.id === convId);
  if (!c && /^dm_/.test(convId)) {
    const ids = convId.slice(3).split('_');
    if (ids.length === 2 && ids[0] !== ids[1] && chatPeople_().filter(p => ids.indexOf(p.id) !== -1).length === 2) {
      c = { id: convId, type: 'direct', name: '', members: ids, virtual: true };
    }
  }
  if (!c || c.members.indexOf(String(emp.ID)) === -1) throw new Error('You are not in this chat.');
  return c;
}
function publicConv_(c) {
  return { id: c.id, type: c.type, name: c.name, members: c.members, createdBy: c.createdBy || '' };
}

function msgFromRow_(row) {
  const c = n => row[CHAT_COLS.indexOf(n)];
  const deleted = boolCell_(c('Deleted'));
  return {
    id: String(c('ID')), conv: String(c('ConvId')), seq: Number(c('Seq')) || 0, cseq: Number(c('CSeq')) || 0,
    from: String(c('FromId')), kind: String(c('Kind') || 'msg'), text: deleted ? '' : String(c('Text') || ''),
    replyTo: String(c('ReplyTo') || ''), mentions: parseJson_(c('Mentions'), { people: [], depts: [] }),
    att: deleted ? [] : parseJson_(c('Attachments'), []), taskIds: parseJson_(c('TaskIds'), []), similar: parseJson_(c('Similar'), []),
    cuttings: parseJson_(c('Cuttings'), []), poll: deleted ? null : parseJson_(c('Poll'), null), reactions: parseJson_(c('Reactions'), {}),
    pinned: boolCell_(c('Pinned')), deleted: deleted, at: String(c('CreatedAt') || ''), editedAt: String(c('EditedAt') || ''),
  };
}
function msgToRow_(m) {
  const text = /^[=+]/.test(m.text || '') ? "'" + m.text : (m.text || ''); // never a formula
  const v = {
    ID: m.id, ConvId: m.conv, Seq: m.seq, CSeq: m.cseq, FromId: m.from, Kind: m.kind, Text: text, ReplyTo: m.replyTo || '',
    Mentions: JSON.stringify(m.mentions || { people: [], depts: [] }), Attachments: JSON.stringify(m.att || []),
    TaskIds: JSON.stringify(m.taskIds || []), Similar: JSON.stringify(m.similar || []), Cuttings: JSON.stringify(m.cuttings || []),
    Poll: m.poll ? JSON.stringify(m.poll) : '', Reactions: JSON.stringify(m.reactions || {}), Pinned: !!m.pinned, Deleted: !!m.deleted, CreatedAt: m.at, EditedAt: m.editedAt || '',
  };
  return CHAT_COLS.map(h => v[h]);
}
/** What the phones get: file ids stay on the server (files are fetched with chatFile). */
function msgOut_(m) {
  const o = Object.assign({}, m);
  o.att = (m.att || []).map(a => ({ kind: a.kind, name: a.name, mime: a.mime, size: a.size, thumb: a.thumb || '', dur: a.dur || 0 }));
  return o;
}
function chatSheet_() {
  const sh = getSheet_('ChatMessages');
  if (!PropertiesService.getScriptProperties().getProperty('chat_fmt')) { // plain text columns, once
    ['ID', 'ConvId', 'FromId', 'Text', 'ReplyTo', 'CreatedAt'].forEach(h => sh.getRange(1, CHAT_COLS.indexOf(h) + 1, sh.getMaxRows(), 1).setNumberFormat('@'));
    PropertiesService.getScriptProperties().setProperty('chat_fmt', '1');
  }
  return sh;
}
/** Finds a message row by ID (reads the ID column only). */
function findMsgRow_(sh, id) {
  const last = sh.getLastRow();
  if (last < 2) return null;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) === String(id)) {
      const row = sh.getRange(i + 2, 1, 1, CHAT_COLS.length).getValues()[0];
      return { rowNum: i + 2, msg: msgFromRow_(row) };
    }
  }
  return null;
}
/** Changes one message (fn(msg, conv) may throw), gives it the next Seq and returns it. */
function updateMsg_(token, msgId, fn) {
  const emp = requireSession_(token);
  return withLock_(() => {
    const sh = chatSheet_();
    const found = findMsgRow_(sh, msgId);
    if (!found) throw new Error('That message was not found.');
    const conv = convFor_(emp, found.msg.conv);
    const m = Object.assign({}, found.msg, { att: parseJson_(sh.getRange(found.rowNum, CHAT_COLS.indexOf('Attachments') + 1).getValue(), []) });
    if (m.deleted) throw new Error('That message was deleted.');
    fn(m, conv, emp);
    m.seq = nextSeq_();
    sh.getRange(found.rowNum, 1, 1, CHAT_COLS.length).setValues([msgToRow_(m)]);
    return msgOut_(m);
  });
}

/* ── Sync ── */

/**
 * Everything new since `since` (a Seq number) in the chats the caller is in: messages, the chat list, read
 * marks, people and departments. since = 0: the first load (the last CHAT_FIRST_LOAD messages of every chat).
 */
function chatSync(token, since) {
  const emp = requireSession_(token);
  maybeCron_();
  const seq = chatSeq_();
  since = Number(since) || 0;
  if (since && since >= seq) return { seq: seq, same: true, tv: taskVer_(), meet: meetLink_() };
  const me = String(emp.ID);
  const convs = readConvs_().filter(c => c.members.indexOf(me) !== -1);
  const visible = {};
  visible[FEED_ID] = true;
  convs.forEach(c => { visible[c.id] = true; });
  const sh = chatSheet_();
  const last = sh.getLastRow();
  let msgs = [];
  if (last > 1) {
    if (since) {
      const seqs = sh.getRange(2, CHAT_COLS.indexOf('Seq') + 1, last - 1, 1).getValues();
      let first = -1;
      for (let i = 0; i < seqs.length; i++) { if (Number(seqs[i][0]) > since) { first = i; break; } }
      if (first !== -1) {
        msgs = sh.getRange(first + 2, 1, last - first - 1, CHAT_COLS.length).getValues()
          .map(msgFromRow_).filter(m => m.seq > since && visible[m.conv]);
      }
    } else {
      const per = {};
      const all = sh.getRange(2, 1, last - 1, CHAT_COLS.length).getValues();
      for (let i = all.length - 1; i >= 0; i--) {
        const conv = String(all[i][CHAT_COLS.indexOf('ConvId')]);
        if (!visible[conv]) continue;
        const m = msgFromRow_(all[i]);
        if ((per[conv] = (per[conv] || 0) + 1) <= CHAT_FIRST_LOAD || m.pinned) msgs.push(m);
      }
      msgs.reverse();
      msgs = feedForMe_(emp, msgs, all);
    }
    if (since) msgs = feedForMe_(emp, msgs, null);
  }
  const reads = {}, delivered = {};
  readAllObjects_('ChatReads').rows.forEach(r => {
    const c = String(r.ConvId);
    if (!visible[c]) return;
    const rd = Number(r.LastSeq) || 0;
    (reads[c] = reads[c] || {})[String(r.EmployeeId)] = rd;
    (delivered[c] = delivered[c] || {})[String(r.EmployeeId)] = Math.max(rd, Number(r.DeliveredSeq) || 0);
  });
  return {
    seq: seq, tv: taskVer_(), msgs: msgs.map(msgOut_), convs: convs.map(publicConv_), reads: reads, delivered: delivered,
    people: chatPeople_().map(p => ({ id: p.id, name: p.name, role: p.role, departments: p.departments, status: p.status })), depts: chatDepts_(),
    full: !since, meet: meetLink_(),
  };
}

/** The Whiteboard shows a post that made tasks (and the replies under it) only to the people who can see one of
 *  those tasks: the people it was given to, its giver and admins. Other posts are for everyone. rows: the chat
 *  sheet's rows if already read (else the last 3000 are read, only when needed, to find a reply's post). */
function feedForMe_(emp, msgs, rows) {
  if (emp.Role === 'admin') return msgs;
  if (!msgs.some(m => m.conv === FEED_ID && ((m.taskIds || []).length || m.replyTo))) return msgs;
  const byId = {};
  if (!rows) { const sh = chatSheet_(), last = sh.getLastRow(), from = Math.max(2, last - 2999); rows = last > 1 ? sh.getRange(from, 1, last - from + 1, CHAT_COLS.length).getValues() : []; }
  const ci = CHAT_COLS.indexOf('ConvId'), ii = CHAT_COLS.indexOf('ID'), ri = CHAT_COLS.indexOf('ReplyTo'), ti = CHAT_COLS.indexOf('TaskIds'), fi = CHAT_COLS.indexOf('FromId');
  rows.forEach(r => { if (String(r[ci]) === FEED_ID) byId[String(r[ii])] = { replyTo: String(r[ri] || ''), taskIds: parseJson_(r[ti], []), from: String(r[fi]) }; });
  msgs.forEach(m => { if (m.conv === FEED_ID) byId[m.id] = { replyTo: m.replyTo || '', taskIds: m.taskIds || [], from: String(m.from) }; });
  let tasks = null;
  const me = String(emp.ID), memo = {};
  const rootHidden = id => {
    if (id in memo) return memo[id];
    let r = byId[id], n = 0; while (r && r.replyTo && byId[r.replyTo] && n++ < 20) r = byId[r.replyTo];
    let hide = false;
    if (r && r.taskIds.length && r.from !== me) {
      if (!tasks) { tasks = {}; allTasks_().forEach(t => { tasks[t.id] = t; }); }
      const linked = r.taskIds.map(x => tasks[x]).filter(Boolean);
      hide = linked.length > 0 && !linked.some(t => canSeeTask_(emp, t));
    }
    return (memo[id] = hide);
  };
  return msgs.filter(m => m.conv !== FEED_ID || !rootHidden(m.id));
}

/** Older messages of one chat (before the message number cseq), 50 at a time. */
function chatOlder(token, convId, beforeCseq) {
  const emp = requireSession_(token);
  convFor_(emp, convId);
  const sh = chatSheet_();
  const last = sh.getLastRow();
  if (last < 2) return [];
  const out = [];
  const all = sh.getRange(2, 1, last - 1, CHAT_COLS.length).getValues();
  for (let i = all.length - 1; i >= 0 && out.length < 50; i--) {
    if (String(all[i][CHAT_COLS.indexOf('ConvId')]) !== String(convId)) continue;
    const m = msgFromRow_(all[i]);
    if (m.cseq < Number(beforeCseq)) out.push(m);
  }
  return feedForMe_(emp, out.reverse(), all).map(msgOut_);
}

/** Marks a chat read up to seq (others see ✓✓). */
function chatRead(token, convId, seq) {
  const emp = requireSession_(token);
  convFor_(emp, convId);
  seq = Number(seq) || 0;
  return withLock_(() => {
    const { sh, rows } = readAllObjects_('ChatReads');
    const row = rows.find(r => String(r.ConvId) === String(convId) && String(r.EmployeeId) === String(emp.ID));
    if (row && Number(row.LastSeq) >= seq) return { ok: true };
    if (row) sh.getRange(row.__row, 3).setValue(seq);
    else sh.appendRow([String(convId), String(emp.ID), seq, seq]);
    nextSeq_();
    return { ok: true };
  });
}

/** Marks messages as reached this phone (others see grey ✓✓). upto = { convId: cseq }, from one sync. */
function chatDelivered(token, upto) {
  const emp = requireSession_(token);
  const me = String(emp.ID);
  const mine = {};
  readConvs_().forEach(c => { if (c.members.indexOf(me) !== -1) mine[c.id] = true; });
  const want = {};
  Object.keys(upto || {}).slice(0, 200).forEach(id => { const n = Number(upto[id]) || 0; if (mine[id] && n > 0) want[id] = n; });
  if (!Object.keys(want).length) return { ok: true };
  return withLock_(() => {
    const { sh, rows } = readAllObjects_('ChatReads');
    const col = SCHEMAS.ChatReads.indexOf('DeliveredSeq') + 1;
    let changed = false;
    Object.keys(want).forEach(id => {
      const row = rows.find(r => String(r.ConvId) === id && String(r.EmployeeId) === me);
      if (row) {
        if (Math.max(Number(row.LastSeq) || 0, Number(row.DeliveredSeq) || 0) >= want[id]) return;
        sh.getRange(row.__row, col).setValue(want[id]);
      } else sh.appendRow([id, me, 0, want[id]]);
      changed = true;
    });
    if (changed) nextSeq_();
    return { ok: true };
  });
}

/* ── Sending ── */

function cleanMentions_(m) {
  m = m || {};
  const people = chatPeople_().map(p => p.id), depts = chatDepts_().map(d => d.id);
  const uniq = a => a.filter((x, i) => a.indexOf(x) === i);
  return {
    people: uniq((Array.isArray(m.people) ? m.people : []).map(String).filter(id => people.indexOf(id) !== -1)).slice(0, 30),
    depts: uniq((Array.isArray(m.depts) ? m.depts : []).map(String).filter(id => depts.indexOf(id) !== -1)).slice(0, 20),
  };
}

function chatFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('chat_folder');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* removed: make a new one */ } }
  const f = DriveApp.getRootFolder().createFolder('TravalBook Chat Files');
  props.setProperty('chat_folder', f.getId());
  return f;
}
/** Saves the files of a message in Drive. att = [{ kind: image|voice|file, name, mime, data (base64), thumb, dur }]. */
function saveChatFiles_(att) {
  att = (Array.isArray(att) ? att : []).slice(0, 10);
  if (!att.length) return [];
  const folder = chatFolder_();
  return att.map(a => {
    const kind = ['image', 'voice', 'file'].indexOf(a.kind) !== -1 ? a.kind : 'file';
    const name = String(a.name || (kind === 'voice' ? 'voice-note' : 'file')).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
    const mime = String(a.mime || 'application/octet-stream').slice(0, 100);
    const bytes = Utilities.base64Decode(String(a.data || '').replace(/^data:[^,]*,/, ''));
    if (!bytes.length) throw new Error('A file was empty: ' + name);
    if (bytes.length > CHAT_MAX_FILE) throw new Error(name + ' is too big (8 MB at most).');
    const file = folder.createFile(Utilities.newBlob(bytes, mime, name));
    const thumb = /^data:image\/(jpeg|png|webp);base64,/.test(String(a.thumb || '')) && String(a.thumb).length < 40000 ? String(a.thumb) : '';
    return { kind: kind, name: name, mime: mime, size: bytes.length, fileId: file.getId(), thumb: thumb, dur: Math.min(3600, Number(a.dur) || 0) };
  });
}

/** Words of a task name, for "similar task" matching. */
function simWords_(s) {
  const stop = { the: 1, and: 1, for: 1, with: 1, from: 1, this: 1, that: 1, are: 1, has: 1, have: 1, please: 1, plz: 1, pls: 1, check: 0 };
  const out = {};
  String(s || '').toLowerCase().split(/[^a-z0-9\u0900-\u097f]+/).forEach(w => { if (w.length >= 3 && !stop[w]) out[w] = 1; });
  return Object.keys(out);
}
function similarity_(a, b) {
  const A = simWords_(a), B = simWords_(b);
  if (!A.length || !B.length) return 0;
  const inter = A.filter(w => B.indexOf(w) !== -1).length;
  return Math.max(inter / (A.length + B.length - inter), 0.85 * inter / Math.min(A.length, B.length));
}

/** The task name of a post: its text without the @tags. */
function postTaskName_(text, mentions) {
  let name = String(text || '');
  const people = chatPeople_(), depts = chatDepts_();
  mentions.people.forEach(id => { const p = people.find(x => x.id === id); if (p) name = name.split('@' + p.name).join(' '); });
  mentions.depts.forEach(id => { const d = depts.find(x => x.id === id); if (d) name = name.split('@' + d.name).join(' '); });
  name = name.replace(/\s+/g, ' ').replace(/^[\s,:;-]+|[\s,:;-]+$/g, '').trim();
  return (name || String(text || '').trim() || 'Task from the whiteboard').slice(0, 500);
}
/** Which tasks a post makes: one task for all the tagged people (in a tagged department of the first, else their own), or one per department. */
function postTargets_(emp, mentions) {
  const people = chatPeople_();
  const own = safeParseArray_(emp.Departments).map(String);
  const out = [];
  if (mentions.people.length) {
    // All tagged people share ONE task, and only they can work it.
    const tagged = mentions.people.map(pid => people.find(x => x.id === pid)).filter(Boolean);
    if (tagged.length) {
      const p = tagged[0];
      const dept = mentions.depts.find(d => p.departments.indexOf(d) !== -1) || mentions.depts[0] || p.departments[0] || own[0] || (chatDepts_()[0] || {}).id;
      if (dept) out.push({ dept: dept, assignee: tagged.map(x => x.id).join(',') });
    }
  } else {
    mentions.depts.forEach(d => out.push({ dept: d, assignee: null }));
  }
  return out;
}
function allTasks_() {
  const { headers, rows } = readAllObjects_('Tasks');
  return rows.map(r => rowToTask_(headers, headers.map(h => r[h])));
}
/** Open tasks (last 30 days) in the target departments whose name is like `name`, best first. */
function similarTasks_(all, name, targets, skipIds) {
  const from = Utilities.formatDate(new Date(Date.now() - 30 * 864e5), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const depts = targets.map(t => t.dept);
  return all.filter(t => t.status !== 'complete' && t.date >= from && depts.indexOf(t.departmentId) !== -1 && (skipIds || []).indexOf(t.id) === -1)
    .map(t => ({ t: t, s: similarity_(t.name, name) })).filter(x => x.s >= 0.5)
    .sort((a, b) => b.s - a.s).slice(0, 3).map(x => x.t);
}
function taskBrief_(t) {
  return { id: t.id, name: t.name, status: t.status, assignedTo: t.assignedTo, departmentId: t.departmentId, date: t.date, deadline: t.deadline, createdBy: t.createdBy, scheduledFor: t.scheduledFor };
}
/** Appends tasks (inside withLock_). targets = [{ dept, assignee }]. Returns the new ids. */
function appendTasks_(emp, all, name, targets, opts) {
  opts = opts || {};
  const sh = getSheet_('Tasks');
  const today = todayStr_(), now = nowIso_();
  return targets.map(tg => {
    const siblings = all.filter(t => t.date === today && t.departmentId === tg.dept && t.status === 'todo');
    const task = {
      id: newId_(), departmentId: tg.dept, date: today, status: 'todo',
      sortOrder: siblings.reduce((mx, t) => Math.max(mx, t.sortOrder), 0) + 1, name: name, priority: opts.priority || null, subtasks: [],
      assignedTo: tg.assignee || null, createdBy: emp.ID, createdAt: normalizeDateStr_(now), deadline: opts.deadline || null,
      scheduledFor: '', log: [logEntry_(emp, 'created', opts.logText || 'Created from the Whiteboard / chat')],
    };
    sh.appendRow(taskToRow_(SCHEMAS.Tasks, task, now));
    taskChanged_();
    all.push(task);
    queueTaskPush_(emp, task, 'new');
    return task.id;
  });
}

/** "+ Create task" on the Tasks screen. p = { name, people: [ids] (required), deadline: 'yyyy-MM-dd' or '', priority }.
 *  The people share one task (only they work it), in the first picked person's department. */
function createTask(token, p) {
  const emp = requireSession_(token);
  p = p || {};
  const name = String(p.name || '').replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!name) throw new Error('Write what the task is.');
  const deadline = String(p.deadline || '').trim();
  if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) throw new Error('Pick a valid deadline date.');
  const priority = ['urgent', 'high', 'normal', 'low'].indexOf(p.priority) !== -1 ? p.priority : null;
  const people = chatPeople_().map(x => x.id);
  const mentions = { people: (p.people || []).map(String).filter(id => people.indexOf(id) !== -1).slice(0, 20),
    depts: p.dept && allDeptIds_().indexOf(String(p.dept)) !== -1 ? [String(p.dept)] : [] };
  if (!mentions.people.length) throw new Error('Assign the task to at least one person.');
  mentions.depts = [];
  const targets = postTargets_(emp, mentions);
  if (!targets.length) throw new Error('Assign the task to at least one person.');
  const ids = withLock_(() => appendTasks_(emp, allTasks_(), name, targets, { deadline: deadline, priority: priority, logText: 'Created on the Tasks screen' }));
  flushPush_();
  return ids;
}

/** While typing a whiteboard post: the open tasks that look like it (shown before sending). */
function chatSimilar(token, text, mentions) {
  const emp = requireSession_(token);
  mentions = cleanMentions_(mentions);
  const targets = postTargets_(emp, mentions);
  if (!targets.length) return [];
  return similarTasks_(allTasks_().filter(t => canSeeTask_(emp, t)), postTaskName_(text, mentions), targets).map(taskBrief_);
}

/**
 * Sends a message. p = { text, kind: 'msg' | 'announcement', replyTo, mentions: { people, depts },
 * att: [...], poll: { options: [..] }, cuttings: [{ sku, qty }] }.
 */
function chatSend(token, convId, p) {
  const emp = requireSession_(token);
  p = p || {};
  const conv = convFor_(emp, convId);
  const text = String(p.text || '').replace(/\r/g, '').trim().slice(0, 4000);
  const mentions = cleanMentions_(p.mentions);
  let kind = p.kind === 'announcement' ? 'announcement' : 'msg';
  if (kind === 'announcement' && (emp.Role !== 'admin' || conv.type !== 'feed')) throw new Error('Only admins can post announcements, on the whiteboard.');
  let poll = null;
  if (p.poll) {
    const options = (Array.isArray(p.poll.options) ? p.poll.options : []).map(o => String(o || '').trim().slice(0, 100)).filter(String).slice(0, 10);
    if (options.length < 2) throw new Error('A poll needs at least 2 options.');
    if (!text) throw new Error('Type the poll question.');
    poll = { options: options, votes: {} };
    kind = 'poll';
  }
  const lines = (Array.isArray(p.cuttings) ? p.cuttings : []).map(l => ({ sku: String(l.sku || '').trim(), qty: Number(l.qty) }))
    .filter(l => l.sku || l.qty).slice(0, 30);
  if (lines.length) {
    if (!publicEmployee_(emp).canCut) throw new Error('You may not send cuttings. An admin can allow it (Admin → Employees).');
    lines.forEach(l => { if (!l.sku) throw new Error('Choose the SKU.'); if (!(l.qty > 0) || l.qty % 1) throw new Error('Enter the pieces for ' + l.sku + '.'); });
  }
  if (!text && !(p.att || []).length && !lines.length) throw new Error('Type a message.');
  if (p.replyTo && !/^[\w-]{1,80}$/.test(String(p.replyTo))) throw new Error('Bad reply.');

  // Outside the lock (slow, and a failure keeps the message unsent): files, then the Cutting Room.
  const att = saveChatFiles_(p.att);
  let cuttings = [];
  if (lines.length) {
    const r = productionCall_({ action: 'addCuttings', lines: lines, by: emp.Name, note: text.slice(0, 150) });
    cuttings = (r.added || []).map(a => ({ sku: a.item, qty: a.qty, id: a.id }));
  }

  const sent = withLock_(() => {
    let taskIds = [], similar = [];
    if (conv.type === 'feed' && kind !== 'poll' && !p.replyTo && (mentions.people.length || mentions.depts.length)) {
      const targets = postTargets_(emp, mentions);
      if (targets.length) {
        const all = allTasks_();
        const name = postTaskName_(text || 'Task from the whiteboard', mentions);
        similar = similarTasks_(all, name, targets).map(t => t.id);
        taskIds = appendTasks_(emp, all, name, targets);
      }
    }
    if (conv.virtual) getSheet_('Conversations').appendRow([conv.id, 'direct', '', JSON.stringify(conv.members), String(emp.ID), nowIso_()]);
    const seq = nextSeq_();
    const m = {
      id: newId_(), conv: conv.id, seq: seq, cseq: seq, from: String(emp.ID), kind: kind, text: text, replyTo: String(p.replyTo || ''),
      mentions: mentions, att: att, taskIds: taskIds, similar: similar, cuttings: cuttings, poll: poll, reactions: {},
      pinned: kind === 'announcement', deleted: false, at: nowIso_(),
    };
    chatSheet_().appendRow(msgToRow_(m));
    // Every Whiteboard post reaches every active person's phone (lock screen too), except the sender.
    // People who were tagged already get the "New task" push for it, so they don't get a second one.
    if (conv.type === 'feed' && m.replyTo) {
      // A reply in a Whiteboard thread reaches the post's author and the others who replied in it (not everyone).
      const tasked = {}; PUSH_QUEUE_.forEach(q => q.to.forEach(id => { tasked[id] = 1; }));
      const sh = chatSheet_(), last = sh.getLastRow();
      const rows = last > 1 ? sh.getRange(Math.max(2, last - 2000), 1, last - Math.max(2, last - 2000) + 1, CHAT_COLS.length).getValues().map(msgFromRow_) : [];
      const byId = {}; rows.forEach(x => { byId[x.id] = x; });
      let root = byId[m.replyTo], n = 0; while (root && root.replyTo && byId[root.replyTo] && n++ < 20) root = byId[root.replyTo];
      const rootId = root ? root.id : m.replyTo;
      const inThread = x => { let r = x, k = 0; while (r && r.replyTo && k++ < 20) { if (r.replyTo === rootId) return true; r = byId[r.replyTo]; } return false; };
      const ids = [root ? root.from : ''].concat(rows.filter(x => x.id !== m.id && inThread(x)).map(x => x.from));
      let to = ids.map(String).filter((id, i) => id && id !== String(emp.ID) && !tasked[id] && ids.map(String).indexOf(id) === i);
      const first = String(emp.Name || 'Someone').split(' ')[0];
      // Tagging someone in a reply doesn't make a task: they just get a "mentioned you" push.
      const tagged = (mentions.people || []).map(String).filter(id => id !== String(emp.ID));
      if (tagged.length) PUSH_QUEUE_.push({ to: tagged, title: '@ ' + first + ' mentioned you on the Whiteboard', body: (text || '📎 Attachment').slice(0, 300), data: { kind: 'post', taskId: '', conv: 'post:' + rootId + ':r' } });
      tagged.forEach(id => { tasked[id] = 1; });
      if (to.length) to = to.filter(id => !tasked[id]);
      if (to.length) PUSH_QUEUE_.push({ to: to, title: '↩ ' + first + ' replied on the Whiteboard', body: (text || '📎 Attachment').slice(0, 300), data: { kind: 'post', taskId: '', conv: 'post:' + rootId + ':r' } });
    } else if (conv.type === 'feed') {
      const ann = kind === 'announcement', tasked = {};
      if (!ann) PUSH_QUEUE_.forEach(q => q.to.forEach(id => { tasked[id] = 1; }));
      // A post that made tasks is seen only by the people it was given to (they get the "New task" push), so no one else is told.
      const to = (m.taskIds || []).length ? [] : chatPeople_().map(x => x.id).filter(id => id !== String(emp.ID) && !tasked[id]);
      const first = String(emp.Name || 'Someone').split(' ')[0];
      const body = (kind === 'poll' ? '📊 Poll: ' : '') + (text || (att.length ? '📎 ' + (att[0].name || 'Attachment') : cuttings.length ? '✂ Cuttings sent' : ''));
      if (to.length) PUSH_QUEUE_.push({ to: to, title: ann ? '📢 Announcement from ' + first : '📝 ' + first + ' posted on the Whiteboard',
        body: body.slice(0, 300), data: { kind: ann ? 'announcement' : 'post', taskId: '', conv: 'post:' + m.id } });
    } else {
      // A chat message (direct or group) reaches the other people in that chat.
      const to = (conv.members || []).map(String).filter(id => id !== String(emp.ID));
      const first = String(emp.Name || 'Someone').split(' ')[0];
      const body = (kind === 'poll' ? '📊 Poll: ' : '') + (text || (att.length ? (att[0].kind === 'voice' ? '🎤 Voice note' : att[0].kind === 'image' ? '📷 Photo' : '📎 ' + (att[0].name || 'File')) : ''));
      if (to.length) PUSH_QUEUE_.push({ to: to, title: conv.type === 'group' ? '💬 ' + (conv.name || 'Group') + ': ' + first : conv.type === 'dept' ? '💬 #' + conv.name + ': ' + first : '💬 ' + first,
        body: body.slice(0, 300), data: { kind: 'chat', taskId: '', conv: String(conv.id) } });
    }
    return msgOut_(m);
  });
  flushPush_();
  return sent;
}

/* ── Changing a message ── */

function chatReact(token, msgId, emoji) {
  if (CHAT_REACTIONS.indexOf(emoji) === -1) throw new Error('Unknown reaction.');
  return updateMsg_(token, msgId, (m, conv, emp) => {
    const me = String(emp.ID);
    Object.keys(m.reactions).forEach(e => { m.reactions[e] = (m.reactions[e] || []).filter(id => id !== me || e === emoji); });
    const list = m.reactions[emoji] || [];
    m.reactions[emoji] = list.indexOf(me) !== -1 ? list.filter(id => id !== me) : list.concat([me]);
    Object.keys(m.reactions).forEach(e => { if (!m.reactions[e].length) delete m.reactions[e]; });
  });
}
function chatVote(token, msgId, option) {
  return updateMsg_(token, msgId, (m, conv, emp) => {
    if (!m.poll) throw new Error('That is not a poll.');
    option = Number(option);
    const me = String(emp.ID);
    if (m.poll.votes[me] === option) delete m.poll.votes[me];
    else if (option >= 0 && option < m.poll.options.length) m.poll.votes[me] = option;
  });
}
/** Pin / unpin: admins anywhere; in a direct chat both people. */
function chatPin(token, msgId, pinned) {
  return updateMsg_(token, msgId, (m, conv, emp) => {
    if (emp.Role !== 'admin' && conv.type !== 'direct') throw new Error('Only admins can pin here.');
    m.pinned = !!pinned;
  });
}
/** Edit: only your own message's text (shown as "edited" with the time). Tasks it made stay as they are. */
function chatEdit(token, msgId, text, mentionsIn, cutsIn) {
  text = String(text || '').replace(/\r/g, '').trim().slice(0, 4000);
  const emp = requireSession_(token);
  // SKUs added while editing (/ on the Whiteboard) go to the Cutting Room first, outside the lock, like a new post.
  const lines = (Array.isArray(cutsIn) ? cutsIn : []).map(l => ({ sku: String(l.sku || '').trim(), qty: Number(l.qty) })).filter(l => l.sku || l.qty).slice(0, 30);
  let cuttings = [];
  if (lines.length) {
    const found = findMsgRow_(chatSheet_(), msgId);
    if (!found || found.msg.from !== String(emp.ID) || found.msg.conv !== FEED_ID) throw new Error('SKUs can only be added to your own Whiteboard posts.');
    if (!publicEmployee_(emp).canCut) throw new Error('You may not send cuttings. An admin can allow it (Admin → Employees).');
    lines.forEach(l => { if (!l.sku) throw new Error('Choose the SKU.'); if (!(l.qty > 0) || l.qty % 1) throw new Error('Enter the pieces for ' + l.sku + '.'); });
    const r = productionCall_({ action: 'addCuttings', lines: lines, by: emp.Name, note: text.slice(0, 150) });
    cuttings = (r.added || []).map(a => ({ sku: a.item, qty: a.qty, id: a.id }));
  }
  const out = updateMsg_(token, msgId, (m, conv, emp) => {
    if (m.from !== String(emp.ID)) throw new Error('You can only edit your own messages.');
    if (!text && !(m.att || []).length && !cuttings.length && !(m.cuttings || []).length) throw new Error('Type the message.');
    m.text = text; m.editedAt = nowIso_();
    if (cuttings.length) m.cuttings = (m.cuttings || []).concat(cuttings);
    if (mentionsIn === undefined || mentionsIn === null) return;
    m.mentions = cleanMentions_(mentionsIn);
    if (conv.type === 'feed' && m.kind !== 'poll') m.taskIds = syncPostTasks_(emp, m);
  });
  flushPush_();
  return out;
}
/** After a Whiteboard post is edited: its tasks follow the post. The task name follows the text, a task for
 *  tagged people gets the new set of people, and a newly tagged department or person gets a task.
 *  Tasks for tags that were removed stay (they may already be worked); delete them on the Tasks screen. */
function syncPostTasks_(emp, m) {
  const targets = postTargets_(emp, m.mentions);
  const ids = (m.taskIds || []).slice();
  if (!targets.length) return ids;
  const all = allTasks_();
  const name = postTaskName_(m.text || 'Task from the whiteboard', m.mentions);
  const linked = ids.map(id => all.find(t => t.id === id)).filter(Boolean);
  const used = {}, fresh = [];
  targets.forEach(tg => {
    const t = linked.find(x => !used[x.id] && (tg.assignee ? !!x.assignedTo : (!x.assignedTo && String(x.departmentId) === tg.dept)));
    if (!t) { fresh.push(tg); return; }
    used[t.id] = 1;
    const found = findTaskRow_(t.id);
    if (!found) return;
    const before = String(t.assignedTo || '');
    const L = (type, txt) => t.log.push(logEntry_(emp, type, txt));
    if (t.name !== name) { t.name = name; L('edit', 'Renamed to “' + name + '” (post edited)'); }
    if (tg.assignee && String(t.departmentId) !== tg.dept) t.departmentId = tg.dept;
    if (tg.assignee && before !== tg.assignee) {
      t.assignedTo = tg.assignee;
      L('assign', 'Assigned to ' + assigneesOf_(t).map(resolveEmployeeName_).join(', '));
      const was = before.split(',');
      const added = assigneesOf_(t).filter(id => was.indexOf(id) === -1);
      if (added.length) queueTaskPush_(emp, Object.assign({}, t, { assignedTo: added.join(',') }), 'new');
    }
    found.sh.getRange(found.row.__row, 1, 1, found.headers.length).setValues([taskToRow_(found.headers, t, found.row.CreatedAt)]);
    taskChanged_();
  });
  return fresh.length ? ids.concat(appendTasks_(emp, all, name, fresh)) : ids;
}
/** Delete: your own message, or any message for admins. Tasks it made stay. */
function chatDelete(token, msgId) {
  return updateMsg_(token, msgId, (m, conv, emp) => {
    if (emp.Role !== 'admin' && m.from !== String(emp.ID)) throw new Error('You can only delete your own messages.');
    m.deleted = true; m.text = ''; m.poll = null; m.pinned = false;
    (m.att || []).forEach(a => { try { DriveApp.getFileById(a.fileId).setTrashed(true); } catch (e) { /* already gone */ } });
    m.att = [];
  });
}
/** "Make task" on a message: a task in that department (you must have access), for that person (optional). */
function chatMakeTask(token, msgId, deptId, assigneeId) {
  const out = updateMsg_(token, msgId, (m, conv, emp) => {
    assertDepartmentAccess_(emp, String(deptId));
    if (!chatDepts_().some(d => d.id === String(deptId))) throw new Error('Choose the department.');
    const who = assigneeId ? String(assigneeId) : null;
    if (who && !chatPeople_().some(x => x.id === who)) throw new Error('Unknown person.');
    const name = postTaskName_(m.text || (m.att[0] && m.att[0].name) || 'Task from chat', cleanMentions_(m.mentions));
    m.taskIds = (m.taskIds || []).concat(appendTasks_(emp, allTasks_(), name, [{ dept: String(deptId), assignee: who }]));
  });
  taskChanged_();
  flushPush_();
  return out;
}

/** A file of a message, for members of that chat: { name, mime, data (base64) }. */
function chatFile(token, msgId, index) {
  const emp = requireSession_(token);
  const sh = chatSheet_();
  const found = findMsgRow_(sh, msgId);
  if (!found) throw new Error('That message was not found.');
  convFor_(emp, found.msg.conv);
  const att = parseJson_(sh.getRange(found.rowNum, CHAT_COLS.indexOf('Attachments') + 1).getValue(), []);
  const a = att[Number(index) || 0];
  if (!a || found.msg.deleted) throw new Error('That file is no longer there.');
  const blob = DriveApp.getFileById(a.fileId).getBlob();
  return { name: a.name, mime: a.mime, data: Utilities.base64Encode(blob.getBytes()) };
}

/** A photo added to a task's history (e.g. when it was completed): anyone who can see the task may open it. */
function taskPhoto(token, taskId, at, index) {
  const emp = requireSession_(token);
  const found = findTaskRow_(taskId);
  if (!found) throw new Error('Task not found.');
  const t = rowToTask_(found.headers, found.headers.map(h => found.row[h]));
  if (!canSeeTask_(emp, t)) throw new Error('You do not have access to that task.');
  const e = (t.log || []).find(x => String(x.at) === String(at) && Array.isArray(x.photos));
  const a = e && e.photos[Number(index) || 0];
  if (!a) throw new Error('That photo is no longer there.');
  const blob = DriveApp.getFileById(a.fileId).getBlob();
  return { name: a.name, mime: a.mime, data: Utilities.base64Encode(blob.getBytes()) };
}

/** Short task info (name, status, who) for the tasks shown on posts and messages. */
function chatTaskBriefs(token, ids) {
  const emp = requireSession_(token);
  const want = {}, admins = adminIds_();
  (Array.isArray(ids) ? ids : []).slice(0, 300).forEach(id => { want[String(id)] = 1; });
  return allTasks_().filter(t => want[t.id]).map(t => canSeeTask_(emp, t, admins) ? taskBrief_(t) : { id: t.id, private: true });
}

/** Search in the caller's chats and the whiteboard (newest first, 50 at most). */
function chatSearch(token, q) {
  const emp = requireSession_(token);
  q = String(q || '').trim().toLowerCase();
  if (q.length < 2) return [];
  const visible = {};
  visible[FEED_ID] = true;
  readConvs_().forEach(c => { if (c.members.indexOf(String(emp.ID)) !== -1) visible[c.id] = true; });
  const sh = chatSheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  const all = sh.getRange(2, 1, last - 1, CHAT_COLS.length).getValues(), out = [];
  for (let i = all.length - 1; i >= 0 && out.length < 50; i--) {
    const m = msgFromRow_(all[i]);
    if (!visible[m.conv] || m.deleted) continue;
    if (m.text.toLowerCase().indexOf(q) !== -1 || (m.att || []).some(a => String(a.name).toLowerCase().indexOf(q) !== -1)) out.push(msgOut_(m));
  }
  return out;
}

/* ── Groups (admins) ── */

function chatSaveGroup(token, groupId, name, members) {
  const emp = requireAdmin_(token);
  name = String(name || '').trim().slice(0, 60);
  if (!name) throw new Error('Give the group a name.');
  const valid = chatPeople_().map(p => p.id);
  members = (Array.isArray(members) ? members : []).map(String).filter((id, i, a) => valid.indexOf(id) !== -1 && a.indexOf(id) === i);
  if (members.indexOf(String(emp.ID)) === -1) members.unshift(String(emp.ID));
  if (members.length < 2) throw new Error('Add at least one other person.');
  return withLock_(() => {
    const sh = getSheet_('Conversations');
    let conv;
    if (groupId) {
      conv = readConvs_().find(c => c.id === String(groupId) && c.type === 'group');
      if (!conv) throw new Error('That group was not found.');
      sh.getRange(conv.__row, 3, 1, 2).setValues([[name, JSON.stringify(members)]]);
      conv.name = name; conv.members = members;
    } else {
      conv = { id: 'g_' + newId_(), type: 'group', name: name, members: members, createdBy: String(emp.ID) };
      sh.appendRow([conv.id, 'group', name, JSON.stringify(members), String(emp.ID), nowIso_()]);
    }
    nextSeq_();
    return publicConv_(conv);
  });
}

/* ── Daily summary ── */

/** The caller's day: their tasks today by status, overdue ones, and open tasks they gave to others today. */
function dailySummary(token) {
  const emp = requireSession_(token);
  const me = String(emp.ID), today = todayStr_();
  const all = allTasks_();
  const mine = all.filter(t => assigneesOf_(t).indexOf(me) !== -1);
  const todays = mine.filter(t => t.date === today);
  const count = st => todays.filter(t => t.status === st).length;
  return {
    date: today, todo: count('todo'), scheduled: count('scheduled'), progress: count('progress'), complete: count('complete'),
    // Given to me (or my department) and still waiting for an acknowledgement, any day.
    toAck: all.filter(t => t.status === 'todo' && String(t.createdBy) !== me && canAckTask_(emp, t) && canSeeTask_(emp, t)).slice(0, 20).map(taskBrief_),
    overdue: mine.filter(t => t.status !== 'complete' && t.deadline && t.deadline < today).slice(0, 20).map(taskBrief_),
    givenOpen: all.filter(t => String(t.createdBy) === me && t.date === today && t.status !== 'complete' && t.assignedTo && assigneesOf_(t).indexOf(me) === -1).length,
  };
}

/* ── Production app (Cutting Room) ── */

function productionCall_(body) {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty('PROD_URL'), secret = props.getProperty('PROD_SECRET');
  if (!url || !secret) throw new Error('The Production app is not connected yet (Admin → Production app).');
  const res = UrlFetchApp.fetch(url, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, followRedirects: true,
    payload: JSON.stringify(Object.assign({ dt: 1, secret: secret }, body)),
  });
  let out;
  try { out = JSON.parse(res.getContentText()); } catch (e) { throw new Error('The Production app did not answer (HTTP ' + res.getResponseCode() + ').'); }
  if (!out || !out.ok) throw new Error('Production app: ' + ((out && out.error) || 'no answer'));
  return out.result || {};
}
/** SKUs for "/" on the whiteboard (from the Production app, cached 10 minutes). */
function chatSkus(token) {
  const emp = requireSession_(token);
  if (!publicEmployee_(emp).canCut) return [];
  const cache = CacheService.getScriptCache();
  const hit = cache.get('prod_skus');
  if (hit) return JSON.parse(hit);
  const skus = (productionCall_({ action: 'skus' }).skus || []).map(String);
  try { cache.put('prod_skus', JSON.stringify(skus), 600); } catch (e) { /* too big */ }
  return skus;
}
/* ── Settings PIN ──
   Admin → Production app and Push notifications open only after this PIN. It is kept hashed in Script Properties
   (SETTINGS_PIN). Forgot it: in the Apps Script editor, Project settings → Script properties, delete SETTINGS_PIN,
   then set a new one in the app. An unlock lasts while Admin settings stays open (at most 15 minutes). */
function pinKey_(token) { return 'pinok_' + String(token).slice(0, 200); }
function requireSettingsPin_(token) {
  const emp = requireAdmin_(token);
  if (!CacheService.getScriptCache().get(pinKey_(token))) throw new Error('Enter the settings PIN first.');
  return emp;
}
function settingsPinStatus(token) {
  requireAdmin_(token);
  return { set: !!PropertiesService.getScriptProperties().getProperty('SETTINGS_PIN'), unlocked: !!CacheService.getScriptCache().get(pinKey_(token)) };
}
function pinMatches_(pin) {
  const saved = PropertiesService.getScriptProperties().getProperty('SETTINGS_PIN') || '';
  const i = saved.indexOf(':');
  return i > 0 && hashPassword_(String(pin || ''), saved.slice(0, i)) === saved.slice(i + 1);
}
function unlockSettings(token, pin) {
  requireAdmin_(token);
  const cache = CacheService.getScriptCache(), triesKey = 'pintries_' + String(token).slice(0, 200);
  const tries = Number(cache.get(triesKey)) || 0;
  if (tries >= 5) throw new Error('Too many wrong PINs. Try again in 15 minutes.');
  if (!pinMatches_(pin)) { cache.put(triesKey, String(tries + 1), 900); throw new Error('Wrong PIN.' + (tries + 1 >= 5 ? ' Locked for 15 minutes.' : '')); }
  cache.remove(triesKey);
  cache.put(pinKey_(token), '1', 900);
  return settingsPinStatus(token);
}
/** First time: any admin sets it (oldPin ignored). After that the current PIN is needed to change it. */
function setSettingsPin(token, oldPin, newPin) {
  requireAdmin_(token);
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('SETTINGS_PIN') && !pinMatches_(oldPin)) throw new Error('The current PIN is wrong.');
  if (!/^\d{4,8}$/.test(String(newPin || ''))) throw new Error('The PIN must be 4 to 8 digits.');
  const salt = newId_();
  props.setProperty('SETTINGS_PIN', salt + ':' + hashPassword_(String(newPin), salt));
  CacheService.getScriptCache().put(pinKey_(token), '1', 900);
  return settingsPinStatus(token);
}
function lockSettings(token) {
  CacheService.getScriptCache().remove(pinKey_(token));
  return true;
}

function getProductionLink(token) {
  requireSettingsPin_(token);
  const props = PropertiesService.getScriptProperties();
  return { url: props.getProperty('PROD_URL') || '', connected: !!(props.getProperty('PROD_URL') && props.getProperty('PROD_SECRET')) };
}
/** Connects the Production app: its web-app link (/exec) and the same secret as its Settings → Daily Task Secret. */
function setProductionLink(token, url, secret) {
  requireSettingsPin_(token);
  url = String(url || '').trim();
  const props = PropertiesService.getScriptProperties();
  if (!url) { props.deleteProperty('PROD_URL'); props.deleteProperty('PROD_SECRET'); return getProductionLink(token); }
  if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) throw new Error('Paste the Production app\'s web-app link (https://script.google.com/…/exec).');
  secret = String(secret || '').trim() || props.getProperty('PROD_SECRET') || '';
  if (secret.length < 12) throw new Error('Enter the secret (at least 12 characters).');
  const before = { url: props.getProperty('PROD_URL'), secret: props.getProperty('PROD_SECRET') };
  props.setProperties({ PROD_URL: url, PROD_SECRET: secret });
  try { productionCall_({ action: 'skus' }); }
  catch (e) {
    if (before.url) props.setProperties({ PROD_URL: before.url, PROD_SECRET: before.secret || '' }); else { props.deleteProperty('PROD_URL'); props.deleteProperty('PROD_SECRET'); }
    throw e;
  }
  CacheService.getScriptCache().remove('prod_skus');
  return getProductionLink(token);
}

/* ── Push notifications (Firebase Cloud Messaging) ──
 * Admin → Push notifications takes two files from the Firebase console:
 *   - google-services.json (Project settings → Your apps → the Android app com.travalate.dailytask): what the
 *     phone needs to sign up for pushes. Kept in Script Properties (PUSH_CLIENT) and handed to logged-in phones.
 *   - the service-account key (Project settings → Service accounts → Generate new private key): lets this script
 *     send pushes. Kept only in Script Properties (PUSH_SA), never sent to anyone.
 * The phone registers its push ID with registerDevice; events below are queued during a change and sent after the
 * lock is released, so a slow or failing push never holds up or breaks the change itself. */
const PUSH_APP_ID = 'com.travalate.dailytask';
let PUSH_QUEUE_ = [];

function pushConfig(token) {
  requireSession_(token);
  const c = PropertiesService.getScriptProperties().getProperty('PUSH_CLIENT');
  return c ? JSON.parse(c) : null;
}
/** iPhone / browser version (GitHub Pages): the Firebase web-app settings and the Web Push key, or null. */
function webPushConfig(token) {
  requireSession_(token);
  const w = PropertiesService.getScriptProperties().getProperty('PUSH_WEB');
  return w ? JSON.parse(w) : null;
}
const PAGES_URL = 'https://travalateapp.github.io/shipment-scanner/dailytask/';
/** The link to open on an iPhone (and add to the Home Screen): the hosted page with this web app's deployment ID. */
function iphoneLink_() {
  try {
    const m = /\/macros\/s\/([A-Za-z0-9_-]+)\//.exec(ScriptApp.getService().getUrl() || '');
    return m ? PAGES_URL + '?id=' + m[1] : '';
  } catch (e) { return ''; }
}
function registerDevice(token, fcmToken) {
  const emp = requireSession_(token);
  fcmToken = String(fcmToken || '').trim();
  if (!fcmToken || fcmToken.length > 4096) throw new Error('Bad push ID.');
  return withLock_(() => {
    const { sh, rows } = readAllObjects_('Devices');
    const mine = rows.filter(r => String(r.Token) === fcmToken);
    if (mine.length === 1 && String(mine[0].EmployeeId) === String(emp.ID)) {
      sh.getRange(mine[0].__row, 3).setValue(nowIso_());
      return { ok: true };
    }
    // One phone = one person: the newest login on a phone gets its pushes.
    mine.map(r => r.__row).sort((a, b) => b - a).forEach(r => sh.deleteRow(r));
    sh.appendRow([String(emp.ID), fcmToken, nowIso_()]);
    return { ok: true };
  });
}
function unregisterDevice(token, fcmToken) {
  fcmToken = String(fcmToken || '').trim();
  if (!fcmToken) return { ok: true };
  try { requireSession_(token); } catch (e) { /* logging out with an old login still removes the phone */ }
  return withLock_(() => { removeDevices_([fcmToken]); return { ok: true }; });
}
function removeDevices_(tokens) {
  if (!tokens.length) return;
  const { sh, rows } = readAllObjects_('Devices');
  rows.filter(r => tokens.indexOf(String(r.Token)) !== -1).map(r => r.__row).sort((a, b) => b - a).forEach(r => sh.deleteRow(r));
}

function getPushSettings(token) {
  requireSettingsPin_(token);
  const props = PropertiesService.getScriptProperties();
  const client = props.getProperty('PUSH_CLIENT'), sa = props.getProperty('PUSH_SA');
  const { rows } = readAllObjects_('Devices');
  return {
    client: !!client, server: !!sa, web: !!props.getProperty('PUSH_WEB'), iphoneLink: iphoneLink_(), project: client ? JSON.parse(client).projectId : (sa ? JSON.parse(sa).project_id : ''),
    phones: rows.length, people: Object.keys(rows.reduce((o, r) => (o[r.EmployeeId] = 1, o), {})).length,
  };
}
/** Saves either or both Firebase files (their text). Empty = keep what is saved; clear = remove both. */
function savePushSettings(token, googleServicesText, serviceAccountText, clear, webConfigText, vapidKey) {
  requireSettingsPin_(token);
  const props = PropertiesService.getScriptProperties();
  if (clear) { props.deleteProperty('PUSH_CLIENT'); props.deleteProperty('PUSH_SA'); props.deleteProperty('PUSH_WEB'); CacheService.getScriptCache().remove('push_at'); return getPushSettings(token); }
  const parse = (txt, what) => { try { return JSON.parse(txt); } catch (e) { throw new Error('That is not the ' + what + ' file (it must be a .json file).'); } };
  if (String(googleServicesText || '').trim()) {
    const g = parse(googleServicesText, 'google-services.json');
    const pi = g.project_info || {};
    const cl = (g.client || []).find(c => c.client_info && c.client_info.android_client_info && c.client_info.android_client_info.package_name === PUSH_APP_ID);
    if (!pi.project_id || !pi.project_number) throw new Error('That is not a google-services.json file from Firebase.');
    if (!cl) throw new Error('This google-services.json has no Android app "' + PUSH_APP_ID + '". In Firebase, add an Android app with exactly that package name, then download the file again.');
    const key = ((cl.api_key || [])[0] || {}).current_key;
    if (!key || !cl.client_info.mobilesdk_app_id) throw new Error('This google-services.json is missing its keys — download it again from Firebase.');
    props.setProperty('PUSH_CLIENT', JSON.stringify({ apiKey: key, appId: cl.client_info.mobilesdk_app_id, projectId: pi.project_id, senderId: String(pi.project_number) }));
  }
  if (String(serviceAccountText || '').trim()) {
    const a = parse(serviceAccountText, 'service-account key');
    if (a.type !== 'service_account' || !a.private_key || !a.client_email || !a.project_id) throw new Error('That is not a service-account key. In Firebase: Project settings → Service accounts → Generate new private key.');
    props.setProperty('PUSH_SA', JSON.stringify({ project_id: a.project_id, client_email: a.client_email, private_key: a.private_key }));
    CacheService.getScriptCache().remove('push_at');
    pushAccessToken_(); // fails here, with a clear message, if the key does not work
  }
  // iPhone / browser: Firebase → Project settings → Your apps → Web app (the firebaseConfig = { … } it shows),
  // and Project settings → Cloud Messaging → Web Push certificates → the key pair.
  if (String(webConfigText || '').trim() || String(vapidKey || '').trim()) {
    const old = JSON.parse(props.getProperty('PUSH_WEB') || '{}');
    let cfg = old.config || null;
    if (String(webConfigText || '').trim()) {
      const txt = String(webConfigText), pick = k => { const m = new RegExp('["\']?' + k + '["\']?\\s*:\\s*["\']([^"\']+)["\']').exec(txt); return m ? m[1] : ''; };
      cfg = { apiKey: pick('apiKey'), authDomain: pick('authDomain'), projectId: pick('projectId'), storageBucket: pick('storageBucket'), messagingSenderId: pick('messagingSenderId'), appId: pick('appId') };
      if (!cfg.apiKey || !cfg.projectId || !cfg.messagingSenderId || !/:web:/.test(cfg.appId)) throw new Error('Paste the whole firebaseConfig = { … } of a Firebase *Web* app (its appId contains ":web:").');
    }
    const key = String(vapidKey || '').trim() || old.vapidKey || '';
    if (key && !/^[A-Za-z0-9_-]{80,100}$/.test(key)) throw new Error('The Web Push key should be the long "Key pair" text from Cloud Messaging → Web Push certificates.');
    props.setProperty('PUSH_WEB', JSON.stringify({ config: cfg, vapidKey: key }));
  }
  const w = JSON.parse(props.getProperty('PUSH_WEB') || 'null');
  const c = props.getProperty('PUSH_CLIENT'), sa = props.getProperty('PUSH_SA');
  if (w && w.config && sa && w.config.projectId !== JSON.parse(sa).project_id) throw new Error('The web-app settings are from a different Firebase project (' + w.config.projectId + ') than the service-account key (' + JSON.parse(sa).project_id + ').');
  if (c && sa && JSON.parse(c).projectId !== JSON.parse(sa).project_id) throw new Error('The two files are from different Firebase projects (' + JSON.parse(c).projectId + ' and ' + JSON.parse(sa).project_id + '). Use files from the same project.');
  return getPushSettings(token);
}
function testPush(token) {
  const emp = requireSettingsPin_(token);
  const res = pushNow_([String(emp.ID)], '🔔 Test notification', 'Push notifications work on this phone.', { kind: 'test' });
  if (!res.phones) throw new Error('Your account has no phone signed up for pushes yet. Open the TravalBook Android app (newest version), allow notifications, then try again.');
  return res;
}

/** An OAuth access token for FCM, made from the service-account key (cached ~50 minutes). */
function pushAccessToken_() {
  const cache = CacheService.getScriptCache();
  const hit = cache.get('push_at');
  if (hit) return hit;
  const sa = JSON.parse(PropertiesService.getScriptProperties().getProperty('PUSH_SA') || 'null');
  if (!sa) throw new Error('Push notifications are not set up (Admin → Push notifications).');
  const b64 = x => Utilities.base64EncodeWebSafe(x).replace(/=+$/, '');
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const sig = b64(Utilities.computeRsaSha256Signature(head + '.' + claim, sa.private_key));
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: head + '.' + claim + '.' + sig },
  });
  const out = JSON.parse(res.getContentText() || '{}');
  if (!out.access_token) throw new Error('Google refused the service-account key (' + (out.error_description || out.error || res.getResponseCode()) + '). Generate a new key in Firebase and upload it again.');
  cache.put('push_at', out.access_token, 3000);
  return out.access_token;
}

/** Queues a push for a change to task t by emp (sent by flushPush_ after the lock). */
function queueTaskPush_(emp, t, action, text) {
  try {
    const who = String(emp.Name || 'Someone').split(' ')[0];
    const name = String(t.name || 'Task').slice(0, 120);
    const deptPeople = () => chatPeople_().filter(p => p.departments.indexOf(String(t.departmentId)) !== -1).map(p => p.id);
    const workers = () => t.assignedTo ? assigneesOf_(t) : deptPeople();
    let to = [], title = '', body = name;
    if (action === 'new') { to = workers(); title = '📋 New task from ' + who; }
    else if (action === 'comment') {
      // People @tagged in this comment get their own "mentioned you" push; the rest the usual one.
      const last = (t.log || []).filter(e => e.type === 'comment').slice(-1)[0] || {};
      const tagged = (last.tags || []).map(String).concat(chatPeople_().filter(p => (last.tagDepts || []).some(d => p.departments.indexOf(String(d)) !== -1)).map(p => p.id));
      const meId = String(emp.ID), tg = tagged.filter((id, i) => id !== meId && tagged.indexOf(id) === i);
      if (tg.length) PUSH_QUEUE_.push({ to: tg, title: '💬 ' + who + ' mentioned you in a comment', body: (name + ': ' + text).slice(0, 300), data: { kind: 'comment', taskId: String(t.id) } });
      to = [String(t.createdBy)].concat(workers(), (t.log || []).filter(e => e.type === 'comment').map(e => String(e.by))).filter(id => tg.indexOf(String(id)) === -1);
      title = '💬 ' + who + ' commented'; body = name + ': ' + text;
    } else {
      const titles = { ack: '✓ ' + who + ' acknowledged', schedule: '🕒 ' + who + ' scheduled', start: '▶ ' + who + ' started',
        note: '📝 ' + who + ' added progress', complete: '✔ ' + who + ' completed', reopen: '↺ ' + who + ' reopened' };
      title = titles[action]; if (!title) return;
      to = [String(t.createdBy)].concat(assigneesOf_(t));
      if (action === 'note' && text) body = name + ': ' + text;
      if (action === 'schedule' && t.scheduledFor) body = name + ' — ' + String(t.scheduledFor).replace('T', ' ');
    }
    const me = String(emp.ID), seen = {};
    to = to.filter(id => id && id !== me && !seen[id] && (seen[id] = 1));
    if (to.length) PUSH_QUEUE_.push({ to: to, title: title, body: body.slice(0, 300), data: { kind: action, taskId: String(t.id) } });
  } catch (e) { /* a push is never worth failing the change for */ }
}
function flushPush_() {
  const q = PUSH_QUEUE_; PUSH_QUEUE_ = [];
  q.forEach(p => { try { pushNow_(p.to, p.title, p.body, p.data); } catch (e) { console.warn('push: ' + e.message); } });
}
/** Sends one notification to every phone of these people. Returns { phones, sent }. */
function pushNow_(empIds, title, body, data) {
  const props = PropertiesService.getScriptProperties();
  const sa = props.getProperty('PUSH_SA');
  if (!sa || !empIds.length) return { phones: 0, sent: 0 };
  const devices = readAllObjects_('Devices').rows.filter(r => empIds.indexOf(String(r.EmployeeId)) !== -1 && r.Token);
  if (!devices.length) return { phones: 0, sent: 0 };
  const at = pushAccessToken_(), project = JSON.parse(sa).project_id;
  const msg = Object.assign({}, data || {}, { title: String(title), body: String(body || '') });
  Object.keys(msg).forEach(k => { msg[k] = String(msg[k]); });
  const reqs = devices.map(d => ({
    url: 'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(project) + '/messages:send',
    method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { Authorization: 'Bearer ' + at },
    // Data only, high priority: the app shows it itself, also when it is closed and the phone is locked.
    payload: JSON.stringify({ message: { token: String(d.Token), data: msg, android: { priority: 'HIGH', ttl: '86400s' },
      webpush: { headers: { Urgency: 'high', TTL: '86400' } } } }),
  }));
  const res = UrlFetchApp.fetchAll(reqs);
  const dead = [];
  let sent = 0;
  res.forEach((r, i) => {
    const code = r.getResponseCode();
    if (code === 200) { sent++; return; }
    const txt = r.getContentText();
    if (code === 404 || /UNREGISTERED|registration-token-not-registered/.test(txt)) dead.push(String(devices[i].Token));
    else console.warn('push ' + code + ': ' + txt.slice(0, 300));
  });
  if (dead.length) { try { withLock_(() => removeDevices_(dead)); } catch (e) { /* next time */ } }
  return { phones: devices.length, sent: sent };
}

/* ── Status (On leave, In meeting, …) ── */
const STATUS_KINDS = { leave: '🌴 On leave', meeting: '📅 In meeting', warehouse: '🏭 At warehouse', field: '🚚 Out on field',
  lunch: '🍽 At lunch', busy: '⛔ Busy', wfh: '🏠 Working from home', sick: '🤒 Off sick' };
/** The stored status, or null when there is none or its end time has passed. */
function liveStatus_(cell) {
  const st = parseJson_(cell, null);
  if (!st || !st.label) return null;
  if (st.until && new Date(st.until).getTime() < Date.now()) return null;
  return { kind: String(st.kind || ''), label: String(st.label), until: String(st.until || '') };
}
/** kind = one of STATUS_KINDS, 'custom' (with text) or '' to clear. until = ISO time, or '' for no end. */
function setMyStatus(token, kind, text, until) {
  const emp = requireSession_(token);
  kind = String(kind || '');
  let label = '';
  if (kind === 'custom') label = '💬 ' + String(text || '').trim().slice(0, 40);
  else if (STATUS_KINDS[kind]) label = STATUS_KINDS[kind];
  else if (kind) throw new Error('Unknown status.');
  if (kind === 'custom' && label.length < 4) throw new Error('Type your status.');
  until = until && !isNaN(new Date(until)) ? new Date(until).toISOString() : '';
  return withLock_(() => {
    const { sh, headers, rows } = readAllObjects_('Employees');
    const row = rows.find(r => String(r.ID) === String(emp.ID));
    if (!row) throw new Error('Account not found.');
    const st = label ? { kind: kind, label: label, until: until, at: nowIso_() } : null;
    sh.getRange(row.__row, headers.indexOf('Status') + 1).setValue(st ? JSON.stringify(st) : '');
    CacheService.getScriptCache().remove('chat_people');
    nextSeq_(); // phones pick the new status up on their next sync
    return st ? liveStatus_(JSON.stringify(st)) : null;
  });
}

/* ── Remind me ── */
/** ref = 'task:<id>' or a chat id ('feed', 'g_…', 'dm_…', 'dept_…'); tapping the push opens it. */
function remindMe(token, at, text, ref) {
  const emp = requireSession_(token);
  const when = new Date(at);
  if (isNaN(when)) throw new Error('Choose when.');
  if (when.getTime() < Date.now() - 60000) throw new Error('That time has passed.');
  if (when.getTime() > Date.now() + 366 * 864e5) throw new Error('Choose a time within a year.');
  ref = /^(task:[\w-]{1,80}|feed|[gd]m?_[\w-]{1,120}|dept_[\w-]{1,80})$/.test(String(ref || '')) ? String(ref) : '';
  text = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Reminder';
  const r = { id: newId_(), at: when.toISOString(), text: text, ref: ref };
  getSheet_('Reminders').appendRow([r.id, String(emp.ID), r.at, /^[=+]/.test(text) ? "'" + text : text, ref, nowIso_(), false]);
  return r;
}
function myReminders(token) {
  const emp = requireSession_(token);
  return readAllObjects_('Reminders').rows.filter(r => String(r.EmployeeId) === String(emp.ID) && !boolCell_(r.Done))
    .map(r => ({ id: String(r.ID), at: String(r.At instanceof Date ? r.At.toISOString() : r.At), text: String(r.Text), ref: String(r.Ref || '') }))
    .sort((a, b) => a.at.localeCompare(b.at));
}
function cancelReminder(token, id) {
  const emp = requireSession_(token);
  return withLock_(() => {
    const { sh, headers, rows } = readAllObjects_('Reminders');
    const r = rows.find(x => String(x.ID) === String(id) && String(x.EmployeeId) === String(emp.ID));
    if (r) sh.getRange(r.__row, headers.indexOf('Done') + 1).setValue(true);
    return myReminders(token);
  });
}

/* ── Timed jobs: reminders and the morning digest ──
   Run from the phones' regular sync (at most once a minute, whoever has the app open). For exact timing even when
   nobody has the app open, the script owner can add a time trigger in the Apps Script editor:
   Triggers → Add trigger → cronTick → Time-driven → every 5 minutes. */
const DIGEST_HOUR = 9; // the morning digest goes out from 9:00 (script time zone)
function maybeCron_() {
  try {
    const cache = CacheService.getScriptCache();
    if (cache.get('cron_at')) return;
    cache.put('cron_at', '1', 60);
    cronTick();
  } catch (e) { /* never break a sync */ }
}
function cronTick() {
  // One run at a time (a cache flag, not the write lock, so creating tasks and sending messages never wait for it).
  const cache = CacheService.getScriptCache();
  if (cache.get('cron_run')) return;
  cache.put('cron_run', '1', 120);
  try {
    const lock = LockService.getScriptLock(); // only reminders change sheet rows: keep that part short and locked
    if (lock.tryLock(5000)) { try { sendDueReminders_(); } finally { lock.releaseLock(); } }
    sendDigestIfDue_();
    sendAckNags_();
  } finally { cache.remove('cron_run'); }
  flushPush_();
}
function sendDueReminders_() {
  const sh = getSheet_('Reminders');
  if (sh.getLastRow() < 2) return;
  const { headers, rows } = readAllObjects_('Reminders');
  const now = Date.now(), doneCol = headers.indexOf('Done') + 1;
  rows.forEach(r => {
    if (boolCell_(r.Done) || new Date(r.At).getTime() > now) return;
    const ref = String(r.Ref || ''), task = /^task:/.test(ref) ? ref.slice(5) : '';
    PUSH_QUEUE_.push({ to: [String(r.EmployeeId)], title: '⏰ Reminder', body: String(r.Text).slice(0, 300),
      data: { kind: 'reminder', taskId: task, conv: task ? '' : ref } });
    sh.getRange(r.__row, doneCol).setValue(true);
  });
}
function sendDigestIfDue_() {
  const tz = Session.getScriptTimeZone(), now = new Date();
  if (Number(Utilities.formatDate(now, tz, 'H')) < DIGEST_HOUR) return;
  const today = Utilities.formatDate(now, tz, 'yyyy-MM-dd'), props = PropertiesService.getScriptProperties();
  if (props.getProperty('digest_day') === today) return;
  props.setProperty('digest_day', today);
  const devices = {}; readAllObjects_('Devices').rows.forEach(d => { devices[String(d.EmployeeId)] = 1; });
  const people = chatPeople_().filter(p => devices[p.id]);
  if (!people.length) return;
  const all = allTasks_().filter(t => t.status !== 'complete');
  people.forEach(p => {
    // Tasks this person works: tagged to them, or to their department with no one tagged.
    const mine = all.filter(t => { const a = assigneesOf_(t); return a.length ? a.indexOf(p.id) !== -1 : p.departments.indexOf(String(t.departmentId)) !== -1; });
    const toAck = mine.filter(t => t.status === 'todo' && (assigneesOf_(t).indexOf(p.id) !== -1 || p.role !== 'admin')).length;
    const overdue = mine.filter(t => t.deadline && t.deadline < today).length;
    const schedToday = mine.filter(t => t.status === 'scheduled' && String(t.scheduledFor).slice(0, 10) === today).length;
    if (!mine.length) return;
    const parts = [mine.length + ' open'];
    if (toAck) parts.push(toAck + ' to acknowledge');
    if (schedToday) parts.push(schedToday + ' scheduled today');
    if (overdue) parts.push(overdue + ' overdue');
    PUSH_QUEUE_.push({ to: [p.id], title: '☀ Good morning, ' + p.name.split(' ')[0], body: 'Your tasks: ' + parts.join(' · '), data: { kind: 'digest', taskId: '' } });
  });
}

/** Every 3 hours a task is still waiting for acknowledgement, the people who must acknowledge it get a push
 *  (8 am to 9 pm only). One push per person per round, listing their waiting tasks. */
const ACK_NAG_MS = 3 * 3600e3;
function sendAckNags_() {
  const tz = Session.getScriptTimeZone(), now = Date.now(), h = Number(Utilities.formatDate(new Date(), tz, 'H'));
  if (h < 8 || h >= 21) return;
  const props = PropertiesService.getScriptProperties();
  if (now - Number(props.getProperty('acknag_check') || 0) < 10 * 60e3) return; // look at most every 10 minutes
  props.setProperty('acknag_check', String(now));
  const sent = parseJson_(props.getProperty('acknag_sent'), {});
  const waiting = allTasks_().filter(t => t.status === 'todo');
  const keep = {};
  waiting.forEach(t => { if (sent[t.id]) keep[t.id] = sent[t.id]; });
  // A task's clock starts when this first sees it waiting (CreatedAt holds only the date).
  const due = waiting.filter(t => {
    if (!keep[t.id]) { keep[t.id] = now; return false; }
    return now - Number(keep[t.id]) >= ACK_NAG_MS;
  });
  if (!due.length) { props.setProperty('acknag_sent', JSON.stringify(keep)); return; }
  const devices = {}; readAllObjects_('Devices').rows.forEach(d => { devices[String(d.EmployeeId)] = 1; });
  const per = {};
  chatPeople_().filter(p => devices[p.id]).forEach(p => {
    const emp = { ID: p.id, Role: p.role, Departments: JSON.stringify(p.departments || []) };
    due.forEach(t => { if (canAckTask_(emp, t)) (per[p.id] = per[p.id] || []).push(t); });
  });
  Object.keys(per).forEach(id => {
    const list = per[id];
    PUSH_QUEUE_.push({ to: [id], title: '⏳ ' + (list.length === 1 ? 'A task is' : list.length + ' tasks are') + ' waiting for your acknowledgement',
      body: list.slice(0, 5).map(t => '• ' + t.name).join('\n').slice(0, 300), data: { kind: 'acknag', taskId: list.length === 1 ? String(list[0].id) : '' } });
  });
  due.forEach(t => { keep[t.id] = now; });
  props.setProperty('acknag_sent', JSON.stringify(keep));
}

/** Run once in the Apps Script editor after this update (Run ▶ authorizeOnce) to allow Drive files and the Production link. */
function authorizeOnce() {
  DriveApp.getRootFolder();
  UrlFetchApp.getRequest('https://script.google.com/');
  MailApp.getRemainingDailyQuota(); // forgot-password codes are emailed
  Logger.log('Authorized.');
}

/** Everything the app needs to start, in one call: first-run check, the login, departments and people. */
function appStart(token) {
  if (needsBootstrap()) return { needsBootstrap: true };
  if (!token) return {};
  let emp;
  try { emp = requireSession_(token); } catch (e) { if (e.message === MAINT_MSG) throw e; return {}; }
  return { employee: publicEmployee_(emp), departments: listDepartments(token), taggable: listTaggableEmployees(token), meet: meetLink_() };
}

/* ── "Join Meet": one Google Meet (or other https) link everyone sees on every screen; anyone signed in may set it. ── */
function meetLink_() {
  const cache = CacheService.getScriptCache();
  let v = cache.get('meet_link');
  if (v === null) { v = PropertiesService.getScriptProperties().getProperty('meet_link') || ''; cache.put('meet_link', v, 600); }
  return v;
}
function setMeetLink(token, url) {
  requireSession_(token);
  url = String(url || '').trim();
  if (url && !/^https:\/\/[^\s<>"']{4,500}$/.test(url)) throw new Error('Paste a full link that starts with https:// (e.g. https://meet.google.com/abc-defg-hij).');
  PropertiesService.getScriptProperties().setProperty('meet_link', url);
  CacheService.getScriptCache().put('meet_link', url, 600);
  return url;
}

/* ── The Tasks tab: every open task this person can see (any date) plus those completed in the last 45 days. ── */
function taskBoard(token) {
  const emp = requireSession_(token);
  const from = Utilities.formatDate(new Date(Date.now() - 45 * 864e5), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const admins = adminIds_();
  const recent = t => String(t.date) >= from || String(((t.log || []).slice(-1)[0] || {}).at || '').slice(0, 10) >= from;
  return allTasks_().filter(t => (t.status !== 'complete' || recent(t)) && canSeeTask_(emp, t, admins));
}

/* ════════════════════════════════════════════
   doPost — JSON API for the Android app
   ------------------------------------------------------------
   google.script.run only works inside this project's own page. The
   Android app carries Index.html inside the APK, so the page instead
   POSTs {fn, args, rid} here (see the google.script.run stand-in at the
   top of Index.html). Only the functions listed below can be called, and
   each one still checks the login token itself. A retried request (same
   rid) gets the first answer back, so nothing is saved twice on a bad
   connection. Needs the Web App deployed with access "Anyone".
══════════════════════════════════════════════ */

const API_FUNCTIONS = {
  maintStatus, maintImage, setMaintenance, setMaintenanceImage, needsBootstrap, bootstrapFirstAdmin, login, logout, validateSession,
  listDepartments, listAllDepartmentsForAdmin, createDepartment, renameDepartment,
  listEmployees, addEmployee, updateEmployee, setEmployeePassword, changeOwnPassword, listTaggableEmployees,
  getTasksForDate, searchTasks, createTask, taskBoard, setMeetLink, saveTask, taskAction, reorderTasks, deleteTask, getTaskCountsForMonth,
  requestPasswordReset, resetPasswordWithCode,
  appStart, chatSync, chatOlder, chatRead, chatSend, chatSimilar, chatReact, chatVote, chatPin, chatDelete, chatMakeTask,
  chatFile, chatTaskBriefs, chatSearch, chatSaveGroup, dailySummary, chatSkus, getProductionLink, setProductionLink,
  pushConfig, webPushConfig, registerDevice, unregisterDevice, getPushSettings, savePushSettings, testPush,
  settingsPinStatus, unlockSettings, setSettingsPin, lockSettings,
  chatEdit, chatDelivered, taskPhoto, setMyStatus, remindMe, myReminders, cancelReminder,
};

const READ_ONLY_FNS_ = { taskBoard: 1, searchTasks: 1, taskPhoto: 1, chatSync: 1, chatOlder: 1, chatTaskBriefs: 1, chatSearch: 1, chatSimilar: 1, chatSkus: 1, getTasksForDate: 1,
  getTaskCountsForMonth: 1, dailySummary: 1, appStart: 1, listDepartments: 1, listTaggableEmployees: 1, listEmployees: 1,
  listAllDepartmentsForAdmin: 1, validateSession: 1, pushConfig: 1, webPushConfig: 1, getPushSettings: 1, getProductionLink: 1, settingsPinStatus: 1, myReminders: 1 };

function doPost(e) {
  let json, rid = '';
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    rid = /^[\w-]{8,64}$/.test(String(req.rid || '')) ? 'rid_' + req.rid : '';
    if (READ_ONLY_FNS_[req.fn]) rid = ''; // reads are safe to repeat: skip the retry cache (saves two cache calls per poll)
    const done = rid ? CacheService.getScriptCache().get(rid) : null;
    if (done) return ContentService.createTextOutput(done).setMimeType(ContentService.MimeType.JSON);
    const fn = Object.prototype.hasOwnProperty.call(API_FUNCTIONS, req.fn) ? API_FUNCTIONS[req.fn] : null;
    if (!fn) throw new Error('Unknown action.');
    const result = fn.apply(null, Array.isArray(req.args) ? req.args : []);
    json = JSON.stringify({ ok: true, result: result === undefined ? null : result });
  } catch (err) {
    json = JSON.stringify({ ok: false, error: String((err && err.message) || err) });
  }
  if (rid && json.length < 95000) {
    try { CacheService.getScriptCache().put(rid, json, 600); } catch (err) { /* ignore */ }
  }
  return ContentService.createTextOutput(json).setMimeType(ContentService.MimeType.JSON);
}

function emergencyResetMyPassword() {
  const email = 'pramiltravalate@gmail.com';
  const newPassword = 'XXXX'; // type a new password here only when you need to run this, then delete it again

  const { sh, headers, rows } = readAllObjects_('Employees');
  const emp = rows.find(r => String(r.Email).trim().toLowerCase() === email.trim().toLowerCase());
  if (!emp) { Logger.log('No employee found with email: ' + email); return; }

  const salt = newId_();
  const hash = hashPassword_(newPassword, salt);
  sh.getRange(emp.__row, headers.indexOf('Salt') + 1).setValue(salt);
  sh.getRange(emp.__row, headers.indexOf('PasswordHash') + 1).setValue(hash);

  Logger.log('Password reset OK for ' + email + ' (role: ' + emp.Role + ')');
}

/* ------------------------------------------------------------------ */
/* Maintenance Mode (the same block in every Travalate app)            */
/* ------------------------------------------------------------------ */
/*
 * One switch for all the apps: cell B1 (ON / OFF) of the "Travalate Maintenance" Google Sheet. Pramil turns it on and
 * off in TravalBook → Admin → Maintenance (or types ON / OFF in the cell). While it is ON, only Pramil can use the
 * apps: every other request is refused here on the server, whatever page or phone it comes from. The answer is kept
 * for 30 seconds, so a change reaches every app within that time. Automatic jobs (midnight stock, auto check-out …)
 * and calls between the apps go on.
 */
const MAINT_SHEET_ID = '1aL2hPLcdkyyVrNqZQy6SLeavQXAhzdj4GUJJT9JUHA4'; // private to Pramil's Google account
const MAINT_MSG = 'Maintenance Mode On – Mark 8 in Production';
function maintOn_() {
  if (!MAINT_SHEET_ID) return false;
  let cache = null, v = null;
  try { cache = CacheService.getScriptCache(); v = cache.get('maint_on'); } catch (e) { /* read the sheet */ }
  if (v === null || v === undefined) {
    const props = PropertiesService.getScriptProperties();
    try {
      v = /^(on|yes|true|1)$/i.test(String(SpreadsheetApp.openById(MAINT_SHEET_ID).getSheets()[0].getRange(1, 2).getValue()).trim()) ? '1' : '0';
      if ((props.getProperty('MAINT_LAST') || '0') !== v) props.setProperty('MAINT_LAST', v);
    } catch (e) { v = props.getProperty('MAINT_LAST') || '0'; } // sheet not reachable: as it last was
    try { cache.put('maint_on', v, 30); } catch (e) { /* ignore */ }
  }
  return v === '1';
}
/** For the pages: is Maintenance Mode on? */
function maintStatus() { return maintOn_(); }
/** For the pages: the picture Pramil uploaded for the maintenance screen (a data: link), or '' for the built-in one. Row 3 of the sheet. */
function maintImage() {
  if (!MAINT_SHEET_ID) return '';
  const cache = CacheService.getScriptCache(), hit = cache.get('maint_img');
  if (hit !== null && hit !== undefined) return hit === '-' ? '' : hit;
  let v = '';
  try { v = SpreadsheetApp.openById(MAINT_SHEET_ID).getSheets()[0].getRange(3, 2, 1, 3).getValues()[0].map(x => String(x).replace(/^~/, '')).join(''); } catch (e) { return ''; }
  if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(v)) v = '';
  try { cache.put('maint_img', v || '-', 600); } catch (e) { /* ignore */ }
  return v;
}
const MAINT_USER = 'd569f082-a92e-4032-88a9-388802fdafb7'; // Pramil's employee ID in this app
/** Stops everyone but Pramil while Maintenance Mode is on. */
function maintStop_(isPramil) { if (!isPramil && maintOn_()) throw new Error(MAINT_MSG); }
/** The switch for all the apps (Admin → Maintenance): only Pramil. */
function setMaintenance(token, on) {
  if (requireSession_(token).ID !== MAINT_USER) throw new Error('Only Pramil can do this.');
  if (!MAINT_SHEET_ID) throw new Error('Not set up yet: MAINT_SHEET_ID is empty in Code.gs.');
  SpreadsheetApp.openById(MAINT_SHEET_ID).getSheets()[0].getRange(1, 1, 2, 2)
    .setValues([['Maintenance mode', on ? 'ON' : 'OFF'], ['Changed', Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm')]]);
  SpreadsheetApp.flush();
  CacheService.getScriptCache().remove('maint_on');
  return maintOn_();
}
/** The picture on everyone's maintenance screen (Admin → Maintenance): only Pramil. dataUrl '' = back to the built-in one. */
function setMaintenanceImage(token, dataUrl) {
  if (requireSession_(token).ID !== MAINT_USER) throw new Error('Only Pramil can do this.');
  if (!MAINT_SHEET_ID) throw new Error('Not set up yet: MAINT_SHEET_ID is empty in Code.gs.');
  const v = String(dataUrl || '');
  if (v && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/=]+$/.test(v)) throw new Error('Choose a PNG or JPG picture.');
  if (v.length > 95000) throw new Error('This picture is too big. Choose a smaller one.');
  // A cell holds 50,000 characters: up to 3 cells, each starting with ~ so the sheet never reads it as a formula.
  SpreadsheetApp.openById(MAINT_SHEET_ID).getSheets()[0].getRange(3, 1, 1, 4)
    .setValues([['Picture'].concat([0, 1, 2].map(i => v.slice(i * 40000, (i + 1) * 40000)).map(x => (x ? '~' + x : '')))]);
  SpreadsheetApp.flush();
  CacheService.getScriptCache().remove('maint_img');
  return maintImage();
}
