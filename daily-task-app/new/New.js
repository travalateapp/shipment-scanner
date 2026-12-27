/* ======================= The simpler TravalBook: Home, Tasks, Whiteboard, Chats =======================
 * A layer over Index.html (put in by cloud/tools/build-page.mjs just before boot()). Every save, rule and message is still
 * the code above; this only decides what is shown where. */
const NB = { first: false, wb: '', all: {}, rem: { at: 0, list: [] }, hits: null, note: {}, seen: {} };
const nb$ = id => document.getElementById(id), nbPhone = () => window.innerWidth <= 768;
const NB_IC = { home: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6', table: 'M4 6l2 2 3-3M4 13l2 2 3-3M12 7h8M12 14h8M12 20h8', feed: 'M4 4h16v12H4zM9 20l3-4 3 4M8 8h8M8 12h5', chats: 'M4 5h16v11H11l-5 4v-4H4z', plus: 'M12 5v14M5 12h14', back: 'M15 5l-7 7 7 7',
  bell: 'M6 17V11a6 6 0 0 1 12 0v6l2 2H4zM10 21h4', x: 'M6 6l12 12M18 6L6 18', find: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16.5 16.5L21 21', clip: 'M20 11l-8.5 8.500a5 5 0 0 1-7-7L13 4a3.400 3.400 0 0 1 5 5l-8.500 8.500a1.700 1.700 0 0 1-2.500-2.500L14 8', mic: 'M9 4h6v9H9zM6 11a6 6 0 0 0 12 0M12 17v4' };
const nbIcon = (n, s) => `<svg aria-hidden="true" width="${s || 22}" height="${s || 22}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${NB_IC[n]}"/></svg>`;
const NB_OLD = { enterApp, openTaskForm, postHtml, mountComposer, renderChatPane, closeConv, returnToLogin, renderFeed, renderChats, renderAdminBody, updateChatBadges, boardToast, chatStop, setMeet };
const nbMine = t => { const a = assigneeIds(t); return a.length ? a.includes(me.id) : me.role !== 'admin' && (me.departments || []).includes(t.departmentId); };
const nbGave = t => String(t.createdBy) === me.id && !nbMine(t);
const nbSub = t => (nbMine(t) ? (onlyOwnTask(t) ? 'Your own task' : givenByOther(t) ? 'From ' + personLabel(t.createdBy) : 'With ' + assigneeIds(t).filter(x => x !== me.id).map(personLabel).join(', ')) : 'For ' + (assigneeNames(t) || deptName(t.departmentId)) + (givenByOther(t) ? ', from ' + personLabel(t.createdBy) : ''));
const nbPill = (text, cls) => `<span class="np ${cls || ''}">${escapeHtml(text)}</span>`;
function nbDue(t) {
  if (t.status === 'complete') return nbPill('Done ' + dueLabel(doneDay(t)).replace(/^(To|Yes)/, x => x.toLowerCase()), 'ok');
  if (!t.deadline) return '';
  const today = todayStr(), late = t.deadline < today;
  return nbPill((late ? 'Since ' + dueLabel(t.deadline).replace('Yesterday', 'yesterday') : dueLabel(t.deadline)) + (t.dueTime ? ', ' + timeOfDay(t.dueTime) : ''), late ? 'bad' : t.deadline === today ? 'warn' : '');
}
/** What is different about a task, besides its date and people. */
function nbTags(t) {
  const out = [];
  if (waitsForAck(t)) out.push(mustAckMe(t) ? nbPill('To acknowledge', 'bad') : nbPill('Not acknowledged yet', 'bad'));
  if (t.status === 'scheduled') out.push(nbPill('Planned ' + fmtWhen(t.scheduledFor)));
  if (t.amount) out.push(nbPill(rupees(t.amount) + (t.money === 'get' ? ' to collect' : ' to pay')));
  if (t.priority === 'urgent' || t.priority === 'high') out.push(nbPill(PRIORITIES[t.priority].label, 'bad'));
  if (t.repeat && t.status !== 'complete') out.push(nbPill(repeatLabel(t.repeat)));
  if (t.private) out.push(nbPill('Private'));
  return out.join('');
}

/* ---- The frame: four screens, tabs below on a phone ---- */
(function () {
  const tabs = nb$('viewTabs'), names = { home: 'Home', table: 'Tasks', feed: 'Whiteboard', chats: 'Chats' };
  tabs.innerHTML = '<i id="nbPill"></i>' + Object.keys(names).map(v => `<button class="tab" data-view="${v}">${nbIcon(v)}<span>${names[v]}</span></button>`).join('');
  nb$('content').insertAdjacentHTML('beforeend', `<div id="homeView" style="display:none"><div class="nw"><div class="nh"><div><h1 id="nbDay"></h1><p id="nbWait"></p></div></div><div id="nbQa"></div>
    <div class="n2"><div id="nbMain"></div><aside id="nbSide"></aside></div></div></div>`);
  const bar = document.querySelector('.topbar');
  bar.querySelector('.tb-logo').insertAdjacentHTML('afterend', '<strong class="nb-name">TravalBook</strong><h1 class="nb-title" id="nbTitle"></h1>');
  bar.querySelector('.search-box').innerHTML = ''; bar.querySelector('.search-box').append(NB.find = document.createElement('input'));
  Object.assign(NB.find, { id: 'searchInput', type: 'search', placeholder: 'Find a task, post or chat', autocomplete: 'off' }); NB.find.setAttribute('aria-label', 'Find a task, post or chat');
  NB.find.addEventListener('input', e => onSearchInput(e.target.value));
  nb$('syncStatus').insertAdjacentHTML('afterend', `<button class="nb-ib nb-find" id="nbFind" aria-label="Find">${nbIcon('find')}</button>`);
  nb$('nbFind').onclick = () => { document.body.classList.toggle('finding'); if (document.body.classList.contains('finding')) NB.find.focus(); else if (NB.find.value) { NB.find.value = ''; onSearchInput(''); } };
  const bell = nb$('actBell'); bell.className = 'nb-ib'; bell.setAttribute('aria-label', 'Activity'); bell.innerHTML = nbIcon('bell') + '<span class="act-n" id="actN" style="display:none"></span>';
  // The menu behind the initials is now Settings.
  nb$('topAvatar').addEventListener('click', e => { e.stopImmediatePropagation(); openAdmin(me.role === 'admin' ? 'employees' : 'account'); }, true);
  nb$('topAvatar').setAttribute('aria-label', 'Settings');
  // Tasks: whose tasks, the views, the write box
  const qa = document.querySelector('.qa'), tb = nb$('toolbar');
  qa.querySelector('.qa-sum').remove(); qa.id = 'nbWrite'; nb$('createTaskBtn').textContent = 'More options'; nb$('quickAdd').placeholder = 'What needs to be done?';
  tb.insertAdjacentHTML('afterbegin', '<div class="nh"><div class="nb-who"><h1>Tasks of</h1><select id="nbWho" aria-label="Whose tasks"></select></div><div class="nb-views"></div></div><p id="nbSum" class="mut"><span id="boardDue"></span><span id="boardMoney"></span></p>');
  tb.querySelector('.nb-views').append(nb$('boardTabs')); tb.querySelector('.nb-views').insertAdjacentHTML('beforeend', '<button type="button" class="nb2" id="nbList">Add a list</button>');
  nb$('nbList').onclick = () => openListDialog('');
  nb$('nbWho').onchange = e => { BOARD.person = e.target.value; try { localStorage.setItem('dtt_board_person', BOARD.person); } catch (x) { /* no storage */ } nbShut(); renderBoard(); };
  document.querySelector('.main').insertAdjacentHTML('beforeend', `<button id="nbPlus" aria-label="New task">${nbIcon('plus', 28)}</button>`);
  nb$('nbPlus').onclick = () => openTaskForm();
  nbPlace(); window.addEventListener('resize', nbPlace);
  // While typing on a phone the tabs make room for the keyboard.
  const kb = () => setTimeout(() => { const a = document.activeElement; document.body.classList.toggle('typing', nbPhone() && !!a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|radio|file|button)$/.test(a.type || '')); }, 60);
  document.addEventListener('focusin', kb); document.addEventListener('focusout', kb);
  // Settings: one list, one part at a time
  const box = nb$('adminOverlay').querySelector('.modal'), mt = box.querySelector('.modal-tabs'); box.id = 'nbSet';
  box.querySelector('h2').textContent = 'Settings'; const by = k => mt.querySelector(`[data-admin-tab="${k}"]`);
  const put = (b, t, s) => { b.innerHTML = `<b>${t}</b><small>${s}</small>`; mt.append(b); };
  const mk = k => { const b = document.createElement('button'); b.className = 'modal-tab'; b.setAttribute('data-admin-tab', k); b.addEventListener('click', () => openAdmin(k)); return b; };
  put(by('employees'), 'People', 'Logins and roles'); put(by('departments'), 'Departments', 'Names'); put(mk('meet'), 'Meet link', 'For the Join Meet button'); put(by('locked'), 'Production and notifications', 'Opens with the settings PIN');
  put(by('production'), 'Production app', 'For sending cuttings'); put(by('push'), 'Notifications', 'For the phones'); put(by('maint'), 'Maintenance', 'Only you see this'); put(mk('account'), 'My account', 'Status, password, log out');
  nb$('statusBtn').innerHTML = 'Set status'; nb$('remindersBtn').innerHTML = 'My reminders'; nb$('pwBtn').innerHTML = 'Change password'; nb$('logoutBtn').innerHTML = 'Log out'; nb$('notifBtn').querySelector('.ic').remove(); nb$('updateBtn').querySelector('.ic').remove();
})();
/** The tabs sit in the top bar on a computer and at the bottom on a phone. */
function nbPlace() {
  const t = nb$('viewTabs'), low = nbPhone();
  if (low && t.parentNode.className !== 'main') document.querySelector('.main').append(t);
  else if (!low && t.parentNode.className === 'main') nb$('nbTitle').after(t);
  nbTab();
}
function nbTab() {
  const on = document.querySelector('#viewTabs .tab.active'), p = nb$('nbPill'); if (!on || !p) return;
  p.style.width = on.offsetWidth + 'px'; p.style.transform = 'translateX(' + on.offsetLeft + 'px)';
}
function nbShut() { const d = nb$('taskDetail'); if (d) d.remove(); document.body.classList.remove('tdopen'); }
enterApp = function (t, employee, pre) {
  NB.first = true; NB_OLD.enterApp(t, employee, pre);
  document.querySelectorAll('[data-admin-tab="employees"],[data-admin-tab="departments"]').forEach(b => { b.style.display = me.role === 'admin' ? '' : 'none'; });
  nb$('lockedTab').style.display = me.role === 'admin' ? '' : 'none';
};
setPinUnlocked = function (on) {
  pinUnlocked = on;
  document.querySelectorAll('.pin-tab').forEach(b => { b.style.display = on ? '' : 'none'; });
  nb$('lockedTab').style.display = on || !me || me.role !== 'admin' ? 'none' : '';
};
returnToLogin = function () { nbShut(); document.querySelectorAll('body > .overlay.show:not(#adminOverlay)').forEach(x => x.remove()); Object.assign(NB, { all: {}, rem: { at: 0, list: [] }, hits: null, note: {}, wb: '' }); ['nbMain', 'nbSide'].forEach(x => { nb$(x).innerHTML = ''; }); NB_OLD.returnToLogin(); };
applySplit = function () { SPLIT = false; };
tasksOnScreen = function () { return currentView !== 'feed'; }; // the Whiteboard asks for the tasks itself (loadWbTasks)
switchView = function (view) {
  if (NB.first) { NB.first = false; if (view === 'feed') view = 'home'; }
  if (view === 'calendar') { BOARD.view = 'cal'; view = 'table'; }
  if (view !== 'table' && (SEARCH.q || NB.find.value)) { SEARCH.q = ''; SEARCH.rid++; searchQuery = ''; NB.find.value = ''; NB.hits = null; document.body.classList.remove('finding'); tasks = []; NB.seen.tasks = ''; }
  if (view !== 'table') BOARD.date = null;
  if (view !== currentView) nbShut();
  currentView = view; document.body.setAttribute('data-view', view); document.body.classList.remove('conv');
  document.querySelectorAll('#viewTabs .tab').forEach(b => { const on = b.getAttribute('data-view') === view; b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  [['homeView', 'home'], ['tableView', 'table'], ['feedView', 'feed'], ['chatsView', 'chats']].forEach(([id, v]) => { nb$(id).style.display = view === v ? 'block' : 'none'; });
  nb$('calendarView').style.display = 'none'; nb$('daybar').style.display = 'none';
  nb$('content').classList.toggle('chat-mode', view === 'chats'); nb$('toolbar').style.display = view === 'table' ? 'flex' : 'none';
  if (view === 'home') nb$('nbQa').append(nb$('nbWrite')); else if (view === 'table') nb$('toolbar').append(nb$('nbWrite'));
  nb$('nbTitle').textContent = view === 'home' ? new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '') : { table: 'Tasks', feed: 'Whiteboard', chats: 'Chats' }[view];
  closeSuggest(); nbTab(); nb$('content').scrollTop = 0; reloadCurrentView();
};
reloadCurrentView = function () {
  if (currentView === 'feed') { wbTasksAt = 0; renderFeed(); return; }
  if (currentView === 'chats') renderChats(); else renderCurrent();
  if (currentView !== 'chats' || !NB.seen.tasks) loadTasksForDate(currentDate);
};
loadTasksForDate = function () {
  if (SEARCH.q) return runTaskSearch();
  const my = ++requestToken, user = token; loadLists(); if (!nb$('quickHint').firstChild) drawQuickHint();
  loadedDate = BOARD.date || 'board';
  const run = srv_().withSuccessHandler(list => { if (my !== requestToken || token !== user) return; NB.seen.tasks = user; tasks = list || []; renderCurrent(); })
    .withFailureHandler(err => { if (my === requestToken) { NB.seen.tasks = user; renderCurrent(); handleServerError(err); } });
  if (BOARD.date) run.getTasksForDate(token, BOARD.date, null, true); else run.taskBoard(token);
};
loadWbTasks = function () { wbTasksAt = Date.now(); loadTasksForDate(currentDate); };
renderCurrent = function () {
  if (!me) return;
  if (!SEARCH.q && !BOARD.date && NB.seen.tasks === token) CH.summary = { date: todayStr(), toAck: tasks.filter(mustAckMe), overdue: [] };
  nbBadge(); updateActivityBadge();
  if (currentView === 'home') renderHome(); else if (currentView === 'table') renderBoard(); else if (currentView === 'feed') nbFeedTasks();
};
renderWbTasks = function () { updateActivityBadge(); };
redrawTaskViews = function (t) { const o = nb$('taskDetail'); if (o && o.getAttribute('data-id') === t.id) renderTaskDetail(t); };
function nbWaiting() {
  const today = todayStr(), mine = tasks.filter(t => t.status !== 'complete' && nbMine(t)), ack = boardSort(mine.filter(mustAckMe)), rest = boardSort(mine.filter(t => !mustAckMe(t)));
  const plan = t => t.status === 'scheduled' ? String(t.scheduledFor || '').slice(0, 10) : '';
  const late = rest.filter(t => t.deadline && t.deadline < today), day = rest.filter(t => !late.includes(t) && (t.deadline === today || (plan(t) && plan(t) <= today))), doing = rest.filter(t => !late.includes(t) && !day.includes(t) && t.status === 'progress');
  return { ack, late, day, doing, more: rest.filter(t => ![].concat(late, day, doing).includes(t)) };
}
function nbBadge() { if (SEARCH.q || BOARD.date) return; const w = nbWaiting(); setTabBadge('home', w.ack.length + w.late.length + w.day.length); }

/* ---- Home ---- */
function nbRow(t, act) {
  const step = !act ? '' : mustAckMe(t) ? ['ack', 'Acknowledge'] : t.status === 'progress' ? ['complete', 'Complete'] : canActOn(t) ? ['doing', 'Start'] : '';
  return `<div class="nr" data-row="${t.id}"><button type="button" class="nt" data-open-task="${t.id}"><b>${escapeHtml(t.name || '(untitled)')}</b><span>${escapeHtml(nbSub(t))}${t.amount ? ` <strong>${rupees(t.amount)} ${t.money === 'get' ? 'to collect' : 'to pay'}</strong>` : ''}</span></button>
    ${nbDue(t)}${!act && waitsForAck(t) ? nbPill('Not acknowledged', 'bad') : ''}${step ? `<button type="button" class="nb2" data-wf="${step[0]}" data-id="${t.id}">${step[1]}</button>` : ''}</div>`;
}
function nbSec(key, title, list, act, top) {
  if (!list.length) return '';
  const all = NB.all[key], shown = all ? list : list.slice(0, top || 6);
  return `<section class="ns"><h2>${title} <span>${list.length}</span></h2>${shown.map(t => nbRow(t, act)).join('')}${list.length > (top || 6) ? `<button type="button" class="nlk" data-all="${key}">${all ? 'Show fewer' : 'Show all ' + list.length}</button>` : ''}</section>`;
}
function renderHome() {
  const main = nb$('nbMain'), side = nb$('nbSide'); nb$('nbDay').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  if (NB.seen.tasks !== token) { main.innerHTML = Array(6).fill('<div class="nsk"><i></i><i></i></div>').join(''); nb$('nbWait').textContent = ''; }
  else {
    const w = nbWaiting(), n = w.ack.length + w.late.length + w.day.length;
    nb$('nbWait').textContent = n ? n + (n === 1 ? ' task is' : ' tasks are') + ' waiting for you.' : 'Nothing is waiting for you.';
    main.innerHTML = nbSec('ack', 'To acknowledge', w.ack, 1) + nbSec('late', 'Overdue', w.late, 1) + nbSec('day', 'Today', w.day, 1) + nbSec('doing', 'Doing', w.doing, 1) +
      (w.more.length ? `<button type="button" class="nlk" data-go="table">${w.more.length} more to do, without a date or later</button>` : '') || '<p class="mut">New tasks for you show here.</p>';
  }
  const given = boardSort(tasks.filter(t => t.status !== 'complete' && nbGave(t))), own = tasks.filter(t => t.status !== 'complete' && t.amount && (nbMine(t) || nbGave(t))), sum = k => own.filter(t => (t.money || 'pay') === k).reduce((a, t) => a + Number(t.amount), 0), pay = sum('pay'), get = sum('get');
  const un = allConvs().map(c => ({ c, n: unreadCount(c.id), l: lastMsg(c.id) })).filter(x => x.n).sort((a, b) => String((b.l || {}).at).localeCompare(String((a.l || {}).at)));
  side.innerHTML = nbSec('given', 'Waiting for others', given, 0, 5) + (pay || get ? `<section class="nmoney">${pay ? `<div><b>${rupees(pay)}</b>to pay</div>` : ''}${get ? `<div><b>${rupees(get)}</b>to collect</div>` : ''}</section>` : '') +
    (un.length ? `<section class="ns"><h2>Unread chats <span>${un.length}</span></h2>${un.slice(0, 5).map(x => `<button type="button" class="nc" data-conv="${x.c.id}">${convAvatar(x.c, 38)}<span class="nt"><b>${escapeHtml(convTitle(x.c))}</b><span>${escapeHtml(previewText(x.l))}</span></span><i>${x.n}</i></button>`).join('')}</section>` : '') +
    (NB.rem.list.length ? `<section class="ns"><h2>Reminders</h2>${NB.rem.list.slice(0, 4).map(r => `<div class="nr"><span class="nt"><b>${escapeHtml(String(r.text).replace(/^Task: /, ''))}</b><span>${escapeHtml(timeLabel(r.at).replace(/^(?=\d+:)/, 'Today '))}</span></span></div>`).join('')}<button type="button" class="nlk" data-go="rem">All reminders</button></section>` : '');
  bindWf(nb$('homeView')); if (Date.now() - NB.rem.at > 300000) nbReminders();
}
function nbReminders() { NB.rem.at = Date.now(); const u = token; srv('myReminders', token).then(l => { if (u !== token) return; NB.rem.list = l || []; if (currentView === 'home') renderHome(); }).catch(() => {}); }
nb$('homeView').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const at = k => b.getAttribute('data-' + k);
  if (at('open-task')) openTaskDetail(at('open-task')); else if (at('all')) { NB.all[at('all')] = !NB.all[at('all')]; renderHome(); }
  else if (at('go') === 'table') { BOARD.person = me.id; BOARD.view = 'board'; switchView('table'); } else if (at('go') === 'rem') nb$('remindersBtn').click();
  else if (at('conv')) { CH.open = at('conv'); switchView('chats'); }
});
refreshChatScreens = function () {
  updateActivityBadge(); showMyStatus();
  if (currentView === 'feed') renderFeed(true); else if (currentView === 'chats') { renderChatList(); if (CH.open) renderChatPane(true); } else if (currentView === 'home') renderHome();
};

