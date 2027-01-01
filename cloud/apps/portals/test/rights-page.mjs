// Permissions in a real browser: the screen in Portals, and what each app then leaves out.   node apps/portals/test/rights-page.mjs [folder for pictures]
// First make the pages (npm run build:… and page:…). Not part of `npm run test:portals`: it needs playwright.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { HOST, world } from './world.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright'), dir = process.argv[2], w = await world(), b = await chromium.launch(), wrong = [], done = m => console.log('ok  ' + m);
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript', png: 'image/png' }, P = w.visitor(), A = w.visitor(); await P.ok('owner', 'pramil@x.test', 'book-pass', 'pramil', 'secret-1');
// The Planner and Attendance open only when their Sheet has all its tabs
const src = f => readFileSync(new URL('../../../../' + f, import.meta.url), 'utf8'), head = (t, n) => new Function('return ' + new RegExp('const ' + n + ' = (\\[[^]*?\\]);\\n').exec(t)[1])(), PL = src('blinkit-planner-app/Planner.gs'), AT = src('attendance-app/Code.gs');
const more = { planner: { 'Planner Settings': [['Setting', 'Value', 'Note'], ...head(PL, 'DEFAULT_SETTINGS')], 'Planner SKUs': [head(PL, 'SKU_HEAD')], 'RO Log': [head(PL, 'LOG_HEAD')], 'Planner Snapshot': [head(PL, 'SNAP_HEAD')] }, attendance: Object.fromEntries([['Attendance', 'ATT'], ['Holidays', 'HOLIDAY'], ['Requests', 'REQ']].map(([n, h]) => [n, [head(AT, h + '_HEADERS')]])) };
for (const [app, t] of Object.entries(more)) for (const [sheet, rows] of Object.entries(t)) { const j = await (await w.http(HOST(app) + '/import/rows', { method: 'POST', headers: { 'X-Secret': 'i'.repeat(32) }, body: JSON.stringify({ sheet, from: 0, rows }) })).json(); assert.ok(j.ok, j.error); }
const L = await P.ok('logins'), of = n => Object.fromEntries(Object.entries(L.suggestions.find(s => s.name === n).logins).map(([a, l]) => [a, l[0].id])), a = (await P.ok('savePerson', { name: 'Asha Verma', user: 'asha', password: 'asha-pass', access: { ...of('Asha Verma'), control: '1' } })).people.find(p => p.user === 'asha'); await A.ok('login', 'asha', 'asha-pass');
async function open(app, keep, v = P, size = { width: 1280, height: 900 }) {
  const c = await b.newContext({ viewport: size, deviceScaleFactor: dir ? 2 : 1 }), at = HOST(app) + '/';
  await c.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()); if (u.origin !== HOST(app)) return r.abort(); if (u.pathname === '/keep') return r.fulfill({ contentType: 'text/html', body: '' });
    const f = new URL(`../../${app}/public${u.pathname === '/' ? '/index.html' : u.pathname}`, import.meta.url); if (q.method() === 'GET' && existsSync(f)) return r.fulfill({ body: readFileSync(f), contentType: TYPE[f.pathname.split('.').pop()] || 'text/plain' });
    const x = await w.http(q.url(), { method: q.method(), headers: { ...(q.method() === 'POST' ? { Origin: u.origin } : {}), Cookie: app === 'portals' ? v.cookie : '', ...(q.headers().authorization ? { Authorization: q.headers().authorization } : {}) }, ...(q.postData() ? { body: q.postData() } : {}) }), h = x.headers.get('X-Rights');
    return r.fulfill({ status: x.status, headers: { 'Content-Type': x.headers.get('Content-Type') || 'text/plain', ...(h ? { 'X-Rights': h } : {}) }, body: Buffer.from(await x.arrayBuffer()) }).catch(() => {});
  });
  const p = await c.newPage(); p.on('pageerror', e => wrong.push(app + ': ' + e.message)); await p.goto(at + 'keep');
  await p.evaluate(k => { for (const [s, o] of [[localStorage, k.local], [sessionStorage, k.tab]]) for (const [n, x] of Object.entries(o || {})) if (x !== null) s.setItem(n, x); }, keep || {}); await p.goto(at); await p.waitForTimeout(2500); return p;
}
const pic = (p, n, o) => dir && p.screenshot({ path: `${dir}/${n}.png`, ...o });
/** Every button, tab and link that can be seen now. */
const sees = p => p.evaluate(() => [...new Set([...document.querySelectorAll('button,[role=tab],nav a,[onclick]')].filter(e => e.checkVisibility() && e.getBoundingClientRect().width).map(e => (e.innerText || e.title || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 40)).filter(Boolean))]);
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null, want = x => !ONLY || ONLY.includes(x);

