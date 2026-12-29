// Puts dark-mode/block.html into every app's page, right after <body>.   node dark-mode/put.mjs          ("check" only says whether all are up to date)
// Then make the hosted copies again, as for every page change (see CLAUDE.md).
import { readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL('../' + f, import.meta.url), block = readFileSync(at('dark-mode/block.html'), 'utf8').trim(), START = '<!-- ═══ Dark mode (', END = '<!-- ═══ End of dark mode ═══ -->';
export const PAGES = ['index.html', 'attendance-app/Index.html', 'production-app/Index.html', 'cashbook-app/Index.html', 'po-app/Index.html', 'inventory-app/InventoryForm.html', 'shipment-app/Index.html', 'daily-task-app/Index.html', 'blinkit-planner-app/Index.html', 'cloud/apps/portals/public/index.html', 'cloud/apps/control/public/index.html'];
let old = 0;
for (const f of process.argv.slice(2).filter(a => a !== 'check').concat(process.argv.slice(2).some(a => a !== 'check') ? [] : PAGES)) {
  const p = f.startsWith('/') ? f : at(f), html = readFileSync(p, 'utf8'), eol = html.includes('\r\n') ? '\r\n' : '\n', b = block.replace(/\r?\n/g, eol), i = html.indexOf(START); let out;
  if (i >= 0) { const j = html.indexOf(END, i); if (j < 0) throw new Error(f + ': the end of the block was not found'); out = html.slice(0, i) + b + html.slice(j + END.length); }
  else { const m = [...html.matchAll(/^<body[^>]*>/gm)]; if (m.length !== 1) throw new Error(f + ': <body> found ' + m.length + ' times'); const k = m[0].index + m[0][0].length; out = html.slice(0, k) + eol + b + html.slice(k); }
  if (out === html) continue; old++; if (process.argv.includes('check')) console.log('::error::' + f + ' has an older dark mode block. Run: node dark-mode/put.mjs'); else { writeFileSync(p, out); console.log(f); }
}
if (process.argv.includes('check')) process.exit(old ? 1 : 0);
