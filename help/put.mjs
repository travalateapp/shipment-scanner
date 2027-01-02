// Puts help/block.html into the apps' pages, right after <body>.   node help/put.mjs          ("check" only says whether all are up to date)
// Then make the hosted copies again, as for every page change (see CLAUDE.md).
import { readFileSync, writeFileSync } from 'node:fs';
const at = f => new URL('../' + f, import.meta.url), block = readFileSync(at('help/block.html'), 'utf8').trim(), START = '<!-- ═══ Help behind a question mark (', END = '<!-- ═══ End of help ═══ -->';
export const PAGES = ['blinkit-planner-app/Index.html', 'shipment-app/Index.html', 'inventory-app/InventoryForm.html', 'daily-task-app/Index.html', 'production-app/Index.html', 'attendance-app/Index.html', 'cashbook-app/Index.html', 'po-app/Index.html', 'cloud/apps/portals/public/index.html', 'cloud/apps/control/public/index.html'];
const check = process.argv.includes('check'), named = process.argv.slice(2).filter(a => a !== 'check'); let old = 0;
for (const f of named.length ? named : PAGES) {
  const p = f.startsWith('/') ? f : at(f), html = readFileSync(p, 'utf8'), b = block.replace(/\r?\n/g, html.includes('\r\n') ? '\r\n' : '\n'), i = html.indexOf(START); let out;
  if (i >= 0) { const j = html.indexOf(END, i); if (j < 0) throw new Error(f + ': the end of the block was not found'); out = html.slice(0, i) + b + html.slice(j + END.length); }
  else { const m = [...html.matchAll(/^<body[^>]*>/gm)]; if (m.length !== 1) throw new Error(f + ': <body> found ' + m.length + ' times'); const k = m[0].index + m[0][0].length; out = html.slice(0, k) + (html.includes('\r\n') ? '\r\n' : '\n') + b + html.slice(k); }
  if (out === html) continue; old++; if (check) console.log('::error::' + f + ' has an older help block. Run: node help/put.mjs'); else { writeFileSync(p, out); console.log(f); }
}
if (check) process.exit(old ? 1 : 0);