/* ---- Tasks ---- */
boardPeople = function () {
  const per = { [EVERYONE]: tasks };
  tasks.forEach(t => { (assigneeIds(t).length ? assigneeIds(t) : [UNASSIGNED]).forEach(id => { (per[id] = per[id] || []).push(t); }); });
  per[GIVEN] = tasks.filter(t => String(t.createdBy) === me.id && !onlyOwnTask(t));
  per[me.id] = tasks.filter(nbMine);
  const name = id => (id === me.id ? 'Me' : id === EVERYONE ? 'Everyone' : id === GIVEN ? 'Given by me' : id === UNASSIGNED ? 'Whole departments' : personLabel(id));
  const ids = [me.id, GIVEN, EVERYONE].concat(Object.keys(per).filter(id => ![me.id, UNASSIGNED, GIVEN, EVERYONE].includes(id)).sort((a, b) => name(a).localeCompare(name(b))), per[UNASSIGNED] ? [UNASSIGNED] : []);
  if (!BOARD.person || !ids.includes(BOARD.person)) BOARD.person = me.id;
  const sel = nb$('nbWho'), html = ids.map(id => { const n = (per[id] || []).filter(t => t.status !== 'complete').length; return `<option value="${escapeHtml(id)}">${escapeHtml(name(id))}${n ? ' (' + n + ')' : ''}</option>`; }).join('');
  if (sel._h !== html && document.activeElement !== sel) { sel.innerHTML = html; sel._h = html; } sel.value = BOARD.person;
  return { list: per[BOARD.person] || [], html: '' };
};
boardCard = function (t) {
  const list = SEARCH.q || BOARD.view !== 'board' ? listOf(t) : '';
  return `<div class="bcard ${t.status === 'complete' ? 'done' : ''}" data-row="${t.id}" data-open-task="${t.id}" draggable="true"><button type="button" class="bc-name" data-open-task="${t.id}">${escapeHtml(t.name || '(untitled)')}</button>
    <span class="bc-sub">${escapeHtml(nbSub(t))}</span><div class="bc-tags">${nbDue(t)}${mustAckMe(t) ? nbTags(t).replace(/^<span.*?<\/span>/, '') : nbTags(t)}${list ? nbPill(listName(list)) : ''}</div>
    ${mustAckMe(t) ? `<button type="button" class="bc-ack" data-ack-task="${t.id}">Acknowledge</button>` : ''}</div>`;
};
renderBoard = (old => function () {
  if (!me) return; nb$('nbList').style.display = BOARD.view === 'board' ? '' : 'none'; document.body.classList.toggle('hunting', !!SEARCH.q);
  if (NB.seen.tasks !== token && !tasks.length && !SEARCH.q) { nb$('boardView').innerHTML = Array(6).fill('<div class="nsk"><i></i><i></i></div>').join(''); return; }
  old();
  if (SEARCH.q && NB.hits && NB.hits.q === SEARCH.q && NB.hits.list.length) nbHits();
})(renderBoard);
/** The search looks through tasks, posts and chats. */
onSearchInput = function (v) {
  searchQuery = ''; const q = v.trim(); clearTimeout(SEARCH.timer);
  if (q.length >= 2) SEARCH.timer = setTimeout(() => { if (currentView !== 'table') { const f = NB.find.value; SEARCH.q = q; BOARD.date = null; switchView('table'); NB.find.value = f; } else runTaskSearch(q); }, 300);
  else if (SEARCH.q) { SEARCH.q = ''; SEARCH.rid++; NB.hits = null; tasks = []; NB.seen.tasks = ''; renderBoard(); loadTasksForDate(currentDate); }
};
runTaskSearch = (old => function (q) {
  const w = q || SEARCH.q; old(q); if (NB.hits && NB.hits.q === w) return;
  NB.hits = { q: w, list: [] }; srv('chatSearch', token, w).then(l => { if (SEARCH.q !== w) return; NB.hits = { q: w, list: l || [] }; (l || []).forEach(m => { if (!CH.msgs[m.id]) CH.msgs[m.id] = m; }); if (currentView === 'table') renderBoard(); }).catch(() => {});
})(runTaskSearch);
function nbHits() {
  const box = nb$('boardView'); box.insertAdjacentHTML('beforeend', `<section class="ns nhit"><h2>Posts and chats <span>${NB.hits.list.length}</span></h2>${NB.hits.list.slice(0, 30).map(m => `<button type="button" class="nc" data-hit="${m.id}"><span class="nt"><b>${escapeHtml(m.conv === 'feed' ? 'Whiteboard' : convTitle(convById(m.conv)) || 'Chat')}</b><span>${escapeHtml(personName(m.from) + ': ' + (m.text || (m.att && m.att[0] ? m.att[0].name : '')))}</span></span><small>${escapeHtml(timeLabel(m.at))}</small></button>`).join('')}</section>`);
  box.querySelectorAll('[data-hit]').forEach(b => b.addEventListener('click', () => {
    const m = CH.msgs[b.getAttribute('data-hit')]; if (!m) return; if (m.conv === 'feed') { NB.wb = ''; CH.feedLimit = Math.max(CH.feedLimit, convMsgs('feed').length); switchView('feed'); } else { CH.open = m.conv; switchView('chats'); } setTimeout(() => jumpTo(m.id), 150);
  }));
}
/** A step was saved: its row lights up for a moment. */
runTaskAction = (old => function (id, act, data, btn) {
  const r = old(id, act, data, btn); r.then(ok => { if (!ok) return; document.querySelectorAll(`[data-row="${id}"]`).forEach(x => { x.classList.remove('nfl'); void x.offsetWidth; x.classList.add('nfl'); }); }); return r;
})(runTaskAction);

