// What a page may do when Portals shows it in a frame: the browser's own answer, with the real list from the page.   node apps/portals/test/caps.mjs   (needs playwright)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright'), done = m => console.log('ok  ' + m), APP = 'https://shipment.travalate.workers.dev', TOP = 'https://portals.travalate.workers.dev';
const list = [.../i\.allow = \[([^\]]+)\]/.exec(readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'))[1].matchAll(/'([\w-]+)'/g)].map(m => m[1]), allow = list.map(p => p + ' ' + APP).join('; ');
const b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }), c = await b.newContext({ geolocation: { latitude: 28, longitude: 77 }, permissions: ['geolocation', 'clipboard-read', 'clipboard-write'] });
await c.route('**/*', r => { const u = new URL(r.request().url()); return r.fulfill({ contentType: 'text/html', body: u.pathname === '/go' ? `<script>location.replace('${APP}/')</script>` : u.origin === TOP ? `<iframe allow="${allow}" src="/go"></iframe>` : '<button>x</button>' }); });
const p = await c.newPage(); p.on('dialog', d => d.accept('typed')); await p.goto(TOP + '/'); const f = await (await p.waitForSelector('iframe')).contentFrame(); await f.waitForURL(APP + '/'); await f.click('button');
assert.deepEqual(await f.evaluate(names => names.filter(n => document.featurePolicy.features().includes(n) && !document.featurePolicy.allowsFeature(n)), list), []);
for (const n of ['loopback-network', 'local-network-access']) if (await f.evaluate(x => document.featurePolicy.features().includes(x), n)) assert.equal(await f.evaluate(x => document.featurePolicy.allowsFeature(x), n), true); done('this computer\'s own addresses (QZ Tray)');
assert.equal(await f.evaluate(() => new Promise((ok, no) => navigator.geolocation.getCurrentPosition(x => ok(x.coords.latitude), e => no(new Error(e.message))))), 28); done('the place');
assert.equal(await f.evaluate(() => navigator.mediaDevices.getUserMedia({ video: true, audio: true }).then(s => s.getTracks().length)), 2); done('camera and microphone');
assert.equal(await f.evaluate(() => navigator.clipboard.writeText('q').then(() => navigator.clipboard.readText())), 'q'); done('copy and paste');
assert.deepEqual(await f.evaluate(() => [confirm('?'), prompt('?')]), [true, 'typed']); done('questions with OK and Cancel');
const [d] = await Promise.all([p.waitForEvent('download'), f.evaluate(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['x'])); a.download = 'x.txt'; a.click(); })]); assert.equal(d.suggestedFilename(), 'x.txt'); done('saving a file');
const [w] = await Promise.all([c.waitForEvent('page'), f.evaluate(() => { window.printed = window.open('', '_blank'); })]); assert.ok(w); done('opening a window (printing, WhatsApp)'); await b.close();
