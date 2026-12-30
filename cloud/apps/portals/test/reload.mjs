// A reload stays on the same page, in every app: opens each app in a real browser, goes to another page, reloads.   node apps/portals/test/reload.mjs
// First make the pages (npm run build:… and page:…). Not part of `npm run test:portals`: it needs playwright.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { HOST, world } from './world.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright'), w = await world(), b = await chromium.launch(), wrong = [], done = m => console.log('ok  ' + m);
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript', png: 'image/png' }, P = w.visitor(); await P.ok('owner', 'pramil@x.test', 'book-pass', 'pramil', 'secret-1');
async function open(app, keep) {
  const c = await b.newContext({ viewport: { width: 1280, height: 860 } }), at = HOST(app) + '/';
  await c.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()); if (u.origin !== HOST(app)) return r.abort(); if (u.pathname === '/keep') return r.fulfill({ contentType: 'text/html', body: '' });
    const f = new URL(`../../${app}/public${u.pathname === '/' ? '/index.html' : u.pathname}`, import.meta.url); if (q.method() === 'GET' && existsSync(f)) return r.fulfill({ body: readFileSync(f), contentType: TYPE[f.pathname.split('.').pop()] || 'text/plain' });
    const a = await w.http(q.url(), { method: q.method(), headers: { ...(q.method() === 'POST' ? { Origin: u.origin } : {}), Cookie: app === 'portals' ? P.cookie : '' }, ...(q.postData() ? { body: q.postData() } : {}) });
    return r.fulfill({ status: a.status, contentType: a.headers.get('Content-Type') || 'text/plain', body: Buffer.from(await a.arrayBuffer()) });
  });
  const p = await c.newPage(); p.on('pageerror', e => wrong.push(app + ': ' + e.message)); await p.goto(at + 'keep');
  await p.evaluate(k => { for (const [s, o] of [[localStorage, k.local], [sessionStorage, k.tab]]) for (const [n, v] of Object.entries(o || {})) if (v !== null) s.setItem(n, v); }, keep); await p.goto(at); await p.waitForTimeout(2500); return p;
}
/** act: where to go. see: read in the page before and after the reload; must be the same, and `want` when given. */
async function stays(p, name, act, see, want) {
  if (act) await p.evaluate(act); await p.waitForTimeout(700); const was = await p.evaluate(see); if (want !== undefined) assert.deepEqual(was, want, name + ' before the reload');
  await p.reload(); await p.waitForTimeout(2500); assert.deepEqual(await p.evaluate(see), was, name); done(name + ': ' + JSON.stringify(was));
}
const keep = async app => { const { local, tab } = await P.open(app); return { local, tab }; }; let p;

p = await open('portals', {}); await stays(p, 'Portals, People', "document.getElementById('tPeople').click()", "document.querySelector('#main h1').textContent", 'People'); await stays(p, 'Portals, My apps', "document.getElementById('tApps').click()", "document.querySelector('#main h1').textContent.slice(0, 5)", 'Hello');

p = await open('control', await keep('control')); for (const t of ['Ads', 'Profit', 'Sales', 'POs', 'Settings', 'Today']) await stays(p, 'Control Room, ' + t, `[...document.querySelectorAll('#nav button')].find(b => b.textContent === '${t}').click()`, "document.querySelector('#nav [aria-current]').textContent", t);

p = await open('cashbook', await keep('cashbook')); const cb = "[S.tab, S.month]"; for (const t of ['reports', 'requests', 'settings', 'book']) await stays(p, 'Cash Book, ' + t, `switchTab('${t}')`, 'S.tab', t); await stays(p, 'Cash Book, last month', 'shiftMonth(-1)', cb);
await p.evaluate("switchTab('reports')"); await p.evaluate('doLogout()'); await p.reload(); await p.waitForTimeout(1500); assert.equal(await p.evaluate("$('vLogin').classList.contains('hidden')"), false); assert.equal(await p.evaluate("sessionStorage.getItem('cb_at')"), null); done('Cash Book: signed out stays signed out');