if (want('portals')) {
  const p = await open('portals'); await p.click('#tPeople'); await p.click(`[data-perm="${a.id}"]`); await p.waitForSelector('#papps .pa'); await pic(p, 'permissions-1');
  assert.equal(await p.locator('.pa').count(), 8); assert.equal(await p.innerText('#psave span'), 'No changes'); assert.equal(await p.isDisabled('#pgo'), true);
  await p.click('[data-job=pack]'); await p.waitForSelector('.pr.new'); await pic(p, 'permissions-2-job'); assert.match(await p.innerText('#psave span'), /Changed:.*Shipment/); assert.doesNotMatch(await p.innerText('#psave span'), /Cash Book/);
  await p.locator('#pa_shipment').scrollIntoViewIfNeeded(); if (dir) await p.locator('#pa_shipment').screenshot({ path: dir + '/permissions-3-shipment.png' });
  await p.click('[name="production.payroll"][value="1"]'); assert.ok(await p.locator('[data-act="production payroll.pay"]').isVisible()); await p.keyboard.press('ArrowLeft'); assert.equal(await p.locator('[data-act="production payroll.pay"]').count(), 0); // None again, by the keys
  await p.click('[data-all="cashbook 2"]'); assert.equal(await p.locator('#pa_cashbook .px input:checked').count(), await p.locator('#pa_cashbook .px input').count()); await p.click('[data-all="cashbook 1"]');
  await p.fill('#pq', 'debit'); assert.ok(await p.locator('.pa').count() < 4); assert.equal(await p.evaluate(() => document.activeElement.id), 'pq'); await p.fill('#pq', '');
  await p.click('#pback'); await p.waitForSelector('dialog[open]'); await p.click('dialog .b2'); await p.click('#pgo'); await p.waitForFunction(() => /^Saved/.test(document.getElementById('say').textContent)); assert.equal(await p.innerText('#psave span'), 'No changes'); assert.equal(await p.isDisabled('#pgo'), true);
  await p.reload(); await p.waitForSelector('#papps .pa'); assert.equal(await p.isChecked('[name="shipment.pack"][value="2"]'), true); await p.click('#tApps'); await p.waitForSelector('.bk'); done('the screen: a job fills it in, search, all at once, saved, the same after a reload');
  await p.context().close(); const m = await open('portals', { tab: { prt_tab: 'tPeople', prt_perm: a.id } }, P, { width: 390, height: 844 }); await m.waitForSelector('.pa'); assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'too wide for a phone'); await m.locator('#pa_shipment').evaluate(e => e.scrollIntoView()); await pic(m, 'permissions-4-phone'); await m.context().close();
}
const SET = {
  inventory: { stock: 1, fav: 2 }, shipment: { ships: 1, 'ships.pod': 1, dn: 1 }, planner: { today: 1, orders: 1 }, production: { dash: 1, cutting: 1, payroll: 1 },
  attendance: { today: 1, adv: 1 }, travalbook: { tasks: 1, feed: 2 }, cashbook: { book: 1, reports: 1 }, control: { pos: 1, stock: 1 },
};
await Promise.all(Object.entries(SET).filter(x => want(x[0])).map(async ([app, r]) => {
  await P.ok('saveRights', a.id, { [app]: { r: Object.fromEntries((await P.ok('rights', a.id)).cats.find(c => c.id === app).parts.flatMap(p => [[p.id, 2], [p.id, p.lv.includes('e') ? 2 : 1], ...p.acts.map(t => [p.id + '.' + t[0], 1])])) } });
  const keep = await A.open(app), p = await open(app, keep), all = await sees(p); await pic(p, app + '-all'); const x = await P.ok('saveRights', a.id, { [app]: { r } }); assert.deepEqual(x.failed, []);
  await p.evaluate(() => sessionStorage.removeItem('tv_rights_at')); await p.reload(); await p.waitForTimeout(4500); const few = await sees(p); await pic(p, app + '-few'); console.log('\n' + app, JSON.stringify(r), '\n  gone: ' + all.filter(y => !few.includes(y)).join(' | '), '\n  left: ' + few.join(' | ')); await p.context().close();
}));
assert.deepEqual(wrong, []); await b.close(); await w.stop();
