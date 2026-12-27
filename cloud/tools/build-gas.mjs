// Wraps an app's own Code.gs for Cloudflare: apps/<app>/src/code.js. Not one line of it is changed.
//   node tools/build-gas.mjs attendance ../attendance-app/Code.gs
// apps/<app>/check.js (optional) is added inside, so it can ask the app's own functions; tools/move.mjs puts the same text in
// the mover and compares the two answers.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const NAMES = ['SpreadsheetApp', 'CacheService', 'PropertiesService', 'LockService', 'Session', 'Logger', 'ContentService', 'DriveApp', 'Utilities', 'ScriptApp', 'MailApp', 'UrlFetchApp'], KEPT = ['MEMO', 'WEEKDAYS_', 'L' /* column numbers of the RO Log */, 'SM_SS_' /* a second Sheet */, 'HEADERS', 'BUSY' /* never change */, 'TOUCHED'];
const SIMPLE = /^let (\w+) = (null|undefined|true|false|0|''|\{\}|\[\]);/gm; // put back before every request: Apps Script starts afresh each time
export function wrap(app, src, start, add = '') {
  // Several files (Code.gs,StockSnapshot.gs) are one program, as in Apps Script. "XXXX" is the secret the apps share: it comes from the settings.
  const simple = n => [...code.matchAll(SIMPLE)].some(m => m[1] === n);
  const files = String(src).split(','), code = files.map(f => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')).join('\n').replace(/"XXXX"/g, 'SHARED_SECRET'), extra = new URL(`../apps/${app}/check.js`, import.meta.url), loose = [...code.matchAll(/^(?:const|let|var) (\w+) = (?:\{\};|\[\];|null;)|^(?:let|var) (\w+)/gm)].map(m => m[1] || m[2]).filter(n => !KEPT.includes(n) && !simple(n)),
    again = [...code.matchAll(SIMPLE)].map(m => `${m[1]} = ${m[2]};`).join(' ');
  if (loose.length) throw new Error('Code.gs keeps something new between two requests: ' + loose.join(', ') + '. Add it to KEPT and to reset().');
  const fns = [...code.matchAll(/^function (\w+)\(/gm)].map(m => m[1]), twice = fns.filter((f, i) => fns.indexOf(f) !== i); if (twice.length) throw new Error('Twice in Code.gs: ' + twice.join(', '));
  const opts = readFileSync(new URL(`../apps/${app}/src/index.js`, import.meta.url), 'utf8'), jobs = [...opts.matchAll(/fn: '(\w+)'/g)].map(m => m[1]).filter(n => fns.includes(n));
  const has = n => (fns.includes(n) ? n + ', ' : '');
  return `${start} (g) {\n  const { ${NAMES.join(', ')} } = g, HtmlService = null, SHARED_SECRET = g.SHARED_SECRET${/\.india\b|india: true/.test(opts) ? ', Date = g.Date' : ''}${/replay: true/.test(opts) ? ', Math = g.Math || globalThis.Math' : ''};\n${code}\n${existsSync(extra) ? readFileSync(extra, 'utf8') : ''}\n${add}\n  return { ${add ? 'test: test_, ' : ''}${jobs.map(j => j + ', ').join('')}${has('doPost')}${has('doGet')}${has('autoCheckout')}${has('guardRoEdits')}${existsSync(extra) ? 'check: check_, ' : ''}${/^function runAs_/m.test(existsSync(extra) ? readFileSync(extra, 'utf8') : '') ? 'runAs: runAs_, who: who_, repair: repair_, roState: roState_, check2: check2_, ' : ''}reset() { ${/^const MEMO = /m.test(code) ? 'Object.keys(MEMO).forEach(x => delete MEMO[x]);' : ''}${/^const TOUCHED = /m.test(code) ? ' Object.keys(TOUCHED).forEach(x => delete TOUCHED[x]);' : ''} ${again} } };\n}\n`;
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const [app, src] = process.argv.slice(2), to = new URL(`../apps/${app}/src/code.js`, import.meta.url);
  writeFileSync(to, '// Made by tools/build-gas.mjs. Do not edit: change ' + src + '\n' + wrap(app, src, 'export default function')); console.log(`apps/${app}/src/code.js written`);
}