/* ---- One task, opened: beside the list on a computer, from below on a phone ---- */
openTaskDetail = function (id, focus) {
  const t = findTask(id); if (!t) return; nbShut();
  const o = document.createElement('div'); o.className = 'overlay show'; o.id = 'taskDetail'; o.setAttribute('data-id', id); document.body.append(o); document.body.classList.add('tdopen');
  o.addEventListener('click', e => { if (e.target === o) nbShut(); }); renderTaskDetail(t);
  if (focus) { const x = o.querySelector('[data-cmt-in]'); if (x) x.focus(); }
};
new MutationObserver(() => { if (!nb$('taskDetail')) document.body.classList.remove('tdopen'); }).observe(document.body, { childList: true });
renderTaskDetail = function (t) {
  const o = nb$('taskDetail'); if (!o) return; const body = o.querySelector('.tdp'), top = body ? body.scrollTop : 0, act = document.activeElement, was = act && o.contains(act) ? act.id || (act.hasAttribute('data-cmt-in') ? 'cmt' : '') : '';
  const a = canActOn(t), st = t.status, own = onlyOwnTask(t) && t.createdBy === me.id, at = st === 'complete' ? 3 : st === 'progress' ? 2 : waitsForAck(t) ? 0 : 1, log = (t.log || []).slice().reverse(), need = st === 'progress' && a && !own, all = NB.all['log' + t.id];
  const b = (k, x, main) => `<button type="button" class="${main ? 'nb1' : 'nb2'}" data-td="${k}">${x}</button>`;
  const main = mustAckMe(t) ? b('ack', 'Acknowledge', 1) : st === 'complete' ? (a || isCreatorOrAdmin(t) ? b('reopen', 'Reopen') : '') : st === 'progress' ? (a ? b('done', 'Complete', 1) : '') : a && (st === 'scheduled' || t.acked || canAck(t)) ? b('doing', 'Start', 1) + b(st === 'scheduled' ? 'schedule' : 'later', st === 'scheduled' ? 'Change the time' : 'Schedule') : '';
  o.innerHTML = `<div class="modal tdp" role="dialog" aria-label="Task"><div class="td-h"><div><h2>${escapeHtml(t.name || '(untitled)')}</h2><span class="mut">${escapeHtml(nbSub(t))}</span></div><button type="button" class="nb-x" data-td="x" aria-label="Close">${nbIcon('x')}</button></div>
    <div class="bc-tags">${nbDue(t)}${nbTags(t)}</div>
    <ol class="npath">${[own ? 'To do' : 'Acknowledged', 'Doing', 'Done'].map((x, i) => `<li class="${at > i ? 'on' : ''}">${x}</li>`).join('')}</ol>
    ${need ? `<label class="nl">What was done?<textarea id="nbNote" rows="2" maxlength="1000" placeholder="${givenByOther(t) ? 'Shown to ' + escapeHtml(personLabel(t.createdBy)) : 'Shown with the completed task'}"></textarea></label>` : ''}
    ${main ? `<div class="nbtn">${main}</div>` : st !== 'complete' ? `<p class="mut">${waitsForAck(t) ? 'Waiting for ' + escapeHtml(assigneeNames(t) || deptName(t.departmentId)) + ' to acknowledge it.' : ''}</p>` : ''}
    ${need ? `<div class="nlks"><button type="button" class="nlk" data-td="photo">Complete with a photo</button><button type="button" class="nlk" data-td="note">Save as progress, not complete</button></div>` : ''}
    <div class="tcmt-new"><textarea data-cmt-in="${t.id}" maxlength="500" rows="1" aria-label="Write a comment"></textarea><button type="button" data-cmt-send="${t.id}">Send</button></div>
    <h3>What happened</h3><ul class="tl">${(all ? log : log.slice(0, 6)).map(e => logItemHtml(e, t)).join('') || '<li>No history yet.</li>'}</ul>${log.length > 6 ? `<button type="button" class="nlk" data-td="log">${all ? 'Show less' : 'Show all ' + log.length}</button>` : ''}
    <div class="nfoot">${st === 'complete' ? '' : `<label>List <select id="tdList">${boardLists().filter(x => x !== 'complete').map(x => `<option value="${x}" ${colOf(t) === x ? 'selected' : ''}>${escapeHtml(listName(x))}</option>`).join('')}</select></label>`}${b('remind', 'Remind me')}${isCreatorOrAdmin(t) ? b('edit', 'Edit') : ''}${canDeleteTask(t) ? '<button type="button" class="nb2 red" data-td="del">Delete</button>' : ''}</div></div>`;
  const note = nb$('nbNote'); if (note) { note.value = NB.note[t.id] || ''; note.oninput = () => { NB.note[t.id] = note.value; }; }
  const go = { x: nbShut, ack: () => openAckDialog(t, false), later: () => openAckDialog(t, false), schedule: () => openAckDialog(t, true), doing: () => wfClick(t, 'doing'), reopen: () => wfClick(t, 'reopen'), remind: () => remindPicker('Task: ' + t.name, 'task:' + t.id), edit: () => { nbShut(); openTaskForm(findTask(t.id) || t); }, log: () => { NB.all['log' + t.id] = !all; renderTaskDetail(t); },
    photo: () => { openCompleteDialog(t); const n = nb$('cpNote'); if (n && note) { n.value = note.value; n.dispatchEvent(new Event('input')); } },
    del: async () => { await deleteTaskLocal(t.id); if (!findTask(t.id)) nbShut(); },
    done: async () => { if (own) return finishTask(t); const v = note.value.trim(); if (!v) { nbShake(note); note.focus(); return showToast('Write what was done first.', 'error'); } NB.note[t.id] = ''; if (await runTaskAction(t.id, 'complete', { text: v })) boardToast('Marked complete'); else NB.note[t.id] = v; },
    note: async () => { const v = note.value.trim(); if (!v) { nbShake(note); note.focus(); return; } NB.note[t.id] = ''; for (const x of v.split('\n').map(y => y.trim()).filter(String)) if (!(await runTaskAction(t.id, 'note', { text: x }))) { NB.note[t.id] = v; break; } } };
  o.querySelectorAll('[data-td]').forEach(x => x.addEventListener('click', () => go[x.getAttribute('data-td')]()));
  const l = nb$('tdList'); if (l) l.addEventListener('change', async () => { await moveTask(t.id, l.value); const x = findTask(t.id); if (x) renderTaskDetail(x); });
  bindTaskPosts(o); o.querySelector('[data-cmt-in]').placeholder = 'Write a comment, @ to name someone';
  o.querySelector('.tdp').scrollTop = top; const f = was === 'cmt' ? o.querySelector('[data-cmt-in]') : was && nb$(was); if (f && f.focus) { f.focus(); if (f.setSelectionRange) f.setSelectionRange(f.value.length, f.value.length); }
};
function nbShake(x) { x.classList.remove('nsh'); void x.offsetWidth; x.classList.add('nsh'); try { if (navigator.vibrate) navigator.vibrate([30, 40, 30]); } catch (e) { /* not on this phone */ } }
/** Opens a task from a post, a chat or a notification, also one that is no longer on the board. */
async function nbOpenTask(id, date) {
  if (!findTask(id)) { try { tasks = SEARCH.q ? tasks : await srv('taskBoard', token) || tasks; NB.seen.tasks = token; renderCurrent(); if (!findTask(id) && date) { const l = await srv('getTasksForDate', token, date, null, true); const t = (l || []).find(x => x.id === id); if (t) wbTasks = [t].concat(wbTasks); } } catch (e) { return handleServerError(e); } }
  if (findTask(id)) openTaskDetail(id); else showToast('That task is no longer there, or it is not yours to see.', 'info');
}
gotoTask = function (id) { const b = CH.briefs[id]; if (!b || b.gone || b.private) return; nbOpenTask(id, b.date); };
openTaskFromPush = function (ref) { if (currentView !== 'home' && currentView !== 'table') switchView('home'); NB.first = false; nbOpenTask(ref.split(':')[0]); };

