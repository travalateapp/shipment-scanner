// Makes apps/<app>/public/index.html from the app's own page: the same page, only its connection block is swapped.
//   node tools/build-page.mjs travalbook ../daily-task-app/Index.html
// A page that only knows Apps Script (no connection block) gets the block in front of its first script.
import { createHash } from 'node:crypto';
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
mkdirSync(new URL(`apps/${app}/public/`, root), { recursive: true });
writeFileSync(new URL(`apps/${app}/public/index.html`, root), out);
console.log(`apps/${app}/public/index.html written (${Math.round(out.length / 1024)} KB)`);
