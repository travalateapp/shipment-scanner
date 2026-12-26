
/* ══ Cloudflare version: taps that answer at once (cloud/apps/travalbook/page-extra.js) ══
   These replace functions of the same name above. tools/build-page.mjs stops when one of those was changed in the live app,
   so this file never silently undoes a later change. */
/** The server's answer after the app opened with the last known login. */
function appStarted(was, r) {
  if (!r || !r.employee) { localStorage.removeItem(TOKEN_KEY); returnToLogin(); return; } // the login ended meanwhile
  setMeet(r.meet || '');
  if (JSON.stringify([was.employee, was.departments, was.taggable]) === JSON.stringify([r.employee, r.departments, r.taggable])) return;
  Object.assign(me, r.employee);
  document.getElementById('meName').textContent = me.name; document.getElementById('meRole').textContent = me.role;
  document.getElementById('navAdmin').style.display = me.role === 'admin' ? 'flex' : 'none';
  departments = r.departments; taggable = r.taggable.filter(e => e.id !== me.id); taggableById = {}; r.taggable.forEach(e => { taggableById[e.id] = e; });
  renderAssigneeFilterOptions(); reloadCurrentView();
}
function loadWbTasks() {
  wbTasksAt = Date.now();
  if (!CH.summary) { const s = window.tbKeep.last('dailySummary', [token]); if (s && s.date === todayStr()) { CH.summary = s; renderSummary(); } }
  srv_().withSuccessHandler(list => { wbTasks = list || []; renderWbTasks(); focusPushedTask(); }).withFailureHandler(() => { wbTasksAt = 0; }).getTasksForDate(token, todayStr(), null);
}

