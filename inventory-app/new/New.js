/* ===================== The simpler Inventory (see README.md in this folder) =====================
   Drawn over InventoryForm.html, laid out like the Shipment Manager, in its own colours: the data, the saving and every rule stay in the functions there. */
const NB = { tab: 'dashboard', view: 'list', f: 'all', sort: 'az', sel: '', busy: false, err: '', out: null, top: null, set: 'People', mine: [], all: [], q: '', rep: 0 };
const nb$ = id => document.getElementById(id), nbN = v => (Number(v) || 0).toLocaleString('en-IN');
const nbE = s => escapeHtml_(s).replace(/'/g, '&#39;');
const nbPhone = () => window.matchMedia('(max-width: 820px)').matches;
const nbMany = (n, one, many) => nbN(n) + ' ' + (Number(n) === 1 ? one : many || one + 's');
const NB_LOW = 50; // the same number as LOW_STOCK_THRESHOLD in Code.gs
const NB_SOON = 14; // "Running out": at the pace of the last 7 days the stock lasts this many days or fewer
const NB_IC = { dashboard: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6', snapshot: 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9', entry: 'M12 5v14M5 12h14', reports: 'M5 20V10M12 20V4M19 20v-7', myentries: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', out: 'M14 5H5v14h9M10 12h10M16 8l4 4-4 4', x: 'M6 6l12 12M18 6L6 18' };
const nbI = (n, s) => `<svg aria-hidden="true" width="${s || 22}" height="${s || 22}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${NB_IC[n]}"/></svg>`;
const nbPill = (t, c) => `<span class="np ${c || ''}">${t}</span>`;
const nbClean = m => String(m == null ? '' : m).replace(/^[^\w'"“(]+/, '');
const nbYmd = d => d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
const nbAgo = n => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d; };
const nbToday = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: nbPhone() ? 'short' : 'long' }).replace(',', '');
const nbAdmin = () => !!(currentUser && currentUser.isAdmin);
/** Which screens this person has (Portals: People → Permissions); nothing set there = as always. */
const nbCan = t => (t === 'admin' ? nbAdmin() || tvGiven('fav.e|pack.e') : t === 'editany' ? nbAdmin() || tvGiven('all.v') : tvMay({ dashboard: 'stock.v', snapshot: 'stock.v', entry: 'entry.e', addsku: 'new.e', reports: 'reports.v', myentries: 'mine.v' }[t] || 'stock.v'));
const nbSets = () => ['People', 'Favourites', 'Packaging'].filter(x => nbAdmin() || tvGiven({ Favourites: 'fav.e', Packaging: 'pack.e' }[x] || 'people.e'));
const nbKeep = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* no storage */ } };
try { if (localStorage.getItem('ti_stockview') === 'days') NB.view = 'days'; NB.set = sessionStorage.getItem('ti_set') || NB.set; } catch (e) { /* no storage */ }

