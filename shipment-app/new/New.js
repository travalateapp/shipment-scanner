/* ===================== The simpler Shipment Manager (see README.md in this folder) =====================
   Drawn over Index.html: the data, the saving and every rule stay in the functions there. */
const NB = { m: 'home', set: '', sel: '', stage: 'all', more: 12, q: '', dates: '', ord: false, dnView: 'open', dnTable: false, dnMore: 20, dnKey: '', pos: {}, posAt: 0, posBusy: 0, mapsAt: 0, stock: {}, send: null, wait: null, boot: false, tick: 0, fin: null, sub: {} };
const nb$ = id => document.getElementById(id), nbE = v => escHtmlShort_(v), nbN = v => (Number(v) || 0).toLocaleString('en-IN');
const nbPhone = () => window.matchMedia('(max-width: 820px)').matches;
const NB_PL = { blinkit: 'Blinkit', zepto: 'Zepto', swiggy: 'Swiggy', amazon: 'Amazon' }, nbPl = p => NB_PL[String(p || '').toLowerCase()] || String(p || '');
const NB_TAB = { home: 'dashboard', pack: 'entry', ships: 'shipments', dn: 'grndn', stock: 'invsnapshot', set: '' };
const NB_IC = { home: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6', pack: 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9', ships: 'M3 7h11v10H3zM14 10h4l3 3v4h-7M7 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', dn: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', stock: 'M4 20V9l8-5 8 5v11M8 20v-7h8v7M8 16h8', x: 'M6 6l12 12M18 6L6 18', back: 'M15 5l-7 7 7 7', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', ok: 'M5 12l5 5 9-10', find: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5' };
const nbI = (n, s) => `<svg aria-hidden="true" width="${s || 22}" height="${s || 22}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${NB_IC[n]}"/></svg>`;
const nbPill = (t, c) => `<span class="np ${c || ''}">${t}</span>`;
const NB_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Any date as written on a PO ("Dec 31, 2026", "2026-12-31", "31-12-2026") → a day, or null. */
function nbDay(v) {
  v = String(v || '').trim(); if (!v) return null;
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v); if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/.exec(v); if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  const d = new Date(v.replace(/(\d)(st|nd|rd|th)\b/i, '$1').replace(/\./g, '')); return isNaN(d) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function nbToday() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
const nbDays = d => Math.round((d - nbToday()) / 864e5);
const nbDate = d => d ? d.getDate() + ' ' + NB_MON[d.getMonth()] + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '') : '';
const nbUnits = s => (s.boxes || []).reduce((a, b) => a + (b.items || []).reduce((x, it) => x + (parseInt(it.qty, 10) || 0), 0), 0);
const nbMany = (n, one, many) => nbN(n) + ' ' + (n === 1 ? one : many || one + 's');
function nbExp(o) { const d = nbDay(o.expiryDate); if (!d) return ''; const n = nbDays(d); return n < 0 ? nbPill('Expired ' + nbDate(d), 'bad') : n === 0 ? nbPill('Expires today', 'bad') : n === 1 ? nbPill('Expires tomorrow', 'warn') : nbPill('Expires ' + nbDate(d), n < 4 ? 'warn' : ''); }

