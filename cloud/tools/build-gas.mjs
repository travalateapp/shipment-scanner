// Wraps an app's own Code.gs for Cloudflare: apps/<app>/src/code.js. Not one line of it is changed.
//   node tools/build-gas.mjs attendance ../attendance-app/Code.gs
// apps/<app>/check.js (optional) is added inside, so it can ask the app's own functions; tools/move.mjs puts the same text in
// the mover and compares the two answers.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const NAMES = ['SpreadsheetApp', 'CacheService', 'PropertiesService', 'LockService', 'Session', 'Logger', 'ContentService', 'DriveApp', 'Utilities'], KEPT = ['MEMO', 'WEEKDAYS_'];
export function wrap(app, src, start, add = '') {
  const code = readFileSync(src, 'utf8').replace(/\r\n/g, '\n'), extra = new URL(`../apps/${app}/check.js`, import.meta.url), loose = [...code.matchAll(/^(?:const|let|var) (\w+) = (?:\{\};|\[\];|null;)|^(?:let|var) (\w+)/gm)].map(m => m[1] || m[2]).filter(n => !KEPT.includes(n));
  if (loose.length) throw new Error('Code.gs keeps something new between two requests: ' + loose.join(', ') + '. Add it to KEPT and to reset().');
  const fns = [...code.matchAll(/^function (\w+)\(/gm)].map(m => m[1]), twice = fns.filter((f, i) => fns.indexOf(f) !== i); if (twice.length) throw new Error('Twice in Code.gs: ' + twice.join(', '));
  const has = n => (fns.includes(n) ? n + ', ' : '');
  return `${start} (g) {\n  const { ${NAMES.join(', ')} } = g, HtmlService = null, ScriptApp = null;\n${code}\n${existsSync(extra) ? readFileSync(extra, 'utf8') : ''}\n${add}\n  return { ${add ? 'test: test_, ' : ''}${has('doPost')}${has('doGet')}${has('autoCheckout')}${existsSync(extra) ? 'check: check_, ' : ''}reset() { ${KEPT.slice(0, 1).map(k => `Object.keys(${k}).forEach(x => delete ${k}[x]);`).join(' ')} } };\n}\n`;
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const [app, src] = process.argv.slice(2), to = new URL(`../apps/${app}/src/code.js`, import.meta.url);
  writeFileSync(to, '// Made by tools/build-gas.mjs. Do not edit: change ' + src + '\n' + wrap(app, src, 'export default function')); console.log(`apps/${app}/src/code.js written`);
}