/* ---- Frame ---- */
const NB_MENU = [['dashboard', 'Home'], ['snapshot', 'Stock'], ['entry', 'New entry'], ['reports', 'Reports'], ['myentries', 'Entries']];
const NB_NAME = { dashboard: 'Home', snapshot: 'Stock', entry: 'New entry', reports: 'Reports', myentries: 'Entries', editany: 'Entries', addsku: 'Settings', admin: 'Settings' };
(function () {
  const el = document.createElement('header'); el.id = 'nbTop';
  el.innerHTML = `<strong id="nbName">Inventory</strong><nav id="nbNav" aria-label="Main">${NB_MENU.map(([k, t]) => `<button type="button" data-go="${k}">${nbI(k)}<span>${t}</span></button>`).join('')}</nav>
    <div class="ntr"><input type="search" id="nbFind" placeholder="Find an item" aria-label="Find an item" autocomplete="off"><button type="button" id="nbSetB" class="ntb" aria-label="Settings">${nbI('gear')}<span>Settings</span></button><button type="button" id="nbOut" class="ntb" aria-label="Log out">${nbI('out')}<span>Log out</span></button></div>`;
  nb$('mainWrap').before(el);
  const T = id => nb$('tab-' + id + '-content'), put = (host, html) => host.insertAdjacentHTML('afterbegin', html);
  T('dashboard').innerHTML = '<div id="nbHome"></div>';
  // Stock: one search box for the list and for the day-by-day table (Ctrl+F still jumps to it)
  put(T('snapshot'), `<div class="nh"><h1>Stock</h1><div class="nbtns"><span id="nbFindIn"></span><select id="nbSort" aria-label="Order"><option value="az">A to Z</option><option value="soon">Runs out first</option><option value="few">Least stock first</option><option value="many">Most stock first</option></select><span id="nbDaySort"></span>
    <div class="nseg" role="group" aria-label="How to show the stock"><button type="button" data-view="list">List</button><button type="button" data-view="days">Day by day</button></div><button type="button" class="nb2" data-go="addsku">New item</button></div></div><div id="nbStock"></div>`);
  const q = nb$('snapshotSearchInput'); q.type = 'search'; q.placeholder = 'Find an item'; q.setAttribute('aria-label', 'Find an item'); nb$('nbFindIn').appendChild(q); nb$('nbDaySort').appendChild(nb$('snapshotSortSelect'));
  nb$('snapshotScrollWrap').insertAdjacentHTML('beforebegin', '<p class="mut nsm nleg"><i class="kn"></i>Has a note, point at it or tap it <i class="ki"></i>Stock came in <b class="kp">12</b>On machines <b class="kr">12</b>In repair</p>');
  // New entry
  const e = T('entry'), body = e.querySelector('.card-body'), lock = nb$('formLockWrapper');
  put(e, '<div class="nh"><div><h1>New entry</h1><p>Write down what left the godown or came in.</p></div></div>');
  const side = document.createElement('aside'); side.className = 'nbox'; side.innerHTML = '<h2>Stock after this entry</h2><div id="nbAfter"></div>'; body.appendChild(side);
  nb$('btnOut').innerHTML = '<b>Out</b><span>Sold, sent or used</span>'; nb$('btnIn').innerHTML = '<b>In</b><span>Received or returned</span>';
  nb$('confirmBtnOut').textContent = nb$('groupEditBtnOut').textContent = 'Out'; nb$('confirmBtnIn').textContent = nb$('groupEditBtnIn').textContent = 'In';
  lock.querySelector('.section-title').textContent = 'Items';
  nb$('multiCommentToggle').nextSibling.nodeValue = ' A separate comment for each item';
  nb$('entryCommentType').insertAdjacentHTML('beforebegin', '<div id="nbWhy" class="nchips" role="group" aria-label="Comment"></div>');
  lock.querySelector('.add-btn').textContent = 'Add an item';
  new MutationObserver(nbAfter).observe(nb$('skuList'), { childList: true, subtree: true, characterData: true }); nb$('skuList').addEventListener('input', nbAfter);
  // Reports: the choices on one side, the result on the other
  const r = T('reports'), rb = r.querySelector('.modal-body'); put(r, '<div class="nh"><h1>Reports</h1></div>');
  nb$('reportScopeFav').textContent = 'Favourites'; nb$('reportScopeAll').textContent = 'All items'; nb$('reportBtnOut').textContent = 'Went out'; nb$('reportBtnIn').textContent = 'Came in';
  rb.querySelectorAll('.form-group>label')[0].textContent = 'Items'; rb.querySelectorAll('.form-group>label')[1].textContent = 'What';
  rb.querySelector('.admin-row').insertAdjacentHTML('beforebegin', '<label>Days</label><div class="nchips" id="nbDays"><button type="button" data-days="6">7 days</button><button type="button" data-days="29">30 days</button><button type="button" data-days="month">This month</button><button type="button" data-days="last">Last month</button></div>');
  nb$('reportStartDate').setAttribute('aria-label', 'From'); nb$('reportEndDate').setAttribute('aria-label', 'To');
  const out = document.createElement('div'); out.id = 'nbRep'; ['reportLoadingWrap', 'reportsStatus', 'reportResultsWrap', 'reportDownloadFooter'].forEach(i => out.appendChild(nb$(i))); rb.after(out);
  nb$('generateReportBtn').textContent = 'Show report'; nb$('reportDownloadFooter').children[0].textContent = 'Download PDF'; nb$('reportDownloadFooter').children[1].textContent = 'Download Excel';
  // Entries: my own, and for admins everyone's
  ['myentries', 'editany'].forEach(k => put(T(k), `<div class="nh"><div><h1>Entries</h1><p>${k === 'myentries' ? 'Yours from the last 3 days. Each one can be changed once.' : 'Of all people, up to 7 days at a time.'}</p></div><div class="nseg nwho" role="group" aria-label="Whose entries"><button type="button" data-go="myentries">Mine</button><button type="button" data-go="editany">Everyone</button></div></div>`));
  T('editany').querySelector('.admin-row').insertAdjacentHTML('beforeend', '<input type="search" id="nbEntQ" placeholder="Find an item, person or comment" aria-label="Find an item, person or comment">');
  T('editany').querySelector('.admin-action-btn').textContent = 'Show';
  // Settings
  const s = document.createElement('div'); s.id = 'nbSet'; s.className = 'hidden'; s.innerHTML = '<div class="nh"><div><h1>Settings</h1><p id="nbMe"></p></div></div><div class="nset"><nav id="nbSetNav" aria-label="Settings"></nav><div id="nbSetBody"></div></div>';
  T('addsku').before(s); nb$('nbSetBody').append(T('addsku'), T('admin'));
  T('admin').querySelectorAll('.admin-section').forEach((x, i) => { x.dataset.set = ['People', 'People', 'People', 'Favourites', 'Packaging'][i]; x.querySelector('.admin-section-title').textContent = ['Add a person', 'Remove a person', 'People', 'Favourite items', 'Boxes and potlis'][i]; });
  T('admin').querySelector('[data-set=Favourites] .admin-action-btn').textContent = 'Add or remove'; T('admin').querySelector('[data-set=Packaging] .admin-action-btn').textContent = 'Link';
  nb$('adminActionsStep').append(...[2, 0, 1, 3, 4].map((x, i, l) => (l.n = l.n || [...T('admin').querySelectorAll('.admin-section')])[x]));
  // The words of the pop-ups and of the sign-in page, without pictures in them
  [['#confirmTypeOverlay h2', 'Is this right?'], ['#confirmTypeOverlay p', 'Check once more: did it go out or come in? Tap the other one to change it.'], ['#confirmTypeOverlay label', ''], ['#confirmTypeSubmitBtn', 'Yes, save'], ['#submitBtn', 'Save entry'], ['#resetPinOverlay h2', 'Reset PIN'], ['#resetPinOverlay .modal-submit-btn', 'Save'], ['#settingsOverlay h2', 'My PIN'], ['#settingsSaveBtn', 'Save'], ['#groupEditOverlay h2', 'Change entry'], ['#groupEditOverlay .add-btn', 'Add an item'], ['.btn-login-secondary', 'View the stock'], ['.public-snapshot-topbar .logo', 'Stock'], ['.public-snapshot-topbar .btn-topbar', 'Back to sign in']].forEach(([k, t]) => { const x = document.querySelector(k); x.textContent = t; if (!t) x.hidden = true; });
  nb$('groupEditMultiToggle').nextSibling.nodeValue = ' A separate comment for each item';
  document.querySelector('#confirmTypeOverlay p').insertAdjacentHTML('afterend', '<p class="nsum" id="nbSum"></p>');
  nb$('publicSnapshotSearchInput').placeholder = 'Find an item';

  const shell = nb$('appShell'); shell.addEventListener('click', nbClick);
  nb$('nbSetB').onclick = () => (nbCan('admin') ? showTab('admin') : nbCan('addsku') ? showTab('addsku') : openSettingsModal_()); nb$('nbOut').onclick = () => doLogout();
  nb$('nbFind').addEventListener('input', () => { q.value = nb$('nbFind').value; NB.f = 'all'; showTab('snapshot'); q.focus(); filterSnapshotRows('app'); });
  nb$('nbSort').onchange = () => { NB.sort = nb$('nbSort').value; nbStock(); };
  nb$('nbEntQ').oninput = () => { NB.q = nb$('nbEntQ').value.trim().toLowerCase(); nbEveryone(); };
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && NB.sel && !document.querySelector('.modal-overlay.open')) nbOpen(''); });
})();
function nbPlaceNav() { const n = nb$('nbNav'); if (nbPhone()) { if (n.parentNode !== nb$('appShell')) nb$('appShell').appendChild(n); } else if (n.parentNode !== nb$('nbTop')) nb$('nbName').after(n); }
function nbFrame() {
  nbPlaceNav(); const t = NB.tab, on = { editany: 'myentries' }[t] || t;
  document.querySelectorAll('#nbNav [data-go]').forEach(b => { if (b.dataset.go === on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); b.hidden = !nbCan(b.dataset.go) && !(b.dataset.go === 'myentries' && nbCan('editany')); });
  nb$('nbName').textContent = nbPhone() ? (t === 'dashboard' ? nbToday() : NB_NAME[t]) : 'Inventory';
  document.querySelectorAll('.nwho').forEach(x => { x.hidden = !nbCan('editany') || !nbCan('myentries'); }); document.querySelectorAll('.nwho [data-go]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.go === t)));
  const set = t === 'addsku' || t === 'admin'; nb$('nbFind').hidden = t === 'snapshot'; nb$('nbSet').classList.toggle('hidden', !set); if (set) nbSet();
}
window.addEventListener('resize', () => { if (currentUser) nbFrame(); });
showTab = window.showTab = (old => function (name, el) {
  if (!nbCan(name)) name = name === 'myentries' && nbCan('editany') ? 'editany' : ['dashboard', 'entry', 'myentries', 'editany', 'reports', 'addsku', 'admin'].find(nbCan) || 'dashboard';
  NB.tab = name; if (name !== 'snapshot') { NB.sel = ''; nb$('nbFind').value = ''; }
  old(name, el); nbFrame();
})(showTab);
function nbClick(e) {
  const b = e.target.closest('[data-go],[data-view],[data-f],[data-open],[data-take],[data-days],[data-why],[data-set],[data-edit],[data-do]'); if (!b || b.classList.contains('admin-section')) return;
  const d = b.dataset;
  if (d.open !== undefined) { if (NB.tab !== 'snapshot') { NB.f = 'all'; nb$('snapshotSearchInput').value = ''; NB.view = 'list'; NB.sel = d.open; showTab('snapshot'); } else nbOpen(NB.sel === d.open ? '' : d.open); }
  else if (d.take) nbTake(d.take, d.sku);
  else if (d.f) { NB.f = d.f; if (d.f === 'soon') NB.sort = nb$('nbSort').value = 'soon'; if (NB.tab !== 'snapshot') { nb$('snapshotSearchInput').value = ''; NB.view = 'list'; showTab('snapshot'); } else nbStock(); }
  else if (d.view) { NB.view = d.view; NB.sel = ''; nbKeep('ti_stockview', d.view); renderInventorySnapshot_('app'); nbStock(); }
  else if (d.days) nbDays(d.days, true);
  else if (d.why !== undefined) { const s = nb$('entryCommentType'); s.value = d.why; onEntryCommentTypeChange(); if (d.why === 'Others') nb$('entryComment').focus(); }
  else if (d.set) { NB.set = d.set; try { sessionStorage.setItem('ti_set', d.set); } catch (x) { /* no storage */ } if (NB.tab !== 'admin') showTab('admin'); else { showAdminStatus('adminActionStatus', '', ''); nbSet(); } }
  else if (d.edit !== undefined) { const g = (d.all ? NB.all : NB.mine).find(x => String(x.groupId) === d.edit); if (g) openGroupEditModal(g, !!d.all); }
  else if (d.do === 'pin') openSettingsModal_();
  else if (d.do === 'again') nbLoad();
  else if (d.go) showTab(d.go);
}

/* ---- Messages: the same words, without pictures in front; what was saved also shows at the bottom of the screen ---- */
let nbHintT = 0;
function nbHint(t, bad) { let x = nb$('nbToast'); if (!x) { x = document.createElement('div'); x.id = 'nbToast'; x.setAttribute('role', 'status'); document.body.appendChild(x); } x.textContent = t; x.className = 'on' + (bad ? ' bad' : ''); clearTimeout(nbHintT); nbHintT = setTimeout(() => { x.className = ''; }, 4000); }
showAdminStatus = (old => (id, m, t) => { old(id, nbClean(m), t); if (m && nb$(id)) nb$(id).style.display = ''; })(showAdminStatus);
showModalStatus = (old => (m, t) => { old(nbClean(m), t); if (m) nb$('modalStatus').style.display = ''; })(showModalStatus);
showConfirmTypeStatus = (old => (m, t) => old(nbClean(m), t))(showConfirmTypeStatus);
showStatus = (old => (m, t) => { if (t === 'success') { old('', ''); nbHint('Entry saved.'); } else old(nbClean(m), t); })(showStatus);

/* ---- What the screens show: the month's stock, what went out in 7 days, the top lists ---- */
function nbLoad() {
  if (NB.busy) return;
  NB.busy = true; let left = 3; const done = () => { if (--left) return; NB.busy = false; nbDraw(); };
  const ask = (fn, args, ok) => srv_().withSuccessHandler(r => { if (r && r.success) ok(r); else NB.err = nbClean((r && r.error) || 'Could not load.'); nbDraw(); done(); }).withFailureHandler(e => { NB.err = String((e && e.message) || e); done(); })[fn](...args);
  NB.err = '';
  ask('getInventorySnapshot', [], r => { snapshotDataCache_.app = r; NB.items = null; if (NB.tab === 'snapshot') renderInventorySnapshot_('app'); });
  ask('getDashboardData', [], r => { NB.top = r; });
  ask('getCustomRangeReport', [nbYmd(nbAgo(6)), nbYmd(nbAgo(0)), 'out', 'all'], r => { NB.out = {}; r.rows.forEach(x => { NB.out[String(x.sku).trim().toUpperCase()] = Number(x.qty) || 0; }); NB.items = null; });
}
function nbDraw() { if (!currentUser) return; if (NB.tab === 'dashboard') nbHome(); else if (NB.tab === 'snapshot') nbStock(); }
/** Every item with its newest stock, what is being made, and for how many days it lasts. */
function nbItems() {
  const d = snapshotDataCache_.app; if (!d) return []; if (NB.items) return NB.items;
  const has = v => v !== '' && v !== null && v !== undefined;
  return NB.items = d.rows.map(r => {
    const k = r.sku.trim().toUpperCase(), n = v => Number(v) || 0; let i = r.values.length - 1; while (i >= 0 && !has(r.values[i])) i--;
    const qty = i < 0 ? null : n(r.values[i]), out = NB.out ? NB.out[k] || 0 : null, days = out && qty !== null ? Math.max(0, qty) / (out / 7) : null;
    return { sku: r.sku, k, r, qty, out, days, prod: n((d.inProduction || {})[k]), rep: n((d.repairs || {})[k]), prodP: (d.inProductionParts || {})[k] || [], repP: (d.repairParts || {})[k] || [] };
  });
}
const nbIs = { all: () => true, soon: x => x.days !== null && x.days <= NB_SOON, low: x => x.qty !== null && x.qty > 0 && x.qty < NB_LOW, none: x => x.qty !== null && x.qty <= 0, made: x => x.prod > 0, rep: x => x.rep > 0 };
const nbSoonest = (a, b) => (a.days === null ? 1e9 : a.days) - (b.days === null ? 1e9 : b.days) || (b.out || 0) - (a.out || 0);
const nbLasts = x => x.days === null || x.qty <= 0 ? '' : x.days < 1 ? 'less than a day left' : 'about ' + nbMany(Math.floor(x.days), 'day') + ' left';
const nbSays = x => { const p = [nbLasts(x), x.out === null ? '' : x.out ? nbN(x.out) + ' went out in 7 days' : 'nothing went out in 7 days'].filter(Boolean).join(', '); return p.charAt(0).toUpperCase() + p.slice(1); };
const nbMark = x => (x.qty === null ? '' : x.qty < 0 ? nbPill('Below zero', 'bad') : x.qty === 0 ? nbPill('Out of stock', 'bad') : nbIs.soon(x) && x.days < 4 ? nbPill('Running out', 'bad') : nbIs.soon(x) ? nbPill('Running out', 'warn') : x.qty < NB_LOW ? nbPill('Low', 'warn') : '') + (x.prod ? nbPill(nbN(x.prod) + ' on machines') : '') + (x.rep ? nbPill(nbN(x.rep) + ' in repair', 'ok') : '');
const nbWrong = () => `<p class="nerr">${nbE(NB.err)} <button type="button" class="nlk" data-do="again">Try again</button></p>`;

/* ---- Home ---- */
loadDashboard_ = function () { nbHome(); nbLoad(); };
function nbHome() {
  const all = nbItems(), got = !!snapshotDataCache_.app, sum = k => all.reduce((a, x) => a + x[k], 0), soon = all.filter(nbIs.soon).sort(nbSoonest), hot = soon.filter(x => x.days < 4);
  const cells = [['Running out', NB.out && got ? soon.length : null, 'soon'], ['Out of stock', got ? all.filter(nbIs.none).length : null, 'none'], ['On machines', got ? sum('prod') : null, 'made'], ['In repair', got ? sum('rep') : null, 'rep']];
  const say = !got || !NB.out ? (NB.err ? '' : 'Loading…') : hot.length ? (hot.length === 1 ? nbE(hot[0].sku) + ' is' : nbMany(hot.length, 'item') + ' are') + ' finished or will be in 3 days.' : soon.length ? nbMany(soon.length, 'item') + ' will run out in the next two weeks.' : 'Nothing is running out.';
  const bars = (t, rows) => { const top = Math.max(1, ...(rows || []).map(r => r.qty)); return `<section class="ns"><h2>${t}</h2>${rows ? rows.map(r => `<button type="button" class="nbar" data-open="${nbE(r.sku)}"><span>${nbE(r.sku)}</span><b>${nbN(r.qty)}</b><i><u style="width:${Math.max(0, Math.round(r.qty / top * 100))}%"></u></i></button>`).join('') || '<p class="mut">Nothing in the last 7 days.</p>' : `<p class="mut">${NB.err ? 'Not loaded.' : 'Loading…'}</p>`}</section>`; };
  nb$('nbHome').innerHTML = `<div class="nh"><div><h1>${nbToday()}</h1><p>${say}</p></div></div>${NB.err ? nbWrong() : ''}
    <section class="nfig" aria-label="The stock now">${cells.map(c => `<button type="button" data-f="${c[2]}"><b>${c[1] === null ? '–' : nbN(c[1])}</b><span>${c[0]}</span></button>`).join('')}</section>
    <div class="n2"><div><section class="ns"><h2>Runs out first</h2>${soon.slice(0, 8).map(x => nbRow(x)).join('') || `<p class="mut">${got && NB.out ? 'Everything lasts longer than two weeks.' : NB.err ? 'Not loaded.' : 'Loading…'}</p>`}${soon.length > 8 ? `<button type="button" class="nlk" data-f="soon">Show all ${soon.length}</button>` : ''}</section></div>
    <aside><section class="nyel"><h2>Did stock move?</h2><p>Write it down now, so the count stays right.</p><div class="nbtns g2"><button type="button" class="nb1" data-take="Out">Goods out</button><button type="button" class="nb1" data-take="In">Goods in</button></div></section>
      ${bars('Went out most, 7 days', NB.top && NB.top.top5Shipped)}${bars('Came in most, 7 days', NB.top && NB.top.top5Incoming)}${bars('Most in stock', NB.top && NB.top.top5CurrentStock)}</aside></div>`;
}

/* ---- Stock ---- */
const nbRow = x => `<button type="button" class="nsr${NB.sel === x.sku ? ' on' : ''}" data-open="${nbE(x.sku)}"><span class="nt"><b>${nbE(x.sku)}</b><span>${nbE(nbSays(x))}</span></span><span class="nps">${nbMark(x)}</span><b class="nam">${x.qty === null ? '–' : nbN(x.qty)}</b></button>`;
loadInventorySnapshot = (old => function (scope) { if (scope !== 'app') { old(scope); return; } nbStock(); renderInventorySnapshot_('app'); nbLoad(); })(loadInventorySnapshot);
renderInventorySnapshot_ = (old => function (scope) {
  if (scope === 'app' && NB.view !== 'days') return;
  old(scope); const d = snapshotDataCache_[scope]; if (d) nb$(getSnapshotIds_(scope).monthLabel).textContent = 'Stock in ' + d.monthLabel.replace(' - ', ' ');
})(renderInventorySnapshot_);
filterSnapshotRows = (old => function (scope) { if (scope !== 'app' || NB.view === 'days') old(scope); if (scope === 'app') nbStock(); })(filterSnapshotRows);
function nbStock() {
  const days = NB.view === 'days', got = !!snapshotDataCache_.app, box = nb$('nbStock'); nb$('tab-snapshot-content').classList.toggle('days', days);
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === NB.view)));
  if (days) { box.innerHTML = NB.err ? nbWrong() : ''; if (!got && NB.err) nb$('snapshotLoading').textContent = 'Not loaded.'; return; }
  const all = nbItems(), q = nb$('snapshotSearchInput').value.trim().toUpperCase(), F = [['all', 'All'], ['soon', 'Running out'], ['low', 'Low'], ['none', 'Out of stock'], ['made', 'On machines'], ['rep', 'In repair']];
  const by = { az: (a, b) => a.k.localeCompare(b.k), soon: nbSoonest, few: (a, b) => (a.qty === null) - (b.qty === null) || a.qty - b.qty, many: (a, b) => (b.qty || 0) - (a.qty || 0) }[NB.sort];
  const rows = all.filter(nbIs[NB.f]).filter(x => !q || x.k.includes(q)).sort(by), one = NB.sel && all.find(x => x.k === NB.sel.trim().toUpperCase()), was = box.querySelector('.none'), y = was ? was.scrollTop : 0, sx = (box.querySelector('.nstg') || {}).scrollLeft || 0;
  box.innerHTML = `${NB.err ? nbWrong() : ''}<div class="nstg" role="group" aria-label="Which items">${F.map(([k, t]) => `<button type="button" data-f="${k}" aria-pressed="${NB.f === k}">${t} <span>${got && (k !== 'soon' || NB.out) ? all.filter(nbIs[k]).length : ''}</span></button>`).join('')}</div>
    <div class="nsp${one ? ' one' : ''}"><div class="nsl">${rows.map(nbRow).join('') || `<p class="mut npad">${got ? 'No item matches.' : NB.err ? 'Not loaded.' : 'Loading…'}</p>`}</div>${one ? nbOne(one, was && was.dataset.sku === one.sku) : ''}</div>`;
  box.querySelector('.nstg').scrollLeft = sx; const p = box.querySelector('.none'); if (p && was && was.dataset.sku === p.dataset.sku) p.scrollTop = y; document.body.classList.toggle('nbone', !!one);
}
function nbOpen(sku) { NB.sel = sku; nbStock(); if (!sku) document.body.classList.remove('nbone'); else { const b = document.querySelector('.none .nxb'); if (b) b.focus({ preventScroll: true }); } }
/** One item: how much there is, who is making it, and what happened on each day of the month. */
function nbOne(x, still) {
  const d = snapshotDataCache_.app, v = x.r.values, day = [], has = z => z !== '' && z !== null && z !== undefined;
  for (let i = v.length - 1; i >= 0; i--) { if (!has(v[i])) continue; let j = i - 1; while (j >= 0 && !has(v[j])) j--; const ch = j < 0 ? 0 : (Number(v[i]) || 0) - (Number(v[j]) || 0), note = String(x.r.notes[i] || '').trim(); if (ch || note) day.push([d.dates[i], Number(v[i]) || 0, ch, note]); }
  const who = (t, n, l) => (n ? `<section><h3>${t} <span class="mut">${nbN(n)}</span></h3>${l.map(p => `<div class="nin"><span>${nbE(p.who)}${p.due ? `<small class="${p.late ? 'bad' : ''}">${p.late ? 'Late, due ' : 'Due '}${nbE(p.due.split('-').reverse().join('-'))}</small>` : ''}</span><b>${nbN(p.qty)}</b></div>`).join('')}</section>` : '');
  return `<aside class="none${still ? '' : ' in'}" data-sku="${nbE(x.sku)}" aria-label="${nbE(x.sku)}"><div class="nsh"><div><h2>${nbE(x.sku)}</h2><p>${nbE(nbSays(x))}</p></div><button type="button" class="nxb" data-open="" aria-label="Close">${nbI('x')}</button></div>
    <div class="nbig"><b>${x.qty === null ? '–' : nbN(x.qty)}</b><span class="nps">${nbMark(x)}</span></div>
    <div class="nbtns g2"><button type="button" class="nb1" data-take="Out" data-sku="${nbE(x.sku)}">Goods out</button><button type="button" class="nb2" data-take="In" data-sku="${nbE(x.sku)}">Goods in</button></div>
    ${who('On machines', x.prod, x.prodP)}${who('In repair', x.rep, x.repP)}
    <section><h3>This month</h3>${day.map(([t, q, ch, note]) => `<div class="nday"><div><b>${nbE(t)}</b>${ch ? `<span class="${ch > 0 ? 'up' : 'dn'}">${ch > 0 ? '+' : '−'}${nbN(Math.abs(ch))}</span>` : ''}<span class="g"></span><b>${nbN(q)}</b></div>${note ? `<p>${nbE(note)}</p>` : ''}</div>`).join('') || '<p class="mut">No change this month.</p>'}</section></aside>`;
}
appBack = window.appBack = (old => function () {
  const up = document.querySelector('.modal-overlay.open,.idle-warning-overlay'); if (!up && NB.sel && NB.tab === 'snapshot') { nbOpen(''); return 'handled'; }
  return old();
})(appBack);