/* ---- Frame ---- */
(function () {
  const menu = [['home', 'Home'], ['pack', 'Pack'], ['ships', 'Shipments'], ['dn', 'Debit notes'], ['stock', 'Stock']];
  const el = document.createElement('div'); el.id = 'nb';
  el.innerHTML = `<header id="nbTop"><strong id="nbName">Shipments</strong><nav id="nbNav" aria-label="Main">${menu.map(([k, t]) => `<button type="button" data-m="${k}">${nbI(k)}<span>${t}</span><b hidden></b></button>`).join('')}</nav>
    <div class="ntr"><input type="search" id="nbFind" placeholder="Find a PO, warehouse or debit note" aria-label="Find a PO, warehouse or debit note" autocomplete="off"><button type="button" id="nbFindB" class="ntb" aria-label="Find">${nbI('find')}</button><button type="button" id="nbSetB" class="ntb">${nbI('gear')}<span>Settings</span></button></div></header>
    <main id="nbMain">${['home', 'pack', 'ships', 'dn', 'stock', 'set'].map(k => `<section id="nb-${k}" class="nw" hidden></section>`).join('')}</main>`;
  nb$('mainWrap').before(el);
  // The old tabs that are still used move into the new screens.
  const keep = (id, host) => { const c = nb$('tab-' + id + '-content'); host.appendChild(c); return c; };
  nb$('nb-set').innerHTML = '<div class="nh"><h1>Settings</h1></div><div class="nset"><nav id="nbSetNav" aria-label="Settings"></nav><div id="nbSetBody"></div></div>';
  ['warehouses', 'sku', 'admin'].forEach(k => keep(k, nb$('nbSetBody')));
  nb$('nb-dn').innerHTML = '<div id="nbDnTop"></div><div id="nbDnList"></div>'; keep('grndn', nb$('nb-dn'));
  nb$('nb-stock').innerHTML = '<div class="n2"><div><div class="nh"><h1>Stock</h1><div class="nbtns"><input type="search" id="nbStockQ" placeholder="Find an item" aria-label="Find an item"><label class="nchk"><input type="checkbox" id="nbLow"> Low only</label></div></div><div id="nbStockList"></div></div><aside id="nbLab" class="nbox"><h2>Print labels</h2></aside></div>';
  nb$('nbLab').appendChild(nb$('tab-skulabels-content'));
  nb$('nb-home').innerHTML = '<div id="nbHomeIn"></div><details id="nbMoreNums" class="nmorenums"><summary>Last 7 days in numbers</summary><div></div></details>';
  nb$('nbMoreNums').lastChild.appendChild(document.querySelector('#tab-dashboard-content .dash-grid'));
  el.addEventListener('click', nbClick);
  nb$('nbFind').addEventListener('input', () => nbSearch(nb$('nbFind').value));
  nb$('nbFind').addEventListener('keydown', e => { if (e.key === 'Escape') { nb$('nbFind').value = ''; nbSearch(''); } });
  nb$('nbStockQ').oninput = nbStock; nb$('nbLow').onchange = nbStock;
})();
function nbPlaceNav() { const n = nb$('nbNav'), t = nb$('nbTop'); if (nbPhone()) { if (n.parentNode !== nb$('nb')) nb$('nb').appendChild(n); } else if (n.parentNode !== t) nb$('nbName').after(n); }
window.addEventListener('resize', () => { nbPlaceNav(); if (currentUser) nbSoon(); });
function nbCan(m) { return m === 'home' || m === 'set' ? true : m === 'pack' ? hasModule_('SHIPMENT_CREATION') : m === 'ships' ? hasModule_('SHIPMENTS_VIEW') : m === 'dn' ? hasModule_('SHIPMENT_GRN_DN') : hasModule_('INVENTORY_LIVE_SNAPSHOT') || hasModule_('SKU_LABEL_PRINT'); }
function nbGo(m, set) {
  if (!nbCan(m)) m = 'home';
  const back = NB.m !== m; Object.assign(NB, set || {}); NB.m = m;
  document.body.setAttribute('data-nb', m); document.body.classList.remove('nbfind');
  ['home', 'pack', 'ships', 'dn', 'stock', 'set'].forEach(k => { nb$('nb-' + k).hidden = k !== m; });
  document.querySelectorAll('#nbNav [data-m]').forEach(b => { const k = b.dataset.m; b.hidden = !nbCan(k); if (k === m) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  const old = m === 'set' ? { Items: 'sku', Warehouses: 'warehouses', People: 'admin', 'Seller and invoices': 'admin' }[nbSetNow()] || 'settings' : m === 'stock' && !hasModule_('INVENTORY_LIVE_SNAPSHOT') ? 'skulabels' : NB_TAB[m];
  ['dashboard', 'entry', 'shipments', 'grndn', 'warehouses', 'sku', 'skulabels', 'admin', 'invsnapshot'].forEach(t => { const c = nb$('tab-' + t + '-content'), b = nb$('side-tab-' + t); if (c) c.classList.toggle('hidden', t !== old && t !== 'skulabels'); if (b) b.classList.toggle('active', t === old); });
  currentTabName_ = old; nb$('nbName').textContent = nbPhone() ? { home: nbLong(), pack: 'Pack', ships: 'Shipments', dn: 'Debit notes', stock: 'Stock', set: 'Settings' }[m] : 'Shipments';
  nbDraw(); refreshCurrentTab_(true); if (back) window.scrollTo(0, 0); bkSoon();
}
const nbLong = () => { const d = new Date(); return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()] + ' ' + d.getDate() + ' ' + (nbPhone() ? NB_MON[d.getMonth()] : d.toLocaleDateString('en-GB', { month: 'long' })); };
showTab = window.showTab = function (name) {
  const m = { dashboard: 'home', entry: 'pack', shipments: 'ships', grndn: 'dn', invsnapshot: 'stock', skulabels: 'stock' }[name];
  if (m) nbGo(m); else nbGo('set', { set: { warehouses: 'Warehouses', sku: 'Items', admin: 'People' }[name] || NB.set });
};
/** Draws soon, once, however many answers come in together. */
function nbSoon() { if (NB.tick) return; NB.tick = setTimeout(() => { NB.tick = 0; nbDraw(); }, 30); }
function nbDraw() {
  if (!currentUser) return;
  nbPlaceNav(); nbBadges();
  const y = window.scrollY, a = document.activeElement, id = a && a.id && nb$('nbMain').contains(a) ? a.id : '', at = id && a.selectionStart != null ? a.selectionStart : null;
  const sc = ['.npol', '.none', '.nstg'].map(q => { const x = document.querySelector('#nbMain section:not([hidden]) ' + q); return x && [q, x.scrollTop, x.scrollLeft]; }).filter(Boolean);
  if (NB.m === 'home') nbHome(); else if (NB.m === 'pack') nbPack(); else if (NB.m === 'ships') nbShips(); else if (NB.m === 'dn') nbDn(); else if (NB.m === 'stock') nbStock(); else nbSet();
  sc.forEach(([q, t, l]) => { const x = document.querySelector('#nbMain section:not([hidden]) ' + q); if (x) { x.scrollTop = t; x.scrollLeft = l; } });
  if (id && document.activeElement !== nb$(id) && nb$(id)) { nb$(id).focus({ preventScroll: true }); if (at != null) try { nb$(id).setSelectionRange(at, at); } catch (e) { /* a number box */ } }
  // What was already there does not come in again at every redraw.
  const now = {}; document.querySelectorAll('#nbMain section:not([hidden]) :is(.in,.pop)').forEach(x => { const r = x.closest('.nl'), k = NB.m + '|' + x.className + '|' + (r ? r.querySelector('b').textContent : NB.sel); now[k] = 1; if (NB.seen && NB.seen[k]) x.classList.remove('in', 'pop'); }); NB.seen = now;
  if (window.scrollY !== y) window.scrollTo(0, y);
}
function nbBadges() {
  const set = (k, n) => { const b = document.querySelector(`#nbNav [data-m=${k}] b`); b.hidden = !n; b.textContent = n > 99 ? '99+' : n || ''; };
  set('pack', nbToPack().filter(o => { const d = nbDay(o.expiryDate); return !d || nbDays(d) >= -3; }).length); set('dn', nbDnRows('open').length);
}

/* ---- Loading ---- */
/** The open POs of the three platforms, for Home and Pack. */
function nbLoadPos(force) {
  if (!hasModule_('SHIPMENT_CREATION') || NB.posBusy || (!force && Date.now() - NB.posAt < 6e5) || Date.now() - NB.posAt < 15000) return;
  NB.posAt = Date.now(); NB.posBusy = 3;
  PO_DRIVEN_PLATFORMS.forEach(p => { const end = l => { NB.posBusy--; if (l) { NB.pos[p] = l; openPosCache_[p] = l; } nbPackAgain(); nbSoon(); };
    srv_().withSuccessHandler(l => end(l || [])).withFailureHandler(() => { NB.posAt = 0; end(null); })[poRpc_(p).openPos](); });
}
/** Shipments that already hold a PO: one PO has one shipment, so it is not packed twice. */
const nbHeld = () => { const h = {}; savedShipments.forEach(s => { h[grnDnKey_(s.platform, s.poNumber)] = 1; }); return h; };
function nbAllPos() { const l = []; PO_DRIVEN_PLATFORMS.forEach(p => (NB.pos[p] || []).forEach(o => l.push(Object.assign({ p }, o)))); const t = o => { const d = nbDay(o.expiryDate); return d ? +d : 9e15; }; return l.sort((a, b) => t(a) - t(b)); }
function nbToPack() { const h = nbHeld(); return nbAllPos().filter(o => o.remainingQty > 0 && o.remainingQty >= o.totalQty && !h[grnDnKey_(o.p, o.poNumber)]); }
loadShipments = (old => function (d, e, listOnly) { if (NB.boot) { d = ''; e = ''; NB.boot = false; nb$('shipmentsDateFilter').value = ''; } if (Date.now() - NB.mapsAt < 60000) listOnly = true; if (!listOnly) NB.mapsAt = Date.now(); return old(d, e, listOnly); })(loadShipments);
showApp = (old => function () { NB.boot = hasModule_('SHIPMENTS_VIEW') || hasModule_('SHIPMENT_CREATION'); NB.dates = ''; NB.sel = ''; NB.stage = 'all'; NB.q = ''; nb$('nbFind').value = ''; BK.st = []; BK.cur = null; nbDraftLoad(); old(); nbWasOn(); })(showApp);
refreshCurrentTab_ = (old => function (force) {
  if (!currentUser) return;
  const a = document.activeElement; if (!force && a && nb$('nbMain').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
  if (NB.m === 'home') { if (force || Date.now() - dashboardLoadedAt_ > 3e5) loadDashboardStats_(true); nbLoadPos(force && NB.posAt); if (!force && Date.now() - NB.mapsAt > 6e5) loadShipments(currentDateFilter, currentDateFilterEnd); return; }
  if (NB.m === 'pack') { nbLoadPos(force); return; }
  if (NB.m === 'ships') { loadShipmentsIfStale_(!!force && Date.now() - lastShipmentsFetchAt > 20000); return; }
  if (NB.m === 'set' && currentTabName_ === 'settings') return;
  if (NB.m === 'dn') { loadGrnDnDashboard_(false); return; }
  old(force);
})(refreshCurrentTab_);
dashboardLoadedAt_ = 0;
renderShipmentsList = function () {
  if (!currentUser) return;
  syncGrnDnSessionUi_(); syncPicklistSelection_(); if (grnDnSession_.active) loadGrnDnForShipments_();
  if (NB.m === 'home' || NB.m === 'ships' || NB.m === 'pack') nbSoon();
};
renderDashboardStats_ = (old => function (s) { NB.stats = s; old(s); if (NB.m === 'home') nbSoon(); })(renderDashboardStats_);
renderGrnDnDashboard_ = (old => function () { old(); if (NB.m === 'dn' || NB.m === 'home' || (NB.m === 'ships' && NB.sub.retq)) nbSoon(); else if (currentUser) nbBadges(); })(renderGrnDnDashboard_);
renderInventoryLiveSnapshot_ = (old => function () { old(); if (NB.m === 'stock') nbSoon(); })(renderInventoryLiveSnapshot_);

/* ---- What the next step of a shipment is ---- */
function nbStep(s) {
  const po = isPoDrivenPlatform_(s.platform), b = /blinkit/i.test(s.platform), key = poCacheKey_(s.platform, String(s.poNumber || '').trim()), ful = poFulfillmentMap_[key], pod = !!podStatusMap_[key];
  const d = grnDnEligible_(s) ? grnDnSession_.pos[grnDnKey_(s.platform, s.poNumber)] : null, grn = !!(d && d.grn), inv = s.isDummy ? !!s.hasRoInvoice : b ? !!s.hasRoInvoice : !!s.invoiceNumber;
  const k = grn ? 4 : s.dispatchDate ? 3 : inv ? 2 : 1, short = grn ? d.totals.shipped - d.totals.grn : 0, ded = d && d.dns.length ? grnDnPoDeduction_(d) : null;
  const sentDay = nbDay(s.dispatchDate), out = sentDay ? -nbDays(sentDay) : 0;
  const o = { k, inv, pod, d, grn, short, ded, b, po, ful: !!(ful && ful.fulfilled), late: k === 3 && po && grnDnSession_.active && d && out >= 7 && out <= 45 ? out : 0, act: '', btn: '', t: '', note: '', nc: '' };
  if (s.isDummy) { o.t = 'Dummy order, only for an invoice'; if (!inv && hasModule_('RO_INVOICE')) { o.act = 'ro'; o.btn = 'Make invoice'; } return o; }
  if (!inv && k < 4 && b && hasModule_('RO_INVOICE')) { o.act = 'ro'; o.btn = 'Make invoice'; }
  else if (!inv && k < 4 && !b && hasModule_('SHIPMENT_LABELS')) { o.act = 'invno'; o.btn = 'Add invoice no.'; }
  else if (k < 3 && !s.dispatchDate) { if (!po || pod) { o.act = 'sent'; o.btn = 'Mark as sent'; } else if (o.ful && hasModule_('SHIPMENT_POD')) { o.act = 'pod'; o.btn = 'Add POD'; } }
  else if (o.late) { o.act = 'wa'; o.btn = 'Ask on WhatsApp'; }
  o.t = k === 1 ? 'Packed ' + nbDate(nbDay(s.date)) : k === 2 ? 'Invoice ' + String(s.invoiceNumber || 'made').replace('SI/2026-27/', '') : k === 3 ? 'Sent ' + nbDate(sentDay) + (o.late ? ', ' + o.late + ' days ago' : '') : 'Received ' + nbDate(nbDay(d.grn.grnDate));
  if (ded) { o.note = grnDnInr_(ded.open) + (ded.open > 0 ? ' debit note' : ' debit note closed'); o.nc = ded.open > 0 ? 'bad' : 'ok'; }
  else if (grn) { o.note = short > 0 ? short + ' short' : 'All received'; o.nc = short > 0 ? 'bad' : 'ok'; }
  return o;
}
const nbDots = o => `<span class="ndots">${[1, 2, 3, 4].map(k => `<i class="${k === 2 ? (o.inv ? 'on' : '') : k <= o.k ? (k === 4 && (o.short > 0 || (o.ded && o.ded.open > 0)) ? 'bad' : 'on') : ''}"></i>`).join('')}</span>`;
function nbRow(s, i, tick) {
  const o = nbStep(s), id = String(s.id);
  return `<div class="nsr${NB.sel === id ? ' on' : ''}">${tick ? (!s.isDummy && (s.boxes || []).length ? `<input type="checkbox" class="pl-sel" data-tick="${i}" aria-label="Choose ${nbE(s.city)} for the picklist"${picklistSelected_.has(id) ? ' checked' : ''}>` : '<span class="ntick"></span>') : ''}
    <button type="button" class="nt" data-open="${nbE(id)}"><b>${nbE(s.city || 'No city')}${s.isDummy ? ' ' + nbPill('Dummy') : ''}</b><span>${nbE(nbPl(s.platform))} ${nbE(s.poNumber)}, ${nbMany((s.boxes || []).length, 'box', 'boxes')}, ${nbN(nbUnits(s))} units</span></button>
    <span class="nst">${nbDots(o)}<small${o.late ? ' class="bad"' : ''}>${nbE(o.t)}</small></span><span class="nend">${o.btn ? `<button type="button" class="nb2" data-do="${o.act}" data-id="${nbE(id)}">${o.btn}</button>` : o.note ? nbPill(nbE(o.note), o.nc) : ''}</span></div>`;
}
const nbIdx = id => savedShipments.findIndex(s => String(s.id) === String(id));

/* ---- Home ---- */
function nbOrder(o, btn) { return `<div class="nor"><span class="nt"><b>${nbE(o.warehouseName || 'No warehouse')}${o.isDummy ? ' ' + nbPill('Dummy') : ''}</b><span>${nbPl(o.p)} ${nbE(o.poNumber)}, ${nbN(o.remainingQty)} units</span></span>${nbExp(o)}${btn === false ? '' : `<button type="button" class="nb1" data-pack="${o.p}|${nbE(o.poNumber)}">Pack</button>`}</div>`; }
function nbHome() {
  const packs = nbToPack(), all = savedShipments.map((s, i) => ({ s, i, o: nbStep(s) })).filter(x => !x.s.isDummy), n = k => all.filter(x => x.o.k === k).length;
  const canP = nbCan('pack'), canS = nbCan('ships'), exp = packs.filter(o => { const d = nbDay(o.expiryDate); return d && nbDays(d) <= 0 && nbDays(d) > -8; });
  const wait = all.filter(x => x.o.btn && x.o.act !== 'wa'), late = all.filter(x => x.o.late).sort((a, b) => b.o.late - a.o.late), tdy = toYmd_(nbToday()), mine = all.filter(x => x.s.date === tdy);
  const cells = [canP && ['To pack', packs.length, 'data-m="pack"'], canS && ['To invoice', n(1), 'data-stage="1"'], canS && ['To send', n(2), 'data-stage="2"'], canS && ['On the way', n(3), 'data-stage="3"'], nbCan('dn') && ['Debit notes', nbDnRows('open').length, 'data-m="dn"']].filter(Boolean);
  const busy = (canP && NB.posBusy && !packs.length) || !lastShipmentsFetchAt;
  const say = busy ? 'Loading…' : exp.length ? (exp.length === 1 ? 'One order' : exp.length + ' orders') + ' must go today. Pack ' + (exp[0].warehouseName || exp[0].poNumber) + ' first.' : packs.length && canP ? nbMany(packs.length, 'order') + ' to pack.' : 'Nothing is waiting to be packed.';
  const plat = (NB.stats && NB.stats.platformTotals) || [], top = Math.max(1, ...plat.map(p => p.qty)), all_ = NB.sub.homeAll;
  nb$('nbHomeIn').innerHTML = `<div class="nh"><div><h1>${nbLong()}</h1><p>${nbE(say)}</p></div>${canP ? '<button type="button" class="nb2" data-do="upload">Add PO PDFs</button>' : ''}</div>
    <section class="nbelt" aria-label="Where everything is"><div>${cells.map(c => `<button type="button" ${c[2]}><b>${busy ? '–' : nbN(c[1])}</b><span>${c[0]}</span></button>`).join('')}</div><span class="belt" aria-hidden="true"><i></i><i></i><i></i></span></section>
    <div class="n2"><div>${canP ? `<section class="ns"><h2>Pack next <span>${packs.length || ''}</span></h2>${packs.slice(0, all_ ? 60 : 5).map(o => nbOrder(o)).join('') || `<p class="mut">${busy ? 'Loading…' : 'No order is waiting.'}</p>`}${packs.length > 5 ? `<button type="button" class="nlk" data-do="homeall">${all_ ? 'Show fewer' : 'Show all ' + packs.length}</button>` : ''}</section>` : ''}
      ${canS ? `<section class="ns"><h2>Packed, not finished <span>${wait.length || ''}</span></h2>${wait.slice(0, 6).map(x => nbRow(x.s, x.i)).join('') || `<p class="mut">${busy ? 'Loading…' : 'Everything has its invoice and POD.'}</p>`}${wait.length > 6 ? '<button type="button" class="nlk" data-stage="all">See all shipments</button>' : ''}</section>` : ''}</div>
    <aside><section class="ns"><h2>Today</h2><div class="nbig"><div><b>${nbN(mine.reduce((a, x) => a + (x.s.boxes || []).length, 0))}</b>boxes packed</div><div><b>${nbN(mine.reduce((a, x) => a + nbUnits(x.s), 0))}</b>units packed</div></div>${plat.length ? '<p class="mut nsm">Units in the last 7 days</p>' + plat.map(p => `<div class="nbar"><span>${nbE(nbPl(p.platform))}</span><i><u style="width:${Math.round(p.qty / top * 100)}%"></u></i><b>${nbN(p.qty)}</b></div>`).join('') : ''}</section>
      ${late.length ? `<section class="ns"><h2>Taking too long <span>${late.length}</span></h2>${late.slice(0, 4).map(x => `<div class="nor"><button type="button" class="nt" data-open="${nbE(x.s.id)}"><b>${nbE(x.s.city)}</b><span>${nbPl(x.s.platform)} ${nbE(x.s.poNumber)}, sent ${x.o.late} days ago</span></button><button type="button" class="nb2" data-do="wa" data-id="${nbE(x.s.id)}">Ask</button></div>`).join('')}</section>` : ''}
      ${canS || canP ? '<section class="nyel"><h2>Close the day</h2><p>See what is not finished before you go home.</p><button type="button" class="nb1" data-do="close">Close the day</button></section>' : ''}</aside></div>`;
  if (!cells.length) nb$('nbHomeIn').innerHTML = `<div class="nh"><div><h1>${nbLong()}</h1><p>${nbE(currentUser.name)}, your screens are in the menu.</p></div></div>`;
  nb$('nbMoreNums').hidden = !NB.stats || !cells.length;
}
function toYmd_(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
/** "Close the day": what is left, and a summary to send. */
function nbClose() {
  const packs = nbToPack(), due = packs.filter(o => { const d = nbDay(o.expiryDate); return d && nbDays(d) <= 0 && nbDays(d) > -8; }), all = savedShipments.map(s => ({ s, o: nbStep(s) })).filter(x => !x.s.isDummy), tdy = toYmd_(nbToday());
  const mine = all.filter(x => x.s.date === tdy), names = l => l.slice(0, 3).map(x => (x.s ? x.s.city : x.warehouseName) || '').join(', ') + (l.length > 3 ? ' and ' + (l.length - 3) + ' more' : ''), inv = all.filter(x => x.o.act === 'ro' || x.o.act === 'invno'), pod = all.filter(x => x.o.act === 'pod' || x.o.act === 'sent');
  const boxes = mine.reduce((a, x) => a + (x.s.boxes || []).length, 0), units = mine.reduce((a, x) => a + nbUnits(x.s), 0), sent = all.filter(x => x.s.dispatchDate === tdy);
  const line = (t, s, p, c, go) => `<div class="nor"><span class="nt"><b>${t}</b><span>${nbE(s)}</span></span>${nbPill(p, c)}${go ? `<button type="button" class="nb2" ${go}>Open</button>` : ''}</div>`;
  const rows = [due.length && line(nbMany(due.length, 'order') + ' must go today', names(due), 'Must be done', 'bad', 'data-m="pack"'), inv.length && line(nbMany(inv.length, 'shipment') + ' without an invoice', names(inv), 'Can wait', 'warn', 'data-stage="1"'), pod.length && line(nbMany(pod.length, 'shipment') + ' not marked as sent', names(pod), 'Can wait', 'warn', 'data-stage="2"')].filter(Boolean);
  const left = [due.length && nbMany(due.length, 'order') + ' to pack (' + names(due) + ')', inv.length && nbMany(inv.length, 'invoice'), pod.length && nbMany(pod.length, 'POD')].filter(Boolean);
  const text = `${nbLong()}. ${nbMany(boxes, 'box', 'boxes')} packed, ${nbMany(units, 'unit')}, ${nbMany(mine.length, 'shipment')}.` + (sent.length ? ` ${nbMany(sent.length, 'shipment')} sent.` : '') + (left.length ? ' Left: ' + left.join(', ') + '.' : ' Nothing is left.');
  nbSheet('Close the day', `<p class="mut">${due.length ? 'Orders that expire today are not packed yet.' : 'Nothing has to go out today any more.'}</p>${rows.join('') || line('Everything is finished', 'Invoices and PODs are there', 'Fine', 'ok')}<h3>Summary to share</h3><p class="nsum" id="nbSum">${nbE(text)}</p><button type="button" class="nb1 big" data-do="share">Share on WhatsApp</button>`);
}
/** WhatsApp with a text: the phone's own share list, or WhatsApp's page. */
function nbShare(text) {
  if (!window.ShipmentApp && navigator.share && /Android|iPhone|iPad/i.test(navigator.userAgent)) { navigator.share({ text }).catch(() => {}); return; }
  window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
}
function nbAsk(s) { const o = nbStep(s); nbShare(`${nbPl(s.platform)} PO ${s.poNumber}${s.invoiceNumber ? ', invoice ' + s.invoiceNumber : ''}: ${nbMany((s.boxes || []).length, 'box', 'boxes')} for ${s.city}, sent on ${nbDate(nbDay(s.dispatchDate))}. It is not received on the portal yet (${o.late} days). Please check where it is.`); }

/* ---- A sheet: from the bottom on a phone, in the middle on a computer ---- */
function nbSheet(title, html) {
  nbSheetShut(); const d = document.createElement('div'); d.id = 'nbSheet'; d.className = 'nsheet';
  d.innerHTML = `<div class="in" role="dialog" aria-label="${nbE(title)}"><div class="nsh"><h2>${nbE(title)}</h2><button type="button" class="nxb" data-do="shut" aria-label="Close">${nbI('x')}</button></div>${html}</div>`;
  d.addEventListener('click', e => { if (e.target === d) nbSheetShut(); else nbClick(e); }); document.body.appendChild(d); bkSoon(); const b = d.querySelector('input,select'); if (b && !nbPhone()) b.focus();
}
function nbSheetShut() { const d = nb$('nbSheet'); if (d) { d.remove(); bkSoon(); } }

/* ---- Pack ---- */
let PK = null, pkSaved = {};
function nbDraftLoad() { try { pkSaved = JSON.parse(localStorage.getItem('sm_pack') || '{}') || {}; } catch (e) { pkSaved = {}; } Object.keys(pkSaved).forEach(k => { if (Date.now() - (pkSaved[k].at || 0) > 2592e5) delete pkSaved[k]; }); }
/** Half-packed boxes stay on this device until the order is finished. */
function nbDraftKeep() { if (!PK || PK.fin) return; if (PK.boxes.some(b => b.length)) pkSaved[PK.key] = { boxes: PK.boxes, at: Date.now(), po: PK.free ? PK.po : undefined, wh: PK.free ? PK.wh : undefined }; else delete pkSaved[PK.key]; try { localStorage.setItem('sm_pack', JSON.stringify(pkSaved)); } catch (e) { /* no storage */ } }
function nbSku(sku) { const f = PK && PK.free ? 'amazonSku' : 'sku'; return (skuData || []).find(s => s[f] === sku); }
function nbPackOpen(p, po) {
  const o = (NB.pos[p] || []).find(x => x.poNumber === po); if (!o) return;
  const key = p + '|' + po, was = pkSaved[key]; NB.fin = null;
  PK = { key, p, po, wh: o.warehouseName || '', o, dummy: p === 'blinkit' && !!o.isDummy, date: toYmd_(nbToday()), boxes: was ? was.boxes : [[]], box: 0, why: {}, whyT: {}, ask: false, lines: null, err: '', note: '', want: {} };
  PK.box = PK.boxes.length - 1; nbPackLines(); nbGo('pack'); window.scrollTo(0, 0);
}
function nbPackFree() { const was = pkSaved.amazon; NB.fin = null; PK = { key: 'amazon', p: 'amazon', free: true, po: (was && was.po) || '', wh: (was && was.wh) || '', date: toYmd_(nbToday()), boxes: was ? was.boxes : [[]], box: 0, why: {}, whyT: {}, lines: [], err: '', note: '', want: {} }; nbGo('pack'); window.scrollTo(0, 0); }
function nbPackLines() {
  const me = PK, key = poCacheKey_(me.p, me.po);
  srv_().withSuccessHandler(raw => {
    const items = parseRoResponse_(raw) || []; poLineItemsCache_[key] = items; const f = skuItemIdField_(me.p), by = {};
    (skuData || []).forEach(s => { if (s[f]) by[String(s[f]).trim()] = s; });
    me.lines = items.filter(it => (it.remaining || 0) > 0).map(it => { const code = String(it.upc || '').trim(), s = by[code]; return { code, sku: s ? s.sku : '', n: s ? s.sku : (it.description || 'Item ' + code), sub: s ? (s.description || it.description || '') : 'Item ' + code, need: it.remaining }; });
    const need = {}; me.lines.forEach(l => { if (l.sku) need[l.sku] = (need[l.sku] || 0) + l.need; });
    me.boxes = me.boxes.map(b => b.filter(r => { const n = Math.min(r.q, need[r.sku] || 0); if (need[r.sku]) need[r.sku] -= n; r.q = n; return n > 0; })); // a kept draft never holds more than the PO
    if (PK === me) { nbPackStock(); nbSoon(); }
  }).withFailureHandler(e => { me.err = 'The PO could not be loaded: ' + e.message; nbSoon(); })[poRpc_(me.p).lineItems](me.po);
}
function nbPackStock() { const l = PK.free ? [].concat(...PK.boxes).map(r => r.sku) : (PK.lines || []).map(x => x.sku); l.filter((x, i) => x && l.indexOf(x) === i).forEach(sku => requestStock_(sku, r => { NB.stock[sku] = r && r.success && r.stock !== null && r.stock !== undefined ? Number(r.stock) : null; nbSoon(); })); }
const nbIn = sku => PK.boxes.reduce((a, b) => a + b.filter(r => r.sku === sku).reduce((x, r) => x + r.q, 0), 0);
const nbNeed = sku => PK.free ? Infinity : (PK.lines || []).filter(l => l.sku === sku).reduce((a, l) => a + l.need, 0);
const nbLeft = sku => Math.max(0, nbNeed(sku) - nbIn(sku));
/** What "Put … in" puts: what is left on the PO, but not more than the stock when that is known. */
function nbCanPut(sku) { const left = nbLeft(sku), st = NB.stock[sku]; return st == null || isNaN(st) ? left : Math.max(0, Math.min(left, st - nbIn(sku))); }
function nbPut(sku, q) { if (!(q > 0)) return; const b = PK.boxes[PK.box], r = b.find(x => x.sku === sku); if (r) r.q += q; else b.push({ sku, q }); delete PK.want[sku]; PK.drop = sku; PK.ask = false; PK.err = ''; nbDraftKeep(); nbDraw(); PK.drop = ''; }
function nbQty(sku, q) { const b = PK.boxes[PK.box], r = b.find(x => x.sku === sku); if (!r) return; const max = r.q + nbLeft(sku); if (q > max) { nbHint('Only ' + nbN(max) + ' of ' + sku + ' can be in this box. The PO has ' + nbN(nbNeed(sku)) + '.', true); q = max; } if (q > 0) r.q = q; else b.splice(b.indexOf(r), 1); PK.ask = false; nbDraftKeep(); nbDraw(); }
/** "Put in": the number written beside the item, never more than what is left of it on this PO. */
function nbPutWant(sku) {
  const left = nbLeft(sku), el = [...document.querySelectorAll('#nb-pack [data-want]')].find(x => x.dataset.want === sku); let q = parseInt(el && el.value, 10) || 0;
  if (q < 1) { nbHint('Write how many to put in.', true); if (el) { el.focus(); el.select(); } return; }
  if (q > left) { nbHint('Only ' + nbN(left) + ' of ' + sku + (left < nbNeed(sku) ? ' are left on this PO.' : ' are on this PO.'), true); PK.want[sku] = left; nbDraw(); return; }
  nbPut(sku, q);
}
const nbKg = b => 1 + b.reduce((a, r) => { const s = nbSku(r.sku); return a + r.q * (parseFloat(s && s.weight) || 0); }, 0);
function nbHint(t, bad) { showSuccessToast_(t, bad); }
function nbShorts() { return PK.free || !PK.lines ? [] : PK.lines.map(l => ({ l, left: l.sku ? 0 : l.need })).map(x => { if (x.l.sku) x.left = Math.max(0, x.l.need - nbTaken(x.l)); return x; }).filter(x => x.left > 0); }
/** Two PO lines can be the same item: the first one is filled first. */
function nbTaken(l) { let got = nbIn(l.sku); for (const x of PK.lines) { if (x === l) return Math.min(l.need, got); if (x.sku === l.sku) got = Math.max(0, got - x.need); } return 0; }
function nbPack() {
  const box = nb$('nb-pack');
  if (NB.fin) { box.innerHTML = nbDone(); return; }
  const list = nbToPack(), others = nbAllPos().filter(o => !list.includes(o)), row = o => { const k = o.p + '|' + o.poNumber, d = pkSaved[k]; return `<button type="button" class="npo" data-pack="${nbE(k)}"${PK && PK.key === k ? ' aria-current="true"' : ''}><b>${nbE(o.warehouseName || 'No warehouse')}</b><span>${nbPl(o.p)} ${nbE(o.poNumber)}, ${nbN(o.remainingQty)} units</span><span>${o.isDummy ? nbPill('Dummy') : nbExp(o)}${d ? nbPill('Started', 'warn') : ''}</span></button>`; };
  const q = (NB.sub.poq || '').toLowerCase(), hit = o => !q || (o.warehouseName + ' ' + o.poNumber + ' ' + o.p).toLowerCase().includes(q), side = `<aside class="npos" aria-label="Orders to pack"><h2>To pack <span>${list.length || ''}</span></h2>${list.length > 8 ? `<input type="search" id="nbPoQ" placeholder="Find an order" aria-label="Find an order" value="${nbE(NB.sub.poq || '')}">` : ''}<div class="npol">${list.filter(hit).map(row).join('') || `<p class="mut">${NB.posBusy ? 'Loading…' : 'No order is waiting.'}</p>`}
    ${others.filter(hit).length ? `<details${NB.sub.oth ? ' open' : ''} data-keep="oth"><summary>Already packed, POD not added <span>${others.length}</span></summary>${others.filter(hit).map(row).join('')}</details>` : ''}</div><div class="npob"><button type="button" class="nb2" data-do="upload">Add PO PDFs</button><button type="button" class="nb2" data-do="amazon">Amazon order</button></div></aside>`;
  if (!PK) { box.innerHTML = `<div class="npk">${side}<div class="nhello"><h1>Pack</h1><p>${list.length ? 'Choose an order. The one that expires first is at the top.' : NB.posBusy ? 'Loading the orders…' : 'Add the PO PDFs, then pack them here.'}</p></div></div>`; nbPackWire(); return; }
  const b = PK.boxes[PK.box] || [], need = (PK.lines || []).reduce((a, l) => a + l.need, 0), did = PK.free ? [].concat(...PK.boxes).reduce((a, r) => a + r.q, 0) : (PK.lines || []).reduce((a, l) => a + (l.sku ? nbTaken(l) : 0), 0), pct = need ? Math.round(did / need * 100) : 0, kg = PK.boxes.filter(x => x.length).reduce((a, x) => a + nbKg(x), 0), full = PK.boxes.filter(x => x.length).length, sh = PK.ask ? nbShorts() : [];
  const warn = s => { const m = nbSku(s); if (!m) return ''; const p = PK.p; return (m[p] ? '' : `<button type="button" class="upc-missing-btn nw2" data-upc="${nbE(s)}">No barcode. Add it</button>`) + (m.inventorySku ? '' : `<button type="button" class="inv-map-missing-btn nw2" data-map="${nbE(s)}">Not linked to the stock. Link it</button>`); };
  const lines = PK.lines === null ? `<p class="mut">${nbE(PK.err || 'Loading the items…')}</p>` : PK.lines.map(l => {
    if (!l.sku) return `<div class="nl"><span class="nt"><b>${nbE(l.n)}</b><span>${nbE(l.sub)}, ${nbN(l.need)} ordered</span></span>${nbPill('Not in your items', 'bad')}<small class="nlh">Add this item code in Settings, Items. Then open the order again.</small></div>`;
    const k = nbTaken(l), left = l.need - k, put = Math.min(left, nbCanPut(l.sku)), st = NB.stock[l.sku];
    return `<div class="nl"><span class="nt"><b>${nbE(l.n)}</b><span>${nbN(l.need)} ordered${st === undefined ? '' : st === null ? ', stock not known' : ', ' + nbN(st) + ' in stock'}</span></span>${left <= 0 ? (st != null && nbIn(l.sku) > st ? nbPill('More than the stock', 'warn') : '') + '<span class="np ok pop">All in</span>' : `${put > 0 ? '' : nbPill('No more stock', 'bad')}<span class="nput"><input type="number" inputmode="numeric" min="1" max="${left}" data-want="${nbE(l.sku)}" id="want-${nbE(l.code)}" value="${PK.want[l.sku] !== undefined ? (PK.want[l.sku] === '' ? '' : Math.min(left, parseInt(PK.want[l.sku], 10) || 0) || '') : put || left}" aria-label="How many ${nbE(l.n)}"><button type="button" class="nb2" data-puts="${nbE(l.sku)}">Put in</button></span>`}<span class="nlb"><i><u class="${left <= 0 ? 'ok' : ''}" style="width:${Math.round(k / Math.max(1, l.need) * 100)}%"></u></i><small>${nbN(k)} of ${nbN(l.need)}</small></span>${warn(l.sku)}</div>`; }).join('');
  const free = PK.free ? `<div class="nfree"><label>PO number<input type="text" id="pkPo" value="${nbE(PK.po)}"></label><label>City<input type="text" id="pkWh" value="${nbE(PK.wh)}"></label></div><div class="nfree"><label class="g">Item<input type="search" id="pkQ" placeholder="Type a part of the Amazon SKU" value="${nbE(NB.sub.pkq || '')}" autocomplete="off"></label></div><div>${(NB.sub.pkq || '').trim() ? (skuData || []).filter(s => s.amazonSku && s.amazonSku.toLowerCase().includes(NB.sub.pkq.trim().toLowerCase())).slice(0, 12).map(s => `<div class="nl"><span class="nt"><b>${nbE(s.amazonSku)}</b><span>${nbE(s.description || s.sku || '')}</span></span><button type="button" class="nb2" data-put="${nbE(s.amazonSku)}|1">Put 1 in</button></div>`).join('') || '<p class="mut">No Amazon item matches.</p>' : '<p class="mut">Type the item, put it in, then set the quantity in the box.</p>'}</div>` : '';
  const ob = box.querySelector('.ncb'), ot = box.querySelector('.ntabs'), keep = ob && +box.dataset.box === PK.box ? ob.scrollTop : 0, tabs = ot ? [ot.scrollLeft, ot.scrollTop] : [0, 0]; box.dataset.box = PK.box;
  box.innerHTML = `<div class="npk on">${side}<section class="npl"><div class="nh"><div><button type="button" class="nxb nback" data-do="unpack" aria-label="Back to the orders">${nbI('back')}</button><div><h1>${PK.free ? 'Amazon order' : nbE(PK.wh || PK.po)}</h1><p>${PK.free ? '' : nbPl(PK.p) + ' ' + nbE(PK.po) + ' '}${PK.dummy ? nbPill('Dummy') : PK.o ? nbExp(PK.o) : ''}</p></div></div>${PK.free ? '' : `<button type="button" class="nb1 yel" data-do="suggest"${PK.sug ? ' disabled' : ''}>${PK.sug ? 'Looking…' : 'Suggest the boxes'}</button>`}</div>${PK.note ? `<p class="nnote">${nbE(PK.note)}</p>` : ''}${free}${lines}</section>
    <section class="npb" aria-label="The open box"><div class="ntabs">${PK.boxes.map((x, k) => `<button type="button" data-box="${k}" aria-pressed="${k === PK.box}">Box ${k + 1}: ${nbN(x.reduce((a, r) => a + r.q, 0))}</button>`).join('')}</div>
      <div class="ncar"><span class="flap" aria-hidden="true"></span><div class="ncb"><div class="nch"><h2>Box ${PK.box + 1}</h2><b>${nbKg(b).toFixed(1)} kg</b></div>${b.map(r => `<div class="ncr${PK.drop === r.sku ? ' drop' : ''}"><span>${nbE(r.sku)}</span><button type="button" data-less="${nbE(r.sku)}" aria-label="One less">−</button><input type="number" inputmode="numeric" min="0" data-q="${nbE(r.sku)}" id="q-${b.indexOf(r)}" value="${r.q}" aria-label="Quantity of ${nbE(r.sku)}"><button type="button" data-more="${nbE(r.sku)}" aria-label="One more">+</button>${PK.free ? warn(r.sku) : ''}</div>`).join('') || `<p>Empty. Press “Put in” beside an item${PK.free ? '' : ', or let the app suggest the boxes'}.</p>`}</div></div>
      <div class="nbtns"><button type="button" class="nb1 g" data-do="nextbox"${b.length ? '' : ' disabled'}>Next box</button><button type="button" class="nb2" data-do="samebox"${b.length ? '' : ' disabled'}>Same box again</button>${PK.boxes.length > 1 || b.length ? '<button type="button" class="nb2 red" data-do="delbox">Remove box</button>' : ''}</div></section>
    <div class="npf">${PK.err ? `<p class="nerr" role="alert">${nbE(PK.err)}</p>` : ''}${sh.length ? `<div class="nyel in"><h2>Why is it less?</h2>${sh.map(x => `<label class="nwhy"><span><b>${nbN(x.left)} less</b> of ${nbE(x.l.n)}</span><select data-why="${nbE(x.l.code)}"><option value="">Choose a reason</option>${SHORT_REASONS_.concat('Other').map(r => `<option${PK.why[x.l.code] === r ? ' selected' : ''}>${r}</option>`).join('')}</select>${PK.why[x.l.code] === 'Other' ? `<input type="text" data-whyt="${nbE(x.l.code)}" id="why-${nbE(x.l.code)}" maxlength="250" placeholder="Type the reason" value="${nbE(PK.whyT[x.l.code] || '')}">` : ''}</label>`).join('')}</div>` : ''}
      <div class="npfr"><div class="g"><div class="npfl"><b>${PK.free ? nbMany(did, 'unit') : nbN(did) + ' of ' + nbN(need) + ' units'}</b><span class="mut">${nbMany(full, 'box', 'boxes')}, ${kg.toFixed(1)} kg</span></div>${PK.free ? '' : `<i class="npfb"><u class="${pct >= 100 ? 'ok' : ''}" style="width:${pct}%"></u></i>`}</div><label class="ndt">Packed on<input type="date" id="pkDate" max="${toYmd_(nbToday())}" value="${PK.date}"></label><button type="button" class="nb1 big" data-do="finish"${did && !PK.busy ? '' : ' disabled'}>${PK.busy ? 'Saving…' : sh.length ? 'Save and finish' : 'Finish packing'}</button></div></div></div>`;
  nbPackWire();
  // The boxes stay in view: room for the bar at the bottom, and the same place in a long box and in a long row of boxes.
  const nw = box.querySelector('.ncb'), nt = box.querySelector('.ntabs'), at = nt.querySelector('[aria-pressed=true]'), dr = nw.querySelector('.drop');
  box.style.setProperty('--npf', box.querySelector('.npf').offsetHeight + 'px'); box.style.setProperty('--nbtop', nb$('nbTop').offsetHeight + 'px');
  nw.scrollTop = keep; if (dr) { const a = dr.offsetTop, z = a + dr.offsetHeight + 14 - nw.clientHeight; if (z > nw.scrollTop) nw.scrollTop = z; else if (a - 54 < nw.scrollTop) nw.scrollTop = a - 54; }
  nt.scrollLeft = tabs[0]; nt.scrollTop = tabs[1]; const T = nt.getBoundingClientRect(), t = at.getBoundingClientRect(); if (t.right > T.right) nt.scrollLeft += t.right - T.right + 16; else if (t.left < T.left) nt.scrollLeft -= T.left - t.left + 16; if (t.bottom > T.bottom) nt.scrollTop += t.bottom - T.bottom; else if (t.top < T.top) nt.scrollTop -= T.top - t.top;
}
function nbPackWire() {
  const b = nb$('nb-pack'), on = (s, e, f) => b.querySelectorAll(s).forEach(x => { x[e] = f; });
  on('#nbPoQ', 'oninput', e => { NB.sub.poq = e.target.value; nbDraw(); }); on('#pkQ', 'oninput', e => { NB.sub.pkq = e.target.value; nbDraw(); });
  on('#pkPo', 'oninput', e => { PK.po = e.target.value; nbDraftKeep(); }); on('#pkWh', 'oninput', e => { PK.wh = e.target.value; nbDraftKeep(); }); on('#pkDate', 'onchange', e => { PK.date = e.target.value; });
  on('[data-want]', 'oninput', e => { PK.want[e.target.dataset.want] = e.target.value; }); on('[data-want]', 'onfocus', e => e.target.select()); on('[data-want]', 'onkeydown', e => { if (e.key === 'Enter') { e.preventDefault(); nbPutWant(e.target.dataset.want); } });
  on('[data-q]', 'onchange', e => nbQty(e.target.dataset.q, Math.max(0, parseInt(e.target.value, 10) || 0))); on('[data-q]', 'onfocus', e => e.target.select()); on('[data-q]', 'onkeydown', e => { if (e.key === 'Enter') e.target.blur(); });
  on('[data-why]', 'onchange', e => { PK.why[e.target.dataset.why] = e.target.value; nbDraw(); }); on('[data-whyt]', 'oninput', e => { PK.whyT[e.target.dataset.whyt] = e.target.value; });
  on('details[data-keep]', 'ontoggle', e => { NB.sub[e.target.dataset.keep] = e.target.open; });
}
function nbSuggest() {
  const me = PK, go = () => { me.sug = true; me.note = ''; nbDraw();
    srv_().withSuccessHandler(r => { me.sug = false;
      if (!r || !r.success) { me.note = !r || r.success === false && r.reason === 'no_history' || /no_history/.test(JSON.stringify(r)) ? 'Nothing like this was packed before. Please fill the boxes yourself.' : (r.message || 'No suggestion came back. Please fill the boxes yourself.'); if (PK === me) nbDraw(); return; }
      const byUpc = {}; (skuData || []).forEach(s => { const u = String(s[me.p] || '').trim(); if (u) byUpc[u] = s.sku; }); const need = {}; me.lines.forEach(l => { if (l.sku) need[l.sku] = (need[l.sku] || 0) + l.need; });
      const plan = (r.boxes || []).map(b => { const o = []; (b.items || []).forEach(it => { const sku = byUpc[it.upc] || it.sku, q = Math.min(parseInt(it.qty, 10) || 0, need[sku] || 0); if (q > 0) { need[sku] -= q; const x = o.find(y => y.sku === sku); if (x) x.q += q; else o.push({ sku, q }); } }); return o; }).filter(b => b.length);
      const left = Object.keys(need).filter(k => need[k] > 0).length; me.note = (plan.length ? nbMany(plan.length, 'box', 'boxes') + ' filled from what you packed before. Check them.' : 'Nothing like this was packed before.') + (left ? ' ' + nbMany(left, 'item') + ' you have to put in yourself.' : '');
      if (!plan.length || PK !== me) { if (PK === me) nbDraw(); return; }
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; let k = calm ? plan.length - 1 : 0; const each = Math.min(320, 2400 / plan.length);
      (function next() { if (PK !== me) return; me.want = {}; me.boxes = plan.slice(0, k + 1); me.box = k; if (k < plan.length - 1) { k++; nbDraw(); setTimeout(next, each); } else { me.box = 0; nbDraftKeep(); nbDraw(); } })();
    }).withFailureHandler(e => { me.sug = false; me.note = 'No suggestion came back: ' + e.message; if (PK === me) nbDraw(); }).getAiSuggestedBoxLayout(me.po, me.p); };
  if (me.boxes.some(b => b.length)) showConfirmModal_('Replace the boxes that you have filled?', 'Replace them', go, 'btn-primary'); else go();
}
function nbFinish() {
  PK.err = '';
  if (PK.free) { if (!PK.po.trim() || !PK.wh.trim()) { PK.err = 'Write the PO number and the city first.'; nbDraw(); nb$(PK.po.trim() ? 'pkWh' : 'pkPo').focus(); return; } }
  if (!PK.date) { PK.err = 'Choose the day it was packed.'; nbDraw(); return; }
  const sh = PK.dummy ? [] : nbShorts(), why = c => PK.why[c] === 'Other' ? ((PK.whyT[c] || '').trim() ? 'Other: ' + PK.whyT[c].trim() : '') : PK.why[c];
  if (sh.length && (!PK.ask || sh.some(x => !why(x.l.code)))) { if (PK.ask) PK.err = 'Choose a reason for every item.'; PK.ask = true; nbDraw(); const f = nb$('nb-pack').querySelector('.nwhy select'); if (f) { f.scrollIntoView({ block: 'center' }); f.focus({ preventScroll: true }); } return; }
  const boxes = PK.boxes.filter(b => b.length), units = [].concat(...boxes).reduce((a, r) => a + r.q, 0);
  showConfirmModal_('Finish ' + (PK.wh || PK.po) + '?\n\n' + nbMany(units, 'unit') + ' in ' + nbMany(boxes.length, 'box', 'boxes') + '.' + (PK.dummy ? '\nDummy order: nothing is saved and the stock stays the same.' : '\nThey are taken out of the stock.'), 'Finish', () => nbSend(boxes, units, sh.map(x => ({ itemCode: x.l.code, reason: why(x.l.code) }))), 'btn-primary');
}
/** Saved by the same submitForm() as before: the form behind is filled, the boxes come from here. */
function nbSend(boxes, units, reasons) {
  const me = PK, was = savedShipments[0], pl = nbPl(me.p);
  nb$('selectedPlatform').value = pl; nb$('poNumber').value = me.po.trim(); nb$('city').value = me.wh.trim(); nb$('shipDate').value = me.date; nb$('shipDateBlinkit').value = me.date; currentPoIsDummy_ = !!me.dummy;
  NB.send = boxes.map((b, i) => ({ boxNumber: i + 1, items: b.map(r => { const s = nbSku(r.sku) || {}; return { sku: r.sku, upc: s[me.p] || '', qty: r.q, weightPerUnit: parseFloat(s.weight) || 0 }; }) }));
  me.busy = true;
  NB.wait = (msg, bad) => {
    const s = savedShipments[0], saved = s && s !== was && String(s.poNumber) === me.po.trim(); NB.wait = null; me.busy = false;
    if (!saved) { me.err = String(msg || 'It could not be saved.').replace(/^(Error|Server error): /, ''); nbDraw(); return; }
    delete pkSaved[me.key]; try { localStorage.setItem('sm_pack', JSON.stringify(pkSaved)); } catch (e) { /* no storage */ }
    if (reasons.length) { const key = me.p + '|' + me.po; srv_().withSuccessHandler(r => { forgetShortLines_(key); if (!r || !r.success) nbHint('The reasons were not saved. You are asked again at Box details.', true); }).withFailureHandler(() => { forgetShortLines_(key); nbHint('The reasons were not saved. You are asked again at Box details.', true); }).saveBlinkitShortReasons(me.po, reasons, currentUser.name, me.p); }
    if (!me.free && !me.dummy) { NB.pos[me.p] = (NB.pos[me.p] || []).filter(o => o.poNumber !== me.po); poFulfillmentMap_[poCacheKey_(me.p, me.po)] = { anyTouched: true, allMatched: !reasons.length, fulfilled: me.lines.every(l => nbHas(boxes, l.sku)) }; }
    NB.fin = { id: s.id, wh: me.wh, units, n: boxes.length, kg: boxes.reduce((a, b) => a + nbKg(b), 0), warn: bad ? String(msg).replace(/^Shipment saved, but /, '') : '', dummy: me.dummy, free: me.free }; PK = null; NB.posAt = 0; nbLoadPos(true); nbDraw(); window.scrollTo(0, 0);
  };
  submitForm(); NB.send = null; nbDraw();
}
const nbHas = (boxes, sku) => boxes.some(b => b.some(r => r.sku === sku));
collectBoxes = (old => function () { return NB.send || old(); })(collectBoxes);
showEntryAlert = (old => function (msg, type) { if (NB.wait) { NB.wait(msg, type === 'error'); return; } old(msg, type); if (currentUser && !/^Shipment saved/.test(msg)) nbHint(String(msg).replace(/^[^\w"“]+/, ''), type === 'error'); })(showEntryAlert);
loadPoDropdown_ = (old => function (f) { old(f); if (currentUser) { NB.posAt = 0; nbLoadPos(true); } })(loadPoDropdown_);
function nbDone() {
  const f = NB.fin, i = nbIdx(f.id), s = savedShipments[i], o = s && nbStep(s), next = nbToPack()[0];
  return `<div class="ndone in"><span class="nbigok pop">${nbI('ok', 46)}</span><h1>${nbE(f.wh || 'The order')} is packed</h1><p>${nbMany(f.units, 'unit')} in ${nbMany(f.n, 'box', 'boxes')}, ${f.kg.toFixed(1)} kg.${f.dummy ? ' Dummy order: the stock stays the same.' : f.warn ? '' : ' Taken out of the stock.'}</p>${f.warn ? `<p class="nerr">Saved, but: ${nbE(f.warn)}</p>` : ''}
    <div class="nbtns c">${o && o.btn && (o.act === 'ro' || o.act === 'invno') ? `<button type="button" class="nb1 big" data-do="${o.act}" data-id="${nbE(f.id)}">${o.act === 'ro' ? 'Make invoice' : 'Add invoice no. and labels'}</button>` : ''}${s && !f.dummy && hasModule_('SHIPMENT_BOX_DETAILS') ? `<button type="button" class="nb2 big" data-do="box" data-id="${nbE(f.id)}">Box details</button>` : ''}${s && nbCan('ships') ? `<button type="button" class="nb2 big" data-open="${nbE(f.id)}">Open the shipment</button>` : ''}${next ? `<button type="button" class="nb2 big" data-pack="${next.p}|${nbE(next.poNumber)}">Pack ${nbE(next.warehouseName || next.poNumber)} next</button>` : ''}</div></div>`;
}

/* ---- Shipments ---- */
function nbSearch(v) {
  NB.q = v.trim(); if (NB.q && NB.m !== 'ships') { nbGo('ships', { stage: 'all', sel: '' }); nb$('nbFind').focus(); if (nbPhone()) document.body.classList.add('nbfind'); }
  const num = /\d/.test(NB.q); nb$('shipmentsPoFilter').value = num ? NB.q : ''; nb$('shipmentsCityFilter').value = num ? '' : NB.q; NB.more = 12; NB.dates = NB.q ? '' : NB.dates; onShipmentsSearchFilterChange_(); nbDraw();
}
function nbShips() {
  const box = nb$('nb-ships'), idx = getFilteredShipmentIndices_(true), all = idx.map(i => ({ i, s: savedShipments[i], o: nbStep(savedShipments[i]) })), of = k => k === 'all' ? all : k === 'late' ? all.filter(x => x.o.late) : k === 'cut' ? all.filter(x => x.o.short > 0 || (x.o.ded && x.o.ded.open > 0)) : all.filter(x => x.o.k === +k);
  const st = [['all', 'All'], ['1', 'To invoice'], ['2', 'To send'], ['3', 'On the way'], ['4', 'Received']].concat(grnDnSession_.active ? [['cut', 'Short']] : []); if (!st.some(x => x[0] === NB.stage)) NB.stage = 'all';
  const list = of(NB.stage), sel = NB.sel && savedShipments[nbIdx(NB.sel)], pq = NB.q.toLowerCase(), pos = pq && nbCan('pack') ? nbToPack().filter(o => (o.warehouseName + ' ' + o.poNumber).toLowerCase().includes(pq)).slice(0, 4) : [], loose = pq && /\d/.test(pq) && grnDnSession_.active ? unlinkedDnMatches_(pq) : [], picks = picklistSelected_.size;
  box.innerHTML = `<div class="nh"><h1>${NB.q ? 'Results for “' + nbE(NB.q) + '”' : 'Shipments'}</h1><div class="nbtns">${NB.q ? '<button type="button" class="nb2" data-do="clearq">Clear search</button>' : ''}${picks ? `<button type="button" class="nb1 pop" data-do="pick">Picklist for ${picks}</button><button type="button" class="nb2" data-do="unpick">Clear</button>` : ''}<select id="nbPlat" aria-label="Platform"><option value="">All platforms</option>${Object.keys(NB_PL).map(p => `<option value="${p}"${nb$('shipmentsPlatformFilter').value === p ? ' selected' : ''}>${NB_PL[p]}</option>`).join('')}</select><select id="nbDates" aria-label="Dates">${[['', 'Newest first'], ['today', 'Today'], ['yest', 'Yesterday'], ['week', 'Last 7 days'], ['day', 'Choose a day']].map(([k, t]) => `<option value="${k}"${NB.dates === k ? ' selected' : ''}>${t}</option>`).join('')}</select>${NB.dates === 'day' ? `<input type="date" id="nbDayP" aria-label="Day" value="${currentDateFilter || ''}">` : ''}${hasModule_('SHIPMENT_POD') ? '<button type="button" class="nb2" data-do="podcheck">Check PODs</button>' : ''}</div></div>
    ${pos.length ? `<section class="ns"><h2>To pack</h2>${pos.map(o => nbOrder(o)).join('')}</section>` : ''}${loose.length ? `<div class="nor"><span class="nt"><b>${nbMany(loose.length, 'debit note')} without a PO</b><span>The portal gives no PO number for these.</span></span><button type="button" class="nb2" data-do="loose">Open</button></div>` : ''}
    <div class="nstg" role="group" aria-label="Step">${st.map(([k, t]) => `<button type="button" data-stage="${k}" aria-pressed="${NB.stage === k}">${t} ${of(k).length}</button>`).join('')}</div>
    <div class="nsp${sel ? ' one' : ''}"><div class="nsl">${list.slice(0, NB.more).map(x => nbRow(x.s, x.i, true)).join('') || `<p class="mut npad">${!lastShipmentsFetchAt || nb$('shipmentsLoadingHint').textContent ? 'Loading…' : 'No shipment here.'}</p>`}
      ${list.length > NB.more ? `<button type="button" class="nb2 g" data-do="more">Show ${Math.min(20, list.length - NB.more)} more</button>` : ''}${shipmentsLoaded_ && shipmentsLoaded_ < shipmentsTotal_ ? `<p class="mut npad">The newest ${nbN(shipmentsLoaded_)} of ${nbN(shipmentsTotal_)} shipments. <button type="button" class="nlk" data-do="older">Load the older ones</button></p>` : ''}</div>${sel ? `<aside class="none in" aria-label="Shipment">${nbOne(sel)}</aside>` : ''}</div>`;
  nb$('nbPlat').onchange = e => { nb$('shipmentsPlatformFilter').value = e.target.value; NB.more = 12; onShipmentsSearchFilterChange_(); nbDraw(); };
  nb$('nbDates').onchange = e => { const v = NB.dates = e.target.value; NB.more = 12; NB.sel = ''; if (v === '') clearShipmentsDateFilter(); else if (v === 'today') loadShipments(toYmd_(nbToday())); else if (v === 'yest') { const d = nbToday(); d.setDate(d.getDate() - 1); loadShipments(toYmd_(d)); } else if (v === 'week') { const d = nbToday(); d.setDate(d.getDate() - 6); loadShipments(toYmd_(d), toYmd_(nbToday())); } nbDraw(); };
  if (nb$('nbDayP')) nb$('nbDayP').onchange = e => { if (e.target.value) loadShipments(e.target.value); };
  box.querySelectorAll('[data-tick]').forEach(c => { c.onchange = () => { togglePicklistSelect_(+c.dataset.tick, c); nbDraw(); }; });
  box.querySelectorAll('details[data-keep]').forEach(d => { d.ontoggle = () => { NB.sub[d.dataset.keep] = d.open; }; });
  const rq = nb$('nbRetQ'); if (rq) { rq.oninput = () => { NB.sub.retq = rq.value; if (!grnDnDash_.loadedAt) loadGrnDnDashboard_(false); nbDraw(); }; rq.onkeydown = e => { const l = box.querySelectorAll('[data-retn]'); if (e.key === 'Enter' && rq.value.trim() && (l.length === 1 || (l[0] && l[0].dataset.retn.toLowerCase() === rq.value.trim().toLowerCase()))) { e.preventDefault(); l[0].click(); } }; }
  prefetchShortLines_(list.slice(0, NB.more).map(x => x.s)); document.body.classList.toggle('nbone', !!sel);
}
function nbOne(s) {
  const o = nbStep(s), id = nbE(s.id), b = (k, t, c) => `<button type="button" class="nb2 ${c || ''}" data-do="${k}" data-id="${id}">${t}</button>`, d = o.d, H = hasModule_, real = !s.isDummy, pn = d && d.poNote, adj = (s.adjustments || []).length;
  const main = o.act === 'ro' ? '<p>The invoice number and today\'s dates are filled in for you.</p>' : o.act === 'pod' ? '<p>The POD photo is checked, then the day it left is saved.</p>' : o.act === 'sent' ? '<p>Save the day it left.</p>' : o.act === 'wa' ? '<p>The portal does not show it as received yet.</p>' : o.k < 3 && o.po && real && !o.ful && o.inv ? '<p>Some items of this PO were not packed at all, so the POD cannot be added yet. Edit the boxes to add them.</p>' : o.k === 3 ? `<p>Sent ${nbDate(nbDay(s.dispatchDate))}. ${o.po ? 'Waiting for the platform to receive it.' : ''}</p>` : '';
  const papers = [real && H('SHIPMENT_BOX_DETAILS') && b('box', 'Box details'), real && H('SHIPMENT_BOX_DETAILS') && b('jpg', 'Box details JPG'), real && H('SHIPMENT_LABELS') && s.invoiceNumber && b('labels', 'Labels'), real && H('SHIPMENT_LABELS') && s.invoiceNumber && b('labelspdf', 'Labels PDF'), o.b && s.hasRoInvoice && H('RO_INVOICE') && b('ropdf', 'Invoice PDF'), o.po && H('TALLY_EXCEL') && real && (s.hasRoInvoice ? b('tally', 'Tally Excel') : o.b ? '' : b('tallywhy', 'Why no Tally Excel?')), real && o.pod && H('SHIPMENT_POD') && b('podview', 'POD') + b('podwa', 'Share POD')].filter(Boolean).join('');
  const chg = [real && H('SHIPMENT_EDIT') && b('edit', 'Edit the boxes'), real && o.po && H('SHIPMENT_ADJUST') && b('adjust', 'Adjust quantities' + (adj ? ' (' + adj + ')' : '')), real && o.po && H('SHIPMENT_BALANCE') && b('balance', 'Balance and item labels'), real && s.dispatchDate && b('sent', 'Change the sent day'), o.b && real && s.hasRoInvoice && H('RO_EWAYBILL') && b('eway', 'E-way bill'), o.b && real && s.hasRoInvoice && H('RO_EDIT') && b('roedit', 'Edit the invoice'), H('SHIPMENT_DELETE') && b('del', 'Delete', 'red')].filter(Boolean).join('');
  return `<div class="nsh"><div><h2>${nbE(s.city || 'No city')}</h2><p>${nbE(nbPl(s.platform))} ${nbE(s.poNumber)}, ${nbMany((s.boxes || []).length, 'box', 'boxes')}, ${nbN(nbUnits(s))} units</p></div><button type="button" class="nxb" data-do="unsel" aria-label="Close">${nbI('x')}</button></div>
    <div class="npath"><span class="ntrk" style="transform:translateX(${((o.k || 1) - 1) * 100}%)">${nbI('ships', 28)}</span><ol>${['Packed', 'Invoice', 'Sent', 'Received'].map((n, k) => `<li class="${k === 1 ? (o.inv ? 'on' : '') : k < o.k ? (k === 3 && o.short > 0 ? 'bad' : 'on') : ''}">${n}</li>`).join('')}</ol></div>
    ${main || o.btn ? `<div class="nmain">${main}${o.btn ? `<button type="button" class="nb1 big" data-do="${o.act}" data-id="${id}">${o.btn}</button>` : ''}</div>` : ''}
    ${d && (d.grn || d.dns.length) ? `<div class="nrec"><button type="button" data-do="grn" data-id="${id}"><b>${d.grn ? nbN(d.totals.grn) + ' of ' + nbN(d.totals.shipped) : 'Not on the portal'}</b><span>received${o.short > 0 ? ', ' + nbN(o.short) + ' short' : ''}</span></button>${d.dns.length ? `<button type="button" data-do="dn" data-id="${id}"><b class="${o.ded.open > 0 ? 'bad' : ''}">${grnDnInr_(o.ded.open)}</b><span>open on ${nbMany(d.dns.length, 'debit note')}</span></button>` : ''}</div>` : ''}
    ${papers ? `<div><h3>Papers</h3><div class="nbtns">${papers}</div>${real && !s.invoiceNumber && H('SHIPMENT_LABELS') ? '<p class="mut nsm">Labels come with the invoice number.</p>' : ''}</div>` : ''}
    ${d && H('SHIPMENT_GRN_DN') ? `<div><h3>Note</h3><p>${pn ? nbE(pn.text) + ` <span class="mut nsm">${nbE(pn.by)}</span>` : '<span class="mut">No note yet.</span>'}</p>${b('note', pn ? 'Change the note' : 'Write a note')}</div>` : ''}
    <details${NB.sub.boxes ? ' open' : ''} data-keep="boxes"><summary>What is inside</summary>${(s.boxes || []).map((x, k) => `<div class="nin"><b>Box ${x.boxNumber || k + 1}</b>${(x.items || []).map(it => `<div><span>${nbE(it.sku)}</span><b>${nbN(it.qty)}</b></div>`).join('')}</div>`).join('')}</details>
    ${chg ? `<details${NB.sub.chg ? ' open' : ''} data-keep="chg"><summary>Change something</summary><div class="nbtns">${chg}</div></details>` : ''}${nbRet(s)}<p class="mut nsm">Packed by ${nbE(s.employee || '')} on ${nbDate(nbDay(s.date))}${s.dispatchDate ? ', sent ' + nbDate(nbDay(s.dispatchDate)) : ''}</p>`;
}
/** Return: find any debit note by its number, then its own "Record items received" opens (the same form, question and saving). */
function nbRetFind(q) {
  q = q.trim().toLowerCase(); const out = [];
  Object.keys(grnDnSession_.pos).forEach(key => { const d = grnDnSession_.pos[key]; (d.dns || []).forEach(dn => out.push({ key, p: d.platform, po: d.poNumber, dn })); });
  (grnDnSession_.unlinked || []).forEach(dn => out.push({ key: '', p: dn.platform, po: '', dn }));
  const no = x => String(x.dn.dnNo).toLowerCase(), rank = x => no(x) === q ? 0 : no(x).endsWith(q) ? 1 : 2;
  return out.filter(x => no(x).includes(q)).sort((a, b) => rank(a) - rank(b) || String(b.dn.date).localeCompare(String(a.dn.date)));
}
function nbRet(s) {
  if (!hasModule_('SHIPMENT_GRN_DN')) return '';
  const q = (NB.sub.retq || '').trim(), key = grnDnKey_(s.platform, s.poNumber), all = q ? nbRetFind(q) : nbRetFind('').filter(x => x.key === key), list = all.slice(0, 5);
  const busy = grnDnDash_.loading || grnDnSession_.loading || grnDnSession_.unlinkedLoading, err = grnDnDash_.error || grnDnSession_.error;
  return `<div class="nret"><h3><label for="nbRetQ">Return</label></h3><input type="search" id="nbRetQ" placeholder="Debit note number" autocomplete="off" value="${nbE(NB.sub.retq || '')}">
    ${list.map(x => { const n = (x.dn.returns || []).length; return `<button type="button" class="nretb" data-ret="${nbE(x.key)}" data-retp="${nbE(x.p)}" data-retn="${nbE(x.dn.dnNo)}"><b>${nbE(x.dn.dnNo)}</b><span>${nbE(nbPl(x.p))} ${x.po ? nbE(x.po) : 'without a PO'}${n ? ', ' + nbMany(n, 'return') + ' recorded' : ''}</span><em>Record items received</em></button>`; }).join('')}
    <p class="mut nsm" role="status">${!q ? (list.length ? '' : 'Write the debit note number to record what came back.') : all.length > 5 ? nbN(all.length - 5) + ' more. Write more of the number.' : all.length ? '' : busy ? 'Looking…' : err ? nbE(err) : 'No debit note with this number. Only POs shipped in the last ' + nbN(grnDnDash_.days) + ' days are searched, and debit notes without a PO.'}</p></div>`;
}
function nbRetOpen(key, p, no) {
  NB.retNo = key ? '' : String(no).toLowerCase(); if (key) openDnPopup_(key); else openUnlinkedDnPopup_(no);
  const save = [...nb$('grnDnPopupBody').querySelectorAll('.dn-ret-form [data-dn]')].find(x => x.dataset.dn === String(no) && x.dataset.p === p); if (!save) return;
  openDnReturnForm_(save); save.closest('.dn-ret-wrap').scrollIntoView({ block: 'center' });
}
/** A debit note opened from Return is shown whatever platform the list is filtered to. */
unlinkedDnMatches_ = (old => q => q && q === NB.retNo ? (grnDnSession_.unlinked || []).filter(dn => String(dn.dnNo || '').toLowerCase().includes(q)) : old(q))(unlinkedDnMatches_);
/** The next invoice number: one more than the highest used in the shipments here. The server still refuses a used one. */
function nbNextInv() { let n = 0, w = 3; savedShipments.forEach(s => { const m = /^SI\/2026-27\/(\d{1,5})$/.exec(String(s.invoiceNumber || '')); if (m && +m[1] > n) { n = +m[1]; w = m[1].length; } }); return n ? String(n + 1).padStart(w, '0') : ''; }
renderRoInvoiceForm_ = (old => function (p) { old(p); if (!p && !roInvoiceEditMode) ['roFInvoiceDate', 'roFDeliveryDate'].forEach(id => { nb$(id).value = toYmd_(nbToday()); }); const e = nb$('roFInvoiceSuffix'), n = nbNextInv(); if (e && !e.value && !roInvoiceEditMode && n && !(savedShipments[roInvoiceShipmentIdx] || {}).isDummy) { e.value = n; e.closest('.form-group').insertAdjacentHTML('beforeend', '<p class="mut nsm">The next free number. Change it if you need another one.</p>'); } })(renderRoInvoiceForm_);
openInvoiceModal = (old => function (i, a) { old(i, a); const n = nbNextInv(); if (n) nb$('invoiceModalInput').value = n; })(openInvoiceModal);

/* ---- Debit notes ---- */
function nbDnRows(v) { return grnDnDash_.rows.filter(r => { const d = grnDnSession_.pos[r.key]; if (!d) return false; const ded = grnDnPoDeduction_(d), short = d.grn ? d.totals.shipped - d.totals.grn : 0; return v === 'open' ? ded.open > 0 : v === 'closed' ? d.dns.length > 0 && ded.open <= 0 : v === 'short' ? short > 0 && !d.dns.length : true; }); }
function nbDn() {
  const top = nb$('nbDnTop'), pf = NB.sub.dnp || '', rows = nbDnRows(NB.dnView).filter(r => !pf || r.platform === pf), ded = rows.map(r => grnDnPoDeduction_(grnDnSession_.pos[r.key])), sum = f => ded.reduce((a, x) => a + x[f], 0), loose = (grnDnSession_.unlinked || []).length;
  nb$('tab-grndn-content').classList.toggle('hidden', !NB.dnTable); nb$('nbDnList').hidden = NB.dnTable;
  const at = Object.keys(grnDnSession_.scrapedAt).map(p => nbPl(p) + ' ' + grnDnWhen_(grnDnSession_.scrapedAt[p])).join(', ');
  top.innerHTML = `<div class="nh"><div><h1>Debit notes</h1><p>${grnDnDash_.error ? nbE(grnDnDash_.error) : !grnDnDash_.loadedAt ? 'Loading…' : NB.dnView === 'short' ? 'Short at the warehouse, no debit note yet' : `<strong>${grnDnInr_(sum('open'))}</strong> still open${sum('accepted') || sum('returned') ? ' of ' + grnDnInr_(sum('total')) : ''}`}</p></div><div class="nbtns">${NB.dnTable ? '' : `<select id="nbDnV" aria-label="Which">${[['open', 'Open'], ['closed', 'Closed'], ['short', 'Short, no debit note'], ['all', 'All POs']].map(([k, t]) => `<option value="${k}"${NB.dnView === k ? ' selected' : ''}>${t}</option>`).join('')}</select><select id="nbDnP" aria-label="Platform"><option value="">All platforms</option>${PO_DRIVEN_PLATFORMS.map(p => `<option value="${p}"${pf === p ? ' selected' : ''}>${NB_PL[p]}</option>`).join('')}</select>`}<button type="button" class="nb2" data-do="dntable">${NB.dnTable ? 'Show the list' : 'Show as a table'}</button><button type="button" class="nb2" data-do="dnfresh">Refresh</button>${ptMay() ? '<button type="button" class="nb1" data-do="portals">Update from portals</button>' : ''}</div></div>`;
  if (!NB.dnTable) { const day = r => { const d = grnDnSession_.pos[r.key], l = (d.dns || []).map(x => x.date || '').sort(); return l[l.length - 1] || (d.grn && d.grn.grnDate) || ''; };
    const list = rows.slice().sort((a, b) => String(day(b)).localeCompare(String(day(a))));
    nb$('nbDnList').innerHTML = list.slice(0, NB.dnMore).map(r => { const d = grnDnSession_.pos[r.key], x = grnDnPoDeduction_(d), short = d.grn ? d.totals.shipped - d.totals.grn : 0, seen = d.dns.length && d.dns.every(n => (n.notes || []).length), tally = d.dns.length && d.dns.every(n => dnTallyEntry_(n)), p = !d.dns.length ? (d.grn ? (short > 0 ? [short + ' short', 'bad'] : ['All received', 'ok']) : ['Not received yet', '']) : x.open <= 0 ? ['Closed', 'ok'] : x.accepted || x.returned ? ['Partly settled', 'warn'] : seen ? ['Being checked', 'warn'] : ['New', 'bad'];
      return `<button type="button" class="nsr ndn${NB.dnKey === r.key && nb$('grnDnPopup').style.display === 'flex' ? ' on' : ''}" data-dn="${nbE(r.key)}"><span class="nt"><b>${nbE(r.cities.join(', ') || r.poNumber)}</b><span>${nbPl(r.platform)} ${nbE(r.poNumber)}${d.dns.length > 1 ? ', ' + d.dns.length + ' debit notes' : d.dns.length ? ', ' + nbE(d.dns[0].dnNo) : ''}</span>${d.poNote ? `<span class="nq">${nbE(d.poNote.text)}</span>` : ''}</span><small class="mut">${nbDate(nbDay(day(r)))}</small>${d.dns.length ? `<b class="nam">${grnDnInr_(x.open)}</b>` : ''}<span class="nps">${nbPill(p[0], p[1])}${tally ? nbPill('In Tally', 'ok') : ''}</span></button>`; }).join('') || `<p class="mut npad">${grnDnDash_.loading || !grnDnDash_.loadedAt ? 'Loading…' : 'Nothing here.'}</p>`;
    if (list.length > NB.dnMore) nb$('nbDnList').insertAdjacentHTML('beforeend', `<button type="button" class="nb2 g" data-do="dnmore">Show ${Math.min(30, list.length - NB.dnMore)} more</button>`);
    nb$('nbDnList').insertAdjacentHTML('beforeend', `${loose ? `<div class="nor"><span class="nt"><b>${nbMany(loose, 'debit note')} without a PO</b><span>Swiggy gives no PO number for these.</span></span><button type="button" class="nb2" data-do="loose">Open</button></div>` : ''}${at ? `<p class="mut nsm npad">From the portals: ${nbE(at)}. POs of the last ${grnDnDash_.days || 120} days.</p>` : ''}`);
    nb$('nbDnV').onchange = e => { NB.dnView = e.target.value; NB.dnMore = 20; nbDraw(); }; nb$('nbDnP').onchange = e => { NB.sub.dnp = e.target.value; nbDraw(); }; }
  if (!grnDnSession_.unlinked && grnDnSession_.active) loadUnlinkedDns_();
}

/* ---- Stock ---- */
function nbStock() {
  const can = hasModule_('INVENTORY_LIVE_SNAPSHOT'), l = nb$('nbStockList'), q = nb$('nbStockQ').value.trim().toLowerCase(), rows = ((invSnapshotData_ && invSnapshotData_.stocks) || []).filter(r => (!q || String(r.sku).toLowerCase().includes(q)) && (!nb$('nbLow').checked || r.low));
  document.querySelector('#nb-stock .n2').classList.toggle('lab', !can); nb$('nbLab').hidden = !hasModule_('SKU_LABEL_PRINT'); const lab = !nb$('nbLab').hidden; if (!nb$('skuLabelsSkuSelect').options.length && skuData.length) renderSkuLabelsSkuOptions_();
  if (!can) { l.innerHTML = ''; return; }
  l.innerHTML = invSnapshotData_ ? (rows.map(r => `<div class="nsr nstk"><span class="nt"><b>${nbE(r.sku)}</b><span>${r.asOf ? 'Last change ' + nbE(r.asOf) : ''}</span></span>${r.low ? nbPill('Low', 'bad') : ''}<b class="nam">${nbN(r.qty)}</b>${lab ? `<button type="button" class="nb2" data-lab="${nbE(r.sku)}">Labels</button>` : ''}</div>`).join('') || '<p class="mut npad">No item matches.</p>') : `<p class="mut npad">${nbE((nb$('invSnapshotTbody').textContent || '').trim() || 'Loading…')}</p>`;
}
function nbLabel(inv) { const s = (skuData || []).find(x => x.inventorySku === inv || x.sku === inv); nb$('skuLabelsFilter').value = s ? s.sku : inv; renderSkuLabelsSkuOptions_(); if (s) nb$('skuLabelsSkuSelect').value = s.sku; updateSkuLabelsHint_(); nb$('nbLab').scrollIntoView({ block: 'center', behavior: 'smooth' }); nb$('skuLabelsQty').focus({ preventScroll: true }); nb$('skuLabelsQty').select(); }

/* ---- Settings ---- */
function nbSetList() { return [['My account', 'Name, PIN, label printer', 1], ['Items', 'Codes, prices and tax for each platform', hasModule_('SKU_MASTER')], ['Warehouses', 'Names, GST and consignee', hasModule_('WAREHOUSES')], ['People', 'Logins and who may do what', currentUser.role === 'admin'], ['Seller and invoices', 'Your details, cancelled numbers', currentUser.role === 'admin']].filter(x => x[2]); }
function nbSetNow() { const l = nbSetList(); if (l.some(x => x[0] === NB.set)) return NB.set; return NB.set = (l[1] || l[0])[0]; }
function nbSet() {
  const now = nbSetNow(), n = nb$('nbSetNav');
  n.innerHTML = nbSetList().map(([t, s]) => `<button type="button" data-set="${t}"${t === now ? ' aria-current="true"' : ''}><b>${t}</b><small>${s}</small></button>`).join('') + (window.ShipmentApp && ShipmentApp.checkUpdate ? '<button type="button" data-do="update"><b>Check for an update</b><small>Of the Android app</small></button>' : '') + `<button type="button" data-do="out"><b class="bad">Log out</b><small>${nbE(currentUser.name)}</small></button>`;
  const cards = [...document.querySelectorAll('#tab-admin-content > .card')]; cards.forEach((c, i) => { c.hidden = (now === 'People') !== (i === 0); });
}

/* ---- Holding a button for a second instead of "are you sure?" ---- */
['savePod_', 'saveDispatchDate_'].forEach(k => { const g = SAVE_GUARDS_[k]; SAVE_GUARDS_[k] = [function (b, call) { return NB.held && b && b.classList.contains('nhold') ? null : g[0](b, call); }].concat(g.slice(1)); });
function nbHold(b, words) {
  if (!b || b.classList.contains('nhold')) return; b.classList.add('nhold'); let t = 0, down = false;
  const set = () => { if (!/Saving/.test(b.textContent)) b.innerHTML = `<i></i><span>${words()}</span>`; }; set(); new MutationObserver(() => { if (!b.querySelector('i')) set(); }).observe(b, { childList: true });
  const start = () => { if (b.disabled || down) return; down = true; b.classList.add('down'); clearTimeout(t); t = setTimeout(() => { stop(); NB.held = true; b.dataset.go = '1'; try { b.click(); } finally { NB.held = false; delete b.dataset.go; } }, 900); }, stop = () => { down = false; clearTimeout(t); b.classList.remove('down'); };
  b.addEventListener('pointerdown', e => { if (e.button) return; start(); }); ['pointerup', 'pointerleave', 'pointercancel'].forEach(x => b.addEventListener(x, stop)); b.addEventListener('contextmenu', e => e.preventDefault());
}
// A short tap only says what to do; the keyboard and a screen reader get the old question instead.
window.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.nhold'); if (b && !b.dataset.go && e.detail > 0) { e.preventDefault(); e.stopImmediatePropagation(); nbHint('Hold the button until it is full.'); } }, true);
openPodUploadModal_ = (old => function (a, b, c) { old(a, b, c); nb$('podDispatchDate').value = nb$('podDispatchDate').value || (c ? '' : toYmd_(nbToday())); updatePodSaveBtn_(); nbHold(nb$('podSaveBtn'), () => 'Hold to mark as sent'); })(openPodUploadModal_);
openDispatchModal_ = (old => function (i) { old(i); nbHold(nb$('dispatchModalSave'), () => 'Hold to save the day'); })(openDispatchModal_);

/* ---- Update from portals: the Chrome extension (portal-extension/) reads Blinkit, Zepto and Swiggy with the sign-ins of this
   browser (Chrome or Brave), the server saves into the QC Issues Tracker. Only for people ticked for it (PORTAL_UPDATE), and only on a computer. ---- */
const PT_NAMES = ['Blinkit', 'Zepto', 'Swiggy'], PT_VERSION = '0.5.2', PT_ZIP = 'https://travalateapp.github.io/shipment-scanner/portal-extension/Travalate-portals.zip';
const PT = { S: {}, data: {}, step: '', msg: '', bad: false, sum: null, run: 0, heard: 0, watch: 0, report: null };
const PT_WEB = navigator.brave ? 'Brave' : 'Chrome'; // Brave calls itself Chrome everywhere else
function ptMay() { return !nbPhone() && hasModule_('PORTAL_UPDATE'); }
showApp = (old => function () { old(); if (window.top !== window) return; let at = 0; try { at = Number(sessionStorage.getItem('pt_go')); sessionStorage.removeItem('pt_go'); } catch (e) { /* no storage */ } if (Date.now() - at < 60000) setTimeout(ptOpen, 800); })(showApp);
function ptTell(msg) { window.postMessage({ to: 'tvl-ext', msg }, location.origin); }
function ptOpen() {
  if (!ptMay()) return; const v = document.documentElement.dataset.portals || '', old = v && v.split('.').map(Number).reduce((a, x) => a * 1000 + x, 0) < PT_VERSION.split('.').map(Number).reduce((a, x) => a * 1000 + x, 0);
  // Shown inside Portals the extension cannot reach this page: the app moves into a browser tab of its own and goes on there (showApp below).
  if (!v && window.top !== window) { try { sessionStorage.setItem('pt_go', String(Date.now())); } catch (e) { /* then it is pressed again there */ } window.parent.postMessage({ to: 'portals', what: 'pop' }, 'https://portals.travalate.workers.dev'); return; }
  if (!v || old) return nbSheet('Update from portals', `<p>${old ? 'This computer has an old version of the reader. Please replace it.' : 'This computer needs a small extension in ' + PT_WEB + ' that reads the three portals. You add it once.'}</p><ol class="npt"><li><a href="${PT_ZIP}">Download the extension</a> and unpack the file into ${old ? 'the folder of the old one, replacing its files' : 'a folder that stays there, for example in Documents'}.</li><li>Open <b>${PT_WEB.toLowerCase()}://extensions</b> in ${PT_WEB}${old ? ' and click the round arrow on <b>Travalate portals</b>. Its version must then be ' + PT_VERSION + '.' : ' and switch on <b>Developer mode</b> (top right).'}</li>${old ? '' : '<li>Click <b>Load unpacked</b> and choose the unpacked folder.</li>'}<li>Come back here and reload this page.</li></ol><p class="mut infh" role="button" tabindex="0" aria-label="What is this?" aria-expanded="false">The extension uses the portal sign-ins of this ${PT_WEB}${PT_WEB === 'Brave' ? ', so sign in to the three portals in Brave too' : ''}. It only reads and never changes anything on a portal.</p>`);
  nbSheet('Update from portals', '<div id="nbPT"></div>'); if (PT.step === 'read' || PT.step === 'save' || PT.step === 'check' || PT.step === 'ready') return ptDraw(); ptStart(PT_NAMES);
}
function ptStart(list) {
  if (['read', 'check', 'save'].includes(PT.step)) return; if (list.length === PT_NAMES.length) { PT.data = {}; PT.S = {}; }
  const keep = {}; list.forEach(n => { if (PT.S[n] && PT.S[n].tab) keep[n] = PT.S[n].tab; delete PT.data[n]; PT.S[n] = { state: 'run', text: 'Starting' }; });
  Object.assign(PT, { step: 'read', msg: '', bad: false, sum: null, run: Date.now(), heard: Date.now() }); ptDraw();
  srv_().withSuccessHandler(raw => {
    const r = parseRoResponse_(raw); if (!r || !r.success) return ptFail((r && r.message) || 'The tracker could not be read.');
    PT.heard = Date.now(); ptTell({ do: 'start', run: PT.run, only: list, reuse: keep, tracker: r.tracker });
    clearInterval(PT.watch); PT.watch = setInterval(() => { if (PT.step !== 'read') clearInterval(PT.watch); else if (Date.now() - PT.heard > 90000) ptFail('The extension stopped answering. Reload this page and try again.'); }, 5000);
  }).withFailureHandler(e => ptFail('Could not reach the server: ' + ((e && e.message) || e))).getPortalKnown(currentUser.name, currentUser.role);
}
function ptFail(t) { Object.values(PT.S).forEach(s => { if (s.state === 'run') Object.assign(s, { state: 'bad', text: 'Not read' }); }); Object.assign(PT, { step: Object.keys(PT.data).length && PT.sum ? 'ready' : '', msg: t, bad: true }); ptDraw(); }
window.addEventListener('message', e => {
  const m = e.data; if (e.source !== window || e.origin !== location.origin || !m || m.to !== 'tvl-page' || !currentUser) return; if (m.what === 'gone') { if (PT.step === 'read') ptFail('The extension was updated. Reload this page and try again.'); return; }
  if (m.run !== PT.run || PT.step !== 'read') return; PT.heard = Date.now();
  if (m.what === 'state' && PT.S[m.portal]) { PT.S[m.portal] = m.s; ptDraw(); }
  if (m.what === 'done') { Object.assign(PT.data, m.data); PT.report = m.report; PT.step = ''; if (Object.keys(PT.data).length) ptSave(false); else ptDraw(); }
});
function ptAll() { const o = { grn: [], full: [], grnLines: [], dn: [], dnLines: [] }; Object.values(PT.data).forEach(d => Object.keys(o).forEach(k => o[k].push(...d[k]))); return o; }
function ptSave(write) {
  if (write ? PT.step !== 'ready' : PT.step) return; Object.assign(PT, { step: write ? 'save' : 'check', msg: '', bad: false }); ptDraw();
  const lost = t => { Object.assign(PT, { step: PT.sum ? 'ready' : '', msg: t, bad: true }); ptDraw(); };
  srv_().withSuccessHandler(raw => {
    const r = parseRoResponse_(raw); if (!r || !r.success) return lost((r && r.message) || 'That did not work. Please try again.');
    PT.sum = r.sum; PT.step = write ? 'saved' : 'ready'; if (write) { PT.data = {}; loadGrnDnDashboard_(true, true); } ptDraw();
  }).withFailureHandler(e => lost('No answer from the server' + (write ? '. It may have been saved: update again to see.' : ': ' + ((e && e.message) || e)))).savePortalData(currentUser.name, currentUser.role, ptAll(), write);
}
function ptSome(l) { return nbE(l.slice(0, 8).join(', ')) + (l.length > 8 ? ' and ' + (l.length - 8) + ' more' : ''); }
function ptDraw() {
  const box = nb$('nbPT'); if (!box) return; const s = PT.sum, busy = ['read', 'check', 'save'].includes(PT.step), n = (k, one, many) => k + ' ' + (k === 1 ? one : many), tone = { ok: 'ok', part: 'warn', sign: 'bad', bad: 'bad' };
  const sum = !s || PT.step === 'read' || PT.step === 'check' ? '' : `<div class="nyel"><h3>${PT.step === 'saved' ? 'Saved to the tracker' : 'This will be saved'}</h3><ul class="npt"><li>${n(s.grnNew, 'new GRN', 'new GRNs')}, ${s.grnChanged.length} with a different received quantity, ${s.grnSame} unchanged${s.grnChanged.length ? '<br><small>' + ptSome(s.grnChanged) + '</small>' : ''}</li><li>${s.dnNew.length ? n(s.dnNew.length, 'new debit note', 'new debit notes') + '<br><small>' + ptSome(s.dnNew) + '</small>' : 'No new debit notes'}</li><li>${n(s.linesNow, 'short item', 'short items')}, before ${s.linesReplaced}</li>${(s.kept || []).length ? `<li>Short items kept as they are, because the new list does not add up: ${ptSome(s.kept)}</li>` : ''}${s.skipped.length ? `<li>Left alone, because the tracker has them twice: ${ptSome(s.skipped)}</li>` : ''}</ul>${PT.step === 'saved' ? (s.shown ? '' : '<p>The Debit notes screen shows it in about 10 minutes.</p>') : `<button type="button" class="nb1" data-do="ptsave"${busy ? ' disabled' : ''}>${PT.step === 'save' ? 'Saving…' : 'Save to the tracker'}</button>`}</div>`;
  box.innerHTML = `<div class="nptl">${PT_NAMES.map(p => { const x = PT.S[p] || { text: 'Not read' }; return `<div class="nptr"><div class="nt"><b>${p}</b><span>${x.state === 'ok' || x.state === 'part' ? `${n(x.grns, 'GRN', 'GRNs')}, ${n(x.dns, 'debit note', 'debit notes')}` : nbE(x.state === 'sign' ? 'Sign in on the portal, then come back and try again.' : x.text)}</span>${(x.notes || []).map(t => `<span>${nbE(t)}</span>`).join('')}</div>${x.state && x.state !== 'run' ? nbPill(x.state === 'ok' ? 'Read' : x.state === 'part' ? 'Read in part' : x.state === 'sign' ? 'Sign in needed' : 'Not read', tone[x.state]) : ''}${x.state === 'sign' ? `<button type="button" class="nb2" data-ptin="${p}">Open ${p}</button>` : ''}${['sign', 'bad', 'part'].includes(x.state) && PT.step !== 'saved' ? `<button type="button" class="nb2" data-ptry="${p}"${busy ? ' disabled' : ''}>Try again</button>` : ''}</div>`; }).join('')}</div>
    <p role="status" class="${PT.bad ? 'nptb' : 'mut'}">${PT.msg ? nbE(PT.msg) : PT.step === 'read' ? 'Reading the last 60 days. This takes about a minute. You can keep working in ' + PT_WEB + ', but leave this page open.' : PT.step === 'check' ? 'Comparing with the tracker…' : PT.step === 'ready' ? 'Nothing is saved yet.' : ''}</p>${sum}${busy ? '' : '<div class="nbtns nptm"><button type="button" class="nb2" data-do="ptgo">Read all three again</button>' + (PT.report && PT.report.portals.some(p => p && (p.state !== 'ok' || (p.notes || []).length)) ? '<button type="button" class="nb2" data-do="ptrep">Copy report</button>' : '') + '</div>'}`;
}

/* ---- Every button ---- */
const NB_DO = {
  upload: () => nbSheet('Add PO PDFs', `<p class="mut">Which platform is the PO from?</p><div class="nbtns g3">${PO_DRIVEN_PLATFORMS.map(p => `<button type="button" class="nb2 big" data-up="${NB_PL[p]}">${NB_PL[p]}</button>`).join('')}</div>`),
  homeall: () => { NB.sub.homeAll = !NB.sub.homeAll; nbDraw(); }, close: nbClose, share: () => nbShare(nb$('nbSum').textContent), shut: nbSheetShut,
  amazon: nbPackFree, suggest: nbSuggest, finish: nbFinish, unpack: () => { PK = null; NB.fin = null; nbDraw(); window.scrollTo(0, 0); bkSoon(); },
  nextbox: () => { const e = PK.boxes.findIndex(b => !b.length); if (e >= 0) PK.box = e; else { PK.boxes.push([]); PK.box = PK.boxes.length - 1; } nbDraw(); },
  samebox: () => { const c = []; PK.boxes[PK.box].forEach(r => { const q = Math.min(r.q, nbLeft(r.sku)); if (q > 0) c.push({ sku: r.sku, q }); }); if (!c.length) { nbHint('Nothing of this box is left on the order.'); return; } PK.boxes.splice(PK.box + 1, 0, c); PK.box++; nbDraftKeep(); nbDraw(); },
  delbox: () => { const go = () => { PK.boxes.splice(PK.box, 1); if (!PK.boxes.length) PK.boxes = [[]]; PK.box = Math.min(PK.box, PK.boxes.length - 1); PK.ask = false; nbDraftKeep(); nbDraw(); }; if (PK.boxes[PK.box].length) showConfirmModal_('Take box ' + (PK.box + 1) + ' away? Its items go back to the list.', 'Remove box', go); else go(); },
  more: () => { NB.more += 20; nbDraw(); }, older: () => loadOlderShipments_(), clearq: () => { nb$('nbFind').value = ''; nbSearch(''); }, pick: () => openPicklistModal_(), unpick: () => { clearPicklistSelection_(); nbDraw(); }, podcheck: () => openPodCheckList_(), loose: () => openUnlinkedDnPopup_(NB.m === 'ships' ? NB.q : ''),
  unsel: () => { NB.sel = ''; nbDraw(); bkSoon(); }, dntable: () => { NB.dnTable = !NB.dnTable; nbDraw(); }, dnfresh: () => { loadGrnDnDashboard_(true, true); nbDraw(); }, dnmore: () => { NB.dnMore += 30; nbDraw(); },
  portals: () => ptOpen(), ptgo: () => ptStart(PT_NAMES), ptsave: () => ptSave(true), ptrep: () => navigator.clipboard.writeText(JSON.stringify(PT.report, null, 1)).then(() => nbHint('Report copied.'), () => nbHint('Could not copy.', true)),
  update: () => ShipmentApp.checkUpdate(), out: () => showConfirmModal_('Log out?', 'Log out', doLogout),
};
const NB_ONE = {
  ro: i => openRoInvoiceFlow(i), invno: i => openInvoiceModal(i, 'saveOnly'), sent: i => openDispatchModal_(i), pod: (i, s) => openPodUploadModal_(String(s.platform).toLowerCase(), String(s.poNumber).trim()), wa: (i, s) => nbAsk(s),
  box: i => withShortReasons_(i, () => downloadShipment(i, 'boxDetails')), jpg: i => withShortReasons_(i, () => downloadJpg(i)), labels: i => downloadShipment(i, 'labels'), labelspdf: i => downloadLabelsPdf(i), ropdf: (i, s, b) => downloadExistingRoInvoice(i, b), tally: (i, s, b) => downloadRoInvoiceTallyExcel(i, b), tallywhy: (i, s, b) => showTallyUnavailableReason_(i, b),
  podview: (i, s) => openPodViewModal_(String(s.platform).toLowerCase(), String(s.poNumber).trim()), podwa: (i, s, b) => sharePodWhatsApp_(String(s.platform).toLowerCase(), String(s.poNumber).trim(), b), edit: i => editShipment(i), adjust: i => openAdjustmentModal_(i), balance: (i, s, b) => { closePoBalancePopup_(); togglePoBalancePopup_(String(s.poNumber), b, i); }, eway: i => openEditRoDetailsModal(i), roedit: i => openRoInvoiceFlow(i, true), del: i => deleteShipment(i), grn: i => openGrnPopup_(i), dn: i => openDnPopup_(i), note: (i, s) => openPoNoteModal_(grnDnKey_(s.platform, s.poNumber)),
};
function nbClick(e) {
  if (e.target.classList.contains('nsp') && nbPhone()) return NB_DO.unsel(); // a tap beside the sheet closes it
  const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset, off = () => { if (nb$('nbSheet') && nb$('nbSheet').contains(b)) nbSheetShut(); };
  if (b.id === 'nbSetB') return nbGo('set'); if (b.id === 'nbFindB') { document.body.classList.add('nbfind'); nb$('nbFind').focus(); return; }
  if (d.m) { off(); if (d.m === 'pack' && NB.m === 'pack') { PK = null; NB.fin = null; } nb$('nbFind').value = ''; if (NB.q) { NB.q = ''; nb$('shipmentsPoFilter').value = ''; nb$('shipmentsCityFilter').value = ''; } return nbGo(d.m, { sel: '', fin: null }); }
  if (d.stage) { off(); return nbGo('ships', { stage: d.stage, more: 12, sel: NB.m === 'ships' && !nbPhone() ? NB.sel : '' }); }
  if (d.open) { off(); NB.sub.chg = false; NB.sub.retq = ''; return nbGo('ships', { sel: NB.m === 'ships' && NB.sel === d.open && !nbPhone() ? '' : d.open, stage: NB.m === 'ships' ? NB.stage : 'all', fin: null }); }
  if (d.pack) { off(); const [p, po] = d.pack.split('|'); return nbPackOpen(p, po); }
  if (d.put) { const k = d.put.lastIndexOf('|'), sku = d.put.slice(0, k); nbPut(sku, +d.put.slice(k + 1)); if (PK.free) nbPackStock(); return; }
  if (d.puts) return nbPutWant(d.puts);
  if (d.box) { const same = PK.box === +d.box; PK.box = +d.box; nbDraw(); if (same && nbPhone()) window.scrollTo({ top: 0, behavior: 'smooth' }); return; } // on a phone, a second tap goes up to the open box if (d.less) return nbQty(d.less, PK.boxes[PK.box].find(r => r.sku === d.less).q - 1); if (d.more) return nbQty(d.more, PK.boxes[PK.box].find(r => r.sku === d.more).q + 1);
  if (d.upc) return openAddUpcPopover(b, d.upc, PK.p, -1, -1); if (d.map) return openInvMapPopover(b, d.map, -1, -1);
  if (d.up) { nbSheetShut(); const x = nb$('selectedPlatform'); x.value = d.up; openPoUploadModal(); return; }
  if (d.ptin) return ptTell({ do: 'show', tab: PT.S[d.ptin].tab }); if (d.ptry) return ptStart([d.ptry]);
  if (d.dn) { NB.dnKey = d.dn; const x = grnDnSession_.pos[d.dn]; if (x && x.dns.length) openDnPopup_(d.dn); else openGrnPopup_(d.dn); nbDraw(); return bkSoon(); }
  if (d.retn) { nbRetOpen(d.ret, d.retp, d.retn); return bkSoon(); }
  if (d.lab) return nbLabel(d.lab); if (d.set) { if (d.set === 'My account') return openSettingsModal_(); return nbGo('set', { set: d.set }); }
  if (d.id && NB_ONE[d.do]) { const i = nbIdx(d.id), s = savedShipments[i]; if (s) NB_ONE[d.do](i, s, b); return bkSoon(); }
  if (d.do && NB_DO[d.do]) NB_DO[d.do](b);
}
closeUpcPopover = (old => function () { old(); if (NB.m === 'pack') nbSoon(); })(closeUpcPopover); closeInvMapPopover = (old => function () { old(); if (NB.m === 'pack') nbSoon(); })(closeInvMapPopover);
closePoUploadModal = (old => function () { old(); nb$('selectedPlatform').value = ''; NB.posAt = 0; nbLoadPos(true); })(closePoUploadModal);
doLogout = (old => function () { nbSheetShut(); closeGrnDnPopup_(); PK = null; Object.assign(NB, { fin: null, pos: {}, posAt: 0, posBusy: 0, mapsAt: 0, stats: null, stock: {}, m: 'home', set: '', q: '', sel: '' }); old(); })(doLogout);

/* ---- Pop-ups without the little pictures, in the new look ---- */
const NB_EMO = /(?:[\u2190-\u21ff\u2300-\u23ff\u25a0-\u27bf\u2b00-\u2bff]|[\ud83c-\ud83e][\udc00-\udfff])\ufe0f?\s*/g;
function nbPlain(root) {
  if (!root || root.id === 'nb' || (root.closest && root.closest('#nb,script,style,.label-page,#labelPdfExportStage'))) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { NB_EMO.lastIndex = 0; if (NB_EMO.test(n.nodeValue)) { const t = n.nodeValue.replace(NB_EMO, m => /^[✕✓→←–]/.test(m) ? m : ''); if (t !== n.nodeValue && (t.trim() || !n.parentNode.closest('button'))) n.nodeValue = t; } }
}
const NB_POPS = ESCAPE_CLOSABLE_MODALS_.map(m => m.id).concat(['skuFormModal', 'poBalancePopup', 'grnDnPopup', 'podCheckListModal', 'dispatchModal', 'shortModal']);
[...new Set(NB_POPS)].forEach(id => { const p = nb$(id); if (!p) return; p.classList.add('npop'); if (p.parentNode !== document.body) document.body.appendChild(p); nbPlain(p); let t = 0; new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { nbPlain(p); bkSoon(); if (id === 'grnDnPopup' && NB.m === 'dn') nbSoon(); }, 0); }).observe(p, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class'] }); });
['tab-warehouses-content', 'tab-sku-content', 'tab-admin-content', 'tab-grndn-content', 'tab-skulabels-content', 'nbMoreNums'].forEach(id => { const p = nb$(id); nbPlain(p); let t = 0; new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); nbPlainIn(w); }, 0); }).observe(p, { childList: true, subtree: true }); nbPlainIn(document.createTreeWalker(p, NodeFilter.SHOW_TEXT)); });
function nbPlainIn(w) { let n; while ((n = w.nextNode())) { NB_EMO.lastIndex = 0; if (NB_EMO.test(n.nodeValue)) { const t = n.nodeValue.replace(NB_EMO, m => /^[✕✓→←▲▼↕]/.test(m) ? m : ''); if (t !== n.nodeValue && t.trim()) n.nodeValue = t; } } }
showSuccessToast_ = (old => function (m, bad) { old(m, bad); const e = nb$('globalSuccessToast'); e.textContent = m; })(showSuccessToast_);

/* ---- Back: to the screen you came from, at the same place. The Android button and the browser's Back follow the same rules. ---- */
const BK = { st: [], cur: null, root: false, off: false, n: 0, wait: false };
function bkLoc() { return { key: [NB.m, NB.m === 'pack' ? (NB.fin ? 'fin' : PK ? PK.key : '') : '', NB.m === 'ships' && nbPhone() ? NB.sel : '', NB.m === 'set' ? NB.set : ''].join('|'), m: NB.m, y: window.scrollY, pk: PK, set: { sel: NB.sel, stage: NB.stage, more: NB.more, set: NB.set, fin: NB.fin } }; }
function bkOpen() { return NB_POPS.concat('nbSheet').map(nb$).filter(p => p && isVisibleModal_(p)).sort((a, b) => (parseInt(getComputedStyle(b).zIndex, 10) || 0) - (parseInt(getComputedStyle(a).zIndex, 10) || 0)); }
function bkSync() {
  if (BK.off || !currentUser) return; const l = bkLoc(), c = BK.cur, top = BK.st[BK.st.length - 1];
  if (!c) BK.st = []; else if (BK.root) BK.st = l.m === 'home' ? [] : [BK.st[0] || (c.m === 'home' ? c : { key: 'home', m: 'home', y: 0, set: {} })];
  else if (l.key !== c.key) { if (top && top.key === l.key) BK.st.pop(); else { BK.st.push(c); if (BK.st.length > 30) BK.st.splice(1, 1); } }
  BK.root = false; BK.cur = l; bkHist();
}
function bkSoon() { setTimeout(bkSync, 0); }
document.addEventListener('click', e => { if (BK.cur && !BK.off && bkLoc().key === BK.cur.key) BK.cur = bkLoc(); BK.root = !!(e.target.closest && e.target.closest('#nbNav [data-m]')); bkSoon(); }, true);
let BK_WEB = /^https?:$/.test(location.protocol) && !window.ShipmentApp && location.hostname !== 'appassets.androidplatform.net' && !(typeof google !== 'undefined' && google.script && google.script.host);
/** Inside Portals all open apps share one browser history. Going back in it by ourselves could take a step of another app, so there it is only added to. */
const BK_IN = window.top !== window;
const bkDeep = () => BK.st.length + bkOpen().length;
function bkHist() {
  if (!BK_WEB || BK.wait || BK.off) return; const d = bkDeep();
  try { if (d < BK.n && BK_IN) BK.n = d; if (d < BK.n) { const by = d - BK.n; BK.n = d; BK.wait = true; history.go(by); setTimeout(() => { if (BK.wait) { BK.wait = false; bkHist(); } }, 500); } while (BK.n < d) { BK.n++; history.pushState({ bk: BK.n }, ''); } } catch (e) { BK_WEB = false; }
}
if (BK_WEB) {
  BK.n = (!BK_IN && history.state && history.state.bk) || 0; try { history.scrollRestoration = 'manual'; } catch (e) { /* older browsers */ }
  window.addEventListener('popstate', e => { if (BK_IN) { window.appBack(); BK.n = bkDeep(); return; } if (BK.wait) { BK.wait = false; bkHist(); return; } const n = (e.state && e.state.bk) || 0; let k = 0; if (n > BK.n) { BK.wait = true; history.go(BK.n - n); return; } BK.n = n; while (bkDeep() > n && k++ < 32) if (!window.appBack()) break; bkSoon(); });
}
window.appBack = function () {
  const pop = bkOpen()[0];
  if (pop) { if (pop.id === 'nbSheet') nbSheetShut(); else { const m = ESCAPE_CLOSABLE_MODALS_.find(x => x.id === pop.id), f = { poBalancePopup: closePoBalancePopup_, grnDnPopup: closeGrnDnPopup_, podCheckListModal: closePodCheckList_, dispatchModal: closeDispatchModal_, shortModal: closeShortModal_, skuFormModal: closeSkuFormModal_ }[pop.id]; (m ? m.close : f)(); } bkSoon(); return 'handled'; }
  if (!currentUser) return ''; if (document.body.classList.contains('nbfind') && !NB.q) { document.body.classList.remove('nbfind'); return 'handled'; } if (NB.q) { nb$('nbFind').value = ''; nbSearch(''); document.body.classList.remove('nbfind'); return 'handled'; }
  let p = BK.st.pop(); if (!p) { if (NB.m === 'home') return ''; p = { m: 'home', y: 0, set: {} }; }
  BK.off = true; try { PK = p.pk && p.pk !== PK && savedShipments.some(s => p.pk.po && String(s.poNumber) === p.pk.po) ? null : p.pk || null; nbGo(p.m, Object.assign({ sel: '', fin: null }, p.set)); } finally { BK.off = false; }
  BK.cur = bkLoc(); BK.cur.y = p.y; window.scrollTo(0, p.y); setTimeout(() => { if (BK.cur.y === p.y) window.scrollTo(0, p.y); }, 80); bkSoon(); return 'handled';
};
/* ---- A reload stays on the same screen (this browser tab only; opened anew it starts on Home). ---- */
const NB_AT = 'sm_at', NB_KEEP = ['sel', 'stage', 'more', 'set', 'dnView', 'dnTable'];
window.addEventListener('pagehide', () => {
  if (!currentUser) return; const set = {}; NB_KEEP.forEach(k => { set[k] = NB[k]; });
  try { sessionStorage.setItem(NB_AT, JSON.stringify({ u: currentUser.name, m: NB.m, set, y: window.scrollY, po: NB.m === 'pack' && !NB.fin && PK ? { p: PK.p, po: PK.po, free: !!PK.free } : null, st: BK.st.map(x => ({ key: x.key, m: x.m, y: x.y, set: Object.assign({}, x.set, { fin: null }) })) })); } catch (e) { /* no storage: it starts on Home */ }
});
function nbWasOn() {
  let w = null; try { w = JSON.parse(sessionStorage.getItem(NB_AT) || 'null'); sessionStorage.removeItem(NB_AT); } catch (e) { return; }
  if (!w || w.u !== currentUser.name || w.m === 'home' || !(w.m in NB_TAB) || !nbCan(w.m)) return;
  nbGo(w.m, w.set); BK.st = Array.isArray(w.st) ? w.st : []; BK.cur = bkLoc(); NB.again = w.po; nbPackAgain();
  // The same place in the list, once it is long enough again (not when the page was moved meanwhile).
  let end = Date.now() + 8000; const stop = () => { end = 0; }; if (!w.y || w.po) return; ['wheel', 'touchstart', 'mousedown', 'keydown'].forEach(n => window.addEventListener(n, stop, { once: true, passive: true }));
  (function go1() { if (Date.now() > end) return; if (document.documentElement.scrollHeight - window.innerHeight >= w.y - 2) window.scrollTo(0, w.y); else setTimeout(go1, 100); })();
}
/** The order that was being packed opens again when the orders and the items are loaded. Its boxes are in the draft on this device. */
function nbPackAgain() {
  const a = NB.again; if (!a) return; if (NB.m !== 'pack' || PK || NB.fin || !currentUser) { NB.again = null; return; }
  if (!(skuData || []).length) { setTimeout(nbPackAgain, 300); return; }
  if (a.free) { NB.again = null; nbPackFree(); } else if (NB.pos[a.p]) { NB.again = null; nbPackOpen(a.p, a.po); }
}
if (currentUser) { nbDraftLoad(); nbGo('home'); loadShipments(''); nbWasOn(); } // the login was already restored before these lines ran
/* ======================= end of the simpler Shipment Manager ======================= */
