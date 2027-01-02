  /* ======================= The simpler Planner: Today · Plan · Orders · Stock =======================
   * A layer over Index.html (put in by new/build.mjs, just before the page starts). Every calculation, save and file
   * is still the code above: this only decides what is shown where. Old screens that stay are opened inside the new ones.
   */
  var NV = S.nv = { m: 'today', sub: '', plat: 'all', step: 1, wh: '', stage: 'ship', sel: '', oplat: '', q: '', page: 1, stock: 'out', set: '', more: {}, due: null };
  var OLD = { startApp: startApp, renderDash: renderDash, drawDash: drawDash, renderAdd: renderAdd, renderProj: renderProj, renderQc: renderQc, renderQcLog: renderQcLog,
    renderManLog: renderManLog, renderSettings: renderSettings, renderUsers: renderUsers, renderAccount: renderAccount, openModal: openModal, closeModal: closeModal, openCreate: openCreate,
    openAsk: openAsk, api: api, drawQc: drawQc, refreshPlanAfterRoChange: refreshPlanAfterRoChange, saveManual: saveManual, showLogin: showLogin };
  var NV_MENU = [['today', 'Today', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'], ['plan', 'Plan', 'M9 5h11M9 12h11M9 19h11M4 5h.01M4 12h.01M4 19h.01'],
    ['orders', 'Orders', 'M3 7h11v10H3zM14 10h4l3 3v4h-7M7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'], ['stock', 'Stock', 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9']];
  document.body.classList.add('nv');
  function shWh(w) { return String(w || '').replace(/ - Feeder( Warehouse)?| Feeder$/, ''); }
  function nvPhone() { return window.innerWidth <= 760; }
  function nvPill(t, c) { return '<span class="pill ' + (c || '') + '">' + t + '</span>'; }
  function nvIcon(d) { return '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>'; }
  function nvWait(n) { var h = ''; for (var i = 0; i < (n || 6); i++) h += '<div class="skr"><i></i><i></i><i></i></div>'; return '<div class="skel" aria-label="Loading">' + h + '</div>'; }
  function nvDay(d) { return new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }); }
  function nvDaysCls(d) { return d < 7 ? 'bad' : d < 15 ? 'warn' : 'ok'; }
  function nvFlash(sel) { var x = document.querySelector(sel); if (x) { x.classList.remove('flash'); void x.offsetWidth; x.classList.add('flash'); } }
  function nvShake(el) { if (!el) return; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); try { if (navigator.vibrate) navigator.vibrate([30, 40, 30]); } catch (e) { /* not on this phone */ } }

  /* ---- moving between the screens ---- */
  /** Which screens this person has (Portals: People → Permissions). Settings always has "My account". */
  function nvOk(m) { return m === 'plan' ? can('Planner') && tvMay('plan.e') : !/^(today|orders|stock)$/.test(m) || tvMay(m + '.v'); }
  function nvGo(m, set) {
    hidePlTip(); nvModalBack();
    Object.keys(set || {}).forEach(function (k) { NV[k] = set[k]; });
    if (!set || set.sub === undefined) NV.sub = '';
    if (!nvOk(m)) { m = (NV_MENU.filter(function (x) { return nvOk(x[0]); })[0] || ['settings'])[0]; NV.sub = ''; }
    if (m !== 'plan') NV.iq = ''; if (m !== 'orders') NV.q = ''; if ($('nvFind')) $('nvFind').value = NV.q;
    NV.m = m; S.calRedraw = null; $('bar').classList.add('hidden');
    document.body.setAttribute('data-nv', m); if (m !== 'orders') document.body.classList.remove('ordone');
    if (m === 'today') { S.tab = 'dash'; renderDash(); S.calRedraw = function () { drawDash(); }; }
    else if (m === 'plan') {
      if (NV.plat === 'swiggy' || NV.plat === 'zepto') { S.tab = NV.plat; renderQc(NV.plat); }
      else if (NV.plat === 'all') nvAll();
      else { S.tab = 'plan'; renderPlan(); }
    } else if (m === 'orders') {
      if (NV.sub === 'cal') { S.tab = 'dash'; renderDash(); }
      else if (NV.sub === 'pdf') { S.tab = 'add'; renderAdd(); }
      else if (NV.sub === 'plat') { S.tab = 'log'; S.logPlat = NV.oplat; (NV.oplat === 'manual' ? renderManLog : function () { renderQcLog(NV.oplat); })(); }
      else { S.tab = 'log'; S.logPlat = 'blinkit'; renderLog(); }
    } else if (m === 'stock') {
      if (NV.stock === 'make') { S.tab = 'proj'; renderProj(); }
      else { S.tab = 'dash'; renderDash(); S.calRedraw = function () { drawDash(); }; }
    } else nvSettings();
    nvNav(); window.scrollTo(0, 0);
  }
  /** The old names of the screens, still used by the code above. */
  go = function (tab) {
    if (NV.back) { var b = NV.back; NV.back = null; NV.hold = b.m === 'plan' && b.set.plat === 'blinkit' && !!load(DRAFT_FILES); nvGo(b.m, b.set); return; }
    if (tab === 'plan') nvGo('plan', { plat: 'blinkit' });
    else if (tab === 'swiggy' || tab === 'zepto') nvGo('plan', { plat: tab });
    else if (tab === 'log') nvGo('orders', S.logPlat && S.logPlat !== 'blinkit' ? { sub: 'plat', oplat: S.logPlat } : {});
    else if (tab === 'add') nvGo('orders', { sub: 'pdf' });
    else if (tab === 'proj') nvGo('stock', { stock: 'make' });
    else if (tab === 'settings' || tab === 'users' || tab === 'account') nvGo('settings', { set: tab === 'users' ? 'People' : tab === 'account' ? 'My account' : NV.set });
    else nvGo('today');
  };
  function nvNav() {
    var m = NV_MENU.filter(function (x) { return nvOk(x[0]); });
    if (!$('nvPill')) $('nav').innerHTML = '<span id="nvPill"></span>' + m.map(function (x) { return '<button data-m="' + x[0] + '">' + nvIcon(x[2]) + '<span>' + x[1] + '</span><b class="hidden"></b></button>'; }).join('');
    $('nav').classList.remove('hidden');
    $('nav').onclick = function (e) { var b = e.target.closest('[data-m]'); if (b) nvGo(b.getAttribute('data-m'), b.getAttribute('data-m') === 'orders' ? { q: '', sel: '' } : {}); };
    Array.prototype.forEach.call($('nav').querySelectorAll('button'), function (b) {
      var on = b.getAttribute('data-m') === NV.m; b.classList.toggle('on', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      if (on) { $('nvPill').style.width = b.offsetWidth + 'px'; $('nvPill').style.transform = 'translateX(' + b.offsetLeft + 'px)'; }
    });
    $('nvPill').style.opacity = NV.m === 'settings' ? 0 : 1; $('nvSet').classList.toggle('on', NV.m === 'settings');
  }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if ($('nvPill') && S.boot) nvNav(); });
  window.addEventListener('resize', function () { if ($('nvPill') && S.boot) nvNav(); });
  startApp = function () {
    if (!$('nvSet')) {
      var t = document.querySelector('.top'); t.querySelector('.t').innerHTML = 'Shipment Planner';
      t.insertBefore($('nav'), $('who'));
      $('who').insertAdjacentHTML('beforebegin', '<input type="search" id="nvFind" aria-label="Find an RO, item or warehouse" placeholder="Find an RO, item or warehouse" autocomplete="off">');
      $('who').insertAdjacentHTML('afterend', '<button id="nvSet">Settings</button>');
      $('nvSet').onclick = function () { nvGo('settings'); };
      $('nvFind').onkeydown = function (e) { if (e.key === 'Enter' && this.value.trim()) nvGo('orders', { q: this.value.trim(), oplat: '', page: 1, sel: '' }); if (e.key === 'Escape') { this.value = ''; if (NV.q && NV.m === 'orders') nvGo('orders', { q: '', sel: '' }); } };
    }
    $('nav').innerHTML = ''; NV.m = 'today'; var was = NV.back = nvWas(); OLD.startApp(); NV.back = null; if (was) nvWasOn(was);
    $('who').innerHTML = '<span title="' + esc(S.boot.user.role) + ' · build ' + PAGE_BUILD + '">' + esc(S.boot.user.name || S.boot.user.id) + '</span>';
    $('nav').innerHTML = ''; nvNav(); $('nvSet').classList.remove('hidden'); $('nvFind').classList.remove('hidden');
    nvDue();
  };
  showLogin = function (note) { try { sessionStorage.removeItem('nv_at'); } catch (e) { /* not kept */ } OLD.showLogin(note); if ($('nvSet')) { $('nvSet').classList.add('hidden'); $('nvFind').classList.add('hidden'); } document.body.setAttribute('data-nv', 'login'); if ($('askBtn')) $('askBtn').remove(); };
  /** Screens of the old page keep their own drawing; the new heading goes above them. */
  function nvHead(html) { $('app').insertAdjacentHTML('afterbegin', html); nvWire(); }
  function nvSeg(id, list, cur) {
    var i = 0; list.forEach(function (x, k) { if (x[0] === cur) i = k; });
    return '<div class="nseg" id="' + id + '" role="group" style="--n:' + list.length + ';--i:' + i + '"><i></i>' + list.map(function (x) { return '<button data-v="' + x[0] + '" aria-pressed="' + (x[0] === cur) + '">' + x[1] + '</button>'; }).join('') + '</div>';
  }
  function nvSegOn(id, fn) {
    var s = $(id); if (!s) return;
    s.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return; var bs = Array.prototype.slice.call(s.querySelectorAll('button')), i = bs.indexOf(b);
      s.style.setProperty('--i', i); bs.forEach(function (x) { x.setAttribute('aria-pressed', x === b); }); setTimeout(function () { fn(b.getAttribute('data-v')); }, 120);
    };
  }
  function nvWire() {
    nvSegOn('nvPlat', function (v) { nvGo('plan', { plat: v }); });
    nvSegOn('nvStock', function (v) { nvGo('stock', { stock: v }); });
    var b = $('nvBack'); if (b) b.onclick = function () { nvGo(b.getAttribute('data-to') || 'orders', {}); };
  }
  function nvPlatSeg() { return nvSeg('nvPlat', [['all', 'All'], ['blinkit', 'Blinkit'], ['swiggy', 'Swiggy'], ['zepto', 'Zepto'], ['other', 'Other']], NV.plat); }
  renderQc = function (p) { OLD.renderQc(p); nvHead('<div class="nh"><h1>' + QC_NAMES[p] + ' POs</h1>' + nvPlatSeg() + '</div>'); };
  qcOpenPo = function (p, po) { nvGo('orders', { sel: p + '|' + po, stage: '', oplat: '', q: '' }); };
  renderProj = function () { if (S.proj) { S.proj.week = 0; S.proj.model = 'new'; } OLD.renderProj(); ['pModel', 'pWeek'].forEach(function (x) { if ($(x)) $(x).parentNode.style.display = 'none'; }); nvHead('<div class="nh"><h1>What to make</h1>' + nvStockSeg() + '</div>'); };
  renderQcLog = function (p) { OLD.renderQcLog(p); nvHead(nvBackHead(QC_NAMES[p] + ' POs')); };
  renderManLog = function () { OLD.renderManLog(); nvHead(nvBackHead('Orders planned by hand')); };
  function nvBackHead(t) { return '<div class="nh"><h1><button id="nvBack" class="back" aria-label="Back to orders">' + nvIcon('M15 5l-7 7 7 7') + '</button>' + t + '</h1></div>'; }

  /* ---- Today ---- */
  renderDash = function () { OLD.renderDash(); var b = $('dashOut'); if (b && b.textContent === 'Loading…') { b.className = ''; b.innerHTML = nvWait(8); } };
  drawDash = function () {
    var b = $('dashOut'); if (!b) return; b.className = '';
    if (NV.m === 'today') nvToday(b); else if (NV.m === 'orders' && NV.sub === 'cal') nvCal(b); else if (NV.m === 'stock') nvStockDraw(b); else OLD.drawDash();
  };
  function nvCalc() {
    var d = S.dash; if (!d || !d.meta || !d.rows || !d.rows.length) return { rows: [], el: 0, dsi: null };
    var c = dashCalc(d), oq = {}, ns = {};
    // Planned without RO: on its way at Blinkit, but no open RO in the RO Log explains it (the same sum as on the old Dashboard).
    (d.openROs || []).forEach(function (x) { if (x.status === 'Planned' || x.status === 'Created') { var k = PlanCore.whNorm(x.wh) + '|' + Number(x.item); oq[k] = (oq[k] || 0) + sentQty(x);
      // Not sent: the RO is here, but the Shipment Manager shipped less than ordered after the plan was made. The plan still counts the
      // full RO as on its way (the next plan leaves the part not sent out by itself), so that part is not an error of the RO Log.
      if (x.shortQty > 0 && x.updatedAt > d.meta.at) (ns[k] = ns[k] || []).push(x); } });
    c.rows.forEach(function (r) { var on = (r.planned || 0) + (r.shipped || 0), have = oq[PlanCore.whNorm(r.wh) + '|' + Number(r.item)] || 0; r.on = on; r.have = have; r.noRo = on > 0 ? Math.max(0, on - have) : 0;
      r.nsRos = ns[PlanCore.whNorm(r.wh) + '|' + Number(r.item)] || []; r.unsent = Math.min(r.noRo, r.nsRos.reduce(function (a, x) { return a + x.shortQty; }, 0)); r.noRo -= r.unsent; });
    return c;
  }
  /** Asks the Shipment Manager which of the due ROs / POs have a shipment (packed) or are dispatched. */
  function nvDue(force) {
    if (NV.dueAt && Date.now() - NV.dueAt < 60000 && !force) return; NV.dueAt = Date.now();
    var qcP = S.qc || (S.dash && S.dash.qc) ? Promise.resolve() : api('getQc', S.token).then(function (r) { S.qc = r; }, function () {});
    qcP.then(function () {
      var nos = bellItems().filter(function (x) { return !x.man; }).map(function (x) { return x.no; }).filter(Boolean);
      return nos.length ? api('dueCheck', S.token, nos) : { linked: true, by: {} };
    }).then(function (r) { NV.due = r; if (NV.m === 'today' && $('dashOut') && S.dash) drawDash(); nvCount(); }, function () { nvCount(); });
  }
  function nvDueList() {
    return bellItems().map(function (x) {
      var s = x.no && NV.due && NV.due.by && NV.due.by[x.no];
      x.done = !!(s && s.dispatch && s.dispatch <= today()); x.packed = !!s; x.checked = !!(NV.due && NV.due.linked); return x;
    }).filter(function (x) { return !x.done; }).sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : b.units - a.units; });
  }
  function nvCount() {
    var n = nvDueList().filter(function (x) { return x.k !== 'tom'; }).length, b = $('nav').querySelector('[data-m=today] b'); if (b) { b.textContent = n; b.classList.toggle('hidden', !n); nvNav(); } // the badge moves the buttons, so the yellow mark is measured again
  }
  function nvJobs(key, title, rows, note) {
    if (!rows.length) return '';
    var all = NV.more[key], show = all ? rows : rows.slice(0, 5);
    return '<section class="job"><h2>' + title + ' <span class="muted">' + rows.length + '</span></h2>' + (note ? '<p class="muted">' + note + '</p>' : '') + show.map(function (r) {
      return '<div class="jr"><div class="jt"><b>' + r.t + '</b><span class="muted">' + r.s + '</span></div>' + (r.p || '') + '<div class="ja">' + r.a + '</div></div>';
    }).join('') + (rows.length > 5 ? '<button class="lnk" data-more="' + key + '">' + (all ? 'Show fewer' : 'Show all ' + rows.length) + '</button>' : '') + '</section>';
  }
  /** The reason from the Shipment Manager, e.g. "Other: box issue" → "Box issue". */
  function nvReason(s) { s = String(s || '').replace(/^Other:\s*/i, '').trim(); return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : 'No reason given'; }
  function nvToday(box) {
    var d = S.dash || {}, c = nvCalc(), t = today(), due = nvDueList(), groups = roGroups((S.boot.openROs || []).filter(function (r) { return r.status === 'Created' || r.status === 'Planned'; }));
    var P = { B: 'Blinkit', S: 'Swiggy', Z: 'Zepto' }, edit = canOrder();
    var open = function (g) { return '<button class="btn" data-ro="' + esc(g.key) + '">Open</button>'; };
    var shipRow = function (x) {
      var g = x.p === 'B' ? groups.filter(function (y) { return y.wh === x.wh && y.units === x.units && dispatchOf(y) === x.d && (y.roNo || '') === (x.no || ''); })[0] : null, late = Math.round((new Date(t) - new Date(x.d)) / 864e5);
      return { t: esc(shWh(x.wh)) + ', ' + fmt(x.units) + ' units', s: (x.man ? esc(x.man) : P[x.p]) + (x.no ? ' ' + esc(x.no) : ', no number yet') + (x.appt ? ' · appointment ' + prettyDate(x.appt) : ''),
        p: (late > 0 ? nvPill(late + ' day' + (late > 1 ? 's' : '') + ' late', 'bad') : x.k === 'over' ? nvPill('Appointment passed', 'bad') : '') + (x.man || !x.checked ? '' : x.packed ? nvPill('Packed', 'ok') : nvPill('Not packed', 'warn')),
        a: g ? open(g) : '<button class="btn" data-plat="' + (x.man ? 'manual' : x.p === 'S' ? 'swiggy' : 'zepto') + '">Open</button>' };
    };
    var gr = function (list, sub, act) { return list.map(function (g) { return { t: esc(shWh(g.wh)) + ', ' + fmt(g.units) + ' units', s: sub(g), a: act ? act(g) : open(g) }; }); };
    var pdf = function (g) { return (edit ? '<button class="btn" data-go="pdf">Add R.O. PDF</button>' : '') + open(g); };
    var ship = due.filter(function (x) { return x.k !== 'tom'; }), tom = due.filter(function (x) { return x.k === 'tom'; });
    var made = groups.filter(function (g) { return g.status === 'Created' && !g.shippedOn; });
    var noNum = made.filter(function (g) { return !g.roNo; }), passed = groups.filter(function (g) { return g.status === 'Created' && g.appt && g.appt < t; }).sort(function (a, b) { return a.appt < b.appt ? -1 : 1; });
    var noAp = made.filter(function (g) { return g.roNo && !g.appt && g.roDate && g.roDate <= addDays(t, -3); }), draft = groups.filter(function (g) { return g.status === 'Planned'; });
    var noRo = c.rows.filter(function (r) { return r.noRo > 0; }).sort(function (a, b) { return b.noRo - a.noRo; });
    var unsent = c.rows.filter(function (r) { return r.unsent > 0; }).sort(function (a, b) { return b.unsent - a.unsent; });
    var by = {}; c.rows.forEach(function (r) { if (r.rate > 0 && r.days != null && r.days < 7) by[r.wh] = (by[r.wh] || 0) + 1; });
    var low = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; });
    var load = {}, cap = dConf().cap; groups.concat(S.dash && S.dash.qc ? qcCalItems() : [], manCalItems()).forEach(function (x) { var k = x.ship || dispatchOf(x); if (!k) return; if (k < t && !x.shippedOn) k = t; load[k] = (load[k] || 0) + x.units; });
    var days = []; for (var i = 0, k = t; days.length < 6 && i < 12; i++, k = addDays(k, 1)) if (isWorkDay(k)) days.push(k);
    var top = Math.max(cap, Math.max.apply(null, days.map(function (x) { return load[x] || 0; })));
    var body = nvJobs('ship', 'To ship', ship.map(shipRow), NV.due && !NV.due.linked ? 'The Shipment Manager is not linked, so packed orders are not marked.' : '') +
      nvJobs('noro', 'Planned without RO', noRo.map(function (r) { return { t: esc(skuOf(r.item) || 'Item ' + r.item) + ', ' + esc(shWh(r.wh)), s: fmt(r.on) + ' on the way at Blinkit · ' + fmt(r.have) + ' in our ROs', p: nvPill(fmt(r.noRo) + ' without RO', 'bad'), a: '<button class="btn" data-noro="' + esc(r.wh) + '|' + r.item + '|' + r.noRo + '">Fix</button>' }; })) +
      nvJobs('unsent', 'Not sent', unsent.map(function (r) {
        var g = groups.filter(function (y) { return y.lines.some(function (l) { return l.key === r.nsRos[0].key; }); })[0];
        return { t: esc(skuOf(r.item) || 'Item ' + r.item) + ', ' + esc(shWh(r.wh)), s: r.nsRos.map(function (x) { return (x.roNo ? 'RO ' + esc(x.roNo) : 'RO without a number') + ' · ' + esc(nvReason(x.shortNote)); }).join('<br>'), p: nvPill(fmt(r.unsent) + ' units', 'warn'), a: g ? open(g) : '' };
      }), 'The RO is here, but these units did not go out with it. They leave this list with the next plan.') +
      nvJobs('num', 'RO number missing', gr(noNum, function (g) { return esc(g.groups.join(' + ')) + ' · made ' + prettyDate(g.roDate); }, pdf)) +
      nvJobs('past', 'Appointment passed', gr(passed, function (g) { return (g.roNo ? 'RO ' + esc(g.roNo) + ' · ' : '') + 'appointment was ' + prettyDate(g.appt); })) +
      nvJobs('noap', 'No appointment yet', gr(noAp, function (g) { return 'RO ' + esc(g.roNo) + ' · made ' + prettyDate(g.roDate); }), 'Made 3 or more days ago.') +
      nvJobs('draft', 'Drafts', gr(draft, function (g) { return esc(g.groups.join(' + ')) + ' · saved ' + prettyDate(g.roDate) + ', not on Blinkit yet'; })) +
      nvJobs('tom', 'Next dispatch day', tom.map(shipRow));
    var plan = d.meta ? 'Stock and days are from the plan made ' + new Date(d.meta.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + (d.meta.by ? ' by ' + esc(d.meta.by) : '') + '.' : 'No plan has been made yet.';
    box.innerHTML = '<div class="nh"><div><h1>' + new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }) + '</h1><p class="muted">' + (ship.length ? ship.length + ' order' + (ship.length > 1 ? 's' : '') + ' to ship today.' : 'Nothing left to ship today.') + (noRo.length ? ' ' + noRo.length + ' item' + (noRo.length > 1 ? 's are' : ' is') + ' planned without an RO.' : '') + '</p></div>' +
      (edit ? '<button class="btn p big" data-go="plan">Start today\'s plan</button>' : '') + '</div><div class="two"><div>' + (body || '<p class="muted">Nothing needs you right now.</p>') + '</div><aside>' +
      '<section class="load"><h2>Units leaving' + infoQ('A full bar is a full day, ' + fmt(cap) + ' units.') + '</h2><div class="bars">' + days.map(function (x) { var u = load[x] || 0; return '<div class="' + (x === t ? 'now' : '') + (u > cap ? ' over' : '') + '"><span>' + fmt(u) + '</span><i><u style="height:' + Math.round(u / top * 100) + '%"></u></i><b>' + (x === t ? 'Today' : DOW[new Date(x + 'T12:00:00').getDay()] + ' ' + Number(x.slice(8))) + '</b></div>'; }).join('') + '</div><button class="lnk" data-go="cal">Open the calendar</button></section>' +
      nvJobs('low', 'Running out', low.map(function (w) { return { t: esc(shWh(w)), s: by[w] + ' item' + (by[w] > 1 ? 's' : '') + ' under 7 days', a: '<button class="btn" data-low="' + esc(w) + '">See</button>' }; })) + '<p class="muted small">' + plan + '</p></aside></div>';
    box.onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return; var a = function (n) { return b.getAttribute('data-' + n); };
      if (a('more')) { NV.more[a('more')] = !NV.more[a('more')]; drawDash(); }
      else if (a('go') === 'plan') nvGo('plan', { plat: 'blinkit', step: 1 }); else if (a('go') === 'pdf') nvGo('orders', { sub: 'pdf' }); else if (a('go') === 'cal') nvGo('orders', { sub: 'cal' });
      else if (a('ro')) nvGo('orders', { sel: a('ro'), q: '', stage: '', oplat: '' });
      else if (a('plat')) nvGo('orders', { sub: 'plat', oplat: a('plat') });
      else if (a('noro')) nvFix(a('noro')); else if (a('low')) nvGo('stock', { stock: 'out', swh: a('low'), splat: 'blinkit', page: 1 });
    };
    nvCount();
  }
  /** Fix "Planned without RO": the RO PDF screen, with the item filled in for adding it by hand. */
  function nvFix(v) {
    var p = v.split('|'); S.manual = [{ item: p[1], qty: p[2] }]; nvGo('orders', { sub: 'pdf' });
    if (!$('mWh')) return; $('mWh').value = p[0]; if ($('mWh').value !== p[0]) $('mWh').value = ''; $('mWh').closest('details').open = true;
    $('app').querySelector('.nh').insertAdjacentHTML('afterend', '<div class="msg info">' + esc(skuOf(p[1]) || p[1]) + ' at ' + esc(shWh(p[0])) + ': ' + fmt(Number(p[2])) + ' units on their way have no RO here. Add the R.O. PDF if you have it. If not, check the quantity below and save it by hand.</div>');
    if (!canOrder()) return;
    $('app').querySelector('.msg.info').insertAdjacentHTML('afterend', '<div class="msg info mvh"><span>Did Blinkit move one of your ROs to another warehouse?</span><button class="btn p" id="mvAny">Move an RO</button></div>');
    $('mvAny').onclick = function () { nvMove('', p[0], p[1]); };
  }
  /** Blinkit moved an RO to another warehouse under a new number: one save moves it here, in the Blinkit Sheet and in the Shipment Manager. */
  function nvMove(no, to, item) {
    var by = {}, city = function (w) { return shWh(w).trim().split(/\s+/)[0].toLowerCase(); }, back = !no, okGst = false;
    (S.boot.openROs || []).forEach(function (r) { var n = String(r.roNo || '').trim(); if (!n) return; var x = by[n] = by[n] || { no: n, wh: r.wh, units: 0, items: 0, out: false, d: r.shippedOn || r.roDate || '', has: false }; x.units += Number(r.qty || 0); x.items++; if (r.shippedOn) x.out = true; if (item && Number(r.item) === Number(item)) x.has = true; });
    if (no && !by[String(no).trim()]) { toast('RO ' + no + ' is not open any more.', 5000); return; } no = String(no || '').trim();
    // Not the ROs already at that warehouse; first those with this item, of the same city, already shipped.
    var ros = Object.keys(by).map(function (k) { return by[k]; }).filter(function (x) { return x.no === no || !to || PlanCore.whNorm(x.wh) !== PlanCore.whNorm(to); }), rank = function (x) { return (to && city(x.wh) === city(to) ? 4 : 0) + (x.has ? 2 : 0) + (x.out ? 1 : 0); };
    ros.sort(function (a, b) { return rank(b) - rank(a) || shWh(a.wh).localeCompare(shWh(b.wh)) || (a.d < b.d ? 1 : -1); });
    if (!ros.length) { toast('There is no open RO to move.', 5000); return; }
    openModal('<div class="pou mv"><h2>Move an RO to another warehouse' + infoQ('For an RO that Blinkit itself moved, with the same quantities. Changes Orders, the Blinkit Sheet and the Shipment Manager together. Dates, shipped quantities and the invoice number stay. Stock is not taken again.') + '</h2>' +
      '<label>Which RO moved?<select id="mvRo"><option value="">Choose…</option>' + ros.map(function (x) { return '<option value="' + esc(x.no) + '"' + (x.no === no ? ' selected' : '') + '>' + esc(shWh(x.wh)) + ' · ' + esc(x.no) + ' · ' + fmt(x.units) + ' units</option>'; }).join('') + '</select></label><p class="muted small" id="mvInfo"></p>' +
      '<label>Moved to which warehouse?<select class="mvW"></select></label><label>New RO number<input type="text" id="mvNo" inputmode="numeric" autocomplete="off"></label><div id="mvAsk"></div>' +
      '<div id="mvMsg" aria-live="polite"></div>' +
      '<div class="pf"><button class="btn" id="mvX">Cancel</button><button class="btn p" id="mvGo">Move everything</button></div></div>');
    $('modalBox').style.maxWidth = '520px'; var box = $('modalBox'), w = box.querySelector('.mvW'), go = $('mvGo'), say = function (t, k) { $('mvMsg').innerHTML = t ? msgs([t], k || 'bad') : ''; };
    var again = function () { okGst = false; $('mvAsk').innerHTML = ''; go.textContent = 'Move everything'; say(''); };
    var pickRo = function (want) {
      no = $('mvRo').value; var x = by[no], v = want || w.value;
      $('mvInfo').textContent = x ? 'Now at ' + shWh(x.wh) + ' · ' + x.items + ' item' + (x.items > 1 ? 's' : '') + ' · ' + (x.out ? 'shipped ' + prettyDate(x.d) : 'not shipped yet') : '';
      w.innerHTML = '<option value="">Choose…</option>' + (S.boot.warehouses || []).filter(function (y) { return !x || PlanCore.whNorm(y) !== PlanCore.whNorm(x.wh); }).map(function (y) { return '<option value="' + esc(y) + '"' + (PlanCore.whNorm(y) === PlanCore.whNorm(v || '') ? ' selected' : '') + '>' + esc(shWh(y)) + '</option>'; }).join('');
      again();
    };
    pickRo(to); $('mvRo').onchange = function () { pickRo(''); }; w.onchange = again; $('mvX').onclick = closeModal; $(no ? 'mvNo' : 'mvRo').focus();
    go.onclick = function () {
      var n = $('mvNo').value.replace(/\s+/g, ''), sm = box.querySelector('.mvS');
      if (!no) { nvShake($('mvRo')); say('Choose the RO that moved.'); return; }
      if (!w.value) { nvShake(w); say('Choose the new warehouse.'); return; }
      if (!/^\d{6,20}$/.test(n) || n === String(no).trim()) { nvShake($('mvNo')); say(n === String(no).trim() ? 'This is the old RO number. Enter the new one.' : 'Enter the new RO number, digits only.'); return; }
      if (sm && !sm.value) { nvShake(sm); say('Choose the warehouse in the Shipment Manager.'); return; }
      say(''); go.disabled = $('mvX').disabled = true; go.textContent = 'Moving…';
      // After the saves that are still on their way.
      SQ.chain.then(function () { return apiCall('moveRo', [S.token, { roNo: no, newNo: n, wh: w.value, smWh: sm ? sm.value : '', okGst: okGst }]); }).then(function (r) {
        if (r.ask) {
          go.disabled = $('mvX').disabled = false; go.textContent = 'Move everything';
          if (r.ask === 'gst') { okGst = true; go.textContent = 'Move anyway'; say(r.message, 'warn'); } else { $('mvAsk').innerHTML = '<label>Warehouse in the Shipment Manager' + poSel('mvS', 0, r.warehouses, '') + '</label>'; say(r.message, 'warn'); }
          return;
        }
        closeModal(); SQ.v++; adoptServer(r); S.tidyWanted = true; NV.busyOn = '';
        toast('RO ' + no + ' is now RO ' + n + ' at ' + shWh(r.wh) + '.' + (r.warnings.length ? ' ' + r.warnings.join(' ') : ''), r.warnings.length ? 12000 : 5000);
        if (back) nvGo('stock', { stock: 'noro' }); else { var c = nvCards(true).filter(function (x) { return x.p === 'blinkit' && String(x.no) === n; })[0]; if (c) NV.sel = c.key; drawLog(); }
      }, function (e) { go.disabled = $('mvX').disabled = false; go.textContent = okGst ? 'Move anyway' : 'Move everything'; say(e.message); });
    };
  }
  renderAdd = function () {
    OLD.renderAdd();
    var up = $('pdfUpCard'), dm = $('dummyIn').closest('.card'); up.open = true; $('app').insertBefore(up, dm); $('app').appendChild(dm);
    up.querySelector('h2').textContent = 'Add R.O. PDFs'; dm.querySelector('h2').firstChild.data = 'Dummy RO Invoice';
    nvHead(nvBackHead('Add orders'));
  };

  /* ---- Plan → All: the open POs of Blinkit, Swiggy and Zepto per SKU, and the weeks they ship in ---- */
  /** The last day of this week (Sunday), the next and the one after. */
  function nvAllEnds() { var t = today(), e = addDays(t, (7 - new Date(t + 'T12:00:00').getDay()) % 7); return [e, addDays(e, 7), addDays(e, 14)]; }
  /**
   * One row per our SKU (Blinkit by its TI SKU, Swiggy / Zepto by SKU mapping; a code not linked keeps its own row). Open = made on
   * Blinkit, or in the Swiggy / Zepto tab, and not shipped. The day is the shipping date of the Sheet (Blinkit: the RO's dispatch
   * day; Swiggy / Zepto: Shipping Date), else the day in the calendar, which follows the appointment. A passed day is in week 1.
   */
  function nvAllRows() {
    var by = {}, ends = nvAllEnds();
    var add = function (key, sku, no, l) {
      var x = by[key] = by[key] || { key: key, sku: sku, no: no, t: 0, p: { B: 0, S: 0, Z: 0 }, w: [0, 0, 0], late: 0, none: 0, lines: [] };
      l.w = !l.d ? 'none' : l.d <= ends[0] ? 0 : l.d <= ends[1] ? 1 : l.d <= ends[2] ? 2 : 'later';
      x.t += l.q; x.p[l.p] += l.q; if (l.w === 'none') x.none += l.q; else if (l.w === 'later') x.late += l.q; else x.w[l.w] += l.q; x.lines.push(l);
    };
    (S.boot.openROs || []).forEach(function (r) {
      var q = r.status === 'Created' && !isShipped(r) ? sentQty(r) : 0; if (!q) return;
      add('t:' + tiKey(r.item, r.sku), tiName(r.item, r.sku) || 'Item ' + r.item, '', { p: 'B', wh: shWh(r.wh), po: r.roNo || '', q: q, d: dispatchOf(r), b: r.batch });
    });
    Object.keys(QC_NAMES).forEach(function (p) {
      qcCalc(p).open.forEach(function (po) { po.lines.forEach(function (l) {
        var our = qcOurOf(p, l.code) || qcSuggest(l.name); if (!l.qty) return;
        add(our ? 't:' + tiNorm(our) : 'q:' + p + l.code, our || l.name || l.code, our ? '' : QC_NAMES[p], { p: p === 'swiggy' ? 'S' : 'Z', wh: qcWhLabel(p, po.wh), po: po.po, q: l.qty, d: qcDispOf(p, po), qc: p, ed: po.expiry || '', ad: po.appt || '',
          by: po.expiry ? prevWorkDay(addDays(po.expiry, -transitOf(qcWhLabel(p, po.wh)))) : '' });
      }); });
    });
    return Object.keys(by).map(function (k) { return nvAllStock(by[k]); }).sort(function (a, b) { return a.at - b.at || (b.left || 0) - (a.left || 0) || b.t - a.t || a.sku.localeCompare(b.sku); });
  }
  /**
   * The stock of a row: has = Travalate Inventory (null = not known), jobs / vendor = still to come (Production App), short = what the
   * open POs need more than the stock, left = of that, what is not being made or ordered. The stock goes to the earliest week first:
   * c = g (stock is enough), y (only with what is still to come), r (not enough), for week 1, 2, 3, later, no date. at = the order of
   * the list: the earliest red week first, then the earliest yellow one, then the rest.
   */
  function nvAllStock(x) {
    var k = x.key.slice(0, 2) === 't:' ? x.key.slice(2) : '', ti = S.ti, pp = ti && ti.ok && ti.pipe, n = 0, q = x.w.concat(x.late, x.none);
    x.has = k && ti && ti.ok && ti.map[k] !== undefined ? ti.map[k] : null;
    x.jobs = pp ? pp.jobs[k] || 0 : null; x.vendor = pp ? pp.vendor[k] || 0 : null; x.c = []; x.at = 20;
    if (x.has == null) return x;
    var has = Math.max(0, x.has), more = (x.jobs || 0) + (x.vendor || 0);
    x.short = Math.max(0, x.t - has); x.left = Math.max(0, x.short - more);
    x.c = q.map(function (u) { n += u; return !u ? '' : n <= has ? 'g' : n <= has + more ? 'y' : 'r'; });
    var r = x.c.indexOf('r'), y = x.c.indexOf('y'); x.at = r >= 0 ? r : y >= 0 ? 10 + y : 20;
    return x;
  }
  function nvAll() {
    S.tab = 'all'; if (!S.qc && S.dash && S.dash.qc) S.qc = S.dash.qc;
    $('app').innerHTML = '<div class="nh"><h1>Open POs by week</h1>' + nvPlatSeg() + '</div><div id="nvAll"></div>'; nvWire();
    nvAllDraw(); loadTi(true);
    api('getQc', S.token).then(function (r) { S.qc = r; S.qcErr = ''; if (S.dash) S.dash.qc = r; nvAllDraw(); }, function (e) { S.qcErr = e.message; nvAllDraw(); });
    refreshBoot().then(nvAllDraw, function () { /* the ROs already here stay */ });
  }
  function nvAllDraw() {
    var box = $('nvAll'); if (!box || S.tab !== 'all') return;
    if (!S.qc && !S.qcErr) { box.innerHTML = nvWait(8); return; }
    hidePlTip();
    var rows = NV.all = nvAllRows(), e = nvAllEnds(), sum = { sku: 'Total', t: 0, p: { B: 0, S: 0, Z: 0 }, w: [0, 0, 0], late: 0, none: 0, short: 0, left: 0, lines: [] }, qc = S.qc || {};
    rows.forEach(function (x) { sum.lines = sum.lines.concat(x.lines); sum.short += x.short || 0; sum.left += x.left || 0; sum.t += x.t; sum.late += x.late; sum.none += x.none; ['B', 'S', 'Z'].forEach(function (k) { sum.p[k] += x.p[k]; }); x.w.forEach(function (n, i) { sum.w[i] += n; }); });
    NV.allSum = sum;
    var miss = Object.keys(QC_NAMES).filter(function (p) { return !qc[p] || !qc[p].found; }).map(function (p) { return QC_NAMES[p]; }), rest = [];
    if (sum.late) rest.push(fmt(sum.late) + ' units ship after week 3, they are only in Total required.');
    var dash = '<span class="muted">–</span>', tip = function (i, w, n, c) { return '<span class="alTip' + (c ? ' alc ' + c : '') + '" data-i="' + i + '" data-w="' + w + '">' + fmt(n) + '</span>'; };
    var ti = S.ti, wait = !ti, bad = ti && !ti.ok;
    var cells = function (x, i) {
      return '<td class="right"><b class="alTip" data-i="' + i + '" data-w="t">' + fmt(x.t) + '</b></td><td class="right">' + (i < 0 ? '' : x.has == null ? (wait ? '<span class="spin"></span>' : '<span class="muted hv nvw" tabindex="0" data-w="' + (x.no ? 'Not linked to our SKU' : bad ? 'Inventory could not be read' : 'Not found in Inventory') + '">–</span>') : fmt(x.has)) + '</td>' +
        '<td class="right">' + (!x.short ? dash : i < 0 ? '<b>' + fmt(x.short) + '</b>' : '<b>' + tip(i, 's', x.short) + '</b>') + '</td>' +
        x.w.map(function (n, w) { return '<td class="right">' + (!n ? dash : i < 0 ? '<b>' + fmt(n) + '</b>' : tip(i, w, n, x.c[w])) + '</td>'; }).join('') +
        '<td class="right">' + (!x.none ? dash : '<button type="button" class="alTip alNo ' + (i < 0 ? '' : 'alc ' + (x.c[4] || '')) + '" data-i="' + i + '" data-w="none" aria-label="' + fmt(x.none) + ' units without a date, open the POs">' + fmt(x.none) + '</button>') + '</td>';
    };
    var key = function (c, t) { return '<span><i class="alc ' + c + '"></i>' + t + '</span>'; };
    box.innerHTML = (miss.length ? msgs([miss.join(' and ') + ' could not be read, so ' + (miss.length > 1 ? 'they are' : 'it is') + ' not counted here.' + (S.qcErr ? ' ' + S.qcErr : '')], 'warn') : '') +
      (bad ? msgs(['The stock could not be read from Inventory, so there are no colours.' + (ti.error ? ' ' + ti.error : '')], 'warn') : '') +
      (rest.length ? '<p class="muted">' + rest.join(' ') + '</p>' : '') + (rows.length && !wait && !bad ? '<p class="alKey">' + key('g', 'stock is enough') + key('y', 'enough only with what is being made or ordered') + key('r', 'not enough') + '</p>' : '') +
      (!rows.length ? '<p class="muted">No open POs.</p>' : '<div class="card alBox"><table class="t alt"><thead><tr><th>SKU</th><th class="right">Total required</th><th class="right">In stock</th><th class="right">Short</th>' +
        ['till ' + prettyDate(e[0]), prettyDate(addDays(e[0], 1)) + ' – ' + prettyDate(e[1]), prettyDate(addDays(e[1], 1)) + ' – ' + prettyDate(e[2])].map(function (d, i) { return '<th class="right">Week ' + (i + 1) + '<small>' + d + '</small></th>'; }).join('') + '<th class="right">No date</th></tr></thead><tbody><tr class="sum"><td><b>Total</b></td>' + cells(sum, -1) + '</tr>' +
        rows.map(function (x, i) { return '<tr><td>' + esc(x.sku) + (x.no ? '<small>' + x.no + ', not linked to our SKU</small>' : '') + '</td>' + cells(x, i) + '</tr>'; }).join('') + '</tbody></table></div>');
  }
  /** Hover (a tap on the phone): the total per platform, or a week's POs with their shipping date (SD). */
  function nvAllTip(el) {
    if (el.hasAttribute('data-po')) { var po = (NV.allPo || [])[Number(el.getAttribute('data-po'))]; return po ? nvAllPoTip(po) : ''; }
    var i = Number(el.getAttribute('data-i')), w = el.getAttribute('data-w'), x = i < 0 ? NV.allSum : (NV.all || [])[i], t = today(); if (!x) return '';
    var line = function (a, n) { return '<tr><td>' + a + '</td><td class="r"><b>' + fmt(n) + '</b></td></tr>'; }, h = '<b>' + esc(x.sku) + '</b><table>', L = { B: platLetter(), S: platLetter({ qc: 'swiggy' }), Z: platLetter({ qc: 'zepto' }) };
    if (w === 't') return h + ['B', 'S', 'Z'].map(function (k) { return line(L[k], x.p[k]); }).join('') + (x.none ? line('No shipping date', x.none) : '') + (x.late ? line('After week 3', x.late) : '') + '</table>';
    if (w === 's') return h + line('Total required', x.t) + line('In stock', x.has) + line('Short', x.short) + '<tr><td colspan="2"><hr></td></tr>' +
      (x.jobs == null ? '<tr><td colspan="2" class="muted">Production has not sent its jobs and orders yet</td></tr>' : (x.jobs + x.vendor ? '' : '<tr><td colspan="2" class="badt"><b>Nothing being made or ordered</b></td></tr>') +
        (x.jobs ? line('Being made', x.jobs) : '') + (x.vendor ? line('Ordered from vendors', x.vendor) : '') + line('Still to make or order', x.left)) + '</table>' +
      (x.jobs != null && S.ti.pipe.at ? '<div class="small muted">From Production, ' + esc(new Date(S.ti.pipe.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) + '</div>' : '');
    if (w === 'none') return h + nvAllNoDate(x).slice(0, 12).map(function (y) { return '<tr><td>' + L[y.p] + '</td><td>' + esc(y.wh) + '</td><td>' + esc(y.po || '–') + '</td><td class="r"><b>' + fmt(y.q) + '</b></td></tr>'; }).join('') + '</table><div class="small muted">Click to see all and set the dates</div>';
    var by = {}; x.lines.forEach(function (l) { if (String(l.w) !== w) return; var k = l.d + l.p + l.wh + '|' + l.po, y = by[k] = by[k] || { d: l.d, p: l.p, wh: l.wh, po: l.po, q: 0 }; y.q += l.q; });
    return h + '<tr><th>SD</th><th></th><th>Warehouse</th><th>PO</th><th class="r">Qty</th></tr>' + Object.keys(by).sort().map(function (k) { var y = by[k];
      return '<tr><td><b' + (y.d < t ? ' class="badt"' : '') + '>' + prettyDate(y.d) + (y.d < t ? ', late' : '') + '</b></td><td>' + L[y.p] + '</td><td>' + esc(y.wh) + '</td><td>' + esc(y.po || '–') + '</td><td class="r"><b>' + fmt(y.q) + '</b></td></tr>'; }).join('') + '</table>';
  }
  /** The POs of a row (or of all rows) without a date, one line per PO, the one that must leave first on top. */
  function nvAllNoDate(x) {
    var by = {}; x.lines.forEach(function (l) { if (l.w !== 'none') return; var k = l.p + '|' + (l.b || l.po), y = by[k] = by[k] || { p: l.p, qc: l.qc, b: l.b, wh: l.wh, po: l.po, by: l.by || '', ed: l.ed || '', ad: l.ad || '', q: 0 }; y.q += l.q; });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return (a.by || '9').localeCompare(b.by || '9') || a.p.localeCompare(b.p) || a.wh.localeCompare(b.wh); });
  }
  /** Hover (a tap on the phone) on a PO number there: every SKU of that PO with its quantity and our stock (TI), and its expiry (ED). */
  function nvAllPoTip(y) {
    var by = {}, L = { B: platLetter(), S: platLetter({ qc: 'swiggy' }), Z: platLetter({ qc: 'zepto' }) };
    (NV.all || []).forEach(function (x) { x.lines.forEach(function (l) { if (l.p !== y.p || (l.b || l.po) !== (y.b || y.po)) return; var k = by[x.key] = by[x.key] || { sku: x.sku, has: x.has, q: 0 }; k.q += l.q; }); });
    var rows = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.q - a.q || a.sku.localeCompare(b.sku); });
    return '<b>' + L[y.p] + esc(y.po || 'No number') + '</b><div>' + esc(y.wh) + ' · ED <b>' + (y.ed ? prettyDate(y.ed) : 'not known') + '</b> · AD <b>' + (y.ad ? prettyDate(y.ad) : 'not set') + '</b></div><table><tr><th>SKU</th><th class="r">PO Qty</th><th class="r">TI</th></tr>' +
      rows.map(function (r) { return '<tr><td>' + esc(r.sku) + '</td><td class="r"><b>' + fmt(r.q) + '</b></td><td class="r' + (r.has != null && r.has < r.q ? ' badt' : '') + '">' + (r.has == null ? '–' : fmt(r.has)) + '</td></tr>'; }).join('') +
      (rows.length > 1 ? '<tr><td><b>Total</b></td><td class="r"><b>' + fmt(rows.reduce(function (a, r) { return a + r.q; }, 0)) + '</b></td><td></td></tr>' : '') + '</table>';
  }
  /**
   * A click on No date: its POs, each with a box for the day it ships. It is saved as the planned day, as in the calendar (Move to), and
   * is in the Sheet's Shipping Date too; the PO counts as shipped only once the Shipment Manager has shipped it (setQcPlan).
   */
  function nvAllDates(i) {
    var x = i < 0 ? NV.allSum : (NV.all || [])[i], t = today(), list = x ? nvAllNoDate(x) : []; if (!list.length) return; NV.allPo = list;
    var may = can('Planner') && (tvMay('plan.e') || tvMay('orders.e')), L = { B: platLetter(), S: platLetter({ qc: 'swiggy' }), Z: platLetter({ qc: 'zepto' }) };
    openModal('<div class="pou alDates"><h2>' + (i < 0 ? 'POs without a shipping date' : esc(x.sku) + ': POs without a shipping date') + infoQ((may ? 'The day you set is for the whole PO. It is also written in the Swiggy / Zepto sheet as its Shipping Date, and the PO stays open until it has really shipped. ' : '') + 'Ship By is the PO\'s expiry minus the shipping days in Settings.') + '</h2>' +
      '<table class="t"><thead><tr><th>PO</th><th class="right">Qty</th><th>Ship By</th><th><abbr title="Appointment Date">AD</abbr></th>' + (may ? '<th>Ship on</th>' : '') + '</tr></thead><tbody>' + list.map(function (y, n) {
        return '<tr><td>' + L[y.p] + esc(y.wh) + '<small><span class="alTip" tabindex="0" data-po="' + n + '">' + esc(y.po || 'No number') + '</span></small></td><td class="right" data-l="Qty">' + fmt(y.q) + '</td><td data-l="Ship By">' + (!y.by ? '–' : '<span' + (y.by <= t ? ' class="badt"' : '') + '>' + prettyDate(y.by) + (y.by < t ? ', passed' : '') + '</span>') + '</td>' +
          '<td data-l="AD">' + (may && y.qc ? '<input type="date" class="alAd" data-n="' + n + '" value="' + esc(y.ad) + '" aria-label="Appointment Date, PO ' + esc(y.po) + '">' : y.ad ? prettyDate(y.ad) : '–') + '</td>' +
          (may ? '<td data-l="Ship on"><input type="date" class="alOn" data-n="' + n + '" min="' + t + '" aria-label="Ship on, PO ' + esc(y.po) + '"></td>' : '') + '</tr>'; }).join('') + '</tbody></table><div id="alMsg"></div><div class="row end"><button class="btn" id="alX">Close</button>' + (may ? '<button class="btn p" id="alSave">Save dates</button>' : '') + '</div></div>');
    $('modalBox').style.maxWidth = '720px'; $('alX').onclick = closeModal; if (!may) return;
    $('alSave').onclick = function () {
      // One entry per PO with a changed day: d = Ship on, ad = the Appointment Date (undefined = not changed).
      var val = function (c, n) { var e = document.querySelector('.alDates .' + c + '[data-n="' + n + '"]'); return e ? e.value : ''; }, btn = this, done = 0, say = function (m) { $('alMsg').innerHTML = msgs([m], 'warn'); };
      var todo = list.map(function (y, n) { var ad = val('alAd', n); return { y: y, d: val('alOn', n), ad: y.qc && ad !== y.ad ? ad : undefined }; }).filter(function (a) { return a.d || a.ad !== undefined; });
      if (!todo.length) { say('Set a day first.'); return; }
      if (todo.some(function (a) { return (a.d && a.d < t) || (a.ad && a.ad < t); })) { say('A day before today is not possible.'); return; }
      var late = todo.filter(function (a) { var ad = a.ad === undefined ? a.y.ad : a.ad; return a.d && ad && ad < a.d; })[0]; if (late) { say('PO ' + late.y.po + ': the appointment is before the day it ships.'); return; }
      btn.disabled = true; var bl = {}, qc = todo.filter(function (a) { if (a.y.b) bl[a.y.b] = a.d; return a.y.qc; }), nb = todo.length - qc.length;
      var step = function () {
        if (!$('alSave')) { /* closed meanwhile: the rest is still saved */ } else btn.textContent = 'Saving ' + (done + 1) + ' of ' + todo.length + '…';
        var a = qc.shift();
        var keep = function (r) { S.qc = r; if (S.dash) S.dash.qc = r; };
        if (a) return Promise.resolve(a.ad === undefined ? null : api('setQcDates', S.token, a.y.qc, a.y.po, null, a.ad).then(function (r) { keep(r); a.y.ad = a.ad; }))
          .then(function () { return a.d ? api('setQcPlan', S.token, a.y.qc, a.y.po, a.d).then(keep) : null; }).then(function () { done++; return step(); });
        if (nb) { nb = 0; return api('setDispatchDates', S.token, bl).then(function (r) { S.boot.openROs = r.openROs; done = todo.length; }); }
      };
      Promise.resolve().then(step).then(function () { if ($('alSave') === btn) closeModal(); nvAllDraw(); toast('Dates of ' + done + (done === 1 ? ' PO' : ' POs') + ' saved.'); },
        function (e) { nvAllDraw(); if ($('alSave') !== btn) { toast('Dates of only ' + done + ' of ' + todo.length + ' POs were saved: ' + e.message, 8000); return; }
          btn.disabled = false; btn.textContent = 'Save dates'; $('alMsg').innerHTML = msgs(['Dates of ' + done + ' of ' + todo.length + ' POs were saved. ' + e.message], 'bad'); });
    };
  }
  document.addEventListener('click', function (e) { var el = e.target.closest && e.target.closest('.alNo'); if (el) nvAllDates(Number(el.getAttribute('data-i'))); });
  document.addEventListener('pointerover', function (e) {
    var el = e.target.closest && e.target.closest('.alTip'), h = el && nvAllTip(el); if (!h) return;
    var box = $('plTipBox'); if (!box) { box = document.createElement('div'); box.id = 'plTipBox'; document.body.appendChild(box); }
    box._ro = null; box.innerHTML = h; box.style.display = 'block'; placeTip(box, el);
  });
  // The old code draws the Swiggy / Zepto screen again when our stock names arrive, and the plan when ROs change: All too.
  qcTabOn = function () { return S.tab === 'swiggy' || S.tab === 'zepto' || S.tab === 'all'; };
  drawQc = function () { if (S.tab === 'all') nvAllDraw(); else OLD.drawQc(); };
  refreshPlanAfterRoChange = function () { OLD.refreshPlanAfterRoChange.apply(null, arguments); nvAllDraw(); };

  /* ---- Plan ---- */
  function nvWhs() { var w = []; (S.plan || []).forEach(function (r) { if (w.indexOf(r.wh) < 0) w.push(r.wh); }); return w.sort(whCmp); }
  /* As in the old screens: a suggested quantity is grey and counts only once its box is clicked, typed in or changed with − / +
     (isConfirmed, sendQ and totals are the old functions). */
  function nvSug(r) { return r.locked ? 0 : r.rec + (S.starters ? r.starter : 0); }
  /** What the plan suggests, picked or not: the big number of every warehouse. */
  chipTotals = function () { var o = { byWh: {}, units: 0, lines: 0, sug: 0 }; S.plan.forEach(function (r) { var q = nvSug(r); if (!q) return; var x = o.byWh[r.wh] = o.byWh[r.wh] || { units: 0, lines: 0 }; x.units += q; x.lines++; o.units += q; o.lines++; }); return o; };
  /** A plan kept from before 28 Dec 2026 has whole warehouses checked ('#' + warehouse): all their quantities are selected. */
  function nvOldChecks() {
    var c = S.confirmed; if (!c || !S.plan) return;
    Object.keys(c).forEach(function (k) { if (k.charAt(0) !== '#') return; delete c[k]; S.plan.forEach(function (r) { if ('#' + r.wh === k && !r.locked && S.final[r.key] > 0) c[r.key] = true; }); });
  }
  function nvWhN(n) { return n + ' warehouse' + (n === 1 ? '' : 's'); }
  function nvSteps() {
    return '<ol class="steps">' + ['Files', 'Quantities', 'Download'].map(function (x, i) {
      var k = i + 1, ok = k === 1 || (S.plan && S.plan.length);
      return '<li class="' + (k === NV.step ? 'on' : k < NV.step ? 'done' : '') + '"><button data-step="' + k + '"' + (ok ? '' : ' disabled') + (k === NV.step ? ' aria-current="step"' : '') + '><span>' + (k < NV.step ? '✓' : k) + '</span>' + x + '</button></li>';
    }).join('') + '</ol>';
  }
  function nvStep(n) { NV.hold = false; nvModalBack(); NV.step = n; renderPlan(); window.scrollTo(0, 0); }
  renderPlan = function () {
    if (NV.m !== 'plan') return;
    if (NV.plat === 'all') { nvAll(); return; }
    nvModalBack(); nvOldChecks(); $('bar').classList.add('hidden');
    if (NV.plat === 'other') {
      $('app').innerHTML = '<div class="nh"><h1>Plan another platform by hand</h1>' + nvPlatSeg() + '</div><div class="card" id="manPlan"><div id="manBody"></div></div>'; nvWire(); drawManual(); return;
    }
    var hold = NV.step > 1 && !(S.plan && S.plan.length); if (!hold) NV.hold = false; else if (!NV.hold) { NV.step = 1; hold = false; }
    $('app').innerHTML = '<div class="nh plan">' + nvSteps() + nvPlatSeg() + '</div><div id="nvPlan"></div>';
    nvWire(); $('app').querySelector('.steps').onclick = function (e) { var b = e.target.closest('[data-step]'); if (b && !b.disabled) nvStep(Number(b.getAttribute('data-step'))); };
    if (hold) $('nvPlan').innerHTML = nvWait(8); else if (NV.step === 1) nvFiles(); else if (NV.step === 2) nvQty(); else nvDownload();
    if (!S.inv && !S.invTried) loadSheetInventory();
  };
  renderPlanOut = function () {
    if (NV.m !== 'plan' || NV.plat !== 'blinkit' || !$('nvPlan')) return;
    if (NV.hold) { if (S.plan && S.plan.length) renderPlan(); return; } // after a refresh: the plan is being put back
    if (NV.step === 1) nvFilesFoot(); else if (NV.step === 2) { if (S.plan) nvQty(); else nvStep(1); }
  };
  function nvFiles() {
    var s = S.boot.settings, ok = S.inv && invIsToday();
    $('nvPlan').innerHTML = '<div class="narrow"><h1>Add today\'s Blinkit file</h1><p class="muted">' + (ok ? 'The stock is already here. You only need the Bulk RO file.' : 'The plan needs today\'s stock and Blinkit\'s Bulk RO file.') + '</p>' +
      '<div class="frow"><div><b>Stock</b><span class="muted">' + (S.invLoading ? '<span class="spin"></span> Reading the Blinkit Sheet…' : S.inv ? (S.inv.fromSheet ? 'From the Blinkit Sheet' : esc(S.inv.fileName)) + (S.inv.generatedAt ? ', of ' + esc(S.inv.generatedAt) : '') : 'Not read yet') + '</span></div>' +
        (S.inv ? nvPill(ok ? 'Ready' : 'Not today\'s', ok ? 'ok' : 'warn') : '') + '<div class="ja">' + (S.inv && S.inv.fromSheet ? '' : '<button class="btn" id="useSheet">Use the Blinkit Sheet</button>') + '<label class="btn">Use a file<input type="file" accept=".xlsx" id="fInv" hidden></label></div></div>' +
      (S.inv && !ok ? '<div class="msg warn">Upload today\'s inventory in the Blinkit Sheet (📦 Blinkit Inventory), then <a href="#" id="reloadSheet">read it again</a>.</div>' : '') + (S.invErr ? msgs([S.invErr], 'warn') : '') +
      '<label class="bdrop' + (S.bulk ? ' ok' : '') + '" id="bDrop"><input type="file" accept=".xlsx" id="fBulk"><b>' + (S.bulk ? 'Bulk RO file added' : nvPhone() ? 'Add the Bulk RO file' : 'Drop the Bulk RO file here') + '</b><span class="muted">' + (S.bulk ? esc(S.bulkName) + ', ' + fmt(S.bulk.rows.length) + ' rows' : 'Download a fresh one from Blinkit, because its limits change during the day') + '</span><span class="btn">' + (S.bulk ? 'Change file' : 'Choose file') + '</span></label><div id="pErr"></div>' +
      '<div class="frow plain"><label for="pCover"><b>Send enough for</b></label><span><input type="number" id="pCover" min="1" max="120" value="' + (S.cover || s.coverDays) + '"> days</span><label class="ck"><input type="checkbox" id="pStart"' + (S.starters ? ' checked' : '') + '> Add a starter quantity for items not live yet</label></div>' +
      (S.draftOk === false ? '<div class="msg warn">These files are too big to keep in this browser. A refresh will clear the plan.</div>' : '') +
      '<div class="foot" id="fFoot"></div></div>';
    var pick = function (e) { var f = e.target.files[0]; if (f) readFile(f); e.target.value = ''; };
    $('fInv').onchange = pick; $('fBulk').onchange = pick;
    var dz = $('bDrop'); ['dragover', 'dragleave', 'drop'].forEach(function (n) { dz.addEventListener(n, function (e) { e.preventDefault(); dz.classList.toggle('over', n === 'dragover'); if (n === 'drop' && e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0]); }); });
    $('pCover').onchange = function () { S.cover = Math.max(1, Math.min(120, Number(this.value) || s.coverDays)); this.value = S.cover; freshPlan(true); };
    $('pStart').onchange = function () { S.starters = this.checked; freshPlan(true); };
    [$('useSheet'), $('reloadSheet')].forEach(function (b) { if (b) b.onclick = function (e) { e.preventDefault(); S.inv = null; loadSheetInventory(); }; });
    nvFilesFoot();
  }
  function nvFilesFoot() {
    var f = $('fFoot'); if (!f) return; var c = S.plan ? chipTotals() : null;
    f.innerHTML = (S.bulk || S.inv ? '<button class="btn" id="bWipe">Start over</button>' : '') + '<span class="muted">' + (c ? fmt(c.units) + ' units suggested' : S.bulk ? 'Waiting for the stock' : 'Add the file to continue') + '</span><button class="btn p big" id="toQty"' + (S.plan && S.plan.length ? '' : ' disabled') + '>See quantities</button>';
    $('toQty').onclick = function () { nvStep(2); };
    if ($('bWipe')) $('bWipe').onclick = function () { appConfirm('Start the plan over?\n\nThis clears the uploaded files and the quantities you typed. ROs already created are not touched.', 'Start over', 'r').then(function (ok) { if (ok) { wipeDraft(); S.restoredAt = null; nvStep(1); } }); };
  }
  tiCell = (function (f) { return function (r) { return f(r).replace('right ti-c', 'c ti-c').replace('>TI<', '>TI left<'); }; })(tiCell);
  refreshTiCells = (function (f) { return function (i) { f(i); Array.prototype.forEach.call(document.querySelectorAll('.ti-c[data-it="' + i + '"] .lbl'), function (l) { l.textContent = 'TI left'; }); }; })(refreshTiCells);
  function nvRow(r, oq) {
    var q = S.final[r.key] || 0, inc = r.incoming + r.appIncoming - (r.shipped || 0), on = r.incoming + r.appIncoming, no = Math.max(0, on - (oq[PlanCore.whNorm(r.wh) + '|' + Number(r.item)] || 0)), over = q > r.max || (q > 0 && r.locked), D = r.daysOnHand, zero = '<span class="muted">–</span>';
    var at = ' data-wh="' + esc(r.wh) + '" data-it="' + r.item + '"', cell = function (l, v, c) { return '<div class="c ' + (c || '') + '"><span class="lbl">' + l + '</span>' + v + '</div>'; };
    var why = function (t) { return ' class="hv nvw" tabindex="0" data-w="' + esc(t) + '"'; };
    return '<div class="line' + (isConfirmed(r.key) && q > 0 ? ' send' : '') + (r.locked ? ' lock' : '') + '" data-k="' + esc(r.key) + '">' +
      '<div class="nm">' + (r.sku ? esc(r.sku) : nvPill('No SKU', 'warn')) + '<small>' + r.item + (r.group ? ' · ' + esc(r.group) : ' · no group') + (r.kind && r.kind !== 'est' ? ' · ' + esc(r.status) : '') + (r.locked ? ' · <b>' + esc(r.note || 'Locked: ' + r.remarks) + '</b>' : r.note ? ' · <b>' + esc(r.note) + '</b>' : '') + (r.starter && !r.locked ? ' · starter ' + r.starter : '') + '</small></div>' +
      cell('Per day', '<span' + why('Sells ' + fmt(r.rate) + ' a day|Last 7 days: ' + fmt(r.s7) + '|Last 15 days: ' + fmt(r.s15) + '|Last 30 days: ' + fmt(r.s30) + '|The highest daily average is used') + '>' + fmt(r.rate) + '</span>', 'pd') +
      cell('W/D', '<span' + why('Stock on Blinkit|Warehouse: ' + (r.whKnown === false ? 'not known' : fmt(r.whStock)) + '|Dark stores and on their way there: ' + fmt(r.dsStock) + '|Total: ' + fmt(r.whStock + r.dsStock)) + '>' + (r.whKnown === false ? fmt(r.whStock + r.dsStock) : fmt(r.whStock) + '/' + fmt(r.dsStock)) + '</span>') +
      cell('Delivered', r.delivered ? '<span class="dlTip"' + at + ' data-n="' + r.delivered + '" data-s="' + (r.whStock + r.dsStock) + '" data-sd="' + esc((stockInfoNow() || {}).stockDate || '') + '">' + fmt(r.delivered) + '</span>' : zero) +
      cell('Shipped', r.shipped ? '<span class="shTip"' + at + ' data-n="' + r.shipped + '">' + fmt(r.shipped) + '</span>' : zero) +
      cell('Planned', (inc || on ? '<span class="plTip" data-k="' + esc(r.key) + '"' + at + ' data-n="' + inc + '">' + fmt(inc) + '</span>' : zero) + (no > 0 ? '<small class="noro">' + fmt(no) + ' no RO</small>' : '')) +
      cell('Days now', D == null ? '–' : '<span class="pill ' + nvDaysCls(D) + ' hv nvw" tabindex="0" data-w="' + esc('Lasts ' + fmtDays(D) + ' days|Stock: ' + fmt(r.whStock + r.dsStock) + '|Delivered: + ' + fmt(r.delivered || 0) + '|Sells a day: ÷ ' + fmt(r.rate, 1) + (r.elapsed ? '|Days since the stock date: − ' + r.elapsed : '') + '|With shipped and planned too: ' + fmtDays(r.daysNow) + ' days') + '">' + fmtDays(D) + '</span>', 'dn') +
      cell('Blinkit max', fmt(r.max)) +
      '<div class="c snd"><span class="lbl">Send</span><button class="st" data-by="-1" aria-label="Less"' + (r.locked || !can('Planner') ? ' disabled' : '') + '>−</button><input type="number" min="0" step="1" inputmode="numeric" aria-label="Send ' + esc(r.sku || r.item) + '" class="q' + (over ? ' over' : '') + (isConfirmed(r.key) ? '' : ' pend') + '" value="' + (q || '') + '" placeholder="0"' + (r.locked || !can('Planner') ? ' disabled' : '') + '><button class="st" data-by="1" aria-label="More"' + (r.locked || !can('Planner') ? ' disabled' : '') + '>+</button></div>' +
      tiCell(r) + cell('Days after', '<span class="dAfter">' + fmtDays(daysAfter(r, q)) + '</span>', 'da') + '</div>';
  }
  var NV_COLS = [['sku', 'Item'], ['rate', 'Per day'], ['stock', 'W/D'], ['deliv', 'Delivered'], ['ship', 'Shipped'], ['plan', 'Planned'], ['days', 'Days now'], ['max', 'Blinkit max'], ['send', 'Send'], ['ti', 'TI left'], ['after', 'Days after']];
  /* NV.wh = '*': no warehouse picked, so the items of all of them are listed, one warehouse below the other. */
  function nvWhName() { return NV.wh === '*' ? 'All warehouses' : shWh(NV.wh); }
  function nvQty() {
    var whs = nvWhs(), any = NV.wh === '*', y0 = $('nvWhs') ? $('nvWhs').scrollTop : 0; if (!any && whs.indexOf(NV.wh) < 0) NV.wh = whs[0] || '';
    if (!S.ti) loadTi(false);
    if (S.filter.whs.length || S.filter.picks.length || S.filter.q) { S.filter.whs = []; S.filter.picks = []; S.filter.q = ''; }
    var oq = {}; (S.boot.openROs || []).forEach(function (x) { if (x.status === 'Planned' || x.status === 'Created') { var k = PlanCore.whNorm(x.wh) + '|' + Number(x.item); oq[k] = (oq[k] || 0) + sentQty(x); } });
    var all = S.plan.filter(function (r) { return any || r.wh === NV.wh; }), g = NV.grp || '', gs = groupList();
    var keep = NV.keep && NV.keep.wh === NV.wh ? NV.keep.k : {};
    // A search looks at every item of the warehouse, also the ones with nothing to send. NV.nl: only the items "Not live here" (then NV.snd waits), also in a search.
    var iq = String(NV.iq || '').toLowerCase().split(/\s+/).filter(Boolean), hay = function (r) { return (r.sku + ' ' + r.item + ' ' + r.name).toLowerCase(); }, some = (g ? ' (' + g + ')' : '') + (NV.nl ? ', only the items not live there' : '') + (iq.length ? ', only the items found by “' + NV.iq.trim() + '”' : '');
    var rs = all.filter(function (r) { return (!g || r.group === g) && (!NV.nl || r.kind === 'notlive') && iq.every(function (w) { return hay(r).indexOf(w) >= 0; }) && (iq.length || NV.nl || !NV.snd || S.final[r.key] > 0 || (r.locked && r.note) || isConfirmed(r.key) || keep[r.key]); });
    if (!iq.length) { NV.keep = { wh: NV.wh, k: {} }; rs.forEach(function (r) { NV.keep.k[r.key] = 1; }); }
    var sug = nvSug;
    rs.sort(function (a, b) { return sug(b) - sug(a) || (a.daysNow == null ? 999 : a.daysNow) - (b.daysNow == null ? 999 : b.daysNow) || a.item - b.item; }); if (S.lineSort) rs = sortLines(rs);
    var noG = all.filter(function (r) { return !r.group && S.final[r.key] > 0; }).length, act = document.activeElement && document.activeElement.classList.contains('q') && document.activeElement.closest('.line'), foc = act && act.getAttribute('data-k'), y = window.scrollY;
    $('nvPlan').innerHTML = '<div class="qty' + (NV.items ? ' items' : '') + '"><nav class="whs" id="nvWhs" aria-label="Warehouses"></nav><section><div class="nh sub"><div><h1><button class="back ph" id="whBack" aria-label="Back to warehouses">' + nvIcon('M15 5l-7 7 7 7') + '</button>' + esc(nvWhName()) + '</h1><p class="muted" id="whSum"></p></div><div class="tools">' +
      '<input type="search" id="fQ" aria-label="Find a SKU" placeholder="Find a SKU or item ID" autocomplete="off" value="' + esc(NV.iq || '') + '"><label class="ck"><input type="checkbox" id="qOnly"' + (NV.snd && !NV.nl ? ' checked' : '') + '> Only items to send</label><label class="ck" title="Items with no stock, no sales in 30 days and nothing on the way"><input type="checkbox" id="qNl"' + (NV.nl ? ' checked' : '') + '> Only not live here</label><select id="qGrp" aria-label="Group"><option value="">All groups</option>' + gs.map(function (x) { return '<option' + (x === g ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>' +
      '<details class="more"><summary class="btn">More</summary><div><button data-x="reset">Back to suggested</button><button data-x="fill">Same quantity for all</button>' + (S.lineSort ? '<button data-x="sort">Usual order</button>' : '') + '<button data-x="xls">Download the plan (Excel)</button></div></details></div></div>' +
      noBlockHtml(any ? whs : [NV.wh]) + (noG ? '<div class="msg warn">' + noG + ' item(s) have no ' + gs.join('/') + ' group, so they cannot be ordered. An admin sets it in Settings → Items.</div>' : '') + (S.ti && !S.ti.ok ? tiInfoHtml() : '') +
      '<div class="lines" id="lines"><div class="line head">' + NV_COLS.map(function (c) { var on = S.lineSort && S.lineSort.key === c[0]; return '<button class="srt' + (on ? ' on' : '') + (c[0] === 'sku' ? ' l' : '') + (c[0] === 'send' ? ' snd' : '') + '" data-s="' + c[0] + '" title="Sort by ' + c[1] + '">' + c[1] + (on ? (S.lineSort.dir > 0 ? ' ▲' : ' ▼') : '') + '</button>'; }).join('') + '</div>' +
      ((any ? whs : [NV.wh]).map(function (w) { var ws = any ? rs.filter(function (r) { return r.wh === w; }) : rs; return (any && ws.length ? '<div class="gh wh" data-w="' + esc(w) + '"><b>' + esc(shWh(w)) + '</b><span class="gs"></span></div>' : '') + gs.concat(['']).map(function (x) {
        var a = ws.filter(function (r) { return x ? r.group === x : gs.indexOf(r.group) < 0; });
        return a.length ? '<div class="gh" data-w="' + esc(w) + '" data-g="' + esc(x) + '"><b>' + (x ? esc(x) : 'No group') + '</b><span class="gs"></span></div>' + a.map(function (r) { return nvRow(r, oq); }).join('') : '';
      }).join(''); }).join('') || '<p class="muted pad">' + (iq.length ? 'No item ' + (any ? 'in any warehouse' : 'here') + ' matches “' + esc(NV.iq.trim()) + '”' + (g ? ' in ' + esc(g) : '') + (NV.nl ? ' and is “Not live here”' : '') + '.' : NV.nl ? 'No item' + (g ? ' in ' + esc(g) : '') + ' is “Not live here”.' : 'Nothing to send here.') + (NV.snd && !NV.nl && !iq.length ? ' Untick “Only items to send” to see every item.' : '') + '</p>') + '</div></section></div>';
    renderBar(); $('nvWhs').scrollTop = y0;
    // A click on the open (yellow) warehouse closes it again: all warehouses are listed. On a phone the list is a screen of its own.
    $('nvWhs').onclick = function (e) { var b = e.target.closest('[data-wh]'); if (!b) return; var w = b.getAttribute('data-wh'), top = $('nvPlan').getBoundingClientRect().top + window.scrollY - 70; NV.wh = w === NV.wh && !nvPhone() ? '*' : w; NV.items = true; NV.keep = null; nvQty(); if (nvPhone()) window.scrollTo(0, 0); else if (window.scrollY > top) window.scrollTo(0, top); };
    $('whBack').onclick = function () { NV.items = false; nvQty(); window.scrollTo(0, 0); };
    $('fQ').oninput = function () { NV.iq = this.value; var p = this.selectionStart; nvQty(); $('fQ').focus({ preventScroll: true }); try { $('fQ').setSelectionRange(p, p); } catch (e) { /* fine */ } };
    $('fQ').onkeydown = function (e) { if (e.key === 'Escape' && this.value) { e.preventDefault(); NV.iq = ''; nvQty(); $('fQ').focus({ preventScroll: true }); } };
    $('qOnly').onchange = function () { NV.snd = this.checked; NV.nl = false; NV.keep = null; nvQty(); }; $('qNl').onchange = function () { NV.nl = this.checked; NV.keep = null; nvQty(); }; $('qGrp').onchange = function () { NV.grp = this.value; NV.keep = null; nvQty(); };
    $('nvPlan').querySelector('.more').onclick = function (e) {
      var x = e.target.getAttribute('data-x'); if (!x) return; this.open = false; var rows = rs.filter(function (r) { return !r.locked; });
      if (x === 'xls') exportPlan(); if (x === 'sort') { S.lineSort = null; store('bp_line_sort', null); nvQty(); }
      if (x === 'reset') appConfirm('Put every quantity of ' + (any ? 'all warehouses' : shWh(NV.wh)) + some + ' back to the suggestion? They turn grey again and are not selected.', 'Back to suggested', 'p').then(function (ok) { if (!ok) return; rows.forEach(function (r) { delete S.edited[r.key]; if (S.confirmed) delete S.confirmed[r.key]; S.final[r.key] = sug(r); }); nvQty(); });
      if (x === 'fill') appDialog({ msg: 'The same quantity for the ' + rows.length + ' items shown ' + (any ? 'in all warehouses' : 'at ' + shWh(NV.wh)) + some + '. Never above Blinkit\'s max.', ok: 'Fill', input: { numeric: true, placeholder: 'Quantity', check: function (v) { return /^\d+$/.test(v) ? '' : 'Enter a whole number.'; } } }).then(function (a) { if (!a.ok) return; rows.forEach(function (r) { var v = Math.min(Number(a.value), r.max); S.final[r.key] = v; S.edited[r.key] = v; }); nvQty(); });
    };
    var box = $('lines');
    box.onclick = function (e) {
      var s = e.target.closest('.srt'), b = e.target.closest('.st');
      if (s) { var k = s.getAttribute('data-s'); S.lineSort = S.lineSort && S.lineSort.key === k ? { key: k, dir: -S.lineSort.dir } : { key: k, dir: LINE_SORT_UP[k] ? 1 : -1 }; store('bp_line_sort', JSON.stringify(S.lineSort)); nvQty(); }
      if (b) { var i = b.parentNode.querySelector('.q'), by = Number(S.boot.settings.roundTo) || 5; i.value = Math.max(0, (Number(i.value) || 0) + by * Number(b.getAttribute('data-by'))); nvTyped(i); }
    };
    box.oninput = function (e) { if (e.target.classList.contains('q')) nvTyped(e.target); };
    // Tab moves only down the Send column and Shift+Tab only up, also after a click on − or +. At the last (or first) box it stays there.
    box.onkeydown = function (e) {
      var c = e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && e.target.closest('.snd'), me = c && c.querySelector('.q'); if (!me) return;
      e.preventDefault(); var qs = Array.prototype.slice.call(box.querySelectorAll('.q:not(:disabled)')), to = qs[qs.indexOf(me) + (e.shiftKey ? -1 : 1)] || me; to.focus(); to.select();
    };
    if (foc) { var ln = box.querySelector('.line[data-k="' + CSS.escape(foc) + '"] .q'); if (ln) ln.focus({ preventScroll: true }); window.scrollTo(0, y); }
  }
  function nvTyped(i) {
    var ln = i.closest('.line'), k = ln.getAttribute('data-k'), v = Math.max(0, Math.round(Number(i.value) || 0)), r = S.plan.filter(function (x) { return x.key === k; })[0];
    S.final[k] = v; S.edited[k] = v; var was = i.classList.contains('over'); i.classList.toggle('over', v > r.max); if (v > r.max && !was) nvShake(i);
    i.classList.remove('pend'); ln.classList.toggle('send', v > 0); ln.querySelector('.dAfter').textContent = fmtDays(daysAfter(r, v)); refreshTiCells(r.item); renderBar();
  }
  renderBar = function () {
    saveDraftState(); if (NV.m !== 'plan' || NV.step !== 2 || !S.plan || !$('nvWhs')) return;
    var ct = chipTotals(), t = totals(), whs = nvWhs(), n = Object.keys(t.byWh).length, low = {}, by = {}, gl = groupList(), y1 = $('nvWhs').scrollTop, U = function (o, w) { return o.byWh[w] ? o.byWh[w].units : 0; };
    S.plan.forEach(function (r) {
      if (r.rate > 0 && r.daysOnHand != null && r.daysOnHand < 7) low[r.wh] = (low[r.wh] || 0) + 1;
      if (NV.wh !== '*' && r.wh !== NV.wh) return; var q = sendQ(r);
      [r.wh, r.wh + '|' + (gl.indexOf(r.group) < 0 ? '' : r.group)].forEach(function (g) { var x = by[g] = by[g] || { u: 0, n: 0, s: 0 }; x.s += nvSug(r); if (q > 0) { x.u += q; x.n++; } });
    });
    $('nvWhs').innerHTML = '<div class="wt"><b>Warehouses</b> <span class="muted">' + n + ' of ' + whs.length + ' selected</span></div><div class="wl">' + whs.map(function (w) {
      var u = U(t, w); return '<button data-wh="' + esc(w) + '"' + (w === NV.wh ? ' aria-current="true"' : '') + '><span><b>' + esc(shWh(w)) + '</b><small class="' + (low[w] ? 'badt' : '') + '">' + (low[w] ? low[w] + ' running out' : 'Enough for now') + '</small></span><span class="wn"><b>' + fmt(U(ct, w)) + '</b><small class="' + (u ? 'okt' : '') + '">' + fmt(u) + ' selected</small></span></button>'; }).join('') + '</div>';
    $('nvWhs').scrollTop = y1;
    if ($('whSum')) $('whSum').innerHTML = fmt(NV.wh === '*' ? ct.units : U(ct, NV.wh)) + ' units suggested, <b>' + fmt(NV.wh === '*' ? t.units : U(t, NV.wh)) + ' selected</b>. Click a quantity to select it.';
    Array.prototype.forEach.call(document.querySelectorAll('#lines .gh'), function (h) {
      var x = by[h.getAttribute('data-w') + (h.hasAttribute('data-g') ? '|' + h.getAttribute('data-g') : '')] || { u: 0, n: 0, s: 0 }; h.classList.toggle('on', x.u > 0);
      h.querySelector('.gs').innerHTML = '<b>' + fmt(x.u) + ' selected</b>' + (x.n ? ' in ' + x.n + ' item' + (x.n === 1 ? '' : 's') : '') + ' <span class="muted">of ' + fmt(x.s) + ' suggested</span>';
    });
    $('bar').innerHTML = '<div class="sum"><b>' + fmt(t.units) + ' units</b> selected in ' + nvWhN(n) + (t.bad ? ' <span class="badt">' + t.bad + ' above Blinkit max</span>' : '') + '</div>' +
      '<button class="btn p" id="bFin"' + (t.lines ? '' : ' disabled') + '>Finish the plan</button>';
    $('bar').classList.remove('hidden');
    $('bFin').onclick = function () {
      var bad = t.bad && S.plan.filter(function (r) { var q = sendQ(r); return q > r.max || (q > 0 && r.locked); })[0]; if (!bad) { nvStep(3); return; }
      if (NV.wh !== bad.wh || NV.grp || NV.nl) NV.keep = null; NV.wh = bad.wh; NV.grp = ''; NV.nl = false; NV.iq = ''; NV.items = true; nvQty();
      var q = document.querySelector('.line[data-k="' + CSS.escape(bad.key) + '"] .q'); if (q) { q.closest('.line').scrollIntoView({ block: 'center' }); nvShake(q); }
      toast((bad.sku || bad.item) + ' at ' + shWh(bad.wh) + ' is above Blinkit\'s max of ' + fmt(bad.max) + '. Lower it first.', 5000);
    };
  };
  /* Step 3 is the old "Create ROs" window (its checks, file and saving), opened inside the page. */
  /** The saved lines go back to the suggestion, whichever way the page after saving is left. */
  function nvSavedOff(done) {
    var s = NV.saved; if (!s) return; NV.saved = null;
    s.keys.forEach(function (k) { if (S.edited) delete S.edited[k]; if (S.confirmed) delete S.confirmed[k]; }); if (!done) { S.snapOnce = true; setTimeout(function () { freshPlan(true); }, 0); }
  }
  function nvModalBack(done) { var x = $('modalBoxOld'); if (!x) return; nvSavedOff(done); var p = $('modalBox'); if (p) p.remove(); x.id = 'modalBox'; NV.inPage = false; }
  openModal = function (html) { if (NV.inPage === 'open') { NV.inPage = true; $('modalBox').innerHTML = html; return; } nvModalBack(); OLD.openModal(html); };
  closeModal = function () { if (NV.inPage && $('modalBoxOld')) { var s = NV.saved; nvModalBack(true); if (s) nvGo('orders', { stage: 'num', q: '', sel: '' }); else nvStep(2); return; } OLD.closeModal(); };
  function nvDownload() {
    S.filter.whs = []; S.filter.picks = []; S.filter.q = '';
    var t = totals(), ct = chipTotals(), rest = nvWhs().filter(function (w) { return !t.byWh[w] && ct.byWh[w] && ct.byWh[w].units > 0; }); NV.saved = null;
    $('nvPlan').innerHTML = '<div class="dl"><section id="nvCreate" class="card"></section><aside><div class="big3"><b>' + fmt(t.units) + '</b> units selected in ' + nvWhN(Object.keys(t.byWh).length) + '</div>' +
      (rest.length ? '<h2>Nothing selected here</h2><p class="muted">These warehouses are left out of this plan.</p>' + rest.map(function (w) { return '<div class="jr"><div class="jt"><b>' + esc(shWh(w)) + '</b><span class="muted">' + fmt(ct.byWh[w].units) + ' units suggested</span></div><div class="ja"><button class="btn" data-see="' + esc(w) + '">Open</button></div></div>'; }).join('') : '') + '</aside></div>';
    $('nvPlan').querySelector('aside').onclick = function (e) { var b = e.target.closest('[data-see]'); if (b) { NV.iq = ''; NV.nl = false; NV.wh = b.getAttribute('data-see'); NV.items = true; nvStep(2); } };
    if (!t.lines) { $('nvCreate').innerHTML = '<h1>Nothing is selected yet</h1><p class="muted">Click at least one quantity first.</p><button class="btn p big" id="bBack2">Back to quantities</button>'; $('bBack2').onclick = function () { nvStep(2); }; return; }
    $('modalBox').id = 'modalBoxOld'; $('nvCreate').innerHTML = '<div id="modalBox"></div>'; NV.inPage = 'open'; S.filter.whs = Object.keys(t.byWh);
    OLD.openCreate(); S.filter.whs = [];
    new MutationObserver(function (x, me) {
      var d = $('cDone'); if (!d || !NV.inPage) return; me.disconnect(); var b = $('modalBox'), i = b.querySelectorAll('.msg.info'), n = i.length && i[i.length - 1]; b.querySelector('h2').textContent = 'Saved, and the file is downloaded';
      if (n) n.innerHTML = '<b>Now upload the file on Blinkit</b> (Bulk RO upload). When Blinkit gives its R.O. PDFs, add them here: the RO numbers fill in by themselves.'; if (i.length > 1) i[0].innerHTML = i[0].innerHTML.replace('🚚 ', '').replace('the Dashboard calendar or the RO Log', 'Orders');
      d.textContent = 'See the orders'; d.classList.remove('p'); d.insertAdjacentHTML('beforebegin', '<button class="btn p" id="cPdf">Add R.O. PDFs</button>'); $('cPdf').onclick = function () { d.click(); nvGo('orders', { sub: 'pdf' }); };
    }).observe($('modalBox'), { childList: true, subtree: true });
    $('modalBox').querySelector('h2').firstChild.data = 'Which warehouses go today?'; $('cNo').textContent = 'Back';
  }
  api = function (fn) {
    var p = OLD.api.apply(null, arguments);
    if (fn === 'createROs' && NV.m === 'plan') { var ls = arguments[2].lines; p = p.then(function (r) {
      var at = {}, s = { keys: [] }; ls.forEach(function (l) { at[l.wh + '|' + l.item] = 1; }); S.plan.forEach(function (x) { if (at[x.wh + '|' + x.item]) s.keys.push(x.key); }); NV.saved = s;
      // Reloading the page now must not offer the same lines again.
      try { var d = JSON.parse(load(DRAFT_STATE) || 'null'); if (d) { s.keys.forEach(function (k) { delete (d.edited || {})[k]; delete (d.confirmed || {})[k]; }); store(DRAFT_STATE, JSON.stringify(d)); } } catch (e) { /* kept as it was */ }
      return r;
    }); }
    return p;
  };

  /* ---- Orders ---- */
  var NV_ST = [['num', 'Number missing'], ['ship', 'To ship'], ['road', 'On the road'], ['done', 'Delivered']], NV_STX = NV_ST.concat([['draft', 'Drafts'], ['off', 'Cancelled']]);
  function nvStageOf(rs) {
    var a = rs.filter(function (r) { return r.status !== 'Cancelled'; }); if (!a.length) return 'off'; var r = a[0];
    if (a.every(function (x) { return x.status === 'Delivered'; })) return 'done'; r = a.filter(function (x) { return x.status !== 'Delivered'; })[0];
    return r.status === 'Planned' ? 'draft' : isShipped(r) ? 'road' : r.roNo ? 'ship' : 'num';
  }
  function nvCards(all) {
    var out = cardsOf(all ? logSearchRows() : localLogRows({})).map(function (c) {
      var g = roGroups(c.rows)[0] || { wh: c.rows[0].wh, appt: c.rows[0].appt, units: 0, groups: [] }, r0 = c.rows[0];
      return { key: roKeyOf(c.rows) || c.key, card: c, p: 'blinkit', stage: nvStageOf(c.rows), wh: r0.wh, no: r0.roNo, units: g.units, notSent: g.notSent, appt: g.appt, d: r0.shippedOn || dispatchOf(g), made: r0.roDate, done: r0.deliveredOn, groups: g.groups, hay: c.rows.map(function (r) { return [r.sku, r.item, r.group, r.notes, r.shortNote].join(' '); }).join(' ') };
    });
    var qc = S.qc || (S.dash && S.dash.qc) || {}, t = today();
    Object.keys(QC_NAMES).forEach(function (p) { ((qc[p] || {}).pos || []).forEach(function (po) {
      var sh = !!(po.ship && po.ship <= t), exp = !sh && po.expiry && po.expiry < t;
      out.push({ key: p + '|' + po.po, p: p, po: po, stage: exp ? 'off' : !sh ? 'ship' : po.appt && po.appt < t ? 'done' : 'road', wh: qcWhLabel(p, po.wh), no: po.po, units: po.units, appt: po.appt, d: po.ship || qcDispOf(p, po), made: po.release, done: po.appt, groups: [], hay: po.lines.map(function (l) { return l.name + ' ' + l.code; }).join(' ') });
    }); });
    manGroups().forEach(function (g) { out.push({ key: 'man|' + g.id, p: 'manual', man: g, stage: g.status === 'Delivered' ? 'done' : g.shippedOn || g.status === 'Shipped' ? 'road' : 'ship', wh: g.wh || g.platform, no: g.no, units: g.units, appt: g.appt, d: manDispOf(g), made: '', done: g.deliveredOn, groups: [], hay: g.platform + ' ' + g.lines.map(function (l) { return l.sku; }).join(' ') }); });
    return out;
  }
  function roKeyOf(rows) { var g = roGroups(rows)[0]; return g && g.key; }
  function nvTag(c) {
    var t = today(), D = function (d) { return d === t ? 'today' : prettyDate(d); };
    if (c.stage === 'ship') { var late = c.d && c.d < t; return late ? nvPill('Late, ' + prettyDate(c.d), 'bad') : c.d ? nvPill('Leaves ' + D(c.d), c.d === t ? 'warn' : '') : nvPill('No day yet', 'warn'); }
    if (c.stage === 'road') return c.appt && c.appt < t ? nvPill('Appointment passed', 'bad') : nvPill(c.appt ? 'Arrives ' + D(c.appt) : 'No appointment', c.appt ? '' : 'warn');
    if (c.stage === 'done') return nvPill(c.done ? 'Delivered ' + D(c.done) : 'Delivered', 'ok'); if (c.stage === 'num') return nvPill('Add the PDF', 'warn');
    return nvPill(c.stage === 'draft' ? 'Not on Blinkit yet' : c.p === 'blinkit' ? 'Cancelled' : 'Expired');
  }
  renderLog = function () {
    S.logFilter = {}; if (!S.qc && !(S.dash && S.dash.qc)) api('getQc', S.token).then(function (r) { S.qc = r; if (S.tab === 'log' && $('logOut')) drawLog(); }, function () {});
    $('app').innerHTML = '<div class="nh"><h1>' + (NV.q ? 'Results for “' + esc(NV.q) + '”' : 'Orders') + '</h1><div class="ja">' + (NV.q ? '<button class="btn" data-o="clear">Clear search</button>' : '') + '<button class="btn" data-o="cal">Calendar</button>' + (canOrder() ? '<button class="btn" data-o="dummy">Dummy invoice</button><button class="btn p" data-o="pdf">Add orders</button>' : '') + '</div></div><div class="stages" id="nvSt"></div><div class="ord' + (NV.sel ? ' one' : '') + '"><div id="logOut">' + nvWait(6) + '</div><section id="nvOne"></section></div>';
    $('app').querySelector('.nh').onclick = function (e) { var b = e.target.closest('[data-o]'); if (!b) return; var o = b.getAttribute('data-o'); if (o === 'clear') { if ($('nvFind')) $('nvFind').value = ''; nvGo('orders', { q: '', sel: '' }); } else if (o === 'dummy') { nvGo('orders', { sub: 'pdf' }); $('app').querySelector('.nh').insertAdjacentElement('afterend', $('dummyIn').closest('.card')); } else nvGo('orders', { sub: o }); };
    drawLog();
  };
  drawLog = function () {
    if (!$('logOut') || !$('nvSt')) return;
    var all = !!NV.q || NV.stage === 'done' || NV.stage === 'off'; S.logQ = all ? NV.q || '*' : '';
    var cs = nvCards(all), words = NV.q.toLowerCase().split(/\s+/).filter(Boolean);
    if (NV.sel && !NV.stage) { var f = cs.filter(function (c) { return c.key === NV.sel; })[0]; NV.stage = f ? f.stage : 'ship'; }
    if (NV.oplat) cs = cs.filter(function (c) { return c.p === NV.oplat; });
    var n = {}; cs.forEach(function (c) { n[c.stage] = (n[c.stage] || 0) + 1; });
    var sts = NV_STX.filter(function (s) { return NV_ST.indexOf(s) >= 0 || (s[0] === 'draft' && n.draft) || s[0] === 'off'; });
    $('nvSt').innerHTML = (NV.q ? '' : sts.map(function (s) { return '<button data-st="' + s[0] + '" aria-pressed="' + (s[0] === NV.stage) + '">' + s[1] + (s[0] === 'done' || s[0] === 'off' ? '' : ' <span>' + (n[s[0]] || 0) + '</span>') + '</button>'; }).join('')) + (canOrder() && !NV.q ? '<button class="btn p up" id="nvUp">Upload POs</button>' : '') +
      '<select id="nvOp" aria-label="Platform">' + [['', 'All platforms'], ['blinkit', 'Blinkit'], ['swiggy', 'Swiggy'], ['zepto', 'Zepto'], ['manual', 'By hand']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === NV.oplat ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>';
    $('nvSt').onclick = function (e) { var b = e.target.closest('[data-st]'); if (b) { NV.stage = b.getAttribute('data-st'); NV.page = 1; NV.sel = ''; drawLog(); } };
    if ($('nvUp')) $('nvUp').onclick = nvPoUp;
    $('nvOp').onchange = function () { NV.oplat = this.value; NV.page = 1; NV.sel = ''; drawLog(); };
    var stn = {}; NV_STX.forEach(function (s) { stn[s[0]] = s[1]; });
    var list = cs.filter(function (c) { if (!words.length) return c.stage === NV.stage; var h = [c.wh, c.no, c.p, stn[c.stage], c.groups.join(' '), prettyDate(c.appt), prettyDate(c.d), prettyDate(c.made), c.hay].join(' ').toLowerCase(); return words.every(function (w) { return h.indexOf(w) >= 0; }); });
    var up = NV.stage === 'ship' || NV.stage === 'road', val = function (c) { return NV.stage === 'ship' ? c.d || '9' : NV.stage === 'road' ? c.appt || '9' : NV.stage === 'done' ? c.done || c.made || '' : c.made || ''; };
    list.sort(function (a, b) { var x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (up && !words.length ? 1 : -1) || b.units - a.units; });
    var per = 20, pages = Math.max(1, Math.ceil(list.length / per)), si = list.map(function (c) { return c.key; }).indexOf(NV.sel); if (si >= 0) NV.page = Math.floor(si / per) + 1; NV.page = Math.min(NV.page, pages);
    if (!nvPhone() && si < 0 && list.length) { NV.sel = list[(NV.page - 1) * per].key; }
    $('logOut').className = ''; $('logOut').innerHTML = list.slice((NV.page - 1) * per, NV.page * per).map(function (c) {
      return '<button class="or" data-k="' + esc(c.key) + '" aria-pressed="' + (c.key === NV.sel) + '"><span><b>' + esc(shWh(c.wh)) + '</b><small>' + (c.p === 'manual' ? esc(c.man.platform) : c.p === 'blinkit' ? 'Blinkit' : QC_NAMES[c.p]) + (c.no ? ' ' + esc(c.no) : ', no number yet') + (c.groups.length ? ' · ' + esc(c.groups.join(' + ')) : '') + '</small></span><span class="u">' + fmt(c.units) + ' units' + (c.notSent ? '<small class="badt">' + fmt(c.notSent) + ' not sent</small>' : '') + '</span><span class="g">' + nvTag(c) + '</span></button>';
    }).join('') || '<p class="muted pad">' + (S.logAllLoading ? 'Reading older orders…' : NV.q ? 'Nothing matches.' : 'No orders here.') + '</p>';
    if (pages > 1) $('logOut').insertAdjacentHTML('beforeend', '<div class="pager"><button class="btn" data-pg="-1"' + (NV.page < 2 ? ' disabled' : '') + '>Newer</button><span class="muted">' + NV.page + ' of ' + pages + '</span><button class="btn" data-pg="1"' + (NV.page >= pages ? ' disabled' : '') + '>More</button></div>');
    $('logOut').onclick = function (e) { var p = e.target.closest('[data-pg]'), b = e.target.closest('.or'); if (p) { NV.page += Number(p.getAttribute('data-pg')); NV.sel = ''; drawLog(); } if (b) { NV.sel = b.getAttribute('data-k'); NV.ed = null; drawLog(); if (nvPhone()) window.scrollTo(0, 0); } };
    var one = cs.filter(function (c) { return c.key === NV.sel; })[0]; document.querySelector('.ord').classList.toggle('one', !!one); document.body.classList.toggle('ordone', !!one && nvPhone());
    if (NV.busyOn && NV.busyOn === NV.sel && $('nvOne').innerHTML) return; // someone is typing in it
    nvOne(one);
  };
  /* ---- Orders → Upload POs: one upload for both apps. The PO goes into Orders here and into the Shipment Manager, where it is packed. ---- */
  var PO = NV.pos = { list: [] };
  function poRead(f) {
    var e = { name: f.name, st: 'read' }; PO.list.push(e); poDraw();
    f.arrayBuffer().then(function (buf) {
      return extractPdfText(buf.slice(0)).then(function (text) {
        if (/R\.O\.?\s*Number/i.test(text)) {
          var d = PlanCore.readRoPdf(text, S.boot.warehouses); if (!d.ok) throw new Error(d.message);
          e.p = 'blinkit'; e.text = text; e.d = d; e.no = d.roNo; return refreshBoot().then(null, function () { /* with the ROs already here */ });
        }
        return qcPdfItems(buf.slice(0)).then(function (pages) {
          var x = qcParsePo(pages), all = []; e.p = x.platform; e.d = x; e.no = x.po;
          pages.forEach(function (pg, i) { pg.forEach(function (t) { all.push([t.s, Math.round(t.x * 10) / 10, t.y - i * 100000]); }); }); // as the Shipment Manager's own page sends it
          e.text = JSON.stringify(all); return S.qc ? null : api('getQc', S.token).then(function (r) { S.qc = r; });
        });
      });
    }).then(function () {
      if (PO.list.some(function (x) { return x !== e && x.no === e.no && x.p === e.p; })) throw new Error('PO ' + e.no + ' is already in this list.');
      e.st = 'ready'; e.here = poHere(e); poDraw();
      return apiCall('poToShipmentManager', [S.token, { platform: e.p, text: e.text, check: true }]).then(function (r) { e.sm = r; e.smWh = r.warehouse; }, function (x) { e.smErr = x.message; });
    }).then(poDraw, function (x) { e.st = 'err'; e.msg = /^not a Swiggy/.test(x.message) ? 'This is not a Blinkit, Swiggy or Zepto PO.' : x.message || String(x); poDraw(); });
  }
  /** Is this PO in Orders already? */
  function poHere(e) {
    if (e.p === 'blinkit') return [].concat(S.boot.openROs || [], S.boot.delivered || []).some(function (r) { return r.roNo === e.no && r.status !== 'Cancelled'; });
    return (((S.qc || {})[e.p] || {}).pos || []).some(function (x) { return String(x.po) === String(e.no); });
  }
  function poStop(e) { // what has to be chosen or put right first
    if (e.st !== 'ready') return '';
    if (!e.here && !e.d.wh) return 'Choose the warehouse';
    if (e.p === 'blinkit' && !e.here && pdfAskOpen(e)) return 'Say if it is the same RO';
    if (e.sm && !e.sm.already && !e.smWh) return 'Choose the Shipment Manager\'s warehouse';
    return !e.sm && !e.smErr ? 'Checking' : '';
  }
  function poTodo(e) { return e.st === 'ready' && !(e.here && ((e.sm && e.sm.already && !e.sm.missing) || e.smOk)); }
  function poSel(cls, i, list, v) { return '<select class="' + cls + '" data-i="' + i + '"><option value="">Choose…</option>' + list.map(function (w) { return '<option value="' + esc(w) + '"' + (w === v ? ' selected' : '') + '>' + esc(shWh(w)) + '</option>'; }).join('') + '</select>'; }
  function poCard(e, i) {
    var x = '<button class="btn sm" data-px="' + i + '">Remove</button>';
    if (e.st === 'read') return '<div class="poc"><b>' + esc(e.name) + '</b><span class="muted"><span class="spin"></span> Reading…</span></div>';
    if (e.st === 'err') return '<div class="poc"><div class="pt"><b>' + esc(e.name) + '</b>' + x + '</div><p class="badt">' + esc(e.msg) + '</p></div>';
    var d = e.d, bl = e.p === 'blinkit', units = bl ? d.sum : d.units, m = skuMap(), warn = [], busy = e.st === 'save';
    if (bl && !d.totalOk) warn.push('The items add up to ' + fmt(d.sum) + ', but the PDF says ' + fmt(d.total) + '. Check the PDF before saving.');
    if (bl && !e.here) { var ng = d.lines.filter(function (l) { return !(m[l.item] && m[l.item].group); }); if (ng.length) warn.push('No TBI, TBO or TBG group yet: ' + ng.map(function (l) { return skuText((m[l.item] || {}).sku, l.item); }).join(', ') + '. An admin sets it in Settings, Items.'); }
    if (e.sm && e.sm.unmapped.length) warn.push('Cannot be packed until they are added to the Shipment Manager\'s SKU Master: item ' + e.sm.unmapped.map(function (u) { return u.itemCode + ' (' + fmt(u.qty) + ')'; }).join(', ') + '.');
    if (e.sm && e.sm.skipped.length) warn.push('Quantity not readable in the PDF, so left out in the Shipment Manager: item ' + e.sm.skipped.join(', ') + '.');
    if (e.sm && e.sm.units !== units) warn.push('The Shipment Manager reads ' + fmt(e.sm.units) + ' units, Orders ' + fmt(units) + '. Check the PDF.');
    var side = function (name, ok, txt, err) { return '<li><span class="muted">' + name + '</span>' + (err ? '<span class="badt">' + esc(err) + '</span>' : nvPill(txt, ok)) + '</li>'; };
    return '<div class="poc"><div class="pt"><div><b>' + esc(shWh(d.wh || d.whRaw || 'Warehouse not known')) + '</b><span class="muted">' + (bl ? 'Blinkit' : QC_NAMES[e.p]) + ' ' + esc(e.no) + ' · ' + fmt(units) + ' units · ' + d.lines.length + ' items' + (d.expiry ? ' · expires ' + prettyDate(d.expiry) : '') + '</span></div>' + (e.done || busy ? '' : x) + '</div>' +
      '<ul>' + side('Orders', e.here ? 'ok' : '', e.hereOk ? 'Saved' : e.here ? 'Already there' : busy ? 'Saving' : 'Will be added', e.hereErr) +
      side('Shipment Manager', e.smOk || (e.sm && e.sm.already) ? 'ok' : '', e.smOk ? 'Ready to pack' : !e.sm ? '<span class="spin"></span> Checking' : e.sm.already ? (e.sm.already === 'Uploaded' ? (e.sm.missing ? fmt(e.sm.missing) + ' missing items will be added' : 'Already there') : 'Already ' + e.sm.already.toLowerCase()) : busy ? 'Saving' : 'Will be added', e.smErr) + '</ul>' +
      (e.done || busy ? '' : (!e.here && (e.askWh = e.askWh || !d.wh) ? '<label>Warehouse in Orders' + (bl ? poSel('poW', i, S.boot.warehouses || [], d.wh) : '<input type="text" class="poW" data-i="' + i + '" value="' + esc(d.wh || '') + '">') + '</label>' : '') +
        (e.sm && !e.smOk && !e.sm.already && (e.askSm = e.askSm || !e.sm.warehouse) ? '<label>Warehouse in the Shipment Manager' + (e.sm.facility ? ' <span class="muted">(PDF: ' + esc(e.sm.facility) + ')</span>' : '') + poSel('poS', i, e.sm.warehouses, e.smWh) + '</label>' : '')) +
      (e.done || busy || !bl || e.here ? '' : pdfAskHtml(e, i)) + (e.done ? '' : warn.map(function (w) { return '<p class="wrn">' + esc(w) + '</p>'; }).join('')) + '</div>';
  }
  function poDraw() {
    var b = $('poList'); if (!b) return; b.innerHTML = PO.list.map(poCard).join('');
    var todo = PO.list.filter(poTodo), stop = todo.map(poStop).filter(Boolean)[0], busy = PO.list.some(function (e) { return e.st === 'save' || e.st === 'read'; }), all = PO.list.length && !todo.length && !busy;
    $('poGo').classList.toggle('hidden', !todo.length && !busy); $('poGo').disabled = !!stop || busy; $('poGo').textContent = busy ? 'Working…' : 'Save ' + (todo.length === 1 ? 'this PO' : todo.length + ' POs');
    $('poNote').textContent = stop && !busy ? stop + (stop === 'Checking' ? '…' : ' first.') : all && PO.list.some(function (e) { return e.done; }) ? 'Done. In the Shipment Manager, pick the PO in Pack.' : '';
    $('poX').textContent = all ? 'Close' : 'Cancel';
  }
  function poSaveOne(e) {
    if (e.p === 'blinkit' && !e.here && pdfAskOpen(e)) { poDraw(); return Promise.resolve(); } // the PO saved just before changed what this one is near to
    e.st = 'save'; e.hereErr = ''; e.smErr = ''; poDraw(); var d = e.d, bl = e.p === 'blinkit';
    var here = e.here ? Promise.resolve() : bl ? (function () { var join = pdfJoin(e); return api('importPdfRO', S.token, { roNo: d.roNo, roDate: d.roDate, roAt: d.roAt, expiry: d.expiry, wh: d.wh, lines: d.lines }, join[0], false, join[1]); })().then(function (r) { if (r.openROs) { SQ.v++; S.boot.openROs = r.openROs; refreshPlanAfterRoChange(); } e.hereOk = !r.skipped; })
      : api('importQcPo', S.token, e.p, { po: d.po, wh: d.wh, release: d.release, expiry: d.expiry, lines: d.lines.map(function (l) { return { code: l.code, code2: l.code2 || '', qty: l.qty, name: qcNameOf(e.p, l.code, l.code2) ? '' : qcRepName(e.p, l.code) || '' }; }) }).then(function (r) { S.qc = r.qc; if (S.dash) S.dash.qc = r.qc; e.hereOk = true; });
    return here.then(function () { e.here = true; }, function (x) { e.hereErr = 'Not saved: ' + x.message; }).then(function () {
      return apiCall('poToShipmentManager', [S.token, { platform: e.p, text: e.text, wh: e.smWh || '' }]).then(function (r) { e.sm = r; e.smOk = true; }, function (x) { e.smErr = 'Not saved: ' + x.message; });
    }).then(function () { e.done = !!(e.here && e.smOk); e.st = e.done ? 'done' : 'ready'; poDraw(); });
  }
  function nvPoUp() {
    if (!PO.list.some(function (e) { return e.st === 'save'; })) PO.list = [];
    openModal('<div class="pou"><h2>Upload POs' + infoQ('Blinkit, Swiggy and Zepto PO PDFs. Each PO goes into Orders and into the Shipment Manager, ready for packing.') + '</h2>' +
      '<label class="bdrop" id="poDrop"><input type="file" accept="application/pdf,.pdf" multiple id="poIn"><b>' + (nvPhone() ? 'Add PO PDFs' : 'Drop the PO PDFs here') + '</b><span class="btn">Choose files</span></label><div id="poList"></div><div class="pf"><span class="muted" id="poNote" aria-live="polite"></span><button class="btn" id="poX">Cancel</button><button class="btn p hidden" id="poGo">Save</button></div></div>');
    $('modalBox').style.maxWidth = '680px'; var add = function (fs) { var a = Array.prototype.slice.call(fs), pdf = a.filter(function (f) { return /\.pdf$/i.test(f.name); }); if (pdf.length < a.length) toast('Only PDF files can be added.', 4000); pdf.forEach(poRead); };
    $('poIn').onchange = function () { add(this.files); this.value = ''; }; $('poX').onclick = closeModal;
    var z = $('poDrop'); ['dragover', 'dragleave', 'drop'].forEach(function (n) { z.addEventListener(n, function (e) { e.preventDefault(); z.classList.toggle('over', n === 'dragover'); if (n === 'drop') add(e.dataTransfer.files); }); });
    $('poList').onclick = function (e) { var s = e.target.closest('.pSame'), b = e.target.closest('[data-px]'); if (s) { pdfAnswer(PO.list[Number(s.getAttribute('data-i'))], s.getAttribute('data-a')); poDraw(); } if (b) { PO.list.splice(Number(b.getAttribute('data-px')), 1); poDraw(); } };
    $('poList').onchange = function (e) { var t = e.target, x = PO.list[Number(t.getAttribute('data-i'))]; if (!x) return; if (t.classList.contains('poW')) x.d.wh = t.value.trim(); if (t.classList.contains('poS')) x.smWh = t.value; poDraw(); };
    $('poGo').onclick = function () { PO.list.filter(poTodo).reduce(function (p, e) { return p.then(function () { return poSaveOne(e); }); }, Promise.resolve()).then(function () { if (S.tab === 'log' && $('logOut')) { S.logAllAt = 0; drawLog(); } }); };
    poDraw();
  }

  function nvOne(c) {
    var box = $('nvOne'); if (!c) { box.innerHTML = ''; return; }
    var P = [['Made', 1], ['To ship', 2], ['On the road', 3], ['Delivered', 4]], at = { draft: 1, num: 1, ship: 2, road: 3, done: 4, off: 0 }[c.stage], edit = canOrder();
    var head = '<button class="back ph" id="oBack">' + nvIcon('M15 5l-7 7 7 7') + ' Orders</button><div class="oh"><h2>' + esc(shWh(c.wh)) + '</h2><span class="muted">' + fmt(c.units) + ' units' + (c.made ? ' · made ' + prettyDate(c.made) : '') + '</span></div><ol class="path">' + P.map(function (p) { return '<li class="' + (p[1] <= at ? 'on' : '') + '">' + p[0] + '</li>'; }).join('') + '</ol>';
    var tbl = function (rows, cols) { return '<table class="t"><thead><tr>' + cols.map(function (x, i) { return '<th' + (i ? ' class="right"' : '') + '>' + x + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table>'; };
    if (c.p !== 'blinkit') {
      var L = c.po ? c.po.lines.map(function (l) { return [l.name || l.code, l.qty]; }) : c.man.lines.map(function (l) { return [l.sku, l.qty]; });
      box.innerHTML = head + '<p>' + (c.p === 'manual' ? esc(c.man.platform) : QC_NAMES[c.p] + ' PO') + ' ' + esc(c.no || '') + (c.d ? ' · leaves ' + prettyDate(c.d) : '') + (c.appt ? ' · appointment ' + prettyDate(c.appt) : '') + '</p>' + tbl(L.map(function (l) { return '<tr><th scope="row">' + esc(l[0]) + '</th><td class="right">' + fmt(l[1]) + '</td></tr>'; }), ['Item', 'Units']) + '<button class="btn p big" id="oPlat">Dates and changes</button>';
      $('oPlat').onclick = function () { if (c.po) { S.qcLogOpen = S.qcLogOpen || {}; S.qcLogOpen[c.p + '|' + c.no] = true; S.qcLogF = S.qcLogF || {}; S.qcLogF[c.p] = { from: '', to: '', wh: '', st: '', q: c.no }; } nvGo('orders', { sub: 'plat', oplat: c.p }); };
    } else {
      var rs = c.card.rows.slice().sort(function (a, b) { return groupList().indexOf(a.group) - groupList().indexOf(b.group); }), g = roGroups(rs)[0] || { appt: '', wh: c.wh }, live = c.stage !== 'off';
      var next = { draft: 'Now on Blinkit', num: '', ship: 'Mark shipped', road: 'Mark delivered' }[c.stage], tabs = []; rs.forEach(function (r) { if (r.tabs && tabs.indexOf(r.tabs) < 0) tabs.push(r.tabs); });
      box.innerHTML = head + (edit && live ? '<div class="of"><label class="w">RO number<input type="text" id="oNo" inputmode="numeric" value="' + esc(c.no || '') + '"></label><label>Leaves on<input type="date" id="oDs" value="' + esc(dispatchOf(g)) + '"' + (c.stage === 'done' || c.stage === 'road' ? ' disabled' : '') + '></label><label>Appointment<input type="date" id="oAp" value="' + esc(g.appt || '') + '"></label></div>' : '<p>' + (c.no ? 'RO ' + esc(c.no) : 'No RO number') + (g.appt ? ' · appointment ' + prettyDate(g.appt) : '') + '</p>') +
        (g.appt && g.dispatchFixed && c.stage === 'ship' ? '<p class="muted small">Day set by hand' + infoQ('The day it leaves was set by hand. Empty it and save to follow the appointment again.') + '</p>' : '') + (c.stage === 'done' ? '<p class="small">' + deliveredPill(rs[0], rs) + '</p>' : '') + '<div id="oMsg"></div>' +
        (edit && live ? '<div class="ja wide">' + (next ? '<button class="btn p" id="oNext">' + next + '</button>' : '<button class="btn p" id="oPdf">Add R.O. PDF</button>') + '<button class="btn" id="oSave" disabled>Save changes</button></div><div id="oWhen" class="when hidden"></div>' : '') +
        (c.no ? '<p class="small">Balance in the Shipment Manager: ' + roNoHtml(c.no) + '</p>' : '') +
        tbl(rs.map(function (r) { return '<tr data-k="' + esc(r.key) + '"' + (r.status === 'Cancelled' ? ' class="off"' : '') + '><th scope="row">' + esc(r.sku || 'No SKU') + '<small>' + r.item + ' · ' + esc(r.group || 'no group') + (r.status === 'Cancelled' ? ' · cancelled' : '') + '</small>' +
          (r.shortQty ? '<small class="badt">' + fmt(r.shortQty) + ' not sent</small>' + (edit ? '<input type="text" class="oWhy" maxlength="500" placeholder="Why not sent?" value="' + esc(r.shortNote || '') + '">' : r.shortNote ? '<small>Why: ' + esc(r.shortNote) + '</small>' : '') : '') + '</th><td class="right">' + (edit && live && r.status !== 'Cancelled' && c.stage !== 'done' ? '<input type="number" class="oQ" min="1" inputmode="numeric" aria-label="Ordered" value="' + r.qty + '">' : fmt(r.qty)) + '</td><td class="right">' + (r.shippedQty != null && r.shippedQty !== '' && (r.shippedOn || r.status === 'Delivered') ? fmt(r.shippedQty) : '–') + '</td></tr>'; }), ['Item', 'Ordered', 'Shipped']) +
        '<p class="muted small">' + (tabs.length ? 'In the Blinkit Sheet: ' + esc(tabs.join(', ')) : 'Not in a month tab') + (rs[0].createdBy ? ' · made by ' + esc(rs[0].createdBy) : '') + '</p>' +
        (edit ? '<details class="more in"><summary>Other changes</summary><div>' + (live ? '<label class="ck">Change the stage <select id="oSt"><option value="">Choose…</option><option value="Planned">Draft, not on Blinkit yet</option><option value="Created">On Blinkit, not shipped</option><option value="Shipped">Shipped</option><option value="Delivered">Delivered</option></select></label>' + (c.no && c.stage !== 'done' ? '<button class="btn" id="oMove">Moved to another warehouse</button>' : '') + '<button class="btn hold" id="oOff"><i></i><span>Hold to cancel this order</span></button>' : '<button class="btn" id="oUndo">Put it back as an open order</button>') + '</div></details>' : '');
      if (edit) nvOneWire(c, rs, g);
    }
    if ($('oBack')) $('oBack').onclick = function () { NV.sel = ''; drawLog(); window.scrollTo(0, 0); };
  }
  function nvSave(c, ch, text) {
    mergeLogRows(applyLocal(inBatches(c.card.batches), ch)); refreshPlanAfterRoChange(); NV.busyOn = ''; bgSave('updateBatch', [S.token, c.card.batches, ch]);
    var nw = nvCards(true).filter(function (x) { return x.p === 'blinkit' && x.card.batches.some(function (b) { return c.card.batches.indexOf(b) >= 0; }); })[0]; if (nw) { NV.sel = nw.key; if (!NV.q) NV.stage = nw.stage; }
    drawLog(); toast(text); nvFlash('.or[aria-pressed=true]');
  }
  function nvOneWire(c, rs, g) {
    var box = $('nvOne'), t = today(), who = shWh(c.wh) + ', ' + fmt(c.units) + ' units', dirty = function () { NV.busyOn = NV.sel; if ($('oSave')) $('oSave').disabled = false; };
    NV.busyOn = ''; box.oninput = function (e) { if (e.target.matches('#oNo, #oDs, #oAp, .oQ')) dirty(); };
    if ($('oPdf')) $('oPdf').onclick = function () { nvGo('orders', { sub: 'pdf' }); };
    if ($('oSave')) $('oSave').onclick = function () {
      var ch = { appt: $('oAp').value, roNo: $('oNo').value.trim() }, bad = null, q = [];
      if (!$('oDs').disabled && $('oDs').value !== dispatchOf(g)) { if ($('oDs').value && !isWorkDay($('oDs').value)) { nvShake($('oDs')); $('oMsg').innerHTML = msgs([prettyDate($('oDs').value) + ' is not a dispatch day.'], 'bad'); return; } ch.dispatch = $('oDs').value; }
      Array.prototype.forEach.call(box.querySelectorAll('.oQ'), function (i) { var k = i.closest('tr').getAttribute('data-k'), v = Math.round(Number(i.value)), r = rs.filter(function (x) { return x.key === k; })[0]; if (!(v > 0)) bad = bad || i; else if (v !== Number(r.qty)) q.push([k, v]); });
      if (bad) { nvShake(bad); $('oMsg').innerHTML = msgs(['A quantity must be more than 0.'], 'bad'); return; }
      var used = ch.roNo !== String(c.no || '') ? roNoUsed(ch.roNo, c.wh, rs.map(function (r) { return Number(r.item); }), c.card.batches) : '';
      appConfirm((used ? used + '\n\nSave it anyway for ' : 'Save the changes to ') + who + '?' + (q.length ? '\n\n' + q.length + ' quantit' + (q.length > 1 ? 'ies change' : 'y changes') + ', here and in the Blinkit Sheet.' : ''), used ? 'Save anyway' : 'Save', used ? 'r' : 'p').then(function (ok) {
        if (!ok) return; q.forEach(function (x) { mergeLogRows(applyLocal(function (r) { return r.key === x[0]; }, { qty: x[1] })); bgSave('updateROLine', [S.token, x[0], { qty: x[1] }]); }); nvSave(c, ch, shWh(c.wh) + ': saved.');
      });
    };
    var when = function (st) {
      var dl = st === 'Delivered', w = $('oWhen'), d0 = dl ? (g.appt && g.appt < t ? g.appt : t) : (dispatchOf(g) && dispatchOf(g) < t ? dispatchOf(g) : t);
      w.classList.remove('hidden'); w.innerHTML = '<label>' + (dl ? 'Delivered on' + infoQ('Its quantities leave the month tab once Blinkit\'s stock shows it, within ' + DELIVERED_KEEP + ' days.') : 'Shipped on' + infoQ('Orders in the Shipment Manager are marked shipped by themselves. Use this only for one that is not there.')) + '<input type="date" id="oD" max="' + t + '" value="' + d0 + '"></label><button class="btn p" id="oDo">' + (dl ? 'Mark delivered' : 'Mark shipped') + '</button>' + (dl ? '' : '');
      $('oDo').onclick = function () { var v = $('oD').value; if (!v || v > t) { nvShake($('oD')); return; } nvSave(c, dl ? { status: 'Delivered', deliveredOn: v } : { status: 'Shipped', shippedOn: v }, shWh(c.wh) + (dl ? ' delivered ' : ' shipped ') + prettyDate(v) + '.'); };
    };
    if ($('oNext')) $('oNext').onclick = function () { if (c.stage === 'draft') nvSave(c, { status: 'Created' }, shWh(c.wh) + ' is on Blinkit.'); else when(c.stage === 'road' ? 'Delivered' : 'Shipped'); };
    if ($('oSt')) $('oSt').onchange = function () { var v = this.value; if (!v) return; if (v === 'Shipped' || v === 'Delivered') { when(v); $('oWhen').scrollIntoView({ block: 'nearest' }); return; } var s = this; appConfirm('Change ' + who + ' to “' + s.options[s.selectedIndex].text + '”?', 'Change', 'p').then(function (ok) { if (ok) nvSave(c, { status: v }, 'Changed.'); else s.value = ''; }); };
    if ($('oMove')) $('oMove').onclick = function () { nvMove(c.no, ''); };
    if ($('oUndo')) $('oUndo').onclick = function () { appConfirm('Put ' + who + ' back as an open order? Its quantities go back into the month tab.', 'Put it back', 'p').then(function (ok) { if (ok) nvSave(c, { status: 'Created' }, 'Open again.'); }); };
    if ($('oOff')) nvHold($('oOff'), function () { nvSave(c, { status: 'Cancelled' }, shWh(c.wh) + ' cancelled.'); });
    box.onchange = function (e) { if (!e.target.classList.contains('oWhy')) return; var k = e.target.closest('tr').getAttribute('data-k'), v = e.target.value.trim(); mergeLogRows(applyLocal(function (r) { return r.key === k; }, { shortNote: v })); bgSave('updateROLine', [S.token, k, { shortNote: v }]); };
  }
  /** Hold 1.5 seconds to confirm; the keyboard's Enter asks in a window instead. */
  function nvHold(b, fn) {
    var t = null, stop = function () { if (t) { clearTimeout(t); t = null; } b.classList.remove('go'); };
    b.onpointerdown = function (e) { if (e.button) return; b.classList.add('go'); t = setTimeout(function () { stop(); b._held = true; fn(); }, 1500); };
    b.onpointerup = b.onpointerleave = b.onpointercancel = function () { if (t) { stop(); toast('Let go too early. Nothing changed.'); } };
    b.oncontextmenu = function (e) { e.preventDefault(); };
    b.onkeydown = function (e) { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); appConfirm(b.textContent.replace('Hold to c', 'C') + '?', 'Yes', 'r', 'No').then(function (ok) { if (ok) fn(); }); };
  }
  function nvCal(box) {
    var d = S.dash; if (!d) return; S.dashCalOpen = true; S.dashWh = NV.cwh || '';
    box.innerHTML = nvBackHead('Calendar' + infoQ('Tap a day to see or move its orders. The bar fills up to ' + fmt(dConf().cap) + ' units.<br>It shows the open ROs, the delivered ROs for 20 days after delivery, and the Swiggy and Zepto POs on their shipping and appointment days. 🚚 dispatch · 📦 packing · 📍 arrival · ⚠ runs out before next arrival · ⏳ expires. Dispatch with an appointment = appointment − shipping days.')).replace('</div>', '<select id="cWh" aria-label="Warehouse"><option value="">All warehouses</option>' + (S.boot.warehouses || []).map(function (w) { return '<option value="' + esc(w) + '"' + (w === S.dashWh ? ' selected' : '') + '>' + esc(shWh(w)) + '</option>'; }).join('') + '</select></div>') + '<details id="dCal" class="card" open><summary></summary><div id="dCalBody"></div></details>';
    nvWire(); $('cWh').onchange = function () { NV.cwh = this.value; drawDash(); };
    S.remindShown = true; // passed appointments are on Today, so the calendar does not open the reminder window
    $('dCal').parentNode.addEventListener('toggle', function (e) { if (e.target.id === 'dCal') e.stopPropagation(); }, true);
    initDashCal(d, nvCalc().rows, 0);
  }

  /* ---- Stock ---- */
  function nvStockSeg() { var n = nvCalc().rows.filter(function (r) { return r.noRo > 0; }).length; return nvSeg('nvStock', [['out', 'Running out'], ['make', 'What to make'], ['noro', 'Without RO' + (n ? ' ' + n : '')]], NV.stock); }
  function nvStockDraw(box) {
    var c = nvCalc(), no = NV.stock === 'noro', plat = no ? 'blinkit' : NV.splat || 'blinkit', q = String(NV.sq || '').toLowerCase().split(/\s+/).filter(Boolean);
    var base = plat === 'blinkit' ? c.rows.filter(function (r) { return no ? r.noRo > 0 : r.rate > 0; }) : qcItemRows(plat), whs = {}; base.forEach(function (r) { whs[r.wh] = 1; });
    if (NV.swh && !whs[NV.swh]) NV.swh = '';
    var list = base.filter(function (r) { return (!NV.swh || r.wh === NV.swh) && q.every(function (w) { return (r.wh + ' ' + (r.qc ? r.sku + ' ' + r.code : skuOf(r.item)) + ' ' + r.item + ' ' + r.group).toLowerCase().indexOf(w) >= 0; }); });
    var so = NV.ss = NV.ss || { k: 'days', d: 1 }, val = function (r) { return so.k === 'sku' ? String(r.qc ? r.sku : skuOf(r.item) || '') : so.k === 'has' ? (r.has == null ? r.pos : r.has) : r[so.k]; };
    if (no) list.sort(function (a, b) { return b.noRo - a.noRo; }); else list.sort(function (a, b) { var x = val(a), y = val(b), e = (x == null || x === '') - (y == null || y === ''); return e || (typeof x === 'string' ? x.localeCompare(y) : x - y) * so.d || b.rate - a.rate; });
    var per = 25, pages = Math.max(1, Math.ceil(list.length / per)); NV.page = Math.min(Math.max(1, NV.page), pages);
    var H = [['sku', 'Item'], ['rate', 'Per day'], ['has', plat === 'blinkit' ? 'W/D' : 'Stock'], ['shipped', 'Shipped'], ['planned', 'Planned'], ['days', 'Lasts'], ['rec', 'Suggested']], z = '<span class="muted">–</span>';
    var row = function (r) {
      var nm = '<th scope="row">' + esc(r.qc ? r.sku : skuOf(r.item) || 'No SKU') + '<small>' + esc(shWh(r.wh)) + ' · ' + esc(r.qc ? r.item : r.item + (r.group ? ' · ' + r.group : '')) + (r.locked ? ' · locked on Blinkit' : '') + '</small></th>', at = ' data-wh="' + esc(r.wh) + '" data-it="' + r.item + '"', td = function (l, v) { return '<td class="right" data-l="' + l + '">' + v + '</td>'; };
      if (no) return '<tr>' + nm + td('On the way at Blinkit', fmt(r.on)) + td('In our ROs', fmt(r.have)) + td('Without RO', '<span class="pill bad">' + fmt(r.noRo) + '</span>') + '<td class="act"><button class="btn" data-fix="' + esc(r.wh) + '|' + r.item + '|' + r.noRo + '">Correct it</button></td></tr>';
      var has = r.has == null ? r.pos : r.has, dl = r.delivAdj || 0, qa = ' data-p="' + r.qc + '" data-wh="' + esc(r.whKey) + '" data-code="' + esc(r.code) + '"';
      return '<tr>' + nm + td('Per day', fmt(r.rate, 1)) + td(H[2][1], (!r.qc && r.has != null && r.whs != null ? fmt(r.whs) + '/' + fmt(r.has - dl - r.whs) : fmt(has)) + (dl ? '<small><span class="dlTip"' + at + ' data-n="' + dl + '" data-s="' + (r.has - dl) + '" data-sd="' + esc((c.dsi || {}).stockDate || '') + '">+' + fmt(dl) + ' delivered</span></small>' : '')) +
        td('Shipped', r.shipped ? (r.qc ? '<span class="qcLnTip"' + qa + ' data-k="way">' : '<span class="shTip"' + at + ' data-n="' + r.shipped + '">') + fmt(r.shipped) + '</span>' : z) + td('Planned', r.planned ? (r.qc ? '<span class="qcLnTip"' + qa + ' data-k="open">' : '<span class="plTip"' + at + ' data-n="' + r.planned + '">') + fmt(r.planned) + '</span>' + (r.noRo > 0 ? '<small class="noro">' + fmt(r.noRo) + ' no RO</small>' : '') + (r.unsent > 0 ? '<small>' + fmt(r.unsent) + ' not sent</small>' : '') : z) +
        td('Lasts', r.days == null ? z : '<span class="pill ' + nvDaysCls(r.days) + ' hv nvw" tabindex="0" data-w="' + esc('Lasts ' + fmtDays(r.days) + ' days|' + (dl ? 'Stock: ' + fmt(has - dl) + '|Delivered: + ' + fmt(dl) : 'Stock: ' + fmt(has)) + '|Sells a day: ÷ ' + fmt(r.rate, 1) + (c.el && !r.qc ? '|Days since the stock date: − ' + c.el : '') + (r.days < 0 ? '|Ran out about ' + Math.ceil(-r.days) + ' days ago' : '') + (r.daysAll != null ? '|With shipped and planned too: ' + fmtDays(r.daysAll) + ' days' : '')) + '">' + fmtDays(r.days) + (fmtDays(r.days) === '1' ? ' day' : ' days') + '</span>') + td('Suggested', r.rec ? fmt(r.rec) : z) + '</tr>';
    };
    var had = document.activeElement && document.activeElement.id === 'sQ';
    box.innerHTML = '<div class="nh"><h1>' + (no ? 'Planned without RO' + infoQ('These units are on their way at Blinkit, but no open RO of ours explains them. The RO may have been made directly on Blinkit, or its PDF was never added.') : 'What runs out first') + '</h1>' + nvStockSeg() + '</div>' + '' +
      '<div class="tools">' + (no ? '' : '<select id="sP" aria-label="Platform">' + [['blinkit', 'Blinkit'], ['swiggy', 'Swiggy'], ['zepto', 'Zepto']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === plat ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>') + '<select id="sW" aria-label="Warehouse"><option value="">All warehouses</option>' + Object.keys(whs).sort(whCmp).map(function (w) { return '<option value="' + esc(w) + '"' + (w === NV.swh ? ' selected' : '') + '>' + esc(shWh(w)) + '</option>'; }).join('') + '</select><input type="search" id="sQ" placeholder="Find an item" value="' + esc(NV.sq || '') + '"><button class="btn" id="sX">Download Excel</button>' + (no && canOrder() ? '<button class="btn" id="sMv">Move an RO</button>' : '') + '</div>' +
      (list.length ? '<table class="t rsp' + (no ? ' no' : '') + '"><thead><tr>' + (no ? ['Item', 'On the way at Blinkit', 'In our ROs', 'Without RO', ''].map(function (x, i) { return '<th' + (i ? ' class="right"' : '') + '>' + x + '</th>'; }).join('') : H.map(function (h, i) { return '<th' + (i ? ' class="right"' : '') + '><button class="srt' + (so.k === h[0] ? ' on' : '') + '" data-s="' + h[0] + '">' + h[1] + (so.k === h[0] ? (so.d > 0 ? ' ▲' : ' ▼') : '') + '</button></th>'; }).join('')) + '</tr></thead><tbody>' + list.slice((NV.page - 1) * per, NV.page * per).map(row).join('') + '</tbody></table>' :
        '<p class="muted pad">' + (!c.rows.length && plat === 'blinkit' ? 'No plan yet. Make a plan once and this fills from it.' : no ? 'Nothing to correct. Every planned unit has an RO.' : 'No item matches.') + '</p>') +
      (pages > 1 ? '<div class="pager"><button class="btn" data-pg="-1"' + (NV.page < 2 ? ' disabled' : '') + '>Back</button><span class="muted">' + NV.page + ' of ' + pages + ' · ' + list.length + ' items</span><button class="btn" data-pg="1"' + (NV.page >= pages ? ' disabled' : '') + '>Next</button></div>' : '');
    nvWire(); if ($('sP')) $('sP').onchange = function () { NV.splat = this.value; NV.swh = ''; NV.page = 1; drawDash(); };
    $('sW').onchange = function () { NV.swh = this.value; NV.page = 1; drawDash(); };
    $('sQ').oninput = function () { NV.sq = this.value; NV.page = 1; var p = this.selectionStart; drawDash(); try { $('sQ').setSelectionRange(p, p); } catch (e) { /* fine */ } }; if (had) $('sQ').focus();
    box.onclick = function (e) { var s = e.target.closest('[data-s].srt'), p = e.target.closest('[data-pg]'), f = e.target.closest('[data-fix]'); if (s) { var k = s.getAttribute('data-s'); NV.ss = { k: k, d: so.k === k ? -so.d : k === 'days' || k === 'sku' ? 1 : -1 }; drawDash(); } if (p) { NV.page += Number(p.getAttribute('data-pg')); drawDash(); window.scrollTo(0, 0); } if (f) nvFix(f.getAttribute('data-fix')); };
    if ($('sMv')) $('sMv').onclick = function () { nvMove('', NV.swh || ''); };
    $('sX').onclick = function () { needLib('xlsx').then(function () { var out = list.map(function (r) { var o = { Warehouse: r.wh, SKU: r.qc ? r.sku : skuOf(r.item) || '', 'Item ID': r.qc ? r.code : r.item, Group: r.group || '' }; if (no) { o['On the way at Blinkit'] = r.on; o['In our ROs'] = r.have; o['Without RO'] = r.noRo; } else { o['Per day'] = r.rate; o.Stock = r.has == null ? r.pos : r.has; o.Shipped = r.shipped || 0; o.Planned = r.planned || 0; o.Days = r.days == null ? '' : Math.round(d0(r.days) * 10) / 10; o.Suggested = r.rec || 0; } return o; }); var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(out), 'Items'); saveBlob(new Blob([XLSX.write(wb, { bookType: 'xlsx', type: 'array' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), (no ? 'Planned_without_RO_' : 'Stock_') + today() + '.xlsx'); }, function (e) { toast(e.message, 6000); }); };
  }

  /* ---- Settings: the old cards, one group at a time ---- */
  var NV_SET = [['Planning', 'Days to cover, rounding', /^Planning/], ['Dispatch', 'Days, capacity, travel time', /^Dispatch/], ['Items', 'Groups and platform codes', /^SKUs/], ['Platform cities', 'Swiggy and Zepto', /cities/], ['Blinkit Sheet', 'New month, new warehouse, sync', /^Month tabs/], ['Connections', 'Inventory, Shipment Manager', /Travalate Inventory|Shipment Manager/], ['People', 'Logins and roles', null], ['Maintenance', 'Close the planner for others', /Maintenance/], ['My account', 'PIN and log out', null]];
  function nvSettings() {
    var list = NV_SET.filter(function (x) { return x[0] === 'My account' || (can('Admin') && tvMay('set.e') && (x[0] !== 'People' || tvMay('people.e')) && (x[0] !== 'Maintenance' || role() === 'Super Admin')); }); if (!list.some(function (x) { return x[0] === NV.set; })) NV.set = list[0][0];
    var it = list.filter(function (x) { return x[0] === NV.set; })[0];
    if (NV.set === 'People') { S.tab = 'users'; OLD.renderUsers(); } else if (NV.set === 'My account') { S.tab = 'account'; OLD.renderAccount(); } else { S.tab = 'settings'; OLD.renderSettings(); }
    var a = $('app'), body = document.createElement('div'); body.className = 'setb'; while (a.firstChild) body.appendChild(a.firstChild);
    if (it[2]) Array.prototype.forEach.call(body.children, function (x) { var hd = x.querySelector('h2, summary'); x.style.display = hd && it[2].test(hd.textContent.replace(/^[^A-Za-z]+/, '')) ? '' : 'none'; if (it[0] === 'Connections' && x.tagName === 'DETAILS') x.open = true; });
    a.innerHTML = '<div class="nh"><h1>Settings</h1></div><div class="sett"><nav class="whs" id="nvSl" aria-label="Settings"><div class="wl">' + list.map(function (x) { return '<button data-set="' + x[0] + '"' + (x[0] === NV.set ? ' aria-current="true"' : '') + '><span><b>' + x[0] + '</b><small>' + x[1] + '</small></span></button>'; }).join('') + '</div></nav></div>'; a.querySelector('.sett').appendChild(body);
    var cur = $('nvSl').querySelector('[aria-current]'), wl = cur.parentNode; wl.scrollLeft = cur.offsetLeft - wl.offsetLeft - 60;
    $('nvSl').onclick = function (e) { var b = e.target.closest('[data-set]'); if (b) nvGo('settings', { set: b.getAttribute('data-set') }); };
  }
  renderSettings = renderUsers = renderAccount = function () { nvSettings(); };

  /* ---- Numbers explained: hover, tap or keyboard. The RO lists are the old hover cards. ---- */
  function nvWhy(el) {
    var b = $('plTipBox'); if (!b) { b = document.createElement('div'); b.id = 'plTipBox'; document.body.appendChild(b); }
    var p = el.getAttribute('data-w').split('|'); b._ro = null;
    b.innerHTML = '<b>' + esc(p[0]) + '</b>' + p.slice(1).map(function (x) { var i = x.indexOf(': '); return i < 0 ? '<div class="muted">' + esc(x) + '</div>' : '<div class="kv"><span>' + esc(x.slice(0, i)) + '</span><b>' + esc(x.slice(i + 2)) + '</b></div>'; }).join(''); b.style.display = 'block'; placeTip(b, el);
  }
  document.addEventListener('pointerover', function (e) { var el = e.target.closest && e.target.closest('.nvw'); if (el) nvWhy(el); });
  document.addEventListener('focusin', function (e) { if (e.target.classList && e.target.classList.contains('nvw')) nvWhy(e.target); });
  document.addEventListener('focusout', function (e) { if (e.target.classList && e.target.classList.contains('nvw')) hidePlTip(); });
  document.addEventListener('click', function (e) { var d = document.querySelector('.more[open]:not(.in)'); if (d && !d.contains(e.target)) d.open = false; });

  /* ---- Ask: a round button that can be dragged; on a computer its window can be dragged too ---- */
  function nvDrag(el, h, key, done) {
    var d = null;
    h.style.touchAction = 'none';
    h.addEventListener('pointerdown', function (e) { if (e.button || e.target.closest('button') && h !== el) return; var r = el.getBoundingClientRect(); d = { x: e.clientX, y: e.clientY, l: r.left, t: r.top, m: false }; el._drag = false; try { h.setPointerCapture(e.pointerId); } catch (x) { /* older phones */ } });
    h.addEventListener('pointermove', function (e) { if (!d) return; var a = e.clientX - d.x, b = e.clientY - d.y; if (!d.m && Math.abs(a) + Math.abs(b) < 8) return; d.m = true; nvPut(el, d.l + a, d.t + b); });
    var up = function () { if (!d) return; var m = d.m; d = null; el._drag = m; if (!m) return; var r = el.getBoundingClientRect(), x = r.left; if (done) x = r.left + r.width / 2 < innerWidth / 2 ? 10 : innerWidth - r.width - 10; el.classList.add('snap'); nvPut(el, x, r.top); setTimeout(function () { el.classList.remove('snap'); }, 220); store(key, JSON.stringify([x / innerWidth, r.top / innerHeight, x > innerWidth / 2 ? 1 : 0])); };
    h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  }
  function nvPut(el, x, y) { var top = 8, low = nvPhone() ? 70 : 8; x = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, x)); y = Math.max(top, Math.min(innerHeight - el.offsetHeight - low, y)); el.style.left = x + 'px'; el.style.top = y + 'px'; el.style.right = 'auto'; el.style.bottom = 'auto'; }
  function nvPlace(el, key, side) { var p = null; try { p = JSON.parse(load(key) || 'null'); } catch (e) { p = null; } if (p) nvPut(el, side ? (p[2] ? innerWidth : 0) : p[0] * innerWidth, p[1] * innerHeight); }
  initAsk = function () {
    if ($('askBtn')) return;
    var b = document.createElement('button'); b.id = 'askBtn'; b.title = 'Ask the planner. Drag to move.'; b.setAttribute('aria-label', 'Ask the planner'); b.innerHTML = nvIcon('M4 5h16v11H11l-5 4v-4H4zM8 10.5h8'); document.body.appendChild(b);
    nvDrag(b, b, 'nv_ask', true); nvPlace(b, 'nv_ask', true); window.addEventListener('resize', function () { nvPlace(b, 'nv_ask', true); });
    b.onclick = function () { if (b._drag) { b._drag = false; return; } if ($('askBox') && !$('askBox').classList.contains('hidden')) closeAsk(); else openAsk(); };
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('askBox') && !$('askBox').classList.contains('hidden')) closeAsk(); });
  };
  openAsk = function () {
    var first = !$('askBox'); OLD.openAsk(); $('askBtn').classList.add('hidden');
    if (first) { $('askBox').querySelector('.ah').firstChild.textContent = 'Ask the planner'; if (!nvPhone()) nvDrag($('askBox'), $('askBox').querySelector('.ah'), 'nv_askbox'); }
    if (nvPhone()) $('askBox').removeAttribute('style'); else nvPlace($('askBox'), 'nv_askbox');
  };
  closeAsk = function () { $('askBox').classList.add('hidden'); if ($('askBtn')) $('askBtn').classList.remove('hidden'); };

  /* ---- Ctrl+F (⌘F): the search box of the screen, else the one at the top. Pressed again in that box: the browser's own search. ---- */
  document.addEventListener('keydown', function (e) {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== 'f' || !S.boot || !$('modal').classList.contains('hidden')) return;
    var x = ['fQ', 'sQ', 'pQ', 'qlQ', 'nvFind'].map($).filter(function (i) { return i && i.offsetParent; })[0]; if (!x) return;
    e.stopImmediatePropagation(); if (document.activeElement === x) return;
    e.preventDefault(); x.focus(); x.select();
  }, true);

  /* ---- Back: to the screen you came from, at the same place in the list. Same rules for the Android button and the browser's Back. ---- */
  var BK = { st: [], cur: null, root: false, off: false, n: 0, wait: false };
  function bkLoc() {
    var m = NV.m, sub = NV.sub || '', ord = m === 'orders' && !sub, plan = m === 'plan';
    return { key: [m, sub, plan ? NV.plat : '', plan ? NV.step : '', plan && NV.step === 2 && nvPhone() && NV.items ? 1 : '', ord && nvPhone() ? NV.sel : '', sub === 'plat' ? NV.oplat : '', m === 'stock' ? NV.stock : '', m === 'settings' ? NV.set : ''].join('|'),
      m: m, y: window.scrollY, set: { sub: sub, plat: NV.plat, step: NV.step, items: NV.items, wh: NV.wh, sel: NV.sel, stage: NV.stage, oplat: NV.oplat, page: NV.page, q: m === 'orders' ? NV.q : '', stock: NV.stock, set: NV.set } };
  }
  function bkSync() {
    if (BK.off || !S.boot || $('nav').classList.contains('hidden')) return;
    var l = bkLoc(), c = BK.cur, top = BK.st[BK.st.length - 1];
    if (!c) BK.st = [];
    else if (BK.root) BK.st = l.m === 'today' ? [] : [BK.st[0] || (c.m === 'today' ? c : { key: 'today', m: 'today', y: 0, set: {} })];
    else if (l.key !== c.key) { if (top && top.key === l.key) BK.st.pop(); else { BK.st.push(c); if (BK.st.length > 30) BK.st.splice(1, 1); } }
    BK.root = false; BK.cur = l; bkHist();
  }
  function bkSoon() { setTimeout(bkSync, 0); }
  document.addEventListener('click', function (e) {
    if (BK.cur && !BK.off && bkLoc().key === BK.cur.key) BK.cur = bkLoc(); // the place in the list before this tap
    BK.root = !!(e.target.closest && e.target.closest('#nav [data-m]')); bkSoon();
  }, true);
  document.addEventListener('keyup', bkSoon);
  nvGo = (function (old) { return function (m, set) { old(m, set); if (!BK.off) bkSoon(); }; })(nvGo);
  nvStep = (function (old) { return function (n) { old(n); bkSoon(); }; })(nvStep);
  /** The browser's own Back: one step in its history for every step in here. The Android app asks appBack() instead. */
  var BK_WEB = !IN_APPS_SCRIPT && !window.PlannerApp && location.hostname !== 'appassets.androidplatform.net';
  /** Inside Portals all open apps share one browser history. Going back in it by ourselves could take a step of another app, so there it is only added to. */
  var BK_IN = window.top !== window;
  function bkShut(id) { return !$(id) || $(id).classList.contains('hidden'); }
  function bkDeep() { return BK.st.length + (bkShut('modal') ? 0 : 1) + (bkShut('askBox') ? 0 : 1); }
  function bkHist() {
    if (!BK_WEB || BK.wait || BK.off) return;
    var d = bkDeep();
    try {
      if (d < BK.n && BK_IN) BK.n = d;
      if (d < BK.n) { var by = d - BK.n; BK.n = d; BK.wait = true; history.go(by); setTimeout(function () { if (BK.wait) { BK.wait = false; bkHist(); } }, 500); }
      while (BK.n < d) { BK.n++; history.pushState({ bk: BK.n }, ''); }
    } catch (e) { BK_WEB = false; }
  }
  if (BK_WEB) {
    BK.n = (!BK_IN && history.state && history.state.bk) || 0; try { history.scrollRestoration = 'manual'; } catch (e) { /* older browsers */ }
    window.addEventListener('popstate', function (e) {
      if (BK_IN) { window.appBack(); BK.n = bkDeep(); return; }
      if (BK.wait) { BK.wait = false; bkHist(); return; }
      var n = (e.state && e.state.bk) || 0, k = 0;
      if (n > BK.n) { BK.wait = true; history.go(BK.n - n); return; }
      BK.n = n; while (bkDeep() > n && k++ < 32) if (!window.appBack()) break;
      bkSoon();
    });
    new MutationObserver(bkSoon).observe($('modal'), { attributes: true, attributeFilter: ['class'] });
  }
  /* ---- A refresh stays on the same screen, at the same place (this tab only; opening the Planner anew starts on Today). ---- */
  var NV_KEEP = ['iq', 'grp', 'snd', 'nl', 'splat', 'swh', 'sq', 'ss', 'cwh'], NV_AT = 'nv_at';
  window.addEventListener('pagehide', function () {
    if (!S.boot || !$('nav') || $('nav').classList.contains('hidden')) return;
    var l = bkLoc(), x = {}; NV_KEEP.forEach(function (k) { x[k] = NV[k]; });
    try { sessionStorage.setItem(NV_AT, JSON.stringify({ u: S.boot.user.id, l: l, x: x, st: BK.st })); } catch (e) { /* opens on Today */ }
  });
  function nvWas() {
    if (BK.cur) return null; // not a refresh: the page is already in use
    try { var w = JSON.parse(sessionStorage.getItem(NV_AT) || 'null'); sessionStorage.removeItem(NV_AT); } catch (e) { return null; }
    if (!w || !w.l || w.u !== S.boot.user.id) return null;
    Object.keys(w.x || {}).forEach(function (k) { if (NV_KEEP.indexOf(k) >= 0) NV[k] = w.x[k]; }); w.m = w.l.m; w.set = w.l.set; return w;
  }
  function nvWasOn(w) {
    BK.st = Array.isArray(w.st) ? w.st : []; BK.cur = bkLoc(); bkSoon();
    if (NV.hold) setTimeout(function () { if (NV.hold && NV.m === 'plan') nvStep(1); }, 20000); // the plan could not be put back
    // Back to the same place in the list, once it is long enough again (not when the page was moved meanwhile).
    var y = w.l.y || 0, end = Date.now() + 8000, stop = function () { end = 0; }; if (!y) return;
    ['wheel', 'touchstart', 'mousedown', 'keydown'].forEach(function (n) { window.addEventListener(n, stop, { once: true, passive: true }); });
    (function go1() { if (Date.now() > end) return; if (document.documentElement.scrollHeight - window.innerHeight >= y - 2) { window.scrollTo(0, y); if (!NV.hold) return; } setTimeout(go1, 100); })();
  }
  window.appBack = function () {
    if (!bkShut('askBox')) { closeAsk(); bkSoon(); return 'handled'; }
    if (!bkShut('modal')) { closeModal(); bkSoon(); return 'handled'; }
    if (!S.boot || $('nav').classList.contains('hidden')) return '';
    var p = BK.st.pop(); if (!p) { if (NV.m === 'today') return ''; p = { m: 'today', y: 0, set: {} }; }
    BK.off = true; hidePlTip();
    try { nvGo(p.m, p.set); } finally { BK.off = false; }
    BK.cur = bkLoc(); BK.cur.y = p.y; window.scrollTo(0, p.y); setTimeout(function () { if (BK.cur.y === p.y) window.scrollTo(0, p.y); }, 60);
    bkSoon(); return 'handled';
  };
  /* ======================= end of the simpler Planner ======================= */