/** What the server will make of this step (the same rules as taskAction in tasks.js), or null when we cannot know. */
function guessTask(t, act, data) {
  t = JSON.parse(JSON.stringify(t)); t.log = t.log || []; data = data || {};
  const text = String(data.text || '').trim().slice(0, 1000), when = String(data.when || '');
  const line = (type, txt, extra) => { STEPS.at = Math.max(Date.now(), STEPS.at + 1); t.log.push(Object.assign({ at: new Date(STEPS.at).toISOString(), by: me.id, type, text: txt }, extra)); };
  const people = String(t.assignedTo || '').split(',').filter(String), mine = String(t.createdBy) === me.id, own = mine && people.length === 1 && people[0] === me.id;
  const canAck = people.length ? people.includes(me.id) : me.role !== 'admin' && (me.departments || []).includes(t.departmentId);
  const okWhen = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(when), is = (...s) => s.includes(t.status);
  if (act === 'ack' && is('todo') && !(data.next === 'later' && t.acked)) {
    if (data.next === 'scheduled' && !okWhen) return null;
    if (!mine && !t.acked) line('ack', 'Acknowledged');
    if (data.next === 'later') t.acked = 1;
    else if (data.next === 'scheduled') { t.scheduledFor = when; t.status = 'scheduled'; line('schedule', 'Scheduled for ' + when.replace('T', ' ')); } else { t.status = 'progress'; line('start', 'Started — in progress'); }
  } else if (act === 'schedule' && is('scheduled') && okWhen) { t.scheduledFor = when; line('schedule', 'Rescheduled for ' + when.replace('T', ' ')); }
  else if (act === 'todo' && is('scheduled', 'progress')) { t.status = 'todo'; t.acked = 1; t.scheduledFor = ''; line('back', 'Moved back to To do'); }
  else if (act === 'start' && (is('scheduled') || (is('todo') && t.acked))) { t.status = 'progress'; line('start', 'Started — in progress'); }
  else if (act === 'note' && is('progress', 'complete') && text) line('note', text);
  else if (act === 'editnote' || act === 'delnote') {
    const e = t.log.find(x => x.type === 'note' && x.at === data.at && x.by === me.id && !x.deleted);
    if (!e || (act === 'editnote' && !text)) return null;
    if (act === 'editnote') { e.text = text; e.editedAt = new Date().toISOString(); } else { e.deleted = true; e.deletedAt = new Date().toISOString(); e.text = ''; }
  } else if (act === 'comment' && text) {
    const prev = t.log.filter(e => e.type === 'comment' && e.by === me.id).slice(-1)[0], m = data.mentions || {};
    if (prev && prev.text === text.slice(0, 500) && Date.now() - new Date(prev.at) < 30000) return t;
    line('comment', text.slice(0, 500), !t.private && ((m.people || []).length || (m.depts || []).length) ? { tags: m.people || [], tagDepts: m.depts || [] } : {});
  } else if (act === 'complete' && (is('scheduled', 'progress') || (is('todo') && (t.acked || canAck))) && (text || own) && !(data.photos || []).length) {
    if (is('todo') && !t.acked && !mine) line('ack', 'Acknowledged');
    t.status = 'complete'; delete t.repeat; line('complete', text ? 'Completed — ' + text : 'Completed');
  }
  else if (act === 'reopen' && is('complete')) { t.status = 'progress'; line('reopen', text ? 'Reopened — ' + text : 'Reopened'); }
  else return null;
  return t;
}
const STEPS = { at: 0, line: {}, real: {} }; // line: steps on their way, per task; real: the server's time of a step shown with ours
const sameTask = (a, b) => { const f = t => JSON.stringify([t.status, !!t.acked, t.repeat || '', t.scheduledFor || '', t.name, t.assignedTo, t.deadline, t.priority, (t.log || []).map(e => [e.type, e.text, e.by, !!e.deleted, e.tags || [], e.tagDepts || [], (e.photos || []).length])]); return f(a) === f(b); };
/** Puts a task in every list; draws only when something to see changed. */
function placeTask(t, quiet) {
  const i = tasks.findIndex(x => x.id === t.id), w = wbTasks.findIndex(x => x.id === t.id);
  if (i !== -1) tasks[i] = t;
  if (w !== -1) wbTasks[w] = t;
  CH.briefs[t.id] = Object.assign({}, CH.briefs[t.id] || {}, { status: t.status, scheduledFor: t.scheduledFor });
  window.tbKeep.patch(list => list.map(x => (x.id === t.id ? t : x)));
  if (quiet) return;
  if (w !== -1) renderWbTasks();
  renderCurrent();
  const open = document.getElementById('taskDetail');
  if (open && open.getAttribute('data-id') === t.id) renderTaskDetail(t);
}
/** Shows the step at once and saves it behind. Steps on one task are sent one after another. */
function runTaskAction(id, act, data, btn) {
  const t = findTask(id), guess = t && guessTask(t, act, data), user = token;
  const q = STEPS.line[id] = STEPS.line[id] || { before: t, n: 0, last: Promise.resolve(), failed: null };
  const done = btn && !guess ? startButtonBusy(btn, '…') : () => {};
  q.n++; setSyncStatus('Saving…', 'saving');
  if (guess) placeTask(guess);
  const sent = q.last.then(() => {
    if (q.failed) throw q.failed.err;
    return srv('taskAction', user, id, act, data && data.at ? Object.assign({}, data, { at: STEPS.real[data.at] || data.at }) : data);
  }).then(saved => {
    if (token !== user) return saved;
    // A repeating task made its next one, or took it back.
    if ((act === 'complete' && t && t.repeat) || (act === 'reopen' && saved.repeat)) setTimeout(() => { if (tasksOnScreen()) loadTasksForDate(currentDate); }, 0);
    const shown = findTask(id); // the same steps, now with the server's times
    if (shown && sameTask(shown, saved)) shown.log.forEach((e, i) => { if (e.at !== saved.log[i].at) { STEPS.real[e.at] = saved.log[i].at; if (editingNote === id + '|' + e.at) editingNote = id + '|' + saved.log[i].at; } });
    else if (guess) { const a = guess.log[guess.log.length - 1], b = saved.log[saved.log.length - 1]; if (a && b && a.type === b.type) STEPS.real[a.at] = b.at; }
    q.before = saved;
    if (--q.n === 0) { delete STEPS.line[id]; placeTask(saved, !!shown && sameTask(shown, saved)); CH.summaryAt = 0; setSyncStatus('Saved'); }
    return saved;
  }, err => {
    if (token !== user) return null;
    q.failed = q.failed || { err, steps: [] };
    if (guess) q.failed.steps.push([act, data]);
    if (--q.n === 0) { delete STEPS.line[id]; setSyncStatus(''); if (q.before) placeTask(q.before); notSaved(id, q.before, q.failed); }
    return null;
  }).then(r => { done(); return r; });
  q.last = sent.catch(() => {});
  return guess ? Promise.resolve(guess) : sent;
}
/** The step goes back, and nothing that was typed is lost. */
async function notSaved(id, t, { err, steps }) {
  const msg = String((err && err.message) || err), again = /internet|server is busy|went wrong|app is busy/i.test(msg), typed = steps.map(s => (s[1] || {}).text).filter(Boolean);
  if (!steps.length || /Maintenance Mode On|session|log ?in|sign in/i.test(msg) || (!again && !typed.length)) { handleServerError(err); loadTasksForDate(currentDate); return; }
  const yes = await showDialog({ title: 'Not saved', message: (t ? '“' + t.name + '”: ' : '') + msg + (typed.length ? ' You wrote: “' + typed.join('” “') + '”' : ''), confirmLabel: again ? 'Try again' : 'OK', hideCancel: !again });
  if (yes && again) for (const [act, data] of steps) runTaskAction(id, act, data);
  else loadTasksForDate(currentDate);
}