p = await open('travalbook', await keep('travalbook')); for (const v of ['table', 'feed', 'chats', 'sop', 'home']) await stays(p, 'TravalBook, ' + v, `switchView('${v}')`, 'currentView', v);
await stays(p, 'TravalBook, PO tracker', "switchView('feed'); poTab(true)", "[currentView, document.querySelector('.nfeed').classList.contains('po-on')]", ['feed', true]); await stays(p, 'TravalBook, SOP of yesterday', "switchView('sop'); document.querySelector('[data-s=prev]').click()", '[currentView, !!SOP.day]', ['sop', true]);
await stays(p, 'TravalBook, a chat', "switchView('chats'); openConv(dmIdWith('emp-asha'))", "[currentView, CH.open, !!document.querySelector('#chatPane .chat-pane-head')]"); await stays(p, 'TravalBook, Settings', "openAdmin('departments')", "[adminTab, document.getElementById('adminOverlay').classList.contains('show')]", ['departments', true]);

p = await open('shipment', await keep('shipment')); const sm = "[NB.m, [...document.querySelectorAll('#nbMain > section')].filter(x => !x.hidden).map(x => x.id).join()]"; for (const m of ['pack', 'ships', 'dn', 'stock', 'set', 'home']) await stays(p, 'Shipment, ' + m, `nbGo('${m}')`, sm, [m, 'nb-' + m]); await stays(p, 'Shipment, Settings, Warehouses', "nbGo('set', { set: 'Warehouses' })", '[NB.m, NB.set]', ['set', 'Warehouses']);
await stays(p, 'Shipment, packing an Amazon order', "nbPackFree()", '[NB.m, PK && PK.key]', ['pack', 'amazon']); await p.evaluate('window.appBack(); window.appBack()'); assert.equal(await p.evaluate('NB.m'), 'set'); done('Shipment: Back works after a reload');

p = await open('inventory', await keep('inventory')); const inv = "[...document.querySelectorAll('[id^=tab-][id$=-content]')].filter(x => !x.classList.contains('hidden')).map(x => x.id).join()"; for (const t of ['snapshot', 'entry', 'addsku', 'reports', 'myentries', 'editany', 'admin', 'dashboard']) await stays(p, 'Inventory from Portals, ' + t, `showTab('${t}')`, inv, `tab-${t}-content`);
p = await open('inventory', {}); const signIn = (n, pin) => p.evaluate(([n, pin]) => { document.getElementById('loginEmpSelect').value = n; document.getElementById('loginPin').value = pin; doLogin(); }, [n, pin]), out = "document.getElementById('appShell').classList.contains('hidden')";
await signIn('Asha', '7788'); await p.waitForTimeout(1500); await stays(p, 'Inventory with a PIN, reports', "showTab('reports')", `[${inv}, currentUser && currentUser.name, ${out}]`, ['tab-reports-content', 'Asha', false]);
await p.evaluate('performIdleLogout()'); await p.reload(); await p.waitForTimeout(1500); assert.equal(await p.evaluate(out), true); assert.deepEqual(await p.evaluate("[sessionStorage.getItem('ti_stay'), sessionStorage.getItem('ti_tab')]"), [null, null]); done('Inventory: logged out for being idle stays logged out');
await signIn('Asha', '7788'); await p.waitForTimeout(1500); await p.goto(HOST('inventory') + '/keep'); await p.evaluate(() => { const x = JSON.parse(sessionStorage.getItem('ti_stay')); x.at -= 61000; sessionStorage.setItem('ti_stay', JSON.stringify(x)); }); await p.goto(HOST('inventory') + '/'); await p.waitForTimeout(1500); assert.equal(await p.evaluate(out), true); done('Inventory: a tab brought back later asks for the PIN');
await p.evaluate(() => sessionStorage.setItem('ti_stay', JSON.stringify({ name: 'Asha', isAdmin: true, pin: '0000', at: Date.now() }))); await p.reload(); await p.waitForTimeout(2000); assert.equal(await p.evaluate(out), true); done('Inventory: a PIN that is no longer right is signed out');

