// Makes apps/<app>/public/index.html from the app's own page: the same page, only its connection block is swapped.
//   node tools/build-page.mjs travalbook ../daily-task-app/Index.html
// A page that only knows Apps Script (no connection block) gets the block in front of its first script.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const [app, src] = process.argv.slice(2), root = new URL('../', import.meta.url), html = readFileSync(src, 'utf8');
const eol = html.includes('\r\n') ? '\r\n' : '\n', at = f => readFileSync(new URL(f, root), 'utf8');
const block = at('tools/connector.js').replace('/*APP*/', () => at(`apps/${app}/page-app.js`).trim()).replace(/\r?\n/g, eol);
const from = html.indexOf('/* ══ Android app: stand-in for google.script.run ══'), endMark = ['window.google = { script: { run: runner(null, null) } };', '})();', ''].join(eol);
let out;
if (from >= 0) {
  const to = html.indexOf(endMark, from);
  if (to < 0) throw new Error('The end of the connection block was not found in ' + src);
  out = html.slice(0, from) + block + html.slice(to + endMark.length);
} else {
  const s = html.search(/<script(?![^>]*src=)/i);
  if (s < 0) throw new Error('No script found in ' + src);
  out = html.slice(0, s) + '<script>' + eol + block + '</script>' + eol + html.slice(s);
}
// page-extra.js goes in just before the app starts. Functions it replaces must still be the ones it was written for.
const extra = new URL(`apps/${app}/page-extra.js`, root), known = new URL(`apps/${app}/page-extra.json`, root);
if (existsSync(extra)) {
  const code = readFileSync(extra, 'utf8'), body = (t, n) => (new RegExp('^(?:async )?function ' + n + '\\([^]*?^}', 'm').exec(t.replace(/\r\n/g, '\n')) || [''])[0];
  const now = {}; for (const [, n] of code.matchAll(/^(?:async )?function (\w+)\(/gm)) { const b = body(html, n); if (b) now[n] = createHash('sha256').update(b).digest('hex').slice(0, 16); }
  if (process.argv.includes('--accept')) writeFileSync(known, JSON.stringify(now, null, 1) + '\n');
  const was = JSON.parse(readFileSync(known, 'utf8')), changed = Object.keys({ ...now, ...was }).filter(n => now[n] !== was[n]);
  if (changed.length) throw new Error('The live page changed ' + changed.join(', ') + ': bring page-extra.js up to date, then build once with --accept.');
  const go = eol + 'boot();' + eol, at2 = out.split(go);
  if (at2.length !== 2) throw new Error('The start of the app was not found.');
  out = at2[0] + code.replace(/\r?\n/g, eol) + 'boot();' + eol + at2[1];
}
// <app>-app/new/New.js and New.css: newer screens over the same page. OLD=1 leaves them out (the quick way back).
const layer = new URL('new/', pathToFileURL(resolve(src)));
if (!process.env.OLD && existsSync(new URL('New.js', layer))) {
  const go = eol + 'boot();' + eol, parts = out.split(go), n = f => readFileSync(new URL(f, layer), 'utf8').replace(/\r?\n/g, eol), css = out.indexOf('</style>' + eol + '</head>');
  if (parts.length !== 2 || css < 0) throw new Error('The place for the new screens was not found.');
  out = parts[0] + eol + n('New.js') + 'boot();' + eol + parts[1];
  out = out.slice(0, css) + n('New.css') + '</style>' + eol + '<link rel="stylesheet" media="print" onload="this.media=\'all\'" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@600&display=swap">' + out.slice(css + '</style>'.length);
}
// For the Android apps, which fetch newer screens by themselves (android-shared/): the page says whether it opened properly and whether
// somebody is typing. screens.json tells them which page is the newest; screens.txt is that page.
const first = out.search(/<script/i); if (first < 0) throw new Error('No script found');
out = out.slice(0, first) + '<script>' + eol + at('tools/screens-state.js').trim().replace(/\r?\n/g, eol) + eol + '</script>' + eol + out.slice(first);
const made = Number(process.env.SCREENS_V) || Number(execFileSync('git', ['log', '-1', '--format=%ct'], { cwd: fileURLToPath(root), encoding: 'utf8' })), needs = new URL(`apps/${app}/needs-app`, root);
const about = { v: made, sha256: createHash('sha256').update(out).digest('hex'), needsApp: existsSync(needs) ? Number(readFileSync(needs, 'utf8')) : 0, ...(process.env.URGENT === 'true' ? { urgent: true } : {}) };
mkdirSync(new URL(`apps/${app}/public/`, root), { recursive: true });
writeFileSync(new URL(`apps/${app}/public/screens.json`, root), JSON.stringify(about) + '\n'); writeFileSync(new URL(`apps/${app}/public/screens.txt`, root), out);
writeFileSync(new URL(`apps/${app}/public/index.html`, root), out); writeFileSync(new URL(`apps/${app}/public/_headers`, root), readFileSync(new URL('shared/_headers', root)));
console.log(`apps/${app}/public/index.html written (${Math.round(out.length / 1024)} KB)`);