/* ---- New entry ---- */
/** From a button on Home or on an item: opens the entry, with the item already in it. */
function nbTake(type, sku) {
  const rows = [...document.querySelectorAll('#skuList .sku-row')], full = r => nb$('skuValue_' + r.id).value || nb$('qty_' + r.id).value, open = rows.filter(full);
  document.body.classList.remove('nbone'); showTab('entry');
  if (open.length && entryType !== type) { nbHint('Save or clear the entry that is open first.', true); return; }
  setType(type); if (!sku) return;
  if (!open.some(r => nb$('skuValue_' + r.id).value === sku)) { let r = rows.find(x => !full(x)); if (!r) { addSkuRow(); r = nb$('skuList').lastElementChild; } selectSKU(r.id, sku); }
}
onEntryCommentTypeChange = (old => function () {
  old(); const s = nb$('entryCommentType');
  nb$('nbWhy').innerHTML = [...s.options].filter(o => o.value).map(o => `<button type="button" data-why="${nbE(o.value)}" aria-pressed="${s.value === o.value}">${o.value === 'Others' ? 'Something else' : nbE(o.value.replace(/ (O|R)/, m => m.toLowerCase()))}</button>`).join('');
})(onEntryCommentTypeChange);
/** Beside the entry: the stock before and after, for each item. */
function nbAfter() {
  const by = {}; let n = 0; document.querySelectorAll('#skuList .sku-row').forEach(r => { const s = nb$('skuValue_' + r.id).value, q = parseInt(nb$('qty_' + r.id).value, 10) || 0, t = nb$('stockDisplay_' + r.id).textContent.trim(); if (!s) return; const x = by[s] = by[s] || { q: 0, now: null }; x.q += q; n += q; if (/^-?\d+(\.\d+)?$/.test(t)) x.now = Number(t); });
  const l = Object.keys(by), out = entryType === 'Out', html = l.length ? l.map(s => { const x = by[s], to = x.now === null ? null : x.now + (out ? -x.q : x.q); return `<div class="naf"><b>${nbE(s)}</b><span>${x.now === null ? '–' : nbN(x.now)} <i aria-label="becomes">→</i> <strong class="${to !== null && to < 0 ? 'bad' : ''}">${to === null ? '–' : nbN(to)}</strong></span></div>${to !== null && to < 0 ? '<p class="bad nsm">More goes out than there is.</p>' : ''}`; }).join('') + `<p class="ntot">${nbMany(l.length, 'item')}, ${nbMany(n, 'piece')} ${out ? 'out' : 'in'}</p>` : '<p class="mut">Pick an item and write how many.</p>';
  const more = out ? '<p class="mut nsm">Linked boxes and potlis go out by themselves.</p>' : ''; if (nb$('nbAfter').innerHTML !== html + more) nb$('nbAfter').innerHTML = html + more;
}
setType = (old => function (t, r) { old(t, r); nbAfter(); })(setType);
openConfirmTypeModal = (old => function () { old(); nbSum(); })(openConfirmTypeModal);
setConfirmType = (old => function (t) { old(t); nbSum(); })(setConfirmType);
setType(entryType); // Out is what an entry starts with: show it
function nbSum() { const p = pendingSubmitPayload; if (!p) return; nb$('nbSum').textContent = `${nbMany(p.items.length, 'line')}, ${nbMany(p.items.reduce((a, x) => a + x.qty, 0), 'piece')}, ${p.date.split('-').reverse().join('-')}: goods ${confirmedType === 'In' ? 'come in' : 'go out'}.`; }