// The Planner opens only when its Sheet has all its tabs
{ const src = readFileSync(new URL('../../../../blinkit-planner-app/Planner.gs', import.meta.url), 'utf8'), head = n => new Function('return ' + new RegExp('const ' + n + ' = (\\[[^]*?\\]);\\n').exec(src)[1])();
  const tabs = { 'Planner Settings': [['Setting', 'Value', 'Note'], ...head('DEFAULT_SETTINGS')], 'Planner SKUs': [head('SKU_HEAD')], 'RO Log': [head('LOG_HEAD')], 'Planner Snapshot': [head('SNAP_HEAD')], 'Planner Users': [head('USER_HEAD'), ['pramil', 'Pramil', '9999', 'Super Admin', 'Yes']] };
  for (const [step, x] of [['start', {}], ...Object.entries(tabs).map(([sheet, rows]) => ['rows', { sheet, from: 0, rows }])]) { const j = await (await w.http(HOST('planner') + '/import/' + step, { method: 'POST', headers: { 'X-Secret': 'i'.repeat(32) }, body: JSON.stringify(x) })).json(); assert.ok(j.ok, j.error); } }
p = await open('planner', await keep('planner')); const pl = "document.body.getAttribute('data-nv')"; for (const m of ['plan', 'orders', 'stock', 'settings', 'today']) { if (m === 'settings') await p.click('#nvSet'); else await p.click(`#nav [data-m=${m}]`); await stays(p, 'Planner, ' + m, '', pl, m); }
p = await open('production', await keep('production')); for (const v of ['store', 'dash']) await stays(p, 'Production, ' + v, `go('${v}')`, 'S.view', v);
// (the made-up Attendance has no records, so this checks the screen, not its figures)
p = await open('attendance', await keep('attendance')); for (const h of ['a:today', 'month', 'a:payroll', 'live', 'home']) { await p.evaluate(k => window.dgo(k), h); await stays(p, 'Attendance, ' + h, '', "[S.tab === 'admin' ? 'a:' + S.admin.tab : S.tab, location.hash]"); }
// The PO App runs on Google: here its own page with a made-up server behind it
{ const c = await b.newContext(), html = readFileSync(new URL('../../../../po-app/Index.html', import.meta.url), 'utf8').replace(/<\?!?=[^]*?\?>/g, "''"), data = { vendors: [], contacts: [], recent: [], nextPoNumber: 'PO1', today: '2026-12-30', taxPct: 5, comments: '' };
  await c.route('**/*', r => (new URL(r.request().url()).hostname === 'po.test' ? r.fulfill({ contentType: 'text/html', body: `<script>window.google = { script: { run: (function mk(ok) { return new Proxy({}, { get: (_, fn) => fn === 'withSuccessHandler' ? h => mk(h) : /^with/.test(fn) ? () => mk(ok) : () => setTimeout(() => ok && ok(fn === 'getInitData' ? ${JSON.stringify(data)} : false), 50) }); })() } };</script>` + html }) : r.abort()));
  p = await c.newPage(); p.on('pageerror', e => wrong.push('po: ' + e.message)); await p.goto('https://po.test/'); await p.waitForTimeout(500);
  for (const t of ['vendors', 'hist', 'new']) await stays(p, 'PO App, ' + t, `document.querySelector('.tabs button[data-tab=${t}]').click()`, "[...document.querySelectorAll('[id^=view-]')].filter(x => !x.classList.contains('hidden')).map(x => x.id).join()", 'view-' + t); }
console.log(wrong.length ? 'PAGE ERRORS\n' + [...new Set(wrong)].join('\n') : 'no errors in any page'); await b.close(); await w.stop(); if (wrong.length) process.exit(1);