/* ---- New task ---- */
openTaskForm = function (edit, who) {
  if (edit) { NB_OLD.openTaskForm(edit); return; }
  const o = document.createElement('div'), people = quickPeople(), chosen = who && who.length ? who.slice() : [me.id]; o.className = 'overlay show nform';
  o.innerHTML = `<div class="modal"><div class="modal-header"><h2>New task</h2><button class="nb-x" data-x aria-label="Close">${nbIcon('x')}</button></div><div class="modal-body">
    <textarea id="nfName" rows="3" maxlength="500" placeholder="What needs to be done?" aria-label="What needs to be done?"></textarea><div class="qa-hint" id="nfHint"></div>
    <div class="nf"><span>For</span><div><div class="ct-chips" id="nfWho"></div><select id="nfAdd" aria-label="Add a person"></select></div></div>
    <label class="nf"><span>By</span><select id="nfBy"><option value="">No date</option><option value="0">Today</option><option value="1">Tomorrow</option><option value="d">Pick a date</option></select></label><input type="date" id="nfDate" min="${todayStr()}" aria-label="Date" hidden>
    <details><summary>More: time, money, repeat, private</summary><label class="nf"><span>Time</span><input type="time" id="nfTime"></label><label class="nf"><span>Amount ₹</span><input id="nfAmt" inputmode="decimal" maxlength="14"></label><label class="nf"><span>Money is</span><select id="nfMoney"><option value="pay">To pay</option><option value="get">To collect</option></select></label>
      <label class="nf"><span>Repeats</span><select id="nfRep"><option value="">Never</option><option value="week">Every week</option><option value="month">Every month</option></select></label><label class="nf"><span>Priority</span><select id="nfPri"><option value="">Normal</option><option value="urgent">Urgent</option><option value="high">High</option><option value="low">Low</option></select></label>
      <label class="nf" id="nfPrivL"><span>Only I can see it, not even admins</span><input type="checkbox" id="nfPriv"></label></details></div><div class="nform-f"><button type="button" class="nb1" id="nfOk">Add task</button></div></div>`;
  document.body.append(o); const q = s => o.querySelector(s), shut = () => o.remove(), name = id => (id === me.id ? 'Me' : (people.find(p => p.id === id) || {}).name || id);
  const parsed = () => parseQuick(q('#nfName').value, people, me.id, todayStr(), chosen[0]), named = p => /(^|\s)@/.test(q('#nfName').value) && !(p.people.length === 1 && p.people[0] === chosen[0]);
  const draw = () => {
    const p = parsed(), to = named(p) ? p.people : chosen, own = to.length === 1 && to[0] === me.id;
    q('#nfWho').innerHTML = to.map(id => `<span class="ct-chip">${escapeHtml(name(id))}${to === chosen && chosen.length > 1 ? `<b data-un="${id}">✕</b>` : ''}</span>`).join('');
    q('#nfAdd').innerHTML = '<option value="">Choose a person</option>' + people.filter(x => !to.includes(x.id)).map(x => `<option value="${escapeHtml(x.id)}">${escapeHtml(name(x.id))}</option>`).join(''); q('#nfAdd').style.display = to === chosen ? '' : 'none';
    q('#nfWho').querySelectorAll('[data-un]').forEach(x => { x.onclick = () => { chosen.splice(chosen.indexOf(x.getAttribute('data-un')), 1); draw(); }; });
    q('#nfPrivL').style.display = own ? '' : 'none'; if (!own) q('#nfPriv').checked = false;
    const v = q('#nfName').value, at = v.match(/(?:^|\s)@([^@\n]{0,30})$/), s = at ? at[1].toLowerCase() : null, hit = s === null || /\s$/.test(s) ? [] : people.filter(x => x.name.toLowerCase().split(/\s+/).some(w => w.startsWith(s)) || x.name.toLowerCase().startsWith(s)).slice(0, 6), h = q('#nfHint');
    if (hit.length) { h.innerHTML = hit.map(x => `<button type="button" class="qa-tag" data-n="${escapeHtml(x.name)}">@${escapeHtml(x.name)}</button>`).join(''); h.querySelectorAll('button').forEach(x => { x.onmousedown = e => e.preventDefault(); x.onclick = () => { q('#nfName').value = v.slice(0, v.length - at[1].length) + x.getAttribute('data-n') + ' '; q('#nfName').focus(); draw(); }; }); return; }
    const tags = [p.deadline ? 'By ' + dueLabel(p.deadline) + (p.dueTime ? ', ' + timeOfDay(p.dueTime) : '') : '', p.amount ? rupees(p.amount) + (p.money === 'get' ? ' to collect' : ' to pay') : '', repeatLabel(p.repeat)].filter(Boolean);
    h.innerHTML = p.unknown.map(x => `<span class="qa-tag bad">Who is @${escapeHtml(x)}?</span>`).join('') + (tags.map(x => `<span class="qa-tag">${escapeHtml(x)}</span>`).join('') || (v.trim() ? '' : 'You can add @Name, tomorrow, 3pm, ₹2,700 or every week.'));
  };
  q('#nfName').oninput = draw; q('[data-x]').onclick = shut; o.addEventListener('click', e => { if (e.target === o && !q('#nfName').value.trim()) shut(); });
  q('#nfAdd').onchange = e => { const id = e.target.value; if (!id) return; if (chosen.length === 1 && chosen[0] === me.id) chosen[0] = id; else chosen.push(id); draw(); };
  q('#nfBy').onchange = e => { q('#nfDate').hidden = e.target.value !== 'd'; if (e.target.value === 'd') q('#nfDate').focus(); };
  q('#nfOk').onclick = async () => {
    const p = parsed(); if (p.unknown.length) return showToast('Nobody (or more than one person) is called “' + p.unknown[0] + '”. Pick the name from the list.', 'error');
    if (!p.name) { nbShake(q('#nfName')); q('#nfName').focus(); return; }
    const by = q('#nfBy').value, amount = p.amount || Number(q('#nfAmt').value.replace(/[₹,\s]/g, '') || 0), repeat = p.repeat || q('#nfRep').value, time = p.dueTime || q('#nfTime').value;
    if (!(amount >= 0)) { nbShake(q('#nfAmt')); return showToast('Write the amount in numbers.', 'error'); } if (by === 'd' && !p.deadline && !q('#nfDate').value) { nbShake(q('#nfDate')); return showToast('Pick the date.', 'error'); }
    const deadline = p.deadline || (by === 'd' ? q('#nfDate').value : by ? shiftDate(todayStr(), Number(by)) : '') || (repeat || time ? todayStr() : ''), to = named(p) ? p.people : chosen, done = startButtonBusy(q('#nfOk'), 'Adding…');
    try {
      await srv('createTask', token, { name: p.name, people: to, dept: '', deadline, dueTime: time, repeat, amount, money: p.amount ? p.money : q('#nfMoney').value, priority: q('#nfPri').value, private: q('#nfPriv').checked ? 1 : 0 });
      shut(); boardToast('Added for ' + to.map(id => (id === me.id ? 'you' : personLabel(id))).join(', ') + (deadline ? ', by ' + dueLabel(deadline) : '')); loadTasksForDate(currentDate);
    } catch (err) { done(); handleServerError(err); }
  };
  draw(); setTimeout(() => q('#nfName').focus(), 50);
};

