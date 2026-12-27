// The Planner's page = Index.html + New.css + New.js. ../build-page.mjs makes the live page from page().
// Only to look at it: node blinkit-planner-app/new/build.mjs <folder>      →  <folder>/index.html
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const at = f => new URL(f, import.meta.url), once = (s, find, put) => { if (s.split(find).length !== 2) throw new Error('Not found exactly once in Index.html: ' + find); return s.replace(find, () => put); };
export function page() {
  let s = readFileSync(at('../Index.html'), 'utf8').replace(/\r\n/g, '\n');
  s = once(s, '</style>\n</head>', readFileSync(at('New.css'), 'utf8') + '</style>\n<link rel="stylesheet" media="print" onload="this.media=\'all\'" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Space+Grotesk:wght@600&display=swap">\n</head>');
  s = once(s, '  /* ---------------- start ---------------- */\n', readFileSync(at('New.js'), 'utf8') + '\n  /* ---------------- start ---------------- */\n');
  s = once(s, "var PAGE_BUILD = '2026-12-22 maintenance'", "var PAGE_BUILD = '2026-12-27 new planner'");
  return once(s, '<title>Blinkit Shipment Planner</title>', '<title>Shipment Planner</title>');
}
if (process.argv[2] && process.argv[1] === new URL(import.meta.url).pathname) { mkdirSync(process.argv[2], { recursive: true }); const p = page(); writeFileSync(join(process.argv[2], 'index.html'), p); console.log(Math.round(p.length / 1024) + ' KB'); }
