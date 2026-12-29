// Presses the blocks in a real browser, with the real pages of all apps.   node apps/portals/test/browser.mjs [folder for pictures]
// First make the pages (npm run build:… and page:…). Not part of `npm run test:portals`: it needs playwright.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { HOST, world } from './world.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright'), dir = process.argv[2], w = await world(), done = m => console.log('ok  ' + m), b = await chromium.launch();
const TYPE = { html: 'text/html; charset=utf-8', png: 'image/png', webmanifest: 'application/manifest+json' };
async function context(o) {
  const c = await b.newContext(o); await c.route('**/*', async r => {
    const q = r.request(), u = new URL(q.url()), app = /^(\w+)\.travalate\.workers\.dev$/.exec(u.hostname); if (!app) return r.abort();
    const f = new URL(`../../${app[1]}/public${u.pathname === '/' ? '/index.html' : u.pathname}`, import.meta.url); if (q.method() === 'GET' && existsSync(f)) return r.fulfill({ body: readFileSync(f), contentType: TYPE[f.pathname.split('.').pop()] || 'text/plain' });
    const cookies = (await c.cookies(u.origin)).map(x => x.name + '=' + x.value).join('; '), a = await w.http(q.url(), { method: q.method(), headers: { ...(q.method() === 'POST' ? { Origin: u.origin } : {}), Cookie: cookies }, ...(q.postData() ? { body: q.postData() } : {}) });
    const to = a.headers.get('Location'); if (to && !/^https:\/\/script/.test(to)) return r.fulfill({ contentType: 'text/html', body: `<script>location.replace(${JSON.stringify(to)})</script>` }); // the test tool cannot answer with a redirect to another address
    const set = /^(__Host-portals)=(\w*)/.exec(a.headers.get('Set-Cookie') || ''); if (set) await c.addCookies([{ name: set[1], value: set[2] || 'x', url: u.origin, httpOnly: true, secure: true, sameSite: 'Lax' }]);
    return r.fulfill({ status: a.status, contentType: a.headers.get('Content-Type') || 'text/plain', body: Buffer.from(await a.arrayBuffer()) });
  }); return c;
}
const desk = await context({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 }), p = await desk.newPage(), wrong = []; p.on('pageerror', e => wrong.push(e.message));
const pic = (page, name) => dir && page.screenshot({ path: `${dir}/${name}.png` }), order = () => p.$$eval('.bk', l => l.map(x => x.dataset.id));
await p.goto(HOST('portals') + '/'); await p.waitForSelector('text=Set up Portals'); await pic(p, '1-first-time');
await p.fill('[name=email]', 'pramil@x.test'); await p.fill('[name=tb]', 'book-pass'); await p.fill('[name=pw]', 'secret-1'); await p.click('.b1'); await p.waitForSelector('.bk'); await p.waitForTimeout(200); await pic(p, '2-blocks'); done('signing in shows the blocks');
// Moving
const was = await order(), box = async i => (await p.$$('.bk'))[i].boundingBox(), a0 = await box(0), a2 = await box(2);
await p.mouse.move(a0.x + 80, a0.y + 90); await p.mouse.down(); for (let i = 1; i <= 12; i++) await p.mouse.move(a0.x + 80 + (a2.x - a0.x) * i / 12, a0.y + 90 + 10 * i / 12); await p.waitForTimeout(250); await pic(p, '3-moving'); await p.mouse.up(); await p.waitForTimeout(900);
const now = await order(); assert.deepEqual(now, [was[1], was[2], was[0], ...was.slice(3)]); assert.equal(desk.pages().length, 1); await p.reload(); await p.waitForSelector('.bk'); assert.deepEqual(await order(), now);
await p.focus(`[data-id=${now[0]}] .mv`); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(800); assert.deepEqual((await order()).slice(0, 2), [now[1], now[0]]); done('a block moves with the mouse and the keys, does not open by it, and stays there after a reload');
// People
await p.click('#tPeople'); await p.waitForSelector('[data-s]'); await pic(p, '4-people'); assert.equal(await p.locator('#sug .n b', { hasText: 'Imran' }).count(), 0); await p.click('#more'); assert.equal(await p.locator('#sug .n b', { hasText: 'Imran' }).count(), 1);
await p.locator('#sug .row', { hasText: 'Asha Verma' }).locator('button').click(); await p.waitForSelector('dialog[open] [name=user]'); assert.equal(await p.inputValue('[name=user]'), 'asha'); assert.equal(await p.inputValue('[name="a:inventory"]'), 'Asha'); await p.selectOption('[name="a:cashbook"]', ''); await pic(p, '5-new-login');
const pw = await p.inputValue('[name=pw]'); await p.click('dialog .b1'); await p.waitForSelector('text=Give this to Asha Verma'); await p.click('dialog .b2'); await p.waitForTimeout(300); await pic(p, '6-people-after'); done('a login is made from a suggestion, with the matching logins chosen');
// Every block, in a new tab
async function press(c, page, app) { const [t] = await Promise.all([c.waitForEvent('page'), page.click(`.bk[data-id=${app}] a`)]); t.on('pageerror', e => wrong.push(app + ': ' + e.message)); await t.waitForURL(HOST(app) + '/', { timeout: 15000 }); return t; }
const shown = (t, s) => t.locator(s).first().isVisible().catch(() => false);
const login = { travalbook: '#loginForm, #loginEmail', inventory: '#loginPage', shipment: '#loginPage', planner: '#loginView, input[type=password]', production: '#lpin', attendance: '#empId', cashbook: '#vLogin' };
await p.click('#tApps'); const tabs = []; for (const app of Object.keys(login)) tabs.push([app, await press(desk, p, app)]); await p.waitForTimeout(3500); // all open next to each other, as people work
for (const [app, t] of tabs) {
  await pic(t, 'app-' + app); assert.equal(await shown(t, login[app]), false, app + ' still asks for a login'); if (app !== 'inventory') continue;
  assert.match(await t.textContent('#topbarUser'), /Pramil \(Admin\)/); await t.reload(); await t.waitForTimeout(1200); assert.equal(await shown(t, '#loginPage'), false); await t.evaluate(() => doLogout()); assert.equal(await shown(t, '#loginPage'), true); await t.reload(); await t.waitForTimeout(1200); assert.equal(await shown(t, '#loginPage'), true);
} done('all seven apps open in a new tab, already signed in');
// Asha on a phone
const phone = await context({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }), q = await phone.newPage(); q.on('pageerror', e => wrong.push(e.message));
await q.goto(HOST('portals') + '/'); await q.waitForSelector('[name=user]'); await pic(q, '7-phone-sign-in'); await q.fill('[name=user]', 'asha'); await q.fill('[name=pw]', pw); await q.click('.b1'); await q.waitForSelector('.bk'); await q.waitForTimeout(200); await pic(q, '8-phone-blocks'); assert.equal(await q.locator('.bk').count(), 6); assert.equal(await q.locator('#tPeople').isVisible(), false); assert.equal(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
const s = await phone.newCDPSession(q), ids = () => q.$$eval('.bk', l => l.map(x => x.dataset.id)), before = await ids(), h = await (await q.$$('.mv'))[0].boundingBox(), to = await (await q.$$('.bk'))[3].boundingBox(), touch = (type, x, y) => s.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
await touch('touchStart', h.x + 20, h.y + 20); for (let i = 1; i <= 10; i++) await touch('touchMove', h.x + 20 + (to.x + to.width - 30 - h.x - 20) * i / 10, h.y + 20 + (to.y + 25 - h.y - 20) * i / 10); await touch('touchEnd'); await q.waitForTimeout(700); assert.equal((await ids())[3], before[0]); assert.equal(phone.pages().length, 1);
const t = await press(phone, q, 'shipment'); await t.waitForTimeout(2500); await pic(t, '9-phone-shipment'); assert.equal(await shown(t, '#loginPage'), false); done('on a phone too: moving with a finger, opening, only her own apps');
await q.bringToFront(); await q.click('#tOut'); await q.click('dialog .b1'); await q.waitForSelector('text=Sign in once'); done('signing out');
console.log(wrong.length ? 'page errors:\n' + [...new Set(wrong)].join('\n') : 'no errors in any page'); for (const c of [desk, phone]) await c.unrouteAll({ behavior: 'ignoreErrors' }); await b.close(); await w.stop();