/* ---- Whiteboard: posts only; a task made from a post is one line in it ---- */
taskChip = function (id) {
  const b = CH.briefs[id], t = findTask(id); if (!b) return '<span class="ntl"><span class="nt"><b>Task</b></span></span>';
  if (b.gone || b.private) return `<span class="ntl"><span class="nt"><b>${b.gone ? 'Deleted task' : 'Private task'}</b></span></span>`;
  const st = STATUS_META[b.status] ? b.status : 'todo', lab = { todo: t && !waitsForAck(t) ? 'To do' : 'To acknowledge', scheduled: 'Scheduled', progress: 'Doing', complete: 'Done' }[st], who = b.assignedTo ? assigneeIds(b).map(personName).join(', ') : deptName(b.departmentId);
  return `<button type="button" class="ntl" data-goto-task="${b.id}"><span class="nt"><b>${escapeHtml(b.name)}</b><span>Task for ${escapeHtml(who === 'You' ? 'you' : who)}</span></span>${nbPill(lab, st === 'complete' ? 'ok' : lab === 'To acknowledge' ? 'bad' : st === 'progress' ? 'warn' : '')}</button>`;
};
extrasHtml = function (m) {
  return ((m.taskIds || []).length ? m.taskIds.map(taskChip).join('') : '') + ((m.similar || []).length ? `<div class="sim-box">Similar task${m.similar.length > 1 ? 's' : ''} already open:${m.similar.map(taskChip).join('')}</div>` : '') +
    ((m.cuttings || []).length ? `<div class="cut-done">Sent to the Cutting Room: ${m.cuttings.map(c => `<b>${escapeHtml(c.sku)}</b> × ${c.qty}${c.id ? ' (' + escapeHtml(c.id) + ')' : ''}`).join(', ')}</div>` : '');
};
postHtml = function (m) { return NB_OLD.postHtml(m).replace('👍 Like</button>', 'Like</button>').replace('>↩ Reply', '>Reply').replace(' · 📢 Announcement', ' · Announcement').replace(' · 📌', ' · Pinned'); };
function nbFeedTasks() { const s = JSON.stringify(tasks.map(t => [t.id, t.status, t.acked])); if (s !== NB.feedSig) { NB.feedSig = s; renderFeed(true); } }
renderSummary = function () {};
renderFeed = function (keep) {
  if (currentView !== 'feed' || !me) return;
  const wrap = nb$('feedView'), content = nb$('content'), scroll = content.scrollTop, all = convMsgs('feed').slice().reverse(), byId = {}; all.forEach(m => { byId[m.id] = m; });
  const rootOf = m => { let r = m, n = 0; while (r.replyTo && byId[r.replyTo] && n++ < 20) r = byId[r.replyTo]; return r; };
  FEED_THREADS = {}; all.slice().reverse().forEach(m => { if (m.replyTo && byId[m.replyTo]) { const r = rootOf(m); (FEED_THREADS[r.id] = FEED_THREADS[r.id] || []).push(m); } });
  if (!wrap.querySelector('.nfeed')) {
    wrap.innerHTML = `<div class="nw nfeed"><div class="nh"><h1>Whiteboard</h1><select id="nbPosts" aria-label="Which posts"></select></div><div class="n2"><div><div id="feedComposer"></div><div id="feedList"></div></div><aside id="feedPinned"></aside></div></div>`;
    mountComposer('feed', nb$('feedComposer')); nb$('nbPosts').onchange = e => { NB.wb = e.target.value; renderFeed(); };
  }
  const sel = nb$('nbPosts'), opt = '<option value="">All posts</option><option value="me">Posts that name me</option><option value="task">Posts with tasks</option>' + quickPeople().sort((a, b) => a.name.localeCompare(b.name)).map(p => `<option value="${escapeHtml(p.id)}">From or for ${escapeHtml(p.id === me.id ? 'me' : p.name)}</option>`).join('');
  if (sel._h !== opt && document.activeElement !== sel) { sel.innerHTML = opt; sel._h = opt; } sel.value = NB.wb;
  const says = (m, id) => String(m.from) === id || ((m.mentions || {}).people || []).includes(id), pick = m => !NB.wb || (NB.wb === 'task' ? (m.taskIds || []).length : NB.wb === 'me' ? [m].concat(FEED_THREADS[m.id] || []).some(x => ((x.mentions || {}).people || []).includes(me.id) || ((x.mentions || {}).depts || []).some(d => (me.departments || []).includes(d))) : [m].concat(FEED_THREADS[m.id] || []).some(x => says(x, NB.wb)));
  const roots = all.filter(m => !(m.replyTo && byId[m.replyTo])), posts = roots.filter(pick), pinned = roots.filter(m => m.pinned && !m.deleted), shown = posts.slice(0, CH.feedLimit);
  if (Date.now() - wbTasksAt > 60000) loadWbTasks();
  const pin = (list, title, cls) => (list.length ? `<section class="${cls}"><h2>${title}</h2>${list.slice(0, 5).map(m => `<button type="button" class="nt" data-jump="${m.id}"><b>${escapeHtml(personName(m.from))}</b><span>${escapeHtml((m.text || previewText(m)).slice(0, 200))}</span></button>`).join('')}</section>` : '');
  nb$('feedPinned').innerHTML = pin(pinned.filter(m => m.kind === 'announcement'), 'Announcements', 'npin ann') + pin(pinned.filter(m => m.kind !== 'announcement'), 'Pinned', 'npin');
  const fa = document.activeElement, rin = fa && fa.getAttribute && fa.getAttribute('data-rin');
  nb$('feedList').innerHTML = shown.map(postHtml).join('') || `<p class="mut">${NB.wb ? 'No posts here.' : 'Nothing on the Whiteboard yet.'}</p>`;
  if (posts.length > shown.length || !noOlder.feed && all.length >= 50) {
    nb$('feedList').insertAdjacentHTML('beforeend', '<button class="more-btn" id="feedMore">Show older posts</button>'); const more = nb$('feedMore');
    more.addEventListener('click', () => { CH.feedLimit += 40; if (posts.length <= CH.feedLimit) loadOlder('feed'); renderFeed(true); }); if (posts.length > shown.length) autoLoad(more);
  }
  bindMsgActions(wrap); bindThreads(wrap);
  if (rin) { const ta = wrap.querySelector(`[data-rin="${rin}"]`); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } }
  if (keep) content.scrollTop = scroll; loadBriefs(); markConvRead('feed');
};
mountComposer = function (conv, host) {
  NB_OLD.mountComposer(conv, host); const f = conv === 'feed', b = k => host.querySelector(`[data-c="${k}"]`);
  b('photo').innerHTML = nbIcon('clip'); b('photo').setAttribute('aria-label', 'Photo or file'); b('voice').innerHTML = nbIcon('mic'); b('voice').setAttribute('aria-label', 'Voice note'); b('poll').textContent = 'Poll'; if (b('ann')) b('ann').textContent = 'Announce';
  if (f) host.querySelector('textarea').placeholder = 'Tell everyone something. Type @ and a name to give a task' + (me.canCut ? ', / to send cuttings.' : '.');
};