/* ---- Reports ---- */
initReportsTab_ = (old => function () { old(); nbDays('6', true); })(initReportsTab_);
function nbDays(k, go) {
  const t = nbAgo(0), a = k === 'month' ? new Date(t.getFullYear(), t.getMonth(), 1) : k === 'last' ? new Date(t.getFullYear(), t.getMonth() - 1, 1) : nbAgo(Number(k)), b = k === 'last' ? new Date(t.getFullYear(), t.getMonth(), 0) : t;
  nb$('reportStartDate').value = nbYmd(a); nb$('reportEndDate').value = nbYmd(b); nbDaysOn(k); if (go) generateReport();
}
function nbDaysOn(k) { document.querySelectorAll('#nbDays button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.days === k))); }
['reportStartDate', 'reportEndDate'].forEach(i => nb$(i).addEventListener('change', () => nbDaysOn('')));
generateReport = window.generateReport = function () {
  const a = nb$('reportStartDate').value, b = nb$('reportEndDate').value, no = ++NB.rep, show = on => { nb$('reportLoadingWrap').style.display = on ? 'block' : 'none'; nb$('generateReportBtn').disabled = on; };
  if (!a || !b) { showAdminStatus('reportsStatus', 'Please select both start and end dates.', 'error'); return; }
  showAdminStatus('reportsStatus', '', ''); nb$('reportResultsWrap').style.display = nb$('reportDownloadFooter').style.display = 'none'; show(true);
  srv_().withSuccessHandler(r => {
    if (no !== NB.rep) return; show(false); hasGeneratedOnce = true;
    if (!r || !r.success) { showAdminStatus('reportsStatus', (r && r.error) || 'The report could not be made.', 'error'); return; }
    lastReportData = r; const top = Math.max(1, ...r.rows.map(x => x.qty)), sum = r.rows.reduce((s, x) => s + (Number(x.qty) || 0), 0);
    nb$('reportResultsList').innerHTML = `<div class="nrh"><h2>${nbN(sum)} ${sum === 1 ? 'piece' : 'pieces'} ${reportType === 'out' ? 'went out' : 'came in'}</h2><p class="mut">${nbMany(r.rows.length, 'item')}, ${nbE(r.dateRange)}</p></div>` + (r.rows.map(x => `<button type="button" class="nbar" data-open="${nbE(x.sku)}"><span>${nbE(x.sku)}</span><b>${nbN(x.qty)}</b><i><u style="width:${Math.max(0, Math.round(x.qty / top * 100))}%"></u></i></button>`).join('') || `<p class="mut">${reportScope === 'favorites' ? 'None of the favourite items moved in these days. Try "All items".' : 'Nothing moved in these days.'}</p>`);
    nb$('reportResultsWrap').style.display = ''; nb$('reportDownloadFooter').style.display = r.rows.length ? 'flex' : 'none';
  }).withFailureHandler(e => { if (no !== NB.rep) return; show(false); showAdminStatus('reportsStatus', String((e && e.message) || e), 'error'); }).getCustomRangeReport(a, b, reportType, reportScope);
};

/* ---- Entries ---- */
function nbGroups(list, all) {
  let day = ''; return list.map(g => {
    const n = [...new Set(g.items.map(i => i.sku))], t = n.slice(0, 3).join(', ') + (n.length > 3 ? ' and ' + (n.length - 3) + ' more' : ''), inn = g.type === 'In' || g.type === 'Inward', head = g.date !== day ? `<h3 class="ndh">${nbE(day = g.date)}</h3>` : '';
    const btn = g.edited && !all ? '<span class="mut nsm">Already changed</span>' : `<button type="button" class="nb2" data-edit="${nbE(g.groupId)}"${all ? ' data-all="1"' : ''}>Change</button>`;
    return `${head}<div class="nsr nent">${nbPill(inn ? 'In' : 'Out', inn ? 'ok' : 'bad')}<span class="nt"><b>${nbE(t)}</b><span>${nbE([g.timestamp, all ? g.employee : '', g.comment || 'no comment'].filter(Boolean).join(', '))}</span></span><b class="nam">${nbN(g.totalQty)}</b>${btn}</div>`;
  }).join('');
}
loadMyEntries = window.loadMyEntries = function () {
  if (NB.tab === 'editany') { loadAdminEditEntries(); return; } // after a change in everyone's list
  const el = nb$('myEntriesList'), who = myEntriesVerifiedEmployee_; el.innerHTML = '<p class="mut npad">Loading…</p>';
  srv_().withSuccessHandler(l => { if (who !== myEntriesVerifiedEmployee_) return; NB.mine = l || []; el.innerHTML = nbGroups(NB.mine) || '<p class="mut npad">You made no entries in the last 3 days.</p>'; }).withFailureHandler(e => { el.innerHTML = `<p class="nerr">${nbE((e && e.message) || e)}</p>`; }).getMyTodayEntries(who);
};
renderAdminEditEntries = function (l) { NB.all = l || []; nbEveryone(); };
function nbEveryone() { const q = NB.q, l = NB.all.filter(g => !q || [g.employee, g.comment].concat(...g.items.map(i => [i.sku, i.comment])).join('\n').toLowerCase().includes(q)); nb$('adminEditEntriesList').innerHTML = nbGroups(l, true) || `<p class="mut npad">${NB.all.length ? 'No entry matches.' : 'No entries on these days.'}</p>`; }

/* ---- Settings ---- */
function nbSet() {
  const now = NB.tab === 'addsku' ? 'New' : nbSets().includes(NB.set) ? NB.set : (NB.set = nbSets()[0] || 'People'), b = (t, s, at, on) => `<button type="button" ${at}${on ? ' aria-current="page"' : ''}><b>${t}</b><small>${s}</small></button>`;
  nb$('nbMe').textContent = 'Signed in as ' + currentUser.name + (nbAdmin() ? ', admin' : '');
  nb$('nbSetNav').innerHTML = (nbCan('addsku') ? b('New item', 'Single, combo or set', 'data-go="addsku"', now === 'New') : '') + (nbSets().includes('People') ? b('People', 'Logins and PINs', 'data-set="People"', now === 'People') : '') + (nbSets().includes('Favourites') ? b('Favourites', 'Items in the weekly report', 'data-set="Favourites"', now === 'Favourites') : '') + (nbSets().includes('Packaging') ? b('Packaging', 'Boxes that go out with an item', 'data-set="Packaging"', now === 'Packaging') : '') + b('My PIN', 'Change it', 'data-do="pin"');
  document.querySelectorAll('#adminActionsStep [data-set]').forEach(x => { x.hidden = x.dataset.set !== now; });
}
setNewSkuType = (old => function (t) { old(t); nb$('modalTitle').textContent = t === 'combo' ? 'New combo' : t === 'set' ? 'New set of one item' : 'New item'; })(setNewSkuType);
const nbJs = s => nbE(String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
renderAdminEmployeeList = function (rows) {
  const l = (rows || []).map(r => (typeof r === 'string' ? { name: r, disabled: false } : r));
  nb$('adminEmployeeList').innerHTML = l.map(e => `<div class="nsr nent"><span class="nt"><b>${nbE(e.name)}</b></span>${e.disabled ? nbPill('Disabled', 'bad') : nbPill('Active', 'ok')}<span class="nbtns"><button type="button" class="nb2" onclick="openResetPinModal_('${nbJs(e.name)}')">Reset PIN</button><button type="button" class="nb2" onclick="submitEmployeeStatus_(this, '${nbJs(e.name)}', ${!!e.disabled})">${e.disabled ? 'Enable' : 'Disable'}</button></span></div>`).join('');
  nb$('removeEmpSelect').innerHTML = '<option value="">Choose a person</option>' + l.map(e => `<option value="${nbE(e.name)}">${nbE(e.name)}</option>`).join('');
};
openResetPinModal_ = (old => function (n) { old(n); nb$('resetPinNameLabel').textContent = n; })(openResetPinModal_);
renderAdminFavoritesList = function (l) { nb$('adminFavoritesList').innerHTML = l.map(f => `<div class="nsr nent"><span class="nt"><b>${nbE(f)}</b></span><button type="button" class="nb2" onclick="quickRemoveFavorite('${nbJs(f)}')">Remove</button></div>`).join('') || '<p class="mut npad">No favourites yet.</p>'; };
renderAdminPackagingList = function (l) { nb$('adminPackagingList').innerHTML = (l || []).map(p => `<div class="nsr nent"><span class="nt"><b>${nbE(p.product)}</b></span><span class="nbtns">${p.items.map(i => `<button type="button" class="nb2 nun" title="Unlink" aria-label="Unlink ${nbE(i.sku)}" onclick="removePackagingLink_('${nbJs(p.product)}', '${nbJs(i.sku)}')">${nbE(i.sku)}${i.qty > 1 ? ' × ' + nbN(i.qty) : ''}${nbI('x', 16)}</button>`).join('')}</span></div>`).join('') || '<p class="mut npad">Nothing is linked yet.</p>'; };

showApp = window.showApp = (old => function () { nb$('snapshotSearchInput').value = nb$('nbFind').value = nb$('nbEntQ').value = NB.q = NB.sel = ''; NB.f = 'all'; old(); })(showApp);
doLogout = window.doLogout = (old => function () { document.body.classList.remove('nbone'); NB.mine = []; NB.all = []; nb$('myEntriesList').innerHTML = nb$('adminEditEntriesList').innerHTML = nb$('adminEmployeeList').innerHTML = ''; old(); })(doLogout);