/* ---- Chats ---- */
renderChats = function () { NB_OLD.renderChats(); nb$('newChatBtn').textContent = 'New chat'; const g = nb$('newGroupBtn'); if (g) g.textContent = 'New group'; nb$('chatSearch').placeholder = 'Find in chats'; nb$('chatSearch').previousSibling.textContent = ''; };
renderChatPane = function (keep) {
  NB_OLD.renderChatPane(keep); const c = CH.open && convById(CH.open), head = document.querySelector('#chatPane .chat-pane-head'); document.body.classList.toggle('conv', !!c && currentView === 'chats');
  const e = document.querySelector('#chatPane > .chat-empty'); if (e) e.textContent = 'Choose a chat.';
  if (!c || !head || nb$('nbGive')) return;
  nb$('chatBack').innerHTML = nbIcon('back', 24); nb$('chatBack').setAttribute('aria-label', 'Back to chats');
  const to = (c.members || []).filter(id => id !== me.id); if (c.type !== 'direct' || !to.length) return;
  head.insertAdjacentHTML('beforeend', '<button type="button" class="nb2" id="nbGive">Give a task</button>'); nb$('nbGive').onclick = () => openTaskForm(null, to);
};
closeConv = function () { NB_OLD.closeConv(); document.body.classList.remove('conv'); };

/* ---- Settings ---- */
renderAdminBody = function () {
  const box = nb$('adminBody'), menu = nb$('meMenu'); if (menu.parentNode === box) document.querySelector('.me-wrap').append(menu);
  if (adminTab === 'account') { box.innerHTML = ''; box.append(menu); showMyStatus(); return; }
  if (adminTab === 'meet') { box.innerHTML = `<h3>Meet link</h3><p class="mut">${MEET ? escapeHtml(MEET) : 'No link yet.'}</p><p>Everybody joins with this link from Join Meet.</p><button type="button" class="nb1" id="nbMeet">${MEET ? 'Change the link' : 'Add the link'}</button>`; nb$('nbMeet').onclick = async () => { await editMeet(); if (adminTab === 'meet') renderAdminBody(); }; return; }
  NB_OLD.renderAdminBody();
};
setMeet = function (u) { NB_OLD.setMeet(u); nb$('meetBtn').textContent = MEET ? 'Join Meet' : 'Add Meet'; };
nb$('meetBtn').textContent = 'Join Meet'; Object.keys(LOG_ICON).forEach(k => { LOG_ICON[k] = ' '; });
drawQuickHint = (old => function () { old(); if (!nb$('quickAdd').value.trim()) nb$('quickHint').textContent = 'You can add @Name, tomorrow, 3pm, ₹2,700 or every week. Shift + Enter starts another task.'; })(drawQuickHint);
// On a phone a tap on Chats always shows the list; a notification or the Home list still opens the chat itself.
nb$('viewTabs').addEventListener('click', e => { if (e.target.closest('[data-view=chats]') && nbPhone() && CH.open) closeConv(); }, true);
/* ---- Back ---- */
window.appBack = (old => function () {
  const set = nb$('adminOverlay'), pop = document.querySelector('body > .overlay.show:not(#adminOverlay):not(#taskDetail)');
  if (nb$('lightbox') || nb$('suggestBox') || nb$('activePopMenu') || nb$('dialogOk')) return old();
  if (pop) { pop.remove(); return 'handled'; } if (set.classList.contains('show')) { closeAdmin(); return 'handled'; } if (nb$('taskDetail')) { nbShut(); return 'handled'; }
  if (!nb$('app').classList.contains('show')) return '';
  if (currentView === 'chats' && CH.open && nbPhone()) { closeConv(); return 'handled'; }
  if (currentView === 'feed' && Object.keys(THREAD.open).length) { THREAD.open = {}; renderFeed(true); return 'handled'; }
  if (currentView !== 'home') { switchView('home'); return 'handled'; } return '';
})(window.appBack);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && nb$('taskDetail') && !document.querySelector('body > .overlay.show:not(#adminOverlay):not(#taskDetail)') && !nb$('suggestBox')) nbShut(); });
/* ======================= end of the simpler TravalBook ======================= */
